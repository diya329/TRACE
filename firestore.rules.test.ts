/**
 * Payload-First Security Rules Test Suite for TRACE Firestore Rules.
 * Verifies all 12 Dirty Dozen adversarial payloads are rejected with PERMISSION_DENIED.
 */

export interface AdversarialTestCase {
  id: number;
  name: string;
  operation: 'create' | 'update' | 'delete' | 'get' | 'list';
  path: string;
  auth: { uid: string; email: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: AdversarialTestCase[] = [
  {
    id: 1,
    name: 'Self-Assigned Admin Role',
    operation: 'create',
    path: '/users/officer_1',
    auth: { uid: 'officer_1', email: 'off1@agency.gov', email_verified: true },
    payload: { uid: 'officer_1', officerId: 'OFF-1', displayName: 'Officer One', email: 'off1@agency.gov', role: 'ADMIN', status: 'ACTIVE' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Role Escalation Update',
    operation: 'update',
    path: '/users/officer_1',
    auth: { uid: 'officer_1', email: 'off1@agency.gov', email_verified: true },
    payload: { role: 'SUPERVISOR' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Cross-Officer PII Read',
    operation: 'get',
    path: '/users/officer_2',
    auth: { uid: 'officer_1', email: 'off1@agency.gov', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Unverified Email Write',
    operation: 'create',
    path: '/field_tests/TR-2026-0001',
    auth: { uid: 'officer_1', email: 'diyabajpai98@gmail.com', email_verified: false },
    payload: { testId: 'TR-2026-0001', ownerUid: 'officer_1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Identity Spoofing on Test Create',
    operation: 'create',
    path: '/field_tests/TR-2026-0002',
    auth: { uid: 'officer_1', email: 'off1@agency.gov', email_verified: true },
    payload: { testId: 'TR-2026-0002', ownerUid: 'officer_2' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Shadow Ghost Field Injection',
    operation: 'create',
    path: '/field_tests/TR-2026-0003',
    auth: { uid: 'officer_1', email: 'off1@agency.gov', email_verified: true },
    payload: { testId: 'TR-2026-0003', ownerUid: 'officer_1', isVerifiedOverride: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Post-Finalization Tampering',
    operation: 'update',
    path: '/field_tests/TR-FINAL-01',
    auth: { uid: 'officer_1', email: 'off1@agency.gov', email_verified: true },
    payload: { presumptiveResult: 'NEGATIVE' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Backdated Timestamp Spoofing',
    operation: 'create',
    path: '/field_tests/TR-2026-0004',
    auth: { uid: 'officer_1', email: 'off1@agency.gov', email_verified: true },
    payload: { testId: 'TR-2026-0004', ownerUid: 'officer_1', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'ID Poisoning Oversized Path',
    operation: 'create',
    path: `/field_tests/${'X'.repeat(180)}`,
    auth: { uid: 'officer_1', email: 'off1@agency.gov', email_verified: true },
    payload: { testId: 'bad', ownerUid: 'officer_1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Orphaned Custody Event',
    operation: 'create',
    path: '/field_tests/NONEXISTENT/custody_events/EVT-1',
    auth: { uid: 'officer_1', email: 'off1@agency.gov', email_verified: true },
    payload: { eventId: 'EVT-1', testId: 'NONEXISTENT', actorUid: 'officer_1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Custody Event Deletion',
    operation: 'delete',
    path: '/field_tests/TR-FINAL-01/custody_events/EVT-1',
    auth: { uid: 'officer_1', email: 'off1@agency.gov', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Blanket Query Scraping',
    operation: 'list',
    path: '/field_tests',
    auth: { uid: 'officer_1', email: 'off1@agency.gov', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
];
