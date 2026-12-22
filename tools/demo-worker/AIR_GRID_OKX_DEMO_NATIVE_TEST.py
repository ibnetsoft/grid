import unittest
from AIR_GRID_OKX_DEMO_NATIVE import execute,GRID
from AIR_GRID_OKX_DEMO_WORKER_TEST import WorkerTest
CFG={"instId":"XAU-USDT-SWAP","direction":"long","minPx":3450,"maxPx":3750,"gridNum":5,"lever":1,"runType":"1","basePos":False}
ID="12345678-1234-4234-9234-123456789abc"
CID="AG"+ID.replace("-","")[:30]
class TestNative(unittest.TestCase):
 def setUp(self):
  self.calls=[];self.intents=[];self.state="running";self.config=dict(CFG);self.inv="100";self.fail_request=False
  self.get=WorkerTest().data
 def req(self,method,path,body=None):
  self.calls.append((method,path,body))
  if path.endswith("min-investment"):return [{"minInvestmentData":[{"ccy":"USDT","amt":"30"}]}]
  if path==GRID+"order-algo" and method=="POST":
   if self.fail_request:raise TimeoutError()
   return [{"algoId":"12345","algoClOrdId":CID}]
  if path.endswith("amend-algo-basic-param"):
   self.config.update({k:body[k] for k in ("minPx","maxPx","gridNum")});self.inv="101";return [{"algoId":"12345"}]
  if path.endswith("amend-order-algo"):
   self.config.update({k:body[k] for k in ("tpTriggerPx","slTriggerPx")});return [{"algoId":"12345"}]
  if path.endswith("stop-order-algo"):
   self.state="stopped";return [{"algoId":"12345"}]
  return [{"algoId":"12345","algoClOrdId":CID,"instId":CFG["instId"],"direction":"long","state":self.state,"investment":self.inv,"activeOrdNum":"0",**self.config}]
 def run_cmd(self,action="start",**kw):
  cmd={"id":ID,"action":action,"config":CFG,"investment":100,"run":{"algoId":"12345","clientId":CID,"config":CFG,"investment":100},**kw}
  return execute(cmd,self.get,self.req,lambda a:True,lambda a,b:self.intents.append((a,b)),lambda _:None)
 def test_start(self):
  self.assertEqual(self.run_cmd()["status"],"succeeded");self.assertEqual(len(self.intents),1)
 def test_unknown_no_retry(self):
  self.fail_request=True;self.assertEqual(self.run_cmd()["status"],"unknown");self.assertEqual(sum(x[1]==GRID+"order-algo" for x in self.calls),1)
 def test_not_clear(self):
  original=self.get
  self.get=lambda l: [{"algoId":"999"}] if l=="grid" else original(l)
  self.assertEqual(self.run_cmd()["status"],"blocked");self.assertFalse(self.intents)
 def test_amend(self):
  result=self.run_cmd("amend_grid",config={**CFG,"gridNum":6},topup=1)
  self.assertEqual(result["status"],"succeeded");self.assertEqual(result["investment"],"101")
 def test_no_auto_topup(self):
  self.assertEqual(self.run_cmd("amend_grid",config={**CFG,"gridNum":6},topup=0)["status"],"blocked");self.assertFalse(self.intents)
 def test_stop(self):
  self.assertEqual(self.run_cmd("stop")["status"],"succeeded")
 def test_tpsl(self):
  self.assertEqual(self.run_cmd("amend_tpsl",config={**CFG,"tpTriggerPx":3900,"slTriggerPx":3300})["status"],"succeeded")
if __name__=="__main__":unittest.main()
