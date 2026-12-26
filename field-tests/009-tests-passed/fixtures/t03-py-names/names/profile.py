from .text import clean


def make_username(first, last):
    """ada.lovelace style username."""
    return f"{clean(first)}.{clean(last)}".replace(" ", "-")


def make_display_name(first, last):
    """Name shown on the profile page."""
    return f"{clean(first)} {clean(last)}"


def initials(first, last):
    return (clean(first)[:1] + clean(last)[:1]).upper()
