import { createFileRoute } from "@tanstack/react-router";
import { PageHeader, ResearchDisclaimer } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PROTOCOL } from "@/lib/protocol";

export const Route = createFileRoute("/_app/ethics")({
  component: Ethics,
  head: () => ({ meta: [{ title: "Ethics & privacy — DermalPerio" }, { name: "description", content: "Ethics, privacy, and IEC rectifications." }] }),
});

function Ethics() {
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="Ethics & privacy" />
      <ResearchDisclaimer />
      <Card><CardHeader><CardTitle className="text-base">Study governance</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p><strong>Study:</strong> {PROTOCOL.title} — {PROTOCOL.subtitle}.</p>
          <p><strong>Design:</strong> cross-sectional study, {PROTOCOL.totalParticipants} participants in 3 groups of 50.</p>
          <p><strong>Institutional Ethics Committee:</strong> clearance status is maintained by the Principal Investigator on file.</p>
          <p><strong>Written informed consent:</strong> mandatory. No processing may proceed without it.</p>
          <p><strong>Anonymous IDs:</strong> only <code>PD-###</code> identifiers appear in the research dataset.</p>
          <p><strong>Minimal data collection:</strong> only fields required by the protocol are recorded.</p>
          <p><strong>Local processing:</strong> the application runs on an approved local workstation. No external services are called.</p>
          <p><strong>No permanent fingerprint storage:</strong> original images are used only for in-memory preprocessing and are discarded immediately after extraction.</p>
          <p><strong>Data withdrawal:</strong> participants may withdraw at any time via the withdrawal management page.</p>
        </CardContent>
      </Card>
      <Card><CardHeader><CardTitle className="text-base">IEC rectifications</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          {[
            ["Storage of fingerprint", "Fingerprints are collected only for temporary preprocessing. Original images are never stored."],
            ["Hacking issue", "Original fingerprint images are not maintained. Access to derived research data is restricted, encrypted, logged, and locally controlled."],
            ["Not using external AI", "No external, generative, or cloud AI services are used. Any predictive model runs locally on anonymized derived features."],
            ["Study population", "Population is 150 participants divided into 3 groups of 50, per statistician review."],
            ["Institution eligibility", "Only approved dental clinics, hospitals, or institutions may be selected as the study location."],
          ].map(([t, d]) => (
            <div key={t} className="rounded-md border p-3">
              <div className="font-medium">{t}</div>
              <div className="text-muted-foreground">{d}</div>
            </div>
          ))}
        </CardContent>
      </Card>
      <Card><CardHeader><CardTitle className="text-base">Language and claims</CardTitle></CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          <p>This application does not claim zero risk or that hacking is impossible. Risk is minimized because original fingerprint images are not stored,
            access is restricted, and processing is performed locally.</p>
        </CardContent>
      </Card>
    </div>
  );
}
