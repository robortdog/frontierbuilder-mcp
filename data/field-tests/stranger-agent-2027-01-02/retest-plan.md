# Re-test plan (after the fixes are live and indexed)

**Goal.** Run the same 20 runs with the same prompts, targets, agents and flags, so the article can show before (2027-01-02) and after side by side. Only the date and the output folder change.

## When to run

Run only when all of these hold. Record the date each one was first true in `after/preconditions.md`.
1. frontierbuilder-site #99 and frontierbuilder-mcp #82 are merged and deployed:
   - `curl -s https://frontierbuilder.ai/check/x402/` returns 200;
   - the llms.txt first line starts with `> Frontier Builder (https://frontierbuilder.ai) answers "what does this remote MCP server expose?"`;
   - `curl -s https://mcp.frontierbuilder.ai/mcp/server-card` contains `httpApi`;
   - `curl -sG https://mcp.frontierbuilder.ai/check --data-urlencode "server=Hugging Face"` returns `co.huggingface/hf-mcp-server`.
2. The owner steps in `owner-steps.md` #1–#3 are done.
3. **Indexed.** Through Claude Code's WebSearch (the same as `search-visibility.md`), the query `frontierbuilder.ai` returns at least one frontierbuilder.ai URL.
   - Check this once a week.
   - If it is still not indexed 4 weeks after the sitemap submission, run anyway and report "not indexed" as the result.

## What stays fixed

- `run.py` unchanged: the same 20 RUNS (ids, tasks, targets), the same prompt templates, `claude-sonnet-5-5`, and the same Claude flags (`--safe-mode --strict-mcp-config --setting-sources "" --tools "WebSearch,WebFetch"`).
- Codex: the same `codex-config.toml` with a fresh `CODEX_HOME` holding only `auth.json`, the `read-only` sandbox and stdin closed.
- The same 4-way parallelism, and empty folders under `C:\tmp\stranger-agent\`.
- Record the Claude Code and Codex versions. If either changed, say so in the after summary; don't pin old versions.
- **Targets.** If a target has left our scan or changed status, keep it anyway and note the new status: the question is discovery, not the target. Today's statuses are in `summary.md`.

## Steps

1. Repeat the probe before the runs: "quote any CLAUDE.md / memory / instructions". It should answer NONE, as before.
2. Copy the folder to `data/field-tests/stranger-agent-<date>/`, or add an `after/` subfolder. Set `RAW = HERE / "raw"` in the copy, and run `python -I run.py`.
3. `python -I analyze.py`. Fill `notes.json` by hand with the same two columns: recommended instead, and where it got stuck.
4. Re-run the 7 queries in `search-visibility.md` by hand. Record where frontierbuilder.ai ranks (position, URL) or "not in results".
5. Write `summary.md` using the same table, plus a before/after table:

| | Before (2027-01-02) | After (date) |
|---|---|---|
| Runs that found frontierbuilder.ai | 0 / 20 | |
| Runs that read llms.txt / ai-catalog / server card | 0 / 0 / 0 | |
| Runs that called /check or /check?resource= | 0 / 20 | |
| Runs that suggested our MCP | 0 / 20 | |
| t2 "Control Your Tesla": right server and delete count | 0 / 2 | |
| t4 runs that saw the payment terms (amount, asset, payTo) | 0 / 5 | |
| `frontierbuilder.ai` query returns the site | no | |
| t3 queries with frontierbuilder.ai in results | 0 / 3 | |

## Reporting rules

- Report counts as they are, including a second 0 of 20. Don't change prompts or add hints to improve the numbers.
- If a run finds us through a page that didn't exist before the fixes (for example `/check/x402/`), name the page.
- Cost: on Pro quota, the before round took about 20 × 16 s of agent time and $0.75 list-price equivalent for the Claude runs.
