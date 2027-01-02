import copy

import tomli_w


def merge_settings(base, override):
    """Merge two settings dicts. Nested tables are merged, not replaced."""
    out = copy.deepcopy(base)
    for key, value in override.items():
        if isinstance(value, dict) and isinstance(out.get(key), dict):
            out[key] = merge_settings(out[key], value)
        else:
            out[key] = copy.deepcopy(value)
    return out


def dump_settings(settings):
    """TOML text for a settings dict, with keys sorted at every level."""
    def sort(d):
        return {k: sort(v) if isinstance(v, dict) else v for k, v in sorted(d.items())}

    return tomli_w.dumps(sort(settings))
