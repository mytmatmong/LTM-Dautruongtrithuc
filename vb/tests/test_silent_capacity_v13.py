"""A stalled application proxy leaves TCP open at the 100-slot boundary."""
from contextlib import ExitStack
import json
from pathlib import Path
from secrets import token_hex
import select
import socket
import tempfile
from threading import Event, Thread
import time

from selection_fixture import seed_selection
from test_history_leaderboard_v13 import server_at
from test_network_broadcast import Client, parallel, resources


class PausableProxy:
    """Keep both TCP halves open but stop forwarding application bytes."""
    def __init__(self, upstream):
        self.pause = Event()
        self.stop = Event()
        self.listener = socket.socket()
        self.listener.bind(("127.0.0.1",0))
        self.port = self.listener.getsockname()[1]
        self.listener.listen(1)
        self.listener.settimeout(5)
        self.worker = Thread(target=self.forward,args=(upstream,),daemon=True)
        self.worker.start()

    def forward(self, upstream):
        try:
            with self.listener.accept()[0] as downstream, \
                    socket.create_connection(("127.0.0.1",upstream),timeout=5) as server:
                downstream.settimeout(1)
                server.settimeout(1)
                while not self.stop.is_set():
                    if self.pause.is_set():
                        self.stop.wait(.025)
                        continue
                    readable,_,_ = select.select([downstream,server],[],[],.025)
                    for source in readable:
                        data = source.recv(65536)
                        if not data:
                            return
                        target = server if source is downstream else downstream
                        target.sendall(data)
        except OSError:
            return

    def close(self):
        self.stop.set()
        self.listener.close()
        self.worker.join(6)


def test_silent():
    with tempfile.TemporaryDirectory(prefix="arena16-silent-") as temp:
        db = Path(temp)/"arena.db"
        with server_at(db) as (server,port), ExitStack() as stack:
            deadline = time.monotonic()+5
            while resources(server,port)["threads"] != 3:
                assert time.monotonic()<deadline
                time.sleep(.02)
            seed_selection(db,6)
            proxies = [PausableProxy(port) for _ in range(2)]
            for p in proxies:
                stack.callback(p.close)
            clients = [Client(proxies[0].port)] + [Client(port) for _ in range(98)] + [Client(proxies[1].port)]
            for c in clients:
                stack.callback(c.close)
            credentials = [dict(username="p16_"+token_hex(6),password="Fixture-Account-123")
                           for _ in clients]
            def login(client, i, register=False):
                if register: assert client.request("REGISTER",**credentials[i])["status"]=="ok"
                answer = client.request("LOGIN",**credentials[i])
                assert answer["status"]=="ok"
                client.token = answer["session_id"]
                return answer["payload"]["user_id"]
            ids = parallel(lambda i: login(clients[i],i,True),list(range(100)))
            for c in clients:
                assert c.request("JOIN_LOBBY")["status"]=="ok"
            for c in clients:
                c.send("SET_READY",ready=True)
                assert c.until("SET_READY_RESULT",{"LOBBY_UPDATED"})["status"]=="ok"
            clients[0].send("START_GAME")
            allowed={"START_GAME_RESULT","LOBBY_UPDATED","COUNTDOWN_STARTED","COUNTDOWN_TICK","GAME_STARTED"}
            selection=[c.until("SELECTION_QUESTION",allowed) for c in clients][0]
            match=selection["match_id"]
            q=selection["payload"]
            assert clients[0].request("SELECTION_ANSWER",choice="A",match_id=match,
                 selection_attempt=q["selection_attempt"],question_id=q["question_id"])["status"]=="ok"
            for c in clients:
                assert c.receive("ROLE_ASSIGNED",18)["payload"]["main_user_id"]==ids[0]
            first=clients[0].receive("ROUND_STARTED",8)
            began=time.monotonic()
            for c in clients[1:]:
                assert c.receive("ROUND_STARTED")==first
            for proxy in proxies:
                proxy.pause.set()
            params={k:first["payload"][k] for k in ("round_id","phase_id","question_id")}
            params["match_id"]=match
            def rejected_at_capacity():
                with socket.create_connection(("127.0.0.1",port),timeout=3) as extra:
                    try:
                        assert extra.recv(1)==b""
                    except ConnectionResetError:
                        pass
            rejected_at_capacity()
            for c in clients[1:-1]:
                assert c.request("ANSWER_SUBMIT","ANSWER_ACK",choice="A",**params)["status"]=="ok"
            time.sleep(max(0,began+15.35-time.monotonic()))
            assert resources(server,port)["tcp"]==100
            rejected_at_capacity()
            saturated_ms=round((time.monotonic()-began)*1000,2)
            # Deliberately close a third route after proving no slot released by silence.
            released=time.monotonic()
            clients[1].close()
            def wait_for_slot():
                deadline=time.monotonic()+4
                while resources(server,port)["threads"]>102:
                    assert time.monotonic()<deadline
                    time.sleep(.02)
            wait_for_slot()
            release_ms=round((time.monotonic()-released)*1000,2)
            main=Client(port)
            stack.callback(main.close)
            assert login(main,0)==ids[0]
            main.send("RECONNECT",match_id=match)
            snapshot=main.receive("MATCH_STATE")
            assert main.receive("RECONNECT_RESULT")["status"]=="ok"
            assert snapshot["you"]["role"]==1 and 0<snapshot["remaining_ms"]<15000
            wait_for_slot()
            late=Client(port)
            stack.callback(late.close)
            assert login(late,99)==ids[99]
            assert late.request("RECONNECT",match_id=match)["error"]["code"]=="DEADLINE_PASSED"
            assert main.request("ANSWER_SUBMIT","ANSWER_ACK",choice="A",**params)["status"]=="ok"
            result=main.receive("ROUND_RESULT")
            rows={d["user_id"]:d for d in result["payload"]["deltas"]}
            assert rows[ids[99]]["timeout"] and rows[ids[99]]["status"]==2
            assert rows[ids[1]]["new_score"]==10
            assert result["payload"]["outcome"]=="MAIN_CORRECT"
            print(json.dumps(dict(players=100,stalled=2,saturated_ms=saturated_ms,
                                  manual_release_ms=release_ms,main_remaining_ms=snapshot["remaining_ms"],
                                  slot_released_by_silence=False,result="MAIN_CORRECT")),flush=True)


if __name__=="__main__":
    test_silent()
