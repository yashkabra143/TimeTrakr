// Indian income tax, new regime (default from FY 2023-24), slabs from FY 2025-26
// (Finance Act 2025), which also apply to FY 2026-27.
// Estimates only: no surcharge marginal relief, no old regime, no deductions.

export const NEW_REGIME_SLABS: { upTo: number; rate: number }[] = [
  { upTo: 4_00_000, rate: 0 },
  { upTo: 8_00_000, rate: 5 },
  { upTo: 12_00_000, rate: 10 },
  { upTo: 16_00_000, rate: 15 },
  { upTo: 20_00_000, rate: 20 },
  { upTo: 24_00_000, rate: 25 },
  { upTo: Infinity, rate: 30 },
];

/** Sec 87A: no tax up to this taxable income (new regime). */
export const REBATE_LIMIT = 12_00_000;
export const CESS_RATE = 4;
/** Advance tax applies only when the year's tax (after TDS) is at least this. */
export const ADVANCE_TAX_THRESHOLD = 10_000;
/** Sec 44ADA: 50% of gross receipts is taken as income. */
export const PRESUMPTIVE_RATE_44ADA = 50;

export interface TaxBreakdown {
  taxableIncome: number;
  slabTax: number;
  rebate87A: number;
  surcharge: number;
  cess: number;
  totalTax: number;
  /** totalTax as a % of taxableIncome. */
  effectiveRate: number;
  /** Highest slab rate the income reaches. */
  marginalRate: number;
}

function slabTax(income: number): number {
  let tax = 0;
  let lower = 0;
  for (const s of NEW_REGIME_SLABS) {
    if (income <= lower) break;
    tax += ((Math.min(income, s.upTo) - lower) * s.rate) / 100;
    lower = s.upTo;
  }
  return tax;
}

function surchargeRate(income: number): number {
  if (income > 2_00_00_000) return 25; // capped at 25% in the new regime
  if (income > 1_00_00_000) return 15;
  if (income > 50_00_000) return 10;
  return 0;
}

export function newRegimeTax(taxableIncomeRaw: number): TaxBreakdown {
  const taxableIncome = Math.max(0, Math.round(taxableIncomeRaw));
  const base = slabTax(taxableIncome);

  // Rebate up to ₹12L; just above it, marginal relief caps tax at the excess income.
  let rebate87A = 0;
  if (taxableIncome <= REBATE_LIMIT) rebate87A = base;
  else if (base > taxableIncome - REBATE_LIMIT) rebate87A = base - (taxableIncome - REBATE_LIMIT);

  const afterRebate = base - rebate87A;
  const surcharge = (afterRebate * surchargeRate(taxableIncome)) / 100;
  const cess = ((afterRebate + surcharge) * CESS_RATE) / 100;
  const totalTax = Math.round(afterRebate + surcharge + cess);
  const marginalRate = NEW_REGIME_SLABS.find((s) => taxableIncome <= s.upTo)?.rate ?? 30;

  return {
    taxableIncome, slabTax: base, rebate87A, surcharge, cess, totalTax,
    effectiveRate: taxableIncome > 0 ? (totalTax / taxableIncome) * 100 : 0,
    marginalRate,
  };
}

// ── Old regime (opt-in) ───────────────────────────────────────────────────
export const OLD_REGIME_SLABS: { upTo: number; rate: number }[] = [
  { upTo: 2_50_000, rate: 0 },
  { upTo: 5_00_000, rate: 5 },
  { upTo: 10_00_000, rate: 20 },
  { upTo: Infinity, rate: 30 },
];
/** Sec 87A under the old regime: up to ₹12,500 off when taxable income is at most ₹5L. */
export const OLD_REBATE_LIMIT = 5_00_000;
export const OLD_REBATE_MAX = 12_500;

function oldSurchargeRate(income: number): number {
  if (income > 5_00_00_000) return 37;
  if (income > 2_00_00_000) return 25;
  if (income > 1_00_00_000) return 15;
  if (income > 50_00_000) return 10;
  return 0;
}

/** Old regime: taxable income is after deductions such as 80C/80D (passed in already subtracted). */
export function oldRegimeTax(taxableIncomeRaw: number): TaxBreakdown {
  const taxableIncome = Math.max(0, Math.round(taxableIncomeRaw));
  let base = 0;
  let lower = 0;
  for (const s of OLD_REGIME_SLABS) {
    if (taxableIncome <= lower) break;
    base += ((Math.min(taxableIncome, s.upTo) - lower) * s.rate) / 100;
    lower = s.upTo;
  }
  const rebate87A = taxableIncome <= OLD_REBATE_LIMIT ? Math.min(base, OLD_REBATE_MAX) : 0;
  const afterRebate = base - rebate87A;
  const surcharge = (afterRebate * oldSurchargeRate(taxableIncome)) / 100;
  const cess = ((afterRebate + surcharge) * CESS_RATE) / 100;
  const totalTax = Math.round(afterRebate + surcharge + cess);
  return {
    taxableIncome, slabTax: base, rebate87A, surcharge, cess, totalTax,
    effectiveRate: taxableIncome > 0 ? (totalTax / taxableIncome) * 100 : 0,
    marginalRate: OLD_REGIME_SLABS.find((s) => taxableIncome <= s.upTo)?.rate ?? 30,
  };
}

export type TaxRegime = "new" | "old";

/** Tax for either regime. Old-regime deductions (80C etc.) are subtracted first. */
export function incomeTax(income: number, regime: TaxRegime, oldRegimeDeductions = 0): TaxBreakdown {
  return regime === "old"
    ? oldRegimeTax(Math.max(0, income - Math.max(0, oldRegimeDeductions)))
    : newRegimeTax(income);
}

/**
 * Taxable income for a freelancer. With Sec 44ADA, 50% of gross receipts;
 * otherwise the receipts after platform fees (the net amount).
 */
export function taxableIncome(opts: { grossInr: number; netInr: number; use44ADA: boolean }): number {
  return opts.use44ADA ? (opts.grossInr * PRESUMPTIVE_RATE_44ADA) / 100 : opts.netInr;
}
