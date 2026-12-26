# Field test: Bun 1.5 AOT and Claude Code on Windows (2026-12-26)

**Claim** ([Bun v1.5 blog](https://bun.com/blog/bun-v1.5), 2026-12-18): Claude Code "used to run on Bun's JIT. In v2.1.339, it switched to Bun's ahead-of-time (AOT) compiler", and "compiling Claude Code ahead of time cut its memory and CPU usage by 40%". The post lists 40% less memory, 40% less CPU, 20% faster startup and a 22% smaller binary. The post does not say how these were measured or on which OS. The Product Hunt launch ("Bun 1.5 – Compile TypeScript and JavaScript to native executables", 2026-12-25) only has a tagline. It does not mention Claude Code or 40%.

## Conditions compared
| label | build | how obtained |
|---|---|---|
| JIT | Claude Code **2.1.337** (`bun build --compile`, JS bytecode embedded) | `npm pack @anthropic-ai/claude-code-win32-x64@2.1.337` |
| AOT | Claude Code **2.1.339** (first AOT build; 2.1.338 was never published) | `npm pack ...@2.1.339` |
| AOT+1 | Claude Code **2.1.340** (extra AOT data point) | `npm pack ...@2.1.340` |

The binaries were extracted to `%LOCALAPPDATA%\Temp\bun-cc-test\v<ver>\package\claude.exe` and run from there. The owner's global install, PATH and settings were not touched, and `DISABLE_AUTOUPDATER=1` was set. A sanity check on the binaries: 2.1.337 contains 4,240 `// @bun` JS-module markers and 2.1.339 contains 7. Only 2.1.339 contains the `aot-allow-code-from-disk` string.

## Workloads (`bench.py`)
- `version`: `claude --version` ×15. This is a fast path that does not load the app bundle.
- `help`: `claude --help` ×15. It loads the CLI, so this is the closest proxy for cold startup.
- `idle`: a headless session (`-p --input-format stream-json`) that starts up and then waits on stdin for 30 s, ×7. No model call is made. CPU is the job total during the 30 s window.
- `prompt`: `claude -p "Reply with exactly the word OK..." --model sonnet` ×5 per version. This used **10 Sonnet calls** (reported API-equivalent cost $0.076), and every reply was correct.

All `-p` runs use `--strict-mcp-config --setting-sources local --no-session-persistence` in an empty temp cwd, so no MCP servers, user hooks or plugins load. Versions are interleaved (A-B-C, C-B-A, ...) and each version gets one warm-up run.

## Metrics
- Every run happens inside a Windows Job Object. `cpu_ms` is the job's user+kernel CPU time, and Windows only counts it in 15.6 ms ticks.
- `peak_rss_mb` is the main process's `PeakWorkingSetSize`.
- `avg_rss_mb` is the mean working set of the process tree, sampled every 50 ms.
- `peak_commit_mb` is the job's peak private commit.

## Results (medians, delta vs 2.1.337) — full IQR/min-max in [SUMMARY.md](SUMMARY.md)
| workload | metric | 2.1.337 JIT | 2.1.339 AOT | delta |
|---|---|---|---|---|
| idle 30 s | peak RSS | 206.4 MB | 126.2 MB | **−39%** |
| idle 30 s | avg RSS | 184.6 MB | 118.5 MB | **−36%** |
| idle 30 s | CPU | 938 ms | 594 ms | **−37%** (noisy: IQR 813–1188 vs 406–688) |
| tiny prompt | peak RSS | 242.3 MB | 142.5 MB | **−41%** |
| tiny prompt | CPU | 734 ms | 391 ms | **−47%** |
| tiny prompt | wall | 2718 ms | 2525 ms | −7% (dominated by API latency) |
| `--help` | wall (startup proxy) | 211.6 ms | 134.7 ms | **−36%** |
| `--help` | CPU | 141 ms | 63 ms | −56% |
| `--version` | wall | 92.5 ms | 88.7 ms | −4% (fast path) |
| binary | size | 381.0 MB | 298.6 MB | **−21.6%** |

Under these workloads on this machine, the claim holds or slightly beats Bun's figures. Memory came out at about −36% to −41%, CPU at −37% to −56%, startup at −36% and binary size at −22%.

## Limits
- The JIT and AOT builds are two different Claude Code releases (2.1.337 vs 2.1.339), so app-code changes are mixed in with the compiler change. There was no same-version A/B.
- These are short sessions only. Nothing here covers long interactive sessions, tool-heavy work or heap growth over hours, and no TTY/TUI rendering was involved.
- Each condition has n=5–15 on one Windows 11 PC with 32 logical CPUs. CPU numbers carry 15.6 ms tick quantization.
- Idle and prompt runs make the app's normal background network calls, which are the same for both builds.

## Reproduce
```sh
mkdir -p "$LOCALAPPDATA/Temp/bun-cc-test/dl" && cd "$_"
for v in 2.1.337 2.1.339 2.1.340; do npm pack @anthropic-ai/claude-code-win32-x64@$v; mkdir -p ../v$v; tar -xzf anthropic-ai-claude-code-win32-x64-$v.tgz -C ../v$v; done
cd -; pip install psutil; ./run_all.sh; python -I summarize.py
```
Raw per-run rows are in `raw/*.csv` and the console log is in `raw_run.log`.
