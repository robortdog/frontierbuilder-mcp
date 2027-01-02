// Amounts are integer cents.
export function formatCents(cents, { currency = "USD" } = {}) {
  const symbol = { USD: "$", EUR: "€", GBP: "£" }[currency] ?? `${currency} `;
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const frac = String(abs % 100).padStart(2, "0");
  return `${sign}${symbol}${whole}.${frac}`;
}

export function sumCents(items) {
  return items.reduce((acc, it) => acc + it.cents * (it.qty ?? 1), 0);
}
