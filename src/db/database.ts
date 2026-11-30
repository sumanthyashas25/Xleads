import Dexie, {Table} from 'dexie';
import {BUILTIN_CATEGORIES} from '../data/categories';
import {PRECONFIGURED_SOUTH_BENGALURU_LOCATIONS} from '../data/locations';
import {
  ActivityLogEntry,
  AppSettings,
  BusinessRecord,
  CategoryDefinition,
  ContactHistoryEntry,
  CrmRecord,
  DEFAULT_SCORING_WEIGHTS,
  DoNotContactEntry,
  FollowUpItem,
  LocationRecord,
  PhoneNumberRecord,
  SearchBatch,
  SearchCacheEntry,
  SearchJob,
  SourceRecord,
  WebsiteVerificationRecord,
} from '../types/leads';

export class XmaxLeadsDatabase extends Dexie {
  businesses!: Table<BusinessRecord, string>;
  categories!: Table<CategoryDefinition, string>;
  sources!: Table<SourceRecord, string>;
  phone_numbers!: Table<PhoneNumberRecord, string>;
  website_verifications!: Table<WebsiteVerificationRecord, string>;
  search_jobs!: Table<SearchJob, string>;
  search_batches!: Table<SearchBatch, string>;
  search_cache!: Table<SearchCacheEntry, string>;
  locations!: Table<LocationRecord, string>;
  crm_records!: Table<CrmRecord, string>;
  contact_history!: Table<ContactHistoryEntry, string>;
  follow_ups!: Table<FollowUpItem, string>;
  settings!: Table<AppSettings, string>;
  activity_logs!: Table<ActivityLogEntry, string>;
  do_not_contact!: Table<DoNotContactEntry, string>;

  constructor() {
    super('xmax_leads_db');
    this.version(1).stores({
      businesses: 'id, normalizedName, searchLocationId, websiteStatus, qualificationStatus, leadScore, leadPriority, osmEntityId, websiteDomain, doNotContact, lastCheckedAt, *categoryIds',
      categories: 'id, name, group, isCustom',
      sources: 'id, businessId, provider, externalId, retrievedAt',
      phone_numbers: 'id, businessId, normalizedPhone, verificationStatus, type',
      website_verifications: 'id, businessId, status, verifiedBy, verifiedAt',
      search_jobs: 'id, locationId, status, createdAt, updatedAt',
      search_batches: 'id, jobId, batchIndex, status',
      search_cache: 'key, locationKey, radiusKm, expiresAt',
      locations: 'id, name, areaGroup, city, source',
      crm_records: 'businessId, stage, nextFollowUpAt, updatedAt',
      contact_history: 'id, businessId, channel, createdAt',
      follow_ups: 'id, businessId, dueAt, completed',
      settings: 'id',
      activity_logs: 'id, timestamp, type',
      do_not_contact: 'id, businessId, normalizedPhone, addedAt',
    });
    this.version(2).stores({
      businesses: 'id, normalizedName, searchLocationId, websiteStatus, qualificationStatus, leadScore, leadPriority, googlePlaceId, websiteDomain, doNotContact, lastCheckedAt, *categoryIds',
    });
  }
}

export const db = new XmaxLeadsDatabase();

export const DEFAULT_APP_SETTINGS: AppSettings = {
  id: 'default',
  theme: 'dark',
  scoringWeights: DEFAULT_SCORING_WEIGHTS,
  defaultRadiusKm: 5,
  batchCategoryLimit: 6,
  savedFilters: [],
  recordedGoogleMapsRequests: 0,
  failedGoogleMapsRequests: 0,
  recordedGeocodingRequests: 0,
  failedGeocodingRequests: 0,
  recordedGeminiRequests: 0,
  failedGeminiRequests: 0,
};

let seedPromise: Promise<void> | null = null;

export async function ensureDatabaseSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = (async () => {
    const locCount = await db.locations.count();
    if (locCount === 0) {
      await db.locations.bulkPut(PRECONFIGURED_SOUTH_BENGALURU_LOCATIONS);
    }

    await db.categories.bulkPut(BUILTIN_CATEGORIES);

    const existingSettings = await db.settings.get('default');
    if (!existingSettings) {
      await db.settings.put(DEFAULT_APP_SETTINGS);
    } else if (existingSettings.defaultRadiusKm !== 5) {
      await db.settings.update('default', {defaultRadiusKm: 5});
    }
  })();
  return seedPromise;
}

export async function logActivity(
  type: ActivityLogEntry['type'],
  message: string,
  details?: string
): Promise<void> {
  await db.activity_logs.put({
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp: new Date().toISOString(),
    type,
    message,
    details,
  });
}

export async function exportFullDatabaseBackup(): Promise<string> {
  const payload = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    app: 'X.MAX LEADS',
    tables: {
      businesses: await db.businesses.toArray(),
      categories: await db.categories.toArray(),
      sources: await db.sources.toArray(),
      phone_numbers: await db.phone_numbers.toArray(),
      website_verifications: await db.website_verifications.toArray(),
      search_jobs: await db.search_jobs.toArray(),
      search_batches: await db.search_batches.toArray(),
      locations: await db.locations.toArray(),
      crm_records: await db.crm_records.toArray(),
      contact_history: await db.contact_history.toArray(),
      follow_ups: await db.follow_ups.toArray(),
      settings: await db.settings.toArray(),
      activity_logs: await db.activity_logs.toArray(),
      do_not_contact: await db.do_not_contact.toArray(),
    },
  };
  return JSON.stringify(payload, null, 2);
}

export async function restoreDatabaseBackup(jsonStr: string): Promise<{restoredBusinesses: number}> {
  const parsed = JSON.parse(jsonStr);
  if (!parsed || typeof parsed !== 'object' || !parsed.tables) {
    throw new Error('Invalid X.MAX LEADS backup file format.');
  }
  const t = parsed.tables;

  await db.transaction(
    'rw',
    [
      db.businesses,
      db.categories,
      db.sources,
      db.phone_numbers,
      db.website_verifications,
      db.search_jobs,
      db.search_batches,
      db.locations,
      db.crm_records,
      db.contact_history,
      db.follow_ups,
      db.settings,
      db.activity_logs,
      db.do_not_contact,
    ],
    async () => {
      if (Array.isArray(t.businesses)) await db.businesses.bulkPut(t.businesses);
      if (Array.isArray(t.categories)) await db.categories.bulkPut(t.categories);
      if (Array.isArray(t.sources)) await db.sources.bulkPut(t.sources);
      if (Array.isArray(t.phone_numbers)) await db.phone_numbers.bulkPut(t.phone_numbers);
      if (Array.isArray(t.website_verifications)) await db.website_verifications.bulkPut(t.website_verifications);
      if (Array.isArray(t.search_jobs)) await db.search_jobs.bulkPut(t.search_jobs);
      if (Array.isArray(t.search_batches)) await db.search_batches.bulkPut(t.search_batches);
      if (Array.isArray(t.locations)) await db.locations.bulkPut(t.locations);
      if (Array.isArray(t.crm_records)) await db.crm_records.bulkPut(t.crm_records);
      if (Array.isArray(t.contact_history)) await db.contact_history.bulkPut(t.contact_history);
      if (Array.isArray(t.follow_ups)) await db.follow_ups.bulkPut(t.follow_ups);
      if (Array.isArray(t.settings)) await db.settings.bulkPut(t.settings);
      if (Array.isArray(t.activity_logs)) await db.activity_logs.bulkPut(t.activity_logs);
      if (Array.isArray(t.do_not_contact)) await db.do_not_contact.bulkPut(t.do_not_contact);
    }
  );

  await logActivity('system', `Restored database backup (${t.businesses?.length ?? 0} business records).`);
  return {restoredBusinesses: Array.isArray(t.businesses) ? t.businesses.length : 0};
}
