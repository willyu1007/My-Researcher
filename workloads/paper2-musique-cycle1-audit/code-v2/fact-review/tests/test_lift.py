import unittest
from itertools import combinations


class CoverLift(unittest.TestCase):
    def test_subdivide_and_distinguish_auxiliaries(self):
        from verify_blocks import construction, vertex_cover
        edges=list(combinations(range(4),2))
        blocks,pieces=construction(edges)
        self.assertEqual(len(blocks),20)
        self.assertEqual(tuple(map(len,blocks)),(2,)*18+(1,1))
        self.assertEqual(vertex_cover(edges),3)
        self.assertEqual(vertex_cover(blocks[:-2]),9)
        for x in range(16):
            self.assertLessEqual(sum(x==key for key,lo,hi in pieces),2)
        with self.assertRaises(ValueError):
            construction([(0,1),(0,2),(0,3),(0,4)])

    def test_continuous_all_pair_realization(self):
        from verify_blocks import construction, lift
        rows,items=construction([(0,1),(0,2),(0,3)])
        for m in (1,0):
            check=lift(rows,items,m)
            self.assertEqual(check["pairs"],(len(items)+1)*len(items)//2)
            self.assertGreaterEqual(check["sites"],len(rows))
            self.assertEqual(check["max_runs"],2)
