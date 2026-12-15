from unittest import TestCase
from order_cuts import orbit_test, double, concatenate, size, free_break
from order_credit import unrestricted, canonical_words, shape


class TestRecognition(TestCase):
    def test_counts(self):
        self.assertEqual(size([2,2,1,1,0]),30)
        self.assertEqual(concatenate([[0,2],[1,2],[0,3]],[1,0,2]),[1,2,0,3])

    def test_permutation_layers(self):
        for C in canonical_words(3,2):
            b=[2,min(4,shape(C)[2])]
            exact=unrestricted(C,b)
            self.assertEqual(orbit_test(C,b),exact)
            self.assertEqual(double(C),exact)
        self.assertTrue(double([[0,1],[1,0],[1,0],[0,1]]))
        self.assertFalse(double([[0,1],[2,3],[4,1],[5,3]]))

    def test_no_nested_free(self):
        self.assertTrue(free_break())
