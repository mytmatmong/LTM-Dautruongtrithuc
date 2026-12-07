"""Verify a live lobby route still receives updates while several peers pause reads."""
from contextlib import ExitStack
import json
from pathlib import Path
import socket
import tempfile
import time

from test_history_leaderboard_v13 import accounts, server_at
from test_network_broadcast import queue_stats, resources


def main():
    with tempfile.TemporaryDirectory(prefix="arena16e-slow-") as tmp:
        db = Path(tmp) / "lobby.db"
        log = db.with_suffix(".log")
        with server_at(db, log_path=log) as (server, port):
            with ExitStack() as clients_open:
                clients, ids, _ = accounts(port, 100, clients_open)
                for client in clients:
                    assert client.request("JOIN_LOBBY")["status"] == "ok"
                for client in clients:
                    client.until("LOBBY_UPDATED", {"LOBBY_UPDATED"},
                                 lambda state: state["player_count"] == 100)

                slow = clients[-3:]
                for client in slow:
                    client.socket.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 4096)
                host, witness = clients[:2]
                started = time.monotonic()
                for i in range(12):
                    ready = i % 2 == 0
                    host.send("SET_READY", ready=ready)
                    assert host.until("SET_READY_RESULT", {"LOBBY_UPDATED"})["status"] == "ok"
                    def expected_state(state):
                        return state["player_count"] == 100 and any(
                            p["user_id"] == ids[0] and p["ready"] == ready for p in state["players"])
                    witness.until("LOBBY_UPDATED", {"LOBBY_UPDATED"}, expected_state)
                elapsed_ms = round((time.monotonic() - started) * 1000, 2)
            deadline = time.monotonic() + 8
            while resources(server, port)["threads"] != 3:
                assert time.monotonic() < deadline
                time.sleep(.05)
            print(json.dumps(dict(players=100, paused_reads=len(slow), updates=12,
                                  elapsed_ms=elapsed_ms, fifo=queue_stats(log))))


if __name__ == "__main__":
    main()
