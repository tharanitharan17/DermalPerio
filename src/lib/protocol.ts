// Study protocol constants — LOCKED to IEC-approved values.
export const PROTOCOL = {
  title:
    "Evaluation and Correlation of Digital Dermal Patterns with Periodontal Disease Susceptibility",
  subtitle: "A Novel Diagnostic Approach",
  totalParticipants: 150,
  groups: [
    { id: "I", name: "Group I", target: 50 },
    { id: "II", name: "Group II", target: 50 },
    { id: "III", name: "Group III", target: 50 },
  ] as const,
  ageMin: 18,
  ageMax: 40,
  patterns: ["Whorl", "Loop", "Arch", "Unclear"] as const,
  periodontalStatus: ["Healthy", "Gingivitis", "Periodontitis"] as const,
  susceptibility: ["Low", "Medium", "High"] as const,
  disclaimer:
    "This application is intended only for academic research and periodontal disease susceptibility screening. It does not replace clinical examination, diagnosis, or treatment by a qualified dental professional.",
  resultDisclaimer:
    "This result indicates periodontal disease susceptibility for research purposes and is not a confirmed diagnosis.",
  approvedInstitutions: [
    "Government Dental College & Hospital",
    "Institutional Dental Hospital",
    "Approved Dental Institution",
  ],
} as const;

export type StudyGroup = (typeof PROTOCOL.groups)[number]["id"];
export type Pattern = (typeof PROTOCOL.patterns)[number];
export type PeriodontalStatus = (typeof PROTOCOL.periodontalStatus)[number];
export type Susceptibility = (typeof PROTOCOL.susceptibility)[number];
