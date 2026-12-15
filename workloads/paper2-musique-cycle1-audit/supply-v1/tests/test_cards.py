from unittest import TestCase
from test_kopl_pairs import subject
from kopl_pairs import form
import card_form
import card_packets as p
import json


class TestCases(TestCase):
    def test_display(self):
        scenes,_=form([subject(i) for i in range(1,9)])
        tasks,idx=p.issue(scenes,4,4)
        self.assertEqual(len(tasks),8)
        for name,packet in tasks.items():
            self.assertEqual(len({v["group"] for v in idx[name]}),4)
            self.assertEqual(len(packet),4)
            self.assertTrue(all(set(v)=={"cards","question"} for v in packet))
            self.assertTrue(all(len(c["cards"])==6 for c in packet))
        with self.assertRaises(ValueError):
            p.issue(scenes[:1],2,2)

    def test_transcription(self):
        case=dict(cards={"r1":dict(t="Tower"),"r2":dict(y="2006"),"r3":dict(y="2007")},
                  question="At 23?")
        raw=["r1","Tower","r2","2006","r3","2007","23"]
        write=lambda x:card_form.parse([case],json.dumps([x]).encode())
        self.assertEqual(write(raw),[raw])
        self.assertEqual(write("?"),["?"])
        with self.assertRaises(ValueError):
            write("V")
        bad=raw.copy()
        bad[3]="2007"
        with self.assertRaises(ValueError):
            write(bad)
        self.assertEqual(write(raw[:4]+[""]*3),[raw[:4]+[""]*3])
