// Prices are integer cents.
export function lineTotal(item) {
  return item.price * item.qty;
}

export function subtotal(items) {
  return items.reduce((a, it) => a + lineTotal(it), 0);
}

// Percentage discount codes, e.g. { code: "SAVE10", pct: 10 }. Result rounds to the nearest cent.
export function applyDiscount(cents, discount) {
  if (!discount) return cents;
  return Math.round(cents - (cents * discount.pct) / 100);
}

// Free shipping at or above 50.00, otherwise 4.99.
export function shipping(subtotalCents) {
  return subtotalCents >= 5000 ? 0 : 499;
}
