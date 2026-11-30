import {BusinessRecord, PhoneNumberRecord} from '../types/leads';
import {haversineDistanceKm, isValidLatLng} from './geo';

const NOISE_WORDS = new Set([
  'pvt',
  'ltd',
  'limited',
  'private',
  'llp',
  'inc',
  'the',
  'and',
  'bengaluru',
  'bangalore',
  'jigani',
  'karnataka',
]);

export function normalizeBusinessName(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !NOISE_WORDS.has(w))
    .join(' ')
    .trim();
}

export function normalizeAddressText(address: string): string {
  return address
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function computeNameSimilarity(a: string, b: string): number {
  const na = normalizeBusinessName(a);
  const nb = normalizeBusinessName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const tokensA = new Set(na.split(' '));
  const tokensB = new Set(nb.split(' '));
  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection++;
  }
  const union = new Set([...tokensA, ...tokensB]).size;
  return union === 0 ? 0 : intersection / union;
}

export interface DuplicateCheckResult {
  action: 'insert' | 'merge' | 'flag';
  matchedBusiness?: BusinessRecord;
  reason?: string;
}

/**
 * Evaluates whether an incoming business record matches an existing record.
 * - Exact OSM entity match -> merge
 * - Same independent website domain + same/similar name -> merge
 * - High name similarity (>= 0.8) + close proximity (< 120m) -> merge
 * - Shared phone number with high name similarity (>= 0.65) & close proximity (< 350m) -> merge
 * - Shared phone number with DIFFERENT names or distant branches (> 350m) -> keep separate & flag for review
 */
export function evaluateDuplicateCandidate(params: {
  incoming: BusinessRecord;
  incomingPhones: PhoneNumberRecord[];
  existingBusinesses: BusinessRecord[];
  existingPhonesByBusinessId: Record<string, PhoneNumberRecord[]>;
}): DuplicateCheckResult {
  const {incoming, incomingPhones, existingBusinesses, existingPhonesByBusinessId} = params;
  const incomingPhoneSet = new Set(incomingPhones.map((p) => p.normalizedPhone));

  for (const existing of existingBusinesses) {
    // 1. Exact OSM Entity ID
    if (
      incoming.osmEntityType &&
      incoming.osmEntityId &&
      existing.osmEntityType === incoming.osmEntityType &&
      existing.osmEntityId === incoming.osmEntityId
    ) {
      return {
        action: 'merge',
        matchedBusiness: existing,
        reason: `Exact OSM entity match (${existing.osmEntityType}/${existing.osmEntityId})`,
      };
    }

    const nameSim = computeNameSimilarity(incoming.name, existing.name);
    const hasCoords =
      isValidLatLng(incoming.lat, incoming.lng) && isValidLatLng(existing.lat, existing.lng);
    const distKm = hasCoords
      ? haversineDistanceKm(
          incoming.lat as number,
          incoming.lng as number,
          existing.lat as number,
          existing.lng as number
        )
      : null;

    // 2. Same independent website domain & compatible name
    if (
      incoming.websiteDomain &&
      existing.websiteDomain &&
      incoming.websiteDomain === existing.websiteDomain &&
      nameSim >= 0.5 &&
      (distKm === null || distKm <= 0.5)
    ) {
      return {
        action: 'merge',
        matchedBusiness: existing,
        reason: `Shared official domain (${existing.websiteDomain})`,
      };
    }

    // 3. Name similarity + very close proximity (< 120m)
    if (nameSim >= 0.8 && distKm !== null && distKm <= 0.12) {
      return {
        action: 'merge',
        matchedBusiness: existing,
        reason: `Normalized name & proximity match (${Math.round(distKm * 1000)} m apart)`,
      };
    }

    // 4. Address similarity + high name similarity
    const addrA = normalizeAddressText(incoming.address);
    const addrB = normalizeAddressText(existing.address);
    if (nameSim >= 0.85 && addrA.length > 8 && addrB.length > 8 && (addrA === addrB || addrA.includes(addrB) || addrB.includes(addrA))) {
      return {
        action: 'merge',
        matchedBusiness: existing,
        reason: 'Normalized name and address match',
      };
    }

    // 5. Phone comparison
    const existingPhones = existingPhonesByBusinessId[existing.id] ?? [];
    const sharedPhones = existingPhones.filter((p) => incomingPhoneSet.has(p.normalizedPhone));

    if (sharedPhones.length > 0) {
      if (nameSim >= 0.65 && (distKm === null || distKm <= 0.35)) {
        return {
          action: 'merge',
          matchedBusiness: existing,
          reason: `Shared phone (${sharedPhones[0].normalizedPhone}) and matching business identity`,
        };
      }
      // Do NOT merge unrelated businesses or distinct branches solely because they share a phone number
      return {
        action: 'flag',
        matchedBusiness: existing,
        reason: `Shares phone ${sharedPhones[0].normalizedPhone} with "${existing.name}" — kept separate for manual review`,
      };
    }
  }

  return {action: 'insert'};
}
