"""Exercise the production match lifecycle over TCP and inspect SQLite outcomes."""
import argparse
from contextlib import ExitStack
from pathlib import Path
import socket
import sqlite3
import subprocess
import tempfile
import time

from selection_fixture import seed_selection
from test_network_broadcast import Client, ROOT, resources, parallel
from secrets import token_hex


def register(client):
    fields = dict(username="p13_" + token_hex(6), password="Fixture-Account-123")
    assert client.request("REGISTER", **fields)["status"] == "ok"
    answer = client.request("LOGIN", **fields)
    assert answer["status"] == "ok"
    client.token = answer["session_id"]
    return answer["payload"]["user_id"]


def play(clients, ids, db, mode, match_id, db_fault="drop", on_round=None, question_source=None):
    host = clients[0]
    for client in clients:
        assert client.request("JOIN_LOBBY")["status"] == "ok"
    for client in clients:
        client.send("SET_READY", ready=True)
        assert client.until("SET_READY_RESULT", {"LOBBY_UPDATED"})["status"] == "ok"
    host.send("START_GAME")
    starts = {"START_GAME_RESULT", "LOBBY_UPDATED", "COUNTDOWN_STARTED", "COUNTDOWN_TICK", "GAME_STARTED"}
    if question_source:
        countdowns = [c.until("COUNTDOWN_STARTED", starts) for c in clients]
        assert all(frame == countdowns[0] and frame["match_id"] == match_id and
                   frame["remaining_seconds"] == 10 for frame in countdowns)
    if mode == "empty":
        for client in clients:
            client.until("SELECTION_STOPPED", starts)
            finish = client.receive("GAME_FINISHED")["payload"]
            assert finish["reason"] == "QUESTION_BANK_EXHAUSTED"
            assert not finish["final_scores"] and finish["total_rounds"] == 0
            assert client.request("GET_LOBBY")["error"]["code"] == "NOT_IN_LOBBY"
        return check_db(db, match_id, ids, 0, "QUESTION_BANK_EXHAUSTED", -1, dict.fromkeys(ids, 0))
    start = host.until("GAME_STARTED", starts)
    assert start["match_id"] == match_id and start["initial_score"] == 0
    for client in clients[1:]:
        client.until("GAME_STARTED", starts)
    selection = [client.receive("SELECTION_QUESTION") for client in clients]
    assert all(frame == selection[0] for frame in selection)
    payload = selection[0]["payload"]
    selection_answer, _ = question_source(payload) if question_source else ("A", "B")
    assert host.request("SELECTION_ANSWER", choice=selection_answer, match_id=match_id,
                        selection_attempt=payload["selection_attempt"],
                        question_id=payload["question_id"])["status"] == "ok"
    assigned = [client.receive("ROLE_ASSIGNED", 18)["payload"] for client in clients]
    main = ids[0]
    assert all(item["main_user_id"] == main and item["skip_remaining"] == 1 for item in assigned)
    numbers = {p["user_id"]: p["player_number"] for p in assigned[0]["players"]}
    assert len(set(numbers.values())) == len(ids)
    active = dict(zip(ids, clients))
    points = dict.fromkeys(ids, 0)
    cycle = 0
    generation = 1
    question = payload["question_id"]
    limit = {"cycle":20, "over20":21, "transfer":2, "elim":2}.get(mode, 1)
    if mode == "db-error":
        with sqlite3.connect(db) as connection:
            if db_fault == "drop":
                connection.execute("DROP TABLE match_placements")
            else:
                connection.execute(
                    "CREATE TRIGGER test_finish_failure BEFORE INSERT ON match_placements "
                    "BEGIN SELECT RAISE(ABORT,'test finalization failure'); END")
    for round_id in range(1, limit+1):
        cycle += 1
        frames = [client.receive("ROUND_STARTED", 8) for client in active.values()]
        assert all(frame == frames[0] for frame in frames)
        frame = frames[0]
        q = frame["payload"]
        assert frame["match_id"] == match_id and q["round_id"] == round_id
        assert q["cycle_round"] == cycle and q["total_rounds"] == round_id-1
        assert q["main_generation"] == generation and q["main_user_id"] == main
        assert q["question_id"] > question
        question = q["question_id"]
        answer, incorrect = question_source(q) if question_source else ("A", "B")
        params = dict(match_id=match_id, round_id=round_id, phase_id=q["phase_id"], question_id=question)
        if on_round:
            on_round(params, active, main)
        subs = [uid for uid in active if uid != main]
        transfer = (mode == "transfer" and round_id == 1) or (mode == "over20" and round_id == 20)
        last = round_id == limit and mode not in ("cycle", "exhaust")
        main_wrong = transfer or mode in ("sole", "all_wrong")
        skip = (mode == "skip" or (mode == "cycle" and round_id == 20))
        wrong = set(subs if last else ())
        if mode == "sole":
            wrong.discard(subs[0])
        if mode == "elim" and round_id == 1 and len(subs) > 1:
            wrong.add(subs[-1])
        correct = set(subs) - wrong
        if round_id > 1:
            stale = active[main].request("ANSWER_SUBMIT", "ANSWER_ACK", choice="A",
                                         **{**params, "round_id":round_id-1})
            assert stale["error"]["code"] == "INVALID_ROUND"
        if skip:
            assert active[main].request("SKIP_REQUEST", "SKIP_RESULT", **params)["status"] == "ok"
        else:
            assert active[main].request("ANSWER_SUBMIT", "ANSWER_ACK", choice=incorrect if main_wrong else answer,
                                         **params)["status"] == "ok"
        # Send SUBs in reverse order to make succession depend on reception.
        for uid in reversed(subs):
            assert active[uid].request("ANSWER_SUBMIT", "ANSWER_ACK", choice=incorrect if uid in wrong else answer,
                                       **params)["status"] == "ok"
        old_main = points[main]
        deduction = old_main//2 if skip else old_main if main_wrong else 0
        pool = deduction + 10*len(wrong)
        points[main] += -deduction if skip or main_wrong else 10+10*len(wrong)
        for uid in correct:
            points[uid] += 10 + (pool//len(correct) if skip or main_wrong else 0)
        eliminated = wrong | ({main} if main_wrong else set())
        results = []
        for uid, client in active.items():
            result = client.receive("ROUND_RESULT")["payload"]
            results.append(result)
            if question_source:
                assert result["correct_choice"] == answer
            scores = client.receive("SCORE_UPDATED")["payload"]["scores"]
            assert all(p["score"] == points[p["user_id"]] for p in scores)
            assert result["active_count"] == len(active)-len(eliminated)
            assert result["total_rounds"] == round_id and result["cycle_round"] == cycle
            if uid in eliminated:
                assert client.receive("PLAYER_ELIMINATED")["bring_home"] == 0
        assert all(result == results[0] for result in results)
        for uid, client in active.items():
            client.receive("ROUND_ANNOUNCEMENT_ENDED")
            if uid in eliminated:
                if mode == "all_wrong":
                    client.receive("MATCH_ENDED_NO_WINNER")
                client.receive("RETURN_HOME")
        active = {uid:c for uid,c in active.items() if uid not in eliminated}
        if main_wrong and correct:
            main = next(uid for uid in reversed(subs) if uid in correct)
            cycle = 0
            generation += 1
            for client in active.values():
                change = client.receive("MAIN_CHANGED")
                assert (change["main_user_id"], change["main_generation"], change["skip_remaining"]) == (main,generation,1)
                assert change["score"] == points[main] and change["player_number"] == numbers[main]
                if len(correct) > 1:
                    client.receive("MAIN_ANNOUNCEMENT_ENDED")
        print(f"match={match_id} round={round_id} active={len(active)} generation={generation}", flush=True)

    expected_reason = {"cycle":"MAIN_CYCLE_COMPLETED","exhaust":"QUESTION_BANK_EXHAUSTED",
                       "sole":"SOLE_CORRECT_SUB","all_wrong":"ALL_WRONG",
                       "skip":"MAIN_SKIPPED_LAST_SUB"}.get(mode, "MAIN_CORRECT_LAST_SUB")
    winner = -1 if mode in ("cycle","exhaust","all_wrong") else main
    home = {uid:points[uid] if uid in active else 0 for uid in ids}
    if mode == "db-error":
        for client in active.values():
            assert client.receive("ERROR")["error"]["code"] == "MATCH_FINALIZATION_FAILED"
        with sqlite3.connect(db) as connection:
            assert connection.execute("SELECT status FROM matches WHERE match_id=?",
                                      (match_id,)).fetchone()[0] == "ACTIVE"
            assert connection.execute("SELECT count(*) FROM match_outcomes WHERE match_id=?",
                                      (match_id,)).fetchone()[0] == 0
        return dict(rollback=True, total_rounds=1)
    for client in active.values():
        finished = client.receive("GAME_FINISHED")["payload"]
        assert finished["reason"] == expected_reason and finished["winner_user_id"] == winner
        assert finished["total_rounds"] == limit
        ranking = finished["final_scores"]
        assert {p["user_id"]:p["bring_home"] for p in ranking} == {uid:p for uid,p in home.items() if p}
        assert [p["bring_home"] for p in ranking] == sorted((p for p in home.values() if p),reverse=True)
        assert all(p["rank"] == 1+sum(v>p["bring_home"] for v in home.values()) for p in ranking)
    checks = check_db(db, match_id, ids, limit, expected_reason, winner, home)
    # Any stray round/result queued for this socket would precede this ACK.
    for client in clients:
        assert client.request("GET_LOBBY")["error"]["code"] == "NOT_IN_LOBBY"
    return {**checks, "active":len(active), "final_recipients":len(active), "generation":generation}


def check_db(path, match, ids, rounds, reason, winner, home):
    with sqlite3.connect(path) as db:
        assert db.execute("SELECT status,winner_user_id FROM matches WHERE match_id=?", (match,)).fetchone() == (
            "FINISHED", winner if winner > 0 else None)
        assert db.execute("SELECT reason,total_rounds FROM match_outcomes WHERE match_id=?", (match,)).fetchone() == (reason,rounds)
        assert db.execute("SELECT count(*),count(DISTINCT question_id) FROM rounds WHERE match_id=?", (match,)).fetchone() == (rounds,rounds)
        placements = db.execute("SELECT user_id,bring_home,rank FROM match_placements WHERE match_id=?", (match,)).fetchall()
        assert len(placements) == len(ids)
        assert {uid:p for uid,p,r in placements} == home
        assert all(r == (1+sum(v>p for v in home.values()) if p else None) for uid,p,r in placements)
        assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    return dict(reason=reason, total_rounds=rounds, placements=len(ids))


def run(mode, count):
    with tempfile.TemporaryDirectory(prefix="arena13-") as path, ExitStack() as cleanup:
        db = Path(path)/"test.db"
        with socket.socket() as reserve:
            reserve.bind(("127.0.0.1",0))
            port = reserve.getsockname()[1]
        with (Path(path)/"server.log").open("wb") as log:
            server = subprocess.Popen([ROOT/"bin/server",str(port),db],stdout=log,stderr=subprocess.STDOUT)
        def stop():
            if server.poll() is None:
                server.terminate()
                try: server.wait(4)
                except subprocess.TimeoutExpired:
                    server.kill()
                    server.wait(4)
        cleanup.callback(stop)
        deadline = time.monotonic()+8
        while True:
            try:
                with socket.create_connection(("127.0.0.1",port),timeout=.25): break
            except OSError:
                assert server.poll() is None and time.monotonic() < deadline
                time.sleep(.03)
        while resources(server,port)["threads"] != 3:
            assert time.monotonic() < deadline
            time.sleep(.02)
        if mode != "empty":
            seed_selection(db,2 if mode == "exhaust" else 26)
        clients = [Client(port) for _ in range(count)]
        for c in clients: cleanup.callback(c.close)
        ids = parallel(register,clients)
        if mode == "repeat":
            for match_id, branch in enumerate(("elim","skip","all_wrong"),1):
                result = play(clients,ids,db,branch,match_id)
                print({"match_id":match_id,**result,"resources":resources(server,port)},flush=True)
        else:
            result = play(clients,ids,db,mode,1)
            print({"initial":count,**result,"resources":resources(server,port),
                   "largest_bytes":max(c.largest for c in clients)},flush=True)
        assert server.poll() is None


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("elim","skip","sole","all_wrong","transfer","cycle",
                                         "over20","exhaust","empty","db-error","repeat"))
    parser.add_argument("count",type=int)
    args=parser.parse_args()
    run(args.mode,args.count)
