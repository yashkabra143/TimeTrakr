// Backup export and restore (ENH-04). See backup-plan.ts for the matching rules.
import { randomUUID } from "crypto";
import { db } from "./db.js";
import { storage } from "./storage.js";
import { projects, timeEntries, withdrawals, tdsEntries } from "../shared/schema.js";
import { planRestore, type Backup } from "./backup-plan.js";

export async function buildBackup(userId: string) {
  const [p, e, w, t, deductions, currency] = await Promise.all([
    storage.getProjects(userId),
    storage.getTimeEntries(userId),
    storage.getWithdrawals(userId),
    storage.getTdsEntries(userId),
    storage.getDeductions(userId),
    storage.getCurrencySettings(userId),
  ]);
  // userId is left out so a file can't point at another account.
  const strip = <T extends { userId?: string | null }>(rows: T[]) => rows.map(({ userId: _u, ...r }) => r);
  return {
    app: "timetrakr",
    version: 2,
    exportedAt: new Date().toISOString(),
    projects: strip(p),
    entries: strip(e),
    withdrawals: strip(w),
    tdsEntries: strip(t),
    deductions: { ...deductions, userId: undefined },
    currency: { ...currency, userId: undefined },
  };
}

const chunks = <T,>(rows: T[], size = 100) =>
  Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, i * size + size));

export async function restoreBackup(userId: string, backup: Backup, dryRun: boolean) {
  const [p, e, w, t] = await Promise.all([
    storage.getProjects(userId),
    storage.getTimeEntries(userId),
    storage.getWithdrawals(userId),
    storage.getTdsEntries(userId),
  ]);
  const plan = planRestore(backup, {
    projects: p.map((x) => ({ id: x.id, name: x.name, upworkContractId: x.upworkContractId ?? null })),
    entries: e.map((x) => ({ id: x.id, projectId: x.projectId, minutes: x.minutes, date: new Date(x.date), description: x.description, externalId: x.externalId ?? null })),
    withdrawals: w.map((x) => ({ id: x.id, withdrawalDate: new Date(x.withdrawalDate), withdrawalAmount: Number(x.withdrawalAmount), externalId: x.externalId ?? null })),
    tdsEntries: t.map((x) => ({ id: x.id, deductorName: x.deductorName, date: new Date(x.date), amount: Number(x.amount) })),
  });

  const summary = {
    dryRun,
    added: { projects: plan.newProjects.length, entries: plan.newEntries.length, withdrawals: plan.newWithdrawals.length, tdsEntries: plan.newTds.length },
    skipped: plan.skipped,
  };
  if (dryRun) return summary;

  // New ids for everything added, so a backup from another account can never collide.
  const projectIds: Record<string, string> = { ...plan.projectMap };
  for (const pr of plan.newProjects) projectIds[pr.id] = randomUUID();

  for (const batch of chunks(plan.newProjects)) {
    await db.insert(projects).values(batch.map((pr) => ({
      id: projectIds[pr.id], userId, name: pr.name, rate: pr.rate, color: pr.color, type: pr.type,
      upworkContractId: pr.upworkContractId ?? null,
    })));
  }
  for (const batch of chunks(plan.newEntries)) {
    await db.insert(timeEntries).values(batch.map((en) => ({
      id: randomUUID(), userId, projectId: projectIds[en.projectId], minutes: en.minutes,
      inputFormat: en.inputFormat, rawInput: en.rawInput == null ? null : String(en.rawInput),
      date: en.date, description: en.description ?? null,
      grossUsd: en.grossUsd, deductionService: en.deductionService, deductionGst: en.deductionGst,
      deductionTds: en.deductionTds, deductionTransfer: en.deductionTransfer, deductionTotal: en.deductionTotal,
      netUsd: en.netUsd, netInr: en.netInr, exchangeRate: en.exchangeRate,
      externalId: en.externalId ?? null,
    }))).onConflictDoNothing();
  }
  for (const batch of chunks(plan.newWithdrawals)) {
    await db.insert(withdrawals).values(batch.map((wd) => ({
      id: randomUUID(), userId, netEarnings: wd.netEarnings, transactionFee: wd.transactionFee,
      withdrawalAmount: wd.withdrawalAmount, withdrawalDate: wd.withdrawalDate, paymentStatus: wd.paymentStatus,
      notes: wd.notes ?? null, externalId: wd.externalId ?? null,
    }))).onConflictDoNothing();
  }
  for (const batch of chunks(plan.newTds)) {
    await db.insert(tdsEntries).values(batch.map((td) => ({
      id: randomUUID(), userId, deductorName: td.deductorName, panNumber: td.panNumber ?? null,
      amount: td.amount, grossAmount: td.grossAmount, certificateNumber: td.certificateNumber ?? null,
      quarter: td.quarter, date: td.date,
    })));
  }
  return summary;
}
