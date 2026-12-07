"""Run consecutive production TCP matches on one server for an elapsed target."""
import argparse
from contextlib import ExitStack
import json
from pathlib import Path
import sqlite3
import tempfile
import time

from selection_fixture import seed_selection
from test_history_leaderboard_v13 import accounts, inspect, query, server_at
from test_match_lifecycle_v13 import play
from test_network_broadcast import Client, queue_stats, resources


def run(seconds, count, db):
    log_path = db.with_suffix(".server.log")
    with server_at(db, log_path=log_path) as (server,port):
        def wait_threads(maximum):
            cutoff=time.monotonic()+5
            while True:
                snapshot=resources(server,port)
                if snapshot["threads"]<=maximum:
                    return snapshot
                assert time.monotonic()<cutoff
                time.sleep(.025)

        idle = wait_threads(3)
        print(json.dumps(dict(event="boot",target_seconds=seconds,players=count,idle=idle,pid=server.pid)),flush=True)
        seed_selection(db,26)
        start=time.monotonic()
        number = 0
        reconnects = 0
        with ExitStack() as cleanup:
            clients,ids,credentials=accounts(port,count,cleanup)
            while time.monotonic()-start < seconds:
                number+=1
                mode=("elim","transfer","skip")[(number-1)%3]
                def on_round(params, active, main):
                    nonlocal reconnects
                    if params["round_id"]!=1:
                        return
                    if number%3==1:
                        i=ids.index(main)
                        clients[i].close()
                        wait_threads(count+2)
                        fresh=Client(port)
                        cleanup.callback(fresh.close)
                        login=fresh.request("LOGIN",**credentials[i])
                        assert login["status"]=="ok"
                        fresh.token=login["session_id"]
                        fresh.send("RECONNECT",match_id=params["match_id"])
                        snapshot=fresh.receive("MATCH_STATE")
                        assert snapshot["phase"]=="ROUND_ACTIVE" and snapshot["remaining_ms"]>0
                        assert fresh.receive("RECONNECT_RESULT")["status"]=="ok"
                        clients[i]=active[main]=fresh
                        reconnects+=1
                    for client in list(active.values())[:2]:
                        assert query(client,"GET_LEADERBOARD",limit=10)["count"]<=10
                        assert query(client,"GET_MATCH_HISTORY",limit=10)["count"]<=10
                result=play(clients,ids,db,mode,number,on_round=on_round)
                with sqlite3.connect(db) as conn:
                    winner=conn.execute("SELECT winner_user_id FROM matches WHERE match_id=?",(number,)).fetchone()[0]
                client=clients[ids.index(winner)]
                client.send("CHAT_SEND",message="Soak match complete")
                assert client.receive("CHAT_EVENT")["scope"]=="POSTGAME"
                assert client.receive("CHAT_RESULT")["status"]=="ok"
                print(json.dumps(dict(event="match",elapsed_s=round(time.monotonic()-start,2),
                                      match_id=number,mode=mode,reconnects=reconnects,
                                      resources=resources(server,port),fifo=queue_stats(log_path),
                                      **result)),flush=True)
        post=wait_threads(3)
        version=inspect(db)
        with sqlite3.connect(db) as conn:
            assert conn.execute("SELECT count(*) FROM matches WHERE status='FINISHED'").fetchone()[0]==number
            assert conn.execute("SELECT count(*) FROM match_placements").fetchone()[0]==number*count
        print(json.dumps(dict(event="done",elapsed_s=round(time.monotonic()-start,2),matches=number,
                              reconnects=reconnects,after=post,schema=version,
                              placements=number*count,fifo=queue_stats(log_path))),flush=True)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seconds",type=int,default=3600)
    parser.add_argument("--players",type=int,default=100)
    parser.add_argument("--db",type=Path,required=True)
    args=parser.parse_args()
    assert 4 <= args.players <= 100 and args.seconds > 0 and not args.db.exists()
    run(args.seconds,args.players,args.db)
