"""Ubuntu integration regression for queued JSON-line and 100-player broadcasts."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
import json
import re
import os
from pathlib import Path
import secrets
import socket
import sqlite3
import subprocess
import tempfile
from threading import Barrier
import time

from selection_fixture import seed_selection


FRAME_LIMIT = 65536
ROOT = Path(__file__).resolve().parents[1]


class Client:
    def __init__(self, port):
        self.socket = socket.create_connection(("127.0.0.1", port), timeout=5)
        self.stream = self.socket.makefile("rb")
        self.token = None
        self.largest = 0
        self.roster_frames = 0
        self.roster_bytes = 0

    def close(self):
        self.stream.close()
        self.socket.close()

    def abort(self):
        self.close()

    def send(self, kind, **fields):
        if self.token:
            fields["session_id"] = self.token
        request = json.dumps({"type": kind, **fields}, ensure_ascii=False)
        self.socket.sendall(request.encode("utf-8") + b"\n")

    def read(self, timeout=8):
        self.socket.settimeout(timeout)
        frame = self.stream.readline(FRAME_LIMIT + 1)
        assert frame.endswith(b"\n") and len(frame) <= FRAME_LIMIT, len(frame)
        self.largest = max(self.largest, len(frame))
        message = json.loads(frame)
        if message["type"] == "LOBBY_UPDATED":
            self.roster_frames += 1
            self.roster_bytes += len(frame)
        return message

    def receive(self, kind, timeout=8):
        message = self.read(timeout)
        assert message["type"] == kind, (kind, message.get("type"))
        return message

    def until(self, kind, allowed, predicate=lambda _: True):
        deadline = time.monotonic() + 18
        while time.monotonic() < deadline:
            event = self.read(deadline - time.monotonic())
            if event["type"] == kind and predicate(event):
                return event
            assert event["type"] in allowed, (kind, event["type"])
        raise AssertionError(f"missing {kind}")

    def request(self, kind, response=None, **fields):
        self.send(kind, **fields)
        return self.receive(response or kind + "_RESULT")


def parallel(function, entries):
    with ThreadPoolExecutor(max_workers=min(12, len(entries))) as pool:
        return list(pool.map(function, entries))


def resources(proc, port):
    base = Path(f"/proc/{proc.pid}")
    status = dict(line.split(":", 1) for line in (base / "status").read_text().splitlines())
    ticks = (base / "stat").read_text().rsplit(")", 1)[1].split()
    established = subprocess.check_output(
        ["ss", "-Htn", "state", "established", f"( sport = :{port} )"],
        text=True,
    )
    return {
        "rss_kib": int(status["VmRSS"].split()[0]),
        "threads": int(status["Threads"]),
        "fd": len(list((base / "fd").iterdir())),
        "cpu_ticks": int(ticks[11]) + int(ticks[12]),
        "tcp": len(established.splitlines()),
    }


def scalar(db, statement):
    with sqlite3.connect(db) as conn:
        return conn.execute(statement).fetchone()[0]


def quantiles(values):
    values = sorted(values)
    return {name:round(values[int((len(values)-1)*fraction)],2)
            for name,fraction in (("p50",.50),("p95",.95),("p99",.99),("max",1))}


def exercise(proc, port, db, count, stack, selection_mode, selection_only, gameplay,
             ready_burst=False):
    password = secrets.token_urlsafe(20)
    names = [f'Ng\u01b0\u1eddi "{i:03d}" \\' for i in range(count)]
    clients = [Client(port) for _ in range(count)]
    for client in clients:
        stack.callback(client.close)

    # Give every socket an application-level response before timing admission.
    def register(entry):
        client, name = entry
        reply = client.request("REGISTER", username=name, password=password)
        assert reply["status"] == "ok" and reply["payload"]["username"] == name
        return reply["payload"]["user_id"]

    ids = parallel(register, list(zip(clients, names)))
    expected_players = dict(zip(ids, names))
    before = resources(proc, port)
    start = time.monotonic()
    assert before["tcp"] == count, before

    def authenticate(entry):
        client, name = entry
        reply = client.request("LOGIN", username=name, password=password)
        assert reply["status"] == "ok" and reply["payload"]["username"] == name
        client.token = reply["session_id"]

    parallel(authenticate, list(zip(clients, names)))
    assert scalar(db, "SELECT count(*) FROM login_sessions WHERE is_active=1") == count

    def join(client):
        sent = time.monotonic()
        reply = client.request("JOIN_LOBBY")
        assert reply["status"] == "ok"
        return reply["payload"]["player_count"], (time.monotonic() - sent) * 1000

    # Establish the host, then allow concurrent producers to update the roster.
    admissions = [join(clients[0])] + parallel(join, clients[1:])
    assert sorted(n for n, _ in admissions) == list(range(1, count + 1))
    for client, (first, _) in zip(clients, admissions):
        previous = first - 1
        while previous < count:
            update = client.receive("LOBBY_UPDATED")
            size = update["player_count"]
            assert len(update["players"]) == size
            if previous == first - 1:
                assert size == first
            assert previous < size <= count
            roster = {p["user_id"]: p["username"] for p in update["players"]}
            assert len(roster) == size
            assert all(expected_players.get(uid) == name for uid, name in roster.items())
            previous = size
        assert roster == expected_players
    snapshot = resources(proc, port)
    elapsed = time.monotonic() - start
    delays = sorted(ms for _, ms in admissions)
    metrics = {
        "players": count,
        "login": count,
        "join": count,
        "lobby": count,
        "join_p50_ms": round(delays[(count - 1) // 2], 2),
        "join_p95_ms": round(delays[int((count - 1) * .95)], 2),
        "join_max_ms": round(delays[-1], 2),
        "cpu_avg_pct": round((snapshot["cpu_ticks"] - before["cpu_ticks"]) /
                             os.sysconf("SC_CLK_TCK") / elapsed * 100, 1),
        **snapshot,
    }
    metrics["join_ms"] = quantiles(delays)
    if count == 100:
        with socket.create_connection(("127.0.0.1", port), timeout=2) as extra:
            assert extra.recv(1) == b""
        assert resources(proc, port)["tcp"] == count
        duplicate = clients[0].request("JOIN_LOBBY")
        assert duplicate["error"]["code"] == "ALREADY_JOINED"
        started = time.monotonic()
        clients[-1].close()
        for client in clients[:-1]:
            assert client.receive("LOBBY_UPDATED")["player_count"] == count - 1
        while resources(proc, port)["threads"] != snapshot["threads"] - 1:
            assert time.monotonic() - started < 5
            time.sleep(.01)
        metrics["slot_ms"] = round((time.monotonic() - started) * 1000, 2)
        replacement = Client(port)
        stack.callback(replacement.close)
        authenticate((replacement, names[-1]))
        join(replacement)
        clients[-1] = replacement
        for client in clients:
            assert client.receive("LOBBY_UPDATED")["player_count"] == count

    host = clients[0]
    denied = host.request("START_GAME")
    assert denied["error"]["code"] == "NOT_READY"
    no_permission = clients[1].request("START_GAME", is_host=True, user_id=ids[0])
    assert no_permission["error"]["code"] == "UNAUTHORIZED"

    frames_before_ready = sum(client.roster_frames for client in clients)
    bytes_before_ready = sum(client.roster_bytes for client in clients)
    ready_started = time.monotonic()
    def set_ready(client):
        sent = time.monotonic()
        client.send("SET_READY", ready=True, user_id=ids[0])
        reply = client.until("SET_READY_RESULT", {"LOBBY_UPDATED"})
        assert reply["status"] == "ok"
        return (time.monotonic() - sent) * 1000

    if ready_burst:
        def begin_ready_burst():
            nonlocal ready_started
            ready_started = time.monotonic()
        ready_gate = Barrier(count, action=begin_ready_burst)
        def concurrent_ready(client):
            ready_gate.wait(8)
            return set_ready(client)
        with ThreadPoolExecutor(max_workers=count) as workers:
            ready_latency = sorted(workers.map(concurrent_ready, clients))
    else:
        ready_latency = sorted(parallel(set_ready, clients))
    ready_end = time.monotonic()
    number_map = None
    for client in clients:
        roster = client.until("LOBBY_UPDATED", {"LOBBY_UPDATED"},
                              lambda msg: all(p["ready"] for p in msg["players"]))
        mapping = {p["user_id"]: p["player_number"] for p in roster["players"]}
        assert len(mapping) == len(set(mapping.values())) == count
        assert all(1 <= number <= 100 for number in mapping.values())
        assert [p["user_id"] for p in roster["players"] if p["is_host"]] == [ids[0]]
        if number_map is None:
            number_map = mapping
        assert number_map == mapping
    metrics["ready_p95_ms"] = round(ready_latency[int((count - 1) * .95)], 2)
    metrics["ready_ms"] = quantiles(ready_latency)
    metrics["ready_roster_read_ms"] = round((time.monotonic() - ready_end) * 1000, 2)
    metrics["ready_roster_convergence_ms"] = round((time.monotonic() - ready_started) * 1000, 2)
    metrics["ready_roster_frames"] = sum(client.roster_frames for client in clients) - frames_before_ready
    metrics["ready_roster_bytes"] = sum(client.roster_bytes for client in clients) - bytes_before_ready

    started = time.monotonic()
    start_reply = host.request("START_GAME")
    assert start_reply["status"] == "ok" and start_reply["payload"]["phase"] == "COUNTDOWN"
    identifiers = set()
    for client in clients:
        roster = client.receive("LOBBY_UPDATED")
        assert roster["phase"] == "COUNTDOWN"
        event = client.receive("COUNTDOWN_STARTED")
        assert event["remaining_seconds"] == 10
        identifiers.add(event["countdown_id"])
    assert len(identifiers) == 1
    host.send("START_GAME")
    duplicate = host.until("START_GAME_RESULT", {"COUNTDOWN_TICK"})
    assert duplicate["error"]["code"] == "INVALID_STATE"

    selections = []
    for client in clients:
        previous = 11
        while True:
            event = client.read(15)
            if event["type"] == "GAME_STARTED":
                assert event["initial_score"] == 0
                break
            if event["type"] == "COUNTDOWN_TICK":
                assert event["countdown_id"] in identifiers
                assert 0 < event["remaining_seconds"] < previous
                previous = event["remaining_seconds"]
            else:
                assert event["type"] == "LOBBY_UPDATED" and event["phase"] == "IN_GAME"
                assert {p["user_id"]: p["player_number"] for p in event["players"]} == number_map
        if client is host:
            countdown_ms = (time.monotonic() - started) * 1000
            assert 9950 <= countdown_ms <= 15000, countdown_ms
            metrics["countdown_ms"] = round(countdown_ms, 2)
        first = client.receive("SELECTION_QUESTION")
        if client is host:
            selection_seen = time.monotonic()
            metrics["question_delivery_ms"] = round((selection_seen - started) * 1000 - countdown_ms, 2)
        assert "correct_choice" not in first["payload"]
        assert first["payload"]["timeout_seconds"] == 15
        selections.append(first)
    assert all(frame == selections[0] for frame in selections)
    metrics.update(ready=count, countdown=count, started=count,
                   unique_numbers=len(set(number_map.values())), match_starts=1)

    def identifiers(event):
        return dict(match_id=event["match_id"],
                    selection_attempt=event["payload"]["selection_attempt"],
                    question_id=event["payload"]["question_id"])

    current = identifiers(selections[0])
    wrong = 0
    if selection_mode in ("retry", "multi-retry"):
        retries = 3 if selection_mode == "multi-retry" else 1
        for retry in range(retries):
            old = current
            if retry != 1:  # second attempt in multi-retry: everybody times out
                for client in clients:
                    assert client.request("SELECTION_ANSWER", choice="B", **current)["status"] == "ok"
                wrong += count
            for client in clients:
                notice = client.receive("SELECTION_RETRY", 18)
                assert notice["selection_attempt"] == old["selection_attempt"]
            questions = [client.receive("SELECTION_QUESTION") for client in clients]
            assert all(q == questions[0] for q in questions)
            current = identifiers(questions[0])
            assert current["selection_attempt"] == old["selection_attempt"] + 1
            assert current["question_id"] != old["question_id"]
            stale = host.request("SELECTION_ANSWER", choice="A", **old)
            assert stale["error"]["code"] == "STALE_SELECTION"
        selection_seen = time.monotonic()

    def submit(entry):
        i, client = entry
        sent = time.monotonic()
        answer = client.request("SELECTION_ANSWER", choice="A", **current)
        assert answer["status"] == "ok"
        return (answer["payload"]["reception_sequence"], ids[i],
                (time.monotonic() - sent) * 1000)

    entries = list(enumerate(clients))
    if selection_mode == "burst":
        barrier = Barrier(count)
        def simultaneous(entry):
            barrier.wait(8)
            return submit(entry)
        with ThreadPoolExecutor(max_workers=count) as pool:
            receipts = list(pool.map(simultaneous, entries))
    elif selection_mode == "boundary":
        assert host.request("SELECTION_ANSWER", choice="B", **current)["status"] == "ok"
        wrong = 1
        time.sleep(max(0, selection_seen + 14.5 - time.monotonic()))
        receipts = [submit(entry) for entry in entries[1:]]
    else:
        receipts = [submit(entry) for entry in entries]
    winner = min(receipts)[1]
    assert len({seq for seq, _, _ in receipts}) == len(receipts)
    duplicate = host.request("SELECTION_ANSWER", choice="B", **current)
    assert duplicate["error"]["code"] == "ALREADY_SUBMITTED"
    assigned = []
    for client in clients:
        role = client.receive("ROLE_ASSIGNED", 23)
        if client is host:
            role_seen = time.monotonic()
        assigned.append(role)
        assert role["payload"]["main_user_id"] == winner
        assert role["payload"]["announcement_seconds"] == 5
        roster = role["payload"]["players"]
        assert {p["user_id"]: p["player_number"] for p in roster} == number_map
        assert {p["user_id"] for p in roster if p["role"] == "MAIN"} == {winner}
        assert sum(p["role"] == "SUB" for p in roster) == count - 1
        assert all(p["score_units"] == 0 for p in roster)
    assert all(role == assigned[0] for role in assigned)
    role_delivered_ms = (time.monotonic() - role_seen) * 1000
    assert scalar(db, "SELECT count(*) FROM rounds") == 0
    late = host.request("SELECTION_ANSWER", choice="A", **current)
    assert late["error"]["code"] == "TIMEOUT"
    questions = []
    for client in clients:
        questions.append(client.receive("ROUND_STARTED"))
        if client is host:
            announcement_ms = (time.monotonic() - role_seen) * 1000
    assert all(q == questions[0] for q in questions)
    assert questions[0]["payload"]["round_id"] == 1
    assert 4800 <= announcement_ms <= 8000, announcement_ms
    elapsed_selection_ms = (role_seen - selection_seen) * 1000
    assert 14000 <= elapsed_selection_ms <= 18000, elapsed_selection_ms
    latencies = sorted(elapsed for _, _, elapsed in receipts)
    metrics.update(selection_mode=selection_mode, selection_attempts=current["selection_attempt"],
                   selection_wrong=wrong, selection_timeout=count if selection_mode == "multi-retry" else 0,
                   selection_received=count, selection_valid=len(receipts)+wrong,
                   role_received=count, main=1, sub=count-1,
                   selection_ms=round(elapsed_selection_ms, 2),
                   announcement_ms=round(announcement_ms, 2),
                   role_drain_ms=round(role_delivered_ms, 2),
                   selection_ack_p95_ms=round(latencies[int((count-1)*.95)], 2),
                   largest_bytes=max(client.largest for client in clients),
                   invalid_json=0, missing_lf=0)
    if selection_only:
        return metrics
    round_payload = questions[0]["payload"]
    assert round_payload["sub_timeout_seconds"] == 15 and round_payload["main_timeout_seconds"] == 30
    params = dict(match_id=questions[0]["match_id"], **{
        k: round_payload[k] for k in ("round_id", "phase_id", "question_id")})
    round_seen = time.monotonic()
    assert host.request("ANSWER_SUBMIT", "ANSWER_ACK", choice="A",
                        **{**params, "question_id": params["question_id"]+1})["error"]["code"] == "INVALID_ROUND"
    rollback = gameplay.startswith("db-error")
    if rollback:
        gameplay = {"db-error": "correct", "db-error-wrong": "wrong", "db-error-skip": "skip"}[gameplay]
        with sqlite3.connect(db) as connection:
            connection.execute("DROP TABLE game_logs")
    wrong = set([uid for uid in ids if uid != winner][:max(1, min(2, count-2))])
    if gameplay == "skip-all-wrong":
        wrong = set(ids) - {winner}
    skip = gameplay.startswith("skip")
    if skip:
        main = clients[ids.index(winner)]
        sub = clients[ids.index(next(iter(wrong)))]
        assert sub.request("SKIP_REQUEST", "SKIP_RESULT", **params)["error"]["code"] == "INVALID_ROLE"
        main.send("SKIP_REQUEST", **params)
        main.send("SKIP_REQUEST", **params)
        main.send("ANSWER_SUBMIT", choice="A", **params)
        ack = main.receive("SKIP_RESULT")
        assert ack["status"] == "ok" and ack["payload"]["skip_remaining"] == 0
        assert main.receive("SKIP_RESULT")["error"]["code"] == "SKIP_USED"
        assert main.receive("ANSWER_ACK")["error"]["code"] == "ALREADY_SUBMITTED"
    answers_expected = {
        uid: ("B" if uid in wrong or (uid == winner and gameplay == "wrong") else "A")
        for uid in ids if not (skip and uid == winner) and
        (gameplay != "timeout" or (uid != winner and uid not in wrong))
    }
    receipts_round = []
    ack_round_ms = []
    def send_round(entry):
        uid, client = entry
        choice = answers_expected[uid]
        began = time.monotonic()
        ack = client.request("ANSWER_SUBMIT", "ANSWER_ACK", choice=choice, **params)
        ack_round_ms.append((time.monotonic()-began)*1000)
        assert ack["status"] == "ok"
        if gameplay == "timeout":
            receipts_round.append((ack["payload"]["reception_sequence"],uid))
    entries = [(uid, client) for uid, client in zip(ids, clients) if uid in answers_expected]
    if gameplay == "timeout":
        if entries:
            gate = Barrier(len(entries))
            def send_together(entry):
                gate.wait(8)
                send_round(entry)
            with ThreadPoolExecutor(max_workers=len(entries)) as pool:
                list(pool.map(send_together, entries))
        time.sleep(max(0, round_seen + 15.25 - time.monotonic()))
        late_sub = clients[ids.index(next(iter(wrong)))]
        assert late_sub.request("ANSWER_SUBMIT", "ANSWER_ACK", choice="A",
                                **params)["error"]["code"] == "TIMEOUT"
    else:
        for entry in entries:
            send_round(entry)
    if rollback:
        for client in clients:
            assert client.receive("ERROR")["error"]["code"] == "ROUND_FINALIZATION_FAILED"
        assert scalar(db, "SELECT count(*) FROM rounds") == 0
        assert scalar(db, "SELECT count(*) FROM answers") == 0
        return {**metrics, "gameplay": gameplay, "rolled_back": True}
    outcome = "MAIN_SKIPPED" if skip else "MAIN_CORRECT" if gameplay == "correct" else "MAIN_WRONG"
    correct_subs = sum(choice == "A" for uid, choice in answers_expected.items() if uid != winner)
    pool = 10 * len(wrong) if outcome != "MAIN_CORRECT" else 0
    expected_scores = {
        uid: (10 + 10 * len(wrong) if uid == winner and outcome == "MAIN_CORRECT" else
              10 + (pool // correct_subs) if uid != winner and answers_expected.get(uid) == "A"
              else 0) for uid in ids
    }

    eliminated = wrong | ({winner} if outcome == "MAIN_WRONG" else set())
    if gameplay == "timeout":
        # Choose the winner of the concurrent gameplay SUB receipts from ACKs.
        successor = min(receipts_round)[1] if receipts_round else None
    else:
        successor = next((uid for uid in ids if uid != winner and uid not in wrong), None)
    score_by_id = {}
    expected_result = None
    successor_observers = []
    for client in clients:
        result = client.receive("ROUND_RESULT", 68)
        if client is host:
            result_seen = time.monotonic()
            if gameplay == "timeout":
                assert 29.5 <= result_seen - round_seen <= 33
        assert result["payload"]["outcome"] == outcome
        assert result["payload"]["correct_choice"] == "A"
        assert result["payload"]["main_timeout"] == (gameplay == "timeout")
        assert result["payload"]["pool"] == pool
        assert result["payload"]["discarded"] == (pool % correct_subs if correct_subs else 0)
        assert result["payload"]["announcement_seconds"] == 5
        deltas = result["payload"]["deltas"]
        assert len(deltas) == count and {d["user_id"] for d in deltas} == set(ids)
        if expected_result is None:
            expected_result = result
        assert result == expected_result
        assert result["payload"]["active_count"] == count - len(eliminated)
        assert {d["user_id"] for d in deltas if d["status"] == 2} == eliminated
        assert all(d["bring_home"] == (0 if d["user_id"] in eliminated else None) for d in deltas)
        assert result["payload"]["pending_end"] == (correct_subs == 0 or (outcome == "MAIN_WRONG" and correct_subs == 1))
        scores = client.receive("SCORE_UPDATED")
        score_items = scores["payload"]["scores"]
        assert len(score_items) == count and {p["user_id"] for p in score_items} == set(ids)
        score_by_id = {p["user_id"]: p["score"] for p in score_items}
        assert {p["user_id"]: p["username"] for p in score_items} == expected_players
        assert score_by_id == {d["user_id"]: d["new_score"] for d in deltas}
        assert score_by_id == expected_scores

    for uid, client in zip(ids, clients):
        if uid in eliminated:
            assert client.receive("PLAYER_ELIMINATED")["bring_home"] == 0
        end = client.receive("ROUND_ANNOUNCEMENT_ENDED")
        assert end["round_id"] == params["round_id"]
        if client is host:
            result_ms = (time.monotonic() - result_seen) * 1000
            assert 4800 <= result_ms <= 7500, result_ms
        if uid in eliminated:
            if len(eliminated) == count:
                client.receive("MATCH_ENDED_NO_WINNER")
            assert client.receive("RETURN_HOME")["reason"] == "ELIMINATED"
            assert client.request("ANSWER_SUBMIT", "ANSWER_ACK", choice="A", **params)["error"]["code"] == "UNAUTHORIZED"
            assert client.request("SKIP_REQUEST", "SKIP_RESULT", **params)["error"]["code"] == "UNAUTHORIZED"
        elif outcome == "MAIN_WRONG":
            change = client.receive("MAIN_CHANGED")
            assert change["main_user_id"] == successor
            assert change["score"] == expected_scores[successor]
            assert change["player_number"] == number_map[successor]
            assert change["skip_remaining"] == 1
            assert change["announcement_seconds"] == (5 if correct_subs > 1 else 0)
            successor_observers.append(client)

    if outcome == "MAIN_WRONG" and correct_subs > 1:
        for client in successor_observers:
            assert client.receive("MAIN_ANNOUNCEMENT_ENDED")["main_generation"] == 2

    with sqlite3.connect(db) as conn:
        answers = conn.execute(
            "SELECT user_id, choice, is_correct FROM answers WHERE match_id=? AND round_id=?",
            (int(params["match_id"]), int(params["round_id"])),
        ).fetchall()
        assert {uid: choice for uid, choice, _ in answers} == answers_expected
        assert len(answers) == len(answers_expected)
        assert sum(row[2] for row in answers) == sum(c == "A" for c in answers_expected.values())
        assert conn.execute("SELECT count(*) FROM rounds").fetchone()[0] == 1
        assert conn.execute("SELECT count(*) FROM login_sessions WHERE is_active=1").fetchone()[0] == count
        assert conn.execute("SELECT count(*) FROM game_logs WHERE event_type='ROUND_EVALUATED_V13'").fetchone()[0] == 1
        saved_result = json.loads(conn.execute(
            "SELECT description FROM game_logs WHERE event_type='ROUND_EVALUATED_V13'"
        ).fetchone()[0])
        assert saved_result == expected_result
        transfers = conn.execute(
            "SELECT from_user_id, to_user_id, amount_units FROM score_transfers"
        ).fetchall()
        for uid in ids:
            delta = sum(amount * ((to_id == uid) - (from_id == uid))
                        for from_id, to_id, amount in transfers)
            assert delta == score_by_id[uid]
        assert conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok"

    metrics.update(question=count, submitted=len(answers_expected), result=count, scores=count,
                   gameplay=gameplay, pool=pool, discarded=pool % correct_subs if correct_subs else 0,
                   eliminated=len(eliminated), active=count-len(eliminated),
                   announcement_result_ms=round(result_ms, 2),
                   invalid_json=0, missing_lf=0,
                   largest_bytes=max(client.largest for client in clients))
    if ack_round_ms:
        metrics["round_ack_ms"] = quantiles(ack_round_ms)
    return metrics


def queue_stats(log_path):
    samples = []
    for line in log_path.read_text(encoding="utf-8", errors="replace").splitlines():
        _, marker, fields = line.partition("ARENA_QUEUE ")
        if marker:
            sample = {key: int(value) for key, value in re.findall(r"(\w+)=(\d+)", fields)}
            if "send_ns" in sample:
                samples.append(sample)
    if not samples:
        return {}
    result = {key: max(sample[key] for sample in samples)
              for key in samples[0] if key != "route"}
    result["chat_drops"] = sum(sample["chat_drops"] for sample in samples)
    return result


def run_stage(count, selection_mode="ordered", selection_only=False, gameplay="correct",
              ready_burst=False):
    with tempfile.TemporaryDirectory(prefix="arena08b-") as directory:
        db = Path(directory) / "test.db"
        with socket.socket() as reserved:
            reserved.bind(("127.0.0.1", 0))
            port = reserved.getsockname()[1]
        log = Path(directory) / "server.log"
        with log.open("wb") as out:
            server = subprocess.Popen([ROOT / "bin/server", str(port), db],
                                      stdout=out, stderr=subprocess.STDOUT)
        try:
            deadline = time.monotonic() + 8
            while True:
                assert server.poll() is None
                try:
                    with socket.create_connection(("127.0.0.1", port), timeout=.2):
                        break
                except OSError:
                    assert time.monotonic() < deadline
                    time.sleep(.05)
            while resources(server, port)["threads"] != 3:
                assert time.monotonic() < deadline
                time.sleep(.05)
            seed_selection(db)
            with ExitStack() as stack:
                metrics = exercise(server, port, db, count, stack, selection_mode, selection_only,
                                   gameplay, ready_burst)
            deadline = time.monotonic() + 8
            while True:
                final = resources(server, port)
                if final["threads"] == 3 and final["tcp"] == 0:
                    break
                assert time.monotonic() < deadline, final
                time.sleep(.05)
            metrics["after"] = final
            fifo = queue_stats(log)
            if fifo:
                metrics["fifo"] = fifo
            print(json.dumps(metrics), flush=True)
        finally:
            if server.poll() is None:
                server.terminate()
                try:
                    server.wait(4)
                except subprocess.TimeoutExpired:
                    server.kill()
                    server.wait(4)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sizes", type=int, nargs="+")
    parser.add_argument("--selection-mode", choices=("ordered", "retry", "multi-retry", "burst", "boundary"),
                        default="ordered")
    parser.add_argument("--gameplay", choices=("correct", "wrong", "timeout", "skip", "skip-all-wrong", "db-error", "db-error-wrong", "db-error-skip"), default="correct")
    parser.add_argument("--selection-only", action="store_true")
    parser.add_argument("--ready-burst", action="store_true")
    args = parser.parse_args()
    if any(n < 2 or n > 100 for n in args.sizes):
        parser.error("sizes must be between 2 and 100")
    for size in args.sizes:
        run_stage(size, args.selection_mode, args.selection_only, args.gameplay,args.ready_burst)


if __name__ == "__main__":
    main()
