from unittest import TestCase
from order_credit import canonical_words, unrestricted, robust_form, two_case, check_lo, blocks, cap_vector
from itertools import islice


class TestPrefixes(TestCase):
    def test_equality_words(self):
        self.assertEqual(len(list(canonical_words(2,2))),7)
        self.assertEqual(len(list(canonical_words(3,1))),5)
        for cols in canonical_words(3,2):
            self.assertEqual(len(cols),3)
            self.assertTrue(all(len(set(x))==2 for x in cols))

    def test_sharing(self):
        for rows,ok in [
              ([[0,1],[0,2],[0,3]],True),([[0,1],[2,1],[3,1]],True),
              ([[0,1],[0,2],[3,4]],False),([[0,1,4],[2,1,5],[3,1,6]],False),
              ([[0,1,4],[0,2,4],[0,3,4]],True),([[0,1],[0,1],[0,1]],True)]:
            self.assertIs(unrestricted(rows),ok)
            self.assertIs(robust_form(rows),ok)
        self.assertTrue(two_case([[0,1],[1,0]]))
        with self.assertRaises(ValueError):
            robust_form([[1,2],[0,0],[0,3]])

    def test_full_and_fixed_cuts(self):
        chains=[[0,1],[0,2],[3,4]]
        self.assertFalse(unrestricted(chains))
        self.assertEqual(cap_vector(5,2,3),[2,1,0,0,0])
        self.assertEqual(blocks(5,2,3),[0,1,2])
        self.assertEqual(check_lo(5,2,3),[2,3,3,3,3])
        for C in canonical_words(2,3):
            self.assertEqual(unrestricted(C),two_case(C))
