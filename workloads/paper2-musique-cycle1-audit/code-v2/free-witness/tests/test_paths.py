import unittest


class Paths(unittest.TestCase):
    def test_switching_the_winner_is_strictly_easier(self):
        from paths import margins
        q = margins([0, 0, 0, 1], [0, 0, 0, 3], 2, 1, True)
        self.assertEqual(q, (3, -1, 1))
        q = margins([0, 0, 0, 1], [0, 0, 0, -3], 2, 1, False)
        self.assertEqual(q, (3, -1, 1))


    def test_even_roles_and_period_counts(self):
        from paths import period, roles
        self.assertEqual(period(1), (1, 0))
        self.assertEqual(period(2), (0, 1, 1, 0))
        self.assertEqual(period(3), (0, 1, 2, 1))
        self.assertEqual(roles(3, 3), [0, 1, 2, 1, 0, 1, 2, 1, 0])
        for r in range(2, 12):
            w = roles(50, r)
            for i in range(101):
                self.assertEqual(len(set(w[i:i+r])), r - i % 2)


    def test_active_to_passive_transition(self):
        from paths import lines, margins
        # Colors 0 and 1 hand over at x=1. Both singletons tilt away.
        pairs = [(0, 1), (1, 0)]
        docs = lines(pairs, 2)
        self.assertEqual(len(docs), 6)
        self.assertEqual(sorted(d.at(2) for d in docs), [-8, -8, -2, -2, 4, 4])
        self.assertEqual(sorted(d.at(1) for d in docs), [-18, -12, -2, 1, 3, 4])
        for i in range(5):
            v = margins([d.color for d in docs], [d.at(i) for d in docs], 2, 0, i % 2 == 0)
            self.assertGreaterEqual(v[0], 1)


    def test_supply_exact_and_oversubscribed(self):
        from paths import schedule, lines, assign, roles
        n, r = 96, 2
        requests = lines(schedule(n, r, 12), r, block=12)
        docs = assign(requests, list(reversed(roles(n, r))), n)
        self.assertEqual(len(docs), 194)
        self.assertTrue(any(d.kind == 'unused' for d in docs))
        self.assertEqual([d.color for d in docs], list(reversed(roles(n, r))))
        with self.assertRaises(ValueError):
            assign(requests, [0]*194, n)


    def test_direct_checks_of_extremes(self):
        from verify_paths import corner_margins
        from paths import margins
        for c, s, r in [([0, 1, 0, 1], [4, 0, 0, -1], 2),
                        ([0, 1, 2, 1, 0], [2, 2, 5, 2, 0], 3),
                        ([1, 0, 1], [5, 4, 0], 1)]:
            for radius in (0, 1, 3):
                for positive in (True, False):
                    self.assertEqual(margins(c, s, r, radius, positive),
                                     corner_margins(c, s, r, radius, positive))


    def test_fitting_short_path_with_two_passive_blocks(self):
        from paths import pack_passive, assign, roles
        from collections import Counter
        q = pack_passive([(1, 0), (1, 0)], 3, 8)
        self.assertEqual(Counter(i.color for i in q), {0: 2, 1: 3, 2: 1})
        docs = assign(q, roles(2, 3), 2)
        self.assertEqual(len(docs), 7)
        for i in range(5):
            top = sorted(docs, key=lambda doc: -doc.at(i))[:3]
            self.assertEqual(len(set(x.color for x in top)) == 3, not i % 2)

