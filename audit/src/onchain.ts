/**
 * On-chain payTo facts (added 2027-01-02): for each distinct Base payTo in the payment terms we track, inbound USDC
 * transfers read from a free public Base JSON-RPC. Read-only public data; no keys, no wallet, no transactions.
 *
 *   - eth_getLogs on the USDC contract's Transfer event with topic `to` = payTo (up to ADDRS_PER_CALL addresses per call),
 *     in block ranges of at most CHUNK blocks (the public endpoint refuses ranges of 50,000 or more).
 *   - Forward: every run reads the blocks since the previous run's head for every address already covered.
 *   - Backfill: the rest of the time budget reads older blocks, newest-covered addresses first (so a new payTo gets its
 *     last 7 days on its first run), on a fixed CHUNK grid so address cohorts merge, back to USDC_START (USDC deployment).
 *   - eth_getCode once per address (again after CODE_TTL_DAYS), batched.
 *   - Block dates: Base produces one block every 2 seconds, so date(block) = head timestamp - 2 s x (head - block).
 * Facts only: counts and dates, no judgement.
 */
import { ONCHAIN_SOURCE, type PayToOnchain } from "../../src/bazaar.ts";
import { USER_AGENT } from "./probe.ts";

export const BASE_NETWORK = "eip155:8453";
export const BASE_RPC_URL = "https://base-rpc.publicnode.com";
export const USDC_BASE = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
export const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
export const CHUNK = 40_000;
/** A CHUNK multiple before the native USDC contract was deployed on Base (August 2023). */
export const USDC_START = 2_680_000;
export const WEEK_BLOCKS = 7 * 24 * 3600 / 2;
export const ADDRS_PER_CALL = 1000;
export const RECENT_MAX = 20_000;
const CODE_TTL_DAYS = 30;

export interface OnchainAddr {
  /** Lowest block read (inclusive); coverage is [from, state.head]. */
  from: number;
  first: number | null;
  last: number | null;
  /** Blocks of inbound transfers within the last 7 days (one entry per transfer). */
  recent: number[];
  recentCapped?: boolean;
  code: boolean | null;
  codeChecked: string | null;
  added: string;
}
export interface OnchainState { version: 1; network: string; head: number | null; headTs: number | null; checked: string | null; addrs: Record<string, OnchainAddr> }

export const emptyOnchain = (): OnchainState => ({ version: 1, network: BASE_NETWORK, head: null, headTs: null, checked: null, addrs: {} });

/** A payTo we read on-chain: an EVM address on Base mainnet. Returns the lower-cased address or null. */
export function basePayTo(network: string | null | undefined, payTo: string | null | undefined): string | null {
  if (!payTo || !/^0x[0-9a-fA-F]{40}$/.test(payTo)) return null;
  return network === BASE_NETWORK || network === "base" ? payTo.toLowerCase() : null;
}

export type Rpc = (method: string, params: unknown[]) => Promise<any>;

export class RpcError extends Error { constructor(message: string, readonly code?: number) { super(message); } }

/** JSON-RPC client for a public endpoint: 60 s timeout, retry on 429/5xx/network errors, `gapMs` between calls. */
export function publicRpc(url = BASE_RPC_URL, gapMs = 300, fetcher: typeof fetch = fetch): Rpc & { calls: () => number } {
  let calls = 0, lastAt = 0;
  const f = async (method: string, params: unknown[] | unknown[][]) => {
    for (let attempt = 0; ; attempt++) {
      const wait = lastAt + gapMs - Date.now();
      if (wait > 0) await sleep(wait);
      lastAt = Date.now(); calls++;
      try {
        const batch = method === "batch";
        const body = batch ? (params as [string, unknown[]][]).map(([m, p], id) => ({ jsonrpc: "2.0", id, method: m, params: p })) : { jsonrpc: "2.0", id: 1, method, params };
        const r = await fetcher(url, { method: "POST", headers: { "content-type": "application/json", "user-agent": USER_AGENT }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
        if (r.status === 429 || r.status >= 500) throw new RpcError(`HTTP ${r.status}`, -1);
        const j = await r.json();
        if (batch) return (j as any[]).sort((a, b) => a.id - b.id).map((x) => (x.error ? null : x.result));
        if (j.error) throw new RpcError(String(j.error.message ?? "rpc error"), j.error.code);
        return j.result;
      } catch (e) {
        const retry = !(e instanceof RpcError) || e.code === -1 || /limit|rate|too many/i.test(e.message);
        if (!retry || attempt >= 3) throw e;
        await sleep(5000 * (attempt + 1));
      }
    }
  };
  return Object.assign(f as Rpc, { calls: () => calls });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const hex = (n: number) => `0x${n.toString(16)}`;
const topicOf = (a: string) => `0x${a.slice(2).padStart(64, "0")}`;

/** Inbound USDC transfers to `addrs` in [lo, hi]: [address, block][]. A range the endpoint refuses is split in two. */
export async function inboundLogs(rpc: Rpc, addrs: string[], lo: number, hi: number): Promise<[string, number][]> {
  const out: [string, number][] = [];
  for (let i = 0; i < addrs.length; i += ADDRS_PER_CALL) {
    const topics = addrs.slice(i, i + ADDRS_PER_CALL).map(topicOf);
    const read = async (a: number, b: number): Promise<void> => {
      try {
        const logs = await rpc("eth_getLogs", [{ fromBlock: hex(a), toBlock: hex(b), address: USDC_BASE, topics: [TRANSFER_TOPIC, null, topics] }]);
        for (const l of logs as { topics: string[]; blockNumber: string; removed?: boolean }[]) if (!l.removed && l.topics?.[2]) out.push([`0x${l.topics[2].slice(26).toLowerCase()}`, parseInt(l.blockNumber, 16)]);
      } catch (e) {
        if (b > a && e instanceof RpcError && /range|more than|too many results|limit exceeded|response size/i.test(e.message)) {
          const m = Math.floor((a + b) / 2);
          await read(a, m); await read(m + 1, b);
        } else throw e;
      }
    };
    await read(lo, hi);
  }
  return out;
}

/** Fold logs into the addresses and drop recent entries older than 7 days before `head`. */
export function foldLogs(state: OnchainState, logs: [string, number][], head: number) {
  for (const [a, b] of logs) {
    const s = state.addrs[a];
    if (!s) continue;
    s.first = s.first === null ? b : Math.min(s.first, b);
    s.last = s.last === null ? b : Math.max(s.last, b);
    if (b > head - WEEK_BLOCKS) s.recent.push(b);
  }
  for (const s of Object.values(state.addrs)) {
    s.recent = s.recent.filter((b) => b > head - WEEK_BLOCKS);
    if (s.recent.length > RECENT_MAX) { s.recent = s.recent.sort((x, y) => y - x).slice(0, RECENT_MAX); s.recentCapped = true; } else s.recentCapped = false;
  }
}

export interface OnchainRun { forwardBlocks: number; backfillRanges: number; codeChecked: number; calls: number; error?: string }

/**
 * One daily run. Works on a copy: if the forward read fails, the previous state is returned unchanged (with `error`);
 * a failed backfill or code read just stops early (what was read is kept).
 */
export async function runOnchain(prev: OnchainState | null, addrs: string[], date: string, opts: { rpc: Rpc & { calls?: () => number }; budgetMs: number; log?: (s: string) => void; now?: () => number }): Promise<{ state: OnchainState; run: OnchainRun }> {
  const now = opts.now ?? Date.now, t0 = now(), log = opts.log ?? (() => {});
  const state: OnchainState = structuredClone(prev ?? emptyOnchain());
  const run: OnchainRun = { forwardBlocks: 0, backfillRanges: 0, codeChecked: 0, calls: 0 };
  try {
    const latest = parseInt(await opts.rpc("eth_blockNumber", []), 16);
    const head = latest - 30;
    const blk = await opts.rpc("eth_getBlockByNumber", [hex(head), false]);
    const headTs = parseInt(blk.timestamp, 16);
    // Forward: blocks since the previous head, for every address already covered.
    const covered = Object.keys(state.addrs);
    if (state.head !== null && covered.length && head > state.head) {
      const logs: [string, number][] = [];
      for (let lo = state.head + 1; lo <= head; lo += CHUNK) logs.push(...await inboundLogs(opts.rpc, covered, lo, Math.min(head, lo + CHUNK - 1)));
      foldLogs(state, logs, head);
      run.forwardBlocks = head - state.head;
    } else foldLogs(state, [], head);
    state.head = head; state.headTs = headTs; state.checked = date;
    // New addresses: nothing read yet (coverage [head + 1, head]).
    for (const a of addrs) state.addrs[a] ??= { from: head + 1, first: null, last: null, recent: [], code: null, codeChecked: null, added: date };
  } catch (e) {
    return { state: prev ?? emptyOnchain(), run: { ...run, calls: opts.rpc.calls?.() ?? 0, error: `forward read: ${(e as Error).message}` } };
  }
  const head = state.head!;
  // Backfill: the addresses with the least history first, one grid chunk at a time.
  try {
    while (now() - t0 < opts.budgetMs) {
      const open = Object.entries(state.addrs).filter(([, s]) => s.from > USDC_START);
      if (!open.length) break;
      const top = Math.max(...open.map(([, s]) => s.from));
      const group = open.filter(([, s]) => s.from === top).map(([a]) => a);
      const lo = Math.max(USDC_START, Math.floor((top - 1) / CHUNK) * CHUNK);
      foldLogs(state, await inboundLogs(opts.rpc, group, lo, top - 1), head);
      for (const a of group) state.addrs[a].from = lo;
      run.backfillRanges++;
    }
  } catch (e) { run.error = `backfill stopped: ${(e as Error).message}`; }
  // Contract code, batched.
  try {
    const stale = Object.entries(state.addrs).filter(([, s]) => s.codeChecked === null || daysBetween(s.codeChecked, date) >= CODE_TTL_DAYS).map(([a]) => a);
    for (let i = 0; i < stale.length; i += 100) {
      const part = stale.slice(i, i + 100);
      const codes: (string | null)[] = await opts.rpc("batch", part.map((a) => ["eth_getCode", [a, "latest"]]) as any);
      part.forEach((a, k) => {
        const c = codes[k];
        if (typeof c !== "string") return;
        state.addrs[a].code = isContractCode(c);
        state.addrs[a].codeChecked = date;
        run.codeChecked++;
      });
    }
  } catch (e) { run.error = `${run.error ? `${run.error}; ` : ""}code read stopped: ${(e as Error).message}`; }
  run.calls = opts.rpc.calls?.() ?? 0;
  log(`on-chain: ${Object.keys(state.addrs).length} addresses, forward ${run.forwardBlocks} blocks, backfill ${run.backfillRanges} ranges, code ${run.codeChecked}, ${run.calls} calls${run.error ? `, ${run.error}` : ""}`);
  return { state, run };
}

/** Contract code present; an EIP-7702 delegation designator (0xef0100 + address) is an account, not a contract. */
export const isContractCode = (code: string) => code !== "0x" && code !== "0x0" && !/^0xef0100[0-9a-f]{40}$/i.test(code);

const daysBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;

export const blockDate = (state: OnchainState, b: number) => new Date((state.headTs! - 2 * (state.head! - b)) * 1000).toISOString().slice(0, 10);

/** Published facts for one address (null when the address is not tracked or nothing was read yet). */
export function payToOnchain(state: OnchainState, payTo: string, display = payTo): PayToOnchain | null {
  const s = state.addrs[payTo.toLowerCase()];
  if (!s || state.head === null || state.headTs === null || !state.checked || s.from > state.head) return null;
  return {
    payTo: display,
    network: state.network,
    firstSeen: s.first !== null ? blockDate(state, s.first) : null,
    lastInbound: s.last !== null ? blockDate(state, s.last) : null,
    inbound7d: s.from <= Math.max(USDC_START, state.head - WEEK_BLOCKS + 1) && !s.recentCapped ? s.recent.length : null,
    isContract: s.code,
    historyFrom: blockDate(state, Math.max(s.from, USDC_START)),
    historyComplete: s.from <= USDC_START,
    source: ONCHAIN_SOURCE,
    checked: state.checked,
  };
}
