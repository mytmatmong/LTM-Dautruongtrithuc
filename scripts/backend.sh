#!/usr/bin/env bash
set -euo pipefail
umask 077

action=${1:?Usage: backend.sh start|stop|can-stop|status|prepare ROOT HOST PORT}
root=$(realpath -e -- "${2:?Missing deployment root}")
bind=${3:-192.168.56.102}
port=${4:-8080}
[[ $port =~ ^[1-9][0-9]{0,4}$ ]] && (( port <= 65535 )) || exit 2
case "$bind" in 127.0.0.1|192.168.56.102) ;; *) echo "Bind requires Arena100 loopback or Host-Only IP" >&2; exit 2;; esac
runtime="$root/runtime"
db="$runtime/arena100.db"
pidfile="$runtime/backend.pid"
mkdir -p -- "$runtime/logs" "$runtime/backups"
exec 9>"$runtime/backend.lock"
flock -w 15 9

listening() { ss -H -ltn "sport = :$port"; }
owned() {
  [[ -f $pidfile ]] || return 1
  mapfile -t record < "$pidfile"
  pid=${record[0]:-}
  [[ $pid =~ ^[1-9][0-9]*$ ]] || return 1
  executable=$(readlink -e "/proc/$pid/exe") || return 1
  [[ $executable == "$root"/releases/*/vb/bin/server ]] || return 1
  [[ $(awk '{print $22}' "/proc/$pid/stat") == "${record[1]:-}" ]] || return 1
  mapfile -d '' -t arguments < "/proc/$pid/cmdline"
  [[ ${arguments[1]:-} == "$port" && ${arguments[2]:-} == "$db" && ${arguments[3]:-} == "$bind" ]]
}

launch() {
  local address=$1
  [[ -z $(listening) ]] || { echo "TCP port $port is already in use" >&2; return 1; }
  log=$(mktemp "$runtime/logs/backend.XXXXXXXX.log")
  nohup "$binary" "$port" "$db" "$address" >>"$log" 2>&1 </dev/null 9>&- &
  pid=$!
  for ((attempt=0; attempt<100; attempt++)); do
    if [[ $(ss -H -ltnp "sport = :$port") == *"pid=$pid,"* ]]; then
      echo "backend pid=$pid address=$address port=$port log=$log"
      return 0
    fi
    kill -0 "$pid" 2>/dev/null || break
    sleep .05
  done
  kill -TERM "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  echo "Backend failed to listen. See $log" >&2
  return 1
}

check_idle() {
  [[ -z $(ss -H -tn state established "sport = :$port") ]] || { echo "Backend still has connected players" >&2; return 1; }
  python3 - "$db" <<'PY'
import sqlite3
import sys
from contextlib import closing
from pathlib import Path
with closing(sqlite3.connect(Path(sys.argv[1]).as_uri() + "?mode=ro", uri=True)) as db:
    if db.execute("SELECT EXISTS(SELECT 1 FROM matches WHERE status='ACTIVE')").fetchone()[0]:
        sys.exit("An ACTIVE match remains in SQLite. Review it before stopping the backend.")
PY
}

case "$action" in
  status)
    owned
    [[ $(ss -H -ltnp "sport = :$port") == *"pid=$pid,"* ]]
    printf 'pid=%s bind=%s port=%s release=%s db=%s\n' "$pid" "$bind" "$port" "$executable" "$db"
    python3 "$root/deploy/database.py" inspect "$db"
    ;;
  stop|can-stop)
    if ! owned; then
      [[ -z $(listening) ]] || { echo "Port belongs to an unmanaged backend" >&2; exit 1; }
      exit 0
    fi
    # No match should be interrupted. The C protocol has no administrative status endpoint.
    # Refuse while connections exist and if a prior active match remains in SQLite.
    check_idle
    [[ $action == stop ]] || exit 0
    kill -TERM "$pid"
    for ((attempt=0; attempt<100; attempt++)); do
      if ! owned && [[ -z $(listening) ]]; then
        rm -- "$pidfile"
        exit 0
      fi
      sleep .05
    done
    echo "Backend stop timed out" >&2
    exit 1
    ;;
  start|prepare)
    if owned; then
      [[ $action == start ]] || { echo "Stop the managed backend before prepare" >&2; exit 1; }
      [[ $(ss -H -ltnp "sport = :$port") == *"pid=$pid,"* ]]
      echo "Backend already running as $pid"
      exit 0
    fi
    [[ -z $(listening) ]] || { echo "TCP port $port is already in use" >&2; exit 1; }
    binary=$(realpath -e "$root/current/vb/bin/server")
    [[ $binary == "$root"/releases/*/vb/bin/server && -x $binary ]]
    if [[ $action == prepare ]]; then
      if [[ -e $db ]]; then check_idle; fi
      new_db=false
      if [[ ! -e $db ]]; then
        launch 127.0.0.1
        kill -TERM "$pid"
        wait "$pid" || [[ $? == 143 ]]
        new_db=true
      else
        python3 "$root/deploy/database.py" backup "$db" "$runtime/backups"
        schema=$(python3 "$root/deploy/database.py" inspect "$db" | python3 -c 'import json,sys; print(json.load(sys.stdin)["schema"])')
        if (( schema < 2 )); then
          launch 127.0.0.1
          kill -TERM "$pid"
          wait "$pid" || [[ $? == 143 ]]
        elif (( schema > 2 )); then
          echo "Database schema is newer than this release" >&2
          exit 1
        fi
      fi
      python3 "$root/deploy/database.py" inspect "$db"
      bank="$root/private/questions.json"
      (
        cd "$root/private"
        sha256sum -c questions.sha256
      )
      scripts="$(dirname "$binary")/../scripts"
      python3 "$scripts/validate_questions.py" --input "$bank" --official
      python3 "$scripts/import_questions.py" --input "$bank" --db "$db" --official --dry-run
      python3 "$scripts/import_questions.py" --input "$bank" --db "$db" --official
      python3 "$scripts/import_questions.py" --input "$bank" --db "$db" --official
      python3 "$root/deploy/database.py" inspect "$db"
      echo "Prepared database, new=$new_db"
      exit 0
    fi
    python3 "$root/deploy/database.py" inspect "$db" | python3 -c '
import json, sys
state = json.load(sys.stdin)
if state["schema"] != 2 or state["official_active"] != 1000:
    sys.exit("Prepare SQLite with the verified schema and complete question bank first")
'
    launch "$bind"
    printf '%s\n%s\n' "$pid" "$(awk '{print $22}' "/proc/$pid/stat")" > "$pidfile"
    ;;
  *) exit 2 ;;
esac
