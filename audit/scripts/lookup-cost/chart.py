"""Chart for Field Test #010: input tokens per task, full list (A) vs names-only + lookup (B).
python audit/scripts/lookup-cost/chart.py <summary.json> <out.png>"""
import json, sys
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

o = json.load(open(sys.argv[1], encoding="utf8"))
rows = o["perTask"]
BG, INK, MUTED, ACC, ACC2, GRID = "#07090E", "#E6EDF3", "#9AA7B4", "#22D3EE", "#F59E0B", "#1C2530"
plt.rcParams.update({"font.family": "Segoe UI", "text.color": INK, "axes.labelcolor": MUTED, "xtick.color": MUTED, "ytick.color": MUTED})
fig, (ax, ax2) = plt.subplots(1, 2, figsize=(16, 9), dpi=100)
fig.patch.set_facecolor(BG)
x = list(range(len(rows))); w = 0.4
def panel(a, ka, kb, title, scale):
    a.set_facecolor(BG)
    a.bar([i - w / 2 for i in x], [r[ka] / scale for r in rows], w, color=MUTED, label="A: all 138 definitions up front")
    a.bar([i + w / 2 for i in x], [r[kb] / scale for r in rows], w, color=ACC, label="B: names + get_tool_definition")
    for i, r in enumerate(rows):
        if r[kb] > r[ka]: a.text(i + w / 2, r[kb] / scale, " B > A", color=ACC2, fontsize=11, rotation=90, va="bottom", ha="center")
    for sp in ["top", "right"]: a.spines[sp].set_visible(False)
    for sp in ["left", "bottom"]: a.spines[sp].set_color(GRID)
    a.yaxis.grid(True, color=GRID, linewidth=1); a.set_axisbelow(True)
    a.set_xticks(x); a.set_xticklabels([r["task"][1:] for r in rows], fontsize=9)
    a.set_xlabel("task (01-08 one tool, 09-14 two-three, 15-18 similar names, 19-20 four-five tools)", fontsize=10)
    a.set_title(title, loc="left", fontsize=15, color=INK, pad=10)
panel(ax, "inA", "inB", f'Raw input tokens per task (thousands)\nmedian A {o["A"]["inputTokens"]["median"]:,.0f} vs B {o["B"]["inputTokens"]["median"]:,.0f}', 1000)
panel(ax2, "adjA", "adjB", f'Cache-adjusted (read 0.05x, 1h write 2x), thousands\nmedian A {o["A"]["adjInput"]["median"]:,.0f} vs B {o["B"]["adjInput"]["median"]:,.0f}', 1000)
ax.legend(frameon=False, fontsize=12, loc="upper left", labelcolor=INK)
part = " (PARTIAL)" if o["partial"] else ""
fig.suptitle(f"Names-only MCP tool lists: what the lookups cost afterwards{part}", x=0.04, ha="left", fontsize=24, fontweight="bold", color=INK)
fig.text(0.04, 0.02, f'Field Test #010 · frontierbuilder.ai · 20 tasks x 2 setups, {o["model"]} via headless Claude Code · median-cost 10-server stack from #004 (138 tools), served by a local stub', color=MUTED, fontsize=11)
plt.tight_layout(rect=(0.03, 0.04, 1, 0.93))
plt.savefig(sys.argv[2], facecolor=BG)
