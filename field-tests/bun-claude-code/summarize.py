"""Summarize raw/*.csv into medians, IQR and min-max per version, plus % change vs the JIT baseline."""
import csv, glob, os, statistics, sys

BASE = "2.1.337"
METRICS = ["wall_ms", "cpu_ms", "peak_rss_mb", "avg_rss_mb", "peak_commit_mb"]
here = os.path.dirname(os.path.abspath(__file__))
out = ["# Summary (median [IQR] (min-max), n per cell; delta = median vs 2.1.337 JIT)\n"]

for path in sorted(glob.glob(os.path.join(here, "raw", "*.csv"))):
    rows = list(csv.DictReader(open(path)))
    if not rows:
        continue
    versions = list(dict.fromkeys(r["version"] for r in rows))
    out.append(f"\n## {rows[0]['workload']} ({os.path.basename(path)})\n")
    out.append("| metric | " + " | ".join(versions) + " |")
    out.append("|---" * (len(versions) + 1) + "|")
    for m in METRICS + (["api_ms"] if "api_ms" in rows[0] else []):
        med = {}
        cells = []
        for v in versions:
            xs = [float(r[m]) for r in rows if r["version"] == v and r.get(m) not in ("", None)]
            if not xs:
                cells.append("-"); continue
            q = statistics.quantiles(xs, n=4) if len(xs) > 1 else [xs[0]] * 3
            med[v] = statistics.median(xs)
            d = "" if v == BASE or BASE not in med or med[BASE] == 0 else f" **{(med[v] / med[BASE] - 1) * 100:+.0f}%**"
            cells.append(f"{med[v]:.1f} [{q[0]:.1f}-{q[2]:.1f}] ({min(xs):.1f}-{max(xs):.1f}) n={len(xs)}{d}")
        out.append(f"| {m} | " + " | ".join(cells) + " |")
    if "ok" in rows[0]:
        oks = {v: sum(int(r["ok"]) for r in rows if r["version"] == v) for v in versions}
        cost = sum(float(r["cost_usd"] or 0) for r in rows)
        out.append(f"\nCorrect 'OK' replies: {oks}; total reported cost_usd (API-equivalent): {cost:.4f}")

text = "\n".join(out) + "\n"
open(os.path.join(here, "SUMMARY.md"), "w", encoding="utf-8").write(text)
sys.stdout.write(text)
