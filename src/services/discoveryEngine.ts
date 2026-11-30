import {db, logActivity} from '../db/database';
import {
  BusinessRecord,
  CategoryDefinition,
  LocationRecord,
  PhoneNumberRecord,
  RadiusKm,
  SearchBatch,
  SearchJob,
} from '../types/leads';
import {evaluateDuplicateCandidate, normalizeBusinessName} from '../utils/dedupe';
import {isValidLatLng} from '../utils/geo';
import {safeFetchJson} from '../utils/http';
import {buildOverpassQlQuery, OverpassElement, ParsedOsmBusiness, parseOverpassElements} from '../utils/overpass';
import {buildPhoneRecords} from '../utils/phone';
import {computeLeadScore, determineQualificationStatus, recommendXmaxServices} from '../utils/scoring';
import {classifyInitialWebsiteFromOsm, normalizeWebsiteUrl} from '../utils/website';
import {searchGoogleMapsPlaces} from './googlePlacesDiscovery';

const activeControllers = new Map<string, {cancelled: boolean; paused: boolean}>();

export async function geocodeLocationQuery(query: string): Promise<LocationRecord[]> {
  const clean = query.trim();
  if (!clean) return [];

  const settings = await db.settings.get('default');
  if (settings) {
    await db.settings.update('default', {
      recordedNominatimRequests: (settings.recordedNominatimRequests ?? 0) + 1,
    });
  }

  const res = await safeFetchJson<{
    results?: Array<{
      placeId: string;
      displayName: string;
      lat: number;
      lng: number;
      city: string;
      state: string;
    }>;
    error?: string;
  }>('/api/discovery/geocode', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({query: clean}),
  });

  if (!res.ok || !res.data?.results) {
    if (settings) {
      await db.settings.update('default', {
        failedNominatimRequests: (settings.failedNominatimRequests ?? 0) + 1,
      });
    }
    throw new Error(res.data?.error || res.errorText || `Geocoding failed (HTTP ${res.status})`);
  }

  const now = new Date().toISOString();
  const locations: LocationRecord[] = res.data.results.map((r) => ({
    id: `loc-nom-${r.placeId}`,
    name: r.displayName.split(',')[0].trim() || clean,
    areaGroup: r.city ? `${r.city}, ${r.state || 'India'}` : r.state || 'India',
    city: r.city || clean,
    state: r.state || 'India',
    country: 'India',
    lat: isValidLatLng(r.lat, r.lng) ? r.lat : null,
    lng: isValidLatLng(r.lat, r.lng) ? r.lng : null,
    coordinateVerified: isValidLatLng(r.lat, r.lng),
    source: 'nominatim',
    cachedAt: now,
  }));

  if (locations.length > 0) {
    await db.locations.bulkPut(locations);
    await logActivity('search', `Resolved coordinates for "${clean}" via OpenStreetMap Nominatim.`);
  }

  return locations;
}

export async function createSearchJob(params: {
  location: LocationRecord;
  radiusKm: RadiusKm;
  categories: CategoryDefinition[];
  targetQualifiedCount: number | 'max';
  websiteFilter: 'No Official Website Found' | 'All';
  phoneFilter: 'Indian Mobile Number Only' | 'Public Business Phone Available' | 'All';
  sourceMode?: 'all' | 'google' | 'osm';
}): Promise<SearchJob> {
  if (!params.location.coordinateVerified || params.location.lat === null || params.location.lng === null) {
    throw new Error('Selected location has unverified coordinates. Resolve or pin coordinates on the map first.');
  }
  if (params.categories.length === 0) {
    throw new Error('Select at least one business category.');
  }

  const sourceMode = params.sourceMode ?? 'all';
  const settings = await db.settings.get('default');
  const batchSize = Math.max(2, Math.min(8, settings?.batchCategoryLimit ?? 5));
  const now = new Date().toISOString();
  const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const searchableOsm = params.categories.filter((c) => !c.manualDiscoveryOnly && c.osmFilters.length > 0);
  const manualOnly = params.categories.filter((c) => c.manualDiscoveryOnly || c.osmFilters.length === 0);

  const batches: SearchBatch[] = [];
  if (sourceMode !== 'google') {
    for (let i = 0; i < searchableOsm.length; i += batchSize) {
      const slice = searchableOsm.slice(i, i + batchSize);
      batches.push({
        id: `${jobId}-batch-${batches.length}`,
        jobId,
        batchIndex: batches.length,
        categoryIds: slice.map((c) => c.id),
        categoryNames: slice.map((c) => c.name),
        status: 'pending',
        attempts: 0,
        discoveredCount: 0,
      });
    }
  }

  if (manualOnly.length > 0 && sourceMode === 'osm') {
    await logActivity(
      'search',
      `Skipped ${manualOnly.length} category(ies) without Overpass tags in OSM-only mode: ${manualOnly.map((c) => c.name).join(', ')}.`
    );
  }

  const hasAnyAutomatedSource = sourceMode !== 'osm' || batches.length > 0;

  const job: SearchJob = {
    id: jobId,
    locationId: params.location.id,
    locationName: params.location.name,
    lat: params.location.lat,
    lng: params.location.lng,
    radiusKm: params.radiusKm,
    categoryIds: params.categories.map((c) => c.id),
    categoryNames: params.categories.map((c) => c.name),
    targetQualifiedCount: params.targetQualifiedCount,
    websiteFilter: params.websiteFilter,
    phoneFilter: params.phoneFilter,
    sourceMode,
    status: hasAnyAutomatedSource ? 'queued' : 'failed',
    businessesDiscovered: 0,
    businessesProcessed: 0,
    phoneNumbersFound: 0,
    phoneNumbersMissing: 0,
    skippedWithoutMobile: 0,
    officialWebsitesFound: 0,
    noOfficialWebsiteFound: 0,
    verificationPending: 0,
    qualifiedLeads: 0,
    duplicatesRemoved: 0,
    failedRequests: 0,
    completedCategories: 0,
    totalCategories: params.categories.length,
    errorMessage: hasAnyAutomatedSource
      ? undefined
      : 'All selected categories require manual discovery when searching OpenStreetMap only.',
    createdAt: now,
    updatedAt: now,
  };

  await db.search_jobs.put(job);
  if (batches.length > 0) {
    await db.search_batches.bulkPut(batches);
  }

  return job;
}

export function pauseSearchJob(jobId: string): void {
  const ctrl = activeControllers.get(jobId);
  if (ctrl) ctrl.paused = true;
}

export function cancelSearchJob(jobId: string): void {
  const ctrl = activeControllers.get(jobId);
  if (ctrl) ctrl.cancelled = true;
}

const DIRECT_CORS_OVERPASS_MIRRORS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

async function tryDirectBrowserOverpass(query: string): Promise<OverpassElement[] | null> {
  const body = new URLSearchParams({data: query}).toString();
  for (const endpoint of DIRECT_CORS_OVERPASS_MIRRORS) {
    try {
      const res = await safeFetchJson<{elements?: OverpassElement[]}>(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          Accept: '*/*',
        },
        body,
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) continue;
      if (res.data && Array.isArray(res.data.elements)) {
        return res.data.elements;
      }
    } catch {
      // Ignore CORS/network error and try next mirror
    }
  }
  return null;
}

async function fetchBatchWithBackoff(
  query: string,
  ctrl: {cancelled: boolean; paused: boolean}
): Promise<{elements: OverpassElement[]; fromCache: boolean}> {
  let delayMs = 1500;
  const maxAttempts = 2;
  let lastErrorMsg = 'OpenStreetMap server is temporarily unavailable';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (ctrl.cancelled || ctrl.paused) {
      throw new Error('JOB_INTERRUPTED');
    }

    const settings = await db.settings.get('default');
    if (settings) {
      await db.settings.update('default', {
        recordedOverpassRequests: (settings.recordedOverpassRequests ?? 0) + 1,
      });
    }

    const res = await safeFetchJson<{
      data?: {elements?: OverpassElement[]};
      error?: string;
    }>('/api/discovery/overpass', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({query}),
    });

    if (res.ok && res.data?.data) {
      return {
        elements: res.data.data.elements ?? [],
        fromCache: false,
      };
    }

    lastErrorMsg = res.data?.error || res.errorText || `Overpass API error (HTTP ${res.status})`;

    if (settings) {
      await db.settings.update('default', {
        failedOverpassRequests: (settings.failedOverpassRequests ?? 0) + 1,
        lastOverpassError: `HTTP ${res.status}`,
        ...(res.status === 429 ? {lastRateLimitAt: new Date().toISOString()} : {}),
      });
    }

    if (res.status === 429 || res.status === 504 || res.status >= 500) {
      const retryAfterSec = Number(res.headers.get('Retry-After') || '0');
      const waitMs = retryAfterSec > 0 ? Math.min(retryAfterSec * 1000, 8_000) : delayMs;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, waitMs));
        delayMs *= 2;
        continue;
      }
    }
  }

  // Fallback: query CORS-enabled Overpass mirrors directly from the user's device IP
  if (!ctrl.cancelled && !ctrl.paused) {
    const directElements = await tryDirectBrowserOverpass(query);
    if (directElements !== null) {
      return {elements: directElements, fromCache: false};
    }
  }

  throw new Error(lastErrorMsg);
}

async function fetchGoogleSearchGroundedLeads(params: {
  location: LocationRecord;
  radiusKm: number;
  categories: CategoryDefinition[];
  allCategories: CategoryDefinition[];
  retrievedAt: string;
}): Promise<{businesses: ParsedOsmBusiness[]; available: boolean; notices: string[]}> {
  const res = await safeFetchJson<{
    available: boolean;
    leads?: Array<{
      name: string;
      categoryName: string;
      address: string;
      phone: string;
      websiteUrl: string;
      sourceUrl: string;
      provider: string;
    }>;
    notices?: string[];
    error?: string;
  }>('/api/discovery/google-leads', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({
      locationName: params.location.name,
      city: params.location.city || 'Bengaluru',
      lat: params.location.lat,
      lng: params.location.lng,
      radiusKm: params.radiusKm,
      categories: params.categories.map((c) => c.name),
    }),
  });

  if (!res.ok || !res.data) {
    return {
      businesses: [],
      available: false,
      notices: [res.data?.error || res.errorText || 'Google Search discovery endpoint unreachable.'],
    };
  }

  const rawLeads = res.data.leads ?? [];
  const parsed: ParsedOsmBusiness[] = [];

  for (let idx = 0; idx < rawLeads.length; idx++) {
    const lead = rawLeads[idx];
    const cleanName = lead.name?.trim();
    if (!cleanName) continue;

    const normSlug = normalizeBusinessName(cleanName).replace(/\s+/g, '-').slice(0, 32) || String(idx);
    const bizId = `gsearch-${params.location.id}-${normSlug}-${idx}`;
    const sourceUrl =
      lead.sourceUrl && /^https?:\/\//i.test(lead.sourceUrl)
        ? lead.sourceUrl
        : `https://www.google.com/search?q=${encodeURIComponent(`${cleanName} ${params.location.name} ${params.location.city}`)}`;

    const providerLabel =
      lead.provider === 'Google Maps Places' ? 'Google Maps Places' : 'Google Search Grounding';

    const phones = buildPhoneRecords({
      businessId: bizId,
      rawFields: [lead.phone],
      source: providerLabel,
      sourceUrl,
      retrievedAt: params.retrievedAt,
      defaultStatus: 'Published',
    });

    const rawWebsite = (lead.websiteUrl || '').trim();
    const socialLinks: string[] = [];
    const directoryLinks: string[] = [];
    const parsedUrl = normalizeWebsiteUrl(rawWebsite);
    if (parsedUrl.valid && parsedUrl.normalizedUrl) {
      if (parsedUrl.classification === 'social') socialLinks.push(parsedUrl.normalizedUrl);
      else if (parsedUrl.classification === 'directory') directoryLinks.push(parsedUrl.normalizedUrl);
    }

    const websiteInfo = classifyInitialWebsiteFromOsm({
      rawWebsite,
      socialLinks,
      directoryLinks,
    });

    const matchedCat =
      params.categories.find((c) =>
        c.name.toLowerCase().includes((lead.categoryName || '').toLowerCase()) ||
        (lead.categoryName || '').toLowerCase().includes(c.name.toLowerCase().split(' ')[0])
      ) ?? params.categories[0];

    const qualificationStatus = determineQualificationStatus({
      name: cleanName,
      coordinateVerified: false,
      withinRadius: true,
      hasCategory: Boolean(matchedCat),
      phones,
      websiteStatus: websiteInfo.status,
      doNotContact: false,
    });

    const biz: BusinessRecord = {
      id: bizId,
      name: cleanName,
      normalizedName: normalizeBusinessName(cleanName),
      categoryIds: matchedCat ? [matchedCat.id] : [],
      categoryNames: matchedCat ? [matchedCat.name] : [lead.categoryName || 'Local Business'],
      primaryArea: params.location.name,
      searchLocationId: params.location.id,
      address: lead.address || `${params.location.name}, ${params.location.city || 'Bengaluru'}`,
      lat: null,
      lng: null,
      coordinateVerified: false,
      distanceKm: null,
      rawWebsiteField: rawWebsite || undefined,
      socialLinks,
      directoryLinks,
      websiteStatus: websiteInfo.status,
      officialWebsiteUrl: websiteInfo.officialWebsiteUrl,
      websiteDomain: websiteInfo.domain,
      websiteVerifiedAt: websiteInfo.status === 'Official Website Found' ? params.retrievedAt : null,
      qualificationStatus,
      leadScore: 0,
      leadPriority: 'Low',
      scoreBreakdown: [],
      recommendedServices: [],
      sourceSummary: providerLabel,
      primarySourceUrl: sourceUrl,
      lastCheckedAt: params.retrievedAt,
      createdAt: params.retrievedAt,
      updatedAt: params.retrievedAt,
      potentialDuplicateIds: [],
      duplicateReviewFlag: false,
      doNotContact: false,
    };

    const score = computeLeadScore({business: biz, phones});
    biz.leadScore = score.total;
    biz.leadPriority = score.priority;
    biz.scoreBreakdown = score.breakdown;
    biz.recommendedServices = recommendXmaxServices(biz, params.allCategories);

    parsed.push({
      business: biz,
      phones,
      source: {
        id: `src-${bizId}`,
        businessId: bizId,
        provider: providerLabel,
        externalId: bizId,
        sourceUrl,
        retrievedAt: params.retrievedAt,
      },
    });
  }

  return {
    businesses: parsed,
    available: res.data.available,
    notices: res.data.notices ?? [],
  };
}

async function persistParsedLeads(params: {
  items: ParsedOsmBusiness[];
  job: SearchJob;
  allCategories: CategoryDefinition[];
  existingBusinesses: BusinessRecord[];
  existingPhonesByBiz: Record<string, PhoneNumberRecord[]>;
  dncPhones: Set<string>;
  scoringWeights: any;
  nowIso: string;
  ctrl: {cancelled: boolean; paused: boolean};
}): Promise<number> {
  const {items, job, allCategories, existingBusinesses, existingPhonesByBiz, dncPhones, scoringWeights, nowIso, ctrl} =
    params;

  let persistedCount = 0;

  for (const item of items) {
    if (ctrl.cancelled || ctrl.paused) break;

    job.businessesProcessed += 1;

    // Enforce user phone / telecall filter BEFORE saving new leads
    const hasMobile = item.phones.some((p) => p.type === 'mobile');
    const hasAnyPhone = item.phones.length > 0;

    if (job.phoneFilter === 'Indian Mobile Number Only' && !hasMobile) {
      job.skippedWithoutMobile = (job.skippedWithoutMobile ?? 0) + 1;
      if (!hasAnyPhone) job.phoneNumbersMissing += 1;
      continue;
    }

    if (job.phoneFilter === 'Public Business Phone Available' && !hasAnyPhone) {
      job.phoneNumbersMissing += 1;
      continue;
    }

    const isDncPhone = item.phones.some((p) => dncPhones.has(p.normalizedPhone));
    if (isDncPhone) {
      item.business.doNotContact = true;
      item.business.qualificationStatus = 'Excluded';
    }

    const dupCheck = evaluateDuplicateCandidate({
      incoming: item.business,
      incomingPhones: item.phones,
      existingBusinesses,
      existingPhonesByBusinessId: existingPhonesByBiz,
    });

    if (dupCheck.action === 'merge' && dupCheck.matchedBusiness) {
      const target = dupCheck.matchedBusiness;
      job.duplicatesRemoved += 1;

      const mergedCatIds = Array.from(new Set([...target.categoryIds, ...item.business.categoryIds]));
      const mergedCatNames = Array.from(
        new Set([...target.categoryNames.filter((n) => n !== 'Local Business'), ...item.business.categoryNames])
      );
      target.categoryIds = mergedCatIds;
      target.categoryNames = mergedCatNames.length > 0 ? mergedCatNames : target.categoryNames;
      target.lastCheckedAt = nowIso;
      target.updatedAt = nowIso;
      if (!target.address && item.business.address) target.address = item.business.address;
      if (!target.email && item.business.email) target.email = item.business.email;
      if (!target.openingHours && item.business.openingHours) target.openingHours = item.business.openingHours;
      if (!target.coordinateVerified && item.business.coordinateVerified) {
        target.lat = item.business.lat;
        target.lng = item.business.lng;
        target.coordinateVerified = true;
        target.distanceKm = item.business.distanceKm;
      }
      if (
        target.websiteStatus === 'Verification Pending' &&
        item.business.websiteStatus !== 'Verification Pending'
      ) {
        target.websiteStatus = item.business.websiteStatus;
        target.officialWebsiteUrl = item.business.officialWebsiteUrl;
        target.websiteDomain = item.business.websiteDomain;
        target.websiteVerifiedAt = item.business.websiteVerifiedAt;
      }
      if (!target.sourceSummary.includes(item.business.sourceSummary)) {
        target.sourceSummary = `${target.sourceSummary}, ${item.business.sourceSummary}`;
      }
      target.recommendedServices = recommendXmaxServices(target, allCategories);

      const targetPhones = existingPhonesByBiz[target.id] ?? [];
      const existingSet = new Set(targetPhones.map((p) => p.normalizedPhone));
      for (const ph of item.phones) {
        if (!existingSet.has(ph.normalizedPhone)) {
          const newPh = {...ph, businessId: target.id};
          await db.phone_numbers.put(newPh);
          targetPhones.push(newPh);
          existingSet.add(ph.normalizedPhone);
        }
      }
      existingPhonesByBiz[target.id] = targetPhones;

      target.qualificationStatus = determineQualificationStatus({
        name: target.name,
        coordinateVerified: target.coordinateVerified,
        withinRadius: true,
        hasCategory: target.categoryIds.length > 0,
        phones: targetPhones,
        websiteStatus: target.websiteStatus,
        doNotContact: target.doNotContact,
      });
      const rescored = computeLeadScore({business: target, phones: targetPhones, weights: scoringWeights});
      target.leadScore = rescored.total;
      target.leadPriority = rescored.priority;
      target.scoreBreakdown = rescored.breakdown;

      await db.businesses.put(target);
      await db.sources.put({...item.source, businessId: target.id});
    } else {
      if (dupCheck.action === 'flag' && dupCheck.matchedBusiness) {
        item.business.duplicateReviewFlag = true;
        item.business.potentialDuplicateIds = [dupCheck.matchedBusiness.id];
        item.business.duplicateReason = dupCheck.reason;
      }

      const score = computeLeadScore({
        business: item.business,
        phones: item.phones,
        weights: scoringWeights,
      });
      item.business.leadScore = score.total;
      item.business.leadPriority = score.priority;
      item.business.scoreBreakdown = score.breakdown;

      await db.businesses.put(item.business);
      await db.sources.put(item.source);
      if (item.phones.length > 0) {
        await db.phone_numbers.bulkPut(item.phones);
      }

      const existingCrm = await db.crm_records.get(item.business.id);
      if (!existingCrm) {
        await db.crm_records.put({
          businessId: item.business.id,
          stage:
            item.business.doNotContact
              ? 'Do Not Contact'
              : item.business.websiteStatus === 'Verification Pending'
              ? 'Verification Pending'
              : item.business.qualificationStatus === 'Qualified'
              ? 'Qualified'
              : 'New',
          notes: '',
          estimatedValueInr: null,
          serviceRequirements: item.business.recommendedServices,
          nextFollowUpAt: null,
          lastContactedAt: null,
          updatedAt: nowIso,
        });
      }

      existingBusinesses.push(item.business);
      existingPhonesByBiz[item.business.id] = item.phones;
      job.businessesDiscovered += 1;
      persistedCount += 1;

      if (item.phones.length > 0) job.phoneNumbersFound += 1;
      else job.phoneNumbersMissing += 1;

      if (item.business.websiteStatus === 'Official Website Found') job.officialWebsitesFound += 1;
      else if (item.business.websiteStatus === 'No Official Website Found') job.noOfficialWebsiteFound += 1;
      else if (item.business.websiteStatus === 'Verification Pending') job.verificationPending += 1;

      if (item.business.qualificationStatus === 'Qualified') job.qualifiedLeads += 1;
    }
  }

  return persistedCount;
}

export async function runSearchJob(
  jobId: string,
  onProgress?: (job: SearchJob) => void
): Promise<SearchJob> {
  const job = await db.search_jobs.get(jobId);
  if (!job) throw new Error('Search job not found.');

  const location = await db.locations.get(job.locationId);
  if (!location) throw new Error('Target location record not found.');

  const allCategories = await db.categories.toArray();
  const selectedCats = allCategories.filter((c) => job.categoryIds.includes(c.id));
  const batches = await db.search_batches.where('jobId').equals(jobId).sortBy('batchIndex');
  const settings = await db.settings.get('default');
  const dncList = await db.do_not_contact.toArray();
  const dncPhones = new Set(
    dncList.map((d) => d.normalizedPhone).filter((p): p is string => Boolean(p))
  );

  const ctrl = {cancelled: false, paused: false};
  activeControllers.set(jobId, ctrl);

  job.status = 'running';
  job.errorMessage = undefined;
  job.updatedAt = new Date().toISOString();
  await db.search_jobs.put({...job});
  onProgress?.({...job});

  const existingBusinesses = await db.businesses.toArray();
  const allPhones = await db.phone_numbers.toArray();
  const existingPhonesByBiz: Record<string, PhoneNumberRecord[]> = {};
  for (const p of allPhones) {
    if (!existingPhonesByBiz[p.businessId]) existingPhonesByBiz[p.businessId] = [];
    existingPhonesByBiz[p.businessId].push(p);
  }

  let anyGoogleSucceeded = false;
  const googleNotices: string[] = [];

  try {
    // Stage 1: Google Maps Places API (New) + Google Search Grounding (unless OSM-only)
    if (job.sourceMode !== 'osm' && !ctrl.cancelled && !ctrl.paused) {
      const nowIso = new Date().toISOString();
      const [placesRes, searchRes] = await Promise.all([
        searchGoogleMapsPlaces({
          location,
          radiusKm: job.radiusKm,
          categories: selectedCats,
          allCategories,
          retrievedAt: nowIso,
        }),
        fetchGoogleSearchGroundedLeads({
          location,
          radiusKm: job.radiusKm,
          categories: selectedCats,
          allCategories,
          retrievedAt: nowIso,
        }),
      ]);

      if (placesRes.available) anyGoogleSucceeded = true;
      else if (placesRes.error) googleNotices.push(placesRes.error);

      if (searchRes.available) anyGoogleSucceeded = true;
      else if (searchRes.notices.length > 0) googleNotices.push(...searchRes.notices);

      const googleItems = [...placesRes.businesses, ...searchRes.businesses];
      if (googleItems.length > 0) {
        await persistParsedLeads({
          items: googleItems,
          job,
          allCategories,
          existingBusinesses,
          existingPhonesByBiz,
          dncPhones,
          scoringWeights: settings?.scoringWeights,
          nowIso,
          ctrl,
        });
        job.updatedAt = new Date().toISOString();
        await db.search_jobs.put({...job});
        onProgress?.({...job});
      }
    }

    // Stage 2: OpenStreetMap Overpass batches (unless Google-only)
    if (job.sourceMode !== 'google') {
      for (const batch of batches) {
        if (ctrl.cancelled) {
          job.status = 'cancelled';
          job.updatedAt = new Date().toISOString();
          await db.search_jobs.put({...job});
          onProgress?.({...job});
          return job;
        }
        if (ctrl.paused) {
          job.status = 'paused';
          job.updatedAt = new Date().toISOString();
          await db.search_jobs.put({...job});
          onProgress?.({...job});
          return job;
        }

        if (batch.status === 'completed') continue;

        if (
          typeof job.targetQualifiedCount === 'number' &&
          job.qualifiedLeads >= job.targetQualifiedCount
        ) {
          break;
        }

        batch.status = 'running';
        batch.attempts += 1;
        await db.search_batches.put({...batch});

        const batchCats = allCategories.filter((c) => batch.categoryIds.includes(c.id));
        const {query} = buildOverpassQlQuery({
          lat: job.lat,
          lng: job.lng,
          radiusMeters: Math.round(job.radiusKm * 1000),
          categories: batchCats,
        });

        const cacheKey = `${job.lat.toFixed(4)}:${job.lng.toFixed(4)}:${job.radiusKm}:${batch.categoryIds.slice().sort().join(',')}`;
        const cached = await db.search_cache.get(cacheKey);
        const nowIso = new Date().toISOString();
        let elements: OverpassElement[] = [];

        try {
          if (cached && cached.expiresAt > nowIso) {
            elements = JSON.parse(cached.elementsJson) as OverpassElement[];
          } else {
            const res = await fetchBatchWithBackoff(query, ctrl);
            elements = res.elements;
            await db.search_cache.put({
              key: cacheKey,
              locationKey: job.locationId,
              radiusKm: job.radiusKm,
              categorySignature: batch.categoryIds.join(','),
              elementsJson: JSON.stringify(elements),
              cachedAt: nowIso,
              expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
            });
          }
        } catch (err) {
          if (err instanceof Error && err.message === 'JOB_INTERRUPTED') {
            batch.status = ctrl.paused ? 'paused' : 'pending';
            await db.search_batches.put({...batch});
            job.status = ctrl.paused ? 'paused' : 'cancelled';
            job.updatedAt = new Date().toISOString();
            await db.search_jobs.put({...job});
            onProgress?.({...job});
            return job;
          }

          batch.status = 'failed';
          batch.error = err instanceof Error ? err.message : 'Batch failed';
          await db.search_batches.put({...batch});
          job.failedRequests += 1;
          job.updatedAt = new Date().toISOString();
          await db.search_jobs.put({...job});
          onProgress?.({...job});
          continue;
        }

        const {parsed} = parseOverpassElements({
          elements,
          location,
          radiusKm: job.radiusKm,
          selectedCategories: batchCats,
          allCategories,
          retrievedAt: nowIso,
        });

        const savedCount = await persistParsedLeads({
          items: parsed,
          job,
          allCategories,
          existingBusinesses,
          existingPhonesByBiz,
          dncPhones,
          scoringWeights: settings?.scoringWeights,
          nowIso,
          ctrl,
        });

        batch.status = 'completed';
        batch.discoveredCount = savedCount;
        batch.completedAt = new Date().toISOString();
        await db.search_batches.put({...batch});

        job.completedCategories = Math.min(job.totalCategories, job.completedCategories + batchCats.length);
        job.updatedAt = new Date().toISOString();
        await db.search_jobs.put({...job});
        onProgress?.({...job});

        const pauseMs = settings?.overpassRequestDelayMs ?? 1200;
        await new Promise((r) => setTimeout(r, pauseMs));
      }
    } else {
      job.completedCategories = job.totalCategories;
    }

    const refreshedBatches = await db.search_batches.where('jobId').equals(jobId).toArray();
    const failedCount = refreshedBatches.filter((b) => b.status === 'failed').length;
    const completedBatchCount = refreshedBatches.filter((b) => b.status === 'completed').length;
    job.failedRequests = failedCount;

    const noSourceSucceeded =
      !anyGoogleSucceeded && completedBatchCount === 0 && (failedCount > 0 || googleNotices.length > 0);

    if (noSourceSucceeded) {
      job.status = 'failed';
      job.errorMessage =
        refreshedBatches.find((b) => b.error)?.error ||
        googleNotices[0] ||
        'All discovery sources failed to respond.';
    } else {
      job.status = 'completed';
      job.errorMessage = undefined;
    }

    job.completedAt = new Date().toISOString();
    job.updatedAt = job.completedAt;
    await db.search_jobs.put({...job});
    onProgress?.({...job});

    await logActivity(
      'search',
      `Completed search in ${job.locationName} (${job.radiusKm} km): ${job.businessesDiscovered} lead(s) saved, ${job.skippedWithoutMobile ?? 0} skipped without mobile, ${job.duplicatesRemoved} duplicates merged.`
    );

    return job;
  } finally {
    activeControllers.delete(jobId);
  }
}

export async function retryFailedBatches(
  jobId: string,
  onProgress?: (job: SearchJob) => void
): Promise<SearchJob> {
  const batches = await db.search_batches.where('jobId').equals(jobId).toArray();
  for (const b of batches) {
    if (b.status === 'failed') {
      b.status = 'pending';
      b.error = undefined;
      await db.search_batches.put(b);
    }
  }
  await db.search_jobs.update(jobId, {
    failedRequests: 0,
    errorMessage: undefined,
    status: 'queued',
    updatedAt: new Date().toISOString(),
  });
  return runSearchJob(jobId, onProgress);
}

export async function createManualBusinessEntry(input: {
  name: string;
  area: string;
  locationId: string;
  address: string;
  phoneRaw: string;
  websiteRaw: string;
  categoryIds: string[];
  lat: number | null;
  lng: number | null;
  sourceLabel?: string;
}): Promise<BusinessRecord> {
  const now = new Date().toISOString();
  const id = `man-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const allCategories = await db.categories.toArray();
  const matchedCats = allCategories.filter((c) => input.categoryIds.includes(c.id));
  const phones = buildPhoneRecords({
    businessId: id,
    rawFields: [input.phoneRaw],
    source: input.sourceLabel || 'Manual Entry',
    sourceUrl: 'local://manual-entry',
    retrievedAt: now,
    defaultStatus: 'Manually confirmed',
  });

  const websiteTrimmed = input.websiteRaw.trim();
  const hasCoord = isValidLatLng(input.lat, input.lng);

  const biz: BusinessRecord = {
    id,
    name: input.name.trim(),
    normalizedName: normalizeBusinessName(input.name),
    categoryIds: matchedCats.map((c) => c.id),
    categoryNames: matchedCats.length > 0 ? matchedCats.map((c) => c.name) : ['Local Business'],
    primaryArea: input.area.trim() || 'Bengaluru',
    searchLocationId: input.locationId,
    address: input.address.trim(),
    lat: hasCoord ? input.lat : null,
    lng: hasCoord ? input.lng : null,
    coordinateVerified: hasCoord,
    distanceKm: null,
    rawWebsiteField: websiteTrimmed || undefined,
    socialLinks: [],
    directoryLinks: [],
    websiteStatus: websiteTrimmed ? 'Official Website Found' : 'Verification Pending',
    officialWebsiteUrl: websiteTrimmed || null,
    websiteDomain: null,
    websiteVerifiedAt: websiteTrimmed ? now : null,
    qualificationStatus: determineQualificationStatus({
      name: input.name,
      coordinateVerified: hasCoord,
      withinRadius: true,
      hasCategory: matchedCats.length > 0,
      phones,
      websiteStatus: websiteTrimmed ? 'Official Website Found' : 'Verification Pending',
      doNotContact: false,
    }),
    leadScore: 0,
    leadPriority: 'Low',
    scoreBreakdown: [],
    recommendedServices: [],
    sourceSummary: input.sourceLabel || 'Manual Entry',
    primarySourceUrl: 'local://manual-entry',
    lastCheckedAt: now,
    createdAt: now,
    updatedAt: now,
    potentialDuplicateIds: [],
    duplicateReviewFlag: false,
    doNotContact: false,
  };

  const settings = await db.settings.get('default');
  const score = computeLeadScore({business: biz, phones, weights: settings?.scoringWeights});
  biz.leadScore = score.total;
  biz.leadPriority = score.priority;
  biz.scoreBreakdown = score.breakdown;
  biz.recommendedServices = recommendXmaxServices(biz, allCategories);

  await db.businesses.put(biz);
  if (phones.length > 0) await db.phone_numbers.bulkPut(phones);
  await db.sources.put({
    id: `src-${id}`,
    businessId: id,
    provider: 'Manual Entry',
    externalId: id,
    sourceUrl: 'local://manual-entry',
    retrievedAt: now,
  });
  await db.crm_records.put({
    businessId: id,
    stage: 'New',
    notes: '',
    estimatedValueInr: null,
    serviceRequirements: biz.recommendedServices,
    nextFollowUpAt: null,
    lastContactedAt: null,
    updatedAt: now,
  });

  await logActivity('import', `Added business manually: ${biz.name}`);
  return biz;
}
