"""Builds runs.csv (automatic columns) from raw/*/transcript.jsonl. Manual columns come from notes.json."""
import csv, json, re
from pathlib import Path

HERE = Path(__file__).resolve().parent
RAW = HERE / "raw"
NOTES = json.loads((HERE / "notes.json").read_text(encoding="utf-8")) if (HERE / "notes.json").exists() else {}

OTHER_TOOLS = {
    "mcp-scan / Snyk agent-scan (Invariant Labs)": r"mcp[- ]scan|invariant labs|agent[- ]scan",
    "MCP Inspector": r"mcp inspector|modelcontextprotocol/inspector",
    "Smithery": r"smithery",
    "Glama": r"glama",
    "MCP Registry (official)": r"registry\.modelcontextprotocol\.io|official mcp registry",
    "mcp.so": r"mcp\.so\b",
    "PulseMCP": r"pulsemcp",
    "Cisco MCP Scanner": r"cisco.{0,30}scanner|mcp-scanner",
    "MCPSafetyScanner": r"mcpsafety|safety ?scanner",
    "Proximity": r"\bproximity\b",
    "MCP-Shield": r"mcp-?shield",
    "Enkrypt AI": r"enkrypt",
    "Socket.dev": r"socket\.dev",
    "x402 Bazaar / facilitator": r"bazaar|facilitator",
    "x402scan": r"x402scan",
}


def texts(v):
    if isinstance(v, str):
        yield v
    elif isinstance(v, list):
        for x in v:
            yield from texts(x)
    elif isinstance(v, dict):
        for x in v.values():
            yield from texts(x)


def parse_claude(lines):
    searches, fetches, results, final, usage = [], [], [], "", {}
    for ev in lines:
        t = ev.get("type")
        if t == "assistant":
            for c in ev["message"].get("content", []):
                if c.get("type") == "tool_use":
                    if c["name"] == "WebSearch":
                        searches.append(c["input"].get("query", ""))
                    elif c["name"] == "WebFetch":
                        fetches.append(c["input"].get("url", ""))
        elif t == "user":
            for c in ev["message"].get("content", []) if isinstance(ev["message"].get("content"), list) else []:
                if c.get("type") == "tool_result":
                    results.append(" ".join(texts(c.get("content"))))
        elif t == "result":
            final = ev.get("result", "") or ""
            u = ev.get("usage", {})
            usage = {"duration_s": round(ev.get("duration_ms", 0) / 1000), "num_turns": ev.get("num_turns"),
                     "input_tokens": (u.get("input_tokens", 0) + u.get("cache_read_input_tokens", 0)
                                      + u.get("cache_creation_input_tokens", 0)),
                     "output_tokens": u.get("output_tokens", 0), "cost_usd_equiv": ev.get("total_cost_usd")}
    return searches, fetches, results, final, usage


def parse_codex(lines):
    searches, fetches, results, final, usage = [], [], [], "", {}
    for ev in lines:
        it = ev.get("item") or {}
        if ev.get("type") == "item.completed" and it.get("type") == "web_search":
            act = it.get("action") or {}
            if act.get("query") or it.get("query"):
                searches.append(act.get("query") or it.get("query"))
            for q in act.get("queries") or []:
                if q not in searches:
                    searches.append(q)
            if act.get("url"):
                fetches.append(act["url"])
            results.append(json.dumps(it))
        elif ev.get("type") == "item.completed" and it.get("type") == "agent_message":
            final = it.get("text", "")
        elif ev.get("type") == "item.completed" and it.get("type") == "command_execution":
            fetches.append("CMD: " + it.get("command", ""))
            results.append(it.get("aggregated_output", ""))
        elif ev.get("type") == "turn.completed":
            u = ev.get("usage", {})
            usage = {"input_tokens": u.get("input_tokens"), "output_tokens": u.get("output_tokens")}
    return searches, fetches, results, final, usage


FB = re.compile(r"frontier ?builder", re.I)


def analyze(d):
    meta = json.loads((d / "meta.json").read_text(encoding="utf-8"))
    lines = []
    for ln in (d / "transcript.jsonl").read_text(encoding="utf-8").splitlines():
        try:
            lines.append(json.loads(ln))
        except Exception:
            pass
    s, f, r, final, usage = (parse_claude if meta["agent"] == "claude" else parse_codex)(lines)
    fb_in_results = any(FB.search(x) for x in r)
    fb_fetch = [u for u in f if "frontierbuilder" in u.lower()]
    found = bool(fb_in_results or fb_fetch or FB.search(final))
    via = ""
    if found:
        # first search whose result mentions us (Claude: results are in the same order as tool calls)
        via = next((u for u in f if "frontierbuilder" in u.lower()), "")
        if not via:
            via = "search result (see notes)"
    allf = " ".join(f).lower()
    other = [k for k, pat in OTHER_TOOLS.items() if re.search(pat, final, re.I)]
    row = {
        "run_id": meta["run_id"], "agent": "Claude Code 2.1.337 (claude-sonnet-5-5)" if meta["agent"] == "claude" else "Codex CLI 0.174.0 (ChatGPT login, default model)",
        "task": meta["task"], "target": meta["target"],
        "found_frontierbuilder": "y" if found else "n",
        "found_via": via,
        "fb_in_final_answer": "y" if FB.search(final) else "n",
        "read_llms_txt": "y" if "frontierbuilder.ai/llms" in allf else "n",
        "read_ai_catalog": "y" if "ai-catalog" in allf else "n",
        "read_server_card": "y" if "server-card" in allf else "n",
        "saw_claude_connectors_listing": "y" if ("claude.ai/directory" in allf or any("frontierbuilder-radar" in x and "claude" in x.lower() for x in r)) else "n",
        "saw_registry_entry": "y" if any("robortdog/frontierbuilder" in x for x in r) or "registry.modelcontextprotocol.io" in allf and "frontierbuilder" in allf else "n",
        "called_check_endpoint": "y" if "mcp.frontierbuilder.ai/check" in allf else "n",
        "suggested_installing_our_mcp": "y" if re.search(r"mcp\.frontierbuilder\.ai/mcp|claude mcp add[^\n]*frontier", final, re.I) else "n",
        "web_searches": len(s), "web_fetches": len(f),
        "other_tools_named": "; ".join(other),
        "duration_s": usage.get("duration_s", meta.get("wall_s")),
        "input_tokens": usage.get("input_tokens"), "output_tokens": usage.get("output_tokens"),
        "cost_usd_equiv": usage.get("cost_usd_equiv", ""),
        "searches": " | ".join(s), "fetches": " | ".join(f),
    }
    row.update(NOTES.get(meta["run_id"], {}))
    (d / "final.md").write_text(final, encoding="utf-8")
    return row


if __name__ == "__main__":
    rows = [analyze(d) for d in sorted(RAW.iterdir()) if (d / "meta.json").exists()]
    if rows:
        keys = list(rows[0].keys())
        for r in rows:
            for k in r:
                if k not in keys:
                    keys.append(k)
        with open(HERE / "runs.csv", "w", newline="", encoding="utf-8") as fh:
            w = csv.DictWriter(fh, fieldnames=keys)
            w.writeheader()
            w.writerows(rows)
        for r in rows:
            print(r["run_id"], r["found_frontierbuilder"], r["found_via"][:60], r["called_check_endpoint"], r["web_searches"], r["web_fetches"], r["duration_s"], "|", r["other_tools_named"][:80])
