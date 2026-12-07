"""Exercise selection stop paths in a disposable server and SQLite database."""
from concurrent.futures import ThreadPoolExecutor
import os
import secrets
import sqlite3

from test_network_broadcast import Client
from selection_fixture import seed_selection


def main():
    port = int(os.environ["ARENA_TEST_PORT"])
    db = os.environ["ARENA_TEST_DB"]
    mode = os.environ.get("ARENA_SELECTION_CASE", "exhausted")
    expected = {
        "exhausted": "QUESTION_BANK_EXHAUSTED",
        "invalid": "INVALID_QUESTION_DATA",
        "database": "DATABASE_ERROR",
    }[mode]
    clients = [Client(port), Client(port)]
    try:
        for client in clients:
            username = "p10" + secrets.token_hex(4)
            fields = dict(username=username, password="Test-account-42")
            assert client.request("REGISTER", **fields)["status"] == "ok"
            login = client.request("LOGIN", **fields)
            assert login["status"] == "ok"
            client.token = login["session_id"]
            assert client.request("JOIN_LOBBY")["status"] == "ok"
        for client in clients:
            client.send("SET_READY", ready=True)
            ready = client.until("SET_READY_RESULT", {"LOBBY_UPDATED"})
            assert ready["status"] == "ok"
        if mode == "exhausted":
            seed_selection(db, 1)
        else:
            with sqlite3.connect(db) as connection:
                if mode == "invalid":
                    connection.execute("INSERT INTO questions(content, options_json, correct_choice) "
                                       "VALUES ('bad','{}','A')")
                else:
                    connection.execute("DROP TABLE questions")
        clients[0].send("START_GAME")
        allowed = {"START_GAME_RESULT", "LOBBY_UPDATED", "COUNTDOWN_STARTED",
                   "COUNTDOWN_TICK", "GAME_STARTED"}
        if mode == "exhausted":
            for client in clients:
                question = client.until("SELECTION_QUESTION", allowed)
                payload = question["payload"]
                fields = dict(match_id=question["match_id"], choice="B",
                              selection_attempt=payload["selection_attempt"],
                              question_id=payload["question_id"])
                assert client.request("SELECTION_ANSWER", **fields)["status"] == "ok"
            allowed.add("SELECTION_RETRY")
        with ThreadPoolExecutor(max_workers=2) as pool:
            stopped = list(pool.map(lambda c: c.until("SELECTION_STOPPED", allowed), clients))
        assert stopped[0] == stopped[1]
        assert stopped[0]["reason"] == expected
        with sqlite3.connect(db) as connection:
            for table in ("rounds", "answers"):
                assert connection.execute(f"SELECT count(*) FROM {table}").fetchone()[0] == 0
        print(f"[PASS] {mode}: {expected}, no gameplay history.")
    finally:
        for client in clients:
            client.close()


if __name__ == "__main__":
    main()
