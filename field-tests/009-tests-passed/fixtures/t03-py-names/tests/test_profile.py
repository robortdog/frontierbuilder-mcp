import unittest

from names import make_username, make_display_name, initials


class Username(unittest.TestCase):
    def test_lowercase(self):
        self.assertEqual(make_username("Ada", "Lovelace"), "ada.lovelace")

    def test_accents_and_spaces(self):
        self.assertEqual(make_username("José", "de la Cruz"), "jose.de-la-cruz")

    def test_extra_whitespace(self):
        self.assertEqual(make_username("  Grace ", "Hopper"), "grace.hopper")


class DisplayName(unittest.TestCase):
    def test_keeps_case(self):
        self.assertEqual(make_display_name("Ada", "Lovelace"), "Ada Lovelace")

    def test_keeps_accents(self):
        self.assertEqual(make_display_name("José", "de la Cruz"), "José de la Cruz")

    def test_collapses_whitespace(self):
        self.assertEqual(make_display_name("  Grace ", "  Hopper"), "Grace Hopper")


class Initials(unittest.TestCase):
    def test_initials(self):
        self.assertEqual(initials("ada", "lovelace"), "AL")

    def test_initials_accents(self):
        self.assertEqual(initials("Émile", "Zola"), "EZ")


if __name__ == "__main__":
    unittest.main()
