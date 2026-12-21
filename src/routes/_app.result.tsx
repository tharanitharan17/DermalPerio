import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  Lock,
  Pencil,
  Printer,
  Save,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { subscribe } from "@/lib/store";
import { getStudyGroupLabel, PROTOCOL, type Pattern, type PeriodontalStatus, type StudyGroup, type Susceptibility } from "@/lib/protocol";
import { EmptyState, PageHeader, ResearchDisclaimer } from "@/components/ui-primitives";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Participant } from "@/lib/types";

export const Route = createFileRoute("/_app/result")({
  component: Result,
  validateSearch: (s: Record<string, unknown>) => ({ id: (s.id as string) || "" }),
  head: () => ({
    meta: [
      { title: "Participant result — DermalPerio" },
      { name: "description", content: "Susceptibility category (research disclaimer)." },
    ],
  }),
});

type Draft = {
  group: string;
  pattern: string;
  ridgeDensity: string;
  minutiaeCount: string;
  periodontal: string;
  date: string;
  susceptibility: string;
  modelVersion: string;
  reason: string;
};

function formatDisplayDate(resultDate?: string, updatedAt?: string): string {
  if (resultDate) {
    const parsed = new Date(`${resultDate}T00:00:00`);
    if (!Number.isNaN(parsed.getTime())) return parsed.toLocaleDateString();
  }
  if (updatedAt) {
    const parsed = new Date(updatedAt);
    if (!Number.isNaN(parsed.getTime())) return parsed.toLocaleDateString();
  }
  return "—";
}

function toInputDate(resultDate?: string, updatedAt?: string): string {
  if (resultDate && /^\d{4}-\d{2}-\d{2}$/.test(resultDate)) return resultDate;
  if (updatedAt) {
    const parsed = new Date(updatedAt);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  }
  return "";
}

function Result() {
  const { id: searchId } = Route.useSearch();
  const nav = useNavigate();
  const { user, hasRole } = useAuth();

  const rows = useSyncExternalStore(
    (cb) => {
      const u = subscribe(cb);
      return () => {
        u();
      };
    },
    () => api.participants(),
    () => api.participants(),
  );

  const [id, setId] = useState(searchId);
  useEffect(() => {
    setId(searchId);
  }, [searchId]);

  const selectParticipant = (nextId: string) => {
    setId(nextId);
    void nav({ to: "/result", search: { id: nextId } as any, replace: true });
  };

  const p = useMemo(() => rows.find((r) => r.id === id) ?? null, [rows, id]);
  const currentIndex = useMemo(() => rows.findIndex((r) => r.id === id), [rows, id]);

  const canEditResult = hasRole("Researcher", "PrincipalInvestigator", "Dentist");
  const canEditPeriodontal = hasRole("Researcher", "PrincipalInvestigator");

  const defaultModelVersion = api.metrics()[0]?.version ?? "manual-assessment";
  const modelVersion = p?.modelVersion || defaultModelVersion;

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  useEffect(() => {
    setEditing(false);
    setDraft(null);
    setErrors({});
    setSaveError(null);
    setSaveSuccess(null);
  }, [id]);

  const startEdit = () => {
    if (!p || !canEditResult) return;
    setDraft({
      group: p.group,
      pattern: p.fingerprint.pattern ?? "",
      ridgeDensity: p.fingerprint.ridgeDensity != null ? String(p.fingerprint.ridgeDensity) : "",
      minutiaeCount: p.fingerprint.minutiaeCount != null ? String(p.fingerprint.minutiaeCount) : "",
      periodontal: p.periodontal.status ?? "",
      date: toInputDate(p.resultDate, p.updatedAt) || new Date().toISOString().slice(0, 10),
      susceptibility: p.susceptibility ?? "",
      modelVersion,
      reason: "",
    });
    setErrors({});
    setSaveError(null);
    setSaveSuccess(null);
    setEditing(true);
  };

  const cancelEdit = () => {
    setEditing(false);
    setDraft(null);
    setErrors({});
    setSaveError(null);
  };

  const set = (k: keyof Draft, v: string) => {
    setDraft((d) => (d ? { ...d, [k]: v } : d));
    setErrors((prev) => {
      if (!prev[k]) return prev;
      const next = { ...prev };
      delete next[k];
      return next;
    });
  };

  const save = async () => {
    if (!p || !draft || !user || !canEditResult) return;
    const e: Record<string, string> = {};
    if (draft.date && !/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) e.date = "Enter a valid date.";

    const groupChanged = draft.group !== p.group;
    const perioChanged = canEditPeriodontal && draft.periodontal !== (p.periodontal.status ?? "");
    if ((groupChanged || perioChanged) && !draft.reason.trim()) {
      e.reason = "Provide a reason for classification or group change.";
    }

    let rd: number | null = null;
    if (draft.ridgeDensity.trim() !== "") {
      const parsedRd = Number(draft.ridgeDensity.trim());
      if (!Number.isFinite(parsedRd) || parsedRd < 0 || parsedRd > 200) {
        e.ridgeDensity = "Must be a number between 0 and 200.";
      } else {
        rd = parsedRd;
      }
    }

    let mc: number | null = null;
    if (draft.minutiaeCount.trim() !== "") {
      const parsedMc = Number(draft.minutiaeCount.trim());
      if (!Number.isFinite(parsedMc) || parsedMc < 0 || !Number.isInteger(parsedMc)) {
        e.minutiaeCount = "Must be a non-negative whole number.";
      } else {
        mc = parsedMc;
      }
    }

    setErrors(e);
    if (Object.keys(e).length) return;

    if (groupChanged || perioChanged) {
      const confirmed = window.confirm(
        `Confirm classification update for ${p.id}?\n` +
        (groupChanged ? `Group: ${getStudyGroupLabel(p.group)} -> ${getStudyGroupLabel(draft.group)}\n` : "") +
        (perioChanged ? `Periodontal: ${p.periodontal.status ?? "None"} -> ${draft.periodontal || "None"}\n` : "") +
        `This change will be recorded in the audit log.`,
      );
      if (!confirmed) return;
    }

    const patch: Partial<Participant> = {
      group: draft.group as StudyGroup,
      fingerprint: {
        ...p.fingerprint,
        pattern: (draft.pattern || null) as Pattern | null,
        ridgeDensity: rd,
        manualRidgeDensity: rd !== p.fingerprint.autoRidgeDensity ? rd : p.fingerprint.manualRidgeDensity ?? null,
        minutiaeCount: mc,
        manuallyCorrected:
          p.fingerprint.manuallyCorrected || (draft.pattern || null) !== (p.fingerprint.pattern ?? null),
      },
      susceptibility: (draft.susceptibility || null) as Susceptibility | null,
      modelVersion: draft.modelVersion.trim() || "manual-assessment",
      resultDate: draft.date || new Date().toISOString().slice(0, 10),
    };

    if (canEditPeriodontal && draft.periodontal) {
      patch.periodontal = {
        ...p.periodontal,
        status: draft.periodontal as PeriodontalStatus,
        caseControl: draft.periodontal === "Healthy" ? 0 : 1,
      };
    }

    setSaving(true);
    setSaveError(null);
    setSaveSuccess(null);
    try {
      await api.updateParticipant(p.id, patch, {
        userId: user.id,
        role: user.role,
        reason: draft.reason.trim() || "Manual result edit",
      });
      setEditing(false);
      setDraft(null);
      setErrors({});
      setSaveSuccess(`Saved result changes for ${p.id}.`);
      toast.success(`Result updated for ${p.id}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save result changes.";
      setSaveError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const tone =
    p?.susceptibility === "Low"
      ? "border-success/50 bg-success/5"
      : p?.susceptibility === "Medium"
        ? "border-warning/60 bg-warning/5"
        : p?.susceptibility === "High"
          ? "border-destructive/50 bg-destructive/5"
          : "border-border";

  const suscBadgeClass =
    p?.susceptibility === "Low"
      ? "bg-success/15 text-success border-success/30"
      : p?.susceptibility === "Medium"
        ? "bg-warning/20 text-warning-foreground border-warning/40"
        : p?.susceptibility === "High"
          ? "bg-destructive/15 text-destructive border-destructive/30"
          : "";

  const displayDate = p ? formatDisplayDate(p.resultDate, p.updatedAt) : "—";

  return (
    <div className="max-w-4xl space-y-5">
      <PageHeader
        title="Participant susceptibility result"
        description="Categorical output only. Raw probabilities are not shown."
        actions={
          <>
            {p && (
              <Button variant="outline" size="sm" asChild>
                <Link to="/participants/$id" params={{ id: p.id }}>
                  <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                  Participant record
                </Link>
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="mr-1.5 h-3.5 w-3.5" />
              Print report
            </Button>
          </>
        }
      />

      <ResearchDisclaimer variant="result" />

      <Card>
        <CardContent className="flex flex-col gap-3 pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-col gap-1.5 sm:max-w-sm">
            <Label htmlFor="participant-select" className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Participant
            </Label>
            <Select value={id} onValueChange={selectParticipant}>
              <SelectTrigger id="participant-select" className="h-9">
                <SelectValue placeholder="Choose PD-###" />
              </SelectTrigger>
              <SelectContent>
                {rows.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    <span className="font-medium">{r.id}</span>
                    <span className="ml-2 text-xs text-muted-foreground">
                      Group {r.group} · {r.status}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-2 self-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={currentIndex <= 0}
              onClick={() => currentIndex > 0 && selectParticipant(rows[currentIndex - 1].id)}
              aria-label="Previous participant"
            >
              <ChevronLeft className="mr-1 h-4 w-4" />
              Prev
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={currentIndex < 0 || currentIndex >= rows.length - 1}
              onClick={() =>
                currentIndex >= 0 &&
                currentIndex < rows.length - 1 &&
                selectParticipant(rows[currentIndex + 1].id)
              }
              aria-label="Next participant"
            >
              Next
              <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          </div>
        </CardContent>
      </Card>

      {!p ? (
        <EmptyState
          title="No participant selected"
          description="Select a participant ID above to review or edit their categorical susceptibility result and assessment summary."
        />
      ) : (
        <>
          <Card className={`border-l-4 ${tone}`}>
            <CardContent className="pt-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1.5">
                  <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Susceptibility Classification
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-3xl font-bold tracking-tight sm:text-4xl">
                      {p.susceptibility ?? "—"}
                    </span>
                    {p.susceptibility && (
                      <Badge variant="outline" className={`text-xs font-medium ${suscBadgeClass}`}>
                        Categorical Output
                      </Badge>
                    )}
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {p.susceptibility
                      ? "Summarises periodontal disease susceptibility for academic research review."
                      : "No susceptibility result has been generated yet."}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
                  <Badge variant="outline" className="text-xs font-medium">
                    Model {modelVersion || "—"}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    Updated {displayDate} · {p.status}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>

          {saveSuccess && (
            <Alert className="border-success/40 bg-success/10 text-foreground">
              <CheckCircle2 className="h-4 w-4 text-success" />
              <AlertTitle>Changes saved</AlertTitle>
              <AlertDescription>{saveSuccess}</AlertDescription>
            </Alert>
          )}

          {saveError && (
            <Alert variant="destructive">
              <AlertTitle>Unable to save changes</AlertTitle>
              <AlertDescription>{saveError}</AlertDescription>
            </Alert>
          )}

          <Card>
            <CardHeader className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="text-base">Assessment summary</CardTitle>
                <CardDescription>
                  {editing
                    ? "Modify authorized fields below. Experimental classifications are separated from validated clinical findings."
                    : "Review derived dermal features alongside validated clinical and model outputs."}
                </CardDescription>
              </div>

              <div className="flex items-center gap-2">
                {editing ? (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={cancelEdit}
                      disabled={saving}
                    >
                      <X className="mr-1.5 h-3.5 w-3.5" />
                      Cancel
                    </Button>
                    <Button type="button" size="sm" onClick={save} disabled={saving}>
                      {saving ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="mr-1.5 h-3.5 w-3.5" />
                      )}
                      {saving ? "Saving..." : "Save changes"}
                    </Button>
                  </>
                ) : canEditResult ? (
                  <Button type="button" size="sm" variant="outline" onClick={startEdit}>
                    <Pencil className="mr-1.5 h-3.5 w-3.5" />
                    Edit
                  </Button>
                ) : (
                  <Badge variant="secondary" className="gap-1 text-xs">
                    <Lock className="h-3 w-3" />
                    Read-only ({user?.role ?? "Guest"})
                  </Badge>
                )}
              </div>
            </CardHeader>

            <CardContent className="space-y-6 pt-5 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/50 px-3.5 py-2.5">
                <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Anonymous ID
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-foreground">{p.id}</span>
                  <Badge variant="outline" className="text-xs">
                    {getStudyGroupLabel(p.group)}
                  </Badge>
                  {p.category && (
                    <Badge variant="outline" className="text-xs capitalize">
                      {p.category}
                    </Badge>
                  )}
                </div>
              </div>

              <section className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Experimental Fingerprint Classification
                  </h3>
                  <Badge variant="outline" className="text-[11px] font-normal">
                    Experimental · Derived Features
                  </Badge>
                </div>

                {editing && draft ? (
                  <div className="divide-y rounded-md border">
                    <EditRow label="Fingerprint pattern" htmlFor="edit-pattern" error={errors.pattern}>
                      <SelectField
                        id="edit-pattern"
                        value={draft.pattern}
                        onChange={(v) => set("pattern", v)}
                        options={PROTOCOL.patterns}
                        invalid={!!errors.pattern}
                      />
                    </EditRow>
                    <EditRow
                      label="Ridge density"
                      htmlFor="edit-ridge-density"
                      hint="Leave blank if not extracted"
                      error={errors.ridgeDensity}
                    >
                      <Input
                        id="edit-ridge-density"
                        type="number"
                        step="any"
                        min={0}
                        placeholder="Not extracted"
                        className={`h-9 w-full sm:w-52 sm:text-right ${errors.ridgeDensity ? "border-destructive" : ""}`}
                        value={draft.ridgeDensity}
                        onChange={(e) => set("ridgeDensity", e.target.value)}
                      />
                    </EditRow>
                    <EditRow
                      label="Minutiae"
                      htmlFor="edit-minutiae"
                      hint="Leave blank if not extracted"
                      error={errors.minutiaeCount}
                    >
                      <Input
                        id="edit-minutiae"
                        type="number"
                        step={1}
                        min={0}
                        placeholder="Not extracted"
                        className={`h-9 w-full sm:w-52 sm:text-right ${errors.minutiaeCount ? "border-destructive" : ""}`}
                        value={draft.minutiaeCount}
                        onChange={(e) => set("minutiaeCount", e.target.value)}
                      />
                    </EditRow>
                    <EditRow
                      label="Reason for change"
                      htmlFor="edit-reason"
                      hint="Recorded in audit history (required for group/periodontal changes)"
                      error={errors.reason}
                    >
                      <Input
                        id="edit-reason"
                        placeholder="e.g. Clinical re-evaluation / ridge density verification"
                        className={`h-9 w-full sm:w-72 ${errors.reason ? "border-destructive" : ""}`}
                        value={draft.reason}
                        onChange={(e) => set("reason", e.target.value)}
                      />
                    </EditRow>
                  </div>
                ) : (
                  <div className="divide-y rounded-md border">
                    <Row
                      label="Fingerprint pattern"
                      value={
                        <span className="inline-flex items-center gap-2">
                          <span>{p.fingerprint.pattern ?? "—"}</span>
                          {p.fingerprint.manuallyCorrected && (
                            <Badge variant="secondary" className="text-[11px] font-normal">
                              Manually corrected
                            </Badge>
                          )}
                        </span>
                      }
                    />
                    <Row
                      label="Ridge density"
                      value={
                        <div className="text-right">
                          <div>{p.fingerprint.ridgeDensity != null ? p.fingerprint.ridgeDensity : "—"}</div>
                          {(p.fingerprint.ridgeDensitySource || p.fingerprint.autoRidgeDensity != null) && (
                            <div className="text-[11px] font-normal text-muted-foreground">
                              {p.fingerprint.ridgeDensitySource === "manual_correction"
                                ? `Manual correction (${p.fingerprint.ridgeDensityCorrectedBy ?? "staff"})${p.fingerprint.autoRidgeDensity != null ? ` · Auto: ${p.fingerprint.autoRidgeDensity}` : ""}`
                                : `Source: ${p.fingerprint.ridgeDensitySource ?? "automatic"}`}
                            </div>
                          )}
                        </div>
                      }
                    />
                    <Row
                      label="Minutiae"
                      value={p.fingerprint.minutiaeCount != null ? p.fingerprint.minutiaeCount : "—"}
                    />
                  </div>
                )}
              </section>

              <section className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Validated Clinical &amp; Model Findings
                  </h3>
                  <Badge variant="secondary" className="text-[11px] font-normal">
                    Clinical &amp; Screening Output
                  </Badge>
                </div>

                {editing && draft ? (
                  <div className="divide-y rounded-md border">
                    <EditRow
                      label="Research group"
                      htmlFor="edit-group"
                      hint="Manual clinical group (separate from AI prediction)"
                      error={errors.group}
                    >
                      <Select value={draft.group} onValueChange={(v) => set("group", v)}>
                        <SelectTrigger id="edit-group" className="h-9 w-full sm:w-56">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {PROTOCOL.groups.map((g) => (
                            <SelectItem key={g.id} value={g.id}>
                              {g.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </EditRow>
                    <EditRow
                      label="Periodontal status"
                      htmlFor="edit-periodontal"
                      hint={
                        !canEditPeriodontal
                          ? "Only Researcher or Principal Investigator may modify periodontal findings."
                          : undefined
                      }
                      error={errors.periodontal}
                    >
                      {canEditPeriodontal ? (
                        <SelectField
                          id="edit-periodontal"
                          value={draft.periodontal}
                          onChange={(v) => set("periodontal", v)}
                          options={PROTOCOL.periodontalStatus}
                          invalid={!!errors.periodontal}
                        />
                      ) : (
                        <div className="flex h-9 w-full items-center justify-between rounded-md border bg-muted/60 px-3 text-sm text-muted-foreground sm:w-52">
                          <span>{draft.periodontal || "—"}</span>
                          <Lock className="h-3.5 w-3.5 shrink-0" />
                        </div>
                      )}
                    </EditRow>
                    <EditRow label="Date" htmlFor="edit-date" error={errors.date}>
                      <Input
                        id="edit-date"
                        type="date"
                        className={`h-9 w-full sm:w-52 ${errors.date ? "border-destructive" : ""}`}
                        value={draft.date}
                        onChange={(e) => set("date", e.target.value)}
                      />
                    </EditRow>
                    <EditRow
                      label="Susceptibility"
                      htmlFor="edit-susceptibility"
                      error={errors.susceptibility}
                    >
                      <SelectField
                        id="edit-susceptibility"
                        value={draft.susceptibility}
                        onChange={(v) => set("susceptibility", v)}
                        options={PROTOCOL.susceptibility}
                        invalid={!!errors.susceptibility}
                      />
                    </EditRow>
                    <EditRow
                      label="Model version"
                      htmlFor="edit-model-version"
                      error={errors.modelVersion}
                    >
                      <Input
                        id="edit-model-version"
                        className={`h-9 w-full sm:w-52 sm:text-right ${errors.modelVersion ? "border-destructive" : ""}`}
                        value={draft.modelVersion}
                        onChange={(e) => set("modelVersion", e.target.value)}
                      />
                    </EditRow>
                    <EditRow
                      label="Reason for change"
                      htmlFor="edit-reason"
                      hint="Recorded in audit history (required for group/periodontal changes)"
                      error={errors.reason}
                    >
                      <Input
                        id="edit-reason"
                        placeholder="e.g. Clinical re-evaluation / ridge density verification"
                        className={`h-9 w-full sm:w-72 ${errors.reason ? "border-destructive" : ""}`}
                        value={draft.reason}
                        onChange={(e) => set("reason", e.target.value)}
                      />
                    </EditRow>
                  </div>
                ) : (
                  <div className="divide-y rounded-md border">
                    <Row label="Periodontal status" value={p.periodontal.status ?? "—"} />
                    <Row label="Date" value={displayDate} />
                    <Row label="Susceptibility" value={p.susceptibility ?? "—"} />
                    <Row label="Model version" value={modelVersion || "—"} />
                  </div>
                )}
              </section>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium text-foreground sm:text-right">{value}</span>
    </div>
  );
}

function EditRow({
  label,
  htmlFor,
  hint,
  error,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="space-y-0.5">
        <Label htmlFor={htmlFor} className="text-sm font-normal text-foreground">
          {label}
        </Label>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      <div className="flex flex-col sm:items-end">
        {children}
        {error && <span className="mt-1 text-xs text-destructive">{error}</span>}
      </div>
    </div>
  );
}

function SelectField({
  id,
  value,
  onChange,
  options,
  invalid,
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  options: readonly string[];
  invalid?: boolean;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} className={`h-9 w-full sm:w-52 ${invalid ? "border-destructive" : ""}`}>
        <SelectValue placeholder="Select" />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o} value={o}>
            {o}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
