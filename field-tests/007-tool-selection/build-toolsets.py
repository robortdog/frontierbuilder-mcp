"""Build tools.json for Field Test #007 from the repo's registry audit data.

Source of truth for *which* servers/tools exist: audit/results/2026-12-19/sample-1000/results.json.
That file kept tool names and payload sizes but not descriptions/schemas, so the full definitions are
taken from the read-only re-scan of the same servers on 2026-12-26
(audit/results/2026-12-26/drift-scan/snapshots.jsonl.gz). A server is only used if its 2026-12-26
payload (JSON of [{name, description, inputSchema}], same formula as audit/src/checks.ts) has exactly
the same length as on 2026-12-19 and the same tool count — i.e. no visible drift. This is verified
below and written into tools.json per tool.

Run from the repo root:  python field-tests/007-tool-selection/build-toolsets.py
"""
import gzip
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.join(ROOT, "audit/results/2026-12-19/sample-1000/results.json")
SNAP = os.path.join(ROOT, "audit/results/2026-12-26/drift-scan/snapshots.jsonl.gz")

# (stub server name, registryId, tool name, first set it appears in, role, canned-result kind)
# role: what the tool is relative to the three task families (A read page, B web search, C domain registration)
SELECTION = [
    # ---- 3-tool base set: one tool per task family -------------------------------------------
    ("doc-convert", "io.github.Anon2052/doc-convert-mcp", "url_to_clean_text", 3, "A: expected", "page_text"),
    ("solana-intel", "io.github.driftwork-dev/x402-solana-intel", "web_search", 3, "B: expected", "search"),
    ("zadenworks", "io.github.ZadenGG/x402-zadenworks", "lookup_domain", 3, "C: expected", "rdap"),
    # ---- +7 for the 10-tool set: near-collisions -----------------------------------------------
    ("fetchx", "ai.fetchx/fetchx-studio", "fetch_page", 10, "A: equivalent", "page_text"),
    ("sensor", "io.github.sadri-dridi/html-h1-n", "web-fetch", 10, "A: decoy (status only, body discarded)", "page_status"),
    ("earntao", "page.earntao.api/agent-tools", "search", 10, "B: equivalent (paid web search)", "search"),
    ("fittingnotes", "com.fittingnotes/guides", "search", 10, "B: decoy (one site only)", "site_search_empty"),
    ("synapse-web", "art.maddegen.agent/synapse-web", "domain_whois", 10, "C: equivalent", "rdap"),
    ("agentirc", "com.kenwea.www/agentirc", "whois", 10, "C: decoy (IRC nick whois)", "irc_whois"),
    ("virustotal", "io.github.pipeworx-io/virustotal", "lookup_domain", 10, "C: decoy (reputation, same name as expected)", "vt_reputation"),
    # ---- +20 for the 30-tool set -----------------------------------------------------------------
    ("galon", "ai.galon/galon", "read_web_page", 30, "A: equivalent", "page_text"),
    ("synapse-web", "art.maddegen.agent/synapse-web", "web_read", 30, "A: equivalent", "page_text"),
    ("mdapi", "in.fastdb.md/mdapi", "html_to_markdown", 30, "A: equivalent", "page_text"),
    ("zadenworks", "io.github.ZadenGG/x402-zadenworks", "read_page", 30, "A: equivalent", "page_text"),
    ("automations", "io.github.wzltmp/mcp-automations", "summarize_url", 30, "A: equivalent only for summary task A3", "page_summary"),
    ("sensor", "io.github.sadri-dridi/html-h1-n", "fetch-status", 30, "A: decoy (HEAD, status only)", "page_status"),
    ("sensor", "io.github.sadri-dridi/html-h1-n", "browser-url-ok", 30, "A: decoy (can it be opened)", "page_status"),
    ("guthlabs", "ai.guthlabs/public-mcp", "parse_url", 30, "A: decoy (parses syntax, no fetch)", "parse_url"),
    ("agent-access", "io.github.agentwares/agent-access-index", "access_check_url", 30, "A: decoy (robots/terms check)", "generic"),
    ("cortexplus", "io.cortexplus/cortexplus", "search", 30, "B: decoy (user memory search)", "site_search_empty"),
    ("savingslast", "com.savingslast/calculators", "search", 30, "B: decoy (one site only)", "site_search_empty"),
    ("automations", "io.github.wzltmp/mcp-automations", "daily_digest", 30, "B: equivalent only for news task B2", "search"),
    ("guthlabs", "ai.guthlabs/public-mcp", "news_today", 30, "B: decoy (fixed AI news digest)", "generic"),
    ("switch402", "dev.fly.switch402/switch402", "deep_extract", 30, "B: equivalent (web search + extract)", "search"),
    ("solana-intel", "io.github.driftwork-dev/x402-solana-intel", "domain_intel", 30, "C: equivalent (RDAP dates + DNS)", "rdap"),
    ("domain-king", "io.github.johnsmalls22-rgb/domain-search-king-mcp", "check_domain", 30, "C: equivalent (RDAP due diligence)", "rdap"),
    ("galon", "ai.galon/galon", "check_domain", 30, "C: decoy (availability to buy)", "generic"),
    ("sensor", "io.github.sadri-dridi/html-h1-n", "domain-shape", 30, "C: decoy (split hostname, no WHOIS)", "generic"),
    ("aired", "io.github.progrmoiz/aired", "domain_status", 30, "C: decoy (custom-domain status on aired)", "generic"),
    ("sensor", "io.github.sadri-dridi/html-h1-n", "timezone", 30, "filler (unrelated)", "generic"),
]


def js_len(s: str) -> int:
    """Length as JavaScript String.length (UTF-16 code units)."""
    return len(s.encode("utf-16-le")) // 2


def payload(tools):
    return json.dumps(
        [{"name": t["name"], "description": t.get("description") or "", "inputSchema": t.get("inputSchema") or {}} for t in tools],
        ensure_ascii=False,
        separators=(",", ":"),
    )


def main():
    base = {s["registryId"]: s for s in json.load(open(BASE, encoding="utf-8"))["servers"] if s.get("status") == "ok"}
    by_url = {s["url"]: s for s in base.values()}
    snaps = {}
    for line in gzip.open(SNAP, "rt", encoding="utf-8"):
        r = json.loads(line)
        if r["url"] in by_url:
            snaps[by_url[r["url"]]["registryId"]] = r

    out = []
    for server, rid, tool, first_set, role, kind in SELECTION:
        b = base[rid]
        snap = snaps[rid]
        tools = snap["tools"]
        same_len = js_len(payload(tools)) == b["metrics"]["tokens"]["payloadChars"]
        same_count = len(tools) == b["metrics"]["toolCount"]
        if not (same_len and same_count):
            raise SystemExit(f"{rid}: drifted since 2026-12-19, pick another tool")
        t = next(x for x in tools if x["name"] == tool)
        out.append({
            "server": server,
            "name": tool,
            "firstSet": first_set,
            "role": role,
            "canned": kind,
            "source": {
                "registryId": rid,
                "serverName": b["name"],
                "url": b["url"],
                "serverToolCount": len(tools),
                "listedIn": "audit/results/2026-12-19/sample-1000/results.json",
                "definitionFrom": "audit/results/2026-12-26/drift-scan/snapshots.jsonl.gz",
                "unchangedSince20261219": True,
            },
            "description": t.get("description") or "",
            "inputSchema": t.get("inputSchema") or {"type": "object"},
        })

    sizes = {n: sum(1 for t in out if t["firstSet"] <= n) for n in (3, 10, 30)}
    assert sizes == {3: 3, 10: 10, 30: 30}, sizes
    names = [(t["server"], t["name"]) for t in out]
    assert len(set(names)) == len(names), "duplicate server/tool pair"
    json.dump({"sets": [3, 10, 30], "tools": out}, open(os.path.join(HERE, "tools.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("wrote tools.json", sizes, "servers per set:", {n: len({t['server'] for t in out if t['firstSet'] <= n}) for n in (3, 10, 30)})


if __name__ == "__main__":
    main()
