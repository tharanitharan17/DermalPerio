import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { api } from "@/lib/api";
import { PROTOCOL, type StudyGroup } from "@/lib/protocol";
import { useAuth } from "@/lib/auth";
import { PageHeader, ResearchDisclaimer } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/participants/new")({
  component: Register,
  head: () => ({ meta: [{ title: "Register participant — DermalPerio" }, { name: "description", content: "Register a new anonymous participant." }] }),
});

function Register() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [age, setAge] = useState(""); const [gender, setGender] = useState("Female");
  const [group, setGroup] = useState<StudyGroup>("I");
  const [institution, setInstitution] = useState<string>(PROTOCOL.approvedInstitutions[0]);
  const [category, setCategory] = useState<"case" | "control">("case");
  const [ageError, setAgeError] = useState<string | null>(null);

  const ageNum = Number(age);
  const ageOk = age && !isNaN(ageNum) && ageNum >= PROTOCOL.ageMin && ageNum <= PROTOCOL.ageMax;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ageOk) { setAgeError(`Age must be ${PROTOCOL.ageMin}-${PROTOCOL.ageMax}`); return; }
    try {
      const p = api.createParticipant({ group, age: ageNum, gender: gender as any, institution, category, createdBy: user!.id });
      toast.success(`Registered ${p.id}`);
      nav({ to: "/participants/$id", params: { id: p.id } });
    } catch (err: any) { toast.error(err.message); }
  }

  return (
    <div className="max-w-3xl">
      <PageHeader title="Register participant" description="Anonymous identifiers are generated automatically. Names are not stored in the research dataset." />
      <ResearchDisclaimer />
      <Card className="mt-4"><CardHeader><CardTitle className="text-base">Participant details</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={submit} className="grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <Alert>
                <AlertTitle>Anonymous ID</AlertTitle>
                <AlertDescription>An identifier such as <code>PD-###</code> is generated on save. No personal name is required.</AlertDescription>
              </Alert>
            </div>
            <div>
              <Label>Age *</Label>
              <Input inputMode="numeric" value={age} onChange={(e) => { setAge(e.target.value); setAgeError(null); }} />
              <p className="mt-1 text-xs text-muted-foreground">Inclusion: {PROTOCOL.ageMin}–{PROTOCOL.ageMax} years.</p>
              {ageError && <p className="mt-1 text-xs text-destructive">{ageError}</p>}
            </div>
            <div><Label>Gender</Label>
              <Select value={gender} onValueChange={setGender}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{["Female","Male","Other","Undisclosed"].map(g => <SelectItem key={g} value={g}>{g}</SelectItem>)}</SelectContent>
              </Select></div>
            <div><Label>Study group *</Label>
              <Select value={group} onValueChange={(v) => setGroup(v as StudyGroup)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{PROTOCOL.groups.map(g => <SelectItem key={g.id} value={g.id}>{g.name} (target {g.target})</SelectItem>)}</SelectContent>
              </Select></div>
            <div><Label>Case / Control *</Label>
              <Select value={category} onValueChange={(v) => setCategory(v as any)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="case">Case (periodontal disease)</SelectItem><SelectItem value="control">Control (healthy periodontium)</SelectItem></SelectContent>
              </Select></div>
            <div className="md:col-span-2"><Label>Institution *</Label>
              <Select value={institution} onValueChange={setInstitution}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{PROTOCOL.approvedInstitutions.map(i => <SelectItem key={i} value={i}>{i}</SelectItem>)}</SelectContent>
              </Select>
              <p className="mt-1 text-xs text-muted-foreground">Only approved dental hospitals / institutions are permitted.</p>
            </div>
            <div className="md:col-span-2 flex justify-end gap-2 border-t pt-4">
              <Button type="button" variant="outline" onClick={() => nav({ to: "/participants" })}>Cancel</Button>
              <Button type="submit">Save & continue to eligibility</Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
