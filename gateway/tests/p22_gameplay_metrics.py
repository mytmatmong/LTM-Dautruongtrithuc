"""Observe the official-bank 100-player scenario with the existing Gateway harness."""
from collections import defaultdict
import json
from pathlib import Path
from time import monotonic
from contextlib import contextmanager
import os

import arena_integration as gateway
import test_question_bank as bank


def process_sample(pid):
    base = Path(f"/proc/{pid}")
    status = dict(line.split(":", 1) for line in (base / "status").read_text().splitlines())
    stat = (base / "stat").read_text().rsplit(")", 1)[-1].split()
    return {"rss_kib": int(status["VmRSS"].split()[0]), "threads": int(status["Threads"]),
            "fds": len(list((base / "fd").iterdir())), "ticks": int(stat[11]) + int(stat[12])}


def round_ms(seconds):
    return round(1000 * seconds, 2)


def latency(samples):
    ordered = sorted(samples)
    return {**{f"p{p}": round_ms(ordered[int((len(ordered) - 1) * p / 100)]) for p in (50, 95, 99)},
            "max": round_ms(ordered[-1]), "samples": len(ordered)}


def main():
    observations = defaultdict(list)
    acks = defaultdict(list)
    samples = {}
    engines = {}
    originals = gateway.WebClient, gateway.drained_server_at

    @contextmanager
    def server_at(*args, **kwargs):
        with originals[1](*args, **kwargs) as (server, port):
            engines[port] = server
            yield server, port

    class ObservedClient(originals[0]):
        def __init__(self, port):
            super().__init__(port)
            self.port = port
            self.pending = {}

        def send(self, kind, **fields):
            key = {"JOIN_LOBBY": "JOIN_LOBBY_RESULT", "SET_READY": "SET_READY_RESULT",
                   "ANSWER_SUBMIT": "ANSWER_ACK"}.get(kind)
            now = monotonic()
            if key:
                self.pending[key] = now
            if kind == "START_GAME":
                samples["before"] = (now, self.read_processes())
            return super().send(kind, **fields)

        def read_processes(self):
            gateway_proc, _ = gateway.gateways[self.port]
            return {"c": {**process_sample(engines[self.port].pid),
                          "tcp": gateway.network.resources(engines[self.port], self.port)["tcp"]},
                    "gateway": process_sample(gateway_proc.pid)}

        def read(self, timeout=8):
            event = super().read(timeout)
            kind = event["type"]
            payload = event.get("payload") or {}
            now = monotonic()
            current_round = payload.get("round_id", event.get("round_id", 0))
            if kind in self.pending:
                sent = self.pending.pop(kind)
                if event.get("status") == "ok":
                    acks[kind].append(now - sent)
                    if kind == "ANSWER_ACK":
                        observations[kind, current_round].append(now)
            if kind in ("ROUND_STARTED", "ROUND_RESULT", "SELECTION_QUESTION", "ROLE_ASSIGNED"):
                observations[kind, current_round].append(now)
            if kind == "ROUND_STARTED" and "active" not in samples:
                samples["active"] = (now, self.read_processes())
            return event

    gateway.WebClient = ObservedClient
    gateway.drained_server_at = server_at
    question_file = bank.ROOT / "vb/data/questions.json"
    questions, validation = bank.validate(question_file, official=True)
    assert not validation["errors"]
    bank.live_checks(question_file, questions, "elim", 100, ws=True)
    (start, baseline), (end, active) = samples["before"], samples["active"]
    for kind, values in active.items():
        values["cpu_average_per_core_pct"] = round(
            100 * (values["ticks"] - baseline[kind]["ticks"]) / (os.sysconf("SC_CLK_TCK") * (end - start)), 2)
    rounds = []
    for number in (1, 2):
        start_reads = observations["ROUND_STARTED", number]
        result_reads = observations["ROUND_RESULT", number]
        assert len(start_reads) == len(result_reads) == (100 if number == 1 else 99)
        rounds.append({"round": number, "question_read_spread_ms": round_ms(max(start_reads) - min(start_reads)),
                       "result_first_to_last_read_ms": round_ms(max(result_reads) - min(result_reads)),
                       "last_ack_to_first_result_ms": round_ms(min(result_reads) - max(observations["ANSWER_ACK", number]))})
    assigned = observations["ROLE_ASSIGNED", 0]
    selection = observations["SELECTION_QUESTION", 0]
    print(json.dumps({"event": "p22-gameplay-metrics", "acks_ms": {key: latency(value) for key, value in acks.items()},
                      "before_start_and_selection": active, "rounds": rounds,
                      "selection_question_read_spread_ms": round_ms(max(selection) - min(selection)),
                      "role_to_round_first_read_ms": round_ms(end - min(assigned))}), flush=True)


if __name__ == "__main__":
    main()
