"""Audit browser QA outcomes and round values without reading credentials."""
from collections import Counter
import json
from pathlib import Path
import sqlite3
import sys


EXPECTED = {
    43411: [("MAIN_CORRECT_LAST_SUB", 1, 1, [20, 0]), ("ALL_WRONG", 1, 1, [0, 0])],
    43412: [("MAIN_CORRECT_LAST_SUB", 4, 2, [59, 0, 0, 0])],
    43413: [("MAIN_CYCLE_COMPLETED", 20, 1, [200, 190])],
    43414: [("MAIN_CORRECT_LAST_SUB", 21, 2, [315, 0, 0])],
    43415: [("QUESTION_BANK_EXHAUSTED", 1, 1, [10, 10])],
    43416: [],
    43417: [("MAIN_CORRECT_LAST_SUB", 3, 2, [25] + [0] * 99)],
}


def audit(root):
    for port, expected in EXPECTED.items():
        path = root / f"p22-qa-{port}.db"
        with sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True) as db:
            assert db.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
            assert not db.execute("PRAGMA foreign_key_check").fetchall()
            outcomes = db.execute("SELECT match_id,reason,total_rounds,main_generation FROM match_outcomes "
                                  "ORDER BY match_id").fetchall()
            assert len(outcomes) == len(expected), (port, outcomes)
            if not expected:
                assert db.execute("SELECT status FROM matches").fetchall() == [("ACTIVE",)]
                assert not db.execute("SELECT 1 FROM match_placements").fetchone()
            for (match, reason, rounds, generation), (why, count, gen, homes) in zip(outcomes, expected):
                assert (reason, rounds, generation) == (why, count, gen), (port, match, reason, rounds, generation)
                assert db.execute("SELECT count(*), count(DISTINCT question_id) FROM rounds WHERE match_id=?",
                                  (match,)).fetchone() == (rounds, rounds)
                results = db.execute("SELECT score,bring_home,rank FROM match_placements WHERE match_id=?",
                                     (match,)).fetchall()
                assert Counter(home for _, home, _ in results) == Counter(homes), (port, match, results)
                assert all(rank == (1 + sum(other > home for other in homes) if home else None) and
                           score >= home for score, home, rank in results)
                print(json.dumps({"port": port, "match": match, "reason": reason, "rounds": rounds,
                                  "generation": generation, "placements": len(results),
                                  "positive_ranking": sorted([(home, rank) for _, home, rank in results if home],
                                                             reverse=True)}))
            if port == 43412:
                skipped = db.execute("SELECT description FROM game_logs WHERE event_type='ROUND_EVALUATED_V13' "
                                     "AND json_extract(description,'$.round_id')=2").fetchone()
                payload = json.loads(skipped[0])["payload"]
                assert (payload["pool"], payload["discarded"], payload["outcome"]) == (15, 1, "MAIN_SKIPPED")
                assert sorted(row["new_score"] for row in payload["deltas"]) == [5, 10, 27, 27]
            print(json.dumps({"port": port, "integrity": "ok", "foreign_key_violations": 0}))


if __name__ == "__main__":
    audit(Path(sys.argv[1]))
