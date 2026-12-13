"""P15 history, standings, migration and contention tests over the C TCP server."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager, ExitStack
import json
import os
from pathlib import Path
from secrets import token_hex
import socket
import sqlite3
import subprocess
import tempfile
from threading import Barrier, Event, Thread
import time

from selection_fixture import seed_selection
from test_match_lifecycle_v13 import play
from test_network_broadcast import Client, ROOT, parallel, resources


@contextmanager
def server_at(db, binary=ROOT / "bin/server", log_path=None):
    with socket.socket() as reserved:
        reserved.bind(("127.0.0.1", 0))
        port = reserved.getsockname()[1]
    with (log_path.open("w+b") if log_path else tempfile.TemporaryFile()) as log:
        server = subprocess.Popen([binary, str(port), db], stdout=log, stderr=subprocess.STDOUT)
        try:
            deadline = time.monotonic() + 8
            while True:
                try:
                    with socket.create_connection(("127.0.0.1",port),timeout=.25):
                        break
                except OSError:
                    if server.poll() is not None or time.monotonic() >= deadline:
                        log.seek(0)
                        raise AssertionError(log.read().decode(errors="replace"))
                    time.sleep(.04)
            yield server, port
            assert server.poll() is None
        finally:
            if server.poll() is None:
                server.terminate()
                try:
                    server.wait(5)
                except subprocess.TimeoutExpired:
                    server.kill()
                    server.wait(5)


def accounts(port, count, stack, existing=None):
    clients = [Client(port) for _ in range(count)]
    for client in clients:
        stack.callback(client.close)
    fields = existing or [dict(username="p15_" + token_hex(5), password="Fixture-Account-123")
                          for _ in clients]
    def authenticate(i):
        client = clients[i]
        if existing is None:
            assert client.request("REGISTER", **fields[i])["status"] == "ok"
        reply = client.request("LOGIN", **fields[i])
        assert reply["status"] == "ok"
        client.token = reply["session_id"]
        return reply["payload"]["user_id"]
    return clients, parallel(authenticate, list(range(count))), fields


def query(client, request, expected=None, **data):
    responses = dict(GET_MATCH_HISTORY="MATCH_HISTORY_RESULT",
                     GET_MATCH_DETAIL="MATCH_DETAIL_RESULT",
                     GET_LEADERBOARD="LEADERBOARD_RESULT")
    answer = client.request(request, responses[request], **data)
    if expected:
        assert answer["error"]["code"] == expected, answer
        return None
    assert answer["status"] == "ok", answer
    page = answer["payload"]
    assert page["count"] == len(page["rows"])
    assert all(key not in json.dumps(page) for key in ("password_hash","session_id","correct_choice","options_json"))
    return page


def inspect(db):
    with sqlite3.connect(db) as conn:
        assert conn.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
        assert conn.execute("PRAGMA foreign_key_check").fetchall() == []
        return conn.execute("PRAGMA user_version").fetchone()[0]


def actual(db, count, repeats):
    with server_at(db) as (_, port), ExitStack() as cleanup:
        clients, ids, credentials = accounts(port,count,cleanup)
        outsider = None
        if count < 100:
            outsider = accounts(port,1,cleanup)[0][0]
        with sqlite3.connect(db) as conn:
            conn.execute("PRAGMA foreign_keys=ON")
        seed_selection(db, 26)
        assert query(clients[0],"GET_MATCH_HISTORY")["rows"] == []
        assert query(clients[0],"GET_LEADERBOARD")["rows"] == []
        unauth = None
        if outsider:
            unauth = Client(port)
            cleanup.callback(unauth.close)
            unauth.token = clients[0].token
            query(unauth,"GET_MATCH_HISTORY","UNAUTHORIZED")
            unauth.close()
        assert query(clients[0],"GET_MATCH_HISTORY","INVALID_PAGE",limit=51) is None
        query(clients[0],"GET_MATCH_HISTORY","INVALID_PAGE",offset="0")
        query(clients[0],"GET_MATCH_HISTORY","INVALID_PAGE",offset=-1)
        query(clients[0],"GET_MATCH_DETAIL","INVALID_INPUT", match_id="1, 2")
        query(clients[0],"GET_MATCH_DETAIL","INVALID_INPUT", match_id=1, section="unexpected")
        outcomes = []
        observed = []
        allowed_totals = {()}
        errors = []
        for match_id, mode in enumerate(("elim","sole","sole")[:repeats],1):
            done = Event()
            def monitor():
                try:
                    while not done.wait(.15):
                        page = query(outsider,"GET_LEADERBOARD")
                        observed.append(tuple(sorted((r["user_id"],r["total_points"]) for r in page["rows"])))
                        query(outsider,"GET_MATCH_DETAIL","MATCH_NOT_AVAILABLE",match_id=match_id,section="ROUNDS")
                except Exception as error:
                    errors.append(error)
            watcher = Thread(target=monitor) if outsider else None
            if watcher: watcher.start()
            try:
                outcomes.append(play(clients,ids,db,mode,match_id))
            finally:
                done.set()
                if watcher: watcher.join(10)
            assert not errors, errors
            with sqlite3.connect(db) as conn:
                allowed_totals.add(tuple(conn.execute(
                    "SELECT user_id,SUM(bring_home) FROM match_placements GROUP BY user_id "
                    "HAVING SUM(bring_home)>0 ORDER BY user_id")))
        assert set(observed) <= allowed_totals
        with sqlite3.connect(db) as conn:
            assert conn.execute("SELECT count(*) FROM match_start_members").fetchone()[0] == count*repeats
            assert conn.execute("SELECT count(*) FROM game_logs WHERE event_type='MAIN_SELECTED_V13'").fetchone()[0] == repeats
            assert conn.execute("SELECT count(*) FROM matches WHERE status='FINISHED'").fetchone()[0] == repeats
            totals = dict(conn.execute(
                "SELECT user_id,SUM(bring_home) FROM match_placements GROUP BY user_id HAVING SUM(bring_home)>0"))
        board = query(clients[0],"GET_LEADERBOARD")["rows"]
        assert {r["user_id"]:r["total_points"] for r in board} == totals
        assert all(r["rank"] == 1+sum(v>r["total_points"] for v in totals.values()) for r in board)
        if repeats == 3:
            assert [r["rank"] for r in board] == [1,1]
        for index,client in enumerate(clients):
            rows = query(client,"GET_MATCH_HISTORY",user_id=ids[(index+1)%count])["rows"]
            assert [row["match_id"] for row in rows] == list(range(repeats,0,-1))
            personal = query(client,"GET_MATCH_DETAIL",match_id=1,section="MY_RESULT")["rows"][0]
            assert personal["user_id"] == ids[index]
        details = query(clients[-1],"GET_MATCH_DETAIL",match_id=1,section="ROUNDS")
        assert details["rows"][0]["outcome"] == "MAIN_CORRECT"
        assert query(clients[0],"GET_MATCH_DETAIL",match_id=1,section="PLAYERS",limit=1)["has_more"]
        assert query(clients[0],"GET_MATCH_HISTORY",offset=repeats)["rows"] == []
        if repeats == 3:
            assert play(clients,ids,db,"db-error",4,db_fault="trigger")["rollback"]
            assert query(clients[0],"GET_LEADERBOARD")["rows"] == board
            query(clients[0],"GET_MATCH_DETAIL","MATCH_NOT_AVAILABLE",match_id=4)
            with sqlite3.connect(db) as conn:
                assert conn.execute("SELECT count(*) FROM match_placements WHERE match_id=4").fetchone()[0] == 0
                assert conn.execute("SELECT count(*) FROM game_logs WHERE match_id=4 "
                                    "AND event_type='MATCH_TECHNICAL_FAILURE'").fetchone()[0] == 1
        print(json.dumps(dict(actual=count,matches=repeats,outcomes=outcomes,observed=len(observed),
                             largest=max(c.largest for c in clients))),flush=True)
    assert inspect(db) == 2
    with server_at(db) as (_, port), ExitStack() as cleanup:
        clients, fresh_ids, _ = accounts(port, count, cleanup, credentials)
        assert fresh_ids == ids
        assert query(clients[0],"GET_LEADERBOARD")["rows"] == board
        assert len(query(clients[-1],"GET_MATCH_HISTORY")["rows"]) == repeats
        if repeats == 3:
            query(clients[-1],"GET_MATCH_DETAIL","MATCH_NOT_AVAILABLE",match_id=4)
        print(f"restart {count} players: standings and history verified",flush=True)


def load(db):
    fixture_placements = int(os.environ.get("ARENA_QA_HISTORY_PLACEMENTS", "10000"))
    assert fixture_placements in (1000, 10000, 100000)
    match_count = fixture_placements // 100
    log = os.environ.get("ARENA_QA_HISTORY_SERVER_LOG")
    with server_at(db, log_path=Path(log) if log else None) as (server,port), ExitStack() as cleanup:
        clients, ids, _ = accounts(port,100,cleanup)
        with sqlite3.connect(db) as conn:
            conn.execute("PRAGMA foreign_keys=ON")
            conn.executemany("INSERT INTO matches(match_id,status,ended_at) VALUES (?,'FINISHED',datetime('now'))",
                             [(n,) for n in range(1,match_count + 1)])
            conn.executemany("INSERT INTO match_outcomes VALUES (?,'FIXTURE',1,1,1,13)",
                             [(n,) for n in range(1,match_count + 1)])
            conn.executemany("INSERT INTO match_placements VALUES (?,?,'fixture',1,1,1,?,?,1)",
                             [(n,uid, (i//2+1)*1000000,(i//2+1)*1000000)
                              for n in range(1,match_count + 1) for i,uid in enumerate(ids)])
            # Non-final and incompatible results must not affect totals.
            for n, (status, rules) in enumerate(
                    (("ACTIVE",13), ("ERROR",13), ("FINISHED",12)), match_count + 1):
                conn.execute("INSERT INTO matches(match_id,status) VALUES(?,?)",(n,status))
                conn.execute("INSERT INTO match_outcomes VALUES(?,'FIXTURE',0,0,0,?)",(n,rules))
                conn.execute("INSERT INTO match_placements VALUES(?,?,'fixture',1,1,1,9999999999,9999999999,1)",
                             (n,ids[0]))
        before = resources(server,port)
        began = time.monotonic()
        query_gate = Barrier(100)
        def check(i):
            query_gate.wait(8)
            start = time.monotonic()
            board = query(clients[i],"GET_LEADERBOARD",offset=(i//10)*10,limit=10)["rows"]
            board_latency = (time.monotonic()-start)*1000
            assert [p["rank"] for p in board] == [2*(j//2)+1 for j in range((i//10)*10,(i//10)*10+10)]
            assert max(p["total_points"] for p in board) <= match_count * 50000000
            query_gate.wait(12)
            start = time.monotonic()
            past = query(clients[i],"GET_MATCH_HISTORY",offset=match_count - 10,limit=10)["rows"]
            history_latency = (time.monotonic()-start)*1000
            assert [row["match_id"] for row in past] == list(range(10,0,-1))
            return board_latency,history_latency
        # WAL readers must observe only committed values while an external writer holds a transaction.
        with sqlite3.connect(db) as writer:
            writer.execute("BEGIN IMMEDIATE")
            writer.execute("UPDATE match_placements SET bring_home=9999999999 WHERE match_id=1 AND user_id=?",
                           (ids[0],))
            with ThreadPoolExecutor(max_workers=100) as pool:
                measured = list(pool.map(check,range(100)))
            writer.rollback()
        end = resources(server,port)
        cpu = (end["cpu_ticks"]-before["cpu_ticks"])/os.sysconf("SC_CLK_TCK")/(time.monotonic()-began)*100
        # Warm the cached page again after rollback, then commit via a second
        # connection. The next TCP request must see the new rank and total.
        assert query(clients[0],"GET_LEADERBOARD",limit=1)["rows"][0]["total_points"] == match_count * 50000000
        with sqlite3.connect(db) as writer:
            new_points = match_count * 60000000
            writer.execute("UPDATE match_placements SET bring_home=? WHERE match_id=1 AND user_id=?",
                           (new_points, ids[0]))
        top = query(clients[0],"GET_LEADERBOARD",limit=1)["rows"][0]
        assert (top["user_id"], top["total_points"], top["rank"]) == (
            ids[0], new_points + (match_count - 1) * 1000000, 1)
        def stats(values):
            values=sorted(values)
            return [round(values[j],2) for j in (49,94,98,99)]
        with sqlite3.connect(db) as conn:
            sql = (
                "SELECT m.match_id,m.started_at,m.ended_at,m.winner_user_id,o.reason,o.total_rounds,"
                "(SELECT count(*) FROM match_placements q WHERE q.match_id=p.match_id),"
                "p.role,p.status,p.score,p.bring_home,p.rank FROM match_placements p"
                " JOIN match_outcomes o USING(match_id) JOIN matches m USING(match_id)"
                " WHERE p.user_id=? AND m.status='FINISHED' AND o.rules_version=13"
                " ORDER BY p.match_id DESC LIMIT ? OFFSET ?"
            )
            query_plan = [row[3] for row in conn.execute(
                "EXPLAIN QUERY PLAN " + sql, (ids[0],10,match_count - 10))]
            assert any("idx_placements_user_match" in row for row in query_plan)
            sql_ms = []
            for _ in range(10):
                for uid in ids:
                    started = time.monotonic()
                    rows = conn.execute(sql, (uid, 10, match_count - 10)).fetchall()
                    sql_ms.append((time.monotonic() - started) * 1000)
                    assert len(rows) == 10
            sql_ms.sort()
        wal = Path(str(db)+"-wal")
        print(json.dumps(dict(fixture_placements=fixture_placements,clients=100,board_ms=stats([x[0] for x in measured]),
                              history_ms=stats([x[1] for x in measured]),cpu_avg_pct=round(cpu,1),
                              resources=end,largest=max(c.largest for c in clients),db_bytes=db.stat().st_size,
                              wal_bytes=wal.stat().st_size if wal.exists() else 0, history_plan=query_plan,
                              sqlite_history_ms=[round(sql_ms[i], 3) for i in (499,949,989,999)])),
              flush=True)
    assert inspect(db) == 2


def migration(path, legacy_binary):
    legacy, upgraded, invalid = [path / f"{name}.db" for name in ("legacy","upgraded","rollback")]
    with server_at(legacy, legacy_binary) as (_,port), ExitStack() as cleanup:
        clients, ids, credentials = accounts(port,2,cleanup)
        old_tokens = {c.token for c in clients}
        seed_selection(legacy,6)
        play(clients,ids,legacy,"elim",1)
    with sqlite3.connect(legacy) as conn:
        assert conn.execute("PRAGMA user_version").fetchone()[0] == 0
        conn.execute("INSERT INTO matches(match_id,status) VALUES(41,'FINISHED'),(42,'ACTIVE')")
        conn.execute("INSERT INTO match_players(match_id,user_id,score_units) VALUES(41,?,1200)",(ids[0],))
    for copy in (upgraded, invalid):
        with sqlite3.connect(legacy) as origin, sqlite3.connect(copy) as target:
            origin.backup(target)
    with sqlite3.connect(invalid) as conn:
        conn.execute("CREATE INDEX idx_game_logs_match_type ON users(user_id)")
    failed = subprocess.run([ROOT/"bin/server","8080",invalid],capture_output=True,timeout=8)
    assert failed.returncode != 0 and b"migration failed" in failed.stderr
    assert inspect(invalid) == 0
    with sqlite3.connect(invalid) as conn:
        assert "rules_version" not in {p[1] for p in conn.execute("PRAGMA table_info(match_outcomes)")}
        assert conn.execute("SELECT score_units FROM match_players").fetchone()[0] == 1200
    for _ in range(2):
        with server_at(upgraded) as (_,port), ExitStack() as cleanup:
            clients, new_ids, _ = accounts(port,2,cleanup,credentials)
            assert new_ids == ids
            fresh = {c.token for c in clients}
            assert len(fresh) == 2 and not (fresh & old_tokens)
            old_tokens.update(fresh)
            assert query(clients[0],"GET_MATCH_HISTORY")["rows"][0]["match_id"] == 1
            query(clients[0],"GET_MATCH_DETAIL","MATCH_NOT_AVAILABLE",match_id=41)
            query(clients[0],"GET_MATCH_DETAIL","MATCH_NOT_AVAILABLE",match_id=42)
            assert query(clients[0],"GET_LEADERBOARD")["rows"][0]["total_points"] == 30
        assert inspect(upgraded) == 2
    print("migration P14 -> P15, repeated restart, legacy preservation and rollback verified",flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode",choices=("actual","actual100","load","migration"))
    parser.add_argument("--legacy-server",type=Path)
    args=parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="arena15-") as tmp:
        path=Path(tmp)
        if args.mode == "migration":
            assert args.legacy_server
            migration(path,args.legacy_server)
        elif args.mode == "load":
            load(path/"test.db")
        else:
            actual(path/"test.db",100 if args.mode == "actual100" else 3,1 if args.mode == "actual100" else 3)
