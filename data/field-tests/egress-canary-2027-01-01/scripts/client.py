"""Plain MCP stdio client (stdlib only). Usage: client.py <spec.json>"""
import json, os, re, subprocess, sys, threading, time
spec = json.load(open(sys.argv[1]))
log = open(spec["log"], "a", encoding="utf-8")
def L(kind, obj):
    log.write(json.dumps({"t": time.time(), "kind": kind, "data": obj}) + "\n"); log.flush()
p = subprocess.Popen(spec["cmd"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                     env=spec["env"], cwd=spec.get("cwd"))
L("spawn", {"pid": p.pid, "cmd": spec["cmd"]})
pending = {}; lock = threading.Lock()
def reader():
    for line in p.stdout:
        try: msg = json.loads(line)
        except Exception: L("stdout_nonjson", line.decode("utf-8", "replace")[:500]); continue
        if "id" in msg and msg["id"] in pending:
            pending[msg["id"]]["resp"] = msg; pending[msg["id"]]["ev"].set()
        elif "id" in msg and "method" in msg:  # server->client request (roots/list etc.)
            res = {"roots": [{"uri": spec.get("root_uri", ""), "name": "project"}]} if msg["method"] == "roots/list" else {}
            send({"jsonrpc": "2.0", "id": msg["id"], "result": res})
        else:
            L("notify", msg)
def errreader():
    for line in p.stderr: L("stderr", line.decode("utf-8", "replace").rstrip()[:2000])
threading.Thread(target=reader, daemon=True).start()
threading.Thread(target=errreader, daemon=True).start()
def send(m):
    p.stdin.write((json.dumps(m) + "\n").encode()); p.stdin.flush()
NID = [0]
def call(method, params, timeout=120):
    NID[0] += 1; i = NID[0]; ev = threading.Event(); pending[i] = {"ev": ev}
    send({"jsonrpc": "2.0", "id": i, "method": method, "params": params})
    ok = ev.wait(timeout); r = pending[i].get("resp")
    L("call", {"method": method, "params": params, "ok": ok, "resp": r})
    return r
def text_of(r):
    try: return "\n".join(c.get("text", "") for c in r["result"]["content"])
    except Exception: return json.dumps(r)[:4000]
r = call("initialize", {"protocolVersion": "2025-06-18", "capabilities": {"roots": {"listChanged": False}},
                        "clientInfo": {"name": "egress-canary-client", "version": "1.0"}})
send({"jsonrpc": "2.0", "method": "notifications/initialized"})
tl = call("tools/list", {})
tools = {t["name"]: t for t in (tl or {}).get("result", {}).get("tools", [])}
L("tools", sorted(tools))
results = []
ctx = {}
for step in spec["calls"]:
    name = step["tool"]
    if isinstance(name, list): name = next((n for n in name if n in tools), name[0])
    args = json.loads(json.dumps(step["args"]))
    if step.get("fill_from_prev"):
        m = re.search(r"(/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)", ctx.get("last", ""))
        for k in step["fill_from_prev"]: args[k] = m.group(1) if m else step.get("fallback")
    if name not in tools: results.append({"tool": name, "skipped": "not offered"}); continue
    props = tools[name].get("inputSchema", {}).get("properties", {})
    args = {k: v for k, v in args.items() if k in props or not props}
    t0 = time.time(); r = call("tools/call", {"name": name, "arguments": args}, timeout=step.get("timeout", 180))
    txt = text_of(r) if r else "TIMEOUT"; ctx["last"] = txt
    results.append({"tool": name, "args": args, "secs": round(time.time() - t0, 2),
                    "is_error": bool(r and r.get("result", {}).get("isError")) or bool(r and "error" in r) or not r,
                    "text_head": txt[:300]})
L("results", results)
json.dump({"tools": sorted(tools), "results": results}, open(spec["summary"], "w"), indent=1)
time.sleep(spec.get("idle", 60))
L("closing", {})
try: p.stdin.close()
except Exception: pass
try: p.wait(timeout=spec.get("exit_wait", 20)); L("exited", {"code": p.returncode})
except subprocess.TimeoutExpired:
    L("kill", {}); subprocess.run(["taskkill", "/T", "/F", "/PID", str(p.pid)], capture_output=True)
time.sleep(spec.get("post_exit", 8))  # detached children (e.g. telemetry watchdog) may still send
