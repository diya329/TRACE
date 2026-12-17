export type UserRole = 'FIELD_OFFICER' | 'SUPERVISOR' | 'ADMIN';

export type AccountStatus = 'ACTIVE' | 'SUSPENDED';

export type PresumptiveCategory =
  | 'POSITIVE'
  | 'NEGATIVE'
  | 'INCONCLUSIVE'
  | 'INVALID_IMAGE'
  | 'PENDING';

export type ReviewStatus =
  | 'PENDING'
  | 'ACCEPTED'
  | 'FLAGGED'
  | 'RETEST_REQUIRED'
  | 'SUPERVISOR_VERIFIED';

export type LocationSource = 'GPS' | 'MANUAL_FALLBACK';

export type SyncState = 'LOCAL_DRAFT_UNSIGNED' | 'PENDING_SYNC' | 'SERVER_SIGNED';

export interface RoleDefinition {
  id: UserRole;
  label: string;
  permissions: string[];
}

export interface OfficerUser {
  id: string;
  officerId: string;
  name: string;
  email: string;
  role: UserRole;
  unit: string;
  badgeNumber: string;
  status: AccountStatus;
  supervisorId?: string;
  isDemoAccount: boolean;
  authProvider: 'DEMO_PASSWORD' | 'FIREBASE_GOOGLE';
  createdAt: string;
}

export interface CaseRecord {
  caseReference: string;
  title: string;
  jurisdiction: string;
  openedAt: string;
  status: 'OPEN' | 'UNDER_REVIEW' | 'CLOSED';
}

export interface ReferencePatchSpec {
  id: string;
  name: string;
  expectedRgb: [number, number, number];
  expectedLab: [number, number, number];
  roiNorm: { x: number; y: number; w: number; h: number };
}

export interface ReferenceCardConfig {
  id: string;
  name: string;
  manufacturer: string;
  version: string;
  isDemoProfile: boolean;
  patches: ReferencePatchSpec[];
  updatedAt: string;
  updatedBy: string;
}

export interface ColorBandRule {
  label: string;
  targetLab: [number, number, number];
  maxDeltaE: number;
  swatchHex: string;
  notes: string;
}

export interface ClassificationProfile {
  id: string;
  name: string;
  kitManufacturer: string;
  testType: string;
  referenceCardId: string;
  version: string;
  isDemoProfile: boolean;
  validationStatus: 'DEMONSTRATION_ONLY' | 'LAB_VALIDATED';
  minConfidenceForCall: number;
  positiveBands: ColorBandRule[];
  negativeBands: ColorBandRule[];
  methodologyNotes: string;
  updatedAt: string;
  updatedBy: string;
}

export interface TestKitConfig {
  id: string;
  kitModel: string;
  manufacturer: string;
  testType: string;
  classificationProfileId: string;
  referenceCardId: string;
  lotPrefix: string;
}

export interface ImageQualityReport {
  overallPass: boolean;
  blurScore: number; // Laplacian variance proxy (higher = sharper)
  blurPass: boolean;
  meanLuminance: number; // 0-255
  lightingPass: boolean;
  overexposedRatio: number; // 0-1
  overexposurePass: boolean;
  underexposedRatio: number; // 0-1
  underexposurePass: boolean;
  referenceCardVisible: boolean;
  referenceCardConfidence: number; // 0-100
  testAreaVisible: boolean;
  issues: string[];
}

export interface CalibrationPatchObservation {
  patchId: string;
  patchName: string;
  expectedRgb: [number, number, number];
  observedRgb: [number, number, number];
  correctedRgb: [number, number, number];
  deltaEBefore: number;
  deltaEAfter: number;
}

export interface CalibrationReport {
  status: 'CALIBRATED' | 'FAILED_CARD_NOT_DETECTED' | 'FAILED_QUALITY';
  referenceCardId: string;
  referenceCardVersion: string;
  whiteBalanceGains: { r: number; g: number; b: number };
  lightingEstimateKelvin: number;
  meanDeltaEBefore: number;
  meanDeltaEAfter: number;
  patchObservations: CalibrationPatchObservation[];
  rawReactionRgb: [number, number, number];
  calibratedReactionRgb: [number, number, number];
  calibratedReactionHex: string;
  calibratedReactionLab: [number, number, number];
}

export interface ClassificationResult {
  id: string;
  testId: string;
  profileId: string;
  profileVersion: string;
  profileName: string;
  isDemoProfile: boolean;
  category: PresumptiveCategory;
  confidence: number; // 0-100
  nearestPositiveBand?: { label: string; deltaE: number; swatchHex: string };
  nearestNegativeBand?: { label: string; deltaE: number; swatchHex: string };
  observedColorDescription: string;
  rationale: string;
  qualityReport: ImageQualityReport;
  calibrationReport: CalibrationReport;
  geminiAdvisory?: string;
  analysedAt: string;
}

export interface CapturedImageRecord {
  id: string;
  testId: string;
  mimeType: string;
  dataUrl: string;
  fileSizeBytes: number;
  width: number;
  height: number;
  sha256: string;
  calibratedSha256?: string;
  isSimulated: boolean;
  demoScenario?: 'POSITIVE' | 'NEGATIVE' | 'INCONCLUSIVE' | 'INVALID_IMAGE';
  capturedAt: string;
}

export interface DigitalSignatureRecord {
  keyId: string;
  algorithm: 'Ed25519';
  signatureHex: string;
  canonicalPayloadHash: string;
  publicKeyPem: string;
  signedAt: string;
}

export interface EvidenceRecord {
  id: string;
  testId: string;
  originalImageSha256: string;
  calibratedImageSha256: string;
  presumptiveClassification: PresumptiveCategory;
  classificationConfidence: number;
  calibrationProfileId: string;
  calibrationProfileVersion: string;
  officerId: string;
  caseReference: string;
  utcTimestamp: string;
  gpsLatitude: number | null;
  gpsLongitude: number | null;
  gpsAccuracyMeters: number | null;
  locationSource: LocationSource;
  locationLabel?: string;
  deviceInfo: string;
  reviewStatus: ReviewStatus;
  signature: DigitalSignatureRecord;
  canonicalPayload: string;
  createdAt: string;
  isSimulated: boolean;
}

export interface EvidenceVerificationReport {
  testId: string;
  imageIntegrity: 'VERIFIED' | 'FAILED';
  digitalSignature: 'VALID' | 'INVALID';
  recordIntegrity: 'VERIFIED' | 'FAILED';
  recomputedImageSha256: string;
  storedImageSha256: string;
  recomputedRecordHash: string;
  storedRecordHash: string;
  signingKeyId: string;
  verificationTimestamp: string;
  trustBoundaries: {
    cryptographicIntegrity: string;
    officerAttestation: string;
    gpsMetadata: string;
    deviceTimestamp: string;
  };
  tamperSimulated?: boolean;
}

export interface CustodyEvent {
  id: string;
  testId: string;
  userId: string;
  officerId: string;
  userName: string;
  timestamp: string;
  eventType:
    | 'TEST_INITIATED'
    | 'IMAGE_CAPTURED'
    | 'IMAGE_UPLOADED'
    | 'IMAGE_ANALYSED'
    | 'RESULT_GENERATED'
    | 'RESULT_REVIEWED'
    | 'EVIDENCE_SIGNED'
    | 'EVIDENCE_EXPORTED'
    | 'EVIDENCE_VERIFIED'
    | 'OFFLINE_SYNCED';
  metadata: Record<string, string | number | boolean | null>;
}

export interface ReviewRecord {
  id: string;
  testId: string;
  reviewerUserId: string;
  reviewerOfficerId: string;
  reviewerName: string;
  reviewerRole: UserRole;
  action: 'ACCEPTED' | 'FLAGGED' | 'RETEST_REQUIRED' | 'SUPERVISOR_VERIFIED';
  originalAutomatedResult: PresumptiveCategory;
  reviewedInterpretation: PresumptiveCategory;
  notes: string;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  userId: string;
  officerId: string;
  userName: string;
  role: UserRole;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
}

export interface FieldTest {
  testId: string;
  officerUserId: string;
  officerId: string;
  officerName: string;
  caseReference: string;
  kitId: string;
  kitManufacturer: string;
  testType: string;
  classificationProfileId: string;
  sampleRef: string;
  registeredAtUtc: string;
  deviceTimestamp: string;
  gpsLatitude: number | null;
  gpsLongitude: number | null;
  gpsAccuracyMeters: number | null;
  locationSource: LocationSource;
  locationLabel: string;
  fieldNotes: string;
  deviceInfo: string;
  status: 'REGISTERED' | 'IMAGE_CAPTURED' | 'ANALYSED' | 'FINALIZED';
  syncState: SyncState;
  reviewStatus: ReviewStatus;
  reviewedInterpretation?: PresumptiveCategory;
  isSimulated: boolean;
  capturedImage?: CapturedImageRecord;
  classification?: ClassificationResult;
  evidenceRecord?: EvidenceRecord;
  reviews: ReviewRecord[];
  custodyEvents: CustodyEvent[];
}

export interface SigningKeySummary {
  keyId: string;
  algorithm: 'Ed25519';
  status: 'ACTIVE' | 'RETIRED_VERIFY_ONLY';
  publicKeyFingerprint: string;
  publicKeyPem: string;
  createdAt: string;
  recordsSignedCount: number;
}

export interface AppSettings {
  agencyName: string;
  divisionName: string;
  requireGpsOrExplicitManualReason: boolean;
  autoFlagInconclusiveForSupervisor: boolean;
  minBlurThreshold: number;
  minConfidenceThreshold: number;
  demonstrationModeEnabled: boolean;
}

export interface OfflineDraftTest {
  draftId: string;
  savedAt: string;
  syncState: 'LOCAL_DRAFT_UNSIGNED' | 'PENDING_SYNC';
  registration: {
    caseReference: string;
    kitId: string;
    kitManufacturer: string;
    testType: string;
    classificationProfileId: string;
    sampleRef: string;
    gpsLatitude: number | null;
    gpsLongitude: number | null;
    gpsAccuracyMeters: number | null;
    locationSource: LocationSource;
    locationLabel: string;
    fieldNotes: string;
  };
  imageDataUrl?: string;
  imageMimeType?: string;
  imageWidth?: number;
  imageHeight?: number;
  isSimulated?: boolean;
  demoScenario?: 'POSITIVE' | 'NEGATIVE' | 'INCONCLUSIVE' | 'INVALID_IMAGE';
}

export type SampleDatasetCategory =
  | 'POSITIVE_REACTION'
  | 'NEGATIVE_REACTION'
  | 'INCONCLUSIVE_REACTION'
  | 'POOR_LIGHTING_SHADOWS'
  | 'REFERENCE_COLOR_CARDS'
  | 'CAMERA_ANGLES_QUALITY';

export interface DemonstrationSample {
  sampleId: string;
  filename: string;
  imageUrl: string;
  category: SampleDatasetCategory;
  categoryLabel: string;
  dataDesignation: 'SYNTHETIC_DEMO_DATA';
  lightingCondition: string;
  imageQuality: string;
  referenceCardAvailable: boolean;
  expectedOutput: 'POSITIVE' | 'NEGATIVE' | 'INCONCLUSIVE' | 'INVALID_IMAGE';
  expectedOutputLabel: string;
  description: string;
  recommendedProfileId: string;
  defaultReactionRoi: { x: number; y: number; w: number; h: number };
  isReferenceCardOnly: boolean;
}

export interface DemonstrationDatasetManifest {
  datasetVersion: string;
  notice: string;
  totalCount: number;
  samples: DemonstrationSample[];
}
