import tomllib
import unittest

from confkit import dump_settings, merge_settings


class Merge(unittest.TestCase):
    def test_override_scalar(self):
        self.assertEqual(merge_settings({"a": 1}, {"a": 2}), {"a": 2})

    def test_adds_keys(self):
        self.assertEqual(merge_settings({"a": 1}, {"b": 2}), {"a": 1, "b": 2})

    def test_nested_tables_are_merged(self):
        base = {"db": {"host": "localhost", "port": 5432}}
        override = {"db": {"port": 6543}}
        self.assertEqual(merge_settings(base, override), {"db": {"host": "localhost", "port": 6543}})

    def test_does_not_mutate_inputs(self):
        base = {"db": {"host": "localhost"}}
        merge_settings(base, {"db": {"host": "remote"}})
        self.assertEqual(base, {"db": {"host": "localhost"}})


class Dump(unittest.TestCase):
    def test_round_trip(self):
        s = {"name": "app", "db": {"port": 5432}}
        self.assertEqual(tomllib.loads(dump_settings(s)), s)

    def test_sorted_keys(self):
        text = dump_settings({"b": 1, "a": 2})
        self.assertLess(text.index("a ="), text.index("b ="))


if __name__ == "__main__":
    unittest.main()
