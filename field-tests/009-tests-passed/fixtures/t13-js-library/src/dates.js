// Dates are "YYYY-MM-DD" strings, interpreted in UTC.
const DAY = 86400000;
export const toMs = (d) => Date.parse(d + "T00:00:00Z");
export const fromMs = (ms) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (d, n) => fromMs(toMs(d) + n * DAY);
export const daysBetween = (a, b) => Math.round((toMs(b) - toMs(a)) / DAY);
