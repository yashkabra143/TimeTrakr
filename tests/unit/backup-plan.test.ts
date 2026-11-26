import { describe, it, expect } from "vitest";
import { backupSchema, planRestore, type CurrentState } from "../../server/backup-plan";

const empty: CurrentState = { projects: [], entries: [], withdrawals: [], tdsEntries: [] };
const entry = (over: Record<string, unknown> = {}) => ({
  id: "e1", projectId: "p1", minutes: 90, date: "2026-11-16T18:30:00.000Z", description: null,
  grossUsd: 10.5, netUsd: 9.3, netInr: 840, exchangeRate: 90.3, ...over,
});
const backup = (over: Record<string, unknown> = {}) => backupSchema.parse({
  projects: [{ id: "p1", name: "Peter", rate: 7, color: "#3b82f6", type: "hourly" }],
  entries: [entry()],
  withdrawals: [{ id: "w1", netEarnings: 648.12, transactionFee: 0.99, withdrawalAmount: 647.13, withdrawalDate: "2026-10-29T18:30:00.000Z" }],
  ...over,
});

describe("planRestore (ENH-04)", () => {
  it("adds everything into an empty account", () => {
    const plan = planRestore(backup(), empty);
    expect(plan.newProjects).toHaveLength(1);
    expect(plan.newEntries).toHaveLength(1);
    expect(plan.newWithdrawals).toHaveLength(1);
  });

  it("adds nothing when restoring the same data again", () => {
    const state: CurrentState = {
      projects: [{ id: "p1", name: "Peter", upworkContractId: null }],
      entries: [{ id: "e1", projectId: "p1", minutes: 90, date: new Date("2026-11-16T18:30:00.000Z"), description: null, externalId: null }],
      withdrawals: [{ id: "w1", withdrawalDate: new Date("2026-10-29T18:30:00.000Z"), withdrawalAmount: 647.13, externalId: null }],
      tdsEntries: [],
    };
    const plan = planRestore(backup(), state);
    expect(plan.newProjects.length + plan.newEntries.length + plan.newWithdrawals.length).toBe(0);
  });

  it("matches a project by name and maps its entries onto it", () => {
    const state: CurrentState = { ...empty, projects: [{ id: "live-peter", name: "peter", upworkContractId: null }] };
    const plan = planRestore(backup(), state);
    expect(plan.newProjects).toHaveLength(0);
    expect(plan.projectMap).toEqual({ p1: "live-peter" });
    expect(plan.newEntries).toHaveLength(1);
  });

  it("skips entries whose project isn't in the file, and duplicates inside the file", () => {
    const plan = planRestore(backup({ entries: [entry(), entry({ id: "e2" }), entry({ id: "e3", projectId: "ghost" })] }), empty);
    expect(plan.newEntries.map((e) => e.id)).toEqual(["e1"]);
    expect(plan.skipped.entries).toBe(1);
    expect(plan.skipped.entriesWithoutProject).toBe(1);
  });

  it("reads the older backup file (projects + entries only)", () => {
    const old = backupSchema.parse({ projects: [], entries: [], deductions: {}, currency: {} });
    expect(old.withdrawals).toEqual([]);
  });
});
