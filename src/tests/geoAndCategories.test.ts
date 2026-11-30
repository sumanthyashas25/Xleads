import {describe, expect, it} from 'vitest';
import {
  BUILTIN_CATEGORIES,
  CATEGORY_GROUPS,
  DEFAULT_SELECTED_CATEGORY_IDS,
} from '../data/categories';
import {
  DEFAULT_LOCATION_ID,
  PRECONFIGURED_SOUTH_BENGALURU_LOCATIONS,
} from '../data/locations';
import {haversineDistanceKm, isValidLatLng, isWithinRadiusKm} from '../utils/geo';

describe('Locations & Haversine Geo Filtering', () => {
  it('preconfigures 29 South Bengaluru locations with Jigani as default', () => {
    expect(PRECONFIGURED_SOUTH_BENGALURU_LOCATIONS.length).toBe(29);
    const jigani = PRECONFIGURED_SOUTH_BENGALURU_LOCATIONS.find(
      (l) => l.id === DEFAULT_LOCATION_ID
    );
    expect(jigani).toBeDefined();
    expect(jigani?.name).toBe('Jigani');
    expect(jigani?.coordinateVerified).toBe(true);
    expect(isValidLatLng(jigani?.lat, jigani?.lng)).toBe(true);
  });

  it('calculates straight-line Haversine distance accurately and enforces 1 / 1.5 / 2 / 5 km radius', () => {
    const jiganiLat = 12.7824;
    const jiganiLng = 77.6431;
    // ~1.4 km away inside 2 km & 1.5 km, outside 1 km
    const near = isWithinRadiusKm(jiganiLat, jiganiLng, 12.794, 77.6431, 1.5);
    expect(near.within).toBe(true);
    expect(near.distanceKm).toBeGreaterThan(1.0);
    expect(near.distanceKm).toBeLessThan(1.5);

    const strict1km = isWithinRadiusKm(jiganiLat, jiganiLng, 12.794, 77.6431, 1);
    expect(strict1km.within).toBe(false);

    // ~6.5 km away (Electronic City) outside 2 km
    const farDist = haversineDistanceKm(jiganiLat, jiganiLng, 12.8452, 77.6602);
    expect(farDist).toBeGreaterThan(6);
    expect(isWithinRadiusKm(jiganiLat, jiganiLng, 12.8452, 77.6602, 2).within).toBe(false);

    // Invalid coordinates
    expect(isWithinRadiusKm(jiganiLat, jiganiLng, null, null, 2).within).toBe(false);
    expect(isWithinRadiusKm(jiganiLat, jiganiLng, 0, 0, 2).within).toBe(false);
  });

  it('provides 9 category groups and 4 default selected categories (cafes, clothing, product brands, restaurants)', () => {
    expect(CATEGORY_GROUPS.length).toBe(9);
    expect(BUILTIN_CATEGORIES.length).toBeGreaterThanOrEqual(45);
    expect(DEFAULT_SELECTED_CATEGORY_IDS).toEqual([
      'cat-cafes',
      'cat-clothing',
      'cat-product-brands',
      'cat-restaurants',
    ]);
  });
});
