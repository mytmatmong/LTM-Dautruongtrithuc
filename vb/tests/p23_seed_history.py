"""Add archived matches to the isolated Prompt 23 pagination fixture."""
from pathlib import Path
import re
import sqlite3
import sys


def seed(root, primary, partner):
    if not re.fullmatch(r"/home/van/LTM-Arena100-(?:p2[34]|p24g)/run\.[A-Za-z0-9]+", str(root.resolve())):
        raise ValueError("Expected a private Arena100 QA snapshot")
    path = root / "browser/p22-qa-43435.db"
    with sqlite3.connect(path.resolve().as_uri() + "?mode=rw", uri=True) as db:
        db.execute("PRAGMA foreign_keys=ON")
        player = db.execute("SELECT user_id FROM users WHERE username=?", (primary,)).fetchone()
        other = db.execute("SELECT user_id FROM users WHERE username=?", (partner,)).fetchone()
        assert player and other and player != other
        assert db.execute("SELECT count(*) FROM matches").fetchone()[0] == 0
        for index in range(23):
            match = db.execute("INSERT INTO matches(status,started_at,ended_at,winner_user_id) "
                               "VALUES ('FINISHED',datetime('now'),datetime('now'),?)", player).lastrowid
            db.execute("INSERT INTO match_outcomes VALUES (?,'MAIN_CORRECT_LAST_SUB',1,1,1,13)", (match,))
            db.executemany("INSERT INTO match_placements VALUES (?,?,?,?,?,?,?,?,?)", (
                (match, player[0], primary, 1, 1, 1, index + 10, index + 10, 1),
                (match, other[0], partner, 2, 0, 2, index, 0, None),
            ))
        db.execute("INSERT INTO matches(status,started_at) VALUES ('ACTIVE',datetime('now'))")
        assert db.execute("PRAGMA integrity_check").fetchone() == ("ok",)
        assert not db.execute("PRAGMA foreign_key_check").fetchone()


if __name__ == "__main__":
    seed(Path(sys.argv[1]), *sys.argv[2:])
