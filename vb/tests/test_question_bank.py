"""Validate the private question bank and exercise it through real C Server routes."""
import argparse
from contextlib import ExitStack
import json
from pathlib import Path
from secrets import token_hex
import sqlite3
import sys
import tempfile
from time import monotonic, sleep

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "vb" / "scripts"))
sys.path.insert(0, str(ROOT / "gateway" / "tests"))
import import_questions as importer
from validate_questions import CATEGORIES, DIFFICULTIES, validate
import test_history_leaderboard_v13 as history
from selection_fixture import seed_selection
from test_match_lifecycle_v13 import play
from test_network_broadcast import resources


def evidence(ids, **fields):
    print(json.dumps({"pass": ids.split(), **fields}), flush=True)


def write(path, rows):
    path.write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")


def snapshot(db):
    with sqlite3.connect(db) as c:
        tables = c.execute("SELECT name FROM sqlite_master WHERE type='table' "
                           "AND name NOT IN ('questions','sqlite_sequence')").fetchall()
        return {name: c.execute('SELECT * FROM "' + name.replace('"', '""') + '"').fetchall()
                for (name,) in tables}


def data_checks(bank, rows):
    with tempfile.TemporaryDirectory(prefix="arena18b-data-") as tmp:
        base = Path(tmp)
        source = base / "rows.json"
        original = rows[0]
        write(source, [original])
        assert validate(source)[1]["valid"] == 1
        evidence("QB01")
        for content in (b"{", b'["\xff"]'):
            source.write_bytes(content)
            assert validate(source)[1]["errors"]
        evidence("QB02")
        for case, bad in (
            ("QB03", [original, dict(rows[1], id=original["id"])]),
            ("QB04", [original, dict(rows[1], question=original["question"].upper() + "?!")]),
            ("QB05", [dict(original, options={"A": "Có"})]),
            ("QB06", [dict(original, correct_answer="X")]),
        ):
            write(source, bad)
            assert validate(source)[1]["invalid"] == 1
            evidence(case)
        write(source, [dict(original, question="ấ" * 171)])
        assert validate(source)[1]["invalid"] == 1
        write(source, [dict(original, question="ấ" * 170 + "a")])
        assert validate(source)[1]["valid"] == 1
        write(source, [dict(original, options={**original["options"], "D": "ấ" * 171})])
        assert validate(source)[1]["invalid"] == 1
        evidence("QB07")
        report = validate(bank, official=True)[1]
        assert report["total"] == report["valid"] == 1000 and not report["errors"]
        assert report["categories"] == CATEGORIES and report["difficulties"] == DIFFICULTIES
        evidence("QB08 QB09", answers=report["answers"], near_duplicates=len(report["near_duplicates"]))

        original_db = base / "original.db"
        with history.server_at(original_db) as (_, port), ExitStack() as stack:
            clients, ids, _ = history.accounts(port, 2, stack)
            seed_selection(original_db, 4)
            assert play(clients, ids, original_db, "elim", 1)["placements"] == 2
            assert history.query(clients[0], "GET_LEADERBOARD")["count"] > 0
        db = base / "copy.db"
        with sqlite3.connect(original_db) as src, sqlite3.connect(db) as dest:
            src.backup(dest)
        with sqlite3.connect(db) as c:
            c.execute("INSERT INTO login_sessions(session_id,user_id,expires_at) VALUES(?,?,datetime('now','+1 day'))",
                      (token_hex(16), ids[0]))
        old = snapshot(db)
        assert old["users"] and old["login_sessions"] and old["matches"] and old["match_placements"]
        integrity_hash = db.read_bytes()
        preview = importer.import_questions(bank, db, dry_run=True, official=True)
        assert preview["would_add"] == 1000 and db.read_bytes() == integrity_hash
        evidence("QB12", dry_run=preview)
        imported = importer.import_questions(bank, db, official=True)
        assert imported["added"] == 1000 and imported["total"] == 1004
        evidence("QB10", imported=imported)
        again = importer.import_questions(bank, db, official=True)
        assert again["added"] == 0 and again["existing"] == 1000 and again["total"] == 1004
        evidence("QB11", repeated=again)
        conflict = dict(original, question="Câu thử thay nội dung trên bản sao?")
        same_question = dict(original, id=95002)
        also_new = dict(original, id=95003, question="Câu mới không được nhập nếu còn xung đột?")
        write(source, [conflict, same_question, also_new])
        result = importer.import_questions(source, db)
        assert {v["reason"] for v in result["conflicts"]} == {"id", "content"}
        assert result["added"] == 0
        with sqlite3.connect(db) as c:
            assert c.execute("SELECT count(*) FROM questions WHERE question_id>=95000").fetchone()[0] == 0
            c.execute("CREATE TRIGGER reject_second BEFORE INSERT ON questions "
                      "WHEN NEW.question_id=95004 BEGIN SELECT RAISE(ABORT,'fixture failure'); END")
        evidence("QB13")
        write(source, [also_new, dict(original, id=95004, question="Lỗi ghi câu hỏi giả lập?")])
        result = importer.import_questions(source, db)
        assert result.get("database_error") and result["added"] == 0
        with sqlite3.connect(db) as c:
            assert c.execute("SELECT count(*) FROM questions WHERE question_id>=95000").fetchone()[0] == 0
        evidence("QB14")
        assert snapshot(db) == old
        assert history.inspect(db) == 2
        evidence("QB15 QB25")


def live_checks(bank, rows, mode, count, ws=False):
    adapter = None
    if ws:
        import arena_integration as adapter
        history.Client = adapter.WebClient
        history.server_at = adapter.drained_server_at

    with tempfile.TemporaryDirectory(prefix="arena18b-live-") as tmp:
        base = Path(tmp)
        db = base / "arena.db"
        with history.server_at(db):
            pass
        if mode == "exhaust":
            bank = base / "short.json"
            rows = rows[:2]
            write(bank, rows)
        if mode != "empty":
            result = importer.import_questions(bank, db, official=(mode != "exhaust"))
            assert importer.success(result) and result["added"] == len(rows)
        lookup = {row["id"]: row for row in rows}
        sent_ids = []

        def verify_question(payload):
            qid = payload["question_id"]
            row = lookup[qid]
            assert qid not in sent_ids
            sent_ids.append(qid)
            assert payload["content"] == row["question"] and payload["options"] == row["options"]
            assert not {"correct_choice", "correct_answer", "answer"} & payload.keys()
            if "selection_attempt" in payload:
                assert payload["timeout_seconds"] == 15
            else:
                assert (payload["main_timeout_seconds"], payload["sub_timeout_seconds"]) == (30, 15)
            answer = row["correct_answer"]
            return answer, next(key for key in row["options"] if key != answer)

        try:
            with history.server_at(db) as (server, port), ExitStack() as stack:
                clients, ids, credentials = history.accounts(port, count, stack)

                def reconnect_hook(params, active, main):
                    if params["round_id"] != 1 or mode != "transfer":
                        return
                    index = ids.index(main)
                    clients[index].close()
                    cutoff = monotonic() + 5
                    while resources(server, port)["threads"] > 3 + count - 1:
                        assert monotonic() < cutoff
                        sleep(.02)
                    fresh = history.Client(port)
                    stack.callback(fresh.close)
                    login = fresh.request("LOGIN", **credentials[index])
                    assert login["status"] == "ok"
                    fresh.token = login["session_id"]
                    fresh.send("RECONNECT", match_id=params["match_id"])
                    state = fresh.receive("MATCH_STATE")
                    question = state["question"]["payload"]
                    assert state["result"] is None and question["question_id"] == params["question_id"]
                    assert question["options"] == lookup[params["question_id"]]["options"]
                    assert 0 < state["remaining_ms"] <= 30000
                    assert state["server_now_ms"] < state["deadline_ms"]
                    assert not {"correct_choice", "correct_answer", "answer"} & question.keys()
                    assert fresh.receive("RECONNECT_RESULT")["status"] == "ok"
                    clients[index] = active[main] = fresh

                played = play(clients, ids, db, mode, 1, on_round=reconnect_hook,
                              question_source=verify_question)
            assert history.inspect(db) == 2
            qbs = "QB23" if mode == "empty" else "QB16 QB17 QB18 QB19 QB20 QB24 QB25"
            if mode == "exhaust":
                qbs += " QB22"
            if mode == "transfer":
                qbs += " QB21"
            evidence(qbs, players=count, transport="ws" if ws else "tcp", mode=mode,
                     selection_and_round_questions=len(sent_ids), **played)
        finally:
            if adapter:
                reports = adapter.cleanup()
                adapter.verify_shutdown("question-bank", reports, 0)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", default=ROOT / "vb/data/questions.json", type=Path)
    parser.add_argument("--mode", choices=("data", "elim", "transfer", "exhaust", "empty"), default="data")
    parser.add_argument("--players", type=int, default=2)
    parser.add_argument("--ws", action="store_true")
    args = parser.parse_args()
    rows, report = validate(args.input, official=True)
    assert not report["errors"], report["errors"]
    if args.mode == "data":
        data_checks(args.input, rows)
    else:
        assert args.mode != "transfer" or args.players >= 3
        live_checks(args.input, rows, args.mode, args.players, args.ws)


if __name__ == "__main__":
    main()
