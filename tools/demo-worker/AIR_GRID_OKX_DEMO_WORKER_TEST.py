import json
import unittest
from AIR_GRID_OKX_DEMO_WORKER import signed_get, snapshot, Blocked, PATHS

class WorkerTest(unittest.TestCase):
    def data(self,label):
        return {"config":[{"perm":"read_only,trade","acctLv":"2","posMode":"net_mode"}],
          "balance":[{"totalEq":"59000.10","details":[{"ccy":"USDT","eq":"5000.00","availBal":"4900.30"}]}],
          "instrument":[{"instId":"XAU-USDT-SWAP","instType":"SWAP","state":"live"}],
          "grid":[],"spot_grid":[],"orders":[],"positions":[]}[label]
    def test_demo_signing(self):
        def transport(method,host,path,headers):
            self.assertEqual(method,"GET")
            self.assertEqual(host,"openapi.okx.com")
            self.assertEqual(path,PATHS["balance"])
            self.assertEqual(headers["x-simulated-trading"],"1")
            self.assertTrue(headers["OK-ACCESS-SIGN"])
            return 200,json.dumps({"code":"0","data":self.data("balance")}).encode()
        self.assertEqual(signed_get(("fake","fake","fake"),"balance",transport),self.data("balance"))
    def test_unauthorized_path(self):
        with self.assertRaises(Blocked): signed_get(("fake","fake","fake"),"create")
    def test_snapshot(self):
        status=snapshot(self.data)
        self.assertEqual(status["usdtAvailable"],"4900.30")
        self.assertTrue(status["isolatedAccountClear"])
        self.assertFalse(status["mutationReady"])
    def test_unknown_not_zero(self):
        def data(label):
            if label=="grid":raise Blocked("TIMEOUT")
            return self.data(label)
        result=snapshot(data)
        self.assertIsNone(result["checks"]["grid"]["count"])
        self.assertFalse(result["isolatedAccountClear"])
    def test_dangerous_permissions(self):
        def data(label):
            return [{"perm":"read,trade,withdraw","acctLv":"2","posMode":"net_mode"}] if label=="config" else self.data(label)
        with self.assertRaises(Blocked): snapshot(data)
    def test_missing_balance_is_error(self):
        def data(label):
            return [] if label=="balance" else self.data(label)
        with self.assertRaises(Blocked): snapshot(data)

if __name__=="__main__": unittest.main()
