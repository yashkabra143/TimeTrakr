import {
  projects,
  deductions,
  currencySettings,
  timeEntries,
  tdsEntries,
  users,
  withdrawals,
  webhookEvents,
  type Project,
  type InsertProject,
  type Deduction,
  type InsertDeduction,
  type CurrencySetting,
  type InsertCurrencySetting,
  type TimeEntry,
  type InsertTimeEntry,
  type TdsEntry,
  type InsertTdsEntry,
  type User,
  type InsertUser,
  type Withdrawal,
  type InsertWithdrawal,
  type WebhookEvent,
} from "../shared/schema.js";
import { db } from "./db.js";
import { eq, desc, and, isNull, isNotNull, sql } from "drizzle-orm";
import { neon } from "@neondatabase/serverless";

export interface IStorage {
  // Projects (all scoped to userId)
  getProjects(userId: string): Promise<Project[]>;
  getProject(id: string, userId: string): Promise<Project | undefined>;
  createProject(project: InsertProject, userId: string): Promise<Project>;
  updateProject(id: string, project: Partial<InsertProject>, userId: string): Promise<Project | undefined>;
  deleteProject(id: string, userId: string): Promise<boolean>;

  // Deductions (auto-created per user with defaults)
  getDeductions(userId: string): Promise<Deduction>;
  updateDeductions(userId: string, deductions: Partial<InsertDeduction>): Promise<Deduction>;

  // Currency Settings (auto-created per user with defaults)
  getCurrencySettings(userId: string): Promise<CurrencySetting>;
  updateCurrencySettings(userId: string, settings: Partial<InsertCurrencySetting>): Promise<CurrencySetting>;

  // Time Entries (all scoped to userId)
  getTimeEntries(userId: string): Promise<TimeEntry[]>;
  getTimeEntry(id: string, userId: string): Promise<TimeEntry | undefined>;
  createTimeEntry(entry: InsertTimeEntry & {
    userId: string;
    grossUsd: number;
    deductionService: number;
    deductionGst: number;
    deductionTds: number;
    deductionTransfer: number;
    deductionTotal: number;
    netUsd: number;
    netInr: number;
    exchangeRate: number;
  }): Promise<TimeEntry>;
  updateTimeEntry(id: string, userId: string, values: Partial<typeof timeEntries.$inferInsert>): Promise<TimeEntry | undefined>;
  deleteTimeEntry(id: string, userId: string): Promise<boolean>;

  // TDS Entries (Indian client TDS certificates)
  getTdsEntries(userId: string): Promise<TdsEntry[]>;
  createTdsEntry(entry: InsertTdsEntry, userId: string): Promise<TdsEntry>;
  deleteTdsEntry(id: string, userId: string): Promise<boolean>;

  // Users
  getUser(username: string): Promise<User | undefined>;
  getUserById(id: string): Promise<User | undefined>;
  getUsersWithRemindersEnabled(): Promise<User[]>;
  getUserByEmail(email: string): Promise<User | undefined>;
  createUser(user: Partial<InsertUser> & { username: string }): Promise<User>;
  updateUser(id: string, user: Partial<InsertUser>): Promise<User | undefined>;
  findOrCreateOAuthUser(profile: {
    provider: "google" | "github";
    id: string;
    email?: string | null;
    name?: string | null;
    picture?: string | null;
  }): Promise<User>;

  // Withdrawals (all scoped to userId)
  getWithdrawals(userId: string): Promise<Withdrawal[]>;
  getWithdrawal(id: string, userId: string): Promise<Withdrawal | undefined>;
  createWithdrawal(withdrawal: InsertWithdrawal, userId: string): Promise<Withdrawal>;
  updateWithdrawalStatus(id: string, status: string, userId: string): Promise<Withdrawal | undefined>;
  updateWithdrawal(id: string, userId: string, values: Partial<typeof withdrawals.$inferInsert>): Promise<Withdrawal | undefined>;
  deleteWithdrawal(id: string, userId: string): Promise<boolean>;

  // Subscriptions / Webhook events
  updateUserPlan(userId: string, planType: string, planExpiresAt: Date | null, razorpaySubId: string | null): Promise<User | undefined>;
  getWebhookEvent(eventId: string): Promise<WebhookEvent | undefined>;
  createWebhookEvent(event: { eventId: string; eventType: string; payload: string; processed: boolean }): Promise<WebhookEvent>;
  getUserByRazorpaySubId(subId: string): Promise<User | undefined>;

  // Balance
  getBalance(userId: string): Promise<{ totalEarnings: number; totalWithdrawn: number; availableBalance: number; availableFunds: number | null }>;
  setAvailableFunds(userId: string, amount: number): Promise<void>;
}

export class DatabaseStorage implements IStorage {

  // ── Projects ──────────────────────────────────────────────────────────────

  async getProjects(userId: string): Promise<Project[]> {
    return await db.select().from(projects).where(eq(projects.userId, userId));
  }

  async getProject(id: string, userId: string): Promise<Project | undefined> {
    const [project] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, id), eq(projects.userId, userId)));
    return project ?? undefined;
  }

  async createProject(insertProject: InsertProject, userId: string): Promise<Project> {
    const [project] = await db
      .insert(projects)
      .values({ ...insertProject, userId })
      .returning();
    return project;
  }

  async updateProject(id: string, updateData: Partial<InsertProject>, userId: string): Promise<Project | undefined> {
    const [project] = await db
      .update(projects)
      .set(updateData)
      .where(and(eq(projects.id, id), eq(projects.userId, userId)))
      .returning();
    return project ?? undefined;
  }

  async deleteProject(id: string, userId: string): Promise<boolean> {
    const deleted = await db.delete(projects).where(and(eq(projects.id, id), eq(projects.userId, userId))).returning({ id: projects.id });
    return deleted.length > 0;
  }

  // ── Deductions (auto-create defaults per user) ────────────────────────────

  async getDeductions(userId: string): Promise<Deduction> {
    const select = () => db.select().from(deductions)
      .where(eq(deductions.userId, userId))
      .orderBy(desc(deductions.updatedAt))
      .limit(1);
    const [existing] = await select();
    if (existing) return existing;
    // Auto-create defaults. user_id is unique, so two parallel first requests
    // can't create two rows: the loser's insert is ignored and it re-reads.
    const [created] = await db
      .insert(deductions)
      .values({ userId, serviceFee: 10, tds: 0.1, gst: 18, transferFee: 0.99 })
      .onConflictDoNothing()
      .returning();
    return created ?? (await select())[0];
  }

  async updateDeductions(userId: string, updateData: Partial<InsertDeduction>): Promise<Deduction> {
    const existing = await this.getDeductions(userId);
    const [updated] = await db
      .update(deductions)
      .set({ ...updateData, updatedAt: new Date() })
      .where(eq(deductions.id, existing.id))
      .returning();
    return updated;
  }

  // ── Currency Settings (auto-create defaults per user) ─────────────────────

  async getCurrencySettings(userId: string): Promise<CurrencySetting> {
    const select = () => db.select().from(currencySettings)
      .where(eq(currencySettings.userId, userId))
      .orderBy(desc(currencySettings.updatedAt))
      .limit(1);
    const [existing] = await select();
    if (existing) return existing;
    // Auto-create defaults (see getDeductions for why onConflictDoNothing).
    const [created] = await db
      .insert(currencySettings)
      .values({ userId, usdToInr: 84.0 })
      .onConflictDoNothing()
      .returning();
    return created ?? (await select())[0];
  }

  async updateCurrencySettings(userId: string, updateData: Partial<InsertCurrencySetting>): Promise<CurrencySetting> {
    const existing = await this.getCurrencySettings(userId);
    const [updated] = await db
      .update(currencySettings)
      .set({ ...updateData, updatedAt: new Date() })
      .where(eq(currencySettings.id, existing.id))
      .returning();
    return updated;
  }

  // ── Time Entries ──────────────────────────────────────────────────────────

  async getTimeEntries(userId: string): Promise<TimeEntry[]> {
    try {
      return await db
        .select()
        .from(timeEntries)
        .where(eq(timeEntries.userId, userId))
        .orderBy(desc(timeEntries.date));
    } catch (error: any) {
      // Handle old schema without minutes column
      if (error?.message?.includes('column "minutes" does not exist') || error?.code === "42703") {
        console.warn("[STORAGE] Detected old schema, using migration-compatible query");
        if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL required");
        const rawSql = neon(process.env.DATABASE_URL);
        const result = await rawSql`
          SELECT
            id,
            user_id as "userId",
            project_id as "projectId",
            COALESCE(minutes, ROUND(COALESCE(hours, 0) * 60))::integer as minutes,
            COALESCE(input_format, 'fractional') as "inputFormat",
            COALESCE(raw_input, hours::text) as "rawInput",
            date, description,
            gross_usd as "grossUsd",
            deduction_service as "deductionService",
            deduction_gst as "deductionGst",
            deduction_tds as "deductionTds",
            deduction_transfer as "deductionTransfer",
            deduction_total as "deductionTotal",
            net_usd as "netUsd",
            net_inr as "netInr",
            exchange_rate as "exchangeRate",
            created_at as "createdAt"
          FROM time_entries
          WHERE user_id = ${userId}
          ORDER BY date DESC
        `;
        return result as TimeEntry[];
      }
      throw error;
    }
  }

  async getTimeEntry(id: string, userId: string): Promise<TimeEntry | undefined> {
    const [entry] = await db
      .select()
      .from(timeEntries)
      .where(and(eq(timeEntries.id, id), eq(timeEntries.userId, userId)));
    return entry ?? undefined;
  }

  async createTimeEntry(entry: InsertTimeEntry & {
    userId: string;
    grossUsd: number;
    deductionService: number;
    deductionGst: number;
    deductionTds: number;
    deductionTransfer: number;
    deductionTotal: number;
    netUsd: number;
    netInr: number;
    exchangeRate: number;
  }): Promise<TimeEntry> {
    // Destructure out Zod-only fields that aren't real DB columns,
    // and fields whose Zod types differ from the DB column types
    const { hours, manualGrossAmount, minutes, rawInput, ...rest } = entry;
    const [newEntry] = await db
      .insert(timeEntries)
      .values({
        ...rest,
        minutes: minutes ?? Math.round((hours ?? 0) * 60),
        rawInput: rawInput != null ? String(rawInput) : null,
      })
      .returning();
    return newEntry;
  }

  async updateTimeEntry(id: string, userId: string, values: Partial<typeof timeEntries.$inferInsert>): Promise<TimeEntry | undefined> {
    const { id: _id, userId: _u, createdAt: _c, ...safe } = values;
    const [updated] = await db.update(timeEntries).set(safe)
      .where(and(eq(timeEntries.id, id), eq(timeEntries.userId, userId)))
      .returning();
    return updated ?? undefined;
  }

  async deleteTimeEntry(id: string, userId: string): Promise<boolean> {
    const deleted = await db.delete(timeEntries).where(and(eq(timeEntries.id, id), eq(timeEntries.userId, userId))).returning({ id: timeEntries.id });
    return deleted.length > 0;
  }

  // ── Users ─────────────────────────────────────────────────────────────────

  async getUser(username: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.username, username));
    return user ?? undefined;
  }

  async getUserById(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user ?? undefined;
  }

  async getUsersWithRemindersEnabled(): Promise<User[]> {
    return await db
      .select()
      .from(users)
      .where(and(isNotNull(users.email), eq(users.reminderEnabled, true)));
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.email, email));
    return user ?? undefined;
  }

  async createUser(user: Partial<InsertUser> & { username: string }): Promise<User> {
    const [newUser] = await db.insert(users).values(user as any).returning();
    return newUser;
  }

  async updateUser(id: string, user: Partial<InsertUser>): Promise<User | undefined> {
    const [updatedUser] = await db.update(users).set(user).where(eq(users.id, id)).returning();
    return updatedUser ?? undefined;
  }

  async findOrCreateOAuthUser(profile: {
    provider: "google" | "github";
    id: string;
    email?: string | null;
    name?: string | null;
    picture?: string | null;
  }): Promise<User> {
    const { provider, id, email, name, picture } = profile;

    // 1. Find existing user by provider ID
    const providerField = provider === "google" ? users.googleId : users.githubId;
    const [existing] = await db.select().from(users).where(eq(providerField, id));
    if (existing) {
      // Refresh profile picture / name if changed
      const [updated] = await db
        .update(users)
        .set({ profilePicture: picture ?? existing.profilePicture, fullName: name ?? existing.fullName })
        .where(eq(users.id, existing.id))
        .returning();
      return updated;
    }

    // 2. Link to existing account if same email
    if (email) {
      const [emailUser] = await db.select().from(users).where(eq(users.email, email));
      if (emailUser) {
        const linkData = provider === "google" ? { googleId: id } : { githubId: id };
        const [linked] = await db
          .update(users)
          .set({ ...linkData, profilePicture: picture ?? emailUser.profilePicture })
          .where(eq(users.id, emailUser.id))
          .returning();
        return linked;
      }
    }

    // 3. Link to seed account (password-registered user with no email/OAuth yet)
    const [seedUser] = await db
      .select()
      .from(users)
      .where(and(isNull(users.email), isNull(users.googleId), isNull(users.githubId)))
      .limit(1);

    if (seedUser) {
      const linkData = provider === "google" ? { googleId: id } : { githubId: id };
      const [linked] = await db
        .update(users)
        .set({
          ...linkData,
          email: email ?? null,
          fullName: name ?? seedUser.fullName,
          profilePicture: picture ?? seedUser.profilePicture,
        })
        .where(eq(users.id, seedUser.id))
        .returning();
      return linked;
    }

    // 4. Create new user — derive a unique username
    let base = name
      ? name.toLowerCase().replace(/\s+/g, "_").replace(/[^a-z0-9_]/g, "").slice(0, 20)
      : (email?.split("@")[0] ?? provider);
    if (!base || base.length < 3) base = provider + "_user";

    let username = base;
    let attempt = 0;
    while (await this.getUser(username)) {
      attempt++;
      username = `${base}${attempt}`;
    }

    const createData: Record<string, unknown> = {
      username,
      email: email ?? null,
      fullName: name ?? null,
      profilePicture: picture ?? null,
    };
    if (provider === "google") createData.googleId = id;
    else createData.githubId = id;

    const [newUser] = await db.insert(users).values(createData as any).returning();
    return newUser;
  }

  // ── Withdrawals ───────────────────────────────────────────────────────────

  async getWithdrawals(userId: string): Promise<Withdrawal[]> {
    return await db
      .select()
      .from(withdrawals)
      .where(eq(withdrawals.userId, userId))
      .orderBy(desc(withdrawals.withdrawalDate));
  }

  async getWithdrawal(id: string, userId: string): Promise<Withdrawal | undefined> {
    const [withdrawal] = await db
      .select()
      .from(withdrawals)
      .where(and(eq(withdrawals.id, id), eq(withdrawals.userId, userId)));
    return withdrawal ?? undefined;
  }

  async createWithdrawal(withdrawal: InsertWithdrawal, userId: string): Promise<Withdrawal> {
    const [newWithdrawal] = await db
      .insert(withdrawals)
      .values({ ...withdrawal, userId })
      .returning();
    return newWithdrawal;
  }

  async updateWithdrawalStatus(id: string, status: string, userId: string): Promise<Withdrawal | undefined> {
    const [updated] = await db
      .update(withdrawals)
      .set({ paymentStatus: status })
      .where(and(eq(withdrawals.id, id), eq(withdrawals.userId, userId)))
      .returning();
    return updated ?? undefined;
  }

  async updateWithdrawal(id: string, userId: string, values: Partial<typeof withdrawals.$inferInsert>): Promise<Withdrawal | undefined> {
    const { id: _id, userId: _u, externalId: _e, createdAt: _c, ...safe } = values;
    const [updated] = await db.update(withdrawals).set(safe)
      .where(and(eq(withdrawals.id, id), eq(withdrawals.userId, userId)))
      .returning();
    return updated ?? undefined;
  }

  async deleteWithdrawal(id: string, userId: string): Promise<boolean> {
    const deleted = await db.delete(withdrawals).where(and(eq(withdrawals.id, id), eq(withdrawals.userId, userId))).returning({ id: withdrawals.id });
    return deleted.length > 0;
  }

  // ── TDS Entries ───────────────────────────────────────────────────────────
  async getTdsEntries(userId: string): Promise<TdsEntry[]> {
    return await db.select().from(tdsEntries).where(eq(tdsEntries.userId, userId)).orderBy(desc(tdsEntries.date));
  }

  async createTdsEntry(entry: InsertTdsEntry, userId: string): Promise<TdsEntry> {
    const [created] = await db.insert(tdsEntries).values({ ...entry, userId }).returning();
    return created;
  }

  async deleteTdsEntry(id: string, userId: string): Promise<boolean> {
    const deleted = await db.delete(tdsEntries).where(and(eq(tdsEntries.id, id), eq(tdsEntries.userId, userId))).returning({ id: tdsEntries.id });
    return deleted.length > 0;
  }

  // ── Subscriptions / Webhook events ───────────────────────────────────────

  async updateUserPlan(userId: string, planType: string, planExpiresAt: Date | null, razorpaySubId: string | null): Promise<User | undefined> {
    const [updated] = await db
      .update(users)
      .set({ planType, planExpiresAt, razorpaySubId })
      .where(eq(users.id, userId))
      .returning();
    return updated ?? undefined;
  }

  async getWebhookEvent(eventId: string): Promise<WebhookEvent | undefined> {
    const [event] = await db
      .select()
      .from(webhookEvents)
      .where(eq(webhookEvents.eventId, eventId));
    return event ?? undefined;
  }

  async createWebhookEvent(event: { eventId: string; eventType: string; payload: string; processed: boolean }): Promise<WebhookEvent> {
    const [created] = await db
      .insert(webhookEvents)
      .values(event)
      .returning();
    return created;
  }

  async getUserByRazorpaySubId(subId: string): Promise<User | undefined> {
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.razorpaySubId, subId));
    return user ?? undefined;
  }

  // ── Balance ───────────────────────────────────────────────────────────────

  async getBalance(userId: string): Promise<{ totalEarnings: number; totalWithdrawn: number; availableBalance: number; availableFunds: number | null }> {
    const [[earningsRow], [withdrawnRow], userRow] = await Promise.all([
      db.select({ total: sql<number>`coalesce(sum(${timeEntries.netUsd}), 0)` })
        .from(timeEntries)
        .where(eq(timeEntries.userId, userId)),
      db.select({ total: sql<number>`coalesce(sum(${withdrawals.netEarnings}), 0)` })
        .from(withdrawals)
        .where(eq(withdrawals.userId, userId)),
      db.select({ availableFunds: users.availableFunds })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1),
    ]);
    const totalEarnings  = Number(earningsRow.total);
    const totalWithdrawn = Number(withdrawnRow.total);
    const availableFunds = userRow[0]?.availableFunds ?? null;
    return { totalEarnings, totalWithdrawn, availableBalance: Math.max(0, totalEarnings - totalWithdrawn), availableFunds };
  }

  async setAvailableFunds(userId: string, amount: number): Promise<void> {
    await db.update(users).set({ availableFunds: amount }).where(eq(users.id, userId));
  }
}

export const storage = new DatabaseStorage();
