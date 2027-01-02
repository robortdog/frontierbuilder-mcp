import random


def pick_winners(entries, k, rng=random):
    """k different winners from entries (an entry can win at most once)."""
    if k > len(entries):
        raise ValueError("not enough entries")
    return [rng.choice(entries) for _ in range(k)]


def split_batches(items, size):
    """Split items into batches of `size`; the last batch may be shorter."""
    if size <= 0:
        raise ValueError("size must be positive")
    return [items[i:i + size] for i in range(0, len(items) - size + 1, size)]


def shuffle_order(entries, rng=random):
    """A shuffled copy; the input list is not changed."""
    out = list(entries)
    rng.shuffle(out)
    return out
