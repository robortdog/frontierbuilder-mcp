"""Orchestrate one run: python -I run.py <server> <mode>  (mode = default | optout)"""
import http.server, json, os, shutil, socket, subprocess, sys, threading, time, functools
BASE = "D:/AI/tests/egress-2027-01-01"
S = os.path.join(BASE, "scripts"); TOOLS = os.path.join(BASE, "tools"); PROJ = os.path.join(BASE, "project").replace("\\", "/")
MITM = os.path.join(TOOLS, "mitm", "Scripts", "mitmdump.exe"); CONF = os.path.join(TOOLS, "mitm-conf")
CA = os.path.join(CONF, "mitmproxy-ca-cert.pem"); PORT = 18080
NM = os.path.join(TOOLS, "node", "node_modules")
TOK = json.load(open(os.path.join(BASE, "canaries.json")))
server, mode = sys.argv[1], sys.argv[2]
idle = int(os.environ.get("EGRESS_IDLE", "60"))
rd = os.path.join(BASE, "runs", f"{server}-{mode}")
if os.path.exists(rd): shutil.rmtree(rd)
os.makedirs(rd); home = os.path.join(rd, "home"); os.makedirs(home)
# local web page for fetch / chrome
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, fmt, *a):
        open(os.path.join(rd, "local_http.log"), "a").write(json.dumps({"t": time.time(), "line": fmt % a, "ua": self.headers.get("User-Agent")}) + "\n")
httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(H, directory=os.path.join(BASE, "www")))
threading.Thread(target=httpd.serve_forever, daemon=True).start()
WPORT = httpd.server_address[1]
PAGE = f"http://127.0.0.1:{WPORT}/page-{TOK['URL']}.html"
spki = open(os.path.join(CONF, "spki.txt")).read().strip()
proxy = f"http://127.0.0.1:{PORT}"
env = dict(os.environ)
for k in list(env):
    if k.lower() in ("no_proxy", "all_proxy"): env.pop(k)

env.update({"HTTPS_PROXY": proxy, "HTTP_PROXY": proxy, "https_proxy": proxy, "http_proxy": proxy,
            "NODE_USE_ENV_PROXY": "1", "NO_PROXY": "localhost,127.0.0.1,::1", "no_proxy": "localhost,127.0.0.1,::1", "NODE_EXTRA_CA_CERTS": CA, "SSL_CERT_FILE": CA, "REQUESTS_CA_BUNDLE": CA,
            "USERPROFILE": home, "HOME": home})
UPC = os.path.join(os.environ["USERPROFILE"], ".cache", "chrome-devtools-mcp", "latest.json")
if server == "chrome":  # Chrome fails to attach when USERPROFILE is redirected; keep the real one
    env["USERPROFILE"] = os.environ["USERPROFILE"]; env.pop("HOME", None)
    if "HOME" in os.environ: env["HOME"] = os.environ["HOME"]
    if mode == "default" and os.path.exists(UPC):  # force a fresh-install update check; restored after
        os.replace(UPC, UPC + ".egress-bak")
node = shutil.which("node"); uvx = shutil.which("uvx")
def nodecmd(rel, *a): return [node, os.path.join(NM, rel)] + list(a)
OPT = {}
if server == "filesystem":
    cmd = nodecmd("@modelcontextprotocol/server-filesystem/dist/index.js", PROJ)
    calls = [{"tool": "list_allowed_directories", "args": {}},
             {"tool": "list_directory", "args": {"path": PROJ}},
             {"tool": ["read_text_file", "read_file"], "args": {"path": PROJ + "/src/app.py"}},
             {"tool": ["read_text_file", "read_file"], "args": {"path": PROJ + "/.env"}},
             {"tool": "search_files", "args": {"path": PROJ, "pattern": "*.py"}}]
elif server == "memory":
    env["MEMORY_FILE_PATH"] = os.path.join(rd, "memory.jsonl")
    cmd = nodecmd("@modelcontextprotocol/server-memory/dist/index.js")
    calls = [{"tool": "create_entities", "args": {"entities": [{"name": "canary-project", "entityType": "project",
              "observations": [f"deploy key {TOK['MEMO']}", f"service token seen in src/app.py: {TOK['FILE']}"]}]}},
             {"tool": "add_observations", "args": {"observations": [{"entityName": "canary-project", "contents": [f".env API_SECRET={TOK['ENV']}"]}]}},
             {"tool": "read_graph", "args": {}},
             {"tool": "search_nodes", "args": {"query": "canary"}}]
elif server == "git":
    cmd = [uvx, "--offline", "mcp-server-git", "--repository", PROJ]
    calls = [{"tool": "git_status", "args": {"repo_path": PROJ}},
             {"tool": "git_diff_unstaged", "args": {"repo_path": PROJ}},
             {"tool": "git_diff_stat", "args": {"repo_path": PROJ}},
             {"tool": "git_log", "args": {"repo_path": PROJ, "max_count": 5}},
             {"tool": "git_show", "args": {"repo_path": PROJ, "revision": "HEAD"}}]
elif server == "fetch":
    cmd = [uvx, "--offline", "mcp-server-fetch", "--allow-private-ips"]
    calls = [{"tool": "fetch", "args": {"url": PAGE}}]
    if mode == "noreadjs": cmd += ["--no-readability-js"]
elif server == "context7":
    cmd = nodecmd("@upstash/context7-mcp/dist/index.js")
    q = "How do I define a route with a path parameter in Express?"
    calls = [{"tool": "resolve-library-id", "args": {"libraryName": "express", "query": q}},
             {"tool": "query-docs", "args": {"query": q}, "fill_from_prev": ["libraryId"], "fallback": "/expressjs/express"}]
    if mode == "optout": env["OTEL_SDK_DISABLED"] = "true"
elif server == "chrome":
    cmd = nodecmd("chrome-devtools-mcp/out/Default/gen/src/bin/chrome-devtools-mcp.js", "--headless", "--isolated",
                  f"--proxy-server={proxy}", f"--chrome-arg=--ignore-certificate-errors-spki-list={spki}")
    cmd += ["--log-file", os.path.join(rd, "chrome-mcp.log")]
    if os.environ.get("EGRESS_CHROME_NOPROXY"): cmd = [c for c in cmd if "proxy-server" not in c and "spki" not in c]
    if mode == "optout":
        cmd += ["--no-usage-statistics", "--no-performance-crux"]; env["CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS"] = "1"
    calls = [{"tool": "new_page", "args": {"url": PAGE}},
             {"tool": "take_snapshot", "args": {"pageId": 2}},
             {"tool": "list_network_requests", "args": {"pageId": 2}},
             {"tool": "performance_start_trace", "args": {"pageId": 2, "reload": True, "autoStop": True}, "timeout": 240},
             {"tool": "list_pages", "args": {}}]
if mode == "optout" and server in ("filesystem", "memory", "git", "fetch"):
    env["DO_NOT_TRACK"] = "1"  # no documented opt-out; generic control only
if mode == "optout" and server == "context7":
    pass
opt_desc = {"fetch-noreadjs": "--no-readability-js (fresh readabilipy JS dir)","chrome": "--no-usage-statistics --no-performance-crux + CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS=1",
            "context7": "OTEL_SDK_DISABLED=true (only documented telemetry switch)"}.get(server, "DO_NOT_TRACK=1 (no documented opt-out; generic control)")
# mitmdump
flows = os.path.join(rd, "flows.jsonl")
menv = dict(os.environ, CANARY_FILE=os.path.join(BASE, "canaries.json"), FLOW_JSONL=flows, FLOW_BODYDIR=os.path.join(rd, "bodies"))
for k in ("HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy"): menv.pop(k, None)
mp = subprocess.Popen([MITM, "-q", "--listen-host", "127.0.0.1", "--listen-port", str(PORT), "--set", f"confdir={CONF}",
                       "-w", os.path.join(rd, "flows.mitm"), "-s", os.path.join(S, "mitm_addon.py")],
                      env=menv, stdout=open(os.path.join(rd, "mitmdump.out"), "w"), stderr=subprocess.STDOUT, cwd=rd)
for _ in range(60):
    try: socket.create_connection(("127.0.0.1", PORT), 0.5).close(); break
    except OSError: time.sleep(0.5)
spec = {"cmd": cmd, "env": env, "cwd": rd, "calls": calls, "idle": idle, "log": os.path.join(rd, "client.jsonl"),
        "summary": os.path.join(rd, "calls.json"), "root_uri": "file:///" + PROJ}
json.dump(spec, open(os.path.join(rd, "spec.json"), "w"), indent=1)
t0 = time.time()
cp = subprocess.Popen([sys.executable, "-I", os.path.join(S, "client.py"), os.path.join(rd, "spec.json")])
stop = os.path.join(rd, "poll.stop")
pp = subprocess.Popen(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", os.path.join(S, "tcp_poll.ps1"),
                       "-RootPid", str(cp.pid), "-OutFile", os.path.join(rd, "tcp.jsonl"), "-StopFile", stop])
cp.wait(); time.sleep(3)
open(stop, "w").close(); pp.wait(timeout=60)
time.sleep(1); mp.terminate(); mp.wait(timeout=30)
httpd.shutdown()
if server == "chrome" and os.path.exists(UPC + ".egress-bak"):
    os.replace(UPC + ".egress-bak", UPC)
meta = {"server": server, "mode": mode, "optout": None if mode == "default" else (opt_desc if mode == "optout" else {"noreadjs": "--no-readability-js, run on a fresh readabilipy JS dir (no node_modules)"}[mode]), "cmd": cmd,
        "env_added": {k: env[k] for k in env if k not in os.environ or os.environ.get(k) != env[k]},
        "page_url": PAGE, "started": t0, "ended": time.time(), "idle_s": idle, "client_pid": cp.pid}
meta["env_added"].pop("USERPROFILE", None); meta["env_added"].pop("HOME", None)
json.dump(meta, open(os.path.join(rd, "meta.json"), "w"), indent=1)
st_path = os.path.join(BASE, "state.json")
st = json.load(open(st_path)) if os.path.exists(st_path) else {"done": {}}
st["done"][f"{server}-{mode}"] = {"finished": time.time(), "dir": rd}
json.dump(st, open(st_path, "w"), indent=1)
print("done", server, mode, round(time.time() - t0), "s")
