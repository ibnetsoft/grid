"""AIR GRID fixed-IP PC worker bootstrap. Demo read-only; no mutation or cloud credential access."""
from __future__ import annotations
import base64
import datetime as dt
import hashlib
import hmac
import http.client
import json
import pathlib
import re
import ssl
import sys
import time
from decimal import Decimal, InvalidOperation

ROOT = pathlib.Path(__file__).resolve().parent
HOST = "openapi.okx.com"
INST = "XAU-USDT-SWAP"
PATHS = {
    "config": "/api/v5/account/config",
    "balance": "/api/v5/account/balance?ccy=USDT",
    "instrument": "/api/v5/account/instruments?instType=SWAP&instId=" + INST,
    "grid": "/api/v5/tradingBot/grid/orders-algo-pending?algoOrdType=contract_grid",
    "spot_grid": "/api/v5/tradingBot/grid/orders-algo-pending?algoOrdType=grid",
    "orders": "/api/v5/trade/orders-pending",
    "positions": "/api/v5/account/positions",
}
OUT = ROOT / "AIR_GRID_OKX_DEMO_WORKER_STATUS.json"

class Blocked(Exception):
    pass

def signed_get(credentials, label, transport=None):
    if label not in PATHS:
        raise Blocked("ENDPOINT_DENIED")
    path = PATHS[label]
    key, secret, phrase = credentials
    timestamp = dt.datetime.now(dt.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    sign = base64.b64encode(hmac.new(secret.encode(), (timestamp+"GET"+path).encode(), hashlib.sha256).digest()).decode()
    headers = {"OK-ACCESS-KEY": key, "OK-ACCESS-SIGN": sign, "OK-ACCESS-TIMESTAMP": timestamp,
               "OK-ACCESS-PASSPHRASE": phrase, "x-simulated-trading": "1", "Content-Type": "application/json"}
    if transport is None:
        conn = http.client.HTTPSConnection(HOST, timeout=12, context=ssl.create_default_context())
        try:
            conn.request("GET", path, headers=headers)
            response = conn.getresponse()
            status, raw = response.status, response.read(1048577)
        finally:
            conn.close()
    else:
        status, raw = transport("GET", HOST, path, headers)
    if len(raw) > 1048576:
        raise Blocked(label.upper()+"_RESPONSE_SIZE")
    data = json.loads(raw)
    code = str(data.get("code","UNKNOWN"))
    code = code if re.fullmatch(r"[0-9]{1,8}",code) else "UNKNOWN"
    if status != 200 or code != "0" or not isinstance(data.get("data"),list):
        raise Blocked(label.upper()+"_HTTP_"+str(status)+"_CODE_"+code)
    return data["data"]

def number(value):
    s = str(value)
    if not re.fullmatch(r"-?[0-9]+(?:\.[0-9]+)?",s):
        raise Blocked("INVALID_NUMERIC_FIELD")
    try:
        v = Decimal(s)
    except InvalidOperation:
        raise Blocked("INVALID_NUMERIC_FIELD") from None
    if not v.is_finite():
        raise Blocked("INVALID_NUMERIC_FIELD")
    return s

def snapshot(get):
    conf = get("config")
    if len(conf)!=1:
        raise Blocked("CONFIG_NOT_CONFIRMED")
    config = conf[0]
    perms = set(str(config.get("perm","")).split(","))
    if not (perms & {"read","read_only"}) or "trade" not in perms or not perms <= {"read","read_only","trade"}:
        raise Blocked("PERMISSION_DENIED")
    if config.get("acctLv") != "2" or config.get("posMode") != "net_mode":
        raise Blocked("ACCOUNT_MODE_DENIED")
    rows = get("balance")
    if len(rows)!=1:
        raise Blocked("BALANCE_NOT_CONFIRMED")
    acct = rows[0]
    details = [r for r in acct.get("details",[]) if r.get("ccy")=="USDT"]
    if len(details)!=1:
        raise Blocked("USDT_BALANCE_NOT_CONFIRMED")
    bal = details[0]
    inst = get("instrument")
    if not any(r.get("instId")==INST and r.get("instType")=="SWAP" and r.get("state")=="live" for r in inst):
        raise Blocked("XAU_INSTRUMENT_UNAVAILABLE")
    result = {"mode":"DEMO_READ_ONLY", "connection":"CONNECTED", "currency":"USDT",
              "totalEquityUSD":number(acct["totalEq"]), "usdtEquity":number(bal["eq"]),
              "usdtAvailable":number(bal["availBal"]), "tradePermission":True, "withdrawPermission":False,
              "observedAt":dt.datetime.now(dt.timezone.utc).isoformat(),
              "checks":{}, "mutationReady":False}
    for label in ("grid","spot_grid","orders","positions"):
        try:
            data=get(label)
            count = sum(Decimal(number(r["pos"]))!=0 for r in data) if label=="positions" else len(data)
            result["checks"][label]={"status":"OK","count":count}
        except (Blocked,KeyError,ValueError,TypeError,OSError):
            result["checks"][label]={"status":"UNKNOWN","count":None}
    result["isolatedAccountClear"] = all(x["status"]=="OK" and x["count"]==0 for x in result["checks"].values())
    return result

def write_snapshot(status):
    tmp=OUT.with_suffix(".tmp")
    tmp.write_text(json.dumps(status,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    tmp.replace(OUT)

def main():
    if input("Confirm this is the SAME OKX DEMO account, not live (type DEMO): ")!="DEMO":
        print("ABORTED")
        return 1
    if len(sys.argv)>2 or (len(sys.argv)==2 and sys.argv[1]!="--watch"):
        print("Usage: python AIR_GRID_OKX_DEMO_WORKER.py [--watch]")
        return 1
    watch=len(sys.argv)==2
    try:
        creds=[x.strip() for x in (ROOT/"demoapi.txt").read_text(encoding="utf-8-sig").splitlines()]
        if len(creds)!=3 or not all(creds):
            raise Blocked("BAD_DEMO_CREDENTIAL_FILE")
    except (Blocked,OSError) as e:
        print("BLOCKED",str(e) if isinstance(e,Blocked) else type(e).__name__)
        return 1
    while True:
        try:
            status=snapshot(lambda label:signed_get(creds,label))
            write_snapshot(status)
            print(json.dumps(status,ensure_ascii=False),flush=True)
        except (Exception,KeyboardInterrupt) as e:
            reason=str(e) if isinstance(e,Blocked) else type(e).__name__
            status={"mode":"DEMO_READ_ONLY","connection":"UNCONFIRMED","reason":reason,
                    "observedAt":dt.datetime.now(dt.timezone.utc).isoformat(),"mutationReady":False}
            write_snapshot(status)
            print(json.dumps(status),flush=True)
            if isinstance(e,KeyboardInterrupt):return 1
        if not watch:return 0 if status["connection"]=="CONNECTED" else 1
        time.sleep(30)

if __name__=="__main__":
    sys.exit(main())
