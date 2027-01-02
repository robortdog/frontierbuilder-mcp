// Member: { id, kind: "adult" | "child" | "staff", loans: [...], unpaidCents }
const LIMITS = { adult: 8, child: 4, staff: 20 };

export function loanLimit(member) {
  if (!(member.kind in LIMITS)) throw new Error(`unknown member kind: ${member.kind}`);
  return LIMITS[member.kind];
}

// May borrow if under the limit and unpaid fees are below 5.00.
export function mayBorrow(member) {
  return member.loans.length < loanLimit(member) && member.unpaidCents < 500;
}
