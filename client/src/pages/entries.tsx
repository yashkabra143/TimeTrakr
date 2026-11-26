import { useMemo, useState } from "react";
import { format } from "date-fns";
import { Pencil, Trash2, Search, X } from "lucide-react";
import { useTimeEntries, useProjects, useDeleteTimeEntry } from "@/lib/hooks";
import { formatMinutesReadable } from "@shared/time";
import { displayNet } from "@shared/money";
import { EditEntryDialog } from "@/components/edit-entry-dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";

const PAGE_SIZE = 25;
const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
/** Calendar day in India for a stored entry date (saved at IST midnight). */
const istYmd = (d: Date | string) => new Date(new Date(d).getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

export default function EntriesPage() {
  const { data: entries = [], isLoading } = useTimeEntries();
  const { data: projects = [] } = useProjects();
  const deleteEntry = useDeleteTimeEntry();
  const { toast } = useToast();

  const [query, setQuery] = useState("");
  const [projectId, setProjectId] = useState("all");
  const [source, setSource] = useState<"all" | "upwork" | "manual">("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const projectName = (id: string) => projects.find((p) => p.id === id)?.name ?? "Unknown project";
  const rangeInvalid = !!from && !!to && from > to;

  const filtered = useMemo(() => {
    if (rangeInvalid) return [];
    const q = query.trim().toLowerCase();
    return entries
      .filter((e) => {
        const day = istYmd(e.date);
        if (projectId !== "all" && e.projectId !== projectId) return false;
        if (source === "upwork" && !e.externalId) return false;
        if (source === "manual" && e.externalId) return false;
        if (from && day < from) return false;
        if (to && day > to) return false;
        if (q) {
          const hay = `${projectName(e.projectId)} ${e.description ?? ""} ${day}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [entries, projects, query, projectId, source, from, to, rangeInvalid]);

  const totals = useMemo(() => filtered.reduce((t, e) => ({
    minutes: t.minutes + (e.minutes || 0),
    gross: t.gross + (e.grossUsd || 0),
    deductions: t.deductions + (e.deductionTotal || 0),
    netInr: t.netInr + (e.netInr || 0),
  }), { minutes: 0, gross: 0, deductions: 0, netInr: 0 }), [filtered]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const visible = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const anyFilter = query || projectId !== "all" || source !== "all" || from || to;
  const resetPage = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); };

  const deleting = entries.find((e) => e.id === deletingId);

  return (
    <div className="space-y-6 pb-8">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary mb-1" style={{ fontFamily: "'DM Mono', monospace" }}>
          All Entries
        </p>
        <h1 className="text-3xl font-bold tracking-tight" style={{ fontFamily: "'Syne', sans-serif" }}>Time Entries</h1>
        <p className="text-sm text-muted-foreground mt-0.5" style={{ fontFamily: "'Manrope', sans-serif" }}>
          Search, edit or delete any entry you've logged.
        </p>
      </div>

      {/* Filters */}
      <div className="bg-card border border-border/60 rounded-2xl p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_auto_auto] items-end">
        <div className="space-y-1">
          <label htmlFor="entries-search" className="text-xs font-semibold text-muted-foreground">Search</label>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
            <Input id="entries-search" className="pl-9" placeholder="Project, description or date (2026-11-17)"
              value={query} onChange={(e) => resetPage(setQuery)(e.target.value)} />
          </div>
        </div>
        <div className="space-y-1">
          <label className="text-xs font-semibold text-muted-foreground" id="entries-project-label">Project</label>
          <Select value={projectId} onValueChange={resetPage(setProjectId)}>
            <SelectTrigger aria-labelledby="entries-project-label"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All projects</SelectItem>
              {projects.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <label className="text-xs font-semibold text-muted-foreground" id="entries-source-label">Source</label>
          <Select value={source} onValueChange={(v) => resetPage(setSource)(v as typeof source)}>
            <SelectTrigger aria-labelledby="entries-source-label"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              <SelectItem value="upwork">Synced from Upwork</SelectItem>
              <SelectItem value="manual">Entered by hand</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <label htmlFor="entries-from" className="text-xs font-semibold text-muted-foreground">From</label>
          <Input id="entries-from" type="date" value={from} max={to || undefined} onChange={(e) => resetPage(setFrom)(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label htmlFor="entries-to" className="text-xs font-semibold text-muted-foreground">To</label>
          <Input id="entries-to" type="date" value={to} min={from || undefined} onChange={(e) => resetPage(setTo)(e.target.value)} />
        </div>
      </div>

      {rangeInvalid && <p className="text-sm text-destructive" role="alert">The "To" date is before the "From" date.</p>}

      {/* Totals for what's shown */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm" style={{ fontFamily: "'Manrope', sans-serif" }}>
        <span><strong>{filtered.length}</strong> {filtered.length === 1 ? "entry" : "entries"}</span>
        <span>{formatMinutesReadable(totals.minutes)}</span>
        <span>Gross {usd(totals.gross)}</span>
        <span>Net {usd(displayNet(totals.gross, totals.deductions))}</span>
        <span>{inr(totals.netInr)}</span>
        {anyFilter && (
          <button className="flex items-center gap-1 text-muted-foreground hover:text-foreground"
            onClick={() => { setQuery(""); setProjectId("all"); setSource("all"); setFrom(""); setTo(""); setPage(1); }}>
            <X className="w-3.5 h-3.5" /> Clear filters
          </button>
        )}
      </div>

      {/* List */}
      <div className="bg-card border border-border/60 rounded-2xl overflow-hidden">
        {isLoading ? (
          <p className="p-8 text-center text-sm text-muted-foreground">Loading entries…</p>
        ) : visible.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted-foreground">
            {entries.length === 0 ? "No entries yet. Log hours from Quick Entry." : "No entries match these filters."}
          </p>
        ) : (
          <ul className="divide-y divide-border/40">
            {visible.map((e) => {
              const project = projects.find((p) => p.id === e.projectId);
              const day = new Date(e.date);
              return (
                <li key={e.id} className="flex items-center gap-4 px-5 py-3.5 hover:bg-muted/40 transition-colors">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: project?.color || "#888" }} aria-hidden="true" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold truncate">
                      {project?.name ?? "Unknown project"}
                      {e.externalId && <span className="ml-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Upwork</span>}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {format(day, "EEE, d MMM yyyy")}{e.description ? ` · ${e.description}` : ""}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-bold tabular-nums" style={{ fontFamily: "'DM Mono', monospace" }}>{formatMinutesReadable(e.minutes)}</p>
                    <p className="text-xs text-muted-foreground tabular-nums" style={{ fontFamily: "'DM Mono', monospace" }}>
                      {usd(e.grossUsd || 0)} · {inr(e.netInr || 0)}
                    </p>
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setEditingId(e.id)}
                      aria-label={`Edit ${project?.name ?? "entry"} on ${format(day, "d MMM yyyy")}`} title="Edit entry">
                      <Pencil className="w-3.5 h-3.5" />
                    </Button>
                    <Button size="icon" variant="ghost" className="h-8 w-8 hover:text-destructive" onClick={() => setDeletingId(e.id)}
                      aria-label={`Delete ${project?.name ?? "entry"} on ${format(day, "d MMM yyyy")}`} title="Delete entry">
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {pages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-xs text-muted-foreground">Page {current} of {pages}</p>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={current === 1} onClick={() => setPage(current - 1)}>Previous</Button>
            <Button size="sm" variant="outline" disabled={current === pages} onClick={() => setPage(current + 1)}>Next</Button>
          </div>
        </div>
      )}

      <EditEntryDialog
        entry={entries.find((e) => e.id === editingId) ?? null}
        projects={projects}
        open={!!editingId}
        onOpenChange={(o) => { if (!o) setEditingId(null); }}
      />

      <AlertDialog open={!!deletingId} onOpenChange={(o) => { if (!o) setDeletingId(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this entry?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting
                ? `${projectName(deleting.projectId)} · ${format(new Date(deleting.date), "PPP")} · ${formatMinutesReadable(deleting.minutes)}. This can't be undone.`
                : ""}
              {deleting?.externalId ? " It came from Upwork, so the next Monday sync will add it back." : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async () => {
                if (!deletingId) return;
                try {
                  await deleteEntry.mutateAsync(deletingId);
                  toast({ title: "Entry deleted" });
                } catch (err) {
                  toast({ title: "Could not delete entry", description: err instanceof Error ? err.message : undefined, variant: "destructive" });
                } finally {
                  setDeletingId(null);
                }
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
