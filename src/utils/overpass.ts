import {matchCategoryIdsFromOsmTags} from '../data/categories';
import {
  BusinessRecord,
  CategoryDefinition,
  LocationRecord,
  PhoneNumberRecord,
  SourceRecord,
} from '../types/leads';
import {normalizeBusinessName} from './dedupe';
import {isWithinRadiusKm} from './geo';
import {buildPhoneRecords} from './phone';
import {computeLeadScore, determineQualificationStatus, recommendXmaxServices} from './scoring';
import {classifyInitialWebsiteFromOsm, normalizeWebsiteUrl} from './website';

export interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: {lat: number; lon: number};
  tags?: Record<string, string>;
}

export interface OverpassResponse {
  version?: number;
  generator?: string;
  elements: OverpassElement[];
}

export function buildOverpassQlQuery(params: {
  lat: number;
  lng: number;
  radiusMeters: number;
  categories: CategoryDefinition[];
  timeoutSeconds?: number;
}): {query: string; searchableCategories: CategoryDefinition[]; skippedManualCategories: CategoryDefinition[]} {
  const timeout = params.timeoutSeconds ?? 15;
  const searchableCategories = params.categories.filter(
    (c) => !c.manualDiscoveryOnly && c.osmFilters.length > 0
  );
  const skippedManualCategories = params.categories.filter(
    (c) => c.manualDiscoveryOnly || c.osmFilters.length === 0
  );

  // Deduplicate identical OSM tag filters across multiple selected categories
  const filterClauses = new Set<string>();
  const r = Math.round(params.radiusMeters);
  const latStr = params.lat.toFixed(6);
  const lngStr = params.lng.toFixed(6);

  for (const cat of searchableCategories) {
    for (const f of cat.osmFilters) {
      if (!f.key) continue;
      if (!f.value) {
        filterClauses.add(`nwr["${f.key}"](around:${r},${latStr},${lngStr});`);
      } else if (Array.isArray(f.value)) {
        const regex = f.value.join('|');
        filterClauses.add(`nwr["${f.key}"~"^(${regex})$"](around:${r},${latStr},${lngStr});`);
      } else {
        filterClauses.add(`nwr["${f.key}"="${f.value}"](around:${r},${latStr},${lngStr});`);
      }
    }
  }

  const unionBody = Array.from(filterClauses).join('\n  ');
  const query = `[out:json][timeout:${timeout}];\n(\n  ${unionBody}\n);\nout center tags;`;
  return {query, searchableCategories, skippedManualCategories};
}

function buildOsmAddress(tags: Record<string, string>): string {
  const parts = [
    tags['addr:housename'],
    tags['addr:housenumber'],
    tags['addr:street'],
    tags['addr:suburb'] || tags['addr:neighbourhood'] || tags['addr:quarter'],
    tags['addr:city'] || tags['addr:town'] || tags['addr:village'],
    tags['addr:postcode'],
  ].filter((x): x is string => Boolean(x && x.trim()));

  if (parts.length > 0) return parts.join(', ');
  if (tags['addr:full']) return tags['addr:full'].trim();
  return '';
}

export interface ParsedOsmBusiness {
  business: BusinessRecord;
  phones: PhoneNumberRecord[];
  source: SourceRecord;
}

export function parseOverpassElements(params: {
  elements: OverpassElement[];
  location: LocationRecord;
  radiusKm: number;
  selectedCategories: CategoryDefinition[];
  allCategories: CategoryDefinition[];
  retrievedAt?: string;
}): {
  parsed: ParsedOsmBusiness[];
  outOfRadiusCount: number;
  unnamedCount: number;
} {
  const retrievedAt = params.retrievedAt ?? new Date().toISOString();
  const parsed: ParsedOsmBusiness[] = [];
  let outOfRadiusCount = 0;
  let unnamedCount = 0;

  if (params.location.lat === null || params.location.lng === null) {
    return {parsed: [], outOfRadiusCount: 0, unnamedCount: 0};
  }

  for (const el of params.elements) {
    const tags = el.tags ?? {};
    const rawName = tags.name || tags['name:en'] || tags.brand || '';
    const name = rawName.trim();
    if (!name) {
      unnamedCount++;
      continue;
    }

    const lat = el.lat ?? el.center?.lat ?? null;
    const lng = el.lon ?? el.center?.lon ?? null;

    const radiusCheck = isWithinRadiusKm(
      params.location.lat,
      params.location.lng,
      lat,
      lng,
      params.radiusKm
    );

    if (!radiusCheck.within) {
      outOfRadiusCount++;
      continue;
    }

    const matchedCats = matchCategoryIdsFromOsmTags(tags, params.selectedCategories);
    const categoryIds = matchedCats.map((c) => c.id);
    const categoryNames = matchedCats.map((c) => c.name);
    if (categoryIds.length === 0 && params.selectedCategories.length > 0) {
      // Fallback match against entire registry if broad tag hit occurred
      const fallbackCats = matchCategoryIdsFromOsmTags(tags, params.allCategories);
      for (const fc of fallbackCats) {
        categoryIds.push(fc.id);
        categoryNames.push(fc.name);
      }
    }

    const osmIdStr = `${el.type}-${el.id}`;
    const businessId = `osm-${osmIdStr}`;
    const sourceUrl = `https://www.openstreetmap.org/${el.type}/${el.id}`;

    const phones = buildPhoneRecords({
      businessId,
      rawFields: [
        tags.phone,
        tags['contact:phone'],
        tags['contact:mobile'],
        tags.mobile,
        tags['phone:mobile'],
      ],
      source: 'OpenStreetMap',
      sourceUrl,
      retrievedAt,
      defaultStatus: 'Published',
    });

    const rawWebsite = tags.website || tags['contact:website'] || tags.url || '';
    const socialCandidates = [
      tags['contact:instagram'],
      tags.instagram,
      tags['contact:facebook'],
      tags.facebook,
      tags['contact:youtube'],
      tags['contact:linkedin'],
    ].filter((v): v is string => Boolean(v && v.trim()));

    const socialLinks: string[] = [];
    const directoryLinks: string[] = [];

    const parsedPrimaryUrl = normalizeWebsiteUrl(rawWebsite);
    if (parsedPrimaryUrl.valid && parsedPrimaryUrl.normalizedUrl) {
      if (parsedPrimaryUrl.classification === 'social') {
        socialLinks.push(parsedPrimaryUrl.normalizedUrl);
      } else if (parsedPrimaryUrl.classification === 'directory') {
        directoryLinks.push(parsedPrimaryUrl.normalizedUrl);
      }
    }

    for (const s of socialCandidates) {
      const p = normalizeWebsiteUrl(s);
      if (p.valid && p.normalizedUrl && !socialLinks.includes(p.normalizedUrl)) {
        socialLinks.push(p.normalizedUrl);
      }
    }

    const websiteInfo = classifyInitialWebsiteFromOsm({
      rawWebsite,
      socialLinks,
      directoryLinks,
    });

    const address = buildOsmAddress(tags);
    const email = tags.email || tags['contact:email'] || undefined;
    const openingHours = tags.opening_hours || undefined;

    const qualificationStatus = determineQualificationStatus({
      name,
      coordinateVerified: true,
      withinRadius: true,
      hasCategory: categoryIds.length > 0,
      phones,
      websiteStatus: websiteInfo.status,
      doNotContact: false,
    });

    const baseBusiness: BusinessRecord = {
      id: businessId,
      name,
      normalizedName: normalizeBusinessName(name),
      categoryIds,
      categoryNames: categoryNames.length > 0 ? categoryNames : ['Local Business'],
      primaryArea: params.location.name,
      searchLocationId: params.location.id,
      address,
      lat,
      lng,
      coordinateVerified: true,
      distanceKm: radiusCheck.distanceKm,
      osmEntityType: el.type,
      osmEntityId: String(el.id),
      email,
      openingHours,
      rawWebsiteField: rawWebsite || undefined,
      socialLinks,
      directoryLinks,
      websiteStatus: websiteInfo.status,
      officialWebsiteUrl: websiteInfo.officialWebsiteUrl,
      websiteDomain: websiteInfo.domain,
      websiteVerifiedAt:
        websiteInfo.status === 'Official Website Found' ? retrievedAt : null,
      qualificationStatus,
      leadScore: 0,
      leadPriority: 'Low',
      scoreBreakdown: [],
      recommendedServices: [],
      sourceSummary: 'OpenStreetMap / Overpass',
      primarySourceUrl: sourceUrl,
      lastCheckedAt: retrievedAt,
      createdAt: retrievedAt,
      updatedAt: retrievedAt,
      potentialDuplicateIds: [],
      duplicateReviewFlag: false,
      doNotContact: false,
    };

    const score = computeLeadScore({business: baseBusiness, phones});
    baseBusiness.leadScore = score.total;
    baseBusiness.leadPriority = score.priority;
    baseBusiness.scoreBreakdown = score.breakdown;
    baseBusiness.recommendedServices = recommendXmaxServices(baseBusiness, params.allCategories);

    parsed.push({
      business: baseBusiness,
      phones,
      source: {
        id: `src-${businessId}`,
        businessId,
        provider: 'OpenStreetMap / Overpass',
        externalId: osmIdStr,
        sourceUrl,
        retrievedAt,
        rawTags: tags,
      },
    });
  }

  return {parsed, outOfRadiusCount, unnamedCount};
}
