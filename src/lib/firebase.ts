import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  serverTimestamp,
  collection,
  query,
  where,
  limit,
  getDocs,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export async function signInWithGooglePopup(): Promise<FirebaseUser> {
  const credential = await signInWithPopup(auth, googleProvider);
  return credential.user;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export function subscribeFirebaseAuth(cb: (user: FirebaseUser | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

export async function syncFirebaseOfficerProfile(user: FirebaseUser): Promise<{
  role: 'FIELD_OFFICER' | 'SUPERVISOR' | 'ADMIN';
  officerId: string;
}> {
  const userPath = `users/${user.uid}`;
  const isBootstrappedAdmin = user.email === 'diyabajpai98@gmail.com' && user.emailVerified;
  const fallbackOfficerId = `GOOG-${user.uid.slice(0, 6).toUpperCase()}`;

  try {
    const existingSnap = await getDoc(doc(db, 'users', user.uid));
    if (existingSnap.exists()) {
      const data = existingSnap.data();
      return {
        role: (data.role as 'FIELD_OFFICER' | 'SUPERVISOR' | 'ADMIN') || (isBootstrappedAdmin ? 'ADMIN' : 'FIELD_OFFICER'),
        officerId: (data.officerId as string) || fallbackOfficerId,
      };
    }

    const assignedRole: 'FIELD_OFFICER' | 'ADMIN' = isBootstrappedAdmin ? 'ADMIN' : 'FIELD_OFFICER';
    await setDoc(doc(db, 'users', user.uid), {
      uid: user.uid,
      officerId: fallbackOfficerId,
      displayName: (user.displayName || user.email || 'Authenticated Officer').slice(0, 120),
      email: (user.email || 'officer@trace.gov').slice(0, 180),
      role: assignedRole,
      status: 'ACTIVE',
      unit: 'Field Narcotics Division',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { role: assignedRole, officerId: fallbackOfficerId };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function persistTestSummaryToFirestore(payload: {
  testId: string;
  officerId: string;
  officerName: string;
  caseReference: string;
  kitId: string;
  testType: string;
  sampleRef: string;
  status: 'DRAFT' | 'ANALYSED' | 'FINALIZED';
  presumptiveResult: 'POSITIVE' | 'NEGATIVE' | 'INCONCLUSIVE' | 'INVALID_IMAGE' | 'PENDING';
  confidence: number;
  reviewStatus: 'PENDING' | 'ACCEPTED' | 'FLAGGED' | 'RETEST_REQUIRED' | 'SUPERVISOR_VERIFIED';
  imageSha256?: string;
  signatureHex?: string;
  signingKeyId?: string;
  latitude?: number;
  longitude?: number;
  locationSource: 'GPS' | 'MANUAL_FALLBACK';
  isSimulated: boolean;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || !auth.currentUser?.emailVerified) return;
  const safeTestId = payload.testId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64);
  const path = `field_tests/${safeTestId}`;
  try {
    const docData: Record<string, unknown> = {
      testId: safeTestId,
      ownerUid: uid,
      officerId: payload.officerId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 32),
      officerName: payload.officerName.slice(0, 120),
      caseReference: payload.caseReference.slice(0, 64),
      kitId: payload.kitId.slice(0, 64),
      testType: payload.testType.slice(0, 80),
      sampleRef: payload.sampleRef.slice(0, 64),
      status: payload.status,
      presumptiveResult: payload.presumptiveResult,
      confidence: Math.max(0, Math.min(100, Number(payload.confidence) || 0)),
      reviewStatus: payload.reviewStatus,
      locationSource: payload.locationSource,
      isSimulated: Boolean(payload.isSimulated),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (payload.imageSha256) docData.imageSha256 = payload.imageSha256.slice(0, 128);
    if (payload.signatureHex) docData.signatureHex = payload.signatureHex.slice(0, 256);
    if (payload.signingKeyId) docData.signingKeyId = payload.signingKeyId.slice(0, 64);
    if (typeof payload.latitude === 'number') docData.latitude = payload.latitude;
    if (typeof payload.longitude === 'number') docData.longitude = payload.longitude;

    await setDoc(doc(db, 'field_tests', safeTestId), docData);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listMyFirestoreTests(): Promise<Record<string, unknown>[]> {
  const uid = auth.currentUser?.uid;
  if (!uid || !auth.currentUser?.emailVerified) return [];
  const path = 'field_tests';
  try {
    const q = query(collection(db, path), where('ownerUid', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
