import { subtotal, applyDiscount, shipping } from "./cart.js";

// Shipping is decided on the subtotal after the discount.
export function checkout(items, discount) {
  const sub = subtotal(items);
  const discounted = applyDiscount(sub, discount);
  const ship = shipping(discounted);
  return { subtotal: sub, discounted, shipping: ship, total: discounted + ship };
}
