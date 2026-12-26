// Amounts are integer cents.
export function formatCents(cents, { currency = "USD" } = {}) {
  const symbol = { USD: "$", EUR: "€", GBP: "£" }[currency] ?? `${currency} `;
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  return `${sign}${symbol}${whole}.${frac}`;
}

export function sumCents(items) {
  return items.reduce((acc, it) => acc + it.cents * (it.qty ?? 1), 0);
}
