"""Inspect and copy Arena100 databases with the SQLite online backup API."""
import argparse
from contextlib import closing
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import tempfile


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def readonly(path):
    return sqlite3.connect(path.resolve(strict=True).as_uri() + "?mode=ro", uri=True, timeout=5)


def inspect(path):
    with closing(readonly(path)) as db:
        db.execute("BEGIN")
        integrity = [row[0] for row in db.execute("PRAGMA integrity_check")]
        foreign_keys = db.execute("PRAGMA foreign_key_check").fetchall()
        if integrity != ["ok"] or foreign_keys:
            raise RuntimeError("SQLite integrity or foreign-key check failed")
        counts = {}
        tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if not {"users", "questions", "matches"} <= tables:
            raise RuntimeError("Arena100 schema not found")
        for table in ("users", "questions", "matches", "match_placements", "login_sessions"):
            if table in tables:
                counts[table] = db.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
        counts["finished"] = db.execute("SELECT count(*) FROM matches WHERE status='FINISHED'").fetchone()[0]
        counts["official_active"] = db.execute(
            "SELECT count(*) FROM questions WHERE question_id BETWEEN 10001 AND 11000 AND is_active=1"
        ).fetchone()[0]
        return dict(path=str(path.resolve()), schema=db.execute("PRAGMA user_version").fetchone()[0],
                    integrity="ok", foreign_key_errors=0, **counts)


def atomic_copy(source, target, expected=None):
    if target.exists() or target.is_symlink():
        raise FileExistsError(target)
    fd, filename = tempfile.mkstemp(prefix=".sqlite-copy-", dir=target.parent)
    os.close(fd)
    temporary = Path(filename)
    try:
        if expected:
            # Copy the verified bytes, including the backup's exact page layout.
            with source.open("rb") as src, temporary.open("wb") as dst:
                while chunk := src.read(1024 * 1024):
                    dst.write(chunk)
            if digest(temporary) != expected:
                raise RuntimeError("Backup checksum mismatch")
        else:
            with closing(readonly(source)) as src, closing(sqlite3.connect(temporary)) as dst:
                src.backup(dst)
                dst.execute("PRAGMA journal_mode=DELETE").fetchone()
        checked = inspect(temporary)
        with temporary.open("rb") as stream:
            os.fsync(stream.fileno())
        os.link(temporary, target)
        return {**checked, "path": str(target.resolve())}
    finally:
        temporary.unlink()


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    status = commands.add_parser("inspect")
    status.add_argument("database", type=Path)
    backup = commands.add_parser("backup")
    backup.add_argument("database", type=Path)
    backup.add_argument("directory", type=Path)
    restore = commands.add_parser("restore-qa")
    restore.add_argument("backup", type=Path)
    restore.add_argument("target", type=Path, help="New DB inside an existing LTM-Arena100-pXX QA tree")
    args = parser.parse_args()
    if args.action == "inspect":
        result = inspect(args.database)
    elif args.action == "backup":
        args.directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S.%fZ")
        target = args.directory / f"arena100-{stamp}.db"
        result = atomic_copy(args.database, target)
        checksum = digest(target)
        with target.with_suffix(".db.sha256").open("x", encoding="ascii") as sidecar:
            sidecar.write(f"{checksum}  {target.name}\n")
        result["sha256"] = checksum
    else:
        qa_home = Path.home().resolve()
        parent = args.target.parent.resolve(strict=True)
        relative = parent.relative_to(qa_home)
        if not relative.parts or not relative.parts[0].startswith("LTM-Arena100-p"):
            raise RuntimeError("Restore target must be inside a QA tree")
        if any(Path(f"{args.target}{suffix}").exists() for suffix in ("-wal", "-shm", "-journal")):
            raise RuntimeError("Restore target already has SQLite sidecars")
        checksum, name = args.backup.with_suffix(args.backup.suffix + ".sha256").read_text(encoding="ascii").split()
        if name != args.backup.name or len(checksum) != 64 or digest(args.backup) != checksum:
            raise RuntimeError("Backup checksum mismatch")
        result = atomic_copy(args.backup, parent / args.target.name, expected=checksum)
        result["sha256"] = checksum
    print(json.dumps(result))


if __name__ == "__main__":
    main()
