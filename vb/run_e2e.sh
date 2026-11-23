#!/bin/bash
set -e

# Xác định thư mục chứa script
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

PORT=8989
DB_PATH="$SCRIPT_DIR/e2e_test.db"
LOG_PATH="$SCRIPT_DIR/server_e2e.log"

rm -f "$DB_PATH"* "$LOG_PATH"

# Khởi động server nền
"$SCRIPT_DIR/bin/server" $PORT "$DB_PATH" > "$LOG_PATH" 2>&1 &
SERVER_PID=$!

cleanup() {
    kill $SERVER_PID 2>/dev/null || true
    rm -f "$DB_PATH"* "$LOG_PATH"
}
trap cleanup EXIT

sleep 1

python3 - << 'EOF'
import socket
import time

s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
s.settimeout(5.0)
s.connect(('127.0.0.1', 8989))

# Test Register
s.sendall(b'{"type":"REGISTER","username":"user_e2e","password":"password123"}\n')
res = s.recv(1024).decode('utf-8')
print("E2E Register response:", res.strip())
assert '"status":"ok"' in res, f"Expected ok in Register, got: {res}"

# Test Login
s.sendall(b'{"type":"LOGIN","username":"user_e2e","password":"password123"}\n')
res2 = s.recv(1024).decode('utf-8')
print("E2E Login response:", res2.strip())
assert '"status":"ok"' in res2, f"Expected ok in Login, got: {res2}"

s.close()
print("E2E socket test passed successfully!")
EOF

echo "ALL E2E CHECKS PASSED!"
