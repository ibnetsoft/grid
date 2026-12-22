"""Native Demo command executor. Only call from paired fixed-IP worker. No retries of mutations."""
import base64,datetime as dt,hashlib,hmac,http.client,json,re,ssl,time
from decimal import Decimal
from AIR_GRID_OKX_DEMO_WORKER import HOST,INST,signed_get,snapshot,Blocked,number

GRID="/api/v5/tradingBot/grid/"
def native_request(creds,method,path,body=None):
    allowed={"min-investment","order-algo","amend-algo-basic-param","amend-order-algo","stop-order-algo"}
    if not ((method=="POST" and path in {GRID+x for x in allowed}) or
        (method=="GET" and re.fullmatch(re.escape(GRID)+r"orders-algo-details\?algoOrdType=contract_grid&algoId=[0-9]{1,32}",path))):
        raise Blocked("ENDPOINT_DENIED")
    text="" if body is None else json.dumps(body,separators=(",",":"))
    ts=dt.datetime.now(dt.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00","Z")
    sig=base64.b64encode(hmac.new(creds[1].encode(),(ts+method+path+text).encode(),hashlib.sha256).digest()).decode()
    h={"OK-ACCESS-KEY":creds[0],"OK-ACCESS-SIGN":sig,"OK-ACCESS-TIMESTAMP":ts,"OK-ACCESS-PASSPHRASE":creds[2],"x-simulated-trading":"1","Content-Type":"application/json"}
    conn=http.client.HTTPSConnection(HOST,timeout=12,context=ssl.create_default_context())
    try:
        conn.request(method,path,body=text if body is not None else None,headers=h);res=conn.getresponse();status=res.status
        raw=res.read(1048577)
        if len(raw)>1048576:raise Blocked("RESPONSE_TOO_LARGE")
        obj=json.loads(raw)
    finally:conn.close()
    code=str(obj.get("code",""))
    if status!=200 or code!="0" or not isinstance(obj.get("data"),list):raise Blocked("OKX_RESPONSE_UNCONFIRMED")
    rows=obj["data"]
    if any(str(r.get("sCode","0"))!="0" for r in rows):raise Blocked("OKX_ITEM_UNCONFIRMED")
    return rows

def validated(c):
    if not isinstance(c,dict) or set(c)-{"instId","direction","minPx","maxPx","gridNum","lever","runType","basePos","tpTriggerPx","slTriggerPx"}:raise Blocked("CONFIG_INVALID")
    if c.get("instId")!=INST or c.get("direction") not in ("long","short","neutral") or c.get("runType") not in ("1","2") or c.get("lever")!=1 or type(c.get("gridNum")) is not int or not 2<=c["gridNum"]<=10:raise Blocked("CONFIG_INVALID")
    lo,hi=Decimal(number(c["minPx"])),Decimal(number(c["maxPx"]))
    if lo<=0 or hi<=lo:raise Blocked("PRICE_INVALID")
    if "basePos" in c and (type(c["basePos"]) is not bool or c["direction"]=="neutral"):raise Blocked("BASE_POS_INVALID")
    for k in ("tpTriggerPx","slTriggerPx"):
        if k in c and Decimal(number(c[k]))<=0:raise Blocked("TP_SL_INVALID")
    return {**{k:str(c[k]) for k in ("instId","direction","minPx","maxPx","gridNum","lever","runType")},**({"basePos":c.get("basePos",False)} if c["direction"]!="neutral" else {}),**{k:str(c[k]) for k in ("tpTriggerPx","slTriggerPx") if k in c},"algoOrdType":"contract_grid"}

def execute(cmd,get,request,confirm,mark_intent,sleep=time.sleep):
    """Return safe result. A mutation intent is persisted before the only POST attempt."""
    attempted=False;algo=None;cid=None
    def mutate(path,body):
        nonlocal attempted
        mark_intent(cmd["id"],cmd["action"]);attempted=True
        return request("POST",GRID+path,body)
    def exact(rows):
        if len(rows)!=1:raise Blocked("ROW_COUNT")
        return rows[0]
    def detail():
        row=exact(request("GET",GRID+"orders-algo-details?algoOrdType=contract_grid&algoId="+algo))
        if row.get("algoId")!=algo or row.get("algoClOrdId")!=cid or row.get("instId")!=INST:raise Blocked("BOT_ID_MISMATCH")
        return row
    def poll(state):
        for i in range(10):
            r=detail()
            if r.get("state")==state:return r
            if i!=9:sleep(2)
        raise Blocked("STATE_UNCONFIRMED")
    def match_config(row,config,keys):
        for k in keys:
            if k in config and Decimal(number(row[k]))!=Decimal(number(config[k])):raise Blocked("CONFIG_UNCONFIRMED")
    try:
        status=snapshot(get);action=cmd["action"]
        if action=="start":
            if not status["isolatedAccountClear"]:raise Blocked("ACCOUNT_NOT_CLEAR")
            config=validated(cmd["config"]); inv=Decimal(number(cmd["investment"]))
            if not Decimal(30)<=inv<=Decimal(100) or inv>Decimal(status["usdtAvailable"]):raise Blocked("INVESTMENT_INVALID")
            raw=request("POST",GRID+"min-investment",{k:v for k,v in config.items() if k not in ("tpTriggerPx","slTriggerPx")})
            minimum=[Decimal(number(d["amt"])) for r in raw for d in r.get("minInvestmentData",[]) if d.get("ccy")=="USDT"]
            if len(minimum)!=1 or not 0<minimum[0]<=inv:raise Blocked("MINIMUM_NOT_CONFIRMED")
            rid=str(cmd["id"]).replace("-","")
            if not re.fullmatch(r"[0-9a-f]{32}",rid):raise Blocked("INVALID_REQUEST_ID")
            cid="AG"+rid[:30]
            if not confirm(action):raise Blocked("LOCAL_APPROVAL_DENIED")
            ack=exact(mutate("order-algo",{**config,"sz":str(inv),"algoClOrdId":cid}))
            algo=str(ack.get("algoId",""))
            if not re.fullmatch(r"[0-9]{1,32}",algo) or ack.get("algoClOrdId")!=cid:raise Blocked("CREATE_ACK_UNCONFIRMED")
            row=poll("running")
            if row.get("direction")!=config["direction"] or Decimal(number(row["investment"]))!=inv:raise Blocked("CREATE_DETAIL_UNCONFIRMED")
            match_config(row,config,("minPx","maxPx","gridNum","tpTriggerPx","slTriggerPx"))
        elif action in ("amend_grid","amend_tpsl","stop"):
            run=cmd["run"]
            if not isinstance(run,dict):raise Blocked("NO_OWNED_RUN")
            algo,cid=run["algoId"],run["clientId"]
            if not re.fullmatch(r"[0-9]{1,32}",algo) or not re.fullmatch(r"AG[0-9a-f]{30}",cid):raise Blocked("INVALID_BOT_ID")
            before=detail()
            if before.get("state")!="running" or before.get("direction")!=run["config"]["direction"]:raise Blocked("BOT_NOT_RUNNING")
            old=Decimal(number(before["investment"]))
            if action=="stop":
                if not confirm(action):raise Blocked("LOCAL_APPROVAL_DENIED")
                ack=exact(mutate("stop-order-algo",[{"algoId":algo,"instId":INST,"algoOrdType":"contract_grid","stopType":"1"}]))
                if ack.get("algoId")!=algo:raise Blocked("STOP_ACK_UNCONFIRMED")
                row=poll("stopped")
                if str(row.get("activeOrdNum"))!="0":raise Blocked("RESIDUAL_ORDERS")
                if get("orders") or any(Decimal(number(x["pos"]))!=0 for x in get("positions")):raise Blocked("RESIDUAL_ACCOUNT_POSITION")
            else:
                config=validated(cmd["config"])
                if action=="amend_grid":
                    if Decimal(number(cmd["topup"]))!=1 or Decimal(status["usdtAvailable"])<1:raise Blocked("TOPUP_INVALID")
                    keys=("minPx","maxPx","gridNum")
                    if not confirm(action):raise Blocked("LOCAL_APPROVAL_DENIED")
                    mutate("amend-algo-basic-param",{"algoId":algo,**{k:config[k] for k in keys},"topupAmount":"1"})
                    cap=old+1
                else:
                    keys=("tpTriggerPx","slTriggerPx")
                    if not confirm(action):raise Blocked("LOCAL_APPROVAL_DENIED")
                    mutate("amend-order-algo",{"algoId":algo,"instId":INST,**{k:config.get(k,"") for k in keys}})
                    cap=old
                row=poll("running");match_config(row,config,keys)
                if action=="amend_tpsl" and any(k not in config and row.get(k) not in (None,"","0") for k in keys):raise Blocked("TP_SL_CLEAR_UNCONFIRMED")
                value=Decimal(number(row["investment"]))
                if not old<=value<=cap:raise Blocked("INVESTMENT_UNCONFIRMED")
        else:raise Blocked("ACTION_DENIED")
        return {"status":"succeeded","result":"OKX_DETAIL_CONFIRMED","algo":algo,"client":cid,"investment":None if action=="stop" else number(row["investment"])}
    except Exception as e:
        return {"status":"unknown" if attempted else "blocked","result":str(e) if isinstance(e,Blocked) and re.fullmatch(r"[A-Z0-9_]{1,80}",str(e)) else "EXCEPTION","algo":algo,"client":cid,"investment":None}
