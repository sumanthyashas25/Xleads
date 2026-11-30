import {
  BusinessRecord,
  CategoryDefinition,
  LeadPriority,
  LocationRecord,
  PhoneNumberRecord,
  SourceRecord,
} from '../types/leads';
import {normalizeBusinessName} from '../utils/dedupe';
import {isValidLatLng, isWithinRadiusKm} from '../utils/geo';
import {buildPhoneRecords} from '../utils/phone';
import {computeLeadScore, determineQualificationStatus, recommendXmaxServices} from '../utils/scoring';
import {classifyInitialWebsiteFromSource, normalizeWebsiteUrl} from '../utils/website';

export interface ParsedDiscoveredBusiness {
  business: BusinessRecord;
  phones: PhoneNumberRecord[];
  source: {
    id: string;
    businessId: string;
    provider: SourceRecord['provider'];
    externalId: string;
    sourceUrl: string;
    retrievedAt: string;
  };
}

const ENV_GOOGLE_MAPS_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';
let cachedRuntimeMapsKey = ENV_GOOGLE_MAPS_KEY;
let runtimeKeyPromise: Promise<string> | null = null;
let googlePlacesLoadPromise: Promise<any> | null = null;

export function getCachedGoogleMapsClientKey(): string {
  return cachedRuntimeMapsKey;
}

export async function resolveGoogleMapsClientKey(): Promise<string> {
  if (cachedRuntimeMapsKey && cachedRuntimeMapsKey.length > 8) {
    return cachedRuntimeMapsKey;
  }
  if (typeof window === 'undefined') return '';
  if (!runtimeKeyPromise) {
    runtimeKeyPromise = fetch('/api/config/maps')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: {apiKey?: string} | null) => {
        const key = typeof data?.apiKey === 'string' ? data.apiKey.trim() : '';
        if (key.length > 8) cachedRuntimeMapsKey = key;
        return cachedRuntimeMapsKey;
      })
      .catch(() => '');
  }
  return runtimeKeyPromise;
}

export function hasGoogleMapsClientKey(): boolean {
  return Boolean(cachedRuntimeMapsKey && cachedRuntimeMapsKey.length > 8);
}

function checkQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('QuotaExceededError') ||
    msg.includes('OverQuotaMapError') ||
    msg.includes('429')
  ) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
    return true;
  }
  return false;
}

/**
 * Loads the Google Maps JS SDK and imports the modern Places API (New) `places` library.
 * Uses the official SDK loader pattern to comply with CORS & avoid deprecated `PlacesService`.
 */
export async function loadGooglePlacesLibrary(): Promise<any | null> {
  const apiKey = await resolveGoogleMapsClientKey();
  if (!apiKey) return null;
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  if (googlePlacesLoadPromise) return googlePlacesLoadPromise;

  googlePlacesLoadPromise = (async () => {
    try {
      const w = window as any;
      if (!w.google?.maps?.importLibrary) {
        await new Promise<void>((resolve, reject) => {
          const existing = document.querySelector<HTMLScriptElement>(
            'script[data-xmax-gmaps-sdk="true"]'
          );
          if (existing) {
            existing.addEventListener('load', () => resolve(), {once: true});
            existing.addEventListener('error', () => reject(new Error('Google Maps JS SDK failed to load')), {
              once: true,
            });
            return;
          }

          const script = document.createElement('script');
          script.dataset.xmaxGmapsSdk = 'true';
          script.async = true;
          script.defer = true;
          script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
            apiKey
          )}&v=weekly&libraries=places,marker,maps&language=en&region=IN`;
          script.onload = () => resolve();
          script.onerror = () => reject(new Error('Google Maps JS SDK failed to load'));
          document.head.appendChild(script);
        });
      }

      const placesLib = await (window as any).google.maps.importLibrary('places');
      return placesLib?.Place ? placesLib : null;
    } catch (err) {
      checkQuotaError(err);
      googlePlacesLoadPromise = null;
      return null;
    }
  })();

  return googlePlacesLoadPromise;
}

/**
 * Fallback client-side location resolution via Places API (New) `Place.searchByText`
 * when server-side Geocoding REST is unavailable or key is HTTP-referrer restricted.
 */
export async function geocodeLocationViaPlacesSdk(query: string): Promise<LocationRecord[]> {
  const placesLib = await loadGooglePlacesLibrary();
  if (!placesLib?.Place?.searchByText) return [];

  try {
    const response = await placesLib.Place.searchByText({
      textQuery: `${query.trim()}, India`,
      fields: ['id', 'displayName', 'formattedAddress', 'location'],
      region: 'in',
      language: 'en',
      maxResultCount: 5,
    });
    const places: any[] = response?.places ?? [];
    const now = new Date().toISOString();

    return places
      .map((place) => {
        const loc = place.location;
        const lat = typeof loc?.lat === 'function' ? loc.lat() : typeof loc?.lat === 'number' ? loc.lat : NaN;
        const lng = typeof loc?.lng === 'function' ? loc.lng() : typeof loc?.lng === 'number' ? loc.lng : NaN;
        const formatted = String(place.formattedAddress || place.displayName || query);
        const parts = formatted.split(',').map((p) => p.trim()).filter(Boolean);
        return {
          id: `loc-gmaps-${String(place.id || Date.now())}`,
          name: String(place.displayName || parts[0] || query).trim(),
          areaGroup: parts.slice(1, 3).join(', ') || 'India',
          city: parts.length >= 2 ? parts[parts.length - 3] || parts[1] || query : query,
          state: parts.length >= 2 ? parts[parts.length - 2] || 'India' : 'India',
          country: 'India',
          lat: isValidLatLng(lat, lng) ? lat : null,
          lng: isValidLatLng(lat, lng) ? lng : null,
          coordinateVerified: isValidLatLng(lat, lng),
          source: 'google_geocoding' as const,
          cachedAt: now,
        };
      })
      .filter((loc) => loc.coordinateVerified);
  } catch (err) {
    checkQuotaError(err);
    return [];
  }
}

/**
 * Discovers real businesses via Google Maps Places API (New) `Place.searchByText`.
 * Returns parsed records with public phone numbers, Google Maps URIs, and website status.
 */
export async function searchGoogleMapsPlaces(params: {
  location: LocationRecord;
  radiusKm: number;
  categories: CategoryDefinition[];
  allCategories: CategoryDefinition[];
  retrievedAt: string;
}): Promise<{
  businesses: ParsedDiscoveredBusiness[];
  available: boolean;
  requestsMade: number;
  failedRequests: number;
  error?: string;
}> {
  if (params.location.lat === null || params.location.lng === null) {
    return {
      businesses: [],
      available: false,
      requestsMade: 0,
      failedRequests: 0,
      error: 'Location coordinates are missing.',
    };
  }

  const placesLib = await loadGooglePlacesLibrary();
  if (!placesLib?.Place?.searchByText) {
    return {
      businesses: [],
      available: false,
      requestsMade: 0,
      failedRequests: 0,
      error: 'Google Maps Places library unavailable on current key.',
    };
  }

  const results: ParsedDiscoveredBusiness[] = [];
  const seenPlaceIds = new Set<string>();
  let anySucceeded = false;
  let requestsMade = 0;
  let failedRequests = 0;
  let lastError: string | undefined;

  // Query each category via modern Places API (New) Text Search
  for (const cat of params.categories.slice(0, 6)) {
    requestsMade += 1;
    try {
      const textQuery = `${cat.name} in ${params.location.name}, ${params.location.city || 'Bengaluru'}, India`;
      const response = await placesLib.Place.searchByText({
        textQuery,
        fields: [
          'id',
          'displayName',
          'formattedAddress',
          'location',
          'nationalPhoneNumber',
          'internationalPhoneNumber',
          'websiteURI',
          'googleMapsURI',
        ],
        locationBias: {
          center: {lat: params.location.lat, lng: params.location.lng},
          radius: Math.round(params.radiusKm * 1000),
        },
        region: 'in',
        language: 'en',
        maxResultCount: 20,
      });

      anySucceeded = true;
      const places: any[] = response?.places ?? [];

      for (const place of places) {
        const placeId = String(place.id || '').trim();
        if (!placeId || seenPlaceIds.has(placeId)) continue;
        seenPlaceIds.add(placeId);

        const name = String(place.displayName || '').trim();
        if (!name) continue;

        const loc = place.location;
        const pLat = typeof loc?.lat === 'function' ? loc.lat() : typeof loc?.lat === 'number' ? loc.lat : null;
        const pLng = typeof loc?.lng === 'function' ? loc.lng() : typeof loc?.lng === 'number' ? loc.lng : null;

        const radiusCheck = isWithinRadiusKm(
          params.location.lat,
          params.location.lng,
          pLat,
          pLng,
          params.radiusKm
        );
        if (!radiusCheck.within) continue;

        const businessId = `gmaps-${placeId}`;
        const sourceUrl =
          typeof place.googleMapsURI === 'string' && place.googleMapsURI
            ? place.googleMapsURI
            : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}&query_place_id=${encodeURIComponent(placeId)}`;

        const phones = buildPhoneRecords({
          businessId,
          rawFields: [place.internationalPhoneNumber, place.nationalPhoneNumber],
          source: 'Google Maps Places',
          sourceUrl,
          retrievedAt: params.retrievedAt,
          defaultStatus: 'Published',
        });

        const rawWebsite = typeof place.websiteURI === 'string' ? place.websiteURI.trim() : '';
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

        const websiteInfo = classifyInitialWebsiteFromSource({
          rawWebsite,
          socialLinks,
          directoryLinks,
        });

        const qualificationStatus = determineQualificationStatus({
          name,
          coordinateVerified: pLat !== null && pLng !== null,
          withinRadius: true,
          hasCategory: true,
          phones,
          websiteStatus: websiteInfo.status,
          doNotContact: false,
        });

        const biz: BusinessRecord = {
          id: businessId,
          name,
          normalizedName: normalizeBusinessName(name),
          categoryIds: [cat.id],
          categoryNames: [cat.name],
          primaryArea: params.location.name,
          searchLocationId: params.location.id,
          address: typeof place.formattedAddress === 'string' ? place.formattedAddress : '',
          lat: pLat,
          lng: pLng,
          coordinateVerified: pLat !== null && pLng !== null,
          distanceKm: radiusCheck.distanceKm,
          googlePlaceId: placeId,
          rawWebsiteField: rawWebsite || undefined,
          socialLinks,
          directoryLinks,
          websiteStatus: websiteInfo.status,
          officialWebsiteUrl: websiteInfo.officialWebsiteUrl,
          websiteDomain: websiteInfo.domain,
          websiteVerifiedAt: websiteInfo.status === 'Official Website Found' ? params.retrievedAt : null,
          qualificationStatus,
          leadScore: 0,
          leadPriority: 'Low' as LeadPriority,
          scoreBreakdown: [] as any[],
          recommendedServices: [] as any[],
          sourceSummary: 'Google Maps Places',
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

        results.push({
          business: biz,
          phones,
          source: {
            id: `src-${businessId}`,
            businessId,
            provider: 'Google Maps Places',
            externalId: placeId,
            sourceUrl,
            retrievedAt: params.retrievedAt,
          },
        });
      }
    } catch (err) {
      failedRequests += 1;
      checkQuotaError(err);
      lastError = err instanceof Error ? err.message : 'Google Maps Places search error';
    }
  }

  return {
    businesses: results,
    available: anySucceeded,
    requestsMade,
    failedRequests,
    error: anySucceeded ? undefined : lastError,
  };
}
