#!/usr/bin/env python3
"""Run an integration test against a disposable local server."""
import argparse
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time


def wait_until_ready(server, port):
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        if server.poll() is not None:
            raise RuntimeError(f"Server stopped with status {server.returncode}")
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.2):
                return
        except OSError:
            time.sleep(0.05)
    raise TimeoutError("Server did not open the test port within 10 seconds")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("suite", choices=("lobby", "lobby_v13", "auth", "stress", "selection_v13",
                                          "selection_cli"),
                        default="lobby", nargs="?")
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    script = "stress_test.py" if args.suite == "stress" else f"test_e2e_{args.suite}.py"

    with tempfile.TemporaryDirectory(prefix="arena100-e2e-") as tmp:
        with socket.socket() as reservation:
            reservation.bind(("127.0.0.1", 0))
            port = reservation.getsockname()[1]
        log_path = Path(tmp) / "server.log"
        with log_path.open("wb") as log:
            server = subprocess.Popen(
                [str(root / "bin/server"), str(port), str(Path(tmp) / "arena.db")],
                cwd=tmp,
                stdout=log,
                stderr=subprocess.STDOUT,
            )
            code = 1
            try:
                wait_until_ready(server, port)
                if args.suite == "lobby":
                    sys.path.insert(0, str(root / "tests"))
                    from selection_fixture import seed_selection
                    seed_selection(Path(tmp) / "arena.db")
                code = subprocess.run(
                    [sys.executable, str(root / "tests" / script)],
                    env={**os.environ, "ARENA_TEST_PORT": str(port),
                         "ARENA_TEST_DB": str(Path(tmp) / "arena.db")},
                    timeout=100,
                ).returncode
            except (RuntimeError, subprocess.TimeoutExpired, TimeoutError) as error:
                print(error, file=sys.stderr)
            finally:
                if server.poll() is None:
                    server.terminate()
                    try:
                        server.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        server.kill()
                        server.wait()
            if code:
                print(log_path.read_text(encoding="utf-8", errors="replace")[-8000:],
                      file=sys.stderr)
            return code


if __name__ == "__main__":
    sys.exit(main())
