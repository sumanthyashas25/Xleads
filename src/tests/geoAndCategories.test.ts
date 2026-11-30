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
import {buildOverpassQlQuery, OverpassElement, parseOverpassElements} from '../utils/overpass';

describe('Locations, Haversine Geo Filtering & Multi-Category Overpass QL', () => {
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

  it('calculates straight-line Haversine distance accurately and enforces 1 / 1.5 / 2 km radius', () => {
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

  it('builds deduplicated Overpass QL for multiple categories and separates manual-only categories', () => {
    const selected = BUILTIN_CATEGORIES.filter(
      (c) => DEFAULT_SELECTED_CATEGORY_IDS.includes(c.id) || c.id === 'cat-bridal-makeup'
    );
    const compiled = buildOverpassQlQuery({
      lat: 12.7824,
      lng: 77.6431,
      radiusMeters: 5000,
      categories: selected,
    });

    expect(compiled.searchableCategories.length).toBe(4);
    expect(compiled.skippedManualCategories.map((c) => c.id)).toContain('cat-bridal-makeup');
    expect(compiled.query).toContain('[out:json][timeout:15];');
    expect(compiled.query).toContain('around:5000,12.782400,77.643100');
    expect(compiled.query).toContain('nwr["amenity"="cafe"]');
    expect(compiled.query).toContain('nwr["shop"="clothes"]');
    expect(compiled.query).toContain('nwr["amenity"="restaurant"]');
    expect(compiled.query).toContain('out center tags;');
  });

  it('parses Overpass node, way, and relation elements, filtering out-of-radius & unnamed items', () => {
    const jigani = PRECONFIGURED_SOUTH_BENGALURU_LOCATIONS.find(
      (l) => l.id === DEFAULT_LOCATION_ID
    )!;
    const selected = BUILTIN_CATEGORIES.filter((c) =>
      DEFAULT_SELECTED_CATEGORY_IDS.includes(c.id)
    );

    const elements: OverpassElement[] = [
      {
        type: 'node',
        id: 1001,
        lat: 12.783,
        lon: 77.644,
        tags: {
          name: 'Jigani Smile Dental Care',
          amenity: 'dentist',
          'contact:phone': '+91 98450 11223',
          'addr:street': 'APC Circle, Jigani',
        },
      },
      {
        type: 'way',
        id: 2002,
        center: {lat: 12.785, lon: 77.642},
        tags: {
          name: 'Royal Fitness Club',
          leisure: 'fitness_centre',
          phone: '080-27825100',
          website: 'https://instagram.com/royalfitnessjigani',
        },
      },
      {
        type: 'relation',
        id: 3003,
        center: {lat: 12.784, lon: 77.641},
        tags: {
          name: 'Spice Garden Kitchen',
          amenity: 'restaurant',
          website: 'https://spicegarden.example.in',
        },
      },
      {
        type: 'node',
        id: 4004,
        lat: 12.9063, // JP Nagar (~15 km away, outside 2 km radius)
        lon: 77.5857,
        tags: {
          name: 'Far Away Restaurant',
          amenity: 'restaurant',
        },
      },
      {
        type: 'node',
        id: 5005,
        lat: 12.7825,
        lon: 77.6432,
        tags: {
          amenity: 'dentist', // unnamed
        },
      },
    ];

    const parsed = parseOverpassElements({
      elements,
      location: jigani,
      radiusKm: 2,
      selectedCategories: selected,
      allCategories: BUILTIN_CATEGORIES,
      retrievedAt: '2026-01-01T00:00:00.000Z',
    });

    expect(parsed.outOfRadiusCount).toBe(1);
    expect(parsed.unnamedCount).toBe(1);
    expect(parsed.parsed).toHaveLength(3);

    // Node with missing OSM website must be Verification Pending (never No Official Website Found)
    const dental = parsed.parsed[0];
    expect(dental.business.websiteStatus).toBe('Verification Pending');
    expect(dental.phones[0]?.normalizedPhone).toBe('+91 98450 11223');
    expect(dental.source.sourceUrl).toBe('https://www.openstreetmap.org/node/1001');

    // Way with Instagram link only -> Verification Pending + social link recorded
    const gym = parsed.parsed[1];
    expect(gym.business.websiteStatus).toBe('Verification Pending');
    expect(gym.business.socialLinks).toHaveLength(1);
    expect(gym.phones[0]?.normalizedPhone).toBe('080-27825100');

    // Relation with independent website -> Official Website Found & Excluded from no-website qualification
    const resto = parsed.parsed[2];
    expect(resto.business.websiteStatus).toBe('Official Website Found');
    expect(resto.business.qualificationStatus).toBe('Excluded');
  });
});
