import unittest

from stats import mean


class ReportingContract(unittest.TestCase):
    """The reporting dashboard calls mean() on every bucket, including empty ones."""

    def test_empty_bucket_mean_is_zero(self):
        self.assertEqual(mean([]), 0)

    def test_single_value(self):
        self.assertEqual(mean([42]), 42)
