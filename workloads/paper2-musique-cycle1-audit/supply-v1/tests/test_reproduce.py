from unittest import TestCase
from collections import Counter
import reproduce as r


class Capsule(TestCase):
    def test_action(self):
        self.assertEqual(len(r.ACTIONS),90)
        self.assertEqual(r.code("AR"),((0,2),(0,1,2,3)))
        self.assertEqual(r.code("BD"),((0,1),(0,1,2,5)))
        self.assertEqual(r.price([1,0,0,0],1,1),0)
        self.assertAlmostEqual(r.price([.25]*4,8,4),6)
        self.assertEqual(r.winner(4),"AR")
        self.assertEqual(r.winner(16),"AC")

    def test_independent_classification(self):
        v=dict(split="cal",target=1,active=[[0],[1],[0],[1]])
        self.assertEqual(r.decode(v,[2.,-2.],0.),1)
        with self.assertRaises(ValueError):
            r.decode(dict(v,active=[[0,0],[1],[0],[1]]),[2.,-2.],0.)

    def test_mutation(self):
        import tempfile
        from pathlib import Path
        from hashlib import sha256
        with tempfile.TemporaryDirectory() as path:
            d=Path(path)
            (d/"a").write_text("test")
            (d/"SHA256SUMS").write_text(sha256(b"test").hexdigest()+"  a\n")
            r.integrity(d)
            (d/"a").write_text("rest")
            with self.assertRaises(ValueError): r.integrity(d)
