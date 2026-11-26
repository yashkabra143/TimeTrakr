import { describe, it, expect } from "vitest";
import { newRegimeTax, taxableIncome } from "../../shared/tax";

describe("newRegimeTax (FY 2026-27 new regime)", () => {
  it("is nil up to ₹12L because of the Sec 87A rebate", () => {
    expect(newRegimeTax(7_64_475).totalTax).toBe(0);
    expect(newRegimeTax(12_00_000).totalTax).toBe(0);
  });

  it("applies marginal relief just above ₹12L", () => {
    // Slab tax on 12.1L = 61,500; relief caps it at the 10,000 above 12L; + 4% cess.
    expect(newRegimeTax(12_10_000).totalTax).toBe(10_400);
  });

  it("uses the slabs and 4% cess above the relief band", () => {
    // 20L: 0 + 20k + 40k + 60k + 80k = 2,00,000 + 4% = 2,08,000
    expect(newRegimeTax(20_00_000).totalTax).toBe(2_08_000);
    // 30L: 2,00,000 + 1,00,000 (25%) + 1,80,000 (30% of 6L) = 4,80,000 + 4% = 4,99,200
    expect(newRegimeTax(30_00_000).totalTax).toBe(4_99_200);
  });

  it("never returns negative tax", () => {
    expect(newRegimeTax(-5).totalTax).toBe(0);
  });
});

describe("taxableIncome", () => {
  it("takes 50% of gross with Sec 44ADA, else the net amount", () => {
    expect(taxableIncome({ grossInr: 10_00_000, netInr: 8_80_000, use44ADA: true })).toBe(5_00_000);
    expect(taxableIncome({ grossInr: 10_00_000, netInr: 8_80_000, use44ADA: false })).toBe(8_80_000);
  });
});

import { oldRegimeTax, incomeTax } from "../../shared/tax";

describe("old regime (ENH-07)", () => {
  it("is nil up to ₹5L after the Sec 87A rebate", () => {
    expect(oldRegimeTax(5_00_000).totalTax).toBe(0);
  });
  it("uses 5/20/30% slabs plus 4% cess", () => {
    // 10L: 12,500 + 1,00,000 = 1,12,500 + 4% = 1,17,000
    expect(oldRegimeTax(10_00_000).totalTax).toBe(1_17_000);
  });
  it("subtracts old-regime deductions before tax", () => {
    expect(incomeTax(11_50_000, "old", 1_50_000).totalTax).toBe(1_17_000);
    expect(incomeTax(11_50_000, "new", 1_50_000).totalTax).toBe(0);
  });
});
