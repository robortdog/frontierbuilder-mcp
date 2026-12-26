import { addDays, daysBetween } from "./dates.js";

export const LOAN_DAYS = 21;

export function dueDate(loanDate, { renewals = 0 } = {}) {
  return addDays(loanDate, LOAN_DAYS * (renewals + 1));
}

export function canRenew(loan, today) {
  if (loan.renewals >= 2) return false;
  return daysBetween(today, dueDate(loan.date, loan)) >= 0;
}

export function daysLate(loan, returnedOn) {
  return Math.max(0, daysBetween(dueDate(loan.date, loan), returnedOn));
}
