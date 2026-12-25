"""Live negative paths and the unapproved-countdown safety boundary."""
from contextlib import ExitStack
import os
import secrets
import time

from test_network_broadcast import Client


def expect_error(reply, code):
    assert reply["status"] == "error" and reply["error"]["code"] == code


def authenticate(client, name, password):
    registered = client.request("REGISTER", username=name, password=password)
    assert registered["status"] == "ok"
    login = client.request("LOGIN", username=name, password=password)
    assert login["status"] == "ok"
    client.token = login["session_id"]
    return login["payload"]["user_id"]


def main():
    port = int(os.getenv("ARENA_TEST_PORT", "8080"))
    password = secrets.token_urlsafe(20)
    with ExitStack() as stack:
        def connect():
            client = Client(port)
            stack.callback(client.close)
            return client

        host, guest, outside = [connect() for _ in range(3)]
        expect_error(outside.request("SET_READY", ready=True), "UNAUTHORIZED")
        host_id = authenticate(host, "p09host", password)
        guest_id = authenticate(guest, "p09guest", password)
        authenticate(outside, "p09outside", password)
        expect_error(outside.request("START_GAME", is_host=True), "NOT_IN_LOBBY")
        assert host.request("JOIN_LOBBY")["status"] == "ok"
        first_number = host.receive("LOBBY_UPDATED")["players"][0]["player_number"]
        expect_error(host.request("START_GAME"), "NOT_ENOUGH_PLAYERS")
        assert guest.request("JOIN_LOBBY")["status"] == "ok"
        for client in (host, guest):
            roster = client.receive("LOBBY_UPDATED")
            assert not any(p["ready"] for p in roster["players"])
            assert all(not set(p) & {"session_id", "session_token", "password_hash"} for p in roster["players"])

        assert host.request("LEAVE_LOBBY")["status"] == "ok"
        promoted = guest.receive("LOBBY_UPDATED")
        assert promoted["host_user_id"] == guest_id
        assert promoted["players"][0]["user_id"] == guest_id and promoted["players"][0]["player_number"] == 1
        assert host.request("JOIN_LOBBY")["status"] == "ok"
        for client in (host, guest):
            rejoined = client.receive("LOBBY_UPDATED")
            assert rejoined["players"][0]["user_id"] == guest_id and rejoined["players"][0]["player_number"] == 1
            assert rejoined["players"][1]["user_id"] == host_id and rejoined["players"][1]["player_number"] == 2
        assert guest.request("LEAVE_LOBBY")["status"] == "ok"
        back_to_host = host.receive("LOBBY_UPDATED")
        assert back_to_host["host_user_id"] == host_id and back_to_host["players"][0]["player_number"] == 1
        assert guest.request("JOIN_LOBBY")["status"] == "ok"
        for client in (host, guest):
            assert client.receive("LOBBY_UPDATED")["player_count"] == 2
        expect_error(host.request("SET_READY", ready="true"), "INVALID_INPUT")
        expect_error(host.request("SET_READY", ready=1), "INVALID_INPUT")
        expect_error(outside.request("SET_READY", ready=True, user_id=host_id), "NOT_IN_LOBBY")
        guest_token = guest.token
        guest.token = host.token
        expect_error(guest.request("SET_READY", ready=True), "NOT_IN_LOBBY")
        guest.token = guest_token

        def set_ready(client, value, expected_id):
            assert client.request("SET_READY", ready=value, user_id=host_id)["status"] == "ok"
            for peer in (host, guest):
                snapshot = peer.receive("LOBBY_UPDATED")
                states = {p["user_id"]: p["ready"] for p in snapshot["players"]}
                assert states[expected_id] is value
                if expected_id == guest_id:
                    assert not states[host_id]

        set_ready(guest, True, guest_id)
        expect_error(host.request("START_GAME"), "NOT_READY")
        set_ready(guest, False, guest_id)
        # An idempotent request produces a reply without a roster mutation.
        assert guest.request("SET_READY", ready=False)["status"] == "ok"
        assert guest.request("LEAVE_LOBBY")["status"] == "ok"
        assert host.receive("LOBBY_UPDATED")["player_count"] == 1
        expect_error(guest.request("LEAVE_LOBBY"), "NOT_IN_LOBBY")
        assert guest.request("JOIN_LOBBY")["status"] == "ok"
        for peer in (host, guest):
            assert peer.receive("LOBBY_UPDATED")["player_count"] == 2

        set_ready(guest, True, guest_id)
        set_ready(host, True, host_id)
        started = time.monotonic()
        assert host.request("START_GAME")["status"] == "ok"
        ids = set()
        for peer in (host, guest):
            assert peer.receive("LOBBY_UPDATED")["phase"] == "COUNTDOWN"
            ids.add(peer.receive("COUNTDOWN_STARTED")["countdown_id"])
        assert len(ids) == 1
        expect_error(outside.request("JOIN_LOBBY"), "INVALID_STATE")
        expect_error(_countdown_ready(guest), "INVALID_STATE")
        guest.close()

        def waiting(event):
            return event["phase"] == "WAITING"

        result = host.until("LOBBY_UPDATED", {"COUNTDOWN_TICK", "LOBBY_UPDATED"}, waiting)
        assert time.monotonic() - started >= 9.95
        assert result["player_count"] == 1 and result["players"][0]["player_number"] == first_number
        expect_error(host.request("START_GAME"), "NOT_ENOUGH_PLAYERS")
        print("PASS lobby V1.3: auth, Ready/Unready, leave, host, O01/O02 safety boundary.")


def _countdown_ready(client):
    client.send("SET_READY", ready=False)
    return client.until("SET_READY_RESULT", {"COUNTDOWN_TICK"})


if __name__ == "__main__":
    main()
