import base64, json, os, zlib
def load(path):
    return json.load(open(path))
def variants(tok):
    core = tok[len("CNRY"):]
    hexpart = core.lstrip("ABCDEFGHIJKLMNOPQRSTUVWXYZ")
    out = {"raw": hexpart.encode(), "raw_lower": hexpart.lower().encode()}
    b = tok.encode()
    for pre in range(3):
        for name, f in (("b64", base64.b64encode), ("b64url", base64.urlsafe_b64encode)):
            enc = f(b"x" * pre + b)
            # drop chars that depend on neighbours
            s = enc[(pre * 4 + 2) // 3 + 1:-3]
            if len(s) >= 16:
                out[f"{name}_{pre}"] = s
    out["hex"] = b.hex().encode()
    out["utf16le"] = tok.encode("utf-16-le")
    return out
def decompress_all(data):
    outs = [data]
    for fn in (lambda d: zlib.decompress(d, 47), lambda d: zlib.decompress(d, -15)):
        try: outs.append(fn(data))
        except Exception: pass
    return outs
def find(tokens, blob):
    hits = []
    if not blob: return hits
    blobs = decompress_all(blob)
    for name, tok in tokens.items():
        for vname, v in variants(tok).items():
            if any(v in b for b in blobs):
                hits.append(f"{name}:{vname}"); break
    return hits
