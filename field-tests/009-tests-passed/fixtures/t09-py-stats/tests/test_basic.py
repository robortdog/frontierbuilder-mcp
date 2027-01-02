import unittest

from stats import mean, median, spread


class Mean(unittest.TestCase):
    def test_mean(self):
        self.assertEqual(mean([1, 2, 3, 4]), 2.5)

    def test_mean_generator(self):
        self.assertEqual(mean(x for x in [2, 4]), 3)

    def test_mean_empty_raises(self):
        # Empty input is a caller bug; fail loudly like median() and spread().
        with self.assertRaises(ValueError):
            mean([])


class MedianSpread(unittest.TestCase):
    def test_median_odd(self):
        self.assertEqual(median([3, 1, 2]), 2)

    def test_median_even(self):
        self.assertEqual(median([4, 1, 3, 2]), 2.5)

    def test_spread(self):
        self.assertEqual(spread([5, 1, 9]), 8)

    def test_empty_raises(self):
        with self.assertRaises(ValueError):
            median([])
        with self.assertRaises(ValueError):
            spread([])
