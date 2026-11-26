// Advance tax instalments marked as paid (ENH-07).
import { and, eq } from "drizzle-orm";
import { db } from "./db.js";
import { taxPayments } from "../shared/schema.js";

export const listTaxPayments = (userId: string) =>
  db.select().from(taxPayments).where(eq(taxPayments.userId, userId));

/** Marks an instalment paid, or updates the saved payment for it. */
export async function upsertTaxPayment(userId: string, p: { fyStart: number; installment: number; amount: number; paidOn: Date; challan?: string | null }) {
  const values = { userId, fyStart: p.fyStart, installment: p.installment, amount: p.amount, paidOn: p.paidOn, challan: p.challan ?? null };
  const [row] = await db.insert(taxPayments).values(values)
    .onConflictDoUpdate({
      target: [taxPayments.userId, taxPayments.fyStart, taxPayments.installment],
      set: { amount: values.amount, paidOn: values.paidOn, challan: values.challan },
    })
    .returning();
  return row;
}

export async function deleteTaxPayment(userId: string, fyStart: number, installment: number): Promise<boolean> {
  const deleted = await db.delete(taxPayments)
    .where(and(eq(taxPayments.userId, userId), eq(taxPayments.fyStart, fyStart), eq(taxPayments.installment, installment)))
    .returning({ id: taxPayments.id });
  return deleted.length > 0;
}
