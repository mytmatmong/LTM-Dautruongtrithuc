"""Deterministic questions for disposable SQLite test databases."""
import json
import sqlite3


def seed_selection(path, count=6):
    options = json.dumps({"A": "Correct fixture", "B": "Wrong fixture",
                          "C": "Another option", "D": "Last option"})
    with sqlite3.connect(path) as connection:
        connection.executemany(
            "INSERT INTO questions(content, options_json, correct_choice) VALUES (?, ?, 'A')",
            [(f"Fixture selection question {n+1}", options) for n in range(count)],
        )
