from ._tables import FACTORS


class UnitError(ValueError):
    pass


def convert(value, src, dst):
    """Convert value from unit src to unit dst (same kind only)."""
    try:
        kind_a, fa = FACTORS[src]
        kind_b, fb = FACTORS[dst]
    except KeyError as e:
        raise UnitError(f"unknown unit: {e.args[0]}") from None
    if kind_a != kind_b:
        raise UnitError(f"cannot convert {kind_a} to {kind_b}")
    return value * fb / fa
