import unittest

from locked import sources


class Sources(unittest.TestCase):
    def test_old_arms_remain_blind_and_complete(self):
        data, links, packets = sources()
        self.assertEqual(len(data), 48)
        self.assertEqual({p: len(ids) for p, ids in packets.items()},
                         dict(cedar=24, maple=24, birch=24, elm=24))
        self.assertEqual(packets["cedar"], packets["maple"])
        self.assertEqual(packets["birch"], packets["elm"])
        self.assertFalse(packets["cedar"] & packets["elm"])
        for ids in packets.values():
            self.assertEqual({links[i]["pair"] for i in ids}, set(range(1,25)))
        self.assertTrue(all(set(row) == {"id","question","steps","pool"} for row in data.values()))
