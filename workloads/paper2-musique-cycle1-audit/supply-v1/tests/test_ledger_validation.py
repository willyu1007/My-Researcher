from unittest import TestCase
from test_bound_pair import demo
from ledger_validation import check_item

class Physical(TestCase):
    def test_corruption(self):
        a,k=demo()[0]
        intent=("Reed city","2021")
        def call():
            return check_item(a,k,*intent)
        self.assertEqual(call()["exact"],1)
        with self.assertRaises(ValueError):check_item(a,k,"Tree town","2021")
        a["input"]["answer"]=k["value"]
        with self.assertRaises(ValueError): call()
        a,k=demo()[0]
        k["value"]="5"
        with self.assertRaises(ValueError): call()
        a,k=demo()[0]
        k["ref"][1]=k["alternative"]
        with self.assertRaises(ValueError): call()
        a,k=demo()[0]
        a["input"]["records"][k["ref"][1]]["key"]="ZZ"
        with self.assertRaises(ValueError): call()
