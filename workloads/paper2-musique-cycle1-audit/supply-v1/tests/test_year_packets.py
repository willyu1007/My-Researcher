from unittest import TestCase
from year_packets import phrases,draft,location,inspect
from year_words import DELTAS,conditions,SETS,bind
from year_form import parse,main
from tempfile import TemporaryDirectory
from pathlib import Path
from contextlib import chdir
from unittest.mock import patch
import json


class TestRelease(TestCase):
    def test_individual(self):
        authors={f"w{i:02}":dict.fromkeys(SETS,list(conditions().values())) for i in range(1,17)}
        plan,index=phrases(authors)
        self.assertEqual(len(plan),32)
        for code,task in plan.items():
            self.assertEqual(len(task["texts"]),16)
            self.assertEqual(len({str(x[:-1]) for x in index[code]}),16)
            self.assertEqual(set(task),{"kind","texts"})
        self.assertEqual(len({str(x) for k,u in index.items() if k.startswith("d") for x in u}),256)
        authors["w03"]["free1"]={"skip":"not possible"}
        plan,index=phrases(authors)
        self.assertEqual(sum(len(u) for u in index.values()),504)

    def test_lookup(self):
        r=dict(i=10,field="Name",title="Document",year=0,col=1,header=dict(raw="<Tr><Th>Year</Th><Th>Name</Th></Tr>"),
               rows=[dict(y=1990+i,text=f"name{i}",raw=f"<Tr><Td>{1990+i}</Td><Td>name{i}</Td></Tr>") for i in range(6)])
        deck,link=draft("nq",r,2,190)
        self.assertNotIn("key",deck)
        self.assertNotIn("answer",deck)
        i=bind("nq",r)["anchor"]
        a,b=(next(k for k,v in link["idx"].items() if v==s) for s in (i,i+2))
        w=[a,str(1990+i),b,f"name{i+2}",a,f"name{i}"]
        self.assertEqual(location(w,link),dict(first=True,last=True,rival=True,open=False))
        self.assertTrue(location("?",link)["open"])

    def test_chain(self):
        task={"kind":"read","texts":["One"]}
        with TemporaryDirectory() as d,chdir(d):
            p=Path(d)
            (p/"task.json").write_text(json.dumps(task))
            (p/"work.json").write_text('["?"]')
            for action in ("check","seal"):
                with patch("sys.argv",["year_form.py",action]):
                    main()
            from hashlib import sha256
            pin=sha256(b'["?"]').hexdigest()
            self.assertEqual(inspect(p,task,pin,"")[0],["?"])
            (p/"work.json").write_text('["+1"]')
            with self.assertRaises(ValueError):
                inspect(p,task,pin,"")
