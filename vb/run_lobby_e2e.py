#!/usr/bin/env python3
import subprocess
import time
import sys
import os

repo_dir = "/home/vboxuser/LTM-Dautruongtrithuc"
db_path = os.path.join(repo_dir, "test_e2e_runner.db")

for f in [db_path, db_path + "-shm", db_path + "-wal"]:
    if os.path.exists(f):
        os.remove(f)

server = subprocess.Popen(["./bin/server", "8080", db_path], cwd=repo_dir)
time.sleep(1)

try:
    res = subprocess.run([sys.executable, "tests/test_e2e_lobby.py"], cwd=repo_dir, capture_output=True, text=True)
    print("=== STDOUT ===")
    print(res.stdout)
    if res.stderr:
        print("=== STDERR ===")
        print(res.stderr)
    print("EXIT CODE:", res.returncode)
    sys.exit(res.returncode)
finally:
    server.terminate()
    server.wait()
    for f in [db_path, db_path + "-shm", db_path + "-wal"]:
        if os.path.exists(f):
            os.remove(f)
