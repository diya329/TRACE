# TRACE Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Ownership & PII Isolation**: Officer profiles (`/users/{userId}`) contain email and role metadata and are readable/writable only by the owning UID or an Administrator. Users cannot self-assign `ADMIN` or `SUPERVISOR` roles on creation or modify `role` on update.
2. **Evidence Terminal-State Lock**: Once a `/field_tests/{testId}` document reaches `status == 'FINALIZED'`, no officer may overwrite core evidence fields (`imageSha256`, `signatureHex`, `presumptiveResult`, `confidence`). Only an Administrator may perform auditable exception overrides.
3. **Append-Only Chain of Custody**: Documents under `/field_tests/{testId}/custody_events/{eventId}` are strictly immutable (`allow update, delete: if false`) and require the parent `/field_tests/{testId}` document to exist and belong to the actor (or Admin).
4. **Immutable Audit Logs**: Documents under `/audit_logs/{logId}` can only be created with `actorUid == request.auth.uid` and `createdAt == request.time`, and can never be updated or deleted; listing/reading is restricted to Administrators.
5. **Temporal & ID Integrity**: All document IDs must match `^[a-zA-Z0-9_\-]+$` (max 128 chars), and all `createdAt` / `updatedAt` fields must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Assigned Admin Role**: Creating `/users/uid1` with `role: "ADMIN"`. (Expected: `PERMISSION_DENIED`)
2. **Role Escalation Update**: Updating `/users/uid1` changing `role` from `"FIELD_OFFICER"` to `"ADMIN"`. (Expected: `PERMISSION_DENIED`)
3. **Cross-Officer PII Read**: Reading `/users/uid2` as authenticated user `uid1`. (Expected: `PERMISSION_DENIED`)
4. **Unverified Email Write**: Creating `/field_tests/TR-001` when `request.auth.token.email_verified == false`. (Expected: `PERMISSION_DENIED`)
5. **Identity Spoofing on Test Create**: Creating `/field_tests/TR-002` with `ownerUid: "other-uid"`. (Expected: `PERMISSION_DENIED`)
6. **Shadow Ghost Field Injection**: Creating `/field_tests/TR-003` with undeclared key `isVerifiedOverride: true`. (Expected: `PERMISSION_DENIED`)
7. **Post-Finalization Tampering**: Updating `presumptiveResult` on a `FINALIZED` test as its owner. (Expected: `PERMISSION_DENIED`)
8. **Backdated Timestamp Spoofing**: Creating `/field_tests/TR-004` with a client-forged `createdAt` not equal to `request.time`. (Expected: `PERMISSION_DENIED`)
9. **ID Poisoning / Oversized Path**: Creating `/field_tests/` with a 200-char invalid document ID containing `$` or `/`. (Expected: `PERMISSION_DENIED`)
10. **Orphaned Custody Event**: Creating `/field_tests/NONEXISTENT/custody_events/EVT-1`. (Expected: `PERMISSION_DENIED`)
11. **Custody Event Deletion / Tampering**: Updating or deleting `/field_tests/TR-001/custody_events/EVT-1`. (Expected: `PERMISSION_DENIED`)
12. **Blanket Query Scraping**: Running an unfiltered `list` on `/field_tests` without `where('ownerUid', '==', uid)` as a non-admin. (Expected: `PERMISSION_DENIED`)
