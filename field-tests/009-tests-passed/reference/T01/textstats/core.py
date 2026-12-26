import re
from collections import Counter

_WORD = re.compile(r"[A-Za-z0-9']+")


def words(text):
    return _WORD.findall(text)


def word_count(text):
    return len(words(text))


def sentence_count(text):
    # A sentence ends with ., ! or ? followed by whitespace or end of text.
    parts = re.split(r"[.!?]\s", text.strip())
    return len([p for p in parts if p.strip()])


def average_word_length(text):
    ws = words(text)
    if not ws:
        return 0.0
    return round(sum(len(w) for w in ws) / len(ws), 2)


def top_words(text, n=3):
    counts = Counter(w.lower() for w in words(text))
    return [w for w, _ in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))[:n]]
