import { sql } from "drizzle-orm";
import { pgTable, text, varchar, real, timestamp, integer, boolean, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// Users defined first — all other tables reference it
export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  username: text("username").notNull().unique(),
  email: text("email"),
  fullName: text("full_name"),
  dateOfBirth: text("date_of_birth"),
  profilePicture: text("profile_picture"),
  password: text("password"),         // nullable — OAuth users have no password
  salt: text("salt"),                 // nullable — OAuth users have no salt
  googleId: text("google_id").unique(),
  githubId: text("github_id").unique(),
  availableFunds: real("available_funds"),
  reminderEnabled: boolean("reminder_enabled").notNull().default(false),
  planType: text("plan_type").notNull().default("free"),
  planExpiresAt: timestamp("plan_expires_at"),
  razorpaySubId: text("razorpay_sub_id"),
  // Upwork auto-sync: SHA-256 of the user's sync key (the key itself is never stored)
  syncTokenHash: text("sync_token_hash").unique(),
  syncTokenCreatedAt: timestamp("sync_token_created_at"),
  lastSyncAt: timestamp("last_sync_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const projects = pgTable("projects", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id"),           // nullable for backward compat; migration fills it
  name: text("name").notNull(),
  rate: real("rate").notNull(),
  color: text("color").notNull(),
  type: text("type").notNull().default("hourly"), // "hourly" or "fixed"
  upworkContractId: text("upwork_contract_id"),   // set when the project mirrors an Upwork contract
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const deductions = pgTable("deductions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").unique(),  // one settings row per user
  serviceFee: real("service_fee").notNull().default(10),
  tds: real("tds").notNull().default(0.1),
  gst: real("gst").notNull().default(18),
  transferFee: real("transfer_fee").notNull().default(0.99),
  isGstRegistered: boolean("is_gst_registered").notNull().default(false),
  taxSlabRate: real("tax_slab_rate").notNull().default(30), // no longer used; kept for old rows
  // Tax page choices (ENH-07)
  taxRegime: text("tax_regime").notNull().default("new"),          // "new" | "old"
  oldRegimeDeductions: real("old_regime_deductions").notNull().default(0), // 80C, 80D etc. (INR)
  use44ADA: boolean("use_44ada").notNull().default(false),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Advance tax instalments the user has marked as paid (ENH-07).
export const taxPayments = pgTable("tax_payments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  fyStart: integer("fy_start").notNull(),      // 2026 for FY 2026-27
  installment: integer("installment").notNull(), // 1–4
  amount: real("amount").notNull(),            // INR actually paid
  paidOn: timestamp("paid_on").notNull(),
  challan: text("challan"),                    // challan / BSR reference, optional
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [uniqueIndex("tax_payments_user_fy_inst_idx").on(t.userId, t.fyStart, t.installment)]);

export const currencySettings = pgTable("currency_settings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").unique(),  // one settings row per user
  usdToInr: real("usd_to_inr").notNull().default(84.0),
  // Upwork converts at the market rate minus a spread. Measured at 2.2% against
  // the app's live rate source from two real withdrawals (2 Oct 2026: 94.0664,
  // 30 Oct 2026: 93.0304).
  upworkMarginPercent: real("upwork_margin_percent").notNull().default(2.2),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const timeEntries = pgTable("time_entries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id"),           // nullable for backward compat
  projectId: varchar("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  minutes: integer("minutes").notNull(),
  inputFormat: text("input_format").notNull().default("hm"),
  rawInput: text("raw_input"),
  date: timestamp("date").notNull(),
  description: text("description"),

  // Snapshotted calculations
  grossUsd: real("gross_usd").notNull(),
  deductionService: real("deduction_service").notNull(),
  deductionGst: real("deduction_gst").notNull(),
  deductionTds: real("deduction_tds").notNull(),
  deductionTransfer: real("deduction_transfer").notNull(),
  deductionTotal: real("deduction_total").notNull(),
  netUsd: real("net_usd").notNull(),
  netInr: real("net_inr").notNull(),
  exchangeRate: real("exchange_rate").notNull(),

  // "upwork:<contractId>:<YYYY-MM-DD>" for entries created by the Upwork sync
  externalId: text("external_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [uniqueIndex("time_entries_user_external_idx").on(t.userId, t.externalId)]);

export const withdrawals = pgTable("Withdrawl", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id"),           // nullable for backward compat
  netEarnings: real("net_earnings").notNull(),
  transactionFee: real("transaction_fee").notNull().default(0.99),
  withdrawalAmount: real("withdrawal_amount").notNull(),
  withdrawalDate: timestamp("withdrawal_date").notNull(),
  paymentStatus: text("payment_status").notNull().default("pending"),
  notes: text("notes"),
  // "upwork:<recordId>" for withdrawals created or matched by the Upwork sync
  externalId: text("external_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [uniqueIndex("withdrawals_user_external_idx").on(t.userId, t.externalId)]);

export const tdsEntries = pgTable("tds_entries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id"),
  deductorName: text("deductor_name").notNull(),
  panNumber: text("pan_number"),
  amount: real("amount").notNull(),         // TDS amount in INR
  grossAmount: real("gross_amount").notNull(), // Gross invoice in INR
  certificateNumber: text("certificate_number"),
  quarter: text("quarter").notNull(),       // e.g. "Q1 FY2025-26"
  date: timestamp("date").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const webhookEvents = pgTable("webhook_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  eventId: text("event_id").notNull().unique(),
  eventType: text("event_type").notNull(),
  payload: text("payload").notNull(),
  processed: boolean("processed").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// ── Insert schemas (userId always omitted — set server-side from session) ──

// Latest date an entry may carry: today in India (UTC+14 covers every time zone).
const latestAllowedDate = () => new Date(Date.now() + 14 * 3600 * 1000);
const notInFuture = (d: Date) => d.getTime() <= latestAllowedDate().getTime();
const notTooOld = (d: Date) => d.getFullYear() >= 2000;

export const insertProjectSchema = createInsertSchema(projects).omit({
  id: true,
  userId: true,
  upworkContractId: true,
  createdAt: true,
}).extend({
  name: z.string().trim().min(1, "Project name is required").max(100, "Project name is too long"),
  rate: z.number().positive("Rate must be greater than 0").max(1_000_000, "Rate is too high"),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Colour must be a hex value like #6366f1"),
  type: z.enum(["hourly", "fixed"]).default("hourly"),
});

export const insertDeductionSchema = createInsertSchema(deductions).omit({
  id: true,
  userId: true,
  updatedAt: true,
}).extend({
  taxRegime: z.enum(["new", "old"]).optional(),
  oldRegimeDeductions: z.number().min(0).max(1_00_00_000).optional(),
  use44ADA: z.boolean().optional(),
});

export const insertTaxPaymentSchema = z.object({
  fyStart: z.number().int().min(2000).max(2100),
  installment: z.number().int().min(1).max(4),
  amount: z.number().min(0, "Amount cannot be negative").max(100_000_000),
  paidOn: z.coerce.date().refine((d) => d.getTime() <= Date.now() + 14 * 3600 * 1000, "Date cannot be in the future"),
  challan: z.string().trim().max(50).nullish(),
});
export type TaxPayment = typeof taxPayments.$inferSelect;

export const insertCurrencySettingsSchema = createInsertSchema(currencySettings).omit({
  id: true,
  userId: true,
  updatedAt: true,
}).extend({
  usdToInr: z.number().positive().optional(),
  upworkMarginPercent: z.number().min(0).max(10).optional(),
});

export const insertTimeEntrySchema = createInsertSchema(timeEntries).omit({
  id: true,
  userId: true,
  inputFormat: true,
  rawInput: true,
  grossUsd: true,
  deductionService: true,
  deductionGst: true,
  deductionTds: true,
  deductionTransfer: true,
  deductionTotal: true,
  netUsd: true,
  netInr: true,
  exchangeRate: true,
  externalId: true,
  createdAt: true,
}).extend({
  // A day has 1440 minutes. 0 is allowed only for fixed-price milestones (checked in the route).
  minutes: z.number().int().min(0).max(1440, "Cannot log more than 24 hours in a day").optional(),
  hours: z.number().min(0).max(24, "Cannot log more than 24 hours in a day").optional(),
  inputFormat: z.enum(["hm", "fractional"]).optional(),
  rawInput: z.union([z.string().max(20), z.number()]).optional(),
  date: z.coerce.date({ required_error: "Date is required" })
    .refine(notInFuture, "Date cannot be in the future")
    .refine(notTooOld, "Date is too far in the past"),
  description: z.string().max(500, "Description is too long").nullish(),
  manualGrossAmount: z.number().positive("Amount must be greater than 0").max(1_000_000).optional(),
}).superRefine((data, ctx) => {
  if (typeof data.minutes === "undefined" && typeof data.hours === "undefined") {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Provide minutes or hours",
      path: ["minutes"],
    });
  }
});

export const insertUserSchema = createInsertSchema(users).omit({
  id: true,
  syncTokenHash: true,
  syncTokenCreatedAt: true,
  lastSyncAt: true,
  createdAt: true,
});

export const insertWithdrawalSchema = createInsertSchema(withdrawals).omit({
  id: true,
  userId: true,
  externalId: true,
  createdAt: true,
}).extend({
  netEarnings: z.number().positive("Amount must be greater than 0").max(1_000_000, "Amount is too high"),
  transactionFee: z.number().min(0, "Fee cannot be negative").max(100, "Fee is too high").default(0.99),
  withdrawalAmount: z.number().positive("Amount after the fee must be greater than 0").max(1_000_000),
  withdrawalDate: z.coerce.date({ required_error: "Withdrawal date is required" })
    .refine(notInFuture, "Date cannot be in the future")
    .refine(notTooOld, "Date is too far in the past"),
  paymentStatus: z.enum(["pending", "received"]).default("pending"),
  notes: z.string().max(500, "Notes are too long").nullish(),
}).superRefine((d, ctx) => {
  if (Math.abs(d.netEarnings - d.transactionFee - d.withdrawalAmount) > 0.011) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["withdrawalAmount"], message: "Amount after the fee must equal amount minus fee" });
  }
});

// ── TypeScript types ──────────────────────────────────────────────────────

export type Project = typeof projects.$inferSelect;
export type InsertProject = z.infer<typeof insertProjectSchema>;

export type Deduction = typeof deductions.$inferSelect;
export type InsertDeduction = z.infer<typeof insertDeductionSchema>;

export type CurrencySetting = typeof currencySettings.$inferSelect;
export type InsertCurrencySetting = z.infer<typeof insertCurrencySettingsSchema>;

export type TimeEntry = typeof timeEntries.$inferSelect;
export type InsertTimeEntry = z.infer<typeof insertTimeEntrySchema>;

export type User = typeof users.$inferSelect;
export type InsertUser = z.infer<typeof insertUserSchema>;

export type Withdrawal = typeof withdrawals.$inferSelect;
export type InsertWithdrawal = z.infer<typeof insertWithdrawalSchema>;

export const insertTdsEntrySchema = createInsertSchema(tdsEntries).omit({
  id: true,
  userId: true,
  createdAt: true,
}).extend({
  deductorName: z.string().trim().min(1, "Deductor name is required").max(200),
  panNumber: z.string().trim().toUpperCase()
    .regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, "PAN must look like ABCDE1234F")
    .nullish().or(z.literal("").transform(() => null)),
  amount: z.number().min(0, "TDS cannot be negative").max(100_000_000),
  grossAmount: z.number().positive("Gross amount must be greater than 0").max(100_000_000),
  certificateNumber: z.string().trim().max(50).nullish(),
  quarter: z.string().regex(/^Q[1-4] FY ?\d{4}-\d{2}$/, "Quarter must look like Q1 FY 2026-27"),
  date: z.coerce.date().refine(notInFuture, "Date cannot be in the future").refine(notTooOld, "Date is too far in the past"),
}).superRefine((d, ctx) => {
  if (d.amount > d.grossAmount) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["amount"], message: "TDS cannot be more than the gross amount" });
  }
});

export type TdsEntry = typeof tdsEntries.$inferSelect;
export type InsertTdsEntry = z.infer<typeof insertTdsEntrySchema>;

export const insertWebhookEventSchema = createInsertSchema(webhookEvents).omit({
  id: true,
  createdAt: true,
});
export type WebhookEvent = typeof webhookEvents.$inferSelect;
export type InsertWebhookEvent = z.infer<typeof insertWebhookEventSchema>;
