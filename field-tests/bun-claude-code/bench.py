"""Field test: Claude Code 2.1.337 (Bun JIT, `bun build --compile`) vs 2.1.339+ (Bun 1.5 AOT `bun compile`).

Windows only. Runs each Claude Code binary from an isolated temp folder (never the owner's install),
inside a Windows Job Object so CPU time of the whole process tree is counted.

Per run it records:
  wall_ms        wall-clock from spawn to exit (or to end of the idle window)
  cpu_ms         user+kernel CPU of the whole job (all descendant processes)
  peak_rss_mb    peak working set of the main claude.exe process (OS counter, exact)
  avg_rss_mb     mean working set of the whole process tree, sampled every 50 ms
  peak_tree_mb   max sampled working set of the whole process tree
  peak_commit_mb peak committed (private) memory of the job (OS counter)

Usage:
  python -I bench.py --bin-dir <dir with v<ver>/package/claude.exe> --versions 2.1.337,2.1.339 \
      --workload version --reps 15 --out raw/version.csv
Workloads: version | idle | prompt
"""
import argparse, csv, ctypes, os, statistics, subprocess, sys, tempfile, threading, time
from ctypes import wintypes

import psutil

k32 = ctypes.WinDLL("kernel32", use_last_error=True)
psapi = ctypes.WinDLL("psapi", use_last_error=True)


class IO_COUNTERS(ctypes.Structure):
    _fields_ = [(n, ctypes.c_ulonglong) for n in (
        "ReadOperationCount", "WriteOperationCount", "OtherOperationCount",
        "ReadTransferCount", "WriteTransferCount", "OtherTransferCount")]


class JOBOBJECT_BASIC_LIMIT_INFORMATION(ctypes.Structure):
    _fields_ = [("PerProcessUserTimeLimit", ctypes.c_longlong), ("PerJobUserTimeLimit", ctypes.c_longlong),
                ("LimitFlags", wintypes.DWORD), ("MinimumWorkingSetSize", ctypes.c_size_t),
                ("MaximumWorkingSetSize", ctypes.c_size_t), ("ActiveProcessLimit", wintypes.DWORD),
                ("Affinity", ctypes.c_size_t), ("PriorityClass", wintypes.DWORD),
                ("SchedulingClass", wintypes.DWORD)]


class JOBOBJECT_EXTENDED_LIMIT_INFORMATION(ctypes.Structure):
    _fields_ = [("BasicLimitInformation", JOBOBJECT_BASIC_LIMIT_INFORMATION), ("IoInfo", IO_COUNTERS),
                ("ProcessMemoryLimit", ctypes.c_size_t), ("JobMemoryLimit", ctypes.c_size_t),
                ("PeakProcessMemoryUsed", ctypes.c_size_t), ("PeakJobMemoryUsed", ctypes.c_size_t)]


class JOBOBJECT_BASIC_ACCOUNTING_INFORMATION(ctypes.Structure):
    _fields_ = [("TotalUserTime", ctypes.c_longlong), ("TotalKernelTime", ctypes.c_longlong),
                ("ThisPeriodTotalUserTime", ctypes.c_longlong), ("ThisPeriodTotalKernelTime", ctypes.c_longlong),
                ("TotalPageFaultCount", wintypes.DWORD), ("TotalProcesses", wintypes.DWORD),
                ("ActiveProcesses", wintypes.DWORD), ("TotalTerminatedProcesses", wintypes.DWORD)]


class PROCESS_MEMORY_COUNTERS(ctypes.Structure):
    _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD),
                ("PeakWorkingSetSize", ctypes.c_size_t), ("WorkingSetSize", ctypes.c_size_t),
                ("QuotaPeakPagedPoolUsage", ctypes.c_size_t), ("QuotaPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t), ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                ("PagefileUsage", ctypes.c_size_t), ("PeakPagefileUsage", ctypes.c_size_t)]


k32.CreateJobObjectW.restype = wintypes.HANDLE
k32.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
k32.QueryInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD, ctypes.c_void_p]
k32.ResumeThread.argtypes = [wintypes.HANDLE]
k32.CloseHandle.argtypes = [wintypes.HANDLE]
psapi.GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD]
CREATE_SUSPENDED = 0x4
MB = 1024 * 1024

PROMPT = "Reply with exactly the word OK and nothing else."


def resume_main_thread(pid):
    # subprocess does not expose the thread handle; resume via psutil's thread ids.
    THREAD_SUSPEND_RESUME = 0x0002
    for t in psutil.Process(pid).threads():
        h = k32.OpenThread(THREAD_SUSPEND_RESUME, False, t.id)
        if h:
            k32.ResumeThread(h)
            k32.CloseHandle(h)


def tree_rss(root):
    total = 0
    try:
        procs = [root] + root.children(recursive=True)
    except psutil.Error:
        return None
    for p in procs:
        try:
            total += p.memory_info().rss
        except psutil.Error:
            pass
    return total


def run_once(exe, workload, cwd, env, idle_s, model):
    common = ["--strict-mcp-config", "--setting-sources", "local", "--no-session-persistence"]
    stdin = subprocess.DEVNULL
    if workload == "version":
        args = [exe, "--version"]
    elif workload == "help":
        args = [exe, "--help"]
    elif workload == "idle":
        # Headless session that has started up and is waiting on stdin for a message: no model call.
        args = [exe, "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"] + common
        stdin = subprocess.PIPE
    elif workload == "prompt":
        args = [exe, "-p", PROMPT, "--model", model, "--output-format", "json"] + common
    else:
        raise ValueError(workload)

    job = k32.CreateJobObjectW(None, None)
    t0 = time.perf_counter()
    p = subprocess.Popen(args, cwd=cwd, env=env, stdin=stdin, stdout=subprocess.PIPE,
                         stderr=subprocess.PIPE, creationflags=CREATE_SUSPENDED)
    k32.AssignProcessToJobObject(job, int(p._handle))
    resume_main_thread(p.pid)
    root = psutil.Process(p.pid)

    samples, stop = [], threading.Event()

    def sampler():
        while not stop.is_set():
            r = tree_rss(root)
            if r:
                samples.append(r)
            time.sleep(0.05)

    th = threading.Thread(target=sampler, daemon=True)
    th.start()
    out = err = b""
    if workload == "idle":
        time.sleep(idle_s)
        wall = (time.perf_counter() - t0) * 1000
        acct_cpu = job_cpu_ms(job)  # CPU used during the idle window, before shutdown
        p.stdin.close()
        try:
            out, err = p.communicate(timeout=30)
        except subprocess.TimeoutExpired:
            p.kill(); out, err = p.communicate()
    else:
        out, err = p.communicate(timeout=300)
        wall = (time.perf_counter() - t0) * 1000
        acct_cpu = None
    stop.set(); th.join()

    pmc = PROCESS_MEMORY_COUNTERS(); pmc.cb = ctypes.sizeof(pmc)
    psapi.GetProcessMemoryInfo(int(p._handle), ctypes.byref(pmc), pmc.cb)
    ext = JOBOBJECT_EXTENDED_LIMIT_INFORMATION()
    k32.QueryInformationJobObject(job, 9, ctypes.byref(ext), ctypes.sizeof(ext), None)
    cpu_total = job_cpu_ms(job)
    nprocs = job_procs(job)
    k32.CloseHandle(job)

    row = dict(
        wall_ms=round(wall, 1),
        cpu_ms=round(acct_cpu if acct_cpu is not None else cpu_total, 1),
        cpu_total_ms=round(cpu_total, 1),
        peak_rss_mb=round(pmc.PeakWorkingSetSize / MB, 1),
        avg_rss_mb=round(statistics.mean(samples) / MB, 1) if samples else "",
        peak_tree_mb=round(max(samples) / MB, 1) if samples else "",
        peak_commit_mb=round(ext.PeakJobMemoryUsed / MB, 1),
        n_procs=nprocs,
        exit=p.returncode,
    )
    if workload == "prompt":
        txt = out.decode("utf-8", "replace")
        row["ok"] = int('"result":"OK"' in txt.replace(" ", ""))
        try:
            import json
            j = json.loads(txt)
            row["api_ms"] = j.get("duration_api_ms", "")
            row["cost_usd"] = j.get("total_cost_usd", "")
        except Exception:
            row["api_ms"] = row["cost_usd"] = ""
    if p.returncode not in (0, None) and workload != "idle":
        sys.stderr.write(err.decode("utf-8", "replace")[-500:] + "\n")
    return row


def job_cpu_ms(job):
    a = JOBOBJECT_BASIC_ACCOUNTING_INFORMATION()
    k32.QueryInformationJobObject(job, 1, ctypes.byref(a), ctypes.sizeof(a), None)
    return (a.TotalUserTime + a.TotalKernelTime) / 10_000  # 100ns -> ms


def job_procs(job):
    a = JOBOBJECT_BASIC_ACCOUNTING_INFORMATION()
    k32.QueryInformationJobObject(job, 1, ctypes.byref(a), ctypes.sizeof(a), None)
    return a.TotalProcesses


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--bin-dir", required=True)
    ap.add_argument("--versions", required=True)
    ap.add_argument("--workload", required=True, choices=["version", "help", "idle", "prompt"])
    ap.add_argument("--reps", type=int, default=10)
    ap.add_argument("--warmup", type=int, default=1, help="untimed runs per version (file cache)")
    ap.add_argument("--idle-seconds", type=float, default=20)
    ap.add_argument("--model", default="sonnet")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()

    versions = a.versions.split(",")
    exes = {v: os.path.join(a.bin_dir, f"v{v}", "package", "claude.exe") for v in versions}
    env = dict(os.environ, DISABLE_AUTOUPDATER="1")
    cwd = tempfile.mkdtemp(prefix="cc-bench-cwd-")  # empty dir: no project CLAUDE.md / settings

    if a.workload != "prompt":
        for v in versions:
            for _ in range(a.warmup):
                run_once(exes[v], "version", cwd, env, a.idle_seconds, a.model)

    rows = []
    for rep in range(a.reps):  # interleave versions (ABAB...) so drift hits both equally
        order = versions if rep % 2 == 0 else versions[::-1]
        for v in order:
            r = run_once(exes[v], a.workload, cwd, env, a.idle_seconds, a.model)
            r = dict(version=v, workload=a.workload, rep=rep, **r)
            rows.append(r)
            print(r, flush=True)

    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    keys = list(dict.fromkeys(k for r in rows for k in r))
    with open(a.out, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=keys); w.writeheader(); w.writerows(rows)


if __name__ == "__main__":
    main()
