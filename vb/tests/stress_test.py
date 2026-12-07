"""Measure concurrent TCP framing and session rejection, without starting a match."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import os
import socket
import threading
import time


REQUEST = b'{"type":"JOIN_LOBBY","session_id":"invalid_test_session"}\n'


def run_client(host, port, barrier, mode):
    try:
        with socket.create_connection((host, port), timeout=5) as client:
            barrier.wait(timeout=10)
            if mode == "abrupt_disconnect":
                client.sendall(REQUEST[:-1])
                return
            count = 3 if mode == "burst" else 1
            client.sendall(REQUEST * count)
            with client.makefile("r", encoding="utf-8") as stream:
                for _ in range(count):
                    reply = json.loads(stream.readline())
                    if (reply.get("type"), reply.get("status"), reply.get("error", {}).get("code")) != (
                        "JOIN_LOBBY_RESULT", "error", "UNAUTHORIZED"
                    ):
                        raise RuntimeError(f"Unexpected lobby response: {reply}")
    except Exception:
        barrier.abort()
        raise


def run_batch(host, port, count, mode):
    barrier = threading.Barrier(count)
    started = time.monotonic()
    errors = []
    with ThreadPoolExecutor(max_workers=count) as pool:
        clients = [pool.submit(run_client, host, port, barrier, mode) for _ in range(count)]
        for index, client in enumerate(clients, 1):
            try:
                client.result()
            except Exception as error:
                errors.append(f"Client {index}: {type(error).__name__}: {error}")
    print(f"{mode}: {count - len(errors)}/{count} in {time.monotonic() - started:.2f}s")
    for error in errors[:10]:
        print(error)
    return not errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stages", type=int, nargs="*", default=[2, 10, 25, 50, 100])
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=int(os.getenv("ARENA_TEST_PORT", "8080")))
    args = parser.parse_args()
    if any(not 1 <= count <= 100 for count in args.stages):
        parser.error("each stage must be between 1 and 100")
    passed = True
    for count in args.stages:
        if not run_batch(args.host, args.port, count, "normal"):
            passed = False
            break
    burst_ok = run_batch(args.host, args.port, 2, "burst")
    disconnect_ok = run_batch(args.host, args.port, 5, "abrupt_disconnect")
    recovery_ok = run_batch(args.host, args.port, 2, "normal")
    return 0 if passed and burst_ok and disconnect_ok and recovery_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
