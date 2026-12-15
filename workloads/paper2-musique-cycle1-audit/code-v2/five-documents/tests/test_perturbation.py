from fractions import Fraction as F
from itertools import combinations
import unittest

from perturbed import rank_order, test_block


class Perturb(unittest.TestCase):
    def test_all_small_colorings(self):
        for n in range(2,9):
            for positive in combinations(range(2*n+1), n+1):
                word = tuple(int(i in positive) for i in range(2*n+1))
                o = rank_order(word)
                self.assertEqual(sorted(o),list(range(2*n+1)))
                self.assertEqual([word[i] for i in o],[1,0]*n+[1])
                self.assertGreaterEqual(test_block(o),F(1,16))

    def test_three_documents_do_not_use_a_four_vector_argument(self):
        with self.assertRaises(ValueError):
            rank_order((1,0,1))
