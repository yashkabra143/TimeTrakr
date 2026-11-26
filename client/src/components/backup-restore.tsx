import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Download, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

interface RestoreSummary {
  dryRun: boolean;
  added: { projects: number; entries: number; withdrawals: number; tdsEntries: number };
  skipped: { projects: number; entries: number; withdrawals: number; tdsEntries: number; entriesWithoutProject: number };
}

async function postRestore(body: unknown, dryRun: boolean): Promise<RestoreSummary> {
  const r = await fetch(`/api/restore${dryRun ? "?dryRun=1" : ""}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => null);
  if (r.status === 413) throw new Error("The file is too large to restore in one go (limit 2 MB).");
  if (!r.ok) throw new Error(data?.message || "Restore failed");
  return data;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Backup (download everything) and Restore (add what's missing from a file). ENH-04. */
export function BackupRestore() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ name: string; body: unknown; preview: RestoreSummary } | null>(null);

  async function exportBackup() {
    setBusy(true);
    try {
      const r = await fetch("/api/backup");
      if (!r.ok) throw new Error("Could not create the backup");
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `timetrakr-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast({ title: "Export failed", description: e instanceof Error ? e.message : undefined, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  async function pickFile(file: File) {
    setBusy(true);
    try {
      let body: unknown;
      try { body = JSON.parse(await file.text()); } catch { throw new Error("That file isn't valid JSON."); }
      const preview = await postRestore(body, true);
      setPending({ name: file.name, body, preview });
    } catch (e) {
      toast({ title: "Can't restore this file", description: e instanceof Error ? e.message : undefined, variant: "destructive" });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function confirmRestore() {
    if (!pending) return;
    setBusy(true);
    try {
      const done = await postRestore(pending.body, false);
      await Promise.all(["projects", "entries", "withdrawals", "balance", "/api/tds-entries"].map((k) => qc.invalidateQueries({ queryKey: [k] })));
      const a = done.added;
      toast({ title: "Restore complete", description: `Added ${plural(a.projects, "project")}, ${plural(a.entries, "entry", "entries")}, ${plural(a.withdrawals, "withdrawal")}, ${plural(a.tdsEntries, "TDS certificate")}.` });
      setPending(null);
    } catch (e) {
      toast({ title: "Restore failed", description: e instanceof Error ? e.message : undefined, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  const p = pending?.preview;
  const nothingToAdd = p && p.added.projects + p.added.entries + p.added.withdrawals + p.added.tdsEntries === 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={exportBackup} disabled={busy} data-testid="button-export">
          <Download className="w-3.5 h-3.5 mr-2" /> Export backup
        </Button>
        <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={busy}>
          <Upload className="w-3.5 h-3.5 mr-2" /> Restore from file
        </Button>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" aria-label="Backup file to restore"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) pickFile(f); }} />
      </div>
      <p className="text-xs text-muted-foreground">
        The backup includes projects, time entries, withdrawals, TDS certificates and settings. Restoring only adds records
        that aren't already here; it never changes or deletes anything.
      </p>

      {pending && p && (
        <div className="rounded-xl border border-border/60 bg-muted/30 p-4 space-y-3" role="region" aria-label="Restore preview">
          <p className="text-sm font-semibold">Restore from {pending.name}</p>
          {nothingToAdd ? (
            <p className="text-sm text-muted-foreground">Everything in this file is already in your account. Nothing to add.</p>
          ) : (
            <ul className="text-sm list-disc pl-5 space-y-0.5">
              <li>{plural(p.added.projects, "project")} to add</li>
              <li>{plural(p.added.entries, "time entry", "time entries")} to add</li>
              <li>{plural(p.added.withdrawals, "withdrawal")} to add</li>
              <li>{plural(p.added.tdsEntries, "TDS certificate")} to add</li>
            </ul>
          )}
          <p className="text-xs text-muted-foreground">
            Already here, skipped: {p.skipped.projects} projects, {p.skipped.entries} entries, {p.skipped.withdrawals} withdrawals, {p.skipped.tdsEntries} certificates.
            {p.skipped.entriesWithoutProject > 0 && ` ${plural(p.skipped.entriesWithoutProject, "entry", "entries")} skipped because their project isn't in the file.`}
          </p>
          <div className="flex gap-2">
            {!nothingToAdd && <Button onClick={confirmRestore} disabled={busy}>{busy ? "Restoring…" : "Restore"}</Button>}
            <Button variant="outline" onClick={() => setPending(null)} disabled={busy}>{nothingToAdd ? "Close" : "Cancel"}</Button>
          </div>
        </div>
      )}
    </div>
  );
}
