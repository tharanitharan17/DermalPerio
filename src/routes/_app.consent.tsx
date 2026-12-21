import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { FileCheck2, FileUp, ShieldAlert, ShieldCheck, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { subscribe } from "@/lib/store";
import { getStudyGroupLabel, PROTOCOL } from "@/lib/protocol";
import type { ConsentDocumentMeta } from "@/lib/types";
import { PageHeader } from "@/components/ui-primitives";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/lib/auth";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/consent")({
  component: ConsentPage,
  validateSearch: (s: Record<string, unknown>) => ({ id: (s.id as string) || "" }),
  head: () => ({ meta: [{ title: "Informed consent — DermalPerio" }, { name: "description", content: "Manage informed consent records and signed documents." }] }),
});

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function ConsentPage() {
  const { id: initial } = Route.useSearch();
  const nav = useNavigate();
  const { user, hasRole } = useAuth();
  const rows = useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.participants(),
    () => api.participants(),
  );
  const [id, setId] = useState(initial);
  useEffect(() => {
    if (initial) setId(initial);
  }, [initial]);

  const p = useMemo(() => rows.find((r) => r.id === id) ?? null, [rows, id]);
  const canManage = hasRole("Researcher", "PrincipalInvestigator", "Administrator");

  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [ref, setRef] = useState("");
  const [dataUsage, setDataUsage] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [voluntary, setVoluntary] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const [docMeta, setDocMeta] = useState<ConsentDocumentMeta | null>(null);
  const [docHistory, setDocHistory] = useState<ConsentDocumentMeta[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewMime, setPreviewMime] = useState<string>("");
  const [loadingDoc, setLoadingDoc] = useState(false);

  const [withdrawReason, setWithdrawReason] = useState("");
  const [withdrawing, setWithdrawing] = useState(false);

  useEffect(() => {
    if (!id) {
      setDocMeta(null);
      setDocHistory([]);
      setPreviewUrl(null);
      setPreviewMime("");
      setFile(null);
      setWithdrawReason("");
      return;
    }
    setFile(null);
    setWithdrawReason("");
    setDocMeta(null);
    setDocHistory([]);
    api.fetchParticipant(id).catch(() => {});
  }, [id]);

  useEffect(() => {
    if (!p) {
      setDocMeta(null);
      setDocHistory([]);
      return;
    }
    setDate(p.consent.date || new Date().toISOString().slice(0, 10));
    setRef(p.consent.documentRef || "");
    setDataUsage(!!p.consent.dataUsageExplained);
    setPrivacy(!!p.consent.privacyExplained);
    setVoluntary(!!p.consent.voluntaryConfirmed);

    if (!canManage) return;
    let cancelled = false;
    setLoadingDoc(true);
    api
      .getConsentDocumentMeta(p.id)
      .then((res) => {
        if (cancelled) return;
        setDocMeta(res.current);
        setDocHistory(res.history);
      })
      .catch(() => {
        if (!cancelled) {
          setDocMeta(null);
          setDocHistory([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingDoc(false);
      });
    return () => {
      cancelled = true;
    };
  }, [p?.id, p?.updatedAt, p?.consent?.obtained, canManage]);

  useEffect(() => {
    let activeUrl: string | null = null;
    if (!p || !docMeta || !canManage) {
      setPreviewUrl(null);
      setPreviewMime("");
      return;
    }
    let cancelled = false;
    api
      .fetchConsentDocumentBlob(p.id, docMeta.id)
      .then(({ blob, mimeType }) => {
        if (cancelled) return;
        activeUrl = URL.createObjectURL(blob);
        setPreviewUrl(activeUrl);
        setPreviewMime(mimeType);
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewUrl(null);
          setPreviewMime("");
        }
      });
    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [p?.id, docMeta?.id, canManage]);

  const canSaveMetaOnly = !!(p && canManage && p.status !== "Withdrawn" && dataUsage && privacy && voluntary);

  async function saveMetadataOnly() {
    if (!p || !user || !canSaveMetaOnly) {
      toast.error("Complete all three consent confirmations before saving.");
      return;
    }
    try {
      await api.updateParticipant(
        p.id,
        {
          consent: {
            ...p.consent,
            obtained: true,
            date,
            documentRef: ref.trim() || p.consent.documentRef || `IC-${p.id}`,
            researcherId: user.id,
            dataUsageExplained: dataUsage,
            privacyExplained: privacy,
            voluntaryConfirmed: voluntary,
          },
          status: p.status === "EligibilityPending" || p.status === "ConsentPending" || p.status === "Draft" ? "PeriodontalPending" : p.status,
        },
        { userId: user.id, role: user.role, reason: "Consent metadata confirmed" },
      );
      toast.success("Consent recorded as Obtained.");
    } catch (err: any) {
      toast.error(err.message || "Failed to save consent.");
    }
  }

  async function handleUpload() {
    if (!p || !user || !canManage) return;
    if (!file) {
      toast.error("Select a signed consent document (PDF, PNG, JPG, or WEBP).");
      return;
    }
    if (!dataUsage || !privacy || !voluntary) {
      toast.error("Complete all three consent confirmations before uploading.");
      return;
    }
    const fd = new FormData();
    fd.append("file", file);
    fd.append("documentRef", ref.trim() || `IC-${p.id}`);
    fd.append("date", date);
    fd.append("dataUsageExplained", String(dataUsage));
    fd.append("privacyExplained", String(privacy));
    fd.append("voluntaryConfirmed", String(voluntary));

    setUploading(true);
    try {
      const res = await api.uploadConsentDocument(p.id, fd);
      setDocMeta(res.document);
      setFile(null);
      const hist = await api.getConsentDocumentMeta(p.id);
      setDocHistory(hist.history);
      toast.success(
        res.document.encryptedAtRest
          ? "Signed consent document uploaded and encrypted at rest."
          : "Signed consent document uploaded to private storage.",
      );
    } catch (err: any) {
      toast.error(err.message || "Consent upload failed.");
    } finally {
      setUploading(false);
    }
  }

  async function handleWithdraw() {
    if (!p || !canManage) return;
    if (!withdrawReason.trim()) {
      toast.error("Enter a reason for consent withdrawal.");
      return;
    }
    setWithdrawing(true);
    try {
      await api.withdrawConsent(p.id, { reason: withdrawReason.trim(), retainData: false });
      setWithdrawReason("");
      const hist = await api.getConsentDocumentMeta(p.id);
      setDocMeta(hist.current);
      setDocHistory(hist.history);
      toast.success(`Consent withdrawn for ${p.id}. Fingerprint capture is now blocked.`);
    } catch (err: any) {
      toast.error(err.message || "Failed to withdraw consent.");
    } finally {
      setWithdrawing(false);
    }
  }

  return (
    <div className="max-w-4xl space-y-5">
      <PageHeader
        title="Informed consent management"
        description="Upload and verify signed consent forms. Documents are stored in private local storage and never exposed via public URLs."
      />

      {!canManage && (
        <Alert variant="destructive">
          <ShieldAlert className="h-4 w-4" />
          <AlertTitle>Restricted access</AlertTitle>
          <AlertDescription>Only authorized Researchers, Principal Investigators, or Administrators may view or manage consent documents.</AlertDescription>
        </Alert>
      )}

      {!PROTOCOL.configurableSecondaryId.enabled && (
        <Alert>
          <AlertTitle>Protocol configuration note</AlertTitle>
          <AlertDescription className="text-xs">
            Optional secondary identifier (e.g. unclear handwritten PAN-related note) is currently disabled and flagged for Principal Investigator / supervisor confirmation before any collection.
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Participant & consent record</CardTitle>
          <CardDescription>Select a participant to record consent, upload/replace the signed form, or process withdrawal.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <Label>Participant</Label>
              <Select value={id} onValueChange={setId}>
                <SelectTrigger><SelectValue placeholder="Choose PD-###" /></SelectTrigger>
                <SelectContent>
                  {rows.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.id} — {getStudyGroupLabel(r.group)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {p && (
              <div className="flex items-end gap-2 pb-1">
                <Badge variant={p.status === "Withdrawn" ? "outline" : p.consent.obtained ? "default" : "secondary"}>
                  {p.status === "Withdrawn" ? "Withdrawn" : p.consent.obtained ? "Obtained" : "Pending"}
                </Badge>
                {docMeta && (
                  <Badge variant="outline" className="gap-1">
                    <ShieldCheck className="h-3 w-3" />
                    Document Verified ({docMeta.encryptedAtRest ? "Encrypted at rest" : "Private storage"})
                  </Badge>
                )}
              </div>
            )}
          </div>

          {p && canManage && (
            <>
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <Label>Consent date *</Label>
                  <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                </div>
                <div>
                  <Label>Consent form reference (optional)</Label>
                  <Input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="e.g. IEC/2026/047" />
                </div>
              </div>

              <div className="space-y-2 rounded-md border p-4">
                {[
                  [dataUsage, setDataUsage, "Data usage and non-retention of raw biometric images were explained to the participant"],
                  [privacy, setPrivacy, "Privacy protections and local-only processing were explained"],
                  [voluntary, setVoluntary, "Participation is voluntary and withdrawal rights were confirmed"],
                ].map(([val, set, label], i) => (
                  <label key={i} className="flex items-start gap-2 text-sm">
                    <Checkbox checked={val as boolean} onCheckedChange={(v) => (set as any)(!!v)} />
                    <span>{label as string}</span>
                  </label>
                ))}
              </div>

              <div className="rounded-md border border-dashed p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium flex items-center gap-1.5">
                      <FileUp className="h-4 w-4" />
                      {docMeta ? "Replace signed consent document" : "Upload signed consent document"}
                    </p>
                    <p className="text-xs text-muted-foreground">Accepted formats: PDF, PNG, JPG, JPEG, WEBP (max 10 MB). Validated by file signature.</p>
                  </div>
                </div>
                <Input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
                <div className="flex flex-wrap justify-end gap-2">
                  <Button variant="outline" onClick={saveMetadataOnly} disabled={!canSaveMetaOnly}>
                    Save confirmation only
                  </Button>
                  <Button onClick={handleUpload} disabled={uploading || !file || !canSaveMetaOnly}>
                    {uploading ? "Uploading..." : docMeta ? "Replace & save document" : "Upload & record consent"}
                  </Button>
                  {p.consent.obtained && p.status !== "Withdrawn" && (
                    <Button variant="secondary" onClick={() => nav({ to: "/periodontal", search: { id: p.id } as any })}>
                      Continue to periodontal
                    </Button>
                  )}
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {p && canManage && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <FileCheck2 className="h-4 w-4" />
              Authorized document preview & audit trail
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {loadingDoc ? (
              <p className="text-sm text-muted-foreground">Loading consent document...</p>
            ) : docMeta ? (
              <>
                <div className="grid gap-2 text-xs sm:grid-cols-3 rounded-md bg-muted/40 p-3">
                  <div><span className="text-muted-foreground">File:</span> <span className="font-medium">{docMeta.originalFilename}</span></div>
                  <div><span className="text-muted-foreground">Size:</span> <span className="font-medium">{formatBytes(docMeta.fileSize)}</span></div>
                  <div><span className="text-muted-foreground">Uploaded by:</span> <span className="font-medium">{docMeta.uploadedBy}</span></div>
                  <div><span className="text-muted-foreground">Status:</span> <span className="font-medium">{docMeta.status}</span></div>
                  <div className="sm:col-span-2"><span className="text-muted-foreground">SHA-256:</span> <span className="font-mono">{docMeta.sha256Hash.slice(0, 24)}…</span></div>
                </div>
                {previewUrl && (
                  <div className="rounded-md border bg-background p-2">
                    {previewMime.startsWith("image/") ? (
                      <img src={previewUrl} alt={`Signed consent for ${p.id}`} className="max-h-96 mx-auto object-contain rounded" />
                    ) : previewMime === "application/pdf" ? (
                      <iframe src={previewUrl} title={`Signed consent PDF for ${p.id}`} className="w-full h-96 rounded" />
                    ) : null}
                    <div className="mt-2 flex justify-end">
                      <Button asChild size="sm" variant="outline">
                        <a href={previewUrl} download={docMeta.originalFilename}>Download verified copy</a>
                      </Button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No signed consent document uploaded yet for {p.id}.</p>
            )}

            {docHistory.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Document version history</p>
                <div className="divide-y rounded-md border text-xs">
                  {docHistory.map((h) => (
                    <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <div>
                        <span className="font-mono font-medium">{h.id}</span> · {h.originalFilename} ({formatBytes(h.fileSize)})
                      </div>
                      <div className="flex items-center gap-2 text-muted-foreground">
                        <span>{h.uploadedBy} · {new Date(h.uploadedAt).toLocaleString()}</span>
                        <Badge variant={h.status === "Active" ? "default" : h.status === "Withdrawn" ? "destructive" : "secondary"}>{h.status}</Badge>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {p.status !== "Withdrawn" && (
              <div className="rounded-md border border-destructive/30 bg-destructive/5 p-4 space-y-2">
                <p className="text-sm font-medium text-destructive flex items-center gap-1.5">
                  <Trash2 className="h-4 w-4" />
                  Withdraw consent
                </p>
                <p className="text-xs text-muted-foreground">Withdrawing consent blocks fingerprint capture and research processing for this participant.</p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <Input
                    value={withdrawReason}
                    onChange={(e) => setWithdrawReason(e.target.value)}
                    placeholder="Reason for withdrawal (required)"
                  />
                  <Button variant="destructive" onClick={handleWithdraw} disabled={withdrawing || !withdrawReason.trim()}>
                    {withdrawing ? "Withdrawing..." : "Withdraw consent"}
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
