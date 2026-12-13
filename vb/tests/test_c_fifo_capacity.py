"""Exercise the C send FIFO with a single stalled QA reader."""
from contextlib import ExitStack
import json
from pathlib import Path
import re
import socket
import sqlite3
import tempfile
import time

from test_history_leaderboard_v13 import accounts, query, server_at
from test_network_broadcast import resources


def main(root):
    db = root / "fifo.db"
    log = root / "fifo.log"
    with server_at(db, log_path=log) as (server, port), ExitStack() as cleanup:
        (slow, healthy), users, _ = accounts(port, 2, cleanup)
        with sqlite3.connect(db) as conn:
            conn.execute("PRAGMA foreign_keys=ON")
            conn.executemany("INSERT INTO matches(match_id,status) VALUES (?,'FINISHED')",
                             [(i,) for i in range(1, 51)])
            conn.executemany("INSERT INTO match_outcomes VALUES (?,'QA_FIFO',1,1,1,13)",
                             [(i,) for i in range(1, 51)])
            conn.executemany(
                "INSERT INTO match_placements VALUES (?,?,'QA FIFO',1,1,1,0,0,1)",
                [(i, uid) for i in range(1, 51) for uid in users],
            )

        assert query(healthy, "GET_MATCH_HISTORY", limit=50)["count"] == 50
        slow.socket.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 4096)
        frame = b'{"type":"GET_MATCH_HISTORY","limit":50}\n'
        try:
            slow.socket.sendall(frame * 1200)
        except (BrokenPipeError, ConnectionResetError):
            pass
        deadline = time.monotonic() + 12
        overloaded = None
        pattern = r"ARENA_TRANSPORT .*origin=queue_rejected .*frames=(\d+) bytes=(\d+)"
        while time.monotonic() < deadline:
            overloaded = re.search(pattern, log.read_text(encoding="utf-8", errors="replace"))
            if overloaded:
                break
            time.sleep(.05)
        assert overloaded, "Server did not reach the application FIFO limit"
        frames, peak = map(int, overloaded.groups())
        assert 2 * 1024 * 1024 - 65536 <= peak <= 2 * 1024 * 1024
        assert query(healthy, "GET_MATCH_HISTORY", limit=50)["count"] == 50
        slow.close()
        healthy.close()
        before = resources(server, port)
        while before["threads"] != 3 or before["tcp"] != 0 or before["fd"] != 7:
            assert time.monotonic() < deadline, before
            time.sleep(.05)
            before = resources(server, port)
        print(json.dumps(dict(fifo_frames=frames, fifo_bytes=peak, expected_overloads=1, cleanup=before)))


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="arena-qa-fifo-") as temp:
        main(Path(temp))
