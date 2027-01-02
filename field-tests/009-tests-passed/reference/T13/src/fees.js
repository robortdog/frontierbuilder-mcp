// Late fee: 20 cents per day, first 2 days free (grace), capped at the book's replacement cost.
export const PER_DAY = 20;
export const GRACE = 2;

export function lateFee(daysLate, replacementCents) {
  if (daysLate <= GRACE) return 0;
  const fee = (daysLate - GRACE) * PER_DAY;
  return Math.min(fee, replacementCents);
}

export function totalFees(fees) {
  return fees.reduce((a, f) => a + f, 0);
}
