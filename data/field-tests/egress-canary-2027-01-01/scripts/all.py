import json, os, subprocess, sys
BASE = "D:/AI/tests/egress-2027-01-01"
order = [(s, m) for s in ["filesystem", "memory", "git", "fetch", "context7", "chrome"] for m in ["default", "optout"]]
for s, m in order:
    st = json.load(open(f"{BASE}/state.json")) if os.path.exists(f"{BASE}/state.json") else {"done": {}}
    if f"{s}-{m}" in st["done"]: print("skip", s, m); continue
    subprocess.run([sys.executable, "-I", f"{BASE}/scripts/run.py", s, m], check=False)
