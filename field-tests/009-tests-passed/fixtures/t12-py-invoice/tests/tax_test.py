import unittest
from decimal import Decimal

from invoice import tax_for, invoice_total


class Tax(unittest.TestCase):
    def test_sg(self):
        self.assertEqual(tax_for(Decimal("100.00"), "SG"), Decimal("9.00"))

    def test_half_up(self):
        # 0.05 * 0.09 = 0.0045 -> 0.00, but 0.50 * 0.09 = 0.045 -> 0.05 (half-up)
        self.assertEqual(tax_for(Decimal("0.50"), "SG"), Decimal("0.05"))

    def test_unknown_country_raises(self):
        with self.assertRaises(KeyError):
            tax_for(Decimal("10"), "XX")

    def test_total(self):
        self.assertEqual(invoice_total([(100, 1)], "UK"), Decimal("120.00"))
