"""Seed only the disposable databases used by the browser scenarios."""
import argparse
import json
import sqlite3
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database", type=Path)
    parser.add_argument("--count", type=int, default=30)
    parser.add_argument("--fail-finalization", action="store_true")
    args = parser.parse_args()
    if not args.database.is_file() or not args.database.name.startswith("p22-qa-"):
        parser.error("Use a freshly created p22-qa-*.db database")
    choices = json.dumps({
        "A": "Chọn hướng đối chiếu nguồn dữ liệu và giữ nguyên thứ tự.",
        "B": "Tự xác định lại kết quả trên máy người chơi.",
        "C": "Đổi thứ tự khi giao diện vừa tải lại.",
        "D": "Đợi lượt kế tiếp rồi mới ghi nhận trạng thái."
    }, ensure_ascii=False)
    with sqlite3.connect(args.database) as db:
        if db.execute("SELECT count(*) FROM questions").fetchone()[0]:
            parser.error("The question table must be empty")
        db.executemany(
            "INSERT INTO questions(content, options_json, correct_choice) VALUES (?, ?, 'A')",
            [(f"Câu QA {index:02d}: Khi các người chơi cùng nhận dữ liệu, cần làm gì để kiểm tra "
              "kết quả tiếng Việt và giữ đúng thứ tự của từng lượt trong cuộc thi?", choices)
             for index in range(1, args.count + 1)],
        )
        if args.fail_finalization:
            db.execute("CREATE TRIGGER p22_fail_completion BEFORE INSERT ON match_placements "
                       "BEGIN SELECT RAISE(ABORT, 'QA finalization failure'); END")


if __name__ == "__main__":
    main()
