import {initializeApp, getApps} from 'firebase/app';
import {getFirestore, collection, doc, setDoc, getDocs} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {BusinessRecord, CrmRecord} from '../types/leads';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const db = getFirestore(app);

export async function syncBusinessToCloud(userId: string, business: BusinessRecord): Promise<void> {
  try {
    const ref = doc(db, 'users', userId, 'businesses', business.id);
    await setDoc(ref, {...business, updatedAt: new Date().toISOString()}, {merge: true});
  } catch (err) {
    console.warn('Cloud sync error (business):', err);
  }
}

export async function syncCrmToCloud(userId: string, crm: CrmRecord): Promise<void> {
  try {
    const ref = doc(db, 'users', userId, 'crm', crm.businessId);
    await setDoc(ref, {...crm, updatedAt: new Date().toISOString()}, {merge: true});
  } catch (err) {
    console.warn('Cloud sync error (crm):', err);
  }
}

export async function fetchCloudData(userId: string): Promise<{
  businesses: BusinessRecord[];
  crmRecords: CrmRecord[];
}> {
  try {
    const bizSnap = await getDocs(collection(db, 'users', userId, 'businesses'));
    const businesses: BusinessRecord[] = [];
    bizSnap.forEach((d) => businesses.push(d.data() as BusinessRecord));

    const crmSnap = await getDocs(collection(db, 'users', userId, 'crm'));
    const crmRecords: CrmRecord[] = [];
    crmSnap.forEach((d) => crmRecords.push(d.data() as CrmRecord));

    return {businesses, crmRecords};
  } catch (err) {
    console.warn('Failed to fetch cloud data:', err);
    return {businesses: [], crmRecords: []};
  }
}
