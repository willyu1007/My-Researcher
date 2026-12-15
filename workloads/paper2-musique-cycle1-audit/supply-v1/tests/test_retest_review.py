from unittest import TestCase
from random import Random
from fractions import Fraction as F
from measures import hypergeom
from retest_review import draw,bands
from frames import key


class TestReplicate(TestCase):
    def test_strata_and_order_and_pin(self):
        names=("specific","cue","other")
        deck=[dict(question=f"Q{i}",pool=[(str(i),"text")]) for i in range(33)]
        ids=list(reversed(range(len(deck))))
        inv=dict(selected=ids,stratum=[names[i%3] for i in ids],
                 inputs=[key(deck[i]["question"],deck[i]["pool"]) for i in ids])
        rows,pop=draw(deck,inv,(4,3,3))
        expect=sum([Random(51616101+j).sample(list(range(j,33,3)),n) for j,n in enumerate((4,3,3))],[])
        self.assertEqual([u["i"] for u in rows],expect)
        self.assertEqual(pop["specific"]["N"],11)
        self.assertEqual(rows[0],dict(i=expect[0],title="",question=f"Q{expect[0]}",stratum="specific"))
        deck[expect[-1]]["pool"][0]=("a","changed")
        with self.assertRaises(ValueError):
            draw(deck,inv,(4,3,3))

    def test_bands(self):
        st={k:dict(N=230,n=32,Q_both=i,Q_possible=i+3,screened=i+4,C_both=i+3,C_possible=i+4)
            for i,k in enumerate(("specific","cue","other"))}
        q=bands(st)["Q"]
        self.assertEqual(q,[sum(hypergeom(230,32,i+3*j,F(1,120))[j] for i in range(3))
                            for j in (0,1)])
        with self.assertRaises(ValueError):
            bands({"one":st["specific"]})
