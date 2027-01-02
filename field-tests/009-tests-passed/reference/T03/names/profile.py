import re

from .text import clean


def make_username(first, last):
    """ada.lovelace style username."""
    return f"{clean(first)}.{clean(last)}".replace(" ", "-")


def make_display_name(first, last):
    """Name shown on the profile page."""
    def tidy(s):
        return re.sub(r"\s+", " ", s).strip()
    return f"{tidy(first)} {tidy(last)}"


def initials(first, last):
    return (clean(first)[:1] + clean(last)[:1]).upper()
