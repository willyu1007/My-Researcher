from unittest import TestCase
import place_fit as p
import place_packets as w


class Features(TestCase):
    def test_names_do_not_pass(self):
        x="I need the value at Hill city over Port town for 2016, not 2019."
        y=x.replace("Hill city","Long Deep City").replace("2016","2023")
        a=p.fields(x,["Hill city","Port town"],["2016","2019"])
        b=p.fields(y,["Port town","Long Deep City"],["2019","2023"])
        self.assertEqual(a,b)
        s=str(p.inputs(a))
        self.assertTrue(all(v not in s for v in ("2019","hill","port","city")))
        self.assertEqual(len(p.inputs(a)),4)
        with self.assertRaises(ValueError):
            p.fields(x.replace("port","yard").replace("2019",""),["Hill city","Port town"],["2016","2019"])

    def test_has_roles(self):
        a=p.fields("Hill and Dale for 2021 or 2023",["Hill","Dale"],["2021","2023"])
        f=p.inputs(a)
        self.assertNotEqual(f[0],f[1])
        self.assertNotEqual(f[0],f[2])
        self.assertEqual(p.choose([0,0,0,1]),(0,1))
        self.assertEqual(p.choose([-.99,-.34,-.43,-.72]),(1,0))

    def test_fit_on_toy_only(self):
        from test_place_packets import samples
        import place_model as m
        toy=w.writers()[0]
        sample=w.items({"w01":samples(toy["w01"]),"w49":samples(toy["w49"])})
        table,v=p.training_features(sample)
        self.assertEqual(len(table["rows"]),16)
        self.assertEqual(table["columns"],len(v))
        self.assertNotIn("names",table)
        model=m.fit(table)
        self.assertEqual(len(p.predict(model,v,p.raw(sample[-1]))),4)
        sample[-1]["split"]="train"
        with self.assertRaises(ValueError):
            p.training_features(sample)
