// Backup restore planner (ENH-04). Pure: takes a backup file and the user's
// current rows, and works out what to add. Restore only ADDS missing records;
// it never changes or deletes what is already there, so running it twice is safe.
import { z } from "zod";

const num = z.coerce.number();
const date = z.coerce.date();
const id = z.string().min(1).max(100);

const projectRow = z.object({
  id, name: z.string().trim().min(1).max(100), rate: num.positive().max(1_000_000),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).catch("#6366f1"),
  type: z.enum(["hourly", "fixed"]).catch("hourly"),
  upworkContractId: z.string().max(40).nullish(),
}).passthrough();

const entryRow = z.object({
  id, projectId: id, minutes: z.coerce.number().int().min(0).max(1440), date,
  inputFormat: z.enum(["hm", "fractional"]).catch("hm"),
  rawInput: z.union([z.string(), z.number()]).nullish(),
  description: z.string().max(500).nullish(),
  grossUsd: num.min(0), deductionService: num.min(0).catch(0), deductionGst: num.min(0).catch(0),
  deductionTds: num.min(0).catch(0), deductionTransfer: num.min(0).catch(0), deductionTotal: num.min(0).catch(0),
  netUsd: num.min(0), netInr: num.min(0).catch(0), exchangeRate: num.min(0).catch(0),
  externalId: z.string().max(100).nullish(),
}).passthrough();

const withdrawalRow = z.object({
  id, netEarnings: num.positive(), transactionFee: num.min(0).catch(0), withdrawalAmount: num.min(0),
  withdrawalDate: date, paymentStatus: z.enum(["pending", "received"]).catch("pending"),
  notes: z.string().max(500).nullish(), externalId: z.string().max(100).nullish(),
}).passthrough();

const tdsRow = z.object({
  id, deductorName: z.string().trim().min(1).max(200), panNumber: z.string().max(10).nullish(),
  amount: num.min(0), grossAmount: num.positive(), certificateNumber: z.string().max(50).nullish(),
  quarter: z.string().max(20), date,
}).passthrough();

/** Accepts this app's backups, including the older file with only projects and entries. */
export const backupSchema = z.object({
  app: z.string().optional(),
  version: z.number().optional(),
  projects: z.array(projectRow).max(500).default([]),
  entries: z.array(entryRow).max(20_000).default([]),
  withdrawals: z.array(withdrawalRow).max(5_000).default([]),
  tdsEntries: z.array(tdsRow).max(5_000).default([]),
}).passthrough();

export type Backup = z.infer<typeof backupSchema>;

export interface CurrentState {
  projects: { id: string; name: string; upworkContractId: string | null }[];
  entries: { id: string; projectId: string; minutes: number; date: Date; description: string | null; externalId: string | null }[];
  withdrawals: { id: string; withdrawalDate: Date; withdrawalAmount: number; externalId: string | null }[];
  tdsEntries: { id: string; deductorName: string; date: Date; amount: number }[];
}

export interface RestorePlan {
  /** Backup project id → existing project id, for projects already here. */
  projectMap: Record<string, string>;
  newProjects: Backup["projects"];
  newEntries: Backup["entries"];
  newWithdrawals: Backup["withdrawals"];
  newTds: Backup["tdsEntries"];
  skipped: { projects: number; entries: number; withdrawals: number; tdsEntries: number; entriesWithoutProject: number };
}

const day = (d: Date) => new Date(d.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10); // India day
const cents = (n: number) => Math.round(n * 100);

export function planRestore(backup: Backup, state: CurrentState): RestorePlan {
  const plan: RestorePlan = {
    projectMap: {}, newProjects: [], newEntries: [], newWithdrawals: [], newTds: [],
    skipped: { projects: 0, entries: 0, withdrawals: 0, tdsEntries: 0, entriesWithoutProject: 0 },
  };

  // Projects: same id, same Upwork contract, or same name (case-insensitive) = already here.
  for (const p of backup.projects) {
    const match =
      state.projects.find((x) => x.id === p.id) ??
      (p.upworkContractId ? state.projects.find((x) => x.upworkContractId === p.upworkContractId) : undefined) ??
      state.projects.find((x) => x.name.trim().toLowerCase() === p.name.trim().toLowerCase());
    if (match) { plan.projectMap[p.id] = match.id; plan.skipped.projects++; }
    else plan.newProjects.push(p);
  }
  const knownProject = new Set([...Object.keys(plan.projectMap), ...plan.newProjects.map((p) => p.id)]);

  // Entries: same id, same Upwork id, or same project + day + minutes + description = already here.
  const entryIds = new Set(state.entries.map((e) => e.id));
  const extIds = new Set(state.entries.map((e) => e.externalId).filter(Boolean) as string[]);
  const entryKey = (projectId: string, d: Date, minutes: number, desc: string | null | undefined) =>
    `${projectId}|${day(d)}|${minutes}|${(desc ?? "").trim()}`;
  const entryKeys = new Set(state.entries.map((e) => entryKey(e.projectId, e.date, e.minutes, e.description)));
  for (const e of backup.entries) {
    if (!knownProject.has(e.projectId)) { plan.skipped.entriesWithoutProject++; continue; }
    const target = plan.projectMap[e.projectId] ?? e.projectId;
    const key = entryKey(target, e.date, e.minutes, e.description);
    if (entryIds.has(e.id) || (e.externalId && extIds.has(e.externalId)) || entryKeys.has(key)) { plan.skipped.entries++; continue; }
    entryKeys.add(key);
    plan.newEntries.push(e);
  }

  // Withdrawals: same id, same Upwork id, or same day + amount = already here.
  const wIds = new Set(state.withdrawals.map((w) => w.id));
  const wExt = new Set(state.withdrawals.map((w) => w.externalId).filter(Boolean) as string[]);
  const wKeys = new Set(state.withdrawals.map((w) => `${day(w.withdrawalDate)}|${cents(w.withdrawalAmount)}`));
  for (const w of backup.withdrawals) {
    const key = `${day(w.withdrawalDate)}|${cents(w.withdrawalAmount)}`;
    if (wIds.has(w.id) || (w.externalId && wExt.has(w.externalId)) || wKeys.has(key)) { plan.skipped.withdrawals++; continue; }
    wKeys.add(key);
    plan.newWithdrawals.push(w);
  }

  // TDS certificates: same id, or same deductor + day + amount = already here.
  const tIds = new Set(state.tdsEntries.map((t) => t.id));
  const tKey = (name: string, d: Date, amount: number) => `${name.trim().toLowerCase()}|${day(d)}|${cents(amount)}`;
  const tKeys = new Set(state.tdsEntries.map((t) => tKey(t.deductorName, t.date, t.amount)));
  for (const t of backup.tdsEntries) {
    const key = tKey(t.deductorName, t.date, t.amount);
    if (tIds.has(t.id) || tKeys.has(key)) { plan.skipped.tdsEntries++; continue; }
    tKeys.add(key);
    plan.newTds.push(t);
  }

  return plan;
}
