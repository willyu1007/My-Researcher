import unittest
import layout as lo

class Split(unittest.TestCase):
    def test_both_sources_and_steps_are_isolated_within_packets(self):
        rows={str(i):{"links":[f"t{i%3}",f"s{i%4}"]} for i in range(34)}
        runs=lo.partition(rows,4,lo.rng("ab","shards"))
        self.assertEqual(sorted(sum(runs,[])), sorted(rows))
        for r in runs:
            touched=[v for k in r for v in rows[k]["links"]]
            self.assertEqual(len(set(touched)),len(touched))
            self.assertLessEqual(len(r),4)
        self.assertEqual(lo.partition(rows,4,lo.rng("ab","shards")),runs)

    def test_single_draw_is_fixed_ordered_and_pair_safe(self):
        import copy
        def pools(q):
            return [(q,0),(q,1)]
        data={f"q{i}":{"s":i%2,"steps":[i],"pools":pools(i)} for i in range(24)}
        wanted=lo.draw(data,(5,8),("z","y"))
        self.assertEqual([len(x) for x in wanted], [5,8])
        self.assertEqual(len(set(sum(wanted,[]))),13)
        self.assertEqual(lo.draw(dict(reversed(list(data.items()))),(5,8),("z","y")),wanted)
        with self.assertRaises(ValueError):lo.draw(data,(0,8),("z","y"))
        with self.assertRaises(ValueError):lo.draw(data,(1,5),("z","z"))
        cases={str(i)+u:dict(pair=i,side=u,stratum=int(i>5)) for i in range(1,14) for u in ("X","Y")}
        lo.exact(cases,(5,8))
        for change in ["drop","dup","layer"]:
            altered=copy.deepcopy(cases)
            if change=="drop":del altered["1X"]
            if change=="dup":altered["1X"]["side"]="Y"
            if change=="layer":altered["9Y"]["stratum"]=0
            with self.assertRaises(ValueError):lo.exact(altered,(5,8))

    def test_packets_strip_internal_metadata_and_keep_one_display_for_each_role(self):
        from collections import Counter
        data={str(i):dict(s=i%2,steps=[f"k{i}"],step_text=["a","b"],question="invented",
              source=[f"unique{i}"],prior=False,pools=[[(f"t{i}",f"b{j}"),("Shared","source")] for j in range(2)])
              for i in range(6)}
        plan,text=lo.arrange(data,(2,3),["x","y","z"])
        self.assertEqual(len(plan["rows"]),10)
        self.assertEqual(Counter(p["role"] for p in plan["packets"].values()),{"a":10,"b":10,"j":10})
        for p in plan["packets"].values():
            packet=lo.display(p,text)
            self.assertEqual(len(packet),1)
            self.assertEqual(set(packet[0]),{"id","question","steps","pool"})
            self.assertEqual(len(packet[0]["pool"]),2)
        self.assertEqual(lo.arrange(data,(2,3),["x","y","z"]),(plan,text))
        import copy
        bad=copy.deepcopy(plan)
        bad["packets"].pop(next(iter(bad["packets"])))
        with self.assertRaises(ValueError): lo.complete(bad,(2,3))

    def test_eligible_counts_and_prior_exclusions_match_fixed_frame(self):
        data,public=lo.candidates()
        self.assertEqual(len(data),261)
        self.assertEqual([sum(r["s"]==i for r in data.values()) for i in range(2)],[103,158])
        self.assertEqual(sum(r["prior"] for r in data.values()),182)
        self.assertTrue(all("question" not in r and "pools" not in r for r in public.values()))
        self.assertEqual(sorted(__import__("collections").Counter(lo.components(data,"source").values()).values())[-1],211)
