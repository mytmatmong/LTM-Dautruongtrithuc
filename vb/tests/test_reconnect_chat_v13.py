"""TCP reconnect, chat, authoritative deadlines and finished-match checks."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
import json
from pathlib import Path
from secrets import token_hex
import socket
import sqlite3
import struct
import subprocess
import tempfile
from threading import Barrier
import time

from selection_fixture import seed_selection
from test_network_broadcast import Client, ROOT, parallel, quantiles, resources


def connect(port, stack):
    client = Client(port)
    stack.callback(client.close)
    return client


def login(client, fields):
    result = client.request("LOGIN", **fields)
    assert result["status"] == "ok", result
    client.token = result["session_id"]
    return result["payload"]["user_id"]


def chat(client, message, expected=None, **extra):
    client.send("CHAT_SEND", message=message, **extra)
    if expected:
        response = client.receive("CHAT_RESULT")
        assert response["error"]["code"] == expected, response
        return
    event = client.receive("CHAT_EVENT")
    assert event["message"] == message
    assert client.receive("CHAT_RESULT")["status"] == "ok"
    return event


def run(count, successor=False, before_stop=None):
    with tempfile.TemporaryDirectory(prefix="arena14-") as directory, ExitStack() as cleanup:
        db = Path(directory) / "arena.db"
        with socket.socket() as reserve:
            reserve.bind(("127.0.0.1", 0))
            port = reserve.getsockname()[1]
        with (Path(directory) / "server.log").open("wb") as log:
            server = subprocess.Popen([ROOT / "bin/server", str(port), db],
                                      stdout=log, stderr=subprocess.STDOUT)
        def stop():
            if server.poll() is None:
                server.terminate()
                try:
                    server.wait(5)
                except subprocess.TimeoutExpired:
                    server.kill()
                    server.wait(5)
        cleanup.callback(stop)
        if before_stop:
            cleanup.callback(before_stop, server, port)
        deadline = time.monotonic() + 7
        while True:
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=.2):
                    break
            except OSError:
                assert server.poll() is None and time.monotonic() < deadline
                time.sleep(.03)
        while resources(server, port)["threads"] != 3:
            assert time.monotonic() < deadline
            time.sleep(.02)
        seed_selection(db)
        clients = [connect(port, cleanup) for _ in range(count)]
        auth = [dict(username="p14_" + token_hex(5), password="Test-account-42") for _ in clients]

        def register(i):
            assert clients[i].request("REGISTER", **auth[i])["status"] == "ok"
            return login(clients[i], auth[i])

        ids = parallel(register, list(range(count)))
        if count == 100:
            with socket.create_connection(("127.0.0.1", port), timeout=3) as extra:
                assert extra.recv(1) == b""
        host = clients[0]
        assert host.request("JOIN_LOBBY")["status"] == "ok"
        for client in clients[1:]:
            assert client.request("JOIN_LOBBY")["status"] == "ok"
        for client in clients:
            state = client.until("LOBBY_UPDATED", {"LOBBY_UPDATED"},
                                 lambda m: m["player_count"] == count)
            assert state["phase"] == "WAITING"
        match = state["match_id"]
        old_numbers = {p["user_id"]:p["player_number"] for p in state["players"]}
        host.send("GET_MATCH_STATE", match_id=match)
        assert host.receive("MATCH_STATE")["phase"] == "WAITING"
        assert host.receive("GET_MATCH_STATE_RESULT")["status"] == "ok"
        reconnect_ms = []
        rejected = []

        def wait_for_slots(slots=1):
            if count < 100:
                return
            cutoff = time.monotonic() + 3
            status = Path(f"/proc/{server.pid}/status")
            while True:
                threads = next(int(line.split()[1]) for line in status.read_text().splitlines()
                               if line.startswith("Threads:"))
                if threads <= count + 3 - slots:
                    return
                assert time.monotonic() < cutoff, "TCP worker did not release its slot"
                time.sleep(.01)

        def reconnect(i, error=None, close=True):
            old = clients[i]
            if close:
                old.close()
                wait_for_slots()
            new = connect(port, cleanup)
            clients[i] = new
            assert login(new, auth[i]) == ids[i]
            begin = time.monotonic()
            new.send("RECONNECT", match_id=match)
            if error:
                response = new.receive("RECONNECT_RESULT")
                assert response["error"]["code"] == error, response
                rejected.append(error)
                return None
            snapshot = new.receive("MATCH_STATE")
            assert new.receive("RECONNECT_RESULT")["status"] == "ok"
            reconnect_ms.append((time.monotonic()-begin)*1000)
            assert snapshot["you"]["user_id"] == ids[i]
            assert snapshot["you"]["player_number"] == old_numbers[ids[i]]
            assert "session_id" not in json.dumps(snapshot) and "password" not in json.dumps(snapshot)
            return snapshot

        text = 'Ch\u00e0o \u0110\u1ea5u tr\u01b0\u1eddng "100" \\'
        begin = time.monotonic()
        assert chat(host, text, username="fake", user_id=-1)["user_id"] == ids[0]
        chat_ms = (time.monotonic()-begin)*1000
        for client in clients[1:]:
            assert client.receive("CHAT_EVENT")["message"] == text
        chat(host, "again", "RATE_LIMITED")
        chat(host, "x"*513, "INVALID_MESSAGE")
        chat(host, "\n", "INVALID_MESSAGE")

        for client in clients:
            client.send("SET_READY", ready=True)
            assert client.until("SET_READY_RESULT", {"LOBBY_UPDATED"})["status"] == "ok"
        host.send("START_GAME")
        allowed = {"START_GAME_RESULT","LOBBY_UPDATED","COUNTDOWN_STARTED","COUNTDOWN_TICK","GAME_STARTED"}
        host.until("COUNTDOWN_STARTED", allowed)
        host.send("GET_MATCH_STATE", match_id=match)
        countdown = host.until("MATCH_STATE", {"COUNTDOWN_TICK"})
        assert countdown["phase"] == "COUNTDOWN" and 0 < countdown["remaining_ms"] <= 10000
        assert host.receive("GET_MATCH_STATE_RESULT")["status"] == "ok"
        selections = [client.until("SELECTION_QUESTION", allowed) for client in clients]
        current = selections[0]["payload"]
        selection_params = dict(match_id=match, selection_attempt=current["selection_attempt"],
                                question_id=current["question_id"])
        assert host.request("SELECTION_ANSWER", choice="A", **selection_params)["status"] == "ok"
        chat(host, "locked", "CHAT_LOCKED")
        old_route = clients[1]
        snapshot = reconnect(1, close=(count == 100))
        assert snapshot["phase"] == "SELECTING_MAIN" and snapshot["question"]["payload"]["question_id"] == current["question_id"]
        if count < 100:
            old_route.socket.settimeout(3)
            assert old_route.stream.read(1) == b""
        for client in clients:
            assert client.receive("ROLE_ASSIGNED",18)["payload"]["main_user_id"] == ids[0]
        main_announcement = reconnect(0)
        assert main_announcement["phase"] == "ANNOUNCING_MAIN"
        assert main_announcement["you"]["skip_remaining"] == 1 and main_announcement["question"] is None
        host = clients[0]

        for client in clients:
            started = client.receive("ROUND_STARTED")
        q = started["payload"]
        started_at = time.monotonic()
        params = dict(match_id=match, **{k:q[k] for k in ("round_id","phase_id","question_id")})
        chat(host, "locked again", "CHAT_LOCKED")
        clients[1].request("ANSWER_SUBMIT","ANSWER_ACK",choice="A",**params)
        confirmed = reconnect(1)
        assert confirmed["phase"] == "ROUND_ACTIVE" and confirmed["you"]["confirmed"]
        assert confirmed["question"]["payload"]["question_id"] == q["question_id"]
        assert "correct_choice" not in json.dumps(confirmed)
        assert clients[1].request("ANSWER_SUBMIT","ANSWER_ACK",choice="B",**params)["error"]["code"] == "ALREADY_SUBMITTED"
        old_token = host.token
        host.close()
        wait_for_slots()
        # A token supplied by an unauthenticated connection cannot rebind a seat.
        intruder = connect(port, cleanup)
        intruder.token = old_token
        assert intruder.request("RECONNECT",match_id=match)["error"]["code"] == "UNAUTHORIZED"
        intruder.close()
        wait_for_slots()
        rejected.append("UNAUTHORIZED")
        main = reconnect(0)
        assert main["phase"] == "ROUND_ACTIVE" and 0 < main["remaining_ms"] < 30000
        assert main["you"]["skip_remaining"] == 1
        host = clients[0]

        late = count-1 if count > 2 else None
        group = list(range(2, min(count-1,7))) if count > 2 else []
        for i in group:
            clients[i].socket.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))
            clients[i].abort()
        if group:
            wait_for_slots(len(group))
            snapshots = parallel(lambda i: reconnect(i,close=False),group)
            assert all(x["phase"] == "ROUND_ACTIVE" and 0 < x["remaining_ms"] < 15000 for x in snapshots)
        for i in range(2,count):
            if i != late:
                assert clients[i].request("ANSWER_SUBMIT","ANSWER_ACK",choice="A",**params)["status"] == "ok"
        if late is not None:
            clients[late].close()
            time.sleep(max(0,started_at+15.3-time.monotonic()))
            reconnect(late,"DEADLINE_PASSED",close=False)
        assert host.request("ANSWER_SUBMIT","ANSWER_ACK",choice="B" if successor else "A",
                            **params)["status"] == "ok"
        active = list(range(count)) if late is None else list(range(count-1))
        for i in active:
            clients[i].receive("ROUND_RESULT")
            clients[i].receive("SCORE_UPDATED")
        after_result = reconnect(1)
        assert after_result["phase"] == "ROUND_ANNOUNCING" and after_result["result"]["type"] == "ROUND_RESULT"
        assert after_result["you"]["score"] == (10 + 10//(count-2) if successor else 10)
        if late is not None:
            reconnect(late,"ELIMINATED")
            chat(clients[late],"blocked","NOT_IN_ROOM")

        if successor:
            clients[0].receive("PLAYER_ELIMINATED")
            active.remove(0)
        # Every eligible player sends a message in the same result window.
        for i in active:
            clients[i].send("CHAT_SEND",message=f"result-{i}")
        for i in active:
            seen = set()
            accepted = False
            while len(seen) < len(active) or not accepted:
                event = clients[i].read()
                if event["type"] == "CHAT_RESULT":
                    assert event["status"] == "ok", event
                    accepted = True
                else:
                    assert event["type"] == "CHAT_EVENT" and event["scope"] == "ROUND_RESULT", event
                    seen.add(event["message"])
            assert seen == {f"result-{n}" for n in active}
        for i in active:
            clients[i].receive("ROUND_ANNOUNCEMENT_ENDED")
        main_index = 1 if successor else 0
        if successor:
            clients[0].receive("ROUND_ANNOUNCEMENT_ENDED")
            clients[0].receive("RETURN_HOME")
            for i in active:
                assert clients[i].receive("MAIN_CHANGED")["main_user_id"] == ids[1]
            snapshot = reconnect(1)
            assert snapshot["phase"] == "ANNOUNCING_SUCCESSOR"
            assert snapshot["main_generation"] == 2 and snapshot["you"]["skip_remaining"] == 1
            for i in active:
                clients[i].receive("MAIN_ANNOUNCEMENT_ENDED")
        for i in active:
            current_round = clients[i].receive("ROUND_STARTED")
        params = dict(match_id=match, **{k:current_round["payload"][k] for k in ("round_id","phase_id","question_id")})
        host = clients[main_index]
        assert host.request("SKIP_REQUEST","SKIP_RESULT",**params)["status"] == "ok"
        skipped = reconnect(main_index)
        assert skipped["you"]["skipped"] and skipped["you"]["confirmed"] and skipped["you"]["skip_remaining"] == 0
        host = clients[main_index]
        assert host.request("SKIP_REQUEST","SKIP_RESULT",**params)["error"]["code"] == "SKIP_USED"
        subs = [i for i in active if i != main_index]
        gate = Barrier(len(subs))
        def answer_together(i):
            gate.wait(8)
            client = clients[i]
            client.send("CHAT_SEND",message="blocked during second round")
            client.send("ANSWER_SUBMIT",choice="B",**params)
            assert client.receive("CHAT_RESULT")["error"]["code"] == "CHAT_LOCKED"
            assert client.receive("ANSWER_ACK")["status"] == "ok"
        with ThreadPoolExecutor(max_workers=len(subs)) as workers:
            list(workers.map(answer_together, subs))
        for i in active:
            client = clients[i]
            assert client.receive("ROUND_RESULT")["payload"]["outcome"] == "MAIN_SKIPPED"
            client.receive("SCORE_UPDATED")
            if i != main_index:
                client.receive("PLAYER_ELIMINATED")
            client.receive("ROUND_ANNOUNCEMENT_ENDED")
            if i != main_index:
                client.receive("RETURN_HOME")
        final = host.receive("GAME_FINISHED")["payload"]
        assert final["reason"] == "MAIN_SKIPPED_LAST_SUB" and final["winner_user_id"] == ids[main_index]
        assert final["total_rounds"] == 2
        before_skip = (10 + 10//(count-2) if successor else 20 if late is not None else 10)
        home = before_skip - before_skip//2
        assert [(p["user_id"],p["bring_home"],p["rank"]) for p in final["final_scores"]] == [
            (ids[main_index],home,1)
        ]
        assert chat(host, "good game")["scope"] == "POSTGAME"
        assert host.request("RECONNECT",match_id=match)["error"]["code"] == "MATCH_NOT_ACTIVE"
        rejected.append("MATCH_NOT_ACTIVE")
        with sqlite3.connect(db) as conn:
            assert conn.execute("SELECT status FROM matches").fetchone()[0] == "FINISHED"
            assert conn.execute("SELECT count(*) FROM match_placements").fetchone()[0] == count
            assert conn.execute("SELECT user_id,bring_home,rank FROM match_placements WHERE rank IS NOT NULL").fetchall() == [
                (ids[main_index],home,1)
            ]
            assert conn.execute("SELECT count(*) FROM rounds").fetchone()[0] == 2
            assert conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        print(json.dumps(dict(initial=count,reconnect_ok=len(reconnect_ms),rejects=rejected,
                             reconnect_max_ms=round(max(reconnect_ms),2),
                             reconnect_latency_ms=quantiles(reconnect_ms),chat_ms=round(chat_ms,2),
                             resources=resources(server,port),final_recipients=1,
                             largest_bytes=max(c.largest for c in clients))),flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--successor", action="store_true")
    parser.add_argument("sizes", type=int, nargs="+")
    args = parser.parse_args()
    if args.successor and any(n < 4 for n in args.sizes):
        parser.error("--successor needs at least four players")
    for size in args.sizes:
        run(size, args.successor)
