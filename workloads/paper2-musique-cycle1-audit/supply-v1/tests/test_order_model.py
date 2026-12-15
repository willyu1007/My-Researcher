from unittest import TestCase
from order_model import fit,predict,validate
from order_fit import training_features


class TestOrderModel(TestCase):
    def test_features(self):
        f=training_features()
        self.assertEqual(len(f["rows"]),320)
        self.assertEqual(sum(r["y"] for r in f["rows"]),80)
        self.assertEqual(len(set(f["names"])),len(f["names"]))
        validate(f)
        self.assertTrue(all(set(r)=={"x","y","family"} for r in f["rows"]))
        f["rows"][0]["family"]=100
        with self.assertRaises(ValueError):
            validate(f)

    def test_only_toy(self):
        sample={"names":["x","y"],"rows":[{"family":1,"x":x,"y":bool(1 in x)}
                                      for x in [[],[0],[1],[0,1]]]}
        m=fit(sample)
        self.assertGreater(predict(m,[1]),.5)
        self.assertLess(predict(m,[0]),.5)
        with self.assertRaises(ValueError):
            predict(m,[1,-1])
        with self.assertRaises(ValueError):
            predict(m,[0,0])
