import crypto from 'crypto';
import type { DigitalSignatureRecord, SigningKeySummary } from '../src/types/trace.ts';

interface KeyEntry {
  keyId: string;
  privateKey: crypto.KeyObject;
  publicKey: crypto.KeyObject;
  publicKeyPem: string;
  publicKeyFingerprint: string;
  status: 'ACTIVE' | 'RETIRED_VERIFY_ONLY';
  createdAt: string;
  recordsSignedCount: number;
}

const keyRegistry = new Map<string, KeyEntry>();
let activeKeyId = '';

function computePublicKeyFingerprint(publicKeyPem: string): string {
  return crypto
    .createHash('sha256')
    .update(publicKeyPem, 'utf8')
    .digest('hex')
    .slice(0, 24)
    .toUpperCase();
}

function registerKeyPair(keyId: string, privateKey: crypto.KeyObject, publicKey: crypto.KeyObject): KeyEntry {
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const entry: KeyEntry = {
    keyId,
    privateKey,
    publicKey,
    publicKeyPem,
    publicKeyFingerprint: computePublicKeyFingerprint(publicKeyPem),
    status: 'ACTIVE',
    createdAt: new Date().toISOString(),
    recordsSignedCount: 0,
  };
  for (const existing of keyRegistry.values()) {
    existing.status = 'RETIRED_VERIFY_ONLY';
  }
  keyRegistry.set(keyId, entry);
  activeKeyId = keyId;
  return entry;
}

function initializeSigningKeys(): void {
  const envPrivatePem = process.env.TRACE_SIGNING_PRIVATE_KEY_PEM?.trim();
  if (envPrivatePem) {
    try {
      const privateKey = crypto.createPrivateKey(envPrivatePem);
      const publicKey = crypto.createPublicKey(privateKey);
      registerKeyPair('TRACE-ED25519-ENV-01', privateKey, publicKey);
      return;
    } catch {
      // Fall through to ephemeral server keypair if env PEM is malformed
    }
  }
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  registerKeyPair('TRACE-ED25519-2026-01', privateKey, publicKey);
}

initializeSigningKeys();

export function rotateSigningKey(): SigningKeySummary {
  const seq = keyRegistry.size + 1;
  const keyId = `TRACE-ED25519-2026-${String(seq).padStart(2, '0')}`;
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const entry = registerKeyPair(keyId, privateKey, publicKey);
  return {
    keyId: entry.keyId,
    algorithm: 'Ed25519',
    status: entry.status,
    publicKeyFingerprint: entry.publicKeyFingerprint,
    publicKeyPem: entry.publicKeyPem,
    createdAt: entry.createdAt,
    recordsSignedCount: entry.recordsSignedCount,
  };
}

export function listSigningKeys(): SigningKeySummary[] {
  return Array.from(keyRegistry.values())
    .map((k) => ({
      keyId: k.keyId,
      algorithm: 'Ed25519' as const,
      status: k.status,
      publicKeyFingerprint: k.publicKeyFingerprint,
      publicKeyPem: k.publicKeyPem,
      createdAt: k.createdAt,
      recordsSignedCount: k.recordsSignedCount,
    }))
    .reverse();
}

export function sha256Buffer(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function sha256String(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function sha256FromDataUrl(dataUrl: string): { sha256: string; byteLength: number } {
  const commaIdx = dataUrl.indexOf(',');
  const base64Part = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const buf = Buffer.from(base64Part, 'base64');
  return {
    sha256: sha256Buffer(buf),
    byteLength: buf.byteLength,
  };
}

export function canonicalizeObject(obj: unknown): string {
  if (obj === null || typeof obj !== 'object') {
    return JSON.stringify(obj);
  }
  if (Array.isArray(obj)) {
    return `[${obj.map((item) => canonicalizeObject(item)).join(',')}]`;
  }
  const sortedKeys = Object.keys(obj as Record<string, unknown>).sort();
  const pairs = sortedKeys.map(
    (k) => `${JSON.stringify(k)}:${canonicalizeObject((obj as Record<string, unknown>)[k])}`
  );
  return `{${pairs.join(',')}}`;
}

export function signCanonicalPayload(canonicalPayload: string): DigitalSignatureRecord {
  const entry = keyRegistry.get(activeKeyId);
  if (!entry) {
    throw new Error('No active Ed25519 signing key available');
  }
  const canonicalPayloadHash = sha256String(canonicalPayload);
  const signatureBuffer = crypto.sign(null, Buffer.from(canonicalPayload, 'utf8'), entry.privateKey);
  entry.recordsSignedCount += 1;

  return {
    keyId: entry.keyId,
    algorithm: 'Ed25519',
    signatureHex: signatureBuffer.toString('hex'),
    canonicalPayloadHash,
    publicKeyPem: entry.publicKeyPem,
    signedAt: new Date().toISOString(),
  };
}

export function verifyCanonicalSignature(
  canonicalPayload: string,
  signatureHex: string,
  keyId: string
): boolean {
  const entry = keyRegistry.get(keyId);
  if (!entry) return false;
  try {
    return crypto.verify(
      null,
      Buffer.from(canonicalPayload, 'utf8'),
      entry.publicKey,
      Buffer.from(signatureHex, 'hex')
    );
  } catch {
    return false;
  }
}

export function hashPassword(password: string, salt?: string): string {
  const usedSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, usedSalt, 64).toString('hex');
  return `${usedSalt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}
