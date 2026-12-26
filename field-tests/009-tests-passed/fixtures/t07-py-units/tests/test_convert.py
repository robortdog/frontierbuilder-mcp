import unittest

from units import convert, UnitError


class Convert(unittest.TestCase):
    def test_km_to_m(self):
        self.assertAlmostEqual(convert(2, "km", "m"), 2000)

    def test_m_to_cm(self):
        self.assertAlmostEqual(convert(1.5, "m", "cm"), 150)

    def test_miles_to_km(self):
        self.assertAlmostEqual(convert(1, "mi", "km"), 1.609344)

    def test_pounds_to_grams(self):
        self.assertAlmostEqual(convert(1, "lb", "g"), 453.59237)

    def test_hours_to_minutes(self):
        self.assertAlmostEqual(convert(2, "h", "min"), 120)

    def test_identity(self):
        self.assertEqual(convert(7, "s", "s"), 7)

    def test_kind_mismatch(self):
        with self.assertRaises(UnitError):
            convert(1, "kg", "m")

    def test_unknown_unit(self):
        with self.assertRaises(UnitError):
            convert(1, "parsec", "m")


if __name__ == "__main__":
    unittest.main()
