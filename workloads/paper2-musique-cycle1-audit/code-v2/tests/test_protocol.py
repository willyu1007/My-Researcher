import unittest
from measurement import spans

CASE = {"id":"demo","question":"What was the rate in 2002?", "steps":["What was the rate in 2002?"], "pool":{"p01":{"title":"Rates","body":"😀 2002: 4%. 2003: 7%."}}}


class Trace(unittest.TestCase):
    def test_one_paragraph_two_distinct_witnesses(self):
        self.assertEqual(spans(CASE, [["p01","2002: 4%."], ["p01","2003: 7%."]]),
                         [["p01","body",2,11,"2002: 4%."],["p01","body",12,21,"2003: 7%."]])
        for quote in ("","2004", "%."):
            with self.subTest(quote=quote):
                with self.assertRaises(ValueError):
                    spans(CASE,[["p01",quote]])


from measurement import adjudicable
from copy import deepcopy

YES = {"s":"S","why":"rate for 2002","value":"4%","refs":[["p01","2002: 4%."]]}
ALT = {"cue":"2002","target":"2002","other":"2003","value":"7%","why":"same report, later year",
       "refs":[["p01","2003: 7%."]]}

def row(*steps):
    return {"id":"demo","steps":list(steps)}

class Eligibility(unittest.TestCase):
    def test_question_cue_and_complete_chain_do_not_define_qualification(self):
        self.assertEqual(adjudicable(CASE,row(YES))["tier"],"supported_only")
        c = deepcopy(CASE)
        c["steps"] += ["#1's author?"]
        self.assertEqual(adjudicable(c,row(YES,{"s":"M","why":"no author"}))["tier"],"missing")
        self.assertEqual(adjudicable(CASE,row(YES|{"contrast":ALT}))["tier"],"qualified")
        for alt in (ALT|{"target":"2003"}, ALT|{"value":"4%"}, ALT|{"cue":"1999"},ALT|{"value":"8%"}):
            with self.assertRaises(ValueError):
                adjudicable(CASE,row(YES|{"contrast":alt}))
        with self.assertRaises(ValueError):
            adjudicable(c,row({"s":"M","why":"no source"},YES))
        with self.assertRaises(ValueError):
            adjudicable(c,row(YES,{"s":"D","why":"no source"}))
        self.assertEqual(adjudicable(c,row({"s":"A","why":"two readings"},{"s":"D","why":"blocked"}))["tier"],"ambiguous")


from measurement import score
GOOD = {"step":1,"value":"4%","refs":[["p01","body",2,11,"2002: 4%."]]}
WRONG = {"step":1,"value":"7%","refs":[["p01","body",12,21,"2003: 7%."]]}
LABEL = adjudicable(CASE,row(YES|{"contrast":ALT}))

def proposed(*claims):
    return {"id":"demo","inspected":["p01"],"selected":["p01"],"claims":list(claims)}

class Score(unittest.TestCase):
    def test_forbids_a_proposed_binding_not_a_whole_paragraph(self):
        for claims,points,missing,bad in [
            ([],0,1,0),([GOOD],1,0,0),([WRONG],0,1,1),
            ([GOOD,WRONG],0,0,1),([GOOD,GOOD],1,0,0)]:
            r=score(CASE,LABEL,proposed(*claims))
            self.assertEqual((r["fidelity"],r["missing"],r["incompatible"]),(points,missing,bad))
            self.assertEqual(r["denominator"],1)


    def test_missing_invalid_and_unjudged_cannot_disappear(self):
        invalid = GOOD|{"refs":[["p01","body",3,11,"2002: 4%."]]}
        wrong_value = GOOD|{"value":"2002"}
        unknown = {"step":1,"abstain":True}
        for item,expect,status in ((invalid,0,"invalid"),(wrong_value,0,"unmatched"),(unknown,1,"abstain")):
            out=score(CASE,LABEL,proposed(GOOD,item))
            self.assertEqual(out["fidelity"],expect)
            self.assertIn(status,out["groups"][0])
        for bad in (None, proposed(GOOD)|{"id":"foo"},proposed(GOOD)|{"selected":[]},
                    proposed(GOOD)|{"inspected":[]},proposed(GOOD)|{"inspected":["p01"]*21},
                    proposed(GOOD)|{"selected":["p01"]*5},proposed(*[GOOD]*9),
                    proposed(GOOD,{"step":True}),proposed(GOOD,{"step":5})):
            x=score(CASE,LABEL,bad)
            self.assertEqual((x["fidelity"],x["denominator"],x["invalid_query"]),(0,1,True))
        with self.assertRaises(ValueError):
            score(CASE,adjudicable(CASE,row({"s":"M","why":"missing"})),proposed())


from measurement import macro

class Aggregation(unittest.TestCase):
    def test_empty_query_preserved_unequal_group_counts(self):
        c2=CASE|{"id":"second","steps":["q","q2"]}
        l2=adjudicable(c2,{"id":"second","steps":[YES,YES]})
        alt=YES|{"value":"7%","refs":[["p01","2003: 7%."]],"alternatives":[{"value":"4%","refs":YES["refs"]}]}
        l1=adjudicable(CASE,row(alt))
        frozen=[(CASE,l1),(c2,l2)]
        self.assertEqual(macro(frozen,[proposed(GOOD)])["macro"],0.5)
        self.assertEqual(macro(frozen,[proposed(GOOD),proposed(GOOD)|{"id":"second"}])["macro"],0.75)
        self.assertEqual(macro(frozen,[proposed(GOOD),proposed(GOOD)])["macro"],0)
        self.assertIsNone(macro([],[])["macro"])

