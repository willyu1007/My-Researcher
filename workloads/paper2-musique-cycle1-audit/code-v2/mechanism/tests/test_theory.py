import unittest


class Graph(unittest.TestCase):
    def test_path_components_translate_without_spurious_avoidance(self):
        import graph_audit as g
        # G2 is one edge. The two independent choices are both avoiding assignments.
        basic=g.check_graph([(0,1)],[(0,1)])
        self.assertEqual(basic["checked"],4)
        self.assertEqual(basic["avoid"],2)
        self.assertEqual(basic["independent"],2)
        self.assertEqual(g.check_graph([(0,1,2)],[(0,1,2)])["avoid"],4)
        # Distinct two-block runs are non-overlapping.
        w=g.check_graph([(0,1,2),(3,4,5)],[(0,3),(1,4),(2,5)])
        self.assertEqual(w["double"],2)
        with self.assertRaises(ValueError):
            g.check_graph([(0,1,2,3)],[(0,1),(2,3)])
        with self.assertRaises(ValueError):
            g.check_graph([(0,1),(2,3)],[(0,1),(1,2)])

    def test_unique_labeled_component_families(self):
        import graph_audit as g
        self.assertEqual(len(list(g.partitions(range(3),"path"))),7)
        self.assertEqual(len(list(g.partitions(range(6),"clique"))),25)
        self.assertEqual(len(list(g.partitions(range(4),"path"))),22)
        self.assertEqual(g.check_graph([(0,1,2),(3,4,5)],[(0,2),(3,5),(1,4)])["avoid"],0)

    def test_continuous_bridge_matches_every_boolean_assignment(self):
        import graph_audit as g
        for cliques,sat in [([(0,2),(3,5),(1,4)],False), ([(0,3),(1,4),(2,5)],True)]:
            for regime in (0,1):
                x=g.lift([(0,1,2),(3,4,5)],cliques,regime)
                self.assertEqual(x["assignments"],64)
                self.assertEqual(bool(x["avoiders"]),sat)
                self.assertGreater(x["points"],x["sites"])
                self.assertGreater(x["threshold_equalities"],0)
                self.assertGreater(x["anchored"],0)
                self.assertGreater(x["unanchored"],x["anchored"])

    def test_small_graph_coverage(self):
        import graph_audit as g
        d=g.suite(3,max_continuous=2)
        self.assertEqual(d["graphs"]["graphs"],9)
        self.assertEqual(d["graphs"]["checked"],8+56)
        self.assertEqual(d["lifts"]["1"]["instances"],2)
        self.assertEqual(d["lifts"]["0"]["assignments"],8)
