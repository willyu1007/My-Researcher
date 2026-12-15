from unittest import TestCase
from grounded_review import contexts, match, amounts
from public_sample import packets, inspect_book


def loc(i,word):
    return [f"d{i:02}","body",0,len(word),word]


def item(alias="a"):
    return {"id":alias,"steps":["A","B in #1"],"question":"Q","proof":{
      name:{"value":loc(i,v),"quote":loc(i,v)} for i,(name,v) in enumerate(zip("abx",["1975","school","camp"]),1)}}


def sheet(alias="a",alter=False):
    def pin(i,v):
        return {"pins":{"value":loc(i,v)}}
    return dict(id=alias,tier="qualified",steps=[dict(s="S",accepted=[pin(1,"1975")],incompatible=[]),
        dict(s="S",accepted=[pin(2,"School" if alter else "school")],incompatible=[pin(3,"camp")])])


class TestGround(TestCase):
    def test_expand_no_replacement(self):
        docs={x:{"id":x,"title":"Title","pool":["1975","school","camp"]} for x in "ab"}
        cases=contexts(docs,{"a":item(),"b":{"id":"b","skip":"n/a"}})
        self.assertEqual(len(cases),2)
        self.assertNotIn("d02",cases["a.1"]["pool"])
        self.assertEqual(len(cases["a.0"]["pool"]),3)
        b,l=packets(cases,7)
        inspect_book(cases,b,l)

    def test_literal_is_weaker(self):
        self.assertEqual(match(item(),sheet(),sheet()),(True,True))
        self.assertEqual(match(item(),sheet(),sheet(alter=True)),(True,False))
        self.assertEqual(match(item(),sheet(),dict(sheet(),tier="supported_only")),(False,False))

    def test_counts_all_pages(self):
        rows={"a":item(),"b":{"skip":"no"}}
        votes={k:sheet() for k in ("a.0","a.1")}
        summary=amounts({"a":{"category":"x"},"b":{"category":"x"}},rows,votes,votes)
        self.assertEqual(summary["all"]["pages"],2)
        self.assertEqual(summary["all"]["paired_both_Q"],1)
        self.assertEqual(summary["all"]["strict_occurrence"],1)
        self.assertEqual(summary["all"]["authored"],1)
