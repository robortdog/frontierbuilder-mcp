"""Cover chart for the item 131 same-name quick test. python audit/scripts/same-name/chart.py <summary.json> <out.png>"""
import json, sys
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

o = json.load(open(sys.argv[1], encoding="utf8"))
cells = o["cells"]
BG, INK, MUTED, ACC, ACC2, GRID = "#07090E", "#E6EDF3", "#9AA7B4", "#22D3EE", "#F59E0B", "#1C2530"
plt.rcParams.update({"font.family": "Segoe UI", "text.color": INK, "axes.labelcolor": MUTED, "xtick.color": MUTED, "ytick.color": MUTED})
fig, ax = plt.subplots(figsize=(16, 9), dpi=100)
fig.patch.set_facecolor(BG); ax.set_facecolor(BG)
tasks = ["h1", "h2", "h3", "p1", "p2", "p3"]
series = [("A", "AB", MUTED, "A full schemas, hr_docs first"), ("A", "BA", "#5B6673", "A full schemas, product_catalog first"),
          ("B", "AB", ACC, "B names + lookup, hr_docs first"), ("B", "BA", "#0E7490", "B names + lookup, product_catalog first")]
w = 0.2
for k, (s, od, col, lab) in enumerate(series):
    xs = [i + (k - 1.5) * w for i in range(len(tasks))]
    ys = [next(c for c in cells if c["task"] == t and c["setup"] == s and c["order"] == od)["runsWithWrongServerCall"] for t in tasks]
    ax.bar(xs, ys, w * 0.92, color=col, label=lab)
    for x, y in zip(xs, ys):
        if y == 0: ax.text(x, 0.15, "0", ha="center", color=col, fontsize=11)
for sp in ["top", "right"]: ax.spines[sp].set_visible(False)
for sp in ["left", "bottom"]: ax.spines[sp].set_color(GRID)
ax.yaxis.grid(True, color=GRID); ax.set_axisbelow(True); ax.set_ylim(0, 11.5)
ax.set_xticks(range(len(tasks)))
ax.set_xticklabels(["h1 parental leave", "h2 home-office budget", "h3 employee discount\non products", "p1 desk height", "p2 chair warranty", "p3 keyboard battery"], fontsize=12)
ax.set_ylabel("runs (of 10) that also called the other server's search", fontsize=13)
ax.legend(frameon=False, fontsize=12, loc="upper left", labelcolor=INK, ncol=2)
b = o["bySetup"]
fig.suptitle("Two MCP servers, both with tools named search and fetch", x=0.04, ha="left", fontsize=26, fontweight="bold", color=INK)
fig.text(0.04, 0.885, f'{o["runs"]} runs: right server and right answer {b["A-both"]["correct"] + b["B-both"]["correct"]}/{o["runs"]}. Server order changed no call. Same task, same setting: the same calls in all 10 repeats.', fontsize=15, color=INK)
fig.text(0.04, 0.02, f'Quick test · frontierbuilder.ai · claude-sonnet-5-5 via headless Claude Code 2.1.337 · local stub servers hr_docs and product_catalog with identical tool names and descriptions · 6 tasks x 2 setups x 2 orders x 10', color=MUTED, fontsize=11)
plt.tight_layout(rect=(0.03, 0.04, 1, 0.86))
plt.savefig(sys.argv[2], facecolor=BG)
