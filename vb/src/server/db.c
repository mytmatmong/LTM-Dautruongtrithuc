#include "db.h"
#include "json_wire.h"

#include <stdio.h>
#include <inttypes.h>
#include <stdarg.h>
#include <stdlib.h>
#include <string.h>

static const char *const SCHEMA_STATEMENTS[] = {
    "CREATE TABLE IF NOT EXISTS users (\n"
    "    user_id       INTEGER PRIMARY KEY AUTOINCREMENT,\n"
    "    username      TEXT NOT NULL COLLATE NOCASE,\n"
    "    password_hash TEXT NOT NULL,\n"
    "    created_at    DATETIME NOT NULL DEFAULT (datetime('now', 'localtime')),\n"
    "    CONSTRAINT uq_username UNIQUE (username),\n"
    "    CONSTRAINT chk_username_len CHECK (length(username) >= 3 AND length(username) <= 32)\n"
    ");",
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username);",
    "CREATE TABLE IF NOT EXISTS login_sessions (\n"
    "    session_id  TEXT PRIMARY KEY,\n"
    "    user_id     INTEGER NOT NULL,\n"
    "    login_at    DATETIME NOT NULL DEFAULT (datetime('now', 'localtime')),\n"
    "    expires_at  DATETIME NOT NULL,\n"
    "    is_active   INTEGER NOT NULL DEFAULT 1,\n"
    "    CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,\n"
    "    CONSTRAINT chk_session_is_active CHECK (is_active IN (0, 1))\n"
    ");",
    "CREATE INDEX IF NOT EXISTS idx_sessions_auth ON login_sessions(session_id, is_active);",
    "CREATE INDEX IF NOT EXISTS idx_sessions_user ON login_sessions(user_id, is_active);",
    "CREATE TABLE IF NOT EXISTS questions (\n"
    "    question_id    INTEGER PRIMARY KEY AUTOINCREMENT,\n"
    "    content        TEXT NOT NULL,\n"
    "    options_json   TEXT NOT NULL,\n"
    "    correct_choice TEXT NOT NULL,\n"
    "    is_active      INTEGER NOT NULL DEFAULT 1,\n"
    "    created_at     DATETIME NOT NULL DEFAULT (datetime('now', 'localtime')),\n"
    "    CONSTRAINT chk_question_active CHECK (is_active IN (0, 1))\n"
    ");",
    "CREATE INDEX IF NOT EXISTS idx_questions_active ON questions(is_active);",
    "CREATE TABLE IF NOT EXISTS matches (\n"
    "    match_id       INTEGER PRIMARY KEY AUTOINCREMENT,\n"
    "    status         TEXT NOT NULL DEFAULT 'ACTIVE',\n"
    "    started_at     DATETIME NOT NULL DEFAULT (datetime('now', 'localtime')),\n"
    "    ended_at       DATETIME,\n"
    "    winner_user_id INTEGER,\n"
    "    CONSTRAINT fk_matches_winner FOREIGN KEY (winner_user_id) REFERENCES users(user_id) ON DELETE SET NULL\n"
    ");",
    "CREATE TABLE IF NOT EXISTS match_players (\n"
    "    match_id    INTEGER NOT NULL,\n"
    "    user_id     INTEGER NOT NULL,\n"
    "    role        TEXT NOT NULL DEFAULT 'NONE',\n"
    "    status      TEXT NOT NULL DEFAULT 'ACTIVE',\n"
    "    score_units INTEGER NOT NULL DEFAULT 1000,\n"
    "    skip_count  INTEGER NOT NULL DEFAULT 0,\n"
    "    PRIMARY KEY (match_id, user_id),\n"
    "    CONSTRAINT fk_mp_match FOREIGN KEY (match_id) REFERENCES matches(match_id) ON DELETE CASCADE,\n"
    "    CONSTRAINT fk_mp_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,\n"
    "    CONSTRAINT chk_mp_score CHECK (score_units >= 0),\n"
    "    CONSTRAINT chk_mp_skip CHECK (skip_count >= 0 AND skip_count <= 2)\n"
    ");",
    "CREATE TABLE IF NOT EXISTS rounds (\n"
    "    round_id     INTEGER NOT NULL,\n"
    "    match_id     INTEGER NOT NULL,\n"
    "    question_id  INTEGER,\n"
    "    round_type   TEXT NOT NULL DEFAULT 'MAIN',\n"
    "    main_user_id INTEGER,\n"
    "    status       TEXT NOT NULL DEFAULT 'EVALUATED',\n"
    "    created_at   DATETIME NOT NULL DEFAULT (datetime('now', 'localtime')),\n"
    "    PRIMARY KEY (match_id, round_id),\n"
    "    CONSTRAINT fk_rounds_match FOREIGN KEY (match_id) REFERENCES matches(match_id) ON DELETE CASCADE,\n"
    "    CONSTRAINT fk_rounds_question FOREIGN KEY (question_id) REFERENCES questions(question_id) ON DELETE SET NULL,\n"
    "    CONSTRAINT fk_rounds_main FOREIGN KEY (main_user_id) REFERENCES users(user_id) ON DELETE SET NULL\n"
    ");",
    "CREATE TABLE IF NOT EXISTS answers (\n"
    "    round_id    INTEGER NOT NULL,\n"
    "    match_id    INTEGER NOT NULL,\n"
    "    user_id     INTEGER NOT NULL,\n"
    "    choice      TEXT NOT NULL,\n"
    "    received_at DATETIME NOT NULL DEFAULT (datetime('now', 'localtime')),\n"
    "    is_correct  INTEGER NOT NULL DEFAULT 0,\n"
    "    PRIMARY KEY (match_id, round_id, user_id),\n"
    "    CONSTRAINT fk_answers_round FOREIGN KEY (match_id, round_id) REFERENCES rounds(match_id, round_id) ON DELETE CASCADE,\n"
    "    CONSTRAINT fk_answers_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE\n"
    ");",
    "CREATE TABLE IF NOT EXISTS score_transfers (\n"
    "    transfer_id  INTEGER PRIMARY KEY AUTOINCREMENT,\n"
    "    round_id     INTEGER NOT NULL,\n"
    "    match_id     INTEGER NOT NULL,\n"
    "    from_user_id INTEGER,\n"
    "    to_user_id   INTEGER,\n"
    "    amount_units INTEGER NOT NULL,\n"
    "    reason       TEXT NOT NULL,\n"
    "    created_at   DATETIME NOT NULL DEFAULT (datetime('now', 'localtime')),\n"
    "    CONSTRAINT fk_st_round FOREIGN KEY (match_id, round_id) REFERENCES rounds(match_id, round_id) ON DELETE CASCADE\n"
    ");",
    "CREATE TABLE IF NOT EXISTS game_logs (\n"
    "    log_id      INTEGER PRIMARY KEY AUTOINCREMENT,\n"
    "    match_id    INTEGER NOT NULL,\n"
    "    event_type  TEXT NOT NULL,\n"
    "    description TEXT NOT NULL,\n"
    "    created_at  DATETIME NOT NULL DEFAULT (datetime('now', 'localtime')),\n"
    "    CONSTRAINT fk_gl_match FOREIGN KEY (match_id) REFERENCES matches(match_id) ON DELETE CASCADE\n"
    ");",
    "CREATE TABLE IF NOT EXISTS match_outcomes ("
    "match_id INTEGER PRIMARY KEY REFERENCES matches(match_id),"
    "reason TEXT NOT NULL, total_rounds INTEGER NOT NULL, "
    "cycle_rounds INTEGER NOT NULL, main_generation INTEGER NOT NULL);",
    "CREATE TABLE IF NOT EXISTS match_placements ("
    "match_id INTEGER NOT NULL REFERENCES match_outcomes(match_id),"
    "user_id INTEGER NOT NULL REFERENCES users(user_id), display_name TEXT NOT NULL,"
    "player_number INTEGER NOT NULL, role INTEGER NOT NULL, status INTEGER NOT NULL,"
    "score INTEGER NOT NULL, bring_home INTEGER NOT NULL, rank INTEGER,"
    "PRIMARY KEY(match_id,user_id));",
    NULL
};

static int migrate(sqlite3 *db) {
    sqlite3_stmt *stmt = NULL;
    int version = -1;
    if (sqlite3_exec(db, "BEGIN IMMEDIATE", NULL, NULL, NULL) != SQLITE_OK)
        return DB_ERR_GENERIC;
    if (sqlite3_prepare_v2(db, "PRAGMA user_version", -1, &stmt, NULL) == SQLITE_OK &&
        sqlite3_step(stmt) == SQLITE_ROW) version = sqlite3_column_int(stmt, 0);
    sqlite3_finalize(stmt);
    if (version < 0 || version > DB_SCHEMA_VERSION) goto rollback;
    if (version == 0) {
        for (size_t i = 0; SCHEMA_STATEMENTS[i]; ++i)
            if (sqlite3_exec(db, SCHEMA_STATEMENTS[i], NULL, NULL, NULL) != SQLITE_OK)
                goto rollback;
        if (sqlite3_exec(db, "PRAGMA user_version=1", NULL, NULL, NULL) != SQLITE_OK)
            goto rollback;
        version = 1;
    }
    if (version == 1) {
        const char *upgrade =
            "ALTER TABLE match_outcomes ADD COLUMN rules_version INTEGER NOT NULL DEFAULT 13;"
            "CREATE INDEX idx_placements_user_match ON match_placements(user_id,match_id);"
            "CREATE INDEX idx_game_logs_match_type ON game_logs(match_id,event_type);"
            "CREATE TABLE match_start_members("
            "match_id INTEGER NOT NULL REFERENCES matches(match_id),"
            "user_id INTEGER NOT NULL REFERENCES users(user_id),"
            "player_number INTEGER NOT NULL CHECK(player_number BETWEEN 1 AND 100),"
            "PRIMARY KEY(match_id,user_id), UNIQUE(match_id,player_number));"
            "CREATE TRIGGER placement_nonnegative_insert BEFORE INSERT ON match_placements "
            "WHEN NEW.bring_home<0 BEGIN SELECT RAISE(ABORT,'negative bring_home'); END;"
            "CREATE TRIGGER placement_nonnegative_update BEFORE UPDATE OF bring_home ON match_placements "
            "WHEN NEW.bring_home<0 BEGIN SELECT RAISE(ABORT,'negative bring_home'); END;"
            "PRAGMA user_version=2;";
        if (sqlite3_exec(db, upgrade, NULL, NULL, NULL) != SQLITE_OK) goto rollback;
    }
    if (sqlite3_exec(db, "COMMIT", NULL, NULL, NULL) == SQLITE_OK) return DB_SUCCESS;
rollback:
    fprintf(stderr, "[DB ERROR] Schema migration failed: %s\n", sqlite3_errmsg(db));
    sqlite3_exec(db, "ROLLBACK", NULL, NULL, NULL);
    return DB_ERR_GENERIC;
}

int db_init(const char *db_path, sqlite3 **out_db) {
    if (!out_db) return DB_ERR_GENERIC;
    *out_db = NULL;
    if (!db_path) return DB_ERR_GENERIC;
    sqlite3 *db = NULL;
    if (sqlite3_open(db_path, &db) != SQLITE_OK) goto fail;
    sqlite3_busy_timeout(db, 1500);
    if (sqlite3_exec(db, "PRAGMA foreign_keys=ON", NULL, NULL, NULL) != SQLITE_OK ||
        migrate(db) != DB_SUCCESS) goto fail;
    if (sqlite3_exec(db, "PRAGMA journal_mode=WAL", NULL, NULL, NULL) != SQLITE_OK)
        fprintf(stderr, "[DB WARN] Could not enable WAL\n");
    *out_db = db;
    return DB_SUCCESS;

fail:
    sqlite3_close(db);
    return DB_ERR_GENERIC;
}

void db_close(sqlite3 *db) {
    if (db) {
        sqlite3_close(db);
    }
}

int db_user_create(sqlite3 *db, const char *username, const char *password_hash, int64_t *out_user_id) {
    if (!db || !username || !password_hash) return DB_ERR_GENERIC;

    size_t ulen = strlen(username);
    if (ulen < 3 || ulen > 32) {
        return DB_ERR_GENERIC;
    }

    const char *sql = "INSERT INTO users (username, password_hash) VALUES (?, ?);";
    sqlite3_stmt *stmt = NULL;

    int rc = sqlite3_prepare_v2(db, sql, -1, &stmt, NULL);
    if (rc != SQLITE_OK) {
        fprintf(stderr, "[DB ERROR] prepare db_user_create failed: %s\n", sqlite3_errmsg(db));
        return DB_ERR_GENERIC;
    }

    sqlite3_bind_text(stmt, 1, username, -1, SQLITE_STATIC);
    sqlite3_bind_text(stmt, 2, password_hash, -1, SQLITE_STATIC);

    rc = sqlite3_step(stmt);
    int result = DB_SUCCESS;

    if (rc == SQLITE_DONE) {
        if (out_user_id) {
            *out_user_id = (int64_t)sqlite3_last_insert_rowid(db);
        }
    } else if (rc == SQLITE_CONSTRAINT) {
        result = DB_ERR_EXISTS;
    } else {
        fprintf(stderr, "[DB ERROR] step db_user_create failed: %s\n", sqlite3_errmsg(db));
        result = DB_ERR_GENERIC;
    }

    sqlite3_finalize(stmt);
    return result;
}

int db_user_get_by_username(sqlite3 *db, const char *username, int64_t *out_user_id, char *out_hash_buf, size_t hash_buf_size) {
    if (!db || !username || !out_user_id || !out_hash_buf || hash_buf_size == 0) return DB_ERR_GENERIC;

    const char *sql = "SELECT user_id, password_hash FROM users WHERE username = ?;";
    sqlite3_stmt *stmt = NULL;

    int rc = sqlite3_prepare_v2(db, sql, -1, &stmt, NULL);
    if (rc != SQLITE_OK) {
        fprintf(stderr, "[DB ERROR] prepare db_user_get_by_username failed: %s\n", sqlite3_errmsg(db));
        return DB_ERR_GENERIC;
    }

    sqlite3_bind_text(stmt, 1, username, -1, SQLITE_STATIC);

    rc = sqlite3_step(stmt);
    int result = DB_SUCCESS;

    if (rc == SQLITE_ROW) {
        *out_user_id = sqlite3_column_int64(stmt, 0);
        const unsigned char *hash = sqlite3_column_text(stmt, 1);
        if (hash) {
            snprintf(out_hash_buf, hash_buf_size, "%s", (const char *)hash);
        } else {
            out_hash_buf[0] = '\0';
        }
    } else if (rc == SQLITE_DONE) {
        result = DB_ERR_NOTFOUND;
    } else {
        fprintf(stderr, "[DB ERROR] step db_user_get_by_username failed: %s\n", sqlite3_errmsg(db));
        result = DB_ERR_GENERIC;
    }

    sqlite3_finalize(stmt);
    return result;
}

int db_session_create(sqlite3 *db, const char *session_id, int64_t user_id, int duration_seconds) {
    if (!db || !session_id || user_id <= 0 || duration_seconds <= 0) return DB_ERR_GENERIC;
    if (sqlite3_exec(db, "BEGIN IMMEDIATE", NULL, NULL, NULL) != SQLITE_OK) return DB_ERR_GENERIC;
    sqlite3_stmt *stmt = NULL;
    if (db_session_invalidate_all_for_user(db, user_id) != DB_SUCCESS) goto rollback;
    const char *sql = "INSERT INTO login_sessions (session_id, user_id, expires_at, is_active) "
                      "VALUES (?, ?, datetime('now', printf('+%d seconds', ?), 'localtime'), 1);";
    if (sqlite3_prepare_v2(db, sql, -1, &stmt, NULL) != SQLITE_OK) goto rollback;
    sqlite3_bind_text(stmt, 1, session_id, -1, SQLITE_STATIC);
    sqlite3_bind_int64(stmt, 2, user_id);
    sqlite3_bind_int(stmt, 3, duration_seconds);
    if (sqlite3_step(stmt) != SQLITE_DONE) goto rollback;
    sqlite3_finalize(stmt);
    stmt = NULL;
    if (sqlite3_exec(db, "COMMIT", NULL, NULL, NULL) == SQLITE_OK) return DB_SUCCESS;
rollback:
    sqlite3_finalize(stmt);
    sqlite3_exec(db, "ROLLBACK", NULL, NULL, NULL);
    return DB_ERR_GENERIC;
}

int db_session_validate(sqlite3 *db, const char *session_id, int64_t *out_user_id, char *out_username, size_t username_size) {
    if (!db || !session_id || !out_user_id) return DB_ERR_GENERIC;

    const char *sql = "SELECT s.user_id, u.username FROM login_sessions s "
                      "JOIN users u ON s.user_id = u.user_id "
                      "WHERE s.session_id = ? AND s.is_active = 1 "
                      "AND s.expires_at > datetime('now', 'localtime');";
    sqlite3_stmt *stmt = NULL;

    int rc = sqlite3_prepare_v2(db, sql, -1, &stmt, NULL);
    if (rc != SQLITE_OK) {
        fprintf(stderr, "[DB ERROR] prepare db_session_validate failed: %s\n", sqlite3_errmsg(db));
        return DB_ERR_GENERIC;
    }

    sqlite3_bind_text(stmt, 1, session_id, -1, SQLITE_STATIC);

    rc = sqlite3_step(stmt);
    int result = DB_SUCCESS;

    if (rc == SQLITE_ROW) {
        *out_user_id = sqlite3_column_int64(stmt, 0);
        if (out_username && username_size > 0) {
            const unsigned char *uname = sqlite3_column_text(stmt, 1);
            if (uname) {
                snprintf(out_username, username_size, "%s", (const char *)uname);
            } else {
                out_username[0] = '\0';
            }
        }
    } else if (rc == SQLITE_DONE) {
        result = DB_ERR_NOTFOUND;
    } else {
        fprintf(stderr, "[DB ERROR] step db_session_validate failed: %s\n", sqlite3_errmsg(db));
        result = DB_ERR_GENERIC;
    }

    sqlite3_finalize(stmt);
    return result;
}

int db_session_invalidate(sqlite3 *db, const char *session_id) {
    if (!db || !session_id) return DB_ERR_GENERIC;

    const char *sql = "UPDATE login_sessions SET is_active = 0 WHERE session_id = ?;";
    sqlite3_stmt *stmt = NULL;

    int rc = sqlite3_prepare_v2(db, sql, -1, &stmt, NULL);
    if (rc != SQLITE_OK) {
        fprintf(stderr, "[DB ERROR] prepare db_session_invalidate failed: %s\n", sqlite3_errmsg(db));
        return DB_ERR_GENERIC;
    }

    sqlite3_bind_text(stmt, 1, session_id, -1, SQLITE_STATIC);

    rc = sqlite3_step(stmt);
    int result = (rc == SQLITE_DONE) ? DB_SUCCESS : DB_ERR_GENERIC;

    sqlite3_finalize(stmt);
    return result;
}

int db_session_invalidate_all_for_user(sqlite3 *db, int64_t user_id) {
    if (!db || user_id <= 0) return DB_ERR_GENERIC;

    const char *sql = "UPDATE login_sessions SET is_active = 0 WHERE user_id = ? AND is_active = 1;";
    sqlite3_stmt *stmt = NULL;

    int rc = sqlite3_prepare_v2(db, sql, -1, &stmt, NULL);
    if (rc != SQLITE_OK) {
        fprintf(stderr, "[DB ERROR] prepare db_session_invalidate_all_for_user failed: %s\n", sqlite3_errmsg(db));
        return DB_ERR_GENERIC;
    }

    sqlite3_bind_int64(stmt, 1, user_id);

    rc = sqlite3_step(stmt);
    int result = (rc == SQLITE_DONE) ? DB_SUCCESS : DB_ERR_GENERIC;

    sqlite3_finalize(stmt);
    return result;
}

int db_question_add(sqlite3 *db, const char *content, const char *options_json,
                    const char *correct_choice, int64_t *out_question_id) {
    if (!db || !content || !options_json || !correct_choice) return DB_ERR_GENERIC;

    const char *sql = "INSERT INTO questions (content, options_json, correct_choice, is_active) "
                      "VALUES (?, ?, ?, 1);";
    sqlite3_stmt *stmt = NULL;

    int rc = sqlite3_prepare_v2(db, sql, -1, &stmt, NULL);
    if (rc != SQLITE_OK) {
        fprintf(stderr, "[DB ERROR] prepare db_question_add failed: %s\n", sqlite3_errmsg(db));
        return DB_ERR_GENERIC;
    }

    sqlite3_bind_text(stmt, 1, content, -1, SQLITE_STATIC);
    sqlite3_bind_text(stmt, 2, options_json, -1, SQLITE_STATIC);
    sqlite3_bind_text(stmt, 3, correct_choice, -1, SQLITE_STATIC);

    rc = sqlite3_step(stmt);
    int result = DB_SUCCESS;

    if (rc == SQLITE_DONE) {
        if (out_question_id) {
            *out_question_id = (int64_t)sqlite3_last_insert_rowid(db);
        }
    } else {
        fprintf(stderr, "[DB ERROR] step db_question_add failed: %s\n", sqlite3_errmsg(db));
        result = DB_ERR_GENERIC;
    }

    sqlite3_finalize(stmt);
    return result;
}

static void extract_question_row(sqlite3_stmt *stmt, DbQuestion *out_q) {
    out_q->question_id = sqlite3_column_int64(stmt, 0);

    const unsigned char *txt_content = sqlite3_column_text(stmt, 1);
    snprintf(out_q->content, sizeof(out_q->content), "%s", txt_content ? (const char *)txt_content : "");

    const unsigned char *txt_opts = sqlite3_column_text(stmt, 2);
    snprintf(out_q->options_json, sizeof(out_q->options_json), "%s", txt_opts ? (const char *)txt_opts : "{}");

    const unsigned char *txt_correct = sqlite3_column_text(stmt, 3);
    snprintf(out_q->correct_choice, sizeof(out_q->correct_choice), "%s", txt_correct ? (const char *)txt_correct : "");

    out_q->is_active = sqlite3_column_int(stmt, 4);
}

int db_question_get_by_id(sqlite3 *db, int64_t question_id, DbQuestion *out_q) {
    if (!db || question_id <= 0 || !out_q) return DB_ERR_GENERIC;

    const char *sql = "SELECT question_id, content, options_json, correct_choice, is_active "
                      "FROM questions WHERE question_id = ?;";
    sqlite3_stmt *stmt = NULL;

    int rc = sqlite3_prepare_v2(db, sql, -1, &stmt, NULL);
    if (rc != SQLITE_OK) {
        fprintf(stderr, "[DB ERROR] prepare db_question_get_by_id failed: %s\n", sqlite3_errmsg(db));
        return DB_ERR_GENERIC;
    }

    sqlite3_bind_int64(stmt, 1, question_id);

    rc = sqlite3_step(stmt);
    int result = DB_SUCCESS;

    if (rc == SQLITE_ROW) {
        extract_question_row(stmt, out_q);
    } else if (rc == SQLITE_DONE) {
        result = DB_ERR_NOTFOUND;
    } else {
        fprintf(stderr, "[DB ERROR] step db_question_get_by_id failed: %s\n", sqlite3_errmsg(db));
        result = DB_ERR_GENERIC;
    }

    sqlite3_finalize(stmt);
    return result;
}

int db_question_get_random(sqlite3 *db, DbQuestion *out_q) {
    if (!db || !out_q) return DB_ERR_GENERIC;

    const char *sql = "SELECT question_id, content, options_json, correct_choice, is_active "
                      "FROM questions WHERE is_active = 1 ORDER BY RANDOM() LIMIT 1;";
    sqlite3_stmt *stmt = NULL;

    int rc = sqlite3_prepare_v2(db, sql, -1, &stmt, NULL);
    if (rc != SQLITE_OK) {
        fprintf(stderr, "[DB ERROR] prepare db_question_get_random failed: %s\n", sqlite3_errmsg(db));
        return DB_ERR_GENERIC;
    }

    rc = sqlite3_step(stmt);
    int result = DB_SUCCESS;

    if (rc == SQLITE_ROW) {
        extract_question_row(stmt, out_q);
    } else if (rc == SQLITE_DONE) {
        result = DB_ERR_NOTFOUND;
    } else {
        fprintf(stderr, "[DB ERROR] step db_question_get_random failed: %s\n", sqlite3_errmsg(db));
        result = DB_ERR_GENERIC;
    }

    sqlite3_finalize(stmt);
    return result;
}

static unsigned selection_options(const char *options) {
    if (!json_wire_object(options) || strchr(options, '\n') || strchr(options, '\r'))
        return 0;
    const unsigned char *p = (const unsigned char *)options;
    json_space(&p);
    ++p;
    unsigned mask = 0;
    unsigned count = 0;
    for (;;) {
        json_space(&p);
        if (*p == '}') break;
        const unsigned char *key = p;
        if (!json_wire_string(&p) || p - key != 3 || key[1] < 'A' || key[1] > 'D')
            return 0;
        unsigned bit = 1u << (key[1] - 'A');
        if (mask & bit) return 0;
        json_space(&p);
        ++p;
        json_space(&p);
        const unsigned char *value = p;
        if (!json_wire_string(&p) || p - value <= 2) return 0;
        mask |= bit;
        ++count;
        json_space(&p);
        if (*p != ',') break;
        ++p;
    }
    return count >= 2 ? mask : 0;
}

static bool selection_row_fits(sqlite3_stmt *stmt) {
    const int caps[] = {QUESTION_CONTENT_MAX_LEN, QUESTION_OPTIONS_MAX_LEN,
                        QUESTION_CHOICE_MAX_LEN};
    for (int column = 1; column <= 3; ++column) {
        const unsigned char *data = sqlite3_column_text(stmt, column);
        int bytes = sqlite3_column_bytes(stmt, column);
        if (!data || bytes <= 0 || bytes >= caps[column - 1] ||
            memchr(data, 0, (size_t)bytes)) return false;
    }
    return true;
}

DbSelectionQuestionResult db_question_next_selection(
    sqlite3 *db, int64_t after_id, DbQuestion *question, unsigned *option_mask) {
    sqlite3_stmt *stmt = NULL;
    const char *sql = "SELECT question_id, content, options_json, correct_choice, is_active "
                      "FROM questions WHERE is_active=1 AND question_id>? ORDER BY question_id";
    if (sqlite3_prepare_v2(db, sql, -1, &stmt, NULL) != SQLITE_OK)
        return DB_SELECTION_QUERY_ERROR;
    if (sqlite3_bind_int64(stmt, 1, after_id) != SQLITE_OK) {
        sqlite3_finalize(stmt);
        return DB_SELECTION_QUERY_ERROR;
    }

    DbSelectionQuestionResult result = DB_SELECTION_EXHAUSTED;
    int rc;
    while ((rc = sqlite3_step(stmt)) == SQLITE_ROW) {
        result = DB_SELECTION_INVALID_DATA;
        if (!selection_row_fits(stmt)) continue;
        extract_question_row(stmt, question);
        unsigned mask = selection_options(question->options_json);
        char correct = question->correct_choice[0];
        char escaped[QUESTION_CONTENT_MAX_LEN * 6 + 1];
        if (correct < 'A' || correct > 'D' || question->correct_choice[1] ||
            !(mask & (1u << (correct - 'A'))) ||
            !json_escape(question->content, escaped, sizeof(escaped))) continue;
        *option_mask = mask;
        result = DB_SELECTION_FOUND;
        break;
    }
    if (rc != SQLITE_ROW && rc != SQLITE_DONE) result = DB_SELECTION_QUERY_ERROR;
    sqlite3_finalize(stmt);
    return result;
}

int db_question_format_client_json(const DbQuestion *q, char *out_buf, size_t out_size) {
    if (!q || !out_buf || out_size == 0) return -1;

    /*
     * Định dạng gửi client: tuyệt đối KHÔNG chứa trường `correct_choice`!
     * Format: {"question_id":%lld,"content":"...","options":%s}
     */
    int written = snprintf(out_buf, out_size,
                           "{\"question_id\":%lld,\"content\":\"%s\",\"options\":%s}",
                           (long long)q->question_id,
                           q->content,
                           q->options_json[0] ? q->options_json : "{}");

    if (written < 0 || (size_t)written >= out_size) {
        return -1;
    }

    return 0;
}

/* =========================================================================
 * P9.3 — Ghi lịch sử lượt thi theo giao dịch logic nhất quán (Atomic Transaction)
 * ========================================================================= */

int db_round_record_history_tx(sqlite3 *db, const DbRoundHistoryTx *tx) {
    if (!db || !tx || tx->match_id <= 0 || tx->round_id <= 0 ||
        tx->answer_count < 0 || tx->answer_count > DB_MAX_ROUND_ANSWERS ||
        tx->transfer_count < 0 || tx->transfer_count > DB_MAX_SCORE_TRANSFERS) {
        return DB_ERR_GENERIC;
    }

    char *err_msg = NULL;
    /* 1. Mở giao dịch IMMEDIATE để giành quyền ghi, tránh deadlock giữa nhiều luồng */
    int rc = sqlite3_exec(db, "BEGIN IMMEDIATE TRANSACTION;", NULL, NULL, &err_msg);
    if (rc != SQLITE_OK) {
        fprintf(stderr, "[DB ERROR] BEGIN TRANSACTION failed: %s\n", err_msg ? err_msg : "");
        sqlite3_free(err_msg);
        return DB_ERR_GENERIC;
    }

    /* 2. Đảm bảo bản ghi matches tồn tại cho match_id */
    const char *sql_match = "INSERT OR IGNORE INTO matches (match_id, status) VALUES (?, 'ACTIVE');";
    sqlite3_stmt *stmt_match = NULL;
    rc = sqlite3_prepare_v2(db, sql_match, -1, &stmt_match, NULL);
    if (rc != SQLITE_OK) {
        goto rollback;
    }
    sqlite3_bind_int64(stmt_match, 1, tx->match_id);
    rc = sqlite3_step(stmt_match);
    sqlite3_finalize(stmt_match);
    if (rc != SQLITE_DONE) {
        goto rollback;
    }

    /* 3. Ghi thông tin lượt thi vào bảng rounds */
    const char *sql_round = "INSERT INTO rounds "
                            "(round_id, match_id, question_id, round_type, main_user_id, status) "
                            "VALUES (?, ?, ?, ?, ?, ?);";
    sqlite3_stmt *stmt_round = NULL;
    rc = sqlite3_prepare_v2(db, sql_round, -1, &stmt_round, NULL);
    if (rc != SQLITE_OK) {
        goto rollback;
    }
    sqlite3_bind_int(stmt_round, 1, tx->round_id);
    sqlite3_bind_int64(stmt_round, 2, tx->match_id);
    if (tx->question_id > 0) {
        sqlite3_bind_int64(stmt_round, 3, tx->question_id);
    } else {
        sqlite3_bind_null(stmt_round, 3);
    }
    sqlite3_bind_text(stmt_round, 4, tx->round_type ? tx->round_type : "MAIN", -1, SQLITE_STATIC);
    if (tx->main_user_id > 0) {
        sqlite3_bind_int64(stmt_round, 5, tx->main_user_id);
    } else {
        sqlite3_bind_null(stmt_round, 5);
    }
    sqlite3_bind_text(stmt_round, 6, tx->status ? tx->status : "EVALUATED", -1, SQLITE_STATIC);

    rc = sqlite3_step(stmt_round);
    sqlite3_finalize(stmt_round);
    if (rc != SQLITE_DONE) {
        goto rollback;
    }

    /* 4. Ghi tất cả câu trả lời của các người chơi vào bảng answers */
    if (tx->answer_count > 0) {
        const char *sql_ans = "INSERT INTO answers "
                              "(round_id, match_id, user_id, choice, is_correct) "
                              "VALUES (?, ?, ?, ?, ?);";
        sqlite3_stmt *stmt_ans = NULL;
        rc = sqlite3_prepare_v2(db, sql_ans, -1, &stmt_ans, NULL);
        if (rc != SQLITE_OK) {
            goto rollback;
        }

        for (int i = 0; i < tx->answer_count; i++) {
            const DbRoundAnswerRecord *ans = &tx->answers[i];
            sqlite3_reset(stmt_ans);
            sqlite3_clear_bindings(stmt_ans);

            sqlite3_bind_int(stmt_ans, 1, tx->round_id);
            sqlite3_bind_int64(stmt_ans, 2, tx->match_id);
            sqlite3_bind_int64(stmt_ans, 3, ans->user_id);
            sqlite3_bind_text(stmt_ans, 4, ans->choice, -1, SQLITE_STATIC);
            sqlite3_bind_int(stmt_ans, 5, ans->is_correct ? 1 : 0);

            rc = sqlite3_step(stmt_ans);
            if (rc != SQLITE_DONE) {
                sqlite3_finalize(stmt_ans);
                goto rollback;
            }
        }
        sqlite3_finalize(stmt_ans);
    }

    /* 5. Ghi các bản ghi chuyển dịch điểm vào bảng score_transfers */
    if (tx->transfer_count > 0) {
        const char *sql_tr = "INSERT INTO score_transfers "
                             "(round_id, match_id, from_user_id, to_user_id, amount_units, reason) "
                             "VALUES (?, ?, ?, ?, ?, ?);";
        sqlite3_stmt *stmt_tr = NULL;
        rc = sqlite3_prepare_v2(db, sql_tr, -1, &stmt_tr, NULL);
        if (rc != SQLITE_OK) {
            goto rollback;
        }

        for (int i = 0; i < tx->transfer_count; i++) {
            const DbScoreTransferRecord *tr = &tx->transfers[i];
            sqlite3_reset(stmt_tr);
            sqlite3_clear_bindings(stmt_tr);

            sqlite3_bind_int(stmt_tr, 1, tx->round_id);
            sqlite3_bind_int64(stmt_tr, 2, tx->match_id);
            if (tr->from_user_id > 0) {
                sqlite3_bind_int64(stmt_tr, 3, tr->from_user_id);
            } else {
                sqlite3_bind_null(stmt_tr, 3);
            }
            if (tr->to_user_id > 0) {
                sqlite3_bind_int64(stmt_tr, 4, tr->to_user_id);
            } else {
                sqlite3_bind_null(stmt_tr, 4);
            }
            sqlite3_bind_int(stmt_tr, 5, tr->amount_units);
            sqlite3_bind_text(stmt_tr, 6, tr->reason, -1, SQLITE_STATIC);

            rc = sqlite3_step(stmt_tr);
            if (rc != SQLITE_DONE) {
                sqlite3_finalize(stmt_tr);
                goto rollback;
            }
        }
        sqlite3_finalize(stmt_tr);
    }

    /* 6. Ghi nhật ký sự kiện vào bảng game_logs */
    if (tx->event_type && tx->event_description) {
        const char *sql_log = "INSERT INTO game_logs (match_id, event_type, description) VALUES (?, ?, ?);";
        sqlite3_stmt *stmt_log = NULL;
        rc = sqlite3_prepare_v2(db, sql_log, -1, &stmt_log, NULL);
        if (rc != SQLITE_OK) {
            goto rollback;
        }

        sqlite3_bind_int64(stmt_log, 1, tx->match_id);
        sqlite3_bind_text(stmt_log, 2, tx->event_type, -1, SQLITE_STATIC);
        sqlite3_bind_text(stmt_log, 3, tx->event_description, -1, SQLITE_STATIC);

        rc = sqlite3_step(stmt_log);
        sqlite3_finalize(stmt_log);
        if (rc != SQLITE_DONE) {
            goto rollback;
        }
    }

    /* 7. Xác nhận giao dịch COMMIT */
    rc = sqlite3_exec(db, "COMMIT;", NULL, NULL, &err_msg);
    if (rc != SQLITE_OK) {
        fprintf(stderr, "[DB ERROR] COMMIT failed: %s\n", err_msg ? err_msg : "");
        sqlite3_free(err_msg);
        goto rollback;
    }

    return DB_SUCCESS;

rollback:
    sqlite3_exec(db, "ROLLBACK;", NULL, NULL, NULL);
    fprintf(stderr, "[DB WARN] Giao dịch ghi lịch sử lượt thi thất bại -> ĐÃ ROLLBACK toàn bộ.\n");
    return DB_ERR_GENERIC;
}


int db_finish_match(sqlite3 *db, const MatchContext *match, const MatchPlacement *placements) {
    if (!db || !match || !placements || !match->finish_reason ||
        match->player_count < 2 || match->player_count > MAX_MATCH_PLAYERS) return DB_ERR_GENERIC;
    if (sqlite3_exec(db, "BEGIN IMMEDIATE", NULL, NULL, NULL) != SQLITE_OK) return DB_ERR_GENERIC;
    sqlite3_stmt *stmt = NULL;
    const char *sql = "INSERT INTO matches(match_id,status,ended_at,winner_user_id) "
                      "VALUES(?,'FINISHED',datetime('now'),?) "
                      "ON CONFLICT(match_id) DO UPDATE SET status='FINISHED', "
                      "ended_at=excluded.ended_at,winner_user_id=excluded.winner_user_id "
                      "WHERE matches.status='ACTIVE'";
    if (sqlite3_prepare_v2(db, sql, -1, &stmt, NULL) != SQLITE_OK) goto rollback;
    sqlite3_bind_int64(stmt, 1, match->match_id);
    if (match->winner_user_id > 0) sqlite3_bind_int64(stmt, 2, match->winner_user_id);
    else sqlite3_bind_null(stmt, 2);
    if (sqlite3_step(stmt) != SQLITE_DONE || sqlite3_changes(db) != 1) goto rollback;
    sqlite3_finalize(stmt);
    stmt = NULL;

    sql = "INSERT INTO match_outcomes(match_id,reason,total_rounds,cycle_rounds,main_generation,rules_version) "
          "VALUES(?,?,?,?,?,13)";
    if (sqlite3_prepare_v2(db, sql, -1, &stmt, NULL) != SQLITE_OK) goto rollback;
    sqlite3_bind_int64(stmt, 1, match->match_id);
    sqlite3_bind_text(stmt, 2, match->finish_reason, -1, SQLITE_STATIC);
    sqlite3_bind_int(stmt, 3, match->rounds_completed);
    sqlite3_bind_int(stmt, 4, match->cycle_completed);
    sqlite3_bind_int64(stmt, 5, (sqlite3_int64)match->main_generation);
    if (sqlite3_step(stmt) != SQLITE_DONE) goto rollback;
    sqlite3_finalize(stmt);
    stmt = NULL;

    sql = "INSERT INTO match_placements VALUES(?,?,?,?,?,?,?,?,?)";
    if (sqlite3_prepare_v2(db, sql, -1, &stmt, NULL) != SQLITE_OK) goto rollback;
    for (int i = 0; i < match->player_count; ++i) {
        const MatchPlayer *p = &match->players[i];
        sqlite3_bind_int64(stmt, 1, match->match_id);
        sqlite3_bind_int64(stmt, 2, p->user_id);
        sqlite3_bind_text(stmt, 3, p->username, -1, SQLITE_STATIC);
        sqlite3_bind_int(stmt, 4, p->player_number);
        sqlite3_bind_int(stmt, 5, p->role);
        sqlite3_bind_int(stmt, 6, p->status);
        sqlite3_bind_int(stmt, 7, p->score_units);
        sqlite3_bind_int(stmt, 8, placements[i].bring_home);
        if (placements[i].rank) sqlite3_bind_int(stmt, 9, placements[i].rank);
        else sqlite3_bind_null(stmt, 9);
        if (sqlite3_step(stmt) != SQLITE_DONE || sqlite3_reset(stmt) != SQLITE_OK) goto rollback;
    }
    sqlite3_finalize(stmt);
    stmt = NULL;
    if (sqlite3_exec(db, "COMMIT", NULL, NULL, NULL) == SQLITE_OK) return DB_SUCCESS;
rollback:
    sqlite3_finalize(stmt);
    sqlite3_exec(db, "ROLLBACK", NULL, NULL, NULL);
    return DB_ERR_GENERIC;
}


/* Capture the authoritative roster once, at the end of a valid countdown. */
int db_start_match(sqlite3 *db, const MatchContext *match) {
    if (sqlite3_exec(db, "BEGIN IMMEDIATE", NULL, NULL, NULL) != SQLITE_OK) return DB_ERR_GENERIC;
    sqlite3_stmt *stmt = NULL;
    if (sqlite3_prepare_v2(db, "INSERT INTO matches(match_id) VALUES(?)",
                           -1, &stmt, NULL) != SQLITE_OK) goto rollback;
    sqlite3_bind_int64(stmt, 1, match->match_id);
    if (sqlite3_step(stmt) != SQLITE_DONE) goto rollback;
    sqlite3_finalize(stmt);
    stmt = NULL;
    if (sqlite3_prepare_v2(db, "INSERT INTO match_start_members VALUES(?,?,?)",
                           -1, &stmt, NULL) != SQLITE_OK) goto rollback;
    for (int i = 0; i < match->player_count; ++i) {
        sqlite3_bind_int64(stmt, 1, match->match_id);
        sqlite3_bind_int64(stmt, 2, match->players[i].user_id);
        sqlite3_bind_int(stmt, 3, match->players[i].player_number);
        if (sqlite3_step(stmt) != SQLITE_DONE || sqlite3_reset(stmt) != SQLITE_OK) goto rollback;
    }
    sqlite3_finalize(stmt);
    stmt = NULL;
    if (sqlite3_exec(db, "COMMIT", NULL, NULL, NULL) == SQLITE_OK) return DB_SUCCESS;
rollback:
    sqlite3_finalize(stmt);
    sqlite3_exec(db, "ROLLBACK", NULL, NULL, NULL);
    return DB_ERR_GENERIC;
}

int db_match_event(sqlite3 *db, int64_t match_id, const char *kind, const char *payload) {
    sqlite3_stmt *stmt = NULL;
    if (sqlite3_prepare_v2(db, "INSERT INTO game_logs(match_id,event_type,description) VALUES(?,?,?)",
                           -1, &stmt, NULL) != SQLITE_OK) return DB_ERR_GENERIC;
    sqlite3_bind_int64(stmt, 1, match_id);
    sqlite3_bind_text(stmt, 2, kind, -1, SQLITE_STATIC);
    sqlite3_bind_text(stmt, 3, payload, -1, SQLITE_STATIC);
    int rc = sqlite3_step(stmt);
    sqlite3_finalize(stmt);
    return rc == SQLITE_DONE ? DB_SUCCESS : DB_ERR_GENERIC;
}

/* All column names below are fixed SQL aliases, never supplied by the client. */
static bool page_append(char *out, size_t cap, size_t *used, const char *fmt, ...) {
    va_list args;
    va_start(args, fmt);
    int n = vsnprintf(out + *used, cap - *used, fmt, args);
    va_end(args);
    if (n < 0 || (size_t)n >= cap - *used) return false;
    *used += (size_t)n;
    return true;
}

static bool page_row(sqlite3_stmt *stmt, char *out, size_t cap, size_t *used) {
    if (!page_append(out, cap, used, "{")) return false;
    for (int i = 0; i < sqlite3_column_count(stmt); ++i) {
        if (!page_append(out, cap, used, "%s\"%s\":", i ? "," : "", sqlite3_column_name(stmt,i)))
            return false;
        int type = sqlite3_column_type(stmt,i);
        if (type == SQLITE_NULL) {
            if (!page_append(out,cap,used,"null")) return false;
        } else if (type == SQLITE_INTEGER) {
            if (!page_append(out,cap,used,"%" PRId64,(int64_t)sqlite3_column_int64(stmt,i))) return false;
        } else if (type == SQLITE_TEXT) {
            char escaped[1537];
            const char *value = (const char *)sqlite3_column_text(stmt,i);
            if (!value || !json_escape(value, escaped, sizeof(escaped)) ||
                !page_append(out,cap,used,"\"%s\"",escaped)) return false;
        } else return false;
    }
    return page_append(out,cap,used,"}");
}

#define FINAL_JOIN " JOIN match_outcomes o USING(match_id) JOIN matches m USING(match_id) "
#define FINAL_ONLY "m.status='FINISHED' AND o.rules_version=13"
#define MY_FIELDS "p.role,p.status,p.score,p.bring_home,p.rank"
#define SUMMARY_FIELDS "m.match_id,m.started_at,m.ended_at,m.winner_user_id,o.reason,o.total_rounds," \
    "(SELECT count(*) FROM match_placements q WHERE q.match_id=m.match_id) AS player_count"

/* The connection owner serializes db_read_page. TEMP state belongs to that
 * connection. Both local writes and commits by other connections invalidate it. */
static int refresh_leaderboard(sqlite3 *db) {
    static const char rebuild[] =
        "DELETE FROM temp.board_rows;"
        "INSERT INTO temp.board_rows "
        "WITH valid AS MATERIALIZED (SELECT m.match_id FROM matches m"
        " JOIN match_outcomes o USING(match_id) WHERE " FINAL_ONLY "),"
        " totals AS (SELECT p.user_id,SUM(p.bring_home) AS total_points FROM valid v"
        " CROSS JOIN match_placements p ON p.match_id=v.match_id"
        " GROUP BY p.user_id HAVING SUM(p.bring_home)>0),"
        "ranked AS (SELECT user_id,total_points,RANK() OVER (ORDER BY total_points DESC) AS rank FROM totals)"
        " SELECT r.user_id,u.username,r.total_points,r.rank FROM ranked r JOIN users u USING(user_id);"
        "DELETE FROM temp.board_stamp;";
    static const char setup[] =
        "CREATE TEMP TABLE IF NOT EXISTS board_rows("
        "user_id INTEGER,username TEXT,total_points INTEGER,rank INTEGER,"
        "PRIMARY KEY(rank,user_id)) WITHOUT ROWID;"
        "CREATE TEMP TABLE IF NOT EXISTS board_stamp(local_changes INTEGER,remote_version INTEGER);";
    sqlite3_stmt *stamp = NULL;
    if (sqlite3_prepare_v2(db, "PRAGMA main.data_version", -1, &stamp, NULL) != SQLITE_OK)
        return DB_ERR_GENERIC;
    int rc = sqlite3_step(stamp);
    sqlite3_int64 version = sqlite3_column_int64(stamp, 0);
    sqlite3_finalize(stamp);
    stamp = NULL;
    /* Observe the version before opening the read snapshot. A commit in
     * between can only cause a conservative rebuild on the next request. */
    if (rc != SQLITE_ROW || sqlite3_exec(db, "BEGIN", NULL, NULL, NULL) != SQLITE_OK)
        return DB_ERR_GENERIC;
    rc = sqlite3_exec(db, setup, NULL, NULL, NULL);
    if (rc == SQLITE_OK)
        rc = sqlite3_prepare_v2(db,
            "SELECT 1 FROM temp.board_stamp"
            " WHERE local_changes=total_changes() AND remote_version=?1",
            -1, &stamp, NULL);
    if (rc == SQLITE_OK) rc = sqlite3_bind_int64(stamp, 1, version);
    if (rc == SQLITE_OK) rc = sqlite3_step(stamp);
    sqlite3_finalize(stamp);
    stamp = NULL;
    if (rc == SQLITE_DONE) {
        rc = sqlite3_exec(db, rebuild, NULL, NULL, NULL);
        if (rc == SQLITE_OK)
            rc = sqlite3_prepare_v2(db,
                "INSERT INTO temp.board_stamp VALUES(total_changes()+1,?1)", -1, &stamp, NULL);
        if (rc == SQLITE_OK) rc = sqlite3_bind_int64(stamp, 1, version);
        if (rc == SQLITE_OK) rc = sqlite3_step(stamp);
        sqlite3_finalize(stamp);
    }
    if ((rc == SQLITE_ROW || rc == SQLITE_DONE) &&
        sqlite3_exec(db, "COMMIT", NULL, NULL, NULL) == SQLITE_OK) return DB_SUCCESS;
    sqlite3_exec(db, "ROLLBACK", NULL, NULL, NULL);
    return DB_ERR_GENERIC;
}

static const char *const PAGE_SQL[] = {
    [DB_HISTORY] =
        "SELECT json_object('match_id',m.match_id,'started_at',m.started_at,"
        "'ended_at',m.ended_at,'winner_user_id',m.winner_user_id,'reason',o.reason,"
        "'total_rounds',o.total_rounds,'player_count',"
        "(SELECT count(*) FROM match_placements q WHERE q.match_id=p.match_id),"
        "'role',p.role,'status',p.status,'score',p.score,'bring_home',p.bring_home,'rank',p.rank)"
        " FROM match_placements p" FINAL_JOIN
        "WHERE p.user_id=?1 AND " FINAL_ONLY " ORDER BY p.match_id DESC LIMIT ?3 OFFSET ?4",
    [DB_LEADERBOARD] =
        "SELECT user_id,username,total_points,rank FROM temp.board_rows"
        " ORDER BY rank,user_id LIMIT ?3 OFFSET ?4",
    [DB_DETAIL_SUMMARY] =
        "SELECT " SUMMARY_FIELDS ",o.cycle_rounds,o.main_generation"
        " FROM match_placements p" FINAL_JOIN "WHERE p.user_id=?1 AND m.match_id=?2",
    [DB_DETAIL_MY_RESULT] =
        "SELECT p.user_id,p.display_name,p.player_number," MY_FIELDS
        " FROM match_placements p WHERE p.user_id=?1 AND p.match_id=?2",
    [DB_DETAIL_PLAYERS] =
        "SELECT p.user_id,p.display_name,p.player_number," MY_FIELDS
        " FROM match_placements p WHERE p.match_id=?2"
        " ORDER BY p.rank IS NULL,p.rank,p.user_id LIMIT ?3 OFFSET ?4",
    [DB_DETAIL_ROUNDS] =
        "WITH page AS (SELECT round_id,main_user_id FROM rounds WHERE match_id=?2"
        " ORDER BY round_id LIMIT ?3 OFFSET ?4),"
        " logs AS (SELECT description AS doc FROM game_logs WHERE match_id=?2"
        " AND event_type='ROUND_EVALUATED_V13' AND json_valid(description))"
        " SELECT r.round_id,r.main_user_id,"
        " json_extract(l.doc,'$.payload.outcome') AS outcome,"
        " json_extract(l.doc,'$.payload.main_generation') AS main_generation,"
        " json_extract(l.doc,'$.payload.new_main_id') AS next_main_id,"
        " json_extract(d.value,'$.old_score') AS old_score,"
        " json_extract(d.value,'$.new_score') AS new_score,"
        " json_extract(d.value,'$.score_delta') AS score_delta,"
        " json_extract(d.value,'$.timeout') AS timed_out,"
        " json_extract(d.value,'$.skip_remaining') AS skip_remaining,"
        " json_extract(d.value,'$.status') AS player_status,"
        " a.is_correct AS my_answer_correct"
        " FROM page r LEFT JOIN logs l ON json_extract(l.doc,'$.round_id')=r.round_id"
        " LEFT JOIN json_each(l.doc,'$.payload.deltas') d ON json_extract(d.value,'$.user_id')=?1"
        " LEFT JOIN answers a ON a.match_id=?2 AND a.round_id=r.round_id AND a.user_id=?1"
        " ORDER BY r.round_id"
};

int db_read_page(sqlite3 *db, DbReadKind kind, int64_t uid, int64_t match_id,
                 int limit, int offset, char *out, size_t cap) {
    if (!db || !out || !cap || uid <= 0 || kind < DB_HISTORY || kind > DB_DETAIL_ROUNDS ||
        limit <= 0 || limit > DB_PAGE_LIMIT || offset < 0 || offset > DB_PAGE_OFFSET_MAX)
        return DB_ERR_GENERIC;
    if (kind == DB_LEADERBOARD && refresh_leaderboard(db) != DB_SUCCESS)
        return DB_ERR_GENERIC;
    sqlite3_stmt *stmt = NULL;
    if (kind >= DB_DETAIL_SUMMARY) {
        const char *access = "SELECT 1 FROM match_placements p" FINAL_JOIN
            "WHERE m.match_id=?1 AND p.user_id=?2 AND " FINAL_ONLY;
        if (sqlite3_prepare_v2(db,access,-1,&stmt,NULL) != SQLITE_OK) return DB_ERR_GENERIC;
        sqlite3_bind_int64(stmt,1,match_id);
        sqlite3_bind_int64(stmt,2,uid);
        int rc = sqlite3_step(stmt);
        sqlite3_finalize(stmt);
        stmt = NULL;
        if (rc != SQLITE_ROW) return rc == SQLITE_DONE ? DB_ERR_NOTFOUND : DB_ERR_GENERIC;
    }
    if (sqlite3_prepare_v2(db,PAGE_SQL[kind],-1,&stmt,NULL) != SQLITE_OK) return DB_ERR_GENERIC;
    int nparams = sqlite3_bind_parameter_count(stmt);
    if (nparams >= 1) sqlite3_bind_int64(stmt,1,uid);
    if (nparams >= 2) sqlite3_bind_int64(stmt,2,match_id);
    if (nparams >= 3) sqlite3_bind_int(stmt,3,limit+1);
    if (nparams >= 4) sqlite3_bind_int(stmt,4,offset);
    size_t used = 0;
    int count = 0, rc, result = DB_ERR_GENERIC;
    if (!page_append(out,cap,&used,"{\"offset\":%d,\"limit\":%d,\"rows\":[",offset,limit)) goto done;
    while ((rc = sqlite3_step(stmt)) == SQLITE_ROW && count < limit) {
        if (count && !page_append(out,cap,&used,",")) goto done;
        if (kind == DB_HISTORY) {
            const char *row = (const char *)sqlite3_column_text(stmt, 0);
            if (!row || !page_append(out, cap, &used, "%s", row)) goto done;
        } else if (!page_row(stmt,out,cap,&used)) goto done;
        ++count;
    }
    if (rc == SQLITE_DONE || rc == SQLITE_ROW) {
        if (page_append(out,cap,&used,"],\"count\":%d,\"has_more\":%s}",
                        count,rc == SQLITE_ROW ? "true" : "false")) result = DB_SUCCESS;
    }
done:
    sqlite3_finalize(stmt);
    return result;
}
