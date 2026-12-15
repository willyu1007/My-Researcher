import unittest
from fractions import Fraction as F
from itertools import combinations

from affine import encode, slopes
from shared import word, bounds


class Reduction(unittest.TestCase):
    def test_signed_occurrences(self):
        for cnf,sat in [([[1],[-1]],False),([[1,-2],[1,2],[-1]],False),
                        ([[1,2],[-2,3],[-3,-1,2]],True)]:
            blocks,fixed=encode(cnf)
            items,labels=slopes(blocks)
            # Every pair is legal. The distinguished source wins one position.
            full={(i,j):tuple(a+b for a,b in zip(items[i],items[j]))
                  for i,j in combinations(range(len(items)),2)}
            classes={s:labels.get(s,'unused') for s in full}
            trace=word(full,classes,(1,len(blocks)),1,1)
            self.assertTrue(all(0 in t for t in trace['bands']))
            answer=bounds(trace['rows'],fixed)
            self.assertEqual(answer['unavoidable'],not sat)
