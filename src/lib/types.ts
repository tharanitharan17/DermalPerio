import type { Pattern, PeriodontalStatus, StudyGroup, Susceptibility } from "./protocol";

export type Role =
  | "PrincipalInvestigator"
  | "Researcher"
  | "Dentist"
  | "Statistician"
  | "Administrator";

export const ROLE_LABELS: Record<Role, string> = {
  Administrator: "Administrator",
  PrincipalInvestigator: "Principal Investigator",
  Researcher: "Researcher",
  Dentist: "Dentist / Clinical Examiner",
  Statistician: "Statistician",
};

export function getRoleDisplayName(role?: Role | string | null): string {
  if (!role) return "—";
  return (ROLE_LABELS as Record<string, string>)[role] ?? role;
}

export interface User {
  id: string;
  username: string;
  fullName: string;
  role: Role;
  active: boolean;
}

export type RecordStatus =
  | "Draft"
  | "EligibilityPending"
  | "Ineligible"
  | "ConsentPending"
  | "PeriodontalPending"
  | "FingerprintPending"
  | "FeatureExtractionFailed"
  | "ReadyForReview"
  | "Completed"
  | "Locked"
  | "Withdrawn";

export interface Eligibility {
  ageInRange: boolean;
  caseOrControl: "case" | "control" | null;
  writtenConsent: boolean;
  exclusion: {
    systemicDisease: boolean;
    diabetes: boolean;
    hypertension: boolean;
    recentPerioTreatment: boolean;
    noConsent: boolean;
  };
  eligible: boolean;
}

export interface Consent {
  obtained: boolean;
  date: string;
  documentRef: string;
  researcherId: string;
  dataUsageExplained: boolean;
  privacyExplained: boolean;
  voluntaryConfirmed: boolean;
  documentId?: string;
  documentFilename?: string;
  documentUploadedAt?: string;
  documentUploadedBy?: string;
  encryptedAtRest?: boolean;
  withdrawnAt?: string;
}

export interface ConsentDocumentMeta {
  id: string;
  participantId: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  sha256Hash: string;
  encryptedAtRest: boolean;
  documentRef: string;
  uploadedBy: string;
  uploadedAt: string;
  replacedBy?: string | null;
  isCurrent: boolean;
  status: "Active" | "Replaced" | "Withdrawn";
}

export interface GroupHistoryEntry {
  id: number;
  previousGroup: StudyGroup | null;
  previousGroupLabel?: string | null;
  newGroup: StudyGroup;
  newGroupLabel?: string;
  changedBy: string;
  changedAt: string;
  reason: string;
}

export interface FieldAuditEntry {
  id: number;
  fieldName: string;
  previousValue: string;
  newValue: string;
  changedBy: string;
  changedByRole: string;
  changedAt: string;
  reason: string;
}

export interface PeriodontalAssessment {
  status: PeriodontalStatus | null;
  caseControl: 0 | 1 | null;
  clinicalNotes: string;
  examinationDate: string;
  examinerId: string;
  plaqueFindings: string;
  gingivalCondition: string;
  bleeding: "None" | "Localized" | "Generalized" | "";
  pocketFindings: string;
  observations: string;
}

export interface FingerprintFeatures {
  pattern: Pattern | null;
  patternSummaryRule?: string;
  completedFingers?: number;
  ridgeDensity: number | null;
  autoRidgeDensity?: number | null;
  manualRidgeDensity?: number | null;
  ridgeDensitySource?: "automatic" | "manual_correction" | null;
  ridgeDensityCorrectedAt?: string | null;
  ridgeDensityCorrectedBy?: string | null;
  ridgeDensityCorrectionReason?: string | null;
  minutiaeCount: number | null;
  ridgeFlow: number | null;
  ridgeFrequency: number | null;
  qualityScore: number | null;
  quality: "Good" | "Acceptable" | "Poor" | "Invalid" | null;
  extracted: boolean;
  processingDate: string | null;
  algorithmVersion: string;
  manuallyCorrected: boolean;
  correctionReason?: string;
}

export interface Participant {
  id: string; // PD-XXX
  group: StudyGroup;
  groupLabel?: string;
  registrationDate: string;
  age: number;
  gender: "Male" | "Female" | "Other" | "Undisclosed";
  institution: string;
  category: "case" | "control" | null;
  eligibility: Eligibility;
  consent: Consent;
  periodontal: PeriodontalAssessment;
  fingerprint: FingerprintFeatures;
  susceptibility: Susceptibility | null;
  modelVersion?: string;
  resultDate?: string;
  status: RecordStatus;
  withdrawn?: {
    date: string;
    reason: string;
    retainData: boolean;
    authorizedBy: string;
    notes: string;
  };
  createdBy: string;
  updatedBy?: string;
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  timestamp: string;
  userId: string;
  role: Role;
  action: string;
  participantId?: string;
  recordType?: string;
  previousValue?: string;
  newValue?: string;
  reason?: string;
  status: "success" | "warning" | "error";
}

export interface BackupEntry {
  id: string;
  date: string;
  fileRef: string;
  authorizedBy: string;
  integrityVerified: boolean;
  restoreTested: boolean;
  notes: string;
}

export interface ModelMetrics {
  algorithm: string;
  version: string;
  trainedAt: string;
  trainedBy: string;
  datasetSize: number;
  trainSize: number;
  testSize: number;
  accuracy: number;
  sensitivity: number;
  specificity: number;
  precision: number;
  recall: number;
  f1: number;
  rocAuc: number;
  cvScore: number;
  confusionMatrix: number[][];
}
