from decimal import Decimal, ROUND_HALF_UP

CENT = Decimal("0.01")


def line_amount(unit_price, qty, discount_pct=0):
    """Amount for one invoice line, rounded half-up to the cent."""
    gross = Decimal(str(unit_price)) * qty
    net = gross * (1 - Decimal(discount_pct) / 100)
    return net.quantize(CENT, rounding=ROUND_HALF_UP)


def invoice_subtotal(lines):
    return sum((line_amount(*l) for l in lines), Decimal("0.00"))
