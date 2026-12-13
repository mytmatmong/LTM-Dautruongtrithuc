"""Verify the saved results of the Prompt 23 browser fixtures."""
import json
from pathlib import Path
import sqlite3
import sys


def verify(path, fixture):
    with sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True) as db:
        assert db.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        outcomes = db.execute("SELECT match_id,reason,total_rounds FROM match_outcomes ORDER BY match_id").fetchall()
        print(json.dumps({"database": path.name, "integrity": "ok", "foreign_key_violations": 0,
                          "completed": len(outcomes)}))
        for match, reason, rounds in outcomes:
            places = db.execute("SELECT user_id,bring_home,rank FROM match_placements WHERE match_id=?",
                                (match,)).fetchall()
            assert len(places) == len({row[0] for row in places})
            if not fixture:
                count = db.execute("SELECT count(*) FROM match_start_members WHERE match_id=?", (match,)).fetchone()[0]
                assert count == len(places) > 1
                assert db.execute("SELECT count(*),count(DISTINCT round_id) FROM rounds WHERE match_id=?",
                                  (match,)).fetchone() == (rounds, rounds)
                assert not db.execute("SELECT 1 FROM answers WHERE match_id=? GROUP BY round_id,user_id "
                                      "HAVING count(*)>1", (match,)).fetchone()
            homes = [row[1] for row in places]
            assert all(rank == (1 + sum(other > home for other in homes) if home else None)
                       for _, home, rank in places)
            if not fixture:
                print(json.dumps({"database": path.name, "match_id": match, "reason": reason,
                                  "rounds": rounds, "placements": len(places),
                                  "points_and_rank": sorted([(home, rank) for _, home, rank in places if home], reverse=True)}))
        if path.name == "p22-qa-43433.db":
            assert len(outcomes) == 1
            assert db.execute("SELECT count(*) FROM match_placements").fetchone()[0] == 100
            assert db.execute("SELECT count(*) FROM matches").fetchone()[0] == 1
        if fixture:
            assert len(outcomes) == 23
            assert db.execute("SELECT count(*) FROM matches WHERE status='ACTIVE'").fetchone()[0] == 1


if __name__ == "__main__":
    directory = Path(sys.argv[1])
    for port in range(43431, 43436):
        verify(directory / f"p22-qa-{port}.db", fixture=port == 43435)
