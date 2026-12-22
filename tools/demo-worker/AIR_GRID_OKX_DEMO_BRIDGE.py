"""Fixed-PC Demo balance bridge. No native mutations. Password and session only in memory."""
import datetime as dt
import getpass
import os
from AIR_GRID_OKX_DEMO_NATIVE import execute,native_request
import http.client
import json
import pathlib
import re
import ssl
import sys
import time
from AIR_GRID_OKX_DEMO_WORKER import snapshot,signed_get,write_snapshot,Blocked,ROOT

HOST="wojvwcidgthubrbfmszc.supabase.co"
ALLOWED={"/auth/v1/token?grant_type=password","/auth/v1/token?grant_type=refresh_token","/rest/v1/rpc/airgrid_demo_worker_report","/rest/v1/rpc/airgrid_demo_native_claim","/rest/v1/rpc/airgrid_demo_native_finish"}
def cloud_request(path, body, key, access=None):
    if path not in ALLOWED:raise Blocked("CLOUD_PATH_DENIED")
    headers={"apikey":key,"Content-Type":"application/json"}
    if access:headers["Authorization"]="Bearer "+access
    payload=json.dumps(body,separators=(",",":")).encode()
    conn=http.client.HTTPSConnection(HOST,timeout=15,context=ssl.create_default_context())
    try:
        conn.request("POST",path,body=payload,headers=headers)
        response=conn.getresponse()
        status=response.status
        raw=response.read(1048577)
        if len(raw)>1048576 or not 200<=status<300:
            raise Blocked("CLOUD_HTTP_"+str(status))
        return json.loads(raw)
    finally:conn.close()

def report_payload(pairing,status):
    if status.get("mode")!="DEMO_READ_ONLY" or status.get("connection")!="CONNECTED" or status.get("mutationReady") is not False:
        raise Blocked("UNCONFIRMED_SNAPSHOT")
    return {"p_token":pairing,"p_equity":status["usdtEquity"],"p_available":status["usdtAvailable"],
            "p_total":status["totalEquityUSD"],"p_observed":status["observedAt"],"p_clear":status["isolatedAccountClear"]}

def main():
    if input("Confirm SAME OKX DEMO key as AIR GRID registration, not live (type DEMO): ")!="DEMO":
        print("ABORTED");return 1
    args=set(sys.argv[1:])
    if args-{"--watch","--native"} or ("--native" in args and "--watch" not in args):
        print("Usage: python AIR_GRID_OKX_DEMO_BRIDGE.py [--watch] [--native]");return 1
    watch="--watch" in args
    native="--native" in args
    if native and input("Enable DEMO native commands with local confirmation (type ENABLE DEMO): ")!="ENABLE DEMO":return 1
    try:
        cfg=json.loads((ROOT/"AIR_GRID_DEMO_WORKER_CLOUD.local.json").read_text(encoding="utf-8-sig"))
        if cfg.get("url")!="https://"+HOST or cfg.get("email")!="abakorea@gmail.com":
            raise Blocked("CLOUD_CONFIG_DENIED")
        key=cfg["publishableKey"]
        if not re.fullmatch(r"sb_publishable_[A-Za-z0-9_-]+",key):raise Blocked("PUBLIC_KEY_REQUIRED")
        pairing=(ROOT/"AIR_GRID_DEMO_WORKER_PAIRING.local").read_text(encoding="ascii").strip()
        if not re.fullmatch(r"[0-9a-f]{64}",pairing):raise Blocked("PAIRING_REQUIRED")
        creds=[x.strip() for x in (ROOT/"demoapi.txt").read_text(encoding="utf-8-sig").splitlines()]
        if len(creds)!=3 or not all(creds):raise Blocked("DEMO_CREDENTIAL_FILE_INVALID")
        password=getpass.getpass("AIR GRID login password (hidden): ")
        auth=cloud_request("/auth/v1/token?grant_type=password",{"email":cfg["email"],"password":password},key)
        del password
        if auth.get("user",{}).get("email","").lower()!=cfg["email"] or not auth.get("access_token") or not auth.get("refresh_token"):
            raise Blocked("AUTH_ACCOUNT_MISMATCH")
        access=auth["access_token"];refresh=auth["refresh_token"];expires=time.time()+float(auth.get("expires_in",3600));del auth
        print("CLOUD_AUTH_PASS",flush=True)
        while True:
            if time.time()>=expires-60:
                auth=cloud_request("/auth/v1/token?grant_type=refresh_token",{"refresh_token":refresh},key)
                access=auth["access_token"];refresh=auth["refresh_token"];expires=time.time()+float(auth.get("expires_in",3600));del auth
            status=snapshot(lambda label:signed_get(creds,label))
            write_snapshot(status)
            result=cloud_request("/rest/v1/rpc/airgrid_demo_worker_report",report_payload(pairing,status),key,access)
            if result.get("ok") is not True or result.get("mode")!="DEMO_READ_ONLY":
                raise Blocked("CLOUD_REPORT_UNCONFIRMED")
            print("CLOUD_BALANCE_SYNC_PASS", "USDT_EQUITY",status["usdtEquity"],"USDT_AVAILABLE",status["usdtAvailable"],
                  "ACCOUNT_CLEAR",status["isolatedAccountClear"],"OBSERVED",status["observedAt"],flush=True)
            if native:
                cmd=cloud_request("/rest/v1/rpc/airgrid_demo_native_claim",{"p_token":pairing},key,access)
                if cmd is not None:
                    print("DEMO_COMMAND",cmd["action"],"ID",cmd["id"],flush=True)
                    def approve(action):
                        if action=="amend_grid":print("Explicit one virtual USDT topup requested; no automatic retry.")
                        return input("Approve this exact Demo operation (type RUN DEMO): ")=="RUN DEMO"
                    def journal(request_id,action):
                        with (ROOT/"AIR_GRID_DEMO_NATIVE_JOURNAL.jsonl").open("a",encoding="utf-8") as f:
                            f.write(json.dumps({"id":request_id,"action":action,"event":"INTENT","at":dt.datetime.now(dt.timezone.utc).isoformat()})+"\n");f.flush();os.fsync(f.fileno())
                    result=execute(cmd,lambda label:signed_get(creds,label),lambda method,path,body=None:native_request(creds,method,path,body),approve,journal)
                    with (ROOT/"AIR_GRID_DEMO_NATIVE_JOURNAL.jsonl").open("a",encoding="utf-8") as f:
                        f.write(json.dumps({"id":cmd["id"],"action":cmd["action"],**result})+"\n");f.flush();os.fsync(f.fileno())
                    ack=cloud_request("/rest/v1/rpc/airgrid_demo_native_finish",{"p_token":pairing,"p_id":cmd["id"],"p_status":result["status"],"p_result":result["result"],"p_algo":result["algo"],"p_client":result["client"],"p_observed_investment":result["investment"]},key,access)
                    print("DEMO_COMMAND_RESULT",result["status"],result["result"],flush=True)
                    if result["status"]=="unknown" or ack.get("ok") is not True:return 1
            if not watch:return 0
            time.sleep(30)
    except KeyboardInterrupt:
        print("WORKER_STOPPED");return 0
    except Exception as e:
        print("BLOCKED",str(e) if isinstance(e,Blocked) else type(e).__name__,flush=True)
        return 1

if __name__=="__main__":sys.exit(main())
