const EARTH_RADIUS_KM = 6371;

export function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function isValidLatLng(lat: number | null | undefined, lng: number | null | undefined): boolean {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && !(lat === 0 && lng === 0);
}

/**
 * Straight-line Haversine distance in kilometers.
 */
export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export function isWithinRadiusKm(
  centerLat: number,
  centerLng: number,
  targetLat: number | null | undefined,
  targetLng: number | null | undefined,
  radiusKm: number
): {within: boolean; distanceKm: number | null} {
  if (!isValidLatLng(centerLat, centerLng) || !isValidLatLng(targetLat, targetLng)) {
    return {within: false, distanceKm: null};
  }
  const dist = haversineDistanceKm(centerLat, centerLng, targetLat as number, targetLng as number);
  return {
    within: dist <= radiusKm + 0.0005, // tiny floating-point tolerance
    distanceKm: Number(dist.toFixed(3)),
  };
}

export function formatDistance(distanceKm: number | null): string {
  if (distanceKm === null || !Number.isFinite(distanceKm)) return 'Unverified';
  if (distanceKm < 1) {
    return `${Math.round(distanceKm * 1000)} m`;
  }
  return `${distanceKm.toFixed(2)} km`;
}
