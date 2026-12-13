"""Validate Arena100 question sources without changing them."""
import argparse
from collections import Counter, defaultdict
from difflib import SequenceMatcher
import json
from pathlib import Path
import re
import sys
import unicodedata

CATEGORIES = dict(GENERAL=200, MATH_LOGIC=150, NATURAL_SCIENCE=150, HISTORY=100,
                  GEOGRAPHY=100, IT=100, CULTURE_SOCIAL=100, SPORTS_ENTERTAINMENT=100)
DIFFICULTIES = dict(EASY=400, MEDIUM=400, HARD=200)
CHOICES = "ABCD"
FIELDS = {"id", "category", "difficulty", "question", "options", "correct_answer"}
# DbQuestion.content and options_json are both char[512], including the NUL.
MAX_BYTES = 511


def normalized(value):
    value = unicodedata.normalize("NFKC", value).casefold()
    return " ".join(re.findall(r"[^\W_]+", value, re.UNICODE))


def options_json(options):
    return json.dumps(options, ensure_ascii=False, separators=(",", ":"), sort_keys=True)


def unique_fields(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"Duplicate JSON key: {key}")
        result[key] = value
    return result


def clean_text(value):
    if not isinstance(value, str) or not value.strip():
        return False
    return all(unicodedata.category(char) not in {"Cc", "Cf", "Cs"} for char in value)


def validate(path, official=False):
    errors = defaultdict(list)
    warnings = []
    def issue(label, message):
        errors[label].append(message)

    def read_constant(value):
        raise ValueError(f"Invalid JSON constant: {value}")

    try:
        rows = json.loads(Path(path).read_text(encoding="utf-8"),
                          object_pairs_hook=unique_fields, parse_constant=read_constant)
        if not isinstance(rows, list) or not rows:
            raise ValueError("Expected a nonempty JSON array")
    except (OSError, ValueError) as exc:
        return [], {"total": 0, "valid": 0, "invalid": 0, "errors": {"file": [str(exc)]}}

    ids, questions = {}, {}
    categories, difficulties, answers = Counter(), Counter(), Counter()
    similar = []
    for index, row in enumerate(rows, 1):
        key = f"row {index}"
        if not isinstance(row, dict):
            issue(key, "expected an object")
            continue
        ident = row.get("id")
        key += f" (id={ident})"
        if not FIELDS <= row.keys():
            issue(key, f"missing fields: {sorted(FIELDS - row.keys())}")
        if type(ident) is not int or not 0 < ident < 2**53:
            issue(key, "id must be a positive safe integer")
        elif ident in ids:
            issue(key, f"duplicate id: {ids[ident]}")
        else:
            ids[ident] = key
        category, difficulty = row.get("category"), row.get("difficulty")
        if not isinstance(category, str) or category not in CATEGORIES:
            issue(key, "invalid category")
        else:
            categories[category] += 1
        if not isinstance(difficulty, str) or difficulty not in DIFFICULTIES:
            issue(key, "invalid difficulty")
        else:
            difficulties[difficulty] += 1

        question = row.get("question")
        if not clean_text(question) or not normalized(question):
            issue(key, "invalid question text")
        else:
            if len(question.encode("utf-8")) > MAX_BYTES:
                issue(key, "question exceeds 511 UTF-8 bytes")
            stem = normalized(question)
            if stem in questions:
                issue(key, f"duplicate normalized question: {questions[stem]}")
            else:
                questions[stem] = key
                similar.append((key, stem, frozenset(stem.split())))
        options = row.get("options")
        if not isinstance(options, dict) or set(options) != set(CHOICES):
            issue(key, "options must be exactly A, B, C, D")
        elif not all(clean_text(value) for value in options.values()):
            issue(key, "invalid option text")
        else:
            if len({" ".join(unicodedata.normalize("NFKC", v).casefold().split())
                    for v in options.values()}) != 4:
                issue(key, "duplicate option text")
            if len(options_json(options).encode("utf-8")) > MAX_BYTES:
                issue(key, "serialized options exceed 511 UTF-8 bytes")
        answer = row.get("correct_answer")
        if answer not in tuple(CHOICES):
            issue(key, "correct_answer must be A, B, C or D")
        else:
            answers[answer] += 1

    invalid = len(errors)
    if official:
        if categories != CATEGORIES:
            issue("bank", "category distribution differs from the required 1000")
        if difficulties != DIFFICULTIES:
            issue("bank", "difficulty distribution differs from the required 400/400/200")
        if any(not 235 <= answers[key] <= 265 for key in CHOICES):
            issue("bank", "answer positions are outside 235..265 per letter")
        if not any(any(ord(ch) > 127 and unicodedata.category(ch).startswith("L") for ch in stem)
                   for _, stem, _ in similar):
            issue("bank", "no accented Unicode letters found")
    for index, (key, stem, tokens) in enumerate(similar):
        for previous, other, other_tokens in similar[:index]:
            if len(tokens & other_tokens) / len(tokens | other_tokens) < .72:
                continue
            if SequenceMatcher(None, stem, other, autojunk=False).ratio() >= .87:
                warnings.append([previous, key])
    return rows, {"total": len(rows), "valid": len(rows) - invalid, "invalid": invalid,
                  "categories": dict(categories), "difficulties": dict(difficulties),
                  "answers": dict(answers), "near_duplicates": warnings, "errors": dict(errors)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--official", action="store_true", help="enforce official bank distributions")
    args = parser.parse_args()
    _, report = validate(args.input, args.official)
    print(json.dumps(report, ensure_ascii=True, indent=2))
    return int(bool(report["errors"]))


if __name__ == "__main__":
    sys.exit(main())
