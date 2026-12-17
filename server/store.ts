import fs from 'fs';
import path from 'path';
import type {
  AppSettings,
  AuditLogEntry,
  CaseRecord,
  ClassificationProfile,
  CustodyEvent,
  EvidenceRecord,
  FieldTest,
  OfficerUser,
  ReferenceCardConfig,
  RoleDefinition,
  TestKitConfig,
} from '../src/types/trace.ts';
import {
  canonicalizeObject,
  hashPassword,
  sha256Buffer,
  sha256String,
  signCanonicalPayload,
} from './crypto.ts';
import { rgbToLab, runDeterministicClassification } from './colorimetry.ts';

export interface StoredUser extends OfficerUser {
  passwordHash: string;
}

export interface SessionEntry {
  token: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
}

export interface TraceRelationalStore {
  roles: RoleDefinition[];
  users: StoredUser[];
  cases: CaseRecord[];
  reference_cards: ReferenceCardConfig[];
  classification_profiles: ClassificationProfile[];
  test_kits: TestKitConfig[];
  field_tests: FieldTest[];
  audit_logs: AuditLogEntry[];
  sessions: Map<string, SessionEntry>;
  settings: AppSettings;
}

const DEMO_IMAGE_FILES = {
  positive: 'src/assets/images/demo_marquis_positive_1797404961543.jpg',
  negative: 'src/assets/images/demo_cobalt_negative_1797404964604.jpg',
  inconclusive: 'src/assets/images/demo_ambiguous_inconclusive_1797404962931.jpg',
  invalid: 'src/assets/images/demo_invalid_capture_1797404964561.jpg',
};

function readAssetDigest(relPath: string): { sha256: string; byteLength: number; publicUrl: string } {
  const fullPath = path.resolve(process.cwd(), relPath);
  if (fs.existsSync(fullPath)) {
    const buf = fs.readFileSync(fullPath);
    return {
      sha256: sha256Buffer(buf),
      byteLength: buf.byteLength,
      publicUrl: `/${relPath}`,
    };
  }
  const fallbackBuf = Buffer.from(`synthetic:${relPath}`);
  return {
    sha256: sha256Buffer(fallbackBuf),
    byteLength: fallbackBuf.byteLength,
    publicUrl: `/${relPath}`,
  };
}

function makePatch(
  id: string,
  name: string,
  rgb: [number, number, number],
  roiNorm: { x: number; y: number; w: number; h: number }
) {
  return {
    id,
    name,
    expectedRgb: rgb,
    expectedLab: rgbToLab(rgb),
    roiNorm,
  };
}

export function buildCanonicalEvidencePayload(params: {
  testId: string;
  originalImageSha256: string;
  calibratedImageSha256: string;
  presumptiveClassification: string;
  classificationConfidence: number;
  calibrationProfileId: string;
  calibrationProfileVersion: string;
  officerId: string;
  caseReference: string;
  utcTimestamp: string;
  gpsLatitude: number | null;
  gpsLongitude: number | null;
  gpsAccuracyMeters: number | null;
  locationSource: string;
  deviceInfo: string;
  isSimulated: boolean;
}): string {
  return canonicalizeObject({
    schema: 'TRACE_EVIDENCE_V1',
    testId: params.testId,
    originalImageSha256: params.originalImageSha256,
    calibratedImageSha256: params.calibratedImageSha256,
    presumptiveClassification: params.presumptiveClassification,
    classificationConfidence: params.classificationConfidence,
    calibrationProfileId: params.calibrationProfileId,
    calibrationProfileVersion: params.calibrationProfileVersion,
    officerId: params.officerId,
    caseReference: params.caseReference,
    utcTimestamp: params.utcTimestamp,
    gpsLatitude: params.gpsLatitude,
    gpsLongitude: params.gpsLongitude,
    gpsAccuracyMeters: params.gpsAccuracyMeters,
    locationSource: params.locationSource,
    deviceInfo: params.deviceInfo,
    isSimulated: params.isSimulated,
  });
}

function createInitialStore(): TraceRelationalStore {
  const roles: RoleDefinition[] = [
    {
      id: 'FIELD_OFFICER',
      label: 'Field Officer',
      permissions: [
        'tests:create',
        'tests:capture_image',
        'tests:read_own',
        'evidence:finalize',
        'evidence:verify',
        'evidence:export_own',
      ],
    },
    {
      id: 'SUPERVISOR',
      label: 'Supervising Officer',
      permissions: [
        'tests:read_assigned',
        'tests:read_all_unit',
        'reviews:submit',
        'reviews:verify_records',
        'evidence:verify',
        'evidence:export',
        'reports:view',
      ],
    },
    {
      id: 'ADMIN',
      label: 'Administrator',
      permissions: [
        'users:manage',
        'roles:manage',
        'tests:read_all',
        'profiles:manage',
        'reference_cards:manage',
        'keys:manage',
        'audit_logs:read',
        'settings:manage',
        'evidence:verify',
        'evidence:export',
        'reviews:submit',
      ],
    },
  ];

  // Seeded demo accounts (clearly labelled as demonstration accounts in UI and metadata)
  const users: StoredUser[] = [
    {
      id: 'usr-off-4012',
      officerId: 'OFF-4012',
      name: 'Insp. Aarav Sharma',
      email: 'officer.demo@trace.gov.in',
      role: 'FIELD_OFFICER',
      unit: 'Metro Narcotics Task Force — Sector 4',
      badgeNumber: 'NCB-DEL-4012',
      status: 'ACTIVE',
      supervisorId: 'usr-sup-2041',
      isDemoAccount: true,
      authProvider: 'DEMO_PASSWORD',
      passwordHash: hashPassword('TraceField@2026'),
      createdAt: '2026-11-01T08:00:00.000Z',
    },
    {
      id: 'usr-off-4019',
      officerId: 'OFF-4019',
      name: 'SI Priya Nair',
      email: 'priya.demo@trace.gov.in',
      role: 'FIELD_OFFICER',
      unit: 'Metro Narcotics Task Force — Sector 4',
      badgeNumber: 'NCB-DEL-4019',
      status: 'ACTIVE',
      supervisorId: 'usr-sup-2041',
      isDemoAccount: true,
      authProvider: 'DEMO_PASSWORD',
      passwordHash: hashPassword('TraceField@2026'),
      createdAt: '2026-11-04T09:30:00.000Z',
    },
    {
      id: 'usr-sup-2041',
      officerId: 'SUP-2041',
      name: 'ACP Rajeshwar Verma',
      email: 'supervisor.demo@trace.gov.in',
      role: 'SUPERVISOR',
      unit: 'Metro Narcotics Task Force — North Zone',
      badgeNumber: 'NCB-SUP-2041',
      status: 'ACTIVE',
      isDemoAccount: true,
      authProvider: 'DEMO_PASSWORD',
      passwordHash: hashPassword('TraceSuper@2026'),
      createdAt: '2026-10-15T07:00:00.000Z',
    },
    {
      id: 'usr-adm-1001',
      officerId: 'ADM-1001',
      name: 'Dr. Kavita Deshmukh',
      email: 'admin.demo@trace.gov.in',
      role: 'ADMIN',
      unit: 'Central Forensic Systems Directorate',
      badgeNumber: 'CFSL-ADM-1001',
      status: 'ACTIVE',
      isDemoAccount: true,
      authProvider: 'DEMO_PASSWORD',
      passwordHash: hashPassword('TraceAdmin@2026'),
      createdAt: '2026-10-01T06:00:00.000Z',
    },
  ];

  const cases: CaseRecord[] = [
    {
      caseReference: 'FIR-2026-DEL-0842',
      title: 'Interstate Transit Screening — Ring Road Checkpoint',
      jurisdiction: 'New Delhi Central',
      openedAt: '2026-12-11T10:20:00.000Z',
      status: 'OPEN',
    },
    {
      caseReference: 'FIR-2026-DEL-0859',
      title: 'Parcel Terminal Field Screening — Cargo Bay 3',
      jurisdiction: 'IGI Freight Sector',
      openedAt: '2026-12-13T14:15:00.000Z',
      status: 'UNDER_REVIEW',
    },
    {
      caseReference: 'FIR-2026-DEL-0871',
      title: 'Port Control Inspection — Container Manifest #491',
      jurisdiction: 'South Metro Corridor',
      openedAt: '2026-12-15T09:10:00.000Z',
      status: 'OPEN',
    },
  ];

  const reference_cards: ReferenceCardConfig[] = [
    {
      id: 'RC-TRACE-8P-STD',
      name: 'TRACE Standard 8-Patch Laminated Reference Card (Demo)',
      manufacturer: 'TRACE Forensic Standards Lab',
      version: 'v2.1-demo',
      isDemoProfile: true,
      updatedAt: '2026-11-20T10:00:00.000Z',
      updatedBy: 'ADM-1001',
      patches: [
        makePatch('white', 'D65 White', [245, 245, 245], { x: 0.54, y: 0.28, w: 0.08, h: 0.1 }),
        makePatch('gray', 'Neutral 50% Gray', [148, 152, 156], { x: 0.54, y: 0.42, w: 0.08, h: 0.1 }),
        makePatch('black', 'Matte Black', [26, 28, 32], { x: 0.54, y: 0.56, w: 0.08, h: 0.1 }),
        makePatch('red', 'Chromatic Red', [224, 62, 52], { x: 0.54, y: 0.7, w: 0.08, h: 0.1 }),
        makePatch('green', 'Chromatic Green', [36, 176, 94], { x: 0.67, y: 0.28, w: 0.08, h: 0.1 }),
        makePatch('blue', 'Chromatic Blue', [24, 108, 212], { x: 0.67, y: 0.42, w: 0.08, h: 0.1 }),
        makePatch('yellow', 'Chromatic Yellow', [242, 218, 44], { x: 0.67, y: 0.56, w: 0.08, h: 0.1 }),
        makePatch('magenta', 'Chromatic Magenta', [226, 36, 146], { x: 0.67, y: 0.7, w: 0.08, h: 0.1 }),
      ],
    },
    {
      id: 'RC-NIK-6P-COMPACT',
      name: 'Compact 6-Patch Field Pouch Reference Strip (Demo)',
      manufacturer: 'ForenCheck Instrumentation',
      version: 'v1.4-demo',
      isDemoProfile: true,
      updatedAt: '2026-11-28T12:00:00.000Z',
      updatedBy: 'ADM-1001',
      patches: [
        makePatch('white', 'Reference White', [242, 242, 240], { x: 0.55, y: 0.36, w: 0.08, h: 0.12 }),
        makePatch('gray', 'Neutral Gray', [138, 142, 146], { x: 0.65, y: 0.36, w: 0.08, h: 0.12 }),
        makePatch('black', 'Reference Black', [30, 32, 34], { x: 0.75, y: 0.36, w: 0.08, h: 0.12 }),
        makePatch('red', 'Control Red', [218, 58, 48], { x: 0.55, y: 0.54, w: 0.08, h: 0.12 }),
        makePatch('blue', 'Control Blue', [26, 102, 206], { x: 0.65, y: 0.54, w: 0.08, h: 0.12 }),
        makePatch('yellow', 'Control Yellow', [240, 212, 42], { x: 0.75, y: 0.54, w: 0.08, h: 0.12 }),
      ],
    },
  ];

  const classification_profiles: ClassificationProfile[] = [
    {
      id: 'PROF-MARQUIS-DEMO-V2',
      name: 'Marquis Reagent Colorimetric Profile (Demo)',
      kitManufacturer: 'ForenCheck India',
      testType: 'Marquis Presumptive Screening',
      referenceCardId: 'RC-TRACE-8P-STD',
      version: 'v2.1-demo',
      isDemoProfile: true,
      validationStatus: 'DEMONSTRATION_ONLY',
      minConfidenceForCall: 68,
      positiveBands: [
        {
          label: 'Deep Violet-Purple Shift (Demo Target Band A)',
          targetLab: rgbToLab([84, 42, 128]),
          maxDeltaE: 26,
          swatchHex: '#542A80',
          notes: 'Demonstration chromogenic band for deep violet-purple reaction.',
        },
        {
          label: 'Dark Indigo-Violet Shift (Demo Target Band B)',
          targetLab: rgbToLab([58, 36, 98]),
          maxDeltaE: 24,
          swatchHex: '#3A2462',
          notes: 'Demonstration secondary dark violet reaction band.',
        },
      ],
      negativeBands: [
        {
          label: 'Clear / Unchanged Neutral Control',
          targetLab: rgbToLab([175, 180, 186]),
          maxDeltaE: 22,
          swatchHex: '#AFB4BA',
          notes: 'No chromogenic reaction observed against neutral pouch background.',
        },
      ],
      methodologyNotes:
        'DEMONSTRATION PROFILE ONLY. Replace with manufacturer-supplied, laboratory-validated CIELAB colorimetry tolerances prior to operational field deployment.',
      updatedAt: '2026-12-01T09:00:00.000Z',
      updatedBy: 'ADM-1001',
    },
    {
      id: 'PROF-COBALT-DEMO-V1',
      name: 'Cobalt Thiocyanate Screening Profile (Demo)',
      kitManufacturer: 'Safeguard Forensics',
      testType: 'Cobalt Thiocyanate Screening',
      referenceCardId: 'RC-TRACE-8P-STD',
      version: 'v1.4-demo',
      isDemoProfile: true,
      validationStatus: 'DEMONSTRATION_ONLY',
      minConfidenceForCall: 70,
      positiveBands: [
        {
          label: 'Turquoise-Blue Precipitate Shift (Demo Target)',
          targetLab: rgbToLab([34, 146, 178]),
          maxDeltaE: 22,
          swatchHex: '#2292B2',
          notes: 'Demonstration cyan-blue chromogenic band.',
        },
      ],
      negativeBands: [
        {
          label: 'Clear / Pale Neutral Control',
          targetLab: rgbToLab([168, 174, 180]),
          maxDeltaE: 24,
          swatchHex: '#A8AEB4',
          notes: 'Unchanged translucent control liquid.',
        },
      ],
      methodologyNotes:
        'DEMONSTRATION PROFILE ONLY. Configured specifically for Cobalt Thiocyanate kit geometry and neutral control bounds.',
      updatedAt: '2026-12-02T11:30:00.000Z',
      updatedBy: 'ADM-1001',
    },
    {
      id: 'PROF-DUQUENOIS-DEMO-V1',
      name: 'Duquenois-Levine Screening Profile (Demo)',
      kitManufacturer: 'ForenCheck India',
      testType: 'Duquenois-Levine Screening',
      referenceCardId: 'RC-NIK-6P-COMPACT',
      version: 'v1.2-demo',
      isDemoProfile: true,
      validationStatus: 'DEMONSTRATION_ONLY',
      minConfidenceForCall: 72,
      positiveBands: [
        {
          label: 'Lower-Layer Purple Chromogen (Demo Target)',
          targetLab: rgbToLab([108, 52, 136]),
          maxDeltaE: 22,
          swatchHex: '#6C3488',
          notes: 'Demonstration purple lower-phase band.',
        },
      ],
      negativeBands: [
        {
          label: 'Pale Neutral / Colorless Control',
          targetLab: rgbToLab([188, 190, 186]),
          maxDeltaE: 20,
          swatchHex: '#BCBEBA',
          notes: 'No violet chromogen transfer observed.',
        },
      ],
      methodologyNotes:
        'DEMONSTRATION PROFILE ONLY. Requires validated laboratory color-band calibration before operational use.',
      updatedAt: '2026-12-03T15:00:00.000Z',
      updatedBy: 'ADM-1001',
    },
  ];

  const test_kits: TestKitConfig[] = [
    {
      id: 'KIT-FC-MQ-01',
      kitModel: 'ForenCheck Marquis Pouch-A',
      manufacturer: 'ForenCheck India',
      testType: 'Marquis Presumptive Screening',
      classificationProfileId: 'PROF-MARQUIS-DEMO-V2',
      referenceCardId: 'RC-TRACE-8P-STD',
      lotPrefix: 'FC-MQ26',
    },
    {
      id: 'KIT-SG-CT-02',
      kitModel: 'Safeguard Cobalt Thiocyanate Kit-B',
      manufacturer: 'Safeguard Forensics',
      testType: 'Cobalt Thiocyanate Screening',
      classificationProfileId: 'PROF-COBALT-DEMO-V1',
      referenceCardId: 'RC-TRACE-8P-STD',
      lotPrefix: 'SG-CT26',
    },
    {
      id: 'KIT-FC-DL-03',
      kitModel: 'ForenCheck Duquenois-Levine Pouch-C',
      manufacturer: 'ForenCheck India',
      testType: 'Duquenois-Levine Screening',
      classificationProfileId: 'PROF-DUQUENOIS-DEMO-V1',
      referenceCardId: 'RC-NIK-6P-COMPACT',
      lotPrefix: 'FC-DL26',
    },
  ];

  const posImg = readAssetDigest(DEMO_IMAGE_FILES.positive);
  const negImg = readAssetDigest(DEMO_IMAGE_FILES.negative);
  const incImg = readAssetDigest(DEMO_IMAGE_FILES.inconclusive);

  // Build 3 realistic, cryptographically signed demonstration evidence records
  const refStd = reference_cards[0];
  const profMarquis = classification_profiles[0];
  const profCobalt = classification_profiles[1];

  function createSeededFinalizedTest(opts: {
    testId: string;
    officer: StoredUser;
    caseReference: string;
    kitId: string;
    kitManufacturer: string;
    testType: string;
    profile: ClassificationProfile;
    sampleRef: string;
    timestamp: string;
    lat: number;
    lng: number;
    accuracy: number;
    locationSource: 'GPS' | 'MANUAL_FALLBACK';
    locationLabel: string;
    fieldNotes: string;
    img: { sha256: string; byteLength: number; publicUrl: string };
    demoScenario: 'POSITIVE' | 'NEGATIVE' | 'INCONCLUSIVE';
    rawReactionRgb: [number, number, number];
    wbShift: [number, number, number];
    reviewStatus: 'ACCEPTED' | 'FLAGGED' | 'SUPERVISOR_VERIFIED';
    supervisorNote?: string;
  }): FieldTest {
    const sampledPatches = refStd.patches.map((p) => ({
      patchId: p.id,
      observedRgb: [
        Math.min(255, Math.max(0, Math.round(p.expectedRgb[0] * opts.wbShift[0]))),
        Math.min(255, Math.max(0, Math.round(p.expectedRgb[1] * opts.wbShift[1]))),
        Math.min(255, Math.max(0, Math.round(p.expectedRgb[2] * opts.wbShift[2]))),
      ] as [number, number, number],
    }));

    const classification = runDeterministicClassification({
      testId: opts.testId,
      profile: opts.profile,
      referenceCard: refStd,
      minBlurThreshold: 45,
      telemetry: {
        blurScore: opts.demoScenario === 'INCONCLUSIVE' ? 78.4 : 142.6,
        meanLuminance: opts.demoScenario === 'INCONCLUSIVE' ? 114.2 : 128.5,
        overexposedRatio: 0.032,
        underexposedRatio: 0.145,
        referenceCardVisible: true,
        referenceCardConfidence: opts.demoScenario === 'INCONCLUSIVE' ? 86.2 : 95.8,
        testAreaVisible: true,
        sampledPatches,
        rawReactionRgb: opts.rawReactionRgb,
      },
    });

    const calibratedImageSha256 = sha256String(
      `${opts.img.sha256}:${JSON.stringify(classification.calibrationReport.whiteBalanceGains)}:${classification.calibrationReport.calibratedReactionHex}`
    );

    const deviceInfo = 'TRACE Field Terminal / Android 15 PWA (Demo Capture)';
    const canonicalPayload = buildCanonicalEvidencePayload({
      testId: opts.testId,
      originalImageSha256: opts.img.sha256,
      calibratedImageSha256,
      presumptiveClassification: classification.category,
      classificationConfidence: classification.confidence,
      calibrationProfileId: opts.profile.id,
      calibrationProfileVersion: opts.profile.version,
      officerId: opts.officer.officerId,
      caseReference: opts.caseReference,
      utcTimestamp: opts.timestamp,
      gpsLatitude: opts.lat,
      gpsLongitude: opts.lng,
      gpsAccuracyMeters: opts.accuracy,
      locationSource: opts.locationSource,
      deviceInfo,
      isSimulated: true,
    });

    const signature = signCanonicalPayload(canonicalPayload);
    const evidenceRecord: EvidenceRecord = {
      id: `EVD-${opts.testId}`,
      testId: opts.testId,
      originalImageSha256: opts.img.sha256,
      calibratedImageSha256,
      presumptiveClassification: classification.category,
      classificationConfidence: classification.confidence,
      calibrationProfileId: opts.profile.id,
      calibrationProfileVersion: opts.profile.version,
      officerId: opts.officer.officerId,
      caseReference: opts.caseReference,
      utcTimestamp: opts.timestamp,
      gpsLatitude: opts.lat,
      gpsLongitude: opts.lng,
      gpsAccuracyMeters: opts.accuracy,
      locationSource: opts.locationSource,
      locationLabel: opts.locationLabel,
      deviceInfo,
      reviewStatus: opts.reviewStatus,
      signature,
      canonicalPayload,
      createdAt: opts.timestamp,
      isSimulated: true,
    };

    const custodyEvents: CustodyEvent[] = [
      {
        id: `EVT-${opts.testId}-01`,
        testId: opts.testId,
        userId: opts.officer.id,
        officerId: opts.officer.officerId,
        userName: opts.officer.name,
        timestamp: opts.timestamp,
        eventType: 'TEST_INITIATED',
        metadata: { caseReference: opts.caseReference, kitId: opts.kitId, simulated: true },
      },
      {
        id: `EVT-${opts.testId}-02`,
        testId: opts.testId,
        userId: opts.officer.id,
        officerId: opts.officer.officerId,
        userName: opts.officer.name,
        timestamp: opts.timestamp,
        eventType: 'IMAGE_CAPTURED',
        metadata: { sha256Prefix: opts.img.sha256.slice(0, 16), byteLength: opts.img.byteLength },
      },
      {
        id: `EVT-${opts.testId}-03`,
        testId: opts.testId,
        userId: opts.officer.id,
        officerId: opts.officer.officerId,
        userName: opts.officer.name,
        timestamp: opts.timestamp,
        eventType: 'IMAGE_ANALYSED',
        metadata: {
          profileId: opts.profile.id,
          category: classification.category,
          confidence: classification.confidence,
        },
      },
      {
        id: `EVT-${opts.testId}-04`,
        testId: opts.testId,
        userId: opts.officer.id,
        officerId: opts.officer.officerId,
        userName: opts.officer.name,
        timestamp: opts.timestamp,
        eventType: 'EVIDENCE_SIGNED',
        metadata: { keyId: signature.keyId, algorithm: 'Ed25519' },
      },
    ];

    const reviews = [];
    if (opts.reviewStatus === 'SUPERVISOR_VERIFIED') {
      const sup = users[2];
      reviews.push({
        id: `REV-${opts.testId}-01`,
        testId: opts.testId,
        reviewerUserId: sup.id,
        reviewerOfficerId: sup.officerId,
        reviewerName: sup.name,
        reviewerRole: sup.role,
        action: 'SUPERVISOR_VERIFIED' as const,
        originalAutomatedResult: classification.category,
        reviewedInterpretation: classification.category,
        notes: opts.supervisorNote || 'Calibration patches verified; forwarded for lab confirmation.',
        createdAt: opts.timestamp,
      });
      custodyEvents.push({
        id: `EVT-${opts.testId}-05`,
        testId: opts.testId,
        userId: sup.id,
        officerId: sup.officerId,
        userName: sup.name,
        timestamp: opts.timestamp,
        eventType: 'RESULT_REVIEWED',
        metadata: { action: 'SUPERVISOR_VERIFIED', reviewedInterpretation: classification.category },
      });
    }

    return {
      testId: opts.testId,
      officerUserId: opts.officer.id,
      officerId: opts.officer.officerId,
      officerName: opts.officer.name,
      caseReference: opts.caseReference,
      kitId: opts.kitId,
      kitManufacturer: opts.kitManufacturer,
      testType: opts.testType,
      classificationProfileId: opts.profile.id,
      sampleRef: opts.sampleRef,
      registeredAtUtc: opts.timestamp,
      deviceTimestamp: opts.timestamp,
      gpsLatitude: opts.lat,
      gpsLongitude: opts.lng,
      gpsAccuracyMeters: opts.accuracy,
      locationSource: opts.locationSource,
      locationLabel: opts.locationLabel,
      fieldNotes: opts.fieldNotes,
      deviceInfo,
      status: 'FINALIZED',
      syncState: 'SERVER_SIGNED',
      reviewStatus: opts.reviewStatus,
      reviewedInterpretation:
        opts.reviewStatus === 'SUPERVISOR_VERIFIED' ? classification.category : undefined,
      isSimulated: true,
      capturedImage: {
        id: `IMG-${opts.testId}`,
        testId: opts.testId,
        mimeType: 'image/jpeg',
        dataUrl: opts.img.publicUrl,
        fileSizeBytes: opts.img.byteLength,
        width: 1200,
        height: 900,
        sha256: opts.img.sha256,
        calibratedSha256: calibratedImageSha256,
        isSimulated: true,
        demoScenario: opts.demoScenario,
        capturedAt: opts.timestamp,
      },
      classification,
      evidenceRecord,
      reviews,
      custodyEvents,
    };
  }

  const field_tests: FieldTest[] = [
    createSeededFinalizedTest({
      testId: 'TR-2026-8421',
      officer: users[0],
      caseReference: 'FIR-2026-DEL-0842',
      kitId: 'FC-MQ26-99104',
      kitManufacturer: 'ForenCheck India',
      testType: 'Marquis Presumptive Screening',
      profile: profMarquis,
      sampleRef: 'EXH-A12-POWDER',
      timestamp: '2026-12-12T06:42:18.000Z',
      lat: 28.6139,
      lng: 77.209,
      accuracy: 8.5,
      locationSource: 'GPS',
      locationLabel: 'Connaught Place Perimeter Checkpoint, New Delhi',
      fieldNotes:
        '[SIMULATED DEMO RECORD] Sealed crystalline sample screened with Marquis ampoule; rapid violet shift observed within 20 seconds.',
      img: posImg,
      demoScenario: 'POSITIVE',
      rawReactionRgb: [86, 44, 130],
      wbShift: [0.99, 1.0, 0.98],
      reviewStatus: 'SUPERVISOR_VERIFIED',
      supervisorNote:
        'Verified Ed25519 signature and calibration deltaE (<4.0). Exhibit sealed and queued for CFSL GC-MS confirmatory testing.',
    }),
    createSeededFinalizedTest({
      testId: 'TR-2026-8594',
      officer: users[1],
      caseReference: 'FIR-2026-DEL-0859',
      kitId: 'SG-CT26-44182',
      kitManufacturer: 'Safeguard Forensics',
      testType: 'Cobalt Thiocyanate Screening',
      profile: profCobalt,
      sampleRef: 'EXH-C04-RESIDUE',
      timestamp: '2026-12-14T11:18:45.000Z',
      lat: 28.5562,
      lng: 77.1,
      accuracy: 11.2,
      locationSource: 'GPS',
      locationLabel: 'IGI Cargo Terminal Bay 3, New Delhi',
      fieldNotes:
        '[SIMULATED DEMO RECORD] Routine cargo manifest screening. No colour development noted after 60 seconds.',
      img: negImg,
      demoScenario: 'NEGATIVE',
      rawReactionRgb: [170, 175, 181],
      wbShift: [1.01, 1.0, 0.99],
      reviewStatus: 'ACCEPTED',
    }),
    createSeededFinalizedTest({
      testId: 'TR-2026-8712',
      officer: users[0],
      caseReference: 'FIR-2026-DEL-0871',
      kitId: 'FC-MQ26-99148',
      kitManufacturer: 'ForenCheck India',
      testType: 'Marquis Presumptive Screening',
      profile: profMarquis,
      sampleRef: 'EXH-M09-MIX',
      timestamp: '2026-12-15T16:05:10.000Z',
      lat: 28.5355,
      lng: 77.2602,
      accuracy: 16.0,
      locationSource: 'GPS',
      locationLabel: 'Okhla Industrial Inspection Yard, New Delhi',
      fieldNotes:
        '[SIMULATED DEMO RECORD] Faint brownish-amber hue under warm warehouse lighting; flagged for supervisor inspection.',
      img: incImg,
      demoScenario: 'INCONCLUSIVE',
      rawReactionRgb: [168, 124, 78],
      wbShift: [1.08, 0.98, 0.85],
      reviewStatus: 'FLAGGED',
    }),
  ];

  const audit_logs: AuditLogEntry[] = [
    {
      id: 'AUD-2026-001',
      timestamp: '2026-12-01T09:00:00.000Z',
      userId: 'usr-adm-1001',
      officerId: 'ADM-1001',
      userName: 'Dr. Kavita Deshmukh',
      role: 'ADMIN',
      action: 'PROFILE_PUBLISHED',
      targetType: 'classification_profile',
      targetId: 'PROF-MARQUIS-DEMO-V2',
      details: 'Published demonstration interpretation profile v2.1-demo for Marquis Screening Kit.',
    },
    {
      id: 'AUD-2026-002',
      timestamp: '2026-12-12T06:43:00.000Z',
      userId: 'usr-off-4012',
      officerId: 'OFF-4012',
      userName: 'Insp. Aarav Sharma',
      role: 'FIELD_OFFICER',
      action: 'EVIDENCE_FINALIZED',
      targetType: 'field_test',
      targetId: 'TR-2026-8421',
      details: 'Finalized and Ed25519-signed demonstration evidence record TR-2026-8421.',
    },
    {
      id: 'AUD-2026-003',
      timestamp: '2026-12-15T16:06:00.000Z',
      userId: 'usr-off-4012',
      officerId: 'OFF-4012',
      userName: 'Insp. Aarav Sharma',
      role: 'FIELD_OFFICER',
      action: 'REVIEW_FLAGGED',
      targetType: 'field_test',
      targetId: 'TR-2026-8712',
      details: 'Inconclusive reaction automatically flagged for supervising officer review.',
    },
  ];

  const settings: AppSettings = {
    agencyName: 'National Forensic Field Screening Network (Demo)',
    divisionName: 'TRACE Digital Evidence & Colorimetry Unit',
    requireGpsOrExplicitManualReason: true,
    autoFlagInconclusiveForSupervisor: true,
    minBlurThreshold: 45,
    minConfidenceThreshold: 68,
    demonstrationModeEnabled: true,
  };

  return {
    roles,
    users,
    cases,
    reference_cards,
    classification_profiles,
    test_kits,
    field_tests,
    audit_logs,
    sessions: new Map(),
    settings,
  };
}

export const store: TraceRelationalStore = createInitialStore();

export function sanitizeUser(u: StoredUser): OfficerUser {
  const { passwordHash: _omit, ...safe } = u;
  return safe;
}

export function appendAuditLog(entry: Omit<AuditLogEntry, 'id' | 'timestamp'>): AuditLogEntry {
  const full: AuditLogEntry = {
    id: `AUD-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  store.audit_logs.unshift(full);
  return full;
}

export function appendCustodyEvent(
  test: FieldTest,
  user: OfficerUser,
  eventType: CustodyEvent['eventType'],
  metadata: Record<string, string | number | boolean | null>
): CustodyEvent {
  const evt: CustodyEvent = {
    id: `EVT-${test.testId}-${String(test.custodyEvents.length + 1).padStart(2, '0')}`,
    testId: test.testId,
    userId: user.id,
    officerId: user.officerId,
    userName: user.name,
    timestamp: new Date().toISOString(),
    eventType,
    metadata,
  };
  test.custodyEvents.push(evt);
  return evt;
}

export function recomputeImageDigestForTest(test: FieldTest): { sha256: string; byteLength: number } | null {
  const img = test.capturedImage;
  if (!img) return null;
  if (img.dataUrl.startsWith('data:')) {
    const comma = img.dataUrl.indexOf(',');
    const b64 = comma >= 0 ? img.dataUrl.slice(comma + 1) : img.dataUrl;
    const buf = Buffer.from(b64, 'base64');
    return { sha256: sha256Buffer(buf), byteLength: buf.byteLength };
  }
  if (
    img.dataUrl.startsWith('/src/assets/images/') ||
    img.dataUrl.startsWith('/src/assets/sample-data/')
  ) {
    const subFolder = img.dataUrl.startsWith('/src/assets/sample-data/') ? 'sample-data' : 'images';
    const rel = img.dataUrl.replace(/^\//, '');
    const baseDir = path.resolve(process.cwd(), 'src', 'assets', subFolder);
    const resolved = path.resolve(process.cwd(), rel);
    if (resolved.startsWith(baseDir + path.sep) && fs.existsSync(resolved)) {
      const buf = fs.readFileSync(resolved);
      return { sha256: sha256Buffer(buf), byteLength: buf.byteLength };
    }
  }
  return { sha256: img.sha256, byteLength: img.fileSizeBytes };
}
