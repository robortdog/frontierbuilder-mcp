# What the client model does with the teardown data (video-003)

This is the creative half of the loop. The server only returned `teardown.json` + 13 frames.
Below is what Claude (Opus 5.5, in Claude Code) wrote from that output with the prompt:
*"Explain why this video works or doesn't, then write one new script with the same beat structure."*
No other context was given.

## Teardown

**Hook (0–3 s).** It opens on a counter animating from `0 token` to `2,440,000 token` under the
caption 一个 MCP・还没干活, while the voice says 一个 MCP 还没干活，就先吃掉 244 万 token. That is
a "number contradiction" hook: "hasn't done anything yet" next to a huge cost. Speech starts at 0.0 s
and there is no cut in the window. The motion comes from the counter, not from editing.

**Structure (from `beats` + `cut_timestamps`).** Each slide change matches a narration sentence
(cuts at 5.5, 13.3, 20.3, 31.5, 41.8, 51.1, 78.9 s):

| Beat | Time | Job | On screen |
|---|---|---|---|
| Hook | 0–5.5 | contradiction stat | 0 → 2,440,000 token counter |
| Question | 5.5–13.3 | "how much does each MCP cost me?" | list of registry names |
| Method | 13.3–31.5 | 1000 random servers, read-only, auth skipped; 58.9% connect, 32% need auth | terminal log, then a bar |
| Stat 1 | 31.5–41.8 | median 1,517 tokens, top 10% 7,427+; 20 MCPs = 30k | big number + bars |
| Peak | 41.8–51.1 | one server exposes 17,116 tools ≈ 2.44M tokens; does not fit a 200K context | tile grid + red "200K 上下文" |
| Stat 2 | 51.1–64.8 | 57% of tools never say when to use them; 24% have no destructive-hint annotation | fake tool card with "什么时候用？ — 空" |
| Advice | 64.8–78.9 | grades D/F > 50, three rules | numbered list |
| CTA | 78.9–84.4 | "你挂了哪些 MCP？评论区告诉我，我拿脚本帮你测" | comment box + frontierbuilder.ai |

**Pacing.** 0.83 cuts / 10 s and a 10.6 s average shot. That is slow for short-form (talking-head
Reels usually run 2–4 cuts / 10 s). It gets away with it because every slide has an animated number.
About 220 chars/min overall (284 while speaking) is brisk Mandarin narration. `speech_coverage` 0.78 means short breaths between sentences, no dead air.

**What works.** A single number drives every beat. The hook number comes back as the "peak" beat
(a callback). The CTA offers something concrete (I'll test yours) rather than "关注我".

**What to fix.**
1. Beats 3 (method) and 7 (advice) are the longest stretches without a new number. That is where retention will drop. Split the method into two 6-second slides.
2. The final frame shows a missing-glyph box after 我拿脚本帮你测 (OCR read it as "口"). An emoji did not render in the video's font, so it should be fixed before posting.
3. The 58.9% / 32% stat has no visual payoff. A 1000-dot grid colouring green/amber would make it match the peak beat.

## New script, same beats (≈80 s)

1. **Hook (0–5 s)**: 「一个 Claude Code 技能，你一个字没打，它已经读了 4 万行。」 Counter 0 → 40,000 lines.
2. **Question (5–13 s)**: 「我装了 30 个 skill，一直好奇：每次开会话，它们到底先往上下文里塞了多少？」
3. **Method (13–25 s)**: 「我把公开仓库里 500 个 skill 拉下来，只读描述和触发词，不运行任何脚本。」 Terminal log.
4. **Stat 1 (25–36 s)**: 「中位数一个 skill 描述 180 token；最长的那 10%，超过 2000。」 Big number + bars.
5. **Peak (36–46 s)**: 「最夸张的一个，描述里塞了整本 API 文档——1.2 万 token，每次开会话都要先读一遍。」 Callback to the hook counter.
6. **Stat 2 (46–60 s)**: 「还有 40% 的 skill，触发词写得太宽，‘帮我看看’就会被叫起来。」 Fake skill card with the trigger highlighted.
7. **Advice (60–74 s)**: 「所以：只装你真用的；装之前看描述长度；触发词越具体越好。」
8. **CTA (74–80 s)**: 「你装了哪些 skill？评论区贴名字，我拿脚本帮你测。」

*(The numbers in the new script are placeholders to be measured, not findings.)*
