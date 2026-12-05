import { BadRequestError } from './errors.js';

/**
 * Assert that a monetary amount is a non-negative integer in paise (100 paise = ₹1).
 */
export function assertPaise(value: number, fieldName = 'amount'): number {
  if (!Number.isInteger(value) || value < 0) {
    throw new BadRequestError(`${fieldName} must be a non-negative integer in paise`);
  }
  return value;
}

export function calculateTaxPaise(subtotalPaise: number, gstRateBps: number): number {
  assertPaise(subtotalPaise, 'subtotalPaise');
  if (!Number.isInteger(gstRateBps) || gstRateBps < 0) {
    throw new BadRequestError('gstRateBps must be a non-negative integer');
  }
  return Math.round((subtotalPaise * gstRateBps) / 10000);
}

export function calculateCommissionPaise(grossPaise: number, commissionBps: number): number {
  assertPaise(grossPaise, 'grossPaise');
  return Math.round((grossPaise * commissionBps) / 10000);
}

export function formatPaiseToInr(paise: number): string {
  return `₹${(paise / 100).toFixed(2)}`;
}
