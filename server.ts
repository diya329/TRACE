import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import type {
  ClassificationProfile,
  EvidenceRecord,
  EvidenceVerificationReport,
  FieldTest,
  OfficerUser,
  PresumptiveCategory,
  ReferenceCardConfig,
  ReviewRecord,
  UserRole,
} from './src/types/trace.ts';
import {
  generateSessionToken,
  hashPassword,
  listSigningKeys,
  rotateSigningKey,
  sha256FromDataUrl,
  sha256String,
  signCanonicalPayload,
  verifyCanonicalSignature,
  verifyPassword,
} from './server/crypto.ts';
import {
  rgbToLab,
  runDeterministicClassification,
  type ClientColorTelemetry,
} from './server/colorimetry.ts';
import { generateForensicExplanation } from './server/gemini.ts';
import {
  appendAuditLog,
  appendCustodyEvent,
  buildCanonicalEvidencePayload,
  recomputeImageDigestForTest,
  sanitizeUser,
  store,
  type StoredUser,
} from './server/store.ts';

interface AuthenticatedRequest extends Request {
  currentUser?: StoredUser;
  sessionToken?: string;
}

const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const session = store.sessions.get(token);
  if (!session || session.expiresAt < Date.now()) {
    if (session) store.sessions.delete(token);
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  const user = store.users.find((u) => u.id === session.userId);
  if (!user || user.status !== 'ACTIVE') {
    res.status(403).json({ error: 'Account is inactive or suspended.' });
    return;
  }
  req.currentUser = user;
  req.sessionToken = token;
  next();
}

function requireRoles(...roles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.currentUser || !roles.includes(req.currentUser.role)) {
      res.status(403).json({ error: 'Insufficient role permissions for this operation.' });
      return;
    }
    next();
  };
}

function canViewTest(user: StoredUser, test: FieldTest): boolean {
  if (user.role === 'ADMIN') return true;
  if (user.role === 'SUPERVISOR') {
    const owner = store.users.find((u) => u.id === test.officerUserId);
    return (
      test.officerUserId === user.id ||
      owner?.supervisorId === user.id ||
      !owner?.supervisorId
    );
  }
  return test.officerUserId === user.id;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

  // =========================================================================
  // AUTHENTICATION ROUTES
  // =========================================================================

  app.get('/api/auth/demo-accounts', (_req, res) => {
    res.json({
      accounts: store.users
        .filter((u) => u.isDemoAccount)
        .map((u) => ({
          officerId: u.officerId,
          email: u.email,
          name: u.name,
          role: u.role,
          unit: u.unit,
          badgeNumber: u.badgeNumber,
        })),
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const { identifier, password } = req.body as {
      identifier?: string;
      password?: string;
    };
    if (!identifier || !password || typeof identifier !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Officer ID/email and password are required.' });
      return;
    }

    const normalized = identifier.trim().toLowerCase();
    const user = store.users.find(
      (u) =>
        u.email.toLowerCase() === normalized ||
        u.officerId.toLowerCase() === normalized
    );

    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid officer credentials.' });
      return;
    }
    if (user.status !== 'ACTIVE') {
      res.status(403).json({ error: 'Officer account is suspended. Contact an Administrator.' });
      return;
    }

    const token = generateSessionToken();
    store.sessions.set(token, {
      token,
      userId: user.id,
      createdAt: Date.now(),
      expiresAt: Date.now() + SESSION_TTL_MS,
    });

    appendAuditLog({
      userId: user.id,
      officerId: user.officerId,
      userName: user.name,
      role: user.role,
      action: 'AUTH_LOGIN',
      targetType: 'session',
      targetId: user.officerId,
      details: `Officer ${user.officerId} authenticated via server-verified credentials.`,
    });

    res.json({ token, user: sanitizeUser(user) });
  });

  // Exchange Firebase Google Auth profile for a backend TRACE session
  app.post('/api/auth/firebase-session', (req, res) => {
    const { uid, email, displayName, emailVerified, role, officerId } = req.body as {
      uid?: string;
      email?: string;
      displayName?: string;
      emailVerified?: boolean;
      role?: UserRole;
      officerId?: string;
    };

    if (!uid || !email || typeof uid !== 'string' || typeof email !== 'string') {
      res.status(400).json({ error: 'Valid Firebase identity payload required.' });
      return;
    }

    const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    let user = store.users.find((u) => u.id === `fb-${safeUid}` || u.email.toLowerCase() === email.toLowerCase());

    if (!user) {
      const assignedRole: UserRole =
        email.toLowerCase() === 'diyabajpai98@gmail.com' && emailVerified
          ? 'ADMIN'
          : role === 'SUPERVISOR'
            ? 'SUPERVISOR'
            : 'FIELD_OFFICER';

      user = {
        id: `fb-${safeUid}`,
        officerId: (officerId || `GOOG-${safeUid.slice(0, 6).toUpperCase()}`).slice(0, 32),
        name: (displayName || email.split('@')[0]).slice(0, 120),
        email: email.slice(0, 180),
        role: assignedRole,
        unit: assignedRole === 'ADMIN' ? 'Central Forensic Systems Directorate' : 'Field Narcotics Division',
        badgeNumber: `G-AUTH-${safeUid.slice(0, 5).toUpperCase()}`,
        status: 'ACTIVE',
        supervisorId: assignedRole === 'FIELD_OFFICER' ? 'usr-sup-2041' : undefined,
        isDemoAccount: false,
        authProvider: 'FIREBASE_GOOGLE',
        passwordHash: hashPassword(generateSessionToken()),
        createdAt: new Date().toISOString(),
      };
      store.users.push(user);
    }

    const token = generateSessionToken();
    store.sessions.set(token, {
      token,
      userId: user.id,
      createdAt: Date.now(),
      expiresAt: Date.now() + SESSION_TTL_MS,
    });

    appendAuditLog({
      userId: user.id,
      officerId: user.officerId,
      userName: user.name,
      role: user.role,
      action: 'AUTH_FIREBASE_LOGIN',
      targetType: 'session',
      targetId: user.officerId,
      details: `Officer ${user.officerId} authenticated via Firebase Google Sign-In.`,
    });

    res.json({ token, user: sanitizeUser(user) });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.sessionToken) {
      store.sessions.delete(req.sessionToken);
    }
    if (req.currentUser) {
      appendAuditLog({
        userId: req.currentUser.id,
        officerId: req.currentUser.officerId,
        userName: req.currentUser.name,
        role: req.currentUser.role,
        action: 'AUTH_LOGOUT',
        targetType: 'session',
        targetId: req.currentUser.officerId,
        details: `Officer ${req.currentUser.officerId} signed out.`,
      });
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: sanitizeUser(req.currentUser!) });
  });

  // =========================================================================
  // REFERENCE METADATA (Kits, Profiles, Reference Cards, Settings)
  // =========================================================================

  app.get('/api/catalog', requireAuth, (_req, res) => {
    res.json({
      testKits: store.test_kits,
      classificationProfiles: store.classification_profiles,
      referenceCards: store.reference_cards,
      cases: store.cases,
      settings: store.settings,
    });
  });

  // =========================================================================
  // FIELD TEST ROUTES
  // =========================================================================

  app.post('/api/tests', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.currentUser!;
    const body = req.body as {
      caseReference?: string;
      kitId?: string;
      kitManufacturer?: string;
      testType?: string;
      classificationProfileId?: string;
      sampleRef?: string;
      deviceTimestamp?: string;
      gpsLatitude?: number | null;
      gpsLongitude?: number | null;
      gpsAccuracyMeters?: number | null;
      locationSource?: 'GPS' | 'MANUAL_FALLBACK';
      locationLabel?: string;
      fieldNotes?: string;
      deviceInfo?: string;
      isSimulated?: boolean;
      syncedFromOffline?: boolean;
    };

    if (!body.caseReference?.trim() || !body.kitId?.trim() || !body.sampleRef?.trim()) {
      res.status(400).json({ error: 'Case reference, kit ID, and sample reference are required.' });
      return;
    }

    const profile =
      store.classification_profiles.find((p) => p.id === body.classificationProfileId) ||
      store.classification_profiles[0];

    const randomSuffix = String(Math.floor(1000 + Math.random() * 9000));
    const testId = `TR-2026-${randomSuffix}`;
    const nowUtc = new Date().toISOString();

    const newTest: FieldTest = {
      testId,
      officerUserId: user.id,
      officerId: user.officerId,
      officerName: user.name,
      caseReference: body.caseReference.trim().slice(0, 64),
      kitId: body.kitId.trim().slice(0, 64),
      kitManufacturer: (body.kitManufacturer || profile.kitManufacturer).trim().slice(0, 80),
      testType: (body.testType || profile.testType).trim().slice(0, 80),
      classificationProfileId: profile.id,
      sampleRef: body.sampleRef.trim().slice(0, 64),
      registeredAtUtc: nowUtc,
      deviceTimestamp: body.deviceTimestamp || nowUtc,
      gpsLatitude: typeof body.gpsLatitude === 'number' ? body.gpsLatitude : null,
      gpsLongitude: typeof body.gpsLongitude === 'number' ? body.gpsLongitude : null,
      gpsAccuracyMeters:
        typeof body.gpsAccuracyMeters === 'number' ? body.gpsAccuracyMeters : null,
      locationSource: body.locationSource === 'GPS' ? 'GPS' : 'MANUAL_FALLBACK',
      locationLabel: (body.locationLabel || 'Field Testing Site').trim().slice(0, 140),
      fieldNotes: (body.fieldNotes || '').trim().slice(0, 1000),
      deviceInfo: (body.deviceInfo || 'TRACE Web/PWA Client').slice(0, 180),
      status: 'REGISTERED',
      syncState: 'PENDING_SYNC',
      reviewStatus: 'PENDING',
      isSimulated: Boolean(body.isSimulated || profile.isDemoProfile),
      reviews: [],
      custodyEvents: [],
    };

    if (!store.cases.some((c) => c.caseReference === newTest.caseReference)) {
      store.cases.unshift({
        caseReference: newTest.caseReference,
        title: `Field Screening Case — ${newTest.locationLabel}`,
        jurisdiction: user.unit,
        openedAt: nowUtc,
        status: 'OPEN',
      });
    }

    appendCustodyEvent(newTest, sanitizeUser(user), 'TEST_INITIATED', {
      caseReference: newTest.caseReference,
      kitId: newTest.kitId,
      locationSource: newTest.locationSource,
      simulated: newTest.isSimulated,
    });

    if (body.syncedFromOffline) {
      appendCustodyEvent(newTest, sanitizeUser(user), 'OFFLINE_SYNCED', {
        syncedAtUtc: nowUtc,
      });
    }

    store.field_tests.unshift(newTest);

    appendAuditLog({
      userId: user.id,
      officerId: user.officerId,
      userName: user.name,
      role: user.role,
      action: 'TEST_REGISTERED',
      targetType: 'field_test',
      targetId: testId,
      details: `Registered field test ${testId} for case ${newTest.caseReference}.`,
    });

    res.status(201).json({ test: newTest });
  });

  app.get('/api/tests', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.currentUser!;
    const {
      testId,
      officerId,
      caseReference,
      result,
      reviewStatus,
      location,
      dateFrom,
      dateTo,
    } = req.query as Record<string, string | undefined>;

    let filtered = store.field_tests.filter((t) => canViewTest(user, t));

    if (testId?.trim()) {
      const q = testId.trim().toLowerCase();
      filtered = filtered.filter((t) => t.testId.toLowerCase().includes(q));
    }
    if (officerId?.trim()) {
      const q = officerId.trim().toLowerCase();
      filtered = filtered.filter(
        (t) =>
          t.officerId.toLowerCase().includes(q) || t.officerName.toLowerCase().includes(q)
      );
    }
    if (caseReference?.trim()) {
      const q = caseReference.trim().toLowerCase();
      filtered = filtered.filter((t) => t.caseReference.toLowerCase().includes(q));
    }
    if (result && result !== 'ALL') {
      filtered = filtered.filter(
        (t) => (t.classification?.category || 'PENDING') === result
      );
    }
    if (reviewStatus && reviewStatus !== 'ALL') {
      filtered = filtered.filter((t) => t.reviewStatus === reviewStatus);
    }
    if (location?.trim()) {
      const q = location.trim().toLowerCase();
      filtered = filtered.filter((t) => t.locationLabel.toLowerCase().includes(q));
    }
    if (dateFrom) {
      const fromMs = Date.parse(dateFrom);
      if (!Number.isNaN(fromMs)) {
        filtered = filtered.filter((t) => Date.parse(t.registeredAtUtc) >= fromMs);
      }
    }
    if (dateTo) {
      const toMs = Date.parse(dateTo) + 86400000;
      if (!Number.isNaN(toMs)) {
        filtered = filtered.filter((t) => Date.parse(t.registeredAtUtc) <= toMs);
      }
    }

    res.json({ tests: filtered });
  });

  app.get('/api/tests/:test_id', requireAuth, (req: AuthenticatedRequest, res) => {
    const test = store.field_tests.find((t) => t.testId === req.params.test_id);
    if (!test) {
      res.status(404).json({ error: 'Field test not found.' });
      return;
    }
    if (!canViewTest(req.currentUser!, test)) {
      res.status(403).json({ error: 'Access denied for this field test record.' });
      return;
    }
    res.json({ test });
  });

  app.post('/api/tests/:test_id/image', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.currentUser!;
    const test = store.field_tests.find((t) => t.testId === req.params.test_id);
    if (!test) {
      res.status(404).json({ error: 'Field test not found.' });
      return;
    }
    if (test.officerUserId !== user.id && user.role !== 'ADMIN') {
      res.status(403).json({ error: 'Only the assigned officer or an Administrator can attach test imagery.' });
      return;
    }
    if (test.status === 'FINALIZED') {
      res.status(409).json({ error: 'Finalized evidence records are immutable and cannot replace imagery.' });
      return;
    }

    const { dataUrl, mimeType, width, height, captureMethod, isSimulated, demoScenario } = req.body as {
      dataUrl?: string;
      mimeType?: string;
      width?: number;
      height?: number;
      captureMethod?: 'CAMERA' | 'UPLOAD' | 'DEMO';
      isSimulated?: boolean;
      demoScenario?: 'POSITIVE' | 'NEGATIVE' | 'INCONCLUSIVE' | 'INVALID_IMAGE';
    };

    if (!dataUrl || typeof dataUrl !== 'string') {
      res.status(400).json({ error: 'Image payload (dataUrl) is required.' });
      return;
    }

    let sha256 = '';
    let byteLength = 0;

    if (dataUrl.startsWith('data:image/')) {
      const digest = sha256FromDataUrl(dataUrl);
      sha256 = digest.sha256;
      byteLength = digest.byteLength;
    } else if (
      dataUrl.startsWith('/src/assets/images/') ||
      dataUrl.startsWith('/src/assets/sample-data/')
    ) {
      const subFolder = dataUrl.startsWith('/src/assets/sample-data/') ? 'sample-data' : 'images';
      const filePart = dataUrl.slice(`/src/assets/${subFolder}/`.length);
      if (!/^[a-z0-9_.-]+\.(jpg|jpeg|png)$/i.test(filePart)) {
        res.status(400).json({ error: 'Invalid demonstration image filename.' });
        return;
      }
      const rel = dataUrl.replace(/^\//, '');
      const baseDir = path.resolve(process.cwd(), 'src', 'assets', subFolder);
      const resolved = path.resolve(process.cwd(), rel);
      if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved)) {
        res.status(400).json({ error: 'Invalid demonstration image path.' });
        return;
      }
      const buf = fs.readFileSync(resolved);
      // Compute direct raw byte digest for consistency with recomputeImageDigestForTest
      const rawDigest = recomputeImageDigestForTest({
        ...test,
        capturedImage: {
          id: 'tmp',
          testId: test.testId,
          mimeType: 'image/jpeg',
          dataUrl,
          fileSizeBytes: buf.byteLength,
          width: width || 1200,
          height: height || 900,
          sha256: '',
          isSimulated: true,
          capturedAt: new Date().toISOString(),
        },
      });
      sha256 = rawDigest?.sha256 || sha256String(buf.toString('base64'));
      byteLength = rawDigest?.byteLength || buf.byteLength;
    } else {
      res.status(400).json({ error: 'Unsupported image format. Provide base64 image data URI.' });
      return;
    }

    const nowUtc = new Date().toISOString();
    test.capturedImage = {
      id: `IMG-${test.testId}-${Date.now()}`,
      testId: test.testId,
      mimeType: mimeType || 'image/jpeg',
      dataUrl,
      fileSizeBytes: byteLength,
      width: Number(width) || 1200,
      height: Number(height) || 900,
      sha256,
      isSimulated: Boolean(isSimulated || captureMethod === 'DEMO'),
      demoScenario,
      capturedAt: nowUtc,
    };
    test.status = 'IMAGE_CAPTURED';
    if (isSimulated || captureMethod === 'DEMO') {
      test.isSimulated = true;
    }

    appendCustodyEvent(
      test,
      sanitizeUser(user),
      captureMethod === 'UPLOAD' ? 'IMAGE_UPLOADED' : 'IMAGE_CAPTURED',
      {
        sha256Prefix: sha256.slice(0, 16),
        byteLength,
        captureMethod: captureMethod || 'CAMERA',
        simulated: test.capturedImage.isSimulated,
      }
    );

    res.json({ capturedImage: test.capturedImage, test });
  });

  app.post('/api/tests/:test_id/analyse', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.currentUser!;
    const test = store.field_tests.find((t) => t.testId === req.params.test_id);
    if (!test) {
      res.status(404).json({ error: 'Field test not found.' });
      return;
    }
    if (!canViewTest(user, test)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    if (!test.capturedImage) {
      res.status(400).json({ error: 'Capture or upload a test image before analysis.' });
      return;
    }

    const { telemetry, classificationProfileId, isReferenceCardOnly } = req.body as {
      telemetry?: ClientColorTelemetry;
      classificationProfileId?: string;
      isReferenceCardOnly?: boolean;
    };

    if (!telemetry || !Array.isArray(telemetry.sampledPatches) || !Array.isArray(telemetry.rawReactionRgb)) {
      res.status(400).json({ error: 'Valid colorimetric telemetry payload is required.' });
      return;
    }

    const profile =
      store.classification_profiles.find(
        (p) => p.id === (classificationProfileId || test.classificationProfileId)
      ) || store.classification_profiles[0];

    const referenceCard =
      store.reference_cards.find((r) => r.id === profile.referenceCardId) ||
      store.reference_cards[0];

    const classification = runDeterministicClassification({
      testId: test.testId,
      telemetry,
      profile,
      referenceCard,
      minBlurThreshold: store.settings.minBlurThreshold,
      isReferenceCardOnly: Boolean(isReferenceCardOnly),
    });

    const calibratedSha256 = sha256String(
      `${test.capturedImage.sha256}:${JSON.stringify(classification.calibrationReport.whiteBalanceGains)}:${classification.calibrationReport.calibratedReactionHex}`
    );

    test.capturedImage.calibratedSha256 = calibratedSha256;
    test.classificationProfileId = profile.id;
    test.classification = classification;
    test.status = 'ANALYSED';

    if (
      classification.category === 'INCONCLUSIVE' &&
      store.settings.autoFlagInconclusiveForSupervisor
    ) {
      test.reviewStatus = 'FLAGGED';
    }

    appendCustodyEvent(test, sanitizeUser(user), 'IMAGE_ANALYSED', {
      profileId: profile.id,
      profileVersion: profile.version,
      calibrationStatus: classification.calibrationReport.status,
      meanDeltaEAfter: classification.calibrationReport.meanDeltaEAfter,
    });

    appendCustodyEvent(test, sanitizeUser(user), 'RESULT_GENERATED', {
      category: classification.category,
      confidence: classification.confidence,
      observedColor: classification.observedColorDescription,
    });

    res.json({ classification, test });
  });

  app.post('/api/tests/:test_id/explain', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.currentUser!;
    const test = store.field_tests.find((t) => t.testId === req.params.test_id);
    if (!test || !test.classification) {
      res.status(404).json({ error: 'Analysed field test not found.' });
      return;
    }
    if (!canViewTest(user, test)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    try {
      const result = await generateForensicExplanation({
        testId: test.testId,
        kitManufacturer: test.kitManufacturer,
        testType: test.testType,
        classification: test.classification,
      });
      test.classification.geminiAdvisory = result.explanation;
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gemini explanation failed.';
      if (message === 'GEMINI_API_KEY_NOT_CONFIGURED') {
        res.status(503).json({
          error:
            'Gemini API key is not configured on the server. Configure GEMINI_API_KEY in Settings > Secrets to generate AI-assisted documentation notes.',
        });
        return;
      }
      res.status(502).json({
        error: `Unable to generate AI methodology note right now: ${message}`,
      });
    }
  });

  app.post('/api/tests/:test_id/finalize', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.currentUser!;
    const test = store.field_tests.find((t) => t.testId === req.params.test_id);
    if (!test) {
      res.status(404).json({ error: 'Field test not found.' });
      return;
    }
    if (test.officerUserId !== user.id && user.role !== 'ADMIN') {
      res.status(403).json({ error: 'Only the recording officer or an Administrator can finalize evidence.' });
      return;
    }
    if (!test.capturedImage || !test.classification) {
      res.status(400).json({ error: 'Image capture and colorimetric analysis must complete before finalization.' });
      return;
    }
    if (test.status === 'FINALIZED' && test.evidenceRecord) {
      res.json({ evidenceRecord: test.evidenceRecord, test });
      return;
    }

    const { reviewAction, notes } = req.body as {
      reviewAction?: 'ACCEPTED' | 'FLAGGED' | 'RETEST_REQUIRED';
      notes?: string;
    };

    const chosenAction =
      reviewAction ||
      (test.classification.category === 'INCONCLUSIVE' ? 'FLAGGED' : 'ACCEPTED');

    test.reviewStatus = chosenAction;
    if (notes?.trim()) {
      test.fieldNotes = test.fieldNotes
        ? `${test.fieldNotes}\n[Finalization Note]: ${notes.trim()}`
        : notes.trim();
    }

    const utcTimestamp = new Date().toISOString();
    const calibratedImageSha256 =
      test.capturedImage.calibratedSha256 ||
      sha256String(`${test.capturedImage.sha256}:calibrated`);

    const canonicalPayload = buildCanonicalEvidencePayload({
      testId: test.testId,
      originalImageSha256: test.capturedImage.sha256,
      calibratedImageSha256,
      presumptiveClassification: test.classification.category,
      classificationConfidence: test.classification.confidence,
      calibrationProfileId: test.classification.profileId,
      calibrationProfileVersion: test.classification.profileVersion,
      officerId: test.officerId,
      caseReference: test.caseReference,
      utcTimestamp,
      gpsLatitude: test.gpsLatitude,
      gpsLongitude: test.gpsLongitude,
      gpsAccuracyMeters: test.gpsAccuracyMeters,
      locationSource: test.locationSource,
      deviceInfo: test.deviceInfo,
      isSimulated: test.isSimulated,
    });

    const signature = signCanonicalPayload(canonicalPayload);

    const evidenceRecord: EvidenceRecord = {
      id: `EVD-${test.testId}`,
      testId: test.testId,
      originalImageSha256: test.capturedImage.sha256,
      calibratedImageSha256,
      presumptiveClassification: test.classification.category,
      classificationConfidence: test.classification.confidence,
      calibrationProfileId: test.classification.profileId,
      calibrationProfileVersion: test.classification.profileVersion,
      officerId: test.officerId,
      caseReference: test.caseReference,
      utcTimestamp,
      gpsLatitude: test.gpsLatitude,
      gpsLongitude: test.gpsLongitude,
      gpsAccuracyMeters: test.gpsAccuracyMeters,
      locationSource: test.locationSource,
      locationLabel: test.locationLabel,
      deviceInfo: test.deviceInfo,
      reviewStatus: chosenAction,
      signature,
      canonicalPayload,
      createdAt: utcTimestamp,
      isSimulated: test.isSimulated,
    };

    test.evidenceRecord = evidenceRecord;
    test.status = 'FINALIZED';
    test.syncState = 'SERVER_SIGNED';

    appendCustodyEvent(test, sanitizeUser(user), 'EVIDENCE_SIGNED', {
      keyId: signature.keyId,
      algorithm: signature.algorithm,
      payloadHashPrefix: signature.canonicalPayloadHash.slice(0, 16),
      reviewAction: chosenAction,
    });

    appendAuditLog({
      userId: user.id,
      officerId: user.officerId,
      userName: user.name,
      role: user.role,
      action: 'EVIDENCE_FINALIZED',
      targetType: 'evidence_record',
      targetId: test.testId,
      details: `Signed evidence record ${test.testId} with ${signature.keyId} (${test.classification.category}).`,
    });

    res.json({ evidenceRecord, test });
  });

  // =========================================================================
  // EVIDENCE & CRYPTOGRAPHIC VERIFICATION ROUTES
  // =========================================================================

  app.get('/api/evidence/:test_id', requireAuth, (req: AuthenticatedRequest, res) => {
    const test = store.field_tests.find((t) => t.testId === req.params.test_id);
    if (!test || !test.evidenceRecord) {
      res.status(404).json({ error: 'Finalized evidence record not found.' });
      return;
    }
    if (!canViewTest(req.currentUser!, test)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    res.json({ evidenceRecord: test.evidenceRecord, test });
  });

  app.post('/api/evidence/:test_id/verify', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.currentUser!;
    const test = store.field_tests.find((t) => t.testId === req.params.test_id);
    if (!test || !test.evidenceRecord) {
      res.status(404).json({ error: 'Finalized evidence record not found.' });
      return;
    }
    if (!canViewTest(user, test)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    const { simulateTamper } = (req.body || {}) as { simulateTamper?: boolean };
    const ev = test.evidenceRecord;
    const recomputedImg = recomputeImageDigestForTest(test);
    const recomputedImageSha256 = simulateTamper
      ? sha256String(`${recomputedImg?.sha256 || ev.originalImageSha256}:TAMPERED_BYTE`)
      : recomputedImg?.sha256 || '';

    const imageIntegrity: 'VERIFIED' | 'FAILED' =
      recomputedImageSha256 === ev.originalImageSha256 ? 'VERIFIED' : 'FAILED';

    const rebuiltCanonical = buildCanonicalEvidencePayload({
      testId: ev.testId,
      originalImageSha256: recomputedImageSha256,
      calibratedImageSha256: ev.calibratedImageSha256,
      presumptiveClassification: ev.presumptiveClassification,
      classificationConfidence: ev.classificationConfidence,
      calibrationProfileId: ev.calibrationProfileId,
      calibrationProfileVersion: ev.calibrationProfileVersion,
      officerId: ev.officerId,
      caseReference: ev.caseReference,
      utcTimestamp: ev.utcTimestamp,
      gpsLatitude: ev.gpsLatitude,
      gpsLongitude: ev.gpsLongitude,
      gpsAccuracyMeters: ev.gpsAccuracyMeters,
      locationSource: ev.locationSource,
      deviceInfo: ev.deviceInfo,
      isSimulated: ev.isSimulated,
    });

    const recomputedRecordHash = sha256String(rebuiltCanonical);
    const signatureValid = verifyCanonicalSignature(
      rebuiltCanonical,
      ev.signature.signatureHex,
      ev.signature.keyId
    );

    const recordMatches =
      recomputedRecordHash === ev.signature.canonicalPayloadHash &&
      rebuiltCanonical === ev.canonicalPayload;

    const report: EvidenceVerificationReport = {
      testId: ev.testId,
      imageIntegrity,
      digitalSignature: signatureValid ? 'VALID' : 'INVALID',
      recordIntegrity: imageIntegrity === 'VERIFIED' && signatureValid && recordMatches ? 'VERIFIED' : 'FAILED',
      recomputedImageSha256,
      storedImageSha256: ev.originalImageSha256,
      recomputedRecordHash,
      storedRecordHash: ev.signature.canonicalPayloadHash,
      signingKeyId: ev.signature.keyId,
      verificationTimestamp: new Date().toISOString(),
      tamperSimulated: Boolean(simulateTamper),
      trustBoundaries: {
        cryptographicIntegrity:
          'SHA-256 image digest and Ed25519 signature prove the stored bytes and finalized metadata have not been altered since server signing.',
        officerAttestation: `Recorded and attested under Officer ID ${ev.officerId} (${test.officerName}) for Case ${ev.caseReference}.`,
        gpsMetadata:
          ev.locationSource === 'GPS'
            ? `Device-reported GPS coordinates (${ev.gpsLatitude?.toFixed(5)}, ${ev.gpsLongitude?.toFixed(5)}, ±${ev.gpsAccuracyMeters ?? '?'}m). GPS metadata is device-reported and NOT cryptographically authenticated against spoofing.`
            : 'Manually entered location fallback. Not GPS-verified.',
        deviceTimestamp: `Device timestamp (${test.deviceTimestamp}) is device-reported and not independently authenticated. Server signing timestamp (${ev.signature.signedAt}) reflects UTC receipt at the TRACE server.`,
      },
    };

    appendCustodyEvent(test, sanitizeUser(user), 'EVIDENCE_VERIFIED', {
      imageIntegrity: report.imageIntegrity,
      digitalSignature: report.digitalSignature,
      recordIntegrity: report.recordIntegrity,
      tamperSimulated: Boolean(simulateTamper),
    });

    res.json({ verification: report });
  });

  app.get('/api/evidence/:test_id/export', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.currentUser!;
    const test = store.field_tests.find((t) => t.testId === req.params.test_id);
    if (!test || !test.evidenceRecord) {
      res.status(404).json({ error: 'Finalized evidence record not found.' });
      return;
    }
    if (!canViewTest(user, test)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    appendCustodyEvent(test, sanitizeUser(user), 'EVIDENCE_EXPORTED', {
      format: 'PDF_EVIDENCE_PACKET',
      exportedBy: user.officerId,
    });

    appendAuditLog({
      userId: user.id,
      officerId: user.officerId,
      userName: user.name,
      role: user.role,
      action: 'EVIDENCE_EXPORTED',
      targetType: 'evidence_record',
      targetId: test.testId,
      details: `Officer ${user.officerId} exported forensic evidence packet for ${test.testId}.`,
    });

    res.json({
      exportedAtUtc: new Date().toISOString(),
      disclaimer:
        'TRACE provides AI-assisted presumptive field-test interpretation. Results are not confirmatory laboratory findings.',
      agencyName: store.settings.agencyName,
      test,
      evidenceRecord: test.evidenceRecord,
    });
  });

  // =========================================================================
  // SUPERVISOR REVIEW ROUTES
  // =========================================================================

  app.get(
    '/api/reviews/pending',
    requireAuth,
    requireRoles('SUPERVISOR', 'ADMIN'),
    (req: AuthenticatedRequest, res) => {
      const user = req.currentUser!;
      const pending = store.field_tests.filter(
        (t) =>
          canViewTest(user, t) &&
          (t.reviewStatus === 'FLAGGED' ||
            t.reviewStatus === 'PENDING' ||
            t.reviewStatus === 'RETEST_REQUIRED' ||
            t.classification?.category === 'INCONCLUSIVE')
      );
      res.json({ tests: pending });
    }
  );

  app.post(
    '/api/reviews/:test_id',
    requireAuth,
    requireRoles('SUPERVISOR', 'ADMIN'),
    (req: AuthenticatedRequest, res) => {
      const user = req.currentUser!;
      const test = store.field_tests.find((t) => t.testId === req.params.test_id);
      if (!test) {
        res.status(404).json({ error: 'Field test not found.' });
        return;
      }
      if (!canViewTest(user, test)) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }

      const { action, reviewedInterpretation, notes } = req.body as {
        action?: ReviewRecord['action'];
        reviewedInterpretation?: PresumptiveCategory;
        notes?: string;
      };

      if (!action || !['ACCEPTED', 'FLAGGED', 'RETEST_REQUIRED', 'SUPERVISOR_VERIFIED'].includes(action)) {
        res.status(400).json({ error: 'Valid review action is required.' });
        return;
      }

      const originalAutomatedResult: PresumptiveCategory =
        test.classification?.category || 'PENDING';
      const chosenInterpretation: PresumptiveCategory =
        reviewedInterpretation || originalAutomatedResult;

      // Never overwrite test.classification.category — preserve original automated result separately!
      const review: ReviewRecord = {
        id: `REV-${test.testId}-${String(test.reviews.length + 1).padStart(2, '0')}`,
        testId: test.testId,
        reviewerUserId: user.id,
        reviewerOfficerId: user.officerId,
        reviewerName: user.name,
        reviewerRole: user.role,
        action,
        originalAutomatedResult,
        reviewedInterpretation: chosenInterpretation,
        notes: (notes || '').trim().slice(0, 1000),
        createdAt: new Date().toISOString(),
      };

      test.reviews.unshift(review);
      test.reviewStatus = action;
      test.reviewedInterpretation = chosenInterpretation;
      if (test.evidenceRecord) {
        test.evidenceRecord.reviewStatus = action;
      }

      appendCustodyEvent(test, sanitizeUser(user), 'RESULT_REVIEWED', {
        reviewId: review.id,
        action,
        originalAutomatedResult,
        reviewedInterpretation: chosenInterpretation,
      });

      appendAuditLog({
        userId: user.id,
        officerId: user.officerId,
        userName: user.name,
        role: user.role,
        action: 'TEST_REVIEWED',
        targetType: 'field_test',
        targetId: test.testId,
        details: `${user.officerId} submitted review (${action}; automated=${originalAutomatedResult}, reviewed=${chosenInterpretation}).`,
      });

      res.json({ review, test });
    }
  );

  // =========================================================================
  // ADMINISTRATION ROUTES
  // =========================================================================

  app.get('/api/admin/users', requireAuth, requireRoles('ADMIN'), (_req, res) => {
    res.json({ users: store.users.map(sanitizeUser), roles: store.roles });
  });

  app.post('/api/admin/users', requireAuth, requireRoles('ADMIN'), (req: AuthenticatedRequest, res) => {
    const admin = req.currentUser!;
    const { officerId, name, email, role, unit, badgeNumber, password } = req.body as {
      officerId?: string;
      name?: string;
      email?: string;
      role?: UserRole;
      unit?: string;
      badgeNumber?: string;
      password?: string;
    };

    if (!officerId?.trim() || !name?.trim() || !email?.trim() || !role || !password || password.length < 8) {
      res.status(400).json({ error: 'Officer ID, name, email, role, and password (min 8 chars) are required.' });
      return;
    }

    const exists = store.users.some(
      (u) =>
        u.officerId.toLowerCase() === officerId.trim().toLowerCase() ||
        u.email.toLowerCase() === email.trim().toLowerCase()
    );
    if (exists) {
      res.status(409).json({ error: 'An officer with that ID or email already exists.' });
      return;
    }

    const newUser: StoredUser = {
      id: `usr-${Date.now()}`,
      officerId: officerId.trim().toUpperCase().slice(0, 32),
      name: name.trim().slice(0, 120),
      email: email.trim().toLowerCase().slice(0, 180),
      role,
      unit: (unit || 'Field Narcotics Division').trim().slice(0, 120),
      badgeNumber: (badgeNumber || officerId.trim().toUpperCase()).slice(0, 40),
      status: 'ACTIVE',
      supervisorId: role === 'FIELD_OFFICER' ? 'usr-sup-2041' : undefined,
      isDemoAccount: false,
      authProvider: 'DEMO_PASSWORD',
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
    };

    store.users.push(newUser);

    appendAuditLog({
      userId: admin.id,
      officerId: admin.officerId,
      userName: admin.name,
      role: admin.role,
      action: 'USER_CREATED',
      targetType: 'user',
      targetId: newUser.officerId,
      details: `Created officer account ${newUser.officerId} with role ${newUser.role}.`,
    });

    res.status(201).json({ user: sanitizeUser(newUser) });
  });

  app.patch('/api/admin/users/:userId', requireAuth, requireRoles('ADMIN'), (req: AuthenticatedRequest, res) => {
    const admin = req.currentUser!;
    const target = store.users.find((u) => u.id === req.params.userId);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const { role, status, unit } = req.body as {
      role?: UserRole;
      status?: 'ACTIVE' | 'SUSPENDED';
      unit?: string;
    };
    if (role && ['FIELD_OFFICER', 'SUPERVISOR', 'ADMIN'].includes(role)) {
      target.role = role;
    }
    if (status && ['ACTIVE', 'SUSPENDED'].includes(status)) {
      target.status = status;
    }
    if (typeof unit === 'string' && unit.trim()) {
      target.unit = unit.trim().slice(0, 120);
    }

    appendAuditLog({
      userId: admin.id,
      officerId: admin.officerId,
      userName: admin.name,
      role: admin.role,
      action: 'USER_UPDATED',
      targetType: 'user',
      targetId: target.officerId,
      details: `Updated ${target.officerId}: role=${target.role}, status=${target.status}.`,
    });

    res.json({ user: sanitizeUser(target) });
  });

  app.get('/api/admin/audit-logs', requireAuth, requireRoles('ADMIN', 'SUPERVISOR'), (_req, res) => {
    res.json({ auditLogs: store.audit_logs });
  });

  app.post(
    '/api/admin/classification-profiles',
    requireAuth,
    requireRoles('ADMIN'),
    (req: AuthenticatedRequest, res) => {
      const admin = req.currentUser!;
      const body = req.body as {
        name?: string;
        kitManufacturer?: string;
        testType?: string;
        referenceCardId?: string;
        version?: string;
        validationStatus?: 'DEMONSTRATION_ONLY' | 'LAB_VALIDATED';
        minConfidenceForCall?: number;
        positiveHex?: string;
        positiveLabel?: string;
        positiveMaxDeltaE?: number;
        negativeHex?: string;
        negativeLabel?: string;
        negativeMaxDeltaE?: number;
        methodologyNotes?: string;
      };

      if (!body.name?.trim() || !body.kitManufacturer?.trim() || !body.testType?.trim()) {
        res.status(400).json({ error: 'Profile name, manufacturer, and test type are required.' });
        return;
      }

      const hexToRgb = (hex: string): [number, number, number] => {
        const clean = hex.replace('#', '');
        if (clean.length !== 6) return [100, 50, 130];
        return [
          parseInt(clean.slice(0, 2), 16) || 0,
          parseInt(clean.slice(2, 4), 16) || 0,
          parseInt(clean.slice(4, 6), 16) || 0,
        ];
      };

      const posHex = body.positiveHex || '#542A80';
      const negHex = body.negativeHex || '#B0B6BC';

      const newProfile: ClassificationProfile = {
        id: `PROF-CUSTOM-${Date.now().toString().slice(-5)}`,
        name: body.name.trim().slice(0, 120),
        kitManufacturer: body.kitManufacturer.trim().slice(0, 80),
        testType: body.testType.trim().slice(0, 80),
        referenceCardId: body.referenceCardId || store.reference_cards[0].id,
        version: (body.version || 'v1.0-custom').trim().slice(0, 32),
        isDemoProfile: body.validationStatus !== 'LAB_VALIDATED',
        validationStatus: body.validationStatus || 'DEMONSTRATION_ONLY',
        minConfidenceForCall: Math.max(50, Math.min(95, Number(body.minConfidenceForCall) || 70)),
        positiveBands: [
          {
            label: (body.positiveLabel || 'Configured Positive Shift Band').slice(0, 100),
            targetLab: rgbToLab(hexToRgb(posHex)),
            maxDeltaE: Math.max(5, Math.min(40, Number(body.positiveMaxDeltaE) || 22)),
            swatchHex: posHex,
            notes: 'Administrator-configured presumptive positive target band.',
          },
        ],
        negativeBands: [
          {
            label: (body.negativeLabel || 'Configured Negative Control Band').slice(0, 100),
            targetLab: rgbToLab(hexToRgb(negHex)),
            maxDeltaE: Math.max(5, Math.min(40, Number(body.negativeMaxDeltaE) || 22)),
            swatchHex: negHex,
            notes: 'Administrator-configured negative control band.',
          },
        ],
        methodologyNotes: (
          body.methodologyNotes ||
          'Custom kit-specific colorimetry interpretation profile configured via TRACE Admin.'
        ).slice(0, 500),
        updatedAt: new Date().toISOString(),
        updatedBy: admin.officerId,
      };

      store.classification_profiles.unshift(newProfile);

      appendAuditLog({
        userId: admin.id,
        officerId: admin.officerId,
        userName: admin.name,
        role: admin.role,
        action: 'CLASSIFICATION_PROFILE_CREATED',
        targetType: 'classification_profile',
        targetId: newProfile.id,
        details: `Created kit profile "${newProfile.name}" (${newProfile.version}, status=${newProfile.validationStatus}).`,
      });

      res.status(201).json({ profile: newProfile });
    }
  );

  app.post(
    '/api/admin/reference-cards',
    requireAuth,
    requireRoles('ADMIN'),
    (req: AuthenticatedRequest, res) => {
      const admin = req.currentUser!;
      const { name, manufacturer, version } = req.body as {
        name?: string;
        manufacturer?: string;
        version?: string;
      };
      if (!name?.trim() || !manufacturer?.trim()) {
        res.status(400).json({ error: 'Reference card name and manufacturer are required.' });
        return;
      }

      const basePatches = store.reference_cards[0].patches;
      const card: ReferenceCardConfig = {
        id: `RC-CFG-${Date.now().toString().slice(-5)}`,
        name: name.trim().slice(0, 120),
        manufacturer: manufacturer.trim().slice(0, 80),
        version: (version || 'v1.0').trim().slice(0, 32),
        isDemoProfile: true,
        patches: basePatches,
        updatedAt: new Date().toISOString(),
        updatedBy: admin.officerId,
      };
      store.reference_cards.unshift(card);

      appendAuditLog({
        userId: admin.id,
        officerId: admin.officerId,
        userName: admin.name,
        role: admin.role,
        action: 'REFERENCE_CARD_VERSIONED',
        targetType: 'reference_card',
        targetId: card.id,
        details: `Created reference card "${card.name}" (${card.version}).`,
      });

      res.status(201).json({ referenceCard: card });
    }
  );

  app.get('/api/admin/signing-keys', requireAuth, requireRoles('ADMIN'), (_req, res) => {
    res.json({ keys: listSigningKeys() });
  });

  app.post('/api/admin/signing-keys/rotate', requireAuth, requireRoles('ADMIN'), (req: AuthenticatedRequest, res) => {
    const admin = req.currentUser!;
    const newKey = rotateSigningKey();
    appendAuditLog({
      userId: admin.id,
      officerId: admin.officerId,
      userName: admin.name,
      role: admin.role,
      action: 'SIGNING_KEY_ROTATED',
      targetType: 'signing_key',
      targetId: newKey.keyId,
      details: `Rotated Ed25519 signing key to ${newKey.keyId} (fingerprint ${newKey.publicKeyFingerprint}). Prior keys retained for verification.`,
    });
    res.json({ key: newKey, keys: listSigningKeys() });
  });

  app.patch('/api/admin/settings', requireAuth, requireRoles('ADMIN'), (req: AuthenticatedRequest, res) => {
    const admin = req.currentUser!;
    const patch = req.body as Partial<typeof store.settings>;
    if (typeof patch.agencyName === 'string' && patch.agencyName.trim()) {
      store.settings.agencyName = patch.agencyName.trim().slice(0, 140);
    }
    if (typeof patch.divisionName === 'string' && patch.divisionName.trim()) {
      store.settings.divisionName = patch.divisionName.trim().slice(0, 140);
    }
    if (typeof patch.requireGpsOrExplicitManualReason === 'boolean') {
      store.settings.requireGpsOrExplicitManualReason = patch.requireGpsOrExplicitManualReason;
    }
    if (typeof patch.autoFlagInconclusiveForSupervisor === 'boolean') {
      store.settings.autoFlagInconclusiveForSupervisor = patch.autoFlagInconclusiveForSupervisor;
    }
    if (typeof patch.minBlurThreshold === 'number') {
      store.settings.minBlurThreshold = Math.max(15, Math.min(200, patch.minBlurThreshold));
    }
    if (typeof patch.minConfidenceThreshold === 'number') {
      store.settings.minConfidenceThreshold = Math.max(50, Math.min(95, patch.minConfidenceThreshold));
    }

    appendAuditLog({
      userId: admin.id,
      officerId: admin.officerId,
      userName: admin.name,
      role: admin.role,
      action: 'SETTINGS_UPDATED',
      targetType: 'settings',
      targetId: 'global',
      details: `Updated TRACE application settings (blurThreshold=${store.settings.minBlurThreshold}, minConfidence=${store.settings.minConfidenceThreshold}).`,
    });

    res.json({ settings: store.settings });
  });

  // =========================================================================
  // VITE / STATIC SPA SERVING
  // =========================================================================
  const httpServer = http.createServer(app);
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`TRACE forensic server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start TRACE server:', err);
  process.exit(1);
});
