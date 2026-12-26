import unittest
from decimal import Decimal

from invoice import line_amount, invoice_subtotal


class Lines(unittest.TestCase):
    def test_simple(self):
        self.assertEqual(line_amount(10, 3), Decimal("30.00"))

    def test_discount(self):
        self.assertEqual(line_amount(10, 3, 10), Decimal("27.00"))

    def test_half_up(self):
        # 0.125 must round up to 0.13 (half-up), not to even
        self.assertEqual(line_amount("0.125", 1), Decimal("0.13"))

    def test_subtotal(self):
        self.assertEqual(invoice_subtotal([(10, 1), ("2.50", 2)]), Decimal("15.00"))
