import os
import socket
import json
from uuid import uuid4

def test_auth_e2e():
    port = int(os.getenv("ARENA_TEST_PORT", "8080"))
    with socket.create_connection(("127.0.0.1", port), timeout=5) as s, s.makefile(
        "r", encoding="utf-8"
    ) as f:
        def send_msg(obj):
            s.sendall((json.dumps(obj) + '\n').encode('utf-8'))
            line = f.readline()
            if not line:
                raise RuntimeError("Connection closed by server")
            reply = json.loads(line)
            if reply.get("type") == "LOBBY_UPDATED":
                return json.loads(f.readline())
            return reply

        username = f"player_{uuid4().hex[:16]}"
        password = "SafePassword123!"

        print(f"[TEST 1] Register new user '{username}'...")
        r1 = send_msg({'type': 'REGISTER', 'username': username, 'password': password})
        assert r1.get('type') == 'REGISTER_RESULT' and r1.get('status') == 'ok', f"Register failed: {r1}"
        print(f" -> OK: ID={r1['payload']['user_id']}")

        print(f"[TEST 2] Register duplicate username '{username}'...")
        r2 = send_msg({'type': 'REGISTER', 'username': username, 'password': password})
        assert r2.get('status') == 'error' and r2.get('error_code') == 'USER_EXISTS', f"Duplicate check failed: {r2}"
        print(f" -> OK: Rejected with USER_EXISTS")

        print(f"[TEST 3] Login with wrong password...")
        r3 = send_msg({'type': 'LOGIN', 'username': username, 'password': 'WrongPassword'})
        assert r3.get('status') == 'error' and r3.get('error_code') == 'AUTH_FAILED', f"Wrong pass check failed: {r3}"
        print(f" -> OK: Rejected with AUTH_FAILED")

        print(f"[TEST 4] Login with correct credentials...")
        r4 = send_msg({'type': 'LOGIN', 'username': username, 'password': password})
        assert r4.get('type') == 'LOGIN_RESULT' and r4.get('status') == 'ok' and r4.get('session_id'), 'Login failed or session ID missing'
        token = r4['session_id']
        print(" -> OK: Received session ID")

        with socket.create_connection(("127.0.0.1", port), timeout=5) as unbound, \
                unbound.makefile("r", encoding="utf-8") as reader:
            for kind in ("JOIN_LOBBY", "LOGOUT"):
                unbound.sendall((json.dumps({"type":kind,"session_id":token})+"\n").encode())
                response = json.loads(reader.readline())
                assert response["error"]["code"] == "UNAUTHORIZED"
            unbound.sendall(b'{"payload":{"type":"REGISTER"}}\n')
            assert json.loads(reader.readline())["type"] == "ERROR"
            unbound.sendall(b'{"type":"LOGIN","type":"REGISTER"}\n')
            assert json.loads(reader.readline())["type"] == "ERROR"
        print(" -> OK: route binding and top-level message type")

        print(f"[TEST 5] Send Game Request with valid session...")
        r5 = send_msg({'type': 'JOIN_LOBBY', 'session_id': token})
        assert r5.get('status') == 'ok', f"Game action failed: {r5}"
        print(f" -> OK: Authorized ({r5['payload']})")

        print(f"[TEST 6] Send Game Request with invalid session...")
        r6 = send_msg({'type': 'JOIN_LOBBY', 'session_id': 'invalid_token_xyz'})
        assert r6.get('status') == 'error' and r6.get('error', {}).get('code') == 'UNAUTHORIZED', f"Unauthorized check failed: {r6}"
        print(f" -> OK: Rejected with UNAUTHORIZED")

        print(f"[TEST 7] Logout session...")
        r7 = send_msg({'type': 'LOGOUT', 'session_id': token})
        assert r7.get('status') == 'ok', f"Logout failed: {r7}"
        print(f" -> OK: Logged out successfully")

        print(f"[TEST 8] Send Game Request after logout...")
        r8 = send_msg({'type': 'JOIN_LOBBY', 'session_id': token})
        assert r8.get('status') == 'error' and r8.get('error', {}).get('code') == 'UNAUTHORIZED', f"Post-logout check failed: {r8}"
        print(f" -> OK: Rejected after logout")

        print("=== ALL CLIENT E2E INTEGRATION TESTS PASSED! ===")

if __name__ == '__main__':
    test_auth_e2e()

