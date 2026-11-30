import {initializeApp, getApps} from 'firebase/app';
import {getAuth} from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  getDocs,
  getDocFromServer,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {BusinessRecord, CrmRecord} from '../types/leads';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
const auth = getAuth(app);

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

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export async function syncBusinessToCloud(userId: string, business: BusinessRecord): Promise<void> {
  const path = `users/${userId}/businesses/${business.id}`;
  try {
    const ref = doc(db, 'users', userId, 'businesses', business.id);
    await setDoc(ref, {...business, updatedAt: new Date().toISOString()}, {merge: true});
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function syncCrmToCloud(userId: string, crm: CrmRecord): Promise<void> {
  const path = `users/${userId}/crm/${crm.businessId}`;
  try {
    const ref = doc(db, 'users', userId, 'crm', crm.businessId);
    await setDoc(ref, {...crm, updatedAt: new Date().toISOString()}, {merge: true});
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function fetchCloudData(userId: string): Promise<{
  businesses: BusinessRecord[];
  crmRecords: CrmRecord[];
}> {
  const bizPath = `users/${userId}/businesses`;
  const crmPath = `users/${userId}/crm`;
  try {
    const bizSnap = await getDocs(collection(db, 'users', userId, 'businesses'));
    const businesses: BusinessRecord[] = [];
    bizSnap.forEach((d) => businesses.push(d.data() as BusinessRecord));

    const crmSnap = await getDocs(collection(db, 'users', userId, 'crm'));
    const crmRecords: CrmRecord[] = [];
    crmSnap.forEach((d) => crmRecords.push(d.data() as CrmRecord));

    return {businesses, crmRecords};
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, bizPath || crmPath);
  }
}
