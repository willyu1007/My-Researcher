import unittest
import calendar_transport as c


class Calendar(unittest.TestCase):
    def test_digit_positions(self):
        for q in ["", "1994 1994", "a1994b 2003's _2009 1500.", "2021–2023", "19940",
                  "2001/1997/1801", "a2021 ٢٠٢٢ ３2021", "1499 1500 2099 2100", "2018_19"]:
            for tight in (True,False):
                self.assertEqual(c.occurrences(q,tight),c.by_hand(q,tight))
        self.assertEqual(c.occurrences("b2023a 2019",True),["2019"])
        self.assertEqual(c.occurrences("b2023a 2019",False),["2023","2019"])
        self.assertEqual(c.occurrences("1231998 19990",False),[])

    def test_pairs(self):
        t=" ABC - Wikipedia <H1> Abc 2021 2023"
        u="abc - wikipedia<H1>2021"
        v="def - Wikipedia<H1>xxxx"
        d=c.account([("Who 2021",t),("who 2023",u),("who   2021 ",v),
                     ("2023 over 2021",t),("2021 over 2023",u),("2021 2023 2023",t),
                     ("2019 and 2019",v),("2019 2020 2021",v),("the year",t),("abc2021 xyz2023",t)])
        for k in ("word","digit"):
            a=d[k]
            self.assertEqual(a["one_slot"]["requests"],2)
            self.assertEqual(a["two_slots"],{"groups":1,"titles":1,"requests":2})
            self.assertEqual(sum(a["raw"].values()),10)
            self.assertEqual(sum(a["unique"].values()),9)
            self.assertEqual(a["two_in_document"],1 if k=="word" else 2)
            self.assertEqual(a["raw"]["two"],2 if k=="word" else 3)
            self.assertEqual(a["raw"]["many"],1)
            self.assertEqual(a["raw"]["two_repeated"],1)
            self.assertEqual(a["raw"]["one_repeated"],1)
            self.assertEqual(a["titles"],1)
