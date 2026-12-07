"""Drive the interactive C CLI and disconnect a SUB during selection."""
import json
import os
import queue
import secrets
import subprocess
from threading import Thread

from selection_fixture import seed_selection
from test_network_broadcast import Client, ROOT


def main():
    port = int(os.environ["ARENA_TEST_PORT"])
    seed_selection(os.environ["ARENA_TEST_DB"])
    cli = subprocess.Popen(
        [ROOT / "bin/client", "127.0.0.1", str(port), "--interactive"],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8",
    )
    lines = queue.Queue()

    def read_output():
        for line in cli.stdout:
            lines.put(line.rstrip("\n"))
        lines.put(None)

    reader = Thread(target=read_output)
    reader.start()

    def write(line):
        cli.stdin.write(line + "\n")
        cli.stdin.flush()

    def await_output(predicate):
        from time import monotonic
        deadline = monotonic() + 18
        while True:
            line = lines.get(timeout=max(0, deadline - monotonic()))
            assert line is not None, "CLI exited before expected output"
            if predicate(line):
                return line

    def event(kind):
        line = await_output(lambda line: line.startswith("{") and
                            json.loads(line).get("type") == kind)
        return json.loads(line)

    clients = []
    try:
        fields = {"username": "cli" + secrets.token_hex(3), "password": "Test-account-42"}
        write(json.dumps({"type": "REGISTER", **fields}))
        assert event("REGISTER_RESULT")["status"] == "ok"
        write(json.dumps({"type": "LOGIN", **fields}))
        login = event("LOGIN_RESULT")
        assert login["status"] == "ok"
        write("join")
        assert event("JOIN_LOBBY_RESULT")["status"] == "ok"
        for n in range(2):
            client = Client(port)
            clients.append(client)
            fields["username"] = f"peer{n}" + secrets.token_hex(3)
            assert client.request("REGISTER", **fields)["status"] == "ok"
            session = client.request("LOGIN", **fields)
            assert session["status"] == "ok"
            client.token = session["session_id"]
            assert client.request("JOIN_LOBBY")["status"] == "ok"
        for client in clients:
            client.send("SET_READY", ready=True)
            assert client.until("SET_READY_RESULT", {"LOBBY_UPDATED"})["status"] == "ok"
        write("ready")
        assert event("SET_READY_RESULT")["status"] == "ok"
        write("start")
        assert event("START_GAME_RESULT")["status"] == "ok"
        question = event("SELECTION_QUESTION")
        assert question["payload"]["timeout_seconds"] == 15
        write("selection")
        remaining = await_output(lambda line: "remaining (local estimate):" in line)
        assert 0 < int(remaining.rsplit(" ", 1)[1][:-1]) <= 15
        write("answer A")
        assert event("SELECTION_ANSWER_RESULT")["status"] == "ok"
        clients[-1].close()
        role = event("ROLE_ASSIGNED")["payload"]
        assert role["main_user_id"] == login["payload"]["user_id"]
        assert role["announcement_seconds"] == 5
        assert role["skip_remaining"] == 1
        assert len(role["players"]) == 3
        assert sorted(p["role"] for p in role["players"]) == ["MAIN", "SUB", "SUB"]
        assert event("ROUND_STARTED")["payload"]["round_id"] == 1
        write("skip")
        assert event("SKIP_RESULT")["payload"]["skip_remaining"] == 0
        write("quit")
        assert cli.wait(5) == 0
        print("[PASS] CLI countdown, selection answer and skip; roster preserved after SUB disconnect.")
    finally:
        for client in clients:
            client.close()
        if cli.poll() is None:
            cli.kill()
            cli.wait(5)
        reader.join(5)
        cli.stdin.close()
        cli.stdout.close()


if __name__ == "__main__":
    main()
