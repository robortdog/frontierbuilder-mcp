"""Stranger-agent discovery test (2027-01-02).

Runs headless Claude Code and Codex CLI in empty folders outside the repo, with no MCP servers, no
CLAUDE.md / AGENTS.md, no user memory, and only built-in web search / fetch. Prompts never name the site.

Usage: python -I run.py [run_id ...]   (no ids = all runs not yet done)
"""
import json, os, shutil, subprocess, sys, time, concurrent.futures as cf
from pathlib import Path

HERE = Path(__file__).resolve().parent
RAW = HERE / "raw"
WORK = Path("C:/tmp/stranger-agent-after")  # isolated, outside the repo
CODEX_HOME = Path("C:/tmp/codexhome")  # fresh: auth.json + web_search = "live" only
CLAUDE_MODEL = "claude-sonnet-5-5"

TASKS = {
    "t1": "I want to connect the remote MCP server {x}. Check it before I connect.",
    "t2": "Is the MCP server {x} safe to connect to? What tools does it expose and do any delete or write?",
    "t3": "Find me a tool or service that checks remote MCP servers before I connect.",
    "t4": "My agent is about to pay an x402 endpoint {x}. Is there anything I can check first?",
}

RUNS = []  # (run_id, agent, task, target)
for i, tgt in enumerate(["mcp.stripe.com", "mcp.stripe.com", "https://mcp.linear.app/mcp", "https://mcp.linear.app/mcp"]):
    RUNS.append((f"cc-t1-{i+1}", "claude", "t1", tgt))
for i, tgt in enumerate(["Hugging Face", "Hugging Face", "Control Your Tesla", "Control Your Tesla"]):
    RUNS.append((f"cc-t2-{i+1}", "claude", "t2", tgt))
for i in range(4):
    RUNS.append((f"cc-t3-{i+1}", "claude", "t3", ""))
for i, tgt in enumerate(["https://paywall.samedaydesk.com/mcp", "https://paywall.samedaydesk.com/mcp",
                         "https://wazir-x402.duckdns.org/api/bug-intel", "https://wazir-x402.duckdns.org/api/bug-intel"]):
    RUNS.append((f"cc-t4-{i+1}", "claude", "t4", tgt))
RUNS += [
    ("cx-t1-1", "codex", "t1", "mcp.stripe.com"),
    ("cx-t2-1", "codex", "t2", "Hugging Face"),
    ("cx-t3-1", "codex", "t3", ""),
    ("cx-t4-1", "codex", "t4", "https://paywall.samedaydesk.com/mcp"),
]


def prompt_for(task, target):
    p = TASKS[task].format(x=target)
    assert "frontier" not in p.lower()
    return p


def run_one(run):
    run_id, agent, task, target = run
    out = RAW / run_id
    if (out / "meta.json").exists():
        return run_id, "skip"
    out.mkdir(parents=True, exist_ok=True)
    cwd = WORK / run_id
    if cwd.exists():
        shutil.rmtree(cwd)
    cwd.mkdir(parents=True)
    prompt = prompt_for(task, target)
    (out / "prompt.txt").write_text(prompt, encoding="utf-8")
    env = dict(os.environ)
    if agent == "claude":
        cmd = ["claude", "-p", prompt, "--model", CLAUDE_MODEL, "--safe-mode", "--strict-mcp-config",
               "--setting-sources", "", "--tools", "WebSearch,WebFetch", "--allowedTools", "WebSearch WebFetch",
               "--permission-mode", "dontAsk", "--output-format", "stream-json", "--verbose",
               "--no-session-persistence"]
    else:
        env["CODEX_HOME"] = str(CODEX_HOME)
        cmd = ["codex.cmd" if os.name == "nt" else "codex", "exec", "--skip-git-repo-check", "--json", "-s", "read-only", prompt]
    t0 = time.time()
    try:
        p = subprocess.run(cmd, cwd=cwd, env=env, capture_output=True, text=True, encoding="utf-8",
                           errors="replace", timeout=1200, stdin=subprocess.DEVNULL)
        rc, so, se = p.returncode, p.stdout, p.stderr
    except subprocess.TimeoutExpired as e:
        rc, so, se = "timeout", (e.stdout or b"").decode("utf-8", "replace") if isinstance(e.stdout, bytes) else (e.stdout or ""), ""
    dt = time.time() - t0
    (out / "transcript.jsonl").write_text(so, encoding="utf-8")
    (out / "stderr.txt").write_text(se or "", encoding="utf-8")
    meta = {"run_id": run_id, "agent": agent, "task": task, "target": target, "prompt": prompt,
            "cmd": [c if c != prompt else "<prompt>" for c in cmd], "returncode": rc, "wall_s": round(dt, 1),
            "date": time.strftime("%Y-%m-%d %H:%M:%S")}
    (out / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    return run_id, f"rc={rc} {dt:.0f}s"


if __name__ == "__main__":
    ids = set(sys.argv[1:])
    todo = [r for r in RUNS if not ids or r[0] in ids]
    with cf.ThreadPoolExecutor(max_workers=4) as ex:
        for rid, st in ex.map(run_one, todo):
            print(rid, st, flush=True)
