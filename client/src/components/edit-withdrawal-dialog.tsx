import { useEffect, useState } from "react";
import type { Withdrawal } from "@shared/schema";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useUpdateWithdrawal } from "@/lib/hooks";
import { useToast } from "@/hooks/use-toast";

/** YYYY-MM-DD of a stored date, in India time (withdrawals are saved at IST midnight). */
const istYmd = (d: Date | string) => new Date(new Date(d).getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function EditWithdrawalDialog({
  withdrawal, open, onOpenChange,
}: { withdrawal: Withdrawal | null; open: boolean; onOpenChange: (open: boolean) => void }) {
  const update = useUpdateWithdrawal();
  const { toast } = useToast();
  const [amount, setAmount] = useState("");
  const [fee, setFee] = useState("");
  const [date, setDate] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!withdrawal) return;
    setAmount(String(withdrawal.netEarnings));
    setFee(String(withdrawal.transactionFee));
    setDate(istYmd(withdrawal.withdrawalDate));
    setNotes(withdrawal.notes ?? "");
    setError(null);
  }, [withdrawal]);

  const a = Number(amount);
  const f = Number(fee);
  const valid = a > 0 && f >= 0 && a > f;
  const synced = !!withdrawal?.externalId;

  async function save() {
    if (!withdrawal) return;
    if (!(a > 0)) return setError("Amount must be greater than 0");
    if (!(f >= 0)) return setError("Fee cannot be negative");
    if (a <= f) return setError("Amount must be more than the fee");
    if (!date) return setError("Pick a date");
    if (date > todayLocal()) return setError("Date cannot be in the future");
    try {
      await update.mutateAsync({
        id: withdrawal.id,
        netEarnings: a,
        transactionFee: f,
        withdrawalDate: new Date(`${date}T00:00:00+05:30`).toISOString(),
        notes: notes.trim() || null,
      });
      toast({ title: "Withdrawal updated" });
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the withdrawal");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle>Edit withdrawal</DialogTitle>
          <DialogDescription>
            {synced
              ? "This withdrawal came from Upwork. You can correct it here, but Upwork's figures are the record."
              : "Change the amount, fee, date or notes."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="edit-w-amount">Amount before fee ($)</Label>
              <Input id="edit-w-amount" type="number" step="0.01" min={0.01} value={amount}
                onChange={(e) => { setAmount(e.target.value); setError(null); }} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-w-fee">Fee ($)</Label>
              <Input id="edit-w-fee" type="number" step="0.01" min={0} value={fee}
                onChange={(e) => { setFee(e.target.value); setError(null); }} />
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            You receive <strong className="text-foreground">{valid ? usd(a - f) : "—"}</strong>
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="edit-w-date">Date</Label>
            <Input id="edit-w-date" type="date" max={todayLocal()} value={date}
              onChange={(e) => { setDate(e.target.value); setError(null); }} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-w-notes">Notes</Label>
            <Input id="edit-w-notes" maxLength={500} value={notes} placeholder="Payment reference or note"
              onChange={(e) => setNotes(e.target.value)} />
          </div>
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={update.isPending}>{update.isPending ? "Saving…" : "Save changes"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
