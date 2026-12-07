"""Run the existing V1.3 fixtures with a WebSocket transport adapter.

Requires websocket-client in the QA Python environment and a built Gateway.
All C processes, databases and fixture questions are owned by the reused tests.
"""
import json
import os
from pathlib import Path
import subprocess
import sys
from time import monotonic
from types import SimpleNamespace

import websocket

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "vb" / "tests"))
import test_network_broadcast as network
import test_history_leaderboard_v13 as history
import test_reconnect_chat_v13 as reconnect


gateways = {}


def endpoint(tcp_port):
    if tcp_port not in gateways:
        env = dict(os.environ, GATEWAY_HOST="127.0.0.1", GATEWAY_PORT="0",
                   TCP_HOST="127.0.0.1", TCP_PORT=str(tcp_port), MAX_CONNECTIONS="101",
                   ALLOWED_ORIGINS="http://localhost:5173", WS_HEARTBEAT_MS="120000")
        proc = subprocess.Popen([os.environ.get("NODE_BINARY", "node"),
                                 ROOT / "gateway/dist/index.js"], stdout=subprocess.PIPE,
                                env=env, text=True)
        line = proc.stdout.readline()
        if not line:
            proc.wait(5)
            raise RuntimeError("Gateway failed to start")
        gateways[tcp_port] = proc, json.loads(line)["address"]["port"]
    return gateways[tcp_port][1]


def cleanup():
    for proc, _ in gateways.values():
        if proc.poll() is None:
            proc.terminate()
        output, _ = proc.communicate(timeout=8)
        for line in output.splitlines():
            print(line, flush=True)
        assert proc.returncode == 0


class WebClient(network.Client):
    def __init__(self, port):
        self.ws = websocket.create_connection(
            f"ws://127.0.0.1:{endpoint(port)}/ws", timeout=5, origin="http://localhost:5173",
            skip_utf8_validation=True)
        self.socket = self.ws.sock
        self.stream = SimpleNamespace(read=self.read_end)
        self.token = None
        self.largest = self.roster_frames = self.roster_bytes = 0

    def close(self):
        self.ws.shutdown()

    def read_end(self, _size):
        opcode, _ = self.ws.recv_data()
        assert opcode == websocket.ABNF.OPCODE_CLOSE
        return b""

    def send(self, kind, **fields):
        if self.token:
            fields["session_id"] = self.token
        self.ws.send(json.dumps({"type":kind, **fields}, ensure_ascii=False))

    def read(self, timeout=8):
        self.ws.settimeout(timeout)
        opcode, frame = self.ws.recv_data()
        if opcode == websocket.ABNF.OPCODE_CLOSE:
            raise ConnectionError(f"Gateway closed route: {frame[2:].decode('utf-8')}")
        assert opcode == websocket.ABNF.OPCODE_TEXT
        assert 0 < len(frame) < 65536 and b"\n" not in frame
        self.largest = max(self.largest, len(frame) + 1)
        # Validate UTF-8 once with Python's native decoder for the complete message.
        event = json.loads(frame.decode("utf-8", errors="strict"))
        if event["type"] == "LOBBY_UPDATED":
            self.roster_frames += 1
            self.roster_bytes += len(frame) + 1
        return event


def capacity():
    import tempfile
    from contextlib import ExitStack
    with tempfile.TemporaryDirectory() as directory:
        with history.server_at(Path(directory) / "db") as (server, port), ExitStack() as stack:
            clients, _, _ = history.accounts(port, 100, stack)
            for c in clients:
                assert c.request("JOIN_LOBBY")["status"] == "ok"
            extra = WebClient(port)
            stack.callback(extra.close)
            opcode, payload = extra.ws.recv_data()
            assert opcode == websocket.ABNF.OPCODE_CLOSE
            assert int.from_bytes(payload[:2], "big") == 1011
            assert payload[2:] == b"UPSTREAM_CLOSED_OR_FULL"
            assert network.resources(server, port)["tcp"] == 100
            print(json.dumps({"at_capacity":100,"extra_ws_close":payload[2:].decode()}),flush=True)


def rtt():
    import tempfile
    with tempfile.TemporaryDirectory() as directory:
        with history.server_at(Path(directory) / "db") as (_, port):
            for client_type in (network_original, WebClient):
                client = client_type(port)
                samples = []
                try:
                    for _ in range(20):
                        begin = monotonic()
                        reply = client.request("JOIN_LOBBY")
                        assert reply["error"]["code"] == "UNAUTHORIZED"
                        samples.append((monotonic() - begin) * 1000)
                finally:
                    client.close()
                print(json.dumps({"transport":client_type.__name__,"samples":len(samples),
                                  "request_rtt_ms":network.quantiles(samples)}),flush=True)


if __name__ == "__main__":
    mode = sys.argv[1]
    started = monotonic()
    network_original = network.Client
    if mode != "direct":
        network.Client = history.Client = reconnect.Client = WebClient
    try:
        if mode in ("load", "direct"):
            count = int(sys.argv[2])
            network.run_stage(count, selection_mode="burst", ready_burst=True,
                              gameplay="timeout" if count == 100 else "correct")
        elif mode == "full":
            import tempfile
            with tempfile.TemporaryDirectory() as path:
                history.actual(Path(path) / "fixture.db", 100, 1)
        elif mode == "database":
            import tempfile
            with tempfile.TemporaryDirectory() as path:
                history.load(Path(path) / "fixture.db")
        elif mode == "reconnect":
            reconnect.run(int(sys.argv[2]), successor=True)
        elif mode == "capacity":
            capacity()
        elif mode == "rtt":
            rtt()
        else:
            raise ValueError(mode)
        print(json.dumps({"mode":mode,"elapsed_s":round(monotonic()-started,2)}), flush=True)
    finally:
        cleanup()
