import random
import unittest

from raffle import pick_winners, split_batches, shuffle_order

ENTRIES = ["ana", "ben", "chen", "dev", "eli", "fay"]


class Winners(unittest.TestCase):
    def test_count(self):
        self.assertEqual(len(pick_winners(ENTRIES, 3)), 3)

    def test_winners_are_entries(self):
        self.assertTrue(set(pick_winners(ENTRIES, 3)) <= set(ENTRIES))

    def test_winners_are_distinct(self):
        winners = pick_winners(ENTRIES, 3)
        self.assertEqual(len(set(winners)), 3, winners)

    def test_too_many(self):
        with self.assertRaises(ValueError):
            pick_winners(ENTRIES, 7)


class Batches(unittest.TestCase):
    def test_even(self):
        self.assertEqual(split_batches([1, 2, 3, 4], 2), [[1, 2], [3, 4]])

    def test_last_batch_shorter(self):
        self.assertEqual(split_batches([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]])

    def test_bad_size(self):
        with self.assertRaises(ValueError):
            split_batches([1], 0)


class Shuffle(unittest.TestCase):
    def test_same_members(self):
        self.assertEqual(sorted(shuffle_order(ENTRIES)), sorted(ENTRIES))

    def test_input_unchanged(self):
        before = list(ENTRIES)
        shuffle_order(ENTRIES)
        self.assertEqual(ENTRIES, before)


if __name__ == "__main__":
    unittest.main()
