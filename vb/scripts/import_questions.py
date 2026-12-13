"""Add validated questions to an existing Arena100 SQLite database."""
import argparse
from contextlib import closing
import json
from pathlib import Path
import sqlite3
import sys

from validate_questions import normalized, options_json, unique_fields, validate


def import_questions(source, target, *, dry_run=False, official=False):
    rows, checked = validate(source, official)
    result = {"added": 0, "would_add": 0, "existing": 0, "existing_inactive": 0, "conflicts": [],
              "invalid": checked["invalid"], "total": None, "dry_run": dry_run}
    if checked["errors"]:
        return {**result, "validation_errors": checked["errors"]}

    # mode=rw refuses to create a fresh database with only questions.
    uri = Path(target).resolve().as_uri() + ("?mode=ro" if dry_run else "?mode=rw")
    try:
        with closing(sqlite3.connect(uri, uri=True, timeout=5)) as db, db:
            db.execute("PRAGMA foreign_keys=ON")
            db.execute("BEGIN" if dry_run else "BEGIN IMMEDIATE")
            current = db.execute(
                "SELECT question_id,content,options_json,correct_choice,is_active FROM questions"
            ).fetchall()
            result["total"] = len(current)
            by_id = {record[0]: record[1:] for record in current}
            by_question = {}
            for ident, content, _, _, _ in current:
                by_question.setdefault(normalized(content), set()).add(ident)

            inserts = []
            for row in rows:
                ident, content = row["id"], row["question"]
                payload = (content, options_json(row["options"]), row["correct_answer"])
                collisions = by_question.get(normalized(content), set()) - {ident}
                if collisions:
                    result["conflicts"].append({"id": ident, "reason": "content", "other_ids": sorted(collisions)})
                    continue
                existing = by_id.get(ident)
                if existing:
                    try:
                        canonical = options_json(json.loads(existing[1], object_pairs_hook=unique_fields))
                    except ValueError:
                        canonical = None
                    if (existing[0], canonical, existing[2]) == payload:
                        result["existing"] += 1
                        result["existing_inactive"] += int(existing[3] == 0)
                    else:
                        result["conflicts"].append({"id": ident, "reason": "id"})
                else:
                    inserts.append((ident, *payload))
            if result["conflicts"] or dry_run:
                db.rollback()
                if not result["conflicts"]:
                    result["would_add"] = len(inserts)
                return result

            db.executemany(
                "INSERT INTO questions(question_id,content,options_json,correct_choice) VALUES(?,?,?,?)",
                inserts,
            )
            db.commit()
            result["added"] = len(inserts)
            result["total"] += len(inserts)
    except sqlite3.Error as exc:
        # The connection context has already rolled back the transaction.
        result["database_error"] = str(exc)
    return result


def success(result):
    return not any(result.get(key) for key in ("conflicts", "validation_errors", "database_error"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--db", required=True, type=Path)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--official", action="store_true")
    args = parser.parse_args()
    result = import_questions(args.input, args.db, dry_run=args.dry_run, official=args.official)
    print(json.dumps(result, ensure_ascii=True, indent=2))
    return int(not success(result))


if __name__ == "__main__":
    sys.exit(main())
