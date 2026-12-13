"""Prompt 21 Gateway load, reusing the V1.3 TCP and WebSocket fixtures."""
import json
import os
from pathlib import Path
import sys
from time import monotonic

import arena_integration as adapter

network = adapter.network
count = int(sys.argv[1])
countdown_times = []
question_times = []
samples = []


def gateway_resources(port):
    proc, _ = adapter.gateways[port]
    base = Path(f"/proc/{proc.pid}")
    status = dict(line.split(":", 1) for line in (base / "status").read_text().splitlines())
    ticks = (base / "stat").read_text().rsplit(")", 1)[1].split()
    return {
        "rss_kib": int(status["VmRSS"].split()[0]),
        "threads": int(status["Threads"]),
        "fds": len(list((base / "fd").iterdir())),
        "cpu_ticks": int(ticks[11]) + int(ticks[12]),
    }


class ObservedClient(adapter.WebClient):
    def __init__(self, port):
        super().__init__(port)
        self.port = port
        if not samples:
            samples.append((monotonic(), gateway_resources(port)))

    def read(self, timeout=8):
        event = super().read(timeout)
        if event["type"] == "COUNTDOWN_STARTED":
            countdown_times.append(monotonic())
            if len(samples) == 1:
                samples.append((monotonic(), gateway_resources(self.port)))
        elif event["type"] == "SELECTION_QUESTION":
            question_times.append(monotonic())
        return event


network.Client = ObservedClient
adapter.history.Client = ObservedClient
adapter.history.server_at = adapter.drained_server_at
try:
    if count == 101:
        adapter.capacity()
    else:
        network.run_stage(count, selection_mode="burst", selection_only=True, ready_burst=True)
        assert len(countdown_times) == len(question_times) == count
        (start, before), (end, during) = samples
        during["cpu_avg_pct"] = round(100 * (during["cpu_ticks"] - before["cpu_ticks"]) /
                                      (os.sysconf("SC_CLK_TCK") * (end - start)), 2)
        print(json.dumps({
            "event": "p21-observation", "players": count,
            "countdown_read_skew_ms": round(1000 * (max(countdown_times) - min(countdown_times)), 2),
            "first_question_read_skew_ms": round(1000 * (max(question_times) - min(question_times)), 2),
            "gateway_at_countdown": during,
        }), flush=True)
finally:
    reports = adapter.cleanup()
adapter.verify_shutdown("capacity" if count == 101 else "load", reports, 0)
