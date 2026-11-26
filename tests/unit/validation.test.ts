import { describe, it, expect } from "vitest";
import { parseHoursText } from "../../shared/time";
import { insertWithdrawalSchema, insertTimeEntrySchema, insertProjectSchema, insertTdsEntrySchema } from "../../shared/schema";

describe("parseHoursText (Quick Entry hours box)", () => {
  it("reads hours.minutes, keeping trailing zeros", () => {
    expect(parseHoursText("1.30")).toEqual({ ok: true, minutes: 90 });
    expect(parseHoursText("0.10")).toEqual({ ok: true, minutes: 10 });
    expect(parseHoursText("7.30")).toEqual({ ok: true, minutes: 450 });
    expect(parseHoursText("2")).toEqual({ ok: true, minutes: 120 });
    expect(parseHoursText("1:45")).toEqual({ ok: true, minutes: 105 });
  });
  it("rejects bad input instead of estimating it", () => {
    for (const bad of ["", "-2", "30", "1.75", "abc", "0", "24.01"]) {
      expect(parseHoursText(bad).ok, bad).toBe(false);
    }
    expect(parseHoursText("24")).toEqual({ ok: true, minutes: 1440 });
  });
});

const w = (over: Record<string, unknown>) => ({
  netEarnings: 100, transactionFee: 0.99, withdrawalAmount: 99.01, withdrawalDate: "2026-11-01", paymentStatus: "pending", ...over,
});

describe("server-side validation (SEC-01)", () => {
  it("withdrawals: rejects negative, mismatched, future and odd statuses", () => {
    expect(insertWithdrawalSchema.safeParse(w({})).success).toBe(true);
    expect(insertWithdrawalSchema.safeParse(w({ netEarnings: 0.5, withdrawalAmount: -0.49 })).success).toBe(false);
    expect(insertWithdrawalSchema.safeParse(w({ withdrawalAmount: 50 })).success).toBe(false);
    expect(insertWithdrawalSchema.safeParse(w({ paymentStatus: "hacked<script>" })).success).toBe(false);
    expect(insertWithdrawalSchema.safeParse(w({ withdrawalDate: "2030-01-01" })).success).toBe(false);
  });
  it("entries: rejects over 24 h and future dates", () => {
    const base = { projectId: "p", minutes: 90, date: "2026-11-01" };
    expect(insertTimeEntrySchema.safeParse(base).success).toBe(true);
    expect(insertTimeEntrySchema.safeParse({ ...base, minutes: 5000 }).success).toBe(false);
    expect(insertTimeEntrySchema.safeParse({ ...base, date: "2030-01-01" }).success).toBe(false);
  });
  it("projects: rejects blank names and negative rates", () => {
    expect(insertProjectSchema.safeParse({ name: "Acme", rate: 10, color: "#3b82f6" }).success).toBe(true);
    expect(insertProjectSchema.safeParse({ name: "  ", rate: 10, color: "#3b82f6" }).success).toBe(false);
    expect(insertProjectSchema.safeParse({ name: "Acme", rate: -5, color: "#3b82f6" }).success).toBe(false);
  });
  it("TDS: rejects TDS above gross, bad PAN and future dates (BUG-05)", () => {
    const t = { deductorName: "Client", amount: 1000, grossAmount: 10000, quarter: "Q1 FY 2026-27", date: "2026-05-01", panNumber: "abcde1234f" };
    const ok = insertTdsEntrySchema.safeParse(t);
    expect(ok.success).toBe(true);
    expect(ok.success && ok.data.panNumber).toBe("ABCDE1234F");
    expect(insertTdsEntrySchema.safeParse({ ...t, amount: 90000, grossAmount: 1000 }).success).toBe(false);
    expect(insertTdsEntrySchema.safeParse({ ...t, panNumber: "abc" }).success).toBe(false);
    expect(insertTdsEntrySchema.safeParse({ ...t, date: "2030-01-01" }).success).toBe(false);
    expect(insertTdsEntrySchema.safeParse({ ...t, panNumber: "" }).success).toBe(true);
  });
});
