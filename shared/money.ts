/** Round to cents. */
export const cents = (n: number) => Math.round(n * 100) / 100;

/**
 * Net USD as shown on screen: rounded gross minus rounded deductions, so the
 * three figures always add up on every page (e.g. $6.67 − $0.79 = $5.88,
 * not $5.87 from rounding the unrounded net).
 */
export const displayNet = (grossUsd: number, deductionsUsd: number) =>
  Math.max(0, cents(cents(grossUsd) - cents(deductionsUsd)));
