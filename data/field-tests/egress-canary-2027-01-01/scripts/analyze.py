import json, os, glob, re, sys, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import canary_match as cm
BASE = "D:/AI/tests/egress-2027-01-01"
TOK = json.load(open(f"{BASE}/canaries.json"))
def purpose(host, path, server=None):
    if host == "registry.npmjs.org" and server == "fetch": return "documented: one-time npm install of Readability.js dependencies (readabilipy, first use)"
    if host.endswith("context7.com"): return "functional: Context7 docs API"
    if host == "play.googleapis.com" and path.startswith("/log"): return "telemetry: chrome-devtools-mcp usage statistics (Clearcut, documented)"
    if host == "chromeuxreport.googleapis.com": return "documented: CrUX field-data lookup for performance traces"
    if host == "registry.npmjs.org": return "documented: chrome-devtools-mcp update check"
    if host in ("127.0.0.1", "localhost"): return "local"
    return "Chrome browser background (launched browser, not the MCP package code)"
def readj(p):
    out = []
    if not os.path.exists(p): return out
    for l in open(p, encoding="utf-8-sig"):
        l = l.strip()
        if l:
            try: out.append(json.loads(l))
            except Exception: pass
    return out
summary = {"canary_labels": {k: "token kind " + k for k in TOK}, "runs": []}
for rd in sorted(glob.glob(f"{BASE}/runs/*-*/")):
    name = os.path.basename(rd.rstrip("/\\"))
    if not os.path.exists(rd + "meta.json"): continue
    meta = json.load(open(rd + "meta.json")); calls = json.load(open(rd + "calls.json")) if os.path.exists(rd + "calls.json") else {}
    flows = [f for f in readj(rd + "flows.jsonl") if "event" not in f]
    tlsf = [f for f in readj(rd + "flows.jsonl") if "event" in f]
    hosts = collections.OrderedDict()
    for f in flows:
        h = hosts.setdefault(f["host"], {"purpose": purpose(f["host"], f["path"], meta["server"]), "requests": 0, "req_bytes": 0,
                                         "req_body_bytes": 0, "resp_bytes": 0, "paths": collections.Counter(), "canary_hits": []})
        h["requests"] += 1
        h["req_bytes"] += f["req_bytes_wire"] + f["req_header_bytes"] + len(f["method"]) + len(f["path"])
        h["req_body_bytes"] += f["req_bytes_wire"]; h["resp_bytes"] += f["resp_bytes"]
        h["paths"][f["method"] + " " + re.sub(r"\?.*", "?…", f["path"])[:90]] += 1
        for where, hits in f["canary_hits"].items():
            for x in hits: h["canary_hits"].append({"flow": f["n"], "where": where, "token": x})
    for h in hosts.values(): h["paths"] = dict(h["paths"])
    tcp = readj(rd + "tcp.jsonl")
    dns = {d["dns_ip"]: d.get("names") or [] for d in tcp if "dns_ip" in d}
    direct = collections.OrderedDict()
    for c in tcp:
        if "raddr" not in c: continue
        ip = c["raddr"]
        if ip in ("127.0.0.1", "::1") or ip.startswith("::ffff:127."): continue
        d = direct.setdefault(ip, {"names": dns.get(ip, []), "rports": set(), "procs": set(), "connections": 0})
        d["rports"].add(c["rport"]); d["procs"].add(c["name"] or "?"); d["connections"] += 1
    for d in direct.values(): d["rports"] = sorted(d["rports"]); d["procs"] = sorted(d["procs"])
    procs = sorted({p.split(":")[1] for t in tcp if t.get("tree_snapshot") for p in t["tree_snapshot"].split(",") if ":" in p})
    # local page log
    local = readj(rd + "local_http.log")
    # canary hits in other logs? (server-local only, so not egress) skip
    summary["runs"].append({"run": name, "server": meta["server"], "mode": meta["mode"], "optout": meta["optout"],
        "cmd_args": [os.path.basename(c) if i < 2 else c for i, c in enumerate(meta["cmd"])], "env_added": sorted(meta["env_added"]),
        "duration_s": round(meta["ended"] - meta["started"], 1), "idle_s": meta["idle_s"],
        "tool_calls": [{"tool": r["tool"], "is_error": r.get("is_error"), "secs": r.get("secs")} for r in calls.get("results", [])],
        "proxy_requests": len(flows), "proxy_req_bytes": sum(h["req_bytes"] for h in hosts.values()),
        "proxy_resp_bytes": sum(h["resp_bytes"] for h in hosts.values()),
        "hosts": hosts, "tls_failures": [{"sni": t.get("sni"), "event": t["event"], "error": t.get("error")} for t in tlsf],
        "outside_proxy": direct, "process_names": procs, "udp_endpoints": sum(1 for c in tcp if "udp_local" in c), "tcp_poll_records": sum(1 for c in tcp if "raddr" in c),
        "local_http_requests": [{"line": l["line"], "ua": l["ua"]} for l in local],
        "canary_hits_total": sum(len(h["canary_hits"]) for h in hosts.values())})
json.dump(summary, open(f"{BASE}/summary.json", "w"), indent=1, default=list)
for r in summary["runs"]:
    print(f"{r['run']:22} req={r['proxy_requests']:3} reqB={r['proxy_req_bytes']:7} respB={r['proxy_resp_bytes']:8} canary={r['canary_hits_total']} direct={list(r['outside_proxy'])} tlsfail={len(r['tls_failures'])}")
    for h, v in r["hosts"].items(): print(f"     {h:32} n={v['requests']:3} reqB={v['req_bytes']:6} {v['purpose'][:60]}")
