from copy import deepcopy
from unittest import TestCase
import kopl as k


def val(text,kind="string",unit=None):
    v=dict(value=text,type=kind)
    if unit is not None:v["unit"]=unit
    return v


def spec(v,a):
    return dict(key="production",value=val(v,"quantity","kg"),qualifiers={"time":[val(a,"year")]})


def data():
    rows=[dict(key="name",value=val("Twelve"),qualifiers={}),spec(11,2002),spec(17,2003)]
    e=dict(name="Twelve Products",attributes=rows,relations=[],instanceOf=["a"])
    f=dict(name="Lane",attributes=[],relations=[dict(predicate="location",object="t",
                                       direction="backward",qualifiers={})],instanceOf=[])
    return dict(entities=dict(t=e,l=f),concepts=dict(a=dict(name="producer",instanceOf=["b"]),
                        b=dict(name="factory",instanceOf=["a"])))


def ask(rel=False,q="Which year was 11 kg made?"):
    calls=[("FindAll",[]),("FilterStr",["name","Twelve"])]
    if rel:
        calls=[("Find",["Lane"]),("Relate",["location","backward"])]
    calls+=[("FilterConcept",["factory"]),("QueryAttrQualifier",["production","11 kg","time"])]
    return dict(question=q,program=[dict(function=f,inputs=w,dependencies=[i-1] if i else [])
                                   for i,(f,w) in enumerate(calls)])


class TestScreen(TestCase):
    def test_typed_values(self):
        self.assertTrue(k.equal("1898-04-02",val("1898/4/2","date")))
        self.assertFalse(k.equal("1898",val("1898/4/2","date")))
        self.assertFalse(k.equal("1898",val("1898/4/2","string")))
        self.assertFalse(k.equal("1898-02-31",val("1898/2/31","date")))
        self.assertTrue(k.equal("6.0",val(6,"quantity","1")))
        self.assertFalse(k.equal("6.01",val(6,"quantity","1")))
        self.assertFalse(k.equal("6",val(6,"quantity","cm")))
        self.assertFalse(k.equal("6 CM",val(6,"quantity","cm")))

    def test_uniqueness(self):
        for rel in (False,True):
            db=data()
            z=k.Index(db).resolve(0,ask(rel))
            self.assertEqual(z["target"]["pos"],1)
            self.assertEqual(z["against"][0]["pos"],2)
            db["entities"]["t"]["attributes"].append(spec(11,2012))
            with self.assertRaisesRegex(k.Drop,"target"):
                k.Index(db).resolve(0,ask(rel))
        db=data()
        db["entities"]["t"]["attributes"].append(spec(17,2004))
        with self.assertRaisesRegex(k.Drop,"rival"):
            k.Index(db).resolve(0,ask())

    def test_supply(self):
        seq=[ask(),ask(True),ask(True,"Which year for Twelve Products?")]
        out,flow=k.scan(seq,data(),set())
        self.assertEqual(len(out),1)
        self.assertEqual(flow["subject_cap"],1)
        self.assertEqual(flow["all"]["visible"],1)
        out,_=k.scan(seq,data(),k.queries.titles("Twelve Products"))
        self.assertFalse(out)
        self.assertFalse(k.mentions("Top Hatter","Top Hat"))
        self.assertTrue(k.mentions("the top-hat?","Top Hat"))
        db=data()
        db["entities"]["v"]=deepcopy(db["entities"]["t"])
        with self.assertRaisesRegex(k.Drop,"bridge"):
            k.Index(db).resolve(1,ask())
