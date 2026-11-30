import {BusinessRecord, CategoryDefinition, LeadPriority, LocationRecord, PhoneNumberRecord, SourceRecord} from '../types/leads';
import {normalizeBusinessName} from '../utils/dedupe';
import {isWithinRadiusKm} from '../utils/geo';
import {buildPhoneRecords} from '../utils/phone';

export interface ParsedOsmBusiness {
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
import {computeLeadScore, determineQualificationStatus, recommendXmaxServices} from '../utils/scoring';
import {classifyInitialWebsiteFromOsm, normalizeWebsiteUrl} from '../utils/website';

const GOOGLE_MAPS_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

let googlePlacesLoadPromise: Promise<any> | null = null;

export function hasGoogleMapsClientKey(): boolean {
  return Boolean(GOOGLE_MAPS_KEY && GOOGLE_MAPS_KEY.trim().length > 8);
}

/**
 * Loads the Google Maps JS SDK and imports the modern Places API (New) `places` library.
 * Uses the official SDK loader pattern to comply with CORS & avoid deprecated `PlacesService`.
 */
async function loadGooglePlacesLibrary(): Promise<any | null> {
  if (!hasGoogleMapsClientKey()) return null;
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
            GOOGLE_MAPS_KEY!.trim()
          )}&v=weekly&libraries=places&region=IN`;
          script.onload = () => resolve();
          script.onerror = () => reject(new Error('Google Maps JS SDK failed to load'));
          document.head.appendChild(script);
        });
      }

      const placesLib = await (window as any).google.maps.importLibrary('places');
      return placesLib?.Place ? placesLib : null;
    } catch {
      googlePlacesLoadPromise = null;
      return null;
    }
  })();

  return googlePlacesLoadPromise;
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
  businesses: ParsedOsmBusiness[];
  available: boolean;
  error?: string;
}> {
  if (params.location.lat === null || params.location.lng === null) {
    return {businesses: [], available: false, error: 'Location coordinates are missing.'};
  }

  const placesLib = await loadGooglePlacesLibrary();
  if (!placesLib?.Place?.searchByText) {
    return {
      businesses: [],
      available: false,
      error: 'Google Maps Places library unavailable on current key.',
    };
  }

  const results: ParsedOsmBusiness[] = [];
  const seenPlaceIds = new Set<string>();
  let anySucceeded = false;
  let lastError: string | undefined;

  // Query each category via modern Places API (New) Text Search
  for (const cat of params.categories.slice(0, 6)) {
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

        const websiteInfo = classifyInitialWebsiteFromOsm({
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

        const biz = {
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
      lastError = err instanceof Error ? err.message : 'Google Maps Places search error';
    }
  }

  return {
    businesses: results,
    available: anySucceeded,
    error: anySucceeded ? undefined : lastError,
  };
}
