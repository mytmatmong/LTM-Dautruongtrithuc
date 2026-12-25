#!/usr/bin/env bash
set -eu
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"
test -x "$PWD/vb/bin/server" || { echo "Missing vb/bin/server in $PWD" >&2; exit 8; }
pid=$(cat server-43202.pid)
case "$(ps -p "$pid" -o args=)" in
  "timeout 90m $PWD/vb/bin/server 43202 "*) kill -TERM "$pid";;
  *) exit 9;;
esac
for i in 1 2 3 4 5; do
  [ -z "$(ss -H -ltn sport = :43202)" ] && break
  sleep 1
done
test -z "$(ss -H -ltn sport = :43202)"
bind_ip=${P20_QA_BIND_IP:-127.0.0.1}
case "$bind_ip" in 127.0.0.1|0.0.0.0) ;; *) exit 8;; esac
nohup timeout 90m "$PWD/vb/bin/server" 43202 "$PWD/qa-43202.db" "$bind_ip" >>server-43202.log 2>&1 </dev/null &
echo $! >server-43202.pid
sleep 1
test -n "$(ss -H -ltn sport = :43202)"
