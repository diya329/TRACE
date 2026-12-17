import type {
  AppSettings,
  AuditLogEntry,
  CaseRecord,
  ClassificationProfile,
  ClassificationResult,
  EvidenceRecord,
  EvidenceVerificationReport,
  FieldTest,
  OfficerUser,
  OfflineDraftTest,
  PresumptiveCategory,
  ReferenceCardConfig,
  ReviewRecord,
  RoleDefinition,
  SigningKeySummary,
  TestKitConfig,
  UserRole,
} from '../types/trace';
import type { ExtractedImageTelemetry } from './colorimetry';

// Keep auth session token strictly in JS memory (never localStorage/sessionStorage).
let inMemoryAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryAuthToken;
}

async function apiRequest<T>(
  path: string,
  options: { method?: string; body?: unknown; skipAuth?: boolean } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (!options.skipAuth && inMemoryAuthToken) {
    headers['Authorization'] = `Bearer ${inMemoryAuthToken}`;
  }

  const response = await fetch(path, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(
      typeof payload.error === 'string'
        ? payload.error
        : `Request failed with status ${response.status}`
    );
  }
  return payload as T;
}

export interface DemoAccountInfo {
  officerId: string;
  email: string;
  name: string;
  role: UserRole;
  unit: string;
  badgeNumber: string;
}

export const traceApi = {
  getDemoAccounts: () =>
    apiRequest<{ accounts: DemoAccountInfo[] }>('/api/auth/demo-accounts', { skipAuth: true }),

  login: async (identifier: string, password: string) => {
    const res = await apiRequest<{ token: string; user: OfficerUser }>('/api/auth/login', {
      method: 'POST',
      body: { identifier, password },
      skipAuth: true,
    });
    setAuthToken(res.token);
    return res;
  },

  exchangeFirebaseSession: async (payload: {
    uid: string;
    email: string;
    displayName: string;
    emailVerified: boolean;
    role?: UserRole;
    officerId?: string;
  }) => {
    const res = await apiRequest<{ token: string; user: OfficerUser }>(
      '/api/auth/firebase-session',
      {
        method: 'POST',
        body: payload,
        skipAuth: true,
      }
    );
    setAuthToken(res.token);
    return res;
  },

  logout: async () => {
    try {
      await apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
    } finally {
      setAuthToken(null);
    }
  },

  getMe: () => apiRequest<{ user: OfficerUser }>('/api/auth/me'),

  getCatalog: () =>
    apiRequest<{
      testKits: TestKitConfig[];
      classificationProfiles: ClassificationProfile[];
      referenceCards: ReferenceCardConfig[];
      cases: CaseRecord[];
      settings: AppSettings;
    }>('/api/catalog'),

  listTests: (filters?: Record<string, string>) => {
    const qs = filters
      ? '?' +
        new URLSearchParams(
          Object.entries(filters).filter(([, v]) => v && v.trim() !== '')
        ).toString()
      : '';
    return apiRequest<{ tests: FieldTest[] }>(`/api/tests${qs}`);
  },

  getTest: (testId: string) => apiRequest<{ test: FieldTest }>(`/api/tests/${encodeURIComponent(testId)}`),

  registerTest: (payload: {
    caseReference: string;
    kitId: string;
    kitManufacturer: string;
    testType: string;
    classificationProfileId: string;
    sampleRef: string;
    deviceTimestamp: string;
    gpsLatitude: number | null;
    gpsLongitude: number | null;
    gpsAccuracyMeters: number | null;
    locationSource: 'GPS' | 'MANUAL_FALLBACK';
    locationLabel: string;
    fieldNotes: string;
    deviceInfo: string;
    isSimulated?: boolean;
    syncedFromOffline?: boolean;
  }) =>
    apiRequest<{ test: FieldTest }>('/api/tests', {
      method: 'POST',
      body: payload,
    }),

  uploadTestImage: (
    testId: string,
    payload: {
      dataUrl: string;
      mimeType: string;
      width: number;
      height: number;
      captureMethod: 'CAMERA' | 'UPLOAD' | 'DEMO';
      isSimulated?: boolean;
      demoScenario?: 'POSITIVE' | 'NEGATIVE' | 'INCONCLUSIVE' | 'INVALID_IMAGE';
    }
  ) =>
    apiRequest<{ capturedImage: FieldTest['capturedImage']; test: FieldTest }>(
      `/api/tests/${encodeURIComponent(testId)}/image`,
      { method: 'POST', body: payload }
    ),

  analyseTest: (
    testId: string,
    payload: {
      telemetry: ExtractedImageTelemetry;
      classificationProfileId?: string;
      isReferenceCardOnly?: boolean;
    }
  ) =>
    apiRequest<{ classification: ClassificationResult; test: FieldTest }>(
      `/api/tests/${encodeURIComponent(testId)}/analyse`,
      { method: 'POST', body: payload }
    ),

  generateExplanation: (testId: string) =>
    apiRequest<{ explanation: string; model: string }>(
      `/api/tests/${encodeURIComponent(testId)}/explain`,
      { method: 'POST' }
    ),

  finalizeTest: (
    testId: string,
    payload: {
      reviewAction: 'ACCEPTED' | 'FLAGGED' | 'RETEST_REQUIRED';
      notes?: string;
    }
  ) =>
    apiRequest<{ evidenceRecord: EvidenceRecord; test: FieldTest }>(
      `/api/tests/${encodeURIComponent(testId)}/finalize`,
      { method: 'POST', body: payload }
    ),

  verifyEvidence: (testId: string, simulateTamper = false) =>
    apiRequest<{ verification: EvidenceVerificationReport }>(
      `/api/evidence/${encodeURIComponent(testId)}/verify`,
      { method: 'POST', body: { simulateTamper } }
    ),

  exportEvidencePacket: (testId: string) =>
    apiRequest<{
      exportedAtUtc: string;
      disclaimer: string;
      agencyName: string;
      test: FieldTest;
      evidenceRecord: EvidenceRecord;
    }>(`/api/evidence/${encodeURIComponent(testId)}/export`),

  getPendingReviews: () => apiRequest<{ tests: FieldTest[] }>('/api/reviews/pending'),

  submitReview: (
    testId: string,
    payload: {
      action: ReviewRecord['action'];
      reviewedInterpretation: PresumptiveCategory;
      notes: string;
    }
  ) =>
    apiRequest<{ review: ReviewRecord; test: FieldTest }>(
      `/api/reviews/${encodeURIComponent(testId)}`,
      { method: 'POST', body: payload }
    ),

  // Admin endpoints
  adminListUsers: () =>
    apiRequest<{ users: OfficerUser[]; roles: RoleDefinition[] }>('/api/admin/users'),

  adminCreateUser: (payload: {
    officerId: string;
    name: string;
    email: string;
    role: UserRole;
    unit: string;
    badgeNumber: string;
    password: string;
  }) =>
    apiRequest<{ user: OfficerUser }>('/api/admin/users', {
      method: 'POST',
      body: payload,
    }),

  adminUpdateUser: (
    userId: string,
    payload: { role?: UserRole; status?: 'ACTIVE' | 'SUSPENDED'; unit?: string }
  ) =>
    apiRequest<{ user: OfficerUser }>(`/api/admin/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: payload,
    }),

  adminGetAuditLogs: () => apiRequest<{ auditLogs: AuditLogEntry[] }>('/api/admin/audit-logs'),

  adminCreateProfile: (payload: {
    name: string;
    kitManufacturer: string;
    testType: string;
    referenceCardId: string;
    version: string;
    validationStatus: 'DEMONSTRATION_ONLY' | 'LAB_VALIDATED';
    minConfidenceForCall: number;
    positiveHex: string;
    positiveLabel: string;
    positiveMaxDeltaE: number;
    negativeHex: string;
    negativeLabel: string;
    negativeMaxDeltaE: number;
    methodologyNotes: string;
  }) =>
    apiRequest<{ profile: ClassificationProfile }>('/api/admin/classification-profiles', {
      method: 'POST',
      body: payload,
    }),

  adminCreateReferenceCard: (payload: {
    name: string;
    manufacturer: string;
    version: string;
  }) =>
    apiRequest<{ referenceCard: ReferenceCardConfig }>('/api/admin/reference-cards', {
      method: 'POST',
      body: payload,
    }),

  adminGetSigningKeys: () =>
    apiRequest<{ keys: SigningKeySummary[] }>('/api/admin/signing-keys'),

  adminRotateSigningKey: () =>
    apiRequest<{ key: SigningKeySummary; keys: SigningKeySummary[] }>(
      '/api/admin/signing-keys/rotate',
      { method: 'POST' }
    ),

  adminUpdateSettings: (payload: Partial<AppSettings>) =>
    apiRequest<{ settings: AppSettings }>('/api/admin/settings', {
      method: 'PATCH',
      body: payload,
    }),
};

// =========================================================================
// OFFLINE DRAFT STORAGE (Unsigned Local Drafts Only — Never Server-Signed!)
// =========================================================================

const OFFLINE_DRAFTS_KEY = 'trace_offline_drafts_v1';

export function loadOfflineDrafts(): OfflineDraftTest[] {
  try {
    const raw = window.localStorage.getItem(OFFLINE_DRAFTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOfflineDraft(draft: OfflineDraftTest): OfflineDraftTest[] {
  const current = loadOfflineDrafts().filter((d) => d.draftId !== draft.draftId);
  const next = [draft, ...current].slice(0, 15);
  try {
    window.localStorage.setItem(OFFLINE_DRAFTS_KEY, JSON.stringify(next));
  } catch {
    // Storage quota exceeded — omit imageDataUrl fallback if large
    const compact = { ...draft, imageDataUrl: undefined };
    window.localStorage.setItem(OFFLINE_DRAFTS_KEY, JSON.stringify([compact, ...current].slice(0, 10)));
  }
  return next;
}

export function removeOfflineDraft(draftId: string): OfflineDraftTest[] {
  const next = loadOfflineDrafts().filter((d) => d.draftId !== draftId);
  window.localStorage.setItem(OFFLINE_DRAFTS_KEY, JSON.stringify(next));
  return next;
}
