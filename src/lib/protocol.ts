// Study protocol constants — LOCKED to IEC-approved values.
export const PROTOCOL = {
  title:
    "Evaluation and Correlation of Digital Dermal Patterns with Periodontal Disease Susceptibility",
  subtitle: "A Novel Diagnostic Approach",
  totalParticipants: 150,
  groups: [
    { id: "I", name: "Group I — Healthy", shortName: "Group I", target: 50 },
    { id: "II", name: "Group II — Gingivitis", shortName: "Group II", target: 50 },
    { id: "III", name: "Group III — Periodontitis", shortName: "Group III", target: 50 },
  ] as const,
  ageMin: 18,
  ageMax: 40,
  patterns: ["Loop", "Whorl", "Arch", "Inconclusive", "Unknown", "Unclear"] as const,
  periodontalStatus: ["Healthy", "Gingivitis", "Periodontitis"] as const,
  susceptibility: ["Low", "Medium", "High"] as const,
  configurableSecondaryId: {
    enabled: false,
    label: "Optional Secondary Identifier (Pending Supervisor Confirmation)",
  },
  disclaimer:
    "This application is intended only for academic research and periodontal disease susceptibility screening. It does not replace clinical examination, diagnosis, or treatment by a qualified dental professional.",
  resultDisclaimer:
    "This result indicates periodontal disease susceptibility for research purposes and is not a confirmed diagnosis.",
  canonicalInstitution: "SRI VENKATESHWARAA DENTAL COLLEGE",
  approvedInstitutions: [
    "SRI VENKATESHWARAA DENTAL COLLEGE",
  ],
} as const;

export type StudyGroup = (typeof PROTOCOL.groups)[number]["id"];
export type Pattern = (typeof PROTOCOL.patterns)[number];
export type PeriodontalStatus = (typeof PROTOCOL.periodontalStatus)[number];
export type Susceptibility = (typeof PROTOCOL.susceptibility)[number];

export function getStudyGroupLabel(groupId?: string | null): string {
  const found = PROTOCOL.groups.find((g) => g.id === groupId);
  return found ? found.name : groupId || "—";
}
