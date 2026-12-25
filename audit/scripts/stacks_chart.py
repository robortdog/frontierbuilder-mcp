"""Chart for Field Test #004: token cost of 1,000 random 10-server stacks.
python audit/scripts/stacks_chart.py <stacks.json> <out.png>"""
import json, sys
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

src, out = sys.argv[1], sys.argv[2]
o = json.load(open(src, encoding="utf8"))
sim = o["simulations"]["distinct"]
toks = sim["tokensPerDraw"]
CAP = 120_000
shown = [t for t in toks if t <= CAP]
over = len(toks) - len(shown)

BG, INK, MUTED, ACC, GRID = "#07090E", "#E6EDF3", "#9AA7B4", "#22D3EE", "#1C2530"
plt.rcParams.update({"font.family": "Segoe UI", "text.color": INK, "axes.labelcolor": MUTED, "xtick.color": MUTED, "ytick.color": MUTED})
fig, ax = plt.subplots(figsize=(16, 9), dpi=100)
fig.patch.set_facecolor(BG); ax.set_facecolor(BG)
ax.hist([t / 1000 for t in shown], bins=range(0, 121, 4), color=ACC, alpha=0.85, edgecolor=BG, linewidth=2)
for s in ["top", "right"]: ax.spines[s].set_visible(False)
for s in ["left", "bottom"]: ax.spines[s].set_color(GRID)
ax.yaxis.grid(True, color=GRID, linewidth=1); ax.set_axisbelow(True)
ax.set_xlim(0, 120)
ymax = ax.get_ylim()[1]
for x, lab in [(20, "10% of a 200k window"), (100, "50% of 200k")]:
    ax.axvline(x, color=MUTED, linestyle=(0, (4, 4)), linewidth=1.5)
    ax.text(x - 0.8, ymax * 0.97, lab, color=MUTED, fontsize=15, va="top", ha="right")
med, p90 = sim["tokens"]["median"] / 1000, sim["tokens"]["p90"] / 1000
for x, lab in [(med, f"median {sim['tokens']['median']:,.0f}"), (p90, f"p90 {sim['tokens']['p90']:,.0f}")]:
    ax.axvline(x, color=INK, linewidth=2)
    ax.text(x + 0.8, ymax * 0.80, lab, color=INK, fontsize=17, fontweight="bold", va="top")
# named stacks as ticks along the baseline
names = {"dev": "dev", "random": "random", "productivity": "productivity", "data": "data"}
for i, (k, lab) in enumerate(names.items()):
    t = o["stacks"][k]["stats"]["tokens"] / 1000
    ax.plot([t], [-0.12], marker="^", markersize=12, color=ACC, clip_on=False, transform=ax.get_xaxis_transform())
    ha = {"dev": "right", "productivity": "left"}.get(k, "center")
    ax.text(t, -0.15, transform=ax.get_xaxis_transform(), s= f"{lab}: {o['stacks'][k]['stats']['tokens']:,}", color=INK, fontsize=13, ha=ha, va="top", clip_on=False)
ax.set_ylim(0, ymax)
ax.set_xlabel("Tool-definition tokens for 10 servers (thousands, o200k_base)", fontsize=16, labelpad=95)
ax.set_ylabel("Stacks (of 1,000 random draws)", fontsize=16)
ax.tick_params(labelsize=14)
fig.text(0.06, 0.94, "What 10 MCP servers cost before the first message", fontsize=30, fontweight="bold", color=INK)
fig.text(0.06, 0.895, f"1,000 random 10-server stacks from {o['meta']['pool']} open servers (10 different publishers each), scan 2026-12-19. "
         f"{over} draws above 120k not shown (max {sim['tokens']['max']:,.0f}).", fontsize=14, color=MUTED)
fig.text(0.94, 0.03, "frontierbuilder.ai · Field Test #004", fontsize=13, color=MUTED, ha="right")
plt.subplots_adjust(left=0.07, right=0.97, top=0.85, bottom=0.25)
fig.savefig(out, facecolor=BG)
print(out, over)
