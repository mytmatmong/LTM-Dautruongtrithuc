#!/usr/bin/env bash
set -eu
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"
test -x "$PWD/vb/bin/server" || { echo "Missing vb/bin/server in $PWD" >&2; exit 8; }
port=$2
case "$port" in 43431|43432|43433|43434|43435) ;; *) exit 8;; esac
db="$PWD/browser/p22-qa-$port.db"
pidfile="$PWD/browser/server-$port.pid"
mkdir -p browser
umask 077

stop() {
  [ -f "$pidfile" ] || return 0
  local pid command
  pid=$(cat "$pidfile")
  command=$(ps -p "$pid" -o args= 2>/dev/null || true)
  case "$command" in
    "timeout -k 10 90m $PWD/vb/bin/server $port "*) kill -TERM "$pid";;
    ""|*defunct*) ;;
    *) exit 9;;
  esac
  for attempt in 1 2 3 4 5; do
    [ -z "$(ss -ltnH sport = :$port)" ] && break
    sleep 1
  done
  test -z "$(ss -ltnH sport = :$port)"
}

start() {
  test -z "$(ss -ltnH sport = :$port)"
  nohup timeout -k 10 90m "$PWD/vb/bin/server" "$port" "$db" 127.0.0.1 >>"browser/server-$port.log" 2>&1 </dev/null &
  echo $! >"$pidfile"
  for attempt in 1 2 3 4 5; do
    [ -n "$(ss -ltnH sport = :$port)" ] && break
    sleep 1
  done
  test -n "$(ss -ltnH sport = :$port)"
}

case "$1" in
  start)
    test ! -e "$db"
    start
    if [ "$port" = 43434 ]; then python3 vb/tests/p22_seed_gameplay.py "$db" --count 2
    else python3 vb/tests/p22_seed_gameplay.py "$db"; fi;;
  restart) test -f "$db"; stop; start;;
  stop) stop;;
  *) exit 8;;
esac
