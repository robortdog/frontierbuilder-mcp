import json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import canary_match as cm
from mitmproxy import http
TOK = cm.load(os.environ["CANARY_FILE"])
OUT = open(os.environ["FLOW_JSONL"], "a", encoding="utf-8")
BODYDIR = os.environ["FLOW_BODYDIR"]
os.makedirs(BODYDIR, exist_ok=True)
N = [0]
def _w(rec):
    OUT.write(json.dumps(rec) + "\n"); OUT.flush()
def response(flow: http.HTTPFlow):
    _rec(flow, None)
def error(flow: http.HTTPFlow):
    _rec(flow, str(flow.error))
def _rec(flow, err):
    N[0] += 1
    rq = flow.request
    raw = rq.raw_content or b""
    try: dec = rq.get_content(strict=False) or b""
    except Exception: dec = raw
    hdr_blob = "\n".join(f"{k}: {v}" for k, v in rq.headers.items(multi=True)).encode()
    hits = {"url": cm.find(TOK, rq.url.encode()), "headers": cm.find(TOK, hdr_blob),
            "body": sorted(set(cm.find(TOK, raw) + cm.find(TOK, dec)))}
    bodyfile = None
    if dec:
        bodyfile = os.path.join(BODYDIR, f"{N[0]:04d}.req.bin")
        open(bodyfile, "wb").write(dec[:1_000_000])
    resp = flow.response
    _w({"n": N[0], "t": time.time(), "method": rq.method, "scheme": rq.scheme, "host": rq.pretty_host,
        "port": rq.port, "path": rq.path[:2000], "http_version": rq.http_version,
        "req_headers": [[k, v] for k, v in rq.headers.items(multi=True)],
        "req_bytes_wire": len(raw), "req_bytes_decoded": len(dec),
        "req_header_bytes": len(hdr_blob),
        "status": resp.status_code if resp else None,
        "resp_bytes": len(resp.raw_content or b"") if resp else 0,
        "resp_ctype": resp.headers.get("content-type") if resp else None,
        "error": err, "canary_hits": hits, "body_file": bodyfile})
def tls_failed_client(data):
    _w({"event": "tls_failed_client", "t": time.time(), "sni": data.conn.sni, "error": str(data.conn.error)})
def tls_failed_server(data):
    _w({"event": "tls_failed_server", "t": time.time(), "sni": data.conn.sni, "error": str(data.conn.error)})
