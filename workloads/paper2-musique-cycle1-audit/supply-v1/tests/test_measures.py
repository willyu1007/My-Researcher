from unittest import TestCase
from measures import agreement, hypergeom, decision_pair, verify_locations, aggregate


class TestMeasures(TestCase):
    def test_preserves_undefined(self):
        self.assertIsNone(agreement([(False,False,1)] * 12)["kappa"])
        self.assertEqual(agreement([(True,False,1),(False,True,1)])["kappa"],-1)
        self.assertAlmostEqual(agreement([(True,True,3),(True,False,1)])["agreement"],.75)

    def test_hypergeometric_exact_small_populations(self):
        from fractions import Fraction
        from math import comb
        for N in range(1,19):
            for n in range(1,N+1):
                ci = [hypergeom(N,n,x) for x in range(n+1)]
                for q in range(N+1):
                    miss = sum(comb(q,x)*comb(N-q,n-x) for x,(lo,hi) in enumerate(ci)
                               if not lo<=q<=hi)
                    self.assertLessEqual(Fraction(miss,comb(N,n)),Fraction(1,40))
                    if n==N:
                        self.assertEqual(ci[q],(q,q))

    def test_broad_count_and_ambiguity(self):
        a,b = {"tier":"qualified"},{"tier":"missing"}
        s = {"tier":"supported_only"}
        u = {"tier":"ambiguous"}
        self.assertEqual(decision_pair(a,b,"Q"), (False,True))
        self.assertEqual(decision_pair(a,s,"C"), (True,True))
        self.assertEqual(decision_pair(b,s,"Q"), (False,False))
        self.assertEqual(decision_pair(u,b,"Q"), (False,True))
        self.assertEqual(decision_pair(None,s,"Q"), (False,True))

    def test_positions_unicode_exact(self):
        c={"pool":{"p":{"title":"éclair","body":"cat 🥖"}}}
        r={"steps":[{"refs":[["p","body",4,5,"🥖"],["p","title",0,1,"é"]]}]}
        self.assertEqual(verify_locations(c,r), (2,1))
        r["steps"][0]["refs"][0][2] = 3
        with self.assertRaises(ValueError):
            verify_locations(c,r)
