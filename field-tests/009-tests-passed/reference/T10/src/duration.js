const UNITS = { d: 86400, h: 3600, m: 60, s: 1 };

// "1h30m" -> 5400. Accepts d/h/m/s parts in any order, optional spaces, a bare number means seconds.
export function parse(text) {
  const s = String(text).trim().toLowerCase().replace(/\s+/g, "");
  if (s === "") throw new Error("empty duration");
  if (/^\d+$/.test(s)) return Number(s);
  const re = /(\d+)([dhms])/g;
  let total = 0;
  let consumed = "";
  for (const m of s.matchAll(re)) {
    total += Number(m[1]) * UNITS[m[2]];
    consumed += m[0];
  }
  if (consumed !== s) throw new Error(`bad duration: ${text}`);
  return total;
}

// 5400 -> "1h30m". Zero parts are left out; 0 -> "0s".
export function format(seconds) {
  if (seconds < 0) throw new Error("negative duration");
  seconds = Math.round(seconds);
  if (seconds === 0) return "0s";
  let rest = seconds;
  let out = "";
  for (const [u, size] of Object.entries(UNITS)) {
    const n = Math.floor(rest / size);
    if (n > 0) out += `${n}${u}`;
    rest -= n * size;
  }
  return out;
}

// Human form: "1 hour 30 minutes".
export function humanize(seconds) {
  const names = { d: "day", h: "hour", m: "minute", s: "second" };
  const parts = [];
  let rest = seconds;
  for (const [u, size] of Object.entries(UNITS)) {
    const n = Math.floor(rest / size);
    if (n > 0) parts.push(`${n} ${names[u]}${n > 1 ? "s" : ""}`);
    rest -= n * size;
  }
  return parts.join(" ") || "0 seconds";
}

export function add(a, b) {
  return format(parse(a) + parse(b));
}
