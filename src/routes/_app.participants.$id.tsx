import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { subscribe } from "@/lib/store";
import { getStudyGroupLabel, PROTOCOL, type StudyGroup } from "@/lib/protocol";
import type { FieldAuditEntry, GroupHistoryEntry, Participant } from "@/lib/types";
import { PageHeader, ResearchDisclaimer } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/lib/auth";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/participants/$id")({
  component: Detail,
  head: () => ({ meta: [{ title: "Participant record — DermalPerio" }, { name: "description", content: "Anonymized participant record detail." }] }),
});

function Detail() {
  const { id } = Route.useParams();
  const p = useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.participant(id),
    () => api.participant(id),
  );
  const { user, hasRole } = useAuth();
  const nav = useNavigate();

  const canEditMeta = hasRole("Researcher", "PrincipalInvestigator", "Dentist");
  const [editingMeta, setEditingMeta] = useState(false);
  const [draftGroup, setDraftGroup] = useState<StudyGroup>("I");
  const [draftAge, setDraftAge] = useState("25");
  const [draftGender, setDraftGender] = useState<Participant["gender"]>("Female");
  const [draftCategory, setDraftCategory] = useState<"case" | "control">("case");
  const [draftStatus, setDraftStatus] = useState<Participant["status"]>("EligibilityPending");
  const [draftReason, setDraftReason] = useState("");
  const [savingMeta, setSavingMeta] = useState(false);

  const [groupHistory, setGroupHistory] = useState<GroupHistoryEntry[]>([]);
  const [fieldHistory, setFieldHistory] = useState<FieldAuditEntry[]>([]);

  useEffect(() => {
    if (!p) return;
    setDraftGroup(p.group);
    setDraftAge(String(p.age ?? 25));
    setDraftGender(p.gender ?? "Female");
    setDraftCategory(p.category ?? "case");
    setDraftStatus(p.status);
    setDraftReason("");
    setEditingMeta(false);

    if (hasRole("Researcher", "PrincipalInvestigator", "Dentist", "Administrator")) {
      api.getParticipantHistory(p.id).then((h) => {
        setGroupHistory(h.groupHistory);
        setFieldHistory(h.fieldHistory);
      }).catch(() => {
        setGroupHistory([]);
        setFieldHistory([]);
      });
    }
  }, [p?.id, p?.updatedAt]);

  if (!p) {
    return (
      <div className="py-10 text-center text-sm text-muted-foreground">
        Record not found. <Link to="/participants" className="text-primary">Back</Link>
      </div>
    );
  }

  async function saveMeta() {
    if (!user || !p) return;
    const parsedAge = Number(draftAge);
    if (!Number.isInteger(parsedAge) || parsedAge < PROTOCOL.ageMin || parsedAge > PROTOCOL.ageMax) {
      toast.error(`Age must be an integer between ${PROTOCOL.ageMin} and ${PROTOCOL.ageMax}.`);
      return;
    }
    const groupChanged = draftGroup !== p.group;
    if (groupChanged && !draftReason.trim()) {
      toast.error("Please provide a reason for changing the research group.");
      return;
    }
    if (groupChanged) {
      const ok = window.confirm(
        `Confirm research group change for ${p.id}?\n${getStudyGroupLabel(p.group)} -> ${getStudyGroupLabel(draftGroup)}\nPrevious assignment will be preserved in group history.`,
      );
      if (!ok) return;
    }
    setSavingMeta(true);
    try {
      await api.updateParticipant(
        p.id,
        {
          group: draftGroup,
          age: parsedAge,
          gender: draftGender,
          category: draftCategory,
          status: draftStatus,
          institution: PROTOCOL.canonicalInstitution,
        },
        { userId: user.id, role: user.role, reason: draftReason.trim() || "Manual participant profile update" },
      );
      setEditingMeta(false);
      toast.success("Participant record updated.");
    } catch (err: any) {
      toast.error(err.message || "Update failed.");
    } finally {
      setSavingMeta(false);
    }
  }

  async function lock() {
    if (!user) return;
    try {
      await api.updateParticipant(p!.id, { status: "Locked" }, { userId: user.id, role: user.role, reason: "Record finalized" });
      toast.success(`${p!.id} locked`);
    } catch (err: any) { toast.error(err.message); }
  }

  async function generate() {
    if (!user) return;
    try {
      const s = await api.generatePrediction(p!.id);
      if (s) nav({ to: "/result", search: { id: p!.id } as any });
    } catch (err: any) { toast.error(err.message); }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Participant ${p.id}`}
        description={`${getStudyGroupLabel(p.group)} · ${p.category ?? "—"} · Status ${p.status}`}
        actions={<>
          {p.susceptibility && <Badge className="text-xs">AI Susceptibility: {p.susceptibility}</Badge>}
          <Button variant="outline" asChild><Link to="/review" search={{ id: p.id } as any}>Review</Link></Button>
          <Button variant="outline" asChild><Link to="/result" search={{ id: p.id } as any}>Result</Link></Button>
          <Button onClick={generate}>Run AI prediction</Button>
          <Button variant="secondary" onClick={lock} disabled={p.status === "Locked"}>Lock record</Button>
        </>}
      />
      <ResearchDisclaimer />
      <div className="grid gap-3 md:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-sm">Demographic &amp; Study Group</CardTitle>
            {canEditMeta && !editingMeta && (
              <Button size="sm" variant="outline" onClick={() => setEditingMeta(true)}>Edit</Button>
            )}
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {editingMeta ? (
              <div className="space-y-3">
                <div>
                  <Label className="text-xs">Research Group (Manual Clinical Assignment)</Label>
                  <Select value={draftGroup} onValueChange={(v) => setDraftGroup(v as StudyGroup)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {PROTOCOL.groups.map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-xs">Age ({PROTOCOL.ageMin}–{PROTOCOL.ageMax})</Label>
                    <Input type="number" min={PROTOCOL.ageMin} max={PROTOCOL.ageMax} value={draftAge} onChange={(e) => setDraftAge(e.target.value)} />
                  </div>
                  <div>
                    <Label className="text-xs">Gender</Label>
                    <Select value={draftGender} onValueChange={(v) => setDraftGender(v as Participant["gender"])}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {["Female", "Male", "Other", "Undisclosed"].map((g) => <SelectItem key={g} value={g}>{g}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-xs">Category</Label>
                    <Select value={draftCategory} onValueChange={(v) => setDraftCategory(v as "case" | "control")}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="case">Case</SelectItem>
                        <SelectItem value="control">Control</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-xs">Status</Label>
                    <Select value={draftStatus} onValueChange={(v) => setDraftStatus(v as Participant["status"])}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {["Draft","EligibilityPending","Ineligible","ConsentPending","PeriodontalPending","FingerprintPending","ReadyForReview","Completed","Locked","Withdrawn"].map((s) => (
                          <SelectItem key={s} value={s}>{s}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div>
                  <Label className="text-xs">Institution</Label>
                  <Input value={PROTOCOL.canonicalInstitution} readOnly className="bg-muted/60" />
                </div>
                <div>
                  <Label className="text-xs">Reason for change</Label>
                  <Input value={draftReason} onChange={(e) => setDraftReason(e.target.value)} placeholder="Required if group changed" />
                </div>
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="outline" onClick={() => setEditingMeta(false)} disabled={savingMeta}>Cancel</Button>
                  <Button size="sm" onClick={saveMeta} disabled={savingMeta}>{savingMeta ? "Saving..." : "Save"}</Button>
                </div>
              </div>
            ) : (
              <div className="space-y-1">
                <Row k="Participant ID" v={p.id} />
                <Row k="Research Group" v={getStudyGroupLabel(p.group)} />
                <Row k="Age" v={p.age} />
                <Row k="Gender" v={p.gender} />
                <Row k="Institution" v={p.institution} />
                <Row k="Category" v={p.category ?? "—"} />
                <Row k="Registered" v={new Date(p.registrationDate).toLocaleString()} />
                <Row k="Created by" v={p.createdBy ?? "—"} />
                <Row k="Updated by" v={p.updatedBy ?? "—"} />
              </div>
            )}
          </CardContent>
        </Card>

        <Card><CardHeader><CardTitle className="text-sm">Eligibility &amp; consent</CardTitle></CardHeader><CardContent className="space-y-1 text-sm">
          <Row k="Age in range" v={p.eligibility.ageInRange ? "Yes" : "No"} />
          <Row k="Written consent" v={p.eligibility.writtenConsent ? "Yes" : "No"} />
          <Row k="Eligible" v={p.eligibility.eligible ? "Yes" : "No"} />
          <Row k="Consent status" v={p.status === "Withdrawn" ? "Withdrawn" : p.consent.obtained ? "Obtained" : "Pending"} />
          <Row k="Document ref" v={p.consent.documentRef || "—"} />
          <Row k="Signed form file" v={p.consent.documentFilename || "Not uploaded"} />
          <div className="pt-2">
            <Button variant="link" size="sm" asChild className="p-0"><Link to="/eligibility" search={{ id: p.id } as any}>Update eligibility</Link></Button>
            {" · "}
            <Button variant="link" size="sm" asChild className="p-0"><Link to="/consent" search={{ id: p.id } as any}>Manage consent</Link></Button>
          </div>
        </CardContent></Card>

        <Card><CardHeader><CardTitle className="text-sm">Periodontal</CardTitle></CardHeader><CardContent className="space-y-1 text-sm">
          <Row k="Status" v={p.periodontal.status ?? "—"} />
          <Row k="Case/Control" v={p.periodontal.caseControl ?? "—"} />
          <Row k="Bleeding" v={p.periodontal.bleeding || "—"} />
          <Row k="Notes" v={p.periodontal.clinicalNotes || "—"} />
          <div className="pt-2"><Button variant="link" size="sm" asChild className="p-0"><Link to="/periodontal" search={{ id: p.id } as any}>Record findings</Link></Button></div>
        </CardContent></Card>

        <Card><CardHeader><CardTitle className="text-sm">Fingerprint (derived features only)</CardTitle></CardHeader><CardContent className="space-y-1 text-sm">
          <Row k="Pattern (experimental)" v={p.fingerprint.pattern ?? "—"} />
          <Row k="Ridge density (effective)" v={p.fingerprint.ridgeDensity ?? "—"} />
          <Row k="Auto ridge density" v={p.fingerprint.autoRidgeDensity ?? "—"} />
          <Row k="Manual ridge density" v={p.fingerprint.manualRidgeDensity ?? "—"} />
          <Row k="Ridge density source" v={p.fingerprint.ridgeDensitySource ?? "—"} />
          <Row k="Quality" v={p.fingerprint.quality ?? "—"} />
          <p className="pt-2 text-xs text-muted-foreground">Original image not stored. Only derived, non-invertible features are retained.</p>
          <div><Button variant="link" size="sm" asChild className="p-0"><Link to="/fingerprint" search={{ id: p.id } as any}>Process fingerprint</Link></Button></div>
        </CardContent></Card>
      </div>

      {(groupHistory.length > 0 || fieldHistory.length > 0) && (
        <div className="grid gap-3 md:grid-cols-2">
          <Card>
            <CardHeader><CardTitle className="text-sm">Group assignment history</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-xs">
              {groupHistory.length === 0 ? (
                <p className="text-muted-foreground">No group changes recorded.</p>
              ) : groupHistory.map((g) => (
                <div key={g.id} className="rounded border p-2">
                  <div className="font-medium">
                    {g.previousGroupLabel || "Initial"} → {g.newGroupLabel || g.newGroup}
                  </div>
                  <div className="text-muted-foreground">
                    By {g.changedBy} · {new Date(g.changedAt).toLocaleString()} {g.reason ? `· ${g.reason}` : ""}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-sm">Manual update &amp; audit history</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-xs max-h-64 overflow-y-auto">
              {fieldHistory.length === 0 ? (
                <p className="text-muted-foreground">No field updates recorded.</p>
              ) : fieldHistory.map((f) => (
                <div key={f.id} className="rounded border p-2">
                  <div className="font-medium font-mono">{f.fieldName}</div>
                  <div>{f.previousValue || "—"} → <span className="font-medium">{f.newValue || "—"}</span></div>
                  <div className="text-muted-foreground">
                    By {f.changedBy} ({f.changedByRole}) · {new Date(f.changedAt).toLocaleString()} {f.reason ? `· ${f.reason}` : ""}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex justify-between gap-4 border-b py-1 last:border-0"><span className="text-muted-foreground">{k}</span><span className="text-right font-medium">{String(v)}</span></div>;
}
