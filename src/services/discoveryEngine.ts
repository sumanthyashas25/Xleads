import {db, logActivity} from '../db/database';
import {
  BusinessRecord,
  CategoryDefinition,
  LocationRecord,
  PhoneNumberRecord,
  RadiusKm,
  SearchJob,
} from '../types/leads';
import {evaluateDuplicateCandidate, normalizeBusinessName} from '../utils/dedupe';
import {isValidLatLng} from '../utils/geo';
import {safeFetchJson} from '../utils/http';
import {
  geocodeLocationViaPlacesSdk,
  ParsedDiscoveredBusiness,
  searchGoogleMapsPlaces,
} from './googlePlacesDiscovery';
import {buildPhoneRecords} from '../utils/phone';
import {computeLeadScore, determineQualificationStatus, recommendXmaxServices} from '../utils/scoring';
import {classifyInitialWebsiteFromSource, normalizeWebsiteUrl} from '../utils/website';

const activeControllers = new Map<string, {cancelled: boolean; paused: boolean}>();

export async function geocodeLocationQuery(query: string): Promise<LocationRecord[]> {
  const clean = query.trim();
  if (!clean) return [];

  const settings = await db.settings.get('default');
  if (settings) {
    await db.settings.update('default', {
      recordedGeocodingRequests: (settings.recordedGeocodingRequests ?? 0) + 1,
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
    quotaExceeded?: boolean;
    fallbackAvailable?: boolean;
    error?: string;
  }>('/api/discovery/geocode', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({query: clean}),
  });

  if (res.status === 429 || res.data?.quotaExceeded) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
    if (settings) {
      await db.settings.update('default', {
        failedGeocodingRequests: (settings.failedGeocodingRequests ?? 0) + 1,
      });
    }
    throw new Error(res.data?.error || 'Google Maps Geocoding quota reached.');
  }

  let locations: LocationRecord[] = [];

  if (res.ok && res.data?.results) {
    const now = new Date().toISOString();
    locations = res.data.results.map((r) => ({
      id: `loc-gmaps-${r.placeId}`,
      name: r.displayName.split(',')[0].trim() || clean,
      areaGroup: r.city ? `${r.city}, ${r.state || 'India'}` : r.state || 'India',
      city: r.city || clean,
      state: r.state || 'India',
      country: 'India',
      lat: isValidLatLng(r.lat, r.lng) ? r.lat : null,
      lng: isValidLatLng(r.lat, r.lng) ? r.lng : null,
      coordinateVerified: isValidLatLng(r.lat, r.lng),
      source: 'google_geocoding',
      cachedAt: now,
    }));
  } else {
    // Fallback to Google Maps Places JS SDK when server Geocoding REST is restricted
    locations = await geocodeLocationViaPlacesSdk(clean);
    if (locations.length === 0) {
      if (settings) {
        await db.settings.update('default', {
          failedGeocodingRequests: (settings.failedGeocodingRequests ?? 0) + 1,
        });
      }
      throw new Error(res.data?.error || res.errorText || `Geocoding failed (HTTP ${res.status})`);
    }
  }

  if (locations.length > 0) {
    await db.locations.bulkPut(locations);
    await logActivity('search', `Resolved coordinates for "${clean}" via Google Maps.`);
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
  sourceMode?: 'all' | 'places' | 'search';
}): Promise<SearchJob> {
  if (!params.location.coordinateVerified || params.location.lat === null || params.location.lng === null) {
    throw new Error('Selected location has unverified coordinates. Resolve or pin coordinates on the map first.');
  }
  if (params.categories.length === 0) {
    throw new Error('Select at least one business category.');
  }

  const sourceMode = params.sourceMode ?? 'all';
  const now = new Date().toISOString();
  const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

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
    groundingUrls: [],
    status: 'queued',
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
    createdAt: now,
    updatedAt: now,
  };

  await db.search_jobs.put(job);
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

async function fetchGoogleSearchGroundedLeads(params: {
  location: LocationRecord;
  radiusKm: number;
  categories: CategoryDefinition[];
  allCategories: CategoryDefinition[];
  retrievedAt: string;
}): Promise<{
  businesses: ParsedDiscoveredBusiness[];
  available: boolean;
  groundingUrls: Array<{title: string; uri: string; provider?: string}>;
  notices: string[];
}> {
  const settings = await db.settings.get('default');
  if (settings) {
    await db.settings.update('default', {
      recordedGeminiRequests: (settings.recordedGeminiRequests ?? 0) + 1,
    });
  }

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
    groundingUrls?: Array<{title: string; uri: string; provider?: string}>;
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

  if (res.status === 429) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
  }

  if (!res.ok || !res.data) {
    if (settings) {
      await db.settings.update('default', {
        failedGeminiRequests: (settings.failedGeminiRequests ?? 0) + 1,
      });
    }
    return {
      businesses: [],
      available: false,
      groundingUrls: [],
      notices: [res.data?.error || res.errorText || 'Google Search discovery endpoint unreachable.'],
    };
  }

  if (!res.data.available && settings) {
    await db.settings.update('default', {
      failedGeminiRequests: (settings.failedGeminiRequests ?? 0) + 1,
    });
  }

  const rawLeads = res.data.leads ?? [];
  const parsed: ParsedDiscoveredBusiness[] = [];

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

    const websiteInfo = classifyInitialWebsiteFromSource({
      rawWebsite,
      socialLinks,
      directoryLinks,
    });

    const matchedCat =
      params.categories.find(
        (c) =>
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
    groundingUrls: res.data.groundingUrls ?? [],
    notices: res.data.notices ?? [],
  };
}

async function persistParsedLeads(params: {
  items: ParsedDiscoveredBusiness[];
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
    if (
      job.targetQualifiedCount !== 'max' &&
      job.businessesDiscovered >= job.targetQualifiedCount
    ) {
      break;
    }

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
      if (!target.googlePlaceId && item.business.googlePlaceId) {
        target.googlePlaceId = item.business.googlePlaceId;
      }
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
  const sourceMode = job.sourceMode ?? 'all';

  try {
    if (!ctrl.cancelled && !ctrl.paused) {
      const nowIso = new Date().toISOString();
      const shouldRunPlaces = sourceMode === 'all' || sourceMode === 'places';
      const shouldRunSearch = sourceMode === 'all' || sourceMode === 'search';

      const [placesRes, searchRes] = await Promise.all([
        shouldRunPlaces
          ? searchGoogleMapsPlaces({
              location,
              radiusKm: job.radiusKm,
              categories: selectedCats,
              allCategories,
              retrievedAt: nowIso,
            })
          : Promise.resolve({businesses: [], available: false, requestsMade: 0, failedRequests: 0, error: undefined as string | undefined}),
        shouldRunSearch
          ? fetchGoogleSearchGroundedLeads({
              location,
              radiusKm: job.radiusKm,
              categories: selectedCats,
              allCategories,
              retrievedAt: nowIso,
            })
          : Promise.resolve({businesses: [], available: false, groundingUrls: [], notices: []}),
      ]);

      if (shouldRunPlaces && settings && placesRes.requestsMade > 0) {
        await db.settings.update('default', {
          recordedGoogleMapsRequests:
            (settings.recordedGoogleMapsRequests ?? 0) + placesRes.requestsMade,
          failedGoogleMapsRequests:
            (settings.failedGoogleMapsRequests ?? 0) + placesRes.failedRequests,
        });
      }

      if (placesRes.available) anyGoogleSucceeded = true;
      else if (shouldRunPlaces && placesRes.error) googleNotices.push(placesRes.error);

      if (searchRes.available) anyGoogleSucceeded = true;
      else if (shouldRunSearch && searchRes.notices.length > 0) googleNotices.push(...searchRes.notices);

      if (searchRes.groundingUrls.length > 0) {
        job.groundingUrls = searchRes.groundingUrls;
      }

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
      }
    }

    job.completedCategories = job.totalCategories;
    job.status = anyGoogleSucceeded ? 'completed' : 'failed';
    job.failedRequests = anyGoogleSucceeded ? 0 : 1;
    job.errorMessage = anyGoogleSucceeded
      ? undefined
      : googleNotices[0] || 'Google Maps & Search discovery failed to return results.';
    job.completedAt = new Date().toISOString();
    job.updatedAt = job.completedAt;
    await db.search_jobs.put({...job});
    onProgress?.({...job});

    await logActivity(
      'search',
      `Completed Google Maps & Search discovery in ${job.locationName} (${job.radiusKm} km): ${job.businessesDiscovered} lead(s) saved.`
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
