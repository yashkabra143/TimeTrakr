import { useEffect, useState } from "react";
import { format } from "date-fns";
import type { TimeEntry, Project } from "@shared/schema";
import { parseHoursText, formatMinutesReadable } from "@shared/time";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useUpdateTimeEntry } from "@/lib/hooks";
import { useToast } from "@/hooks/use-toast";

/** 90 → "1.30" (hours.minutes, as typed in the hours box). */
const minutesToHm = (m: number) => `${Math.floor(m / 60)}.${String(m % 60).padStart(2, "0")}`;

export function EditEntryDialog({
  entry, projects, open, onOpenChange,
}: {
  entry: TimeEntry | null;
  projects: Project[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const update = useUpdateTimeEntry();
  const { toast } = useToast();
  const [projectId, setProjectId] = useState("");
  const [hours, setHours] = useState("");
  const [date, setDate] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!entry) return;
    setProjectId(entry.projectId);
    setHours(minutesToHm(entry.minutes));
    // Entries are stored at IST midnight; show the IST calendar day.
    setDate(new Date(new Date(entry.date).getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10));
    setDescription(entry.description ?? "");
    setError(null);
  }, [entry]);

  const project = projects.find((p) => p.id === projectId);
  const isFixed = project?.type === "fixed";
  const parsed = parseHoursText(hours);

  async function save() {
    if (!entry) return;
    if (!isFixed && !parsed.ok) return setError(parsed.error);
    if (!date) return setError("Pick a date");
    if (date > format(new Date(), "yyyy-MM-dd")) return setError("Date cannot be in the future");
    try {
      await update.mutateAsync({
        id: entry.id,
        projectId,
        ...(isFixed || !parsed.ok ? {} : { minutes: parsed.minutes, rawInput: hours.trim() }),
        // IST midnight, matching how new entries are saved.
        date: new Date(`${date}T00:00:00+05:30`).toISOString(),
        description: description.trim() || null,
      });
      toast({ title: "Entry updated" });
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the entry");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>Edit entry</DialogTitle>
          <DialogDescription>
            Earnings are recalculated with your current deductions. INR keeps the entry's original exchange rate.
            {entry?.externalId ? " This entry came from Upwork, so the next sync will put Upwork's hours back." : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="edit-project">Project</Label>
            <Select value={projectId} onValueChange={setProjectId}>
              <SelectTrigger id="edit-project"><SelectValue placeholder="Select a project" /></SelectTrigger>
              <SelectContent>
                {projects.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          {!isFixed && (
            <div className="space-y-1.5">
              <Label htmlFor="edit-hours">Hours worked</Label>
              <Input id="edit-hours" inputMode="decimal" maxLength={5} value={hours}
                onChange={(e) => { setHours(e.target.value); setError(null); }} />
              <p className="text-xs text-muted-foreground">
                {parsed.ok ? `Will save ${formatMinutesReadable(parsed.minutes)}` : "hours.minutes, e.g. 1.30 = 1 hr 30 min"}
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="edit-date">Date</Label>
            <Input id="edit-date" type="date" value={date} max={format(new Date(), "yyyy-MM-dd")}
              onChange={(e) => { setDate(e.target.value); setError(null); }} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="edit-description">Description</Label>
            <Input id="edit-description" maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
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
