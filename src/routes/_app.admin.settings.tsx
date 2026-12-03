import { createFileRoute } from "@tanstack/react-router";
import { PROTOCOL } from "@/lib/protocol";
import { PageHeader } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/_app/admin/settings")({
  component: Settings,
  head: () => ({ meta: [{ title: "System settings — DermalPerio" }, { name: "description", content: "Configurable local system settings." }] }),
});

function Settings() {
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="System settings" description="Local application configuration. Changes are locked to protocol values." />
      <Card><CardHeader><CardTitle className="text-base">Study configuration</CardTitle></CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          <div><Label>Total participants</Label><Input value={PROTOCOL.totalParticipants} readOnly /></div>
          <div><Label>Groups</Label><Input value={PROTOCOL.groups.map(g => `${g.id}=${g.target}`).join(" · ")} readOnly /></div>
          <div><Label>Age min</Label><Input value={PROTOCOL.ageMin} readOnly /></div>
          <div><Label>Age max</Label><Input value={PROTOCOL.ageMax} readOnly /></div>
          <div className="md:col-span-2"><Label>Approved institutions</Label>
            <ul className="mt-1 list-inside list-disc rounded-md border bg-muted/40 p-3 text-sm">
              {PROTOCOL.approvedInstitutions.map(i => <li key={i}>{i}</li>)}
            </ul>
          </div>
        </CardContent>
      </Card>
      <Card><CardHeader><CardTitle className="text-base">Environment</CardTitle></CardHeader>
        <CardContent className="grid gap-2 text-sm text-muted-foreground md:grid-cols-2">
          <div>Application host: <code>http://127.0.0.1:8080</code></div>
          <div>Backend host: <code>http://127.0.0.1:8000</code></div>
          <div>External API calls: <span className="text-destructive">disabled</span></div>
          <div>Cloud AI: <span className="text-destructive">disabled</span></div>
          <div>Cloud storage: <span className="text-destructive">disabled</span></div>
          <div>Analytics: <span className="text-destructive">disabled</span></div>
        </CardContent>
      </Card>
    </div>
  );
}
