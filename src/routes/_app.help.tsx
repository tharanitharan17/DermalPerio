import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";

export const Route = createFileRoute("/_app/help")({
  component: Help,
  head: () => ({ meta: [{ title: "Help & user guide — DermalPerio" }, { name: "description", content: "User guide and workflow help." }] }),
});

function Help() {
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="Help & user guide" description="Common workflows and quick answers." />
      <Card><CardHeader><CardTitle className="text-sm">Participant workflow</CardTitle></CardHeader>
        <CardContent>
          <ol className="list-inside list-decimal space-y-1 text-sm">
            <li>Register anonymous participant</li>
            <li>Verify inclusion & exclusion criteria</li>
            <li>Confirm informed consent</li>
            <li>Assign study group (I / II / III)</li>
            <li>Dentist records periodontal findings</li>
            <li>Researcher captures / uploads fingerprint (temporary only)</li>
            <li>Local preprocessing extracts features</li>
            <li>Original fingerprint image is deleted</li>
            <li>Save derived, non-invertible features only</li>
            <li>Generate categorical susceptibility (Low / Medium / High)</li>
            <li>Review & finalize record</li>
          </ol>
        </CardContent>
      </Card>
      <Card><CardHeader><CardTitle className="text-sm">FAQ</CardTitle></CardHeader>
        <CardContent>
          <Accordion type="single" collapsible>
            {[
              ["Where are the fingerprint images stored?", "Nowhere. They are processed in memory and discarded immediately after feature extraction."],
              ["Does the app use cloud AI?", "No. All processing and any model inference runs locally."],
              ["How do I sign in?", "Use your local credentials. The demo role picker on the login page is for UI review only."],
              ["Where are the exports?", "Reports & exports page. CSV, SPSS-compatible CSV, and printable PDF via browser print."],
              ["What if fingerprint quality is poor?", "The pipeline flags it. Recapture is required and only the failed event is logged, not the image."],
            ].map(([q, a]) => (
              <AccordionItem key={q} value={q}><AccordionTrigger className="text-sm">{q}</AccordionTrigger><AccordionContent className="text-sm text-muted-foreground">{a}</AccordionContent></AccordionItem>
            ))}
          </Accordion>
        </CardContent>
      </Card>
    </div>
  );
}
