from decimal import Decimal, ROUND_HALF_UP

from .lines import CENT, invoice_subtotal

RATES = {"SG": Decimal("0.09"), "UK": Decimal("0.20"), "HK": Decimal("0")}


def tax_for(amount, country):
    """Tax on an amount, rounded half-up to the cent. Unknown country is an error."""
    rate = RATES[country]
    return (Decimal(amount) * rate).quantize(CENT, rounding=ROUND_HALF_UP)


def invoice_total(lines, country):
    sub = invoice_subtotal(lines)
    return sub + tax_for(sub, country)
