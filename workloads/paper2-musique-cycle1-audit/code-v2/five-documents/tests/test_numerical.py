import unittest
from numerical import vectors, gram_program

class NumericalControls(unittest.TestCase):
    def test_hands_built_solution_dimension_5(self):
        data = vectors()
        self.assertEqual(data["orders"],11)
        self.assertEqual(data["comparisons"],220)
        self.assertLess(data["worst_residual"],1e-8)
        self.assertGreaterEqual(data["min_gap"],1-1e-8)

    def test_programs_use_only_opposite_label_comparisons(self):
        data = gram_program(["01234"])
        self.assertAlmostEqual(data["radius_sq"],160,delta=1e-4)
        self.assertEqual(data["comparisons"],12)
