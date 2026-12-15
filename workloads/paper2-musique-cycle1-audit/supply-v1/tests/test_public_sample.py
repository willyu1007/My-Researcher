from unittest import TestCase
from public_sample import draw, packets, inspect_book, remap, detect, canonical
from frames import pack


def fixtures(n=84):
    def row(i,j):
        return dict(id="private-id-"+str(i), question=("Who won in 2010?" if i<42 else "Who won?"),
                    steps=[[88,"Who won?"],[44,"From #1?"]],
                    pool=[["T",str(i) + "." + str(j)],["V","shared"+str(i)]])
    return [[row(i,0),row(i,1)] for i in range(n)]


class PacketTest(TestCase):
    def test_strata(self):
        pairs = fixtures()
        selections,counts = draw(pairs, list(range(84)))
        self.assertEqual(len(selections),80)
        self.assertEqual(counts["cue"]["N"],42)
        self.assertTrue(detect(pairs[0][0]))
        self.assertFalse(detect(pairs[80][0]))
        self.assertEqual((selections,counts), draw(pairs, list(reversed(range(84)))))

    def test_blind_roundtrip(self):
        pairs = fixtures()
        selected,_ = draw(pairs,list(range(84)))
        c = canonical(pairs, selected)
        key_log = []
        for seed in (101,102):
            book,lookup = packets(c,seed)
            self.assertEqual(len(book),16)
            self.assertNotIn("private-id-",pack(book))
            inspect_book(c,book,lookup)
            self.assertEqual(set(lookup),{v["id"] for batch in book for v in batch})
            for batch in book:
                self.assertEqual(10,len({lookup[v['id']]['k'].split('.')[0] for v in batch}))
            key_log.append(set(lookup))
            book[0][0]['steps'][0] = 'changed'
            with self.assertRaises(ValueError):
                inspect_book(c,book,lookup)
        self.assertFalse(key_log[0] & key_log[1])

    def test_position_map(self):
        r = {"id":"a","refs":[["p02","body",0,3,"toy"]]}
        self.assertEqual(remap(r, "b", {"p02":"p01"}),
                         {"id":"b","refs":[["p01","body",0,3,"toy"]]})

    def test_small_stratum(self):
        pairs = fixtures(44)
        selected,c = draw(pairs, list(range(44)))
        self.assertEqual(len(selected),42)
        self.assertEqual(c["other"]["n"],2)
