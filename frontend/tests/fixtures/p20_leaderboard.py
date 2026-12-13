"""Deterministic Prompt 20 data for an isolated QA SQLite database."""
import json
import secrets
import socket
import sqlite3
import sys
from pathlib import Path

root = Path(__file__).resolve().parent
db_path = root / "qa-43202.db"
if not root.name.startswith("run.") or not db_path.is_file():
    raise SystemExit("Run only from an isolated Prompt 20 fixture directory")

command = sys.argv[1]
with sqlite3.connect(db_path) as db:
    db.execute("PRAGMA foreign_keys=ON")
    if db.execute("PRAGMA user_version").fetchone()[0] != 2:
        raise SystemExit("Expected a freshly initialized Arena100 v2 QA database")
    if command == "init":
        if db.execute("SELECT COUNT(*) FROM users").fetchone()[0]:
            raise SystemExit("Expected a new QA user database")
        password = secrets.token_hex(12)
        path = root / "fixture-secret"
        with path.open("x", encoding="ascii") as secret:
            path.chmod(0o600)
            secret.write(password)
        with socket.create_connection(("127.0.0.1", 43202), timeout=5) as connection:
            with connection.makefile("rwb") as wire:
                for number in range(1, 24):
                    message = {"type": "REGISTER", "username": f"p20_rank{number:02}", "password": password}
                    wire.write(json.dumps(message).encode("ascii") + b"\n")
                    wire.flush()
                    if json.loads(wire.readline())["status"] != "ok":
                        raise RuntimeError("QA registration failed")

    users = dict(db.execute("SELECT username,user_id FROM users").fetchall())

    def match(scores, status="FINISHED", rules=13):
        match_id = db.execute("INSERT INTO matches(status,ended_at) VALUES (?,datetime('now'))", (status,)).lastrowid
        db.execute("INSERT INTO match_outcomes VALUES (?,'QUESTION_BANK_EXHAUSTED',1,1,1,?)", (match_id, rules))
        for number, score in scores.items():
            db.execute("INSERT INTO match_placements VALUES (?,?,?,?,?,?,?,?,?)",
                       (match_id, users[f"p20_rank{number:02}"], f"p20_rank{number:02}", number,
                        1, 1 if score else 2, score, score, 1))

    if command == "init":
        match({1: 300})
    elif command == "many":
        # Rows 20 and 21 tie. A zero placement, a legacy match, an ACTIVE
        # match and a rolled-back write must all leave the positive totals intact.
        match({n: (300 if n == 2 else (100 if n in (20, 21) else 140 - n if n < 20 else 90)) for n in range(2, 24)})
        match({1: 0})
        match({23: 700}, "ACTIVE")
        match({22: 800}, rules=12)
        db.execute("SAVEPOINT rejected")
        match({22: 900})
        db.execute("ROLLBACK TO rejected")
        db.execute("RELEASE rejected")
    elif command == "advance":
        match({1: 70})
    elif command != "inspect":
        raise SystemExit("Unknown QA fixture step")

    scores = list(db.execute("""
        SELECT p.user_id,u.username,SUM(p.bring_home) FROM match_placements p
        JOIN users u USING(user_id) JOIN matches m USING(match_id) JOIN match_outcomes o USING(match_id)
        WHERE m.status='FINISHED' AND o.rules_version=13
        GROUP BY p.user_id HAVING SUM(p.bring_home)>0 ORDER BY 3 DESC,1
    """))
    # Compute competition ranks independently of the C implementation's RANK() SQL.
    rows = [
        {"username": name, "total_points": score, "rank": 1 + sum(other > score for _, _, other in scores)}
        for _, name, score in scores
    ]
    if db.execute("PRAGMA integrity_check").fetchone()[0] != "ok" or db.execute("PRAGMA foreign_key_check").fetchone():
        raise RuntimeError("QA SQLite integrity check failed")
    print(json.dumps(rows))
