import re
import unicodedata


def clean(s):
    """Normalise a raw name: strip accents, collapse whitespace, lowercase."""
    s = unicodedata.normalize("NFKD", s)
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = re.sub(r"\s+", " ", s).strip()
    return s.lower()
