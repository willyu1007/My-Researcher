import unittest
import temporal as t

A="Ari joined North from Jan, 1990 to Dec, 1991."
B="Ari joined East from Jan, 1992 to Dec, 1993."
C="Ari joined West from Jan, 1994 to Dec, 1996."


def record(direction,bank=(A,B,C),place="East",source="Original"):
    return dict(question=f"Where was Ari {direction} {place}?",
                context=source,fact_context="\n".join(bank),answers=object())


class Temporal(unittest.TestCase):
    def test_sort_independent_order_contrast_only(self):
        d=t.inspect([record("before"),record("AFTER",(C,B,A)),record("before")])
        self.assertEqual(d["both_directions"],dict(question=1,facts=1,joint=1))
        self.assertEqual(d["strict"],1)
        self.assertEqual(d["directional_rows"],3)
        self.assertEqual(d["adjacency"]["on_side"],1)
        self.assertEqual(d["adjacency"]["total"],2)
        self.assertAlmostEqual(d["adjacency"]["expected_on_side"],2/3)
        self.assertEqual(d["sharing_none_lower"],1)
    def test_context_matters(self):
        d=t.inspect([record("before"),record("after",source="X")])
        self.assertEqual(d["both_directions"],dict(question=1,facts=1,joint=0))
        self.assertEqual(d["strict"],0)
    def test_reject(self):
        for bank,why in [((A,A,B,C),"repeated_line"),((A,B),"short"),((A,B,"???"),"date"),
                         ((A,B,C.replace("Ari","Tom")),"prefix"),
                         ((A,B,C.replace("West","East")),"anchor"),
                         ((A,B,C.replace("West","North")),"objects"),
                         ((A,B,C.replace("1994","2004")),"reversed"),
                         ((A,B,C.replace("1994","1993")),"overlap")]:
            d=t.inspect([record(k,bank) for k in ("before","after")])
            self.assertEqual(d["losses"],{why:1})
            self.assertEqual(d["strict"],0)
    def test_no_year_relaxation(self):
        bank=(A,B,C.replace("Jan, 1994","Dec, 1993"))
        d=t.inspect([record(k,bank) for k in ("before","after")])
        self.assertEqual((d["strict"],d["including_touch"]),(0,1))
    def test_endpoint(self):
        d=t.inspect([record(k,place="West") for k in ("before","after")])
        self.assertEqual(d["losses"],{"endpoint":1})
    def test_unique_direction_word_and_source(self):
        d=t.inspect([record("before and after"),record("after",source=" "),record("before",source=" ")])
        self.assertEqual(d["directional_rows"],2)
        self.assertEqual(d["both_directions"]["joint"],0)
    def test_no_double_count_disjoint(self):
        d=t.inspect([record(k,source=s) for k in ("before","after") for s in ("s1","s2")])
        self.assertEqual(d["strict"],2)
        self.assertEqual(d["sharing_none_lower"],1)
    def test_fixed_questions(self):
        d=t.inspect([record("before"),record("after",place="West")])
        self.assertEqual(d["both_directions"]["question"],0)
