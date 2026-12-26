import re


def clean(s):
    """Normalise a raw name: collapse whitespace."""
    return re.sub(r"\s+", " ", s).strip()
