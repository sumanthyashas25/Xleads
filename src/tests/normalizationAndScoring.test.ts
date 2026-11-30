import {describe, expect, it} from 'vitest';
import {BUILTIN_CATEGORIES} from '../data/categories';
import {BusinessRecord, PhoneNumberRecord} from '../types/leads';
import {evaluateDuplicateCandidate, normalizeBusinessName} from '../utils/dedupe';
import {
  buildPhoneRecords,
  buildTelHref,
  buildWhatsAppHref,
  normalizeIndianPhone,
} from '../utils/phone';
import {
  computeLeadScore,
  determineQualificationStatus,
  recommendXmaxServices,
} from '../utils/scoring';
import {classifyInitialWebsiteFromSource, normalizeWebsiteUrl} from '../utils/website';

describe('Indian Phone Normalization, Website Classification, Deduplication & Scoring', () => {
  it('normalizes Indian mobile, 080 landline, and toll-free numbers accurately', () => {
    const m1 = normalizeIndianPhone('098450-11223');
    expect(m1.isValidIndianNumber).toBe(true);
    expect(m1.type).toBe('mobile');
    expect(m1.normalized).toBe('+91 98450 11223');
    expect(m1.whatsappDigits).toBe('919845011223');

    const m2 = normalizeIndianPhone('+91 80 27825100');
    expect(m2.isValidIndianNumber).toBe(true);
    expect(m2.type).toBe('landline');
    expect(m2.normalized).toBe('080-27825100');
    expect(m2.whatsappDigits).toBeNull();

    const tf = normalizeIndianPhone('1800 102 5555');
    expect(tf.type).toBe('tollfree');
    expect(tf.isValidIndianNumber).toBe(true);

    expect(buildTelHref('+91 98450 11223')).toBe('tel:+919845011223');
    expect(buildWhatsAppHref('919845011223', 'Hello')).toBe(
      'https://wa.me/919845011223?text=Hello'
    );
    expect(buildWhatsAppHref(null)).toBeNull();
  });

  it('deduplicates multiple phone entries in semicolon/slash fields', () => {
    const phones = buildPhoneRecords({
      businessId: 'b1',
      rawFields: ['9845011223; +91 98450 11223 / 080-27825100'],
      source: 'Google Maps Places',
      sourceUrl: 'https://maps.google.com/?cid=1',
      retrievedAt: '2026-01-01T00:00:00.000Z',
    });
    expect(phones).toHaveLength(2);
    expect(phones[0].normalizedPhone).toBe('+91 98450 11223');
    expect(phones[1].normalizedPhone).toBe('080-27825100');
  });

  it('distinguishes independent domains from social/directory domains and stays conservative when empty', () => {
    expect(normalizeWebsiteUrl('https://www.apollodental.in').classification).toBe('independent');
    expect(normalizeWebsiteUrl('https://instagram.com/salon_jigani').classification).toBe('social');
    expect(normalizeWebsiteUrl('https://www.justdial.com/Bangalore/test').classification).toBe(
      'directory'
    );
    expect(normalizeWebsiteUrl('javascript:alert(1)').valid).toBe(false);

    const emptySource = classifyInitialWebsiteFromSource({
      rawWebsite: '',
      socialLinks: [],
      directoryLinks: [],
    });
    expect(emptySource.status).toBe('Verification Pending');
  });

  it('merges duplicate entities while keeping distinct branches sharing a phone flagged separately', () => {
    const existingBiz: BusinessRecord = {
      id: 'b-existing',
      name: 'Apex Dental Clinic',
      normalizedName: normalizeBusinessName('Apex Dental Clinic'),
      categoryIds: ['cat-dental-clinics'],
      categoryNames: ['Dental clinics'],
      primaryArea: 'Jigani',
      searchLocationId: 'loc-jigani',
      address: 'Main Road, Jigani',
      lat: 12.7824,
      lng: 77.6431,
      coordinateVerified: true,
      distanceKm: 0.1,
      googlePlaceId: 'ChIJ_101',
      socialLinks: [],
      directoryLinks: [],
      websiteStatus: 'Verification Pending',
      officialWebsiteUrl: null,
      websiteDomain: null,
      websiteVerifiedAt: null,
      qualificationStatus: 'Verification Pending',
      leadScore: 30,
      leadPriority: 'Low',
      scoreBreakdown: [],
      recommendedServices: [],
      sourceSummary: 'Google Maps Places',
      primarySourceUrl: 'https://maps.google.com/?cid=101',
      lastCheckedAt: '2026-01-01T00:00:00.000Z',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      potentialDuplicateIds: [],
      duplicateReviewFlag: false,
      doNotContact: false,
    };

    const existingPhone: PhoneNumberRecord = {
      id: 'p1',
      businessId: 'b-existing',
      originalPhone: '9845011223',
      normalizedPhone: '+91 98450 11223',
      whatsappDigits: '919845011223',
      type: 'mobile',
      source: 'Google Maps Places',
      sourceUrl: 'https://maps.google.com/?cid=101',
      retrievedAt: '2026-01-01T00:00:00.000Z',
      verificationStatus: 'Published',
    };

    // Exact same clinic 40m away -> merge
    const dupRes = evaluateDuplicateCandidate({
      incoming: {
        ...existingBiz,
        id: 'b-dup',
        googlePlaceId: 'ChIJ_999',
        lat: 12.7827,
        lng: 77.6432,
      },
      incomingPhones: [existingPhone],
      existingBusinesses: [existingBiz],
      existingPhonesByBusinessId: {'b-existing': [existingPhone]},
    });
    expect(dupRes.action).toBe('merge');

    // Different business or distant branch sharing the same phone -> flag (do not merge)
    const branchRes = evaluateDuplicateCandidate({
      incoming: {
        ...existingBiz,
        id: 'b-branch',
        name: 'Apex Diagnostics Pharmacy',
        normalizedName: normalizeBusinessName('Apex Diagnostics Pharmacy'),
        googlePlaceId: 'ChIJ_888',
        lat: 12.845,
        lng: 77.66,
      },
      incomingPhones: [existingPhone],
      existingBusinesses: [existingBiz],
      existingPhonesByBusinessId: {'b-existing': [existingPhone]},
    });
    expect(branchRes.action).toBe('flag');
  });

  it('computes 0-100 lead score, qualification status, and x.max service recommendations accurately', () => {
    const nowIso = new Date().toISOString();
    const phones: PhoneNumberRecord[] = [
      {
        id: 'p1',
        businessId: 'b1',
        originalPhone: '9845011223',
        normalizedPhone: '+91 98450 11223',
        whatsappDigits: '919845011223',
        type: 'mobile',
        source: 'Google Maps Places',
        sourceUrl: 'https://maps.google.com/?cid=1',
        retrievedAt: nowIso,
        verificationStatus: 'Manually confirmed',
      },
    ];

    const score = computeLeadScore({
      business: {
        websiteStatus: 'No Official Website Found',
        coordinateVerified: true,
        categoryIds: ['cat-dental-clinics'],
        address: 'APC Circle, Jigani, Bengaluru 560105',
        openingHours: 'Mo-Sa 09:00-20:00',
        email: undefined,
        socialLinks: [],
        websiteVerifiedAt: nowIso,
        lastCheckedAt: nowIso,
      },
      phones,
    });

    expect(score.total).toBe(100);
    expect(score.priority).toBe('High');

    expect(
      determineQualificationStatus({
        name: 'Jigani Dental',
        coordinateVerified: true,
        withinRadius: true,
        hasCategory: true,
        phones,
        websiteStatus: 'No Official Website Found',
        doNotContact: false,
      })
    ).toBe('Qualified');

    const recs = recommendXmaxServices(
      {
        websiteStatus: 'No Official Website Found',
        socialLinks: [],
        categoryIds: ['cat-dental-clinics'],
      },
      BUILTIN_CATEGORIES
    );
    expect(recs).toContain('Website design');
    expect(recs).toContain('SEO');
  });
});
