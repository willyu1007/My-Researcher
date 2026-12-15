import unittest,json
from itertools import product
from choice_grammar import Grammar,Failure


def chars(s):return list(s.encode())
def back(seq):return bytes(seq).decode()


class Choices(unittest.TestCase):
    def setUp(self):
        self.g=Grammar(chars,back)
        self.outputs=['null']+['["r%d","r%d"]'%(i,j) for i,j in product(range(1,7),repeat=2)]

    def test_all_and_only_reachable(self):
        self.assertEqual(set(self.g.outputs.values()),set(self.outputs))
        for s in self.outputs:
            seq=tuple(chars(s))
            def cb(prefix,options):
                self.assertEqual(prefix,seq[:len(prefix)])
                self.assertGreater(len(options),1)
                return {**{t:float(t==seq[len(prefix)]) for t in options},9999:1e6}
            v=self.g.choose(cb)
            self.assertEqual(v["tokens"],list(seq))
            self.assertEqual(v["choice"],json.loads(s))
            self.assertEqual(v["branch_count"],1 if s=="null" else 3)
            for j in range(len(seq)+1):
                prefix=seq[:j]
                expected={k[j] for k in map(chars,self.outputs) if k[:j]==list(prefix) and len(k)>j}
                self.assertEqual(set(self.g.allowed(prefix)),expected)
    def test_missing_invalid_ambiguous(self):
        for fn in [lambda p,o:{},lambda p,o:None,lambda p,o:{o[0]:1},
                   lambda p,o:{e:1 for e in o},lambda p,o:{e:True for e in o},
                   lambda p,o:{e:float("nan") for e in o},lambda p,o:{e:-float("inf") for e in o}]:
            with self.assertRaises(Failure):self.g.choose(fn)
    def test_truncation_unknown_and_tail(self):
        for tokens in [[],chars("[") ,chars("null!"),chars("1"),chars('["r6","r7"]'),[1.0],[True]]:
            with self.assertRaises(Failure):self.g.result(tokens)
        with self.assertRaises(Failure):self.g.allowed(chars("null!"))
    def test_no_score_repair(self):
        calls=[]
        def broken(prefix,keys):
            calls.append(1)
            raise IOError("interrupted")
        with self.assertRaises(IOError):self.g.choose(broken)
        self.assertEqual(calls,[1])
    def test_reject_bad_tokenizers(self):
        for e,d in [(lambda s:[],back),(lambda s:[True],back),(lambda s:[3],back),
                    (chars,lambda seq:back(seq)+" "),(lambda s:[-1],lambda x:"")]:
            with self.assertRaises(Failure):Grammar(e,d)
        seqs={s:[1]*i for i,s in enumerate(self.outputs,1)}
        with self.assertRaises(Failure):Grammar(seqs.get,lambda seq:self.outputs[len(seq)-1])
    def test_audit(self):
        flags=self.g.audit()
        self.assertEqual(flags["leaves"],37)
        self.assertEqual(flags["branches"],8)
        self.assertEqual(flags["uniform_child_null"],"1/2")
        self.assertEqual(flags["uniform_child_pair_distribution"],{"1/72":36})
