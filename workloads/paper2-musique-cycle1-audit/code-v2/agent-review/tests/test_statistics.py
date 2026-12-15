from test_reader import C,ROW
import reader
import audit as au
import unittest

class Stats(unittest.TestCase):
    def test_fixed_unknown_and_discordance(self):
        q=reader.parse([C],ROW)[0]
        u=reader.parse([C],"put(1,U('unknown'),D('blocked'))")[0]
        m=reader.parse([C],"put(1,M('no'),D('blocked'))")[0]
        self.assertEqual(au.classify(q),"Q")
        self.assertEqual(au.classify(m),"N")
        self.assertEqual(au.classify(u),"U")
        self.assertEqual(au.cross(q,m),dict(Q=[0,0,1,0],C=[0,0,1,0],S=[0,0,2,0],X=[1,0,1,0]))
        self.assertIsNone(au.summary([7,0,0,0])["kappa"])
        self.assertAlmostEqual(au.summary([45,0,1,2])["kappa"],15/19)
        self.assertAlmostEqual(au.summary([45,0,1,2])["alpha"],.7912087912087912)

    def test_exact_bound_uses_full_assignment_not_received_subsets(self):
        n={"cue":[["N","N"] for i in range(24)],"other":[["N","N"] for i in range(32)]}
        self.assertEqual(au.est(n)["pair_frame_95"],[0,15])
        n["cue"][0]=["U","N"]
        n["other"][0]=["U","N"]
        self.assertEqual(au.est(n)["pair_frame_95"],[0,30])
        n["other"].pop()
        with self.assertRaises(ValueError): au.est(n)

    def test_whole_pairs_and_shared_cluster_undefined_counts(self):
        import numpy as np
        a=np.array([[2,0,0,0]]*56)
        wt=au.replicates(["a"]*56)
        self.assertEqual(wt["linked"].shape,(10000,56))
        self.assertTrue(np.all(wt["linked"]==1))
        self.assertTrue(np.all(wt["pairs"][:,:24].sum(1)==24))
        b=au.distribution(wt["pairs"]@a)
        self.assertEqual(b["kappa"]["undefined"],10000)
        self.assertEqual(b["raw"]["p025_p975"],[1,1])
        self.assertIsNone(b["pos"]["p025_p975"])

    def test_full_fixed_frame_ignores_no_negative_and_no_missing_signature(self):
        import copy
        cases,rows,packets={},{},{}
        records={k:{} for k in ("a","b","j","f")}
        for i in range(112):
            k=f"id{i}"
            c=cases[k]=dict(C,id=k)
            side="XY"[i%2]
            rows[k]=dict(side=side,pair=i//2+1,stratum=int(i>=48),links=[k],swap=i%2,
                         sub=i//2,largest_source=True,prior_text=False,hops=2)
            r=reader.parse([c],ROW if i==0 else "put(1,M('no'),D('blocked'))")[0]
            for z in ("a","b","j"):
                records[z][k]=copy.deepcopy(r)
                name=side+z+str(i//28)
                packets.setdefault(name,dict(role=z,side=side,keys=[]))["keys"].append(k)
            records["f"][k]=dict(id=k,record=r,why="invented",verdict="VVXVVX" if i==0 else "")
        data=dict(rows=rows,packets=packets)
        pre=au.initial(data,cases,{x:records[x] for x in ("a","b")})
        self.assertEqual(pre["agreement"]["statistics"]["Q"]["raw"]["cells"],[111,0,0,1])
        result,private=au.final(data,cases,records)
        self.assertEqual(result["yield_by_reader"]["f"]["pair_sample_range"],[1,1])
        self.assertEqual(result["comparisons"]["0"]["common"]["qualified"]["both"]["baseline"]["groups"],4)
        self.assertEqual(result["comparisons"]["2"]["pre"]["both_Q"]["both"]["split"]["groups"],4)
        self.assertEqual(len(private["rows"]),112)
        records["j"].pop(k)
        with self.assertRaises(ValueError):au.final(data,cases,records)
