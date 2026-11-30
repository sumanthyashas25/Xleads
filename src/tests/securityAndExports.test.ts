import {describe, expect, it} from 'vitest';
import * as XLSX from 'xlsx';
import {BusinessRecord, PhoneNumberRecord} from '../types/leads';
import {
  generateSafeCsv,
  generateSafeXlsxArrayBuffer,
  isSafeExternalUrl,
  sanitizeSpreadsheetCell,
} from '../utils/security';
import {buildNonAiTemplate} from '../utils/templates';

const sampleBiz: BusinessRecord = {
  id: 'biz-1',
  name: '=HYPERLINK("https://evil.example","=Malicious Name")',
  normalizedName: 'malicious name',
  categoryIds: ['cat-restaurants'],
  categoryNames: ['Restaurants'],
  primaryArea: 'Jigani',
  searchLocationId: 'loc-jigani',
  address: '+123 Main Street, Jigani',
  lat: 12.7824,
  lng: 77.6431,
  coordinateVerified: true,
  distanceKm: 0.45,
  socialLinks: [],
  directoryLinks: [],
  websiteStatus: 'No Official Website Found',
  officialWebsiteUrl: null,
  websiteDomain: null,
  websiteVerifiedAt: '2026-01-02T00:00:00.000Z',
  qualificationStatus: 'Qualified',
  leadScore: 85,
  leadPriority: 'High',
  scoreBreakdown: [],
  recommendedServices: ['Website design', 'SEO', 'Social media marketing'],
  sourceSummary: 'OpenStreetMap / Overpass',
  primarySourceUrl: 'https://www.openstreetmap.org/node/123',
  lastCheckedAt: '2026-01-02T00:00:00.000Z',
  createdAt: '2026-01-02T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
  potentialDuplicateIds: [],
  duplicateReviewFlag: false,
  doNotContact: false,
};

const samplePhone: PhoneNumberRecord = {
  id: 'ph-1',
  businessId: 'biz-1',
  originalPhone: '9845011223',
  normalizedPhone: '+91 98450 11223',
  whatsappDigits: '919845011223',
  type: 'mobile',
  source: 'OpenStreetMap',
  sourceUrl: 'https://www.openstreetmap.org/node/123',
  retrievedAt: '2026-01-02T00:00:00.000Z',
  verificationStatus: 'Published',
};

describe('Security Sanitization, Safe CSV/XLSX Exports & Non-AI Templates', () => {
  it('blocks dangerous URL schemes and permits safe external schemes', () => {
    expect(isSafeExternalUrl('https://www.openstreetmap.org/node/1')).toBe(true);
    expect(isSafeExternalUrl('http://example.in')).toBe(true);
    expect(isSafeExternalUrl('tel:+919845011223')).toBe(true);
    expect(isSafeExternalUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeExternalUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeExternalUrl('')).toBe(false);
  });

  it('escapes formula injection prefixes in CSV and XLSX exports', () => {
    expect(sanitizeSpreadsheetCell('=CMD()')).toBe("'=CMD()");
    expect(sanitizeSpreadsheetCell('+91 98450 11223')).toBe("'+91 98450 11223");
    expect(sanitizeSpreadsheetCell('-100')).toBe("'-100");
    expect(sanitizeSpreadsheetCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(sanitizeSpreadsheetCell('Normal Clinic')).toBe('Normal Clinic');

    const csv = generateSafeCsv([{business: sampleBiz, phones: [samplePhone]}]);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain("'+123 Main Street, Jigani");
    expect(csv).toContain("'+91 98450 11223");

    const buf = generateSafeXlsxArrayBuffer([{business: sampleBiz, phones: [samplePhone]}]);
    const wb = XLSX.read(buf, {type: 'array'});
    expect(wb.SheetNames).toContain('XMAX_LEADS');
    const sheetRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets.XMAX_LEADS);
    expect(sheetRows).toHaveLength(1);
    expect(String(sheetRows[0]['Business Name'])).toMatch(/^'=HYPERLINK/);
  });

  it('builds grounded non-AI outreach templates in English, Kannada, and Hindi', () => {
    const cleanBiz = {...sampleBiz, name: 'Jigani Spice Kitchen'};
    const en = buildNonAiTemplate({
      business: cleanBiz,
      phones: [samplePhone],
      language: 'English',
      task: 'WhatsApp Draft',
    });
    const kn = buildNonAiTemplate({
      business: cleanBiz,
      phones: [samplePhone],
      language: 'Kannada',
      task: 'WhatsApp Draft',
    });
    const hi = buildNonAiTemplate({
      business: cleanBiz,
      phones: [samplePhone],
      language: 'Hindi',
      task: 'Cold-Call Script',
    });

    expect(en).toContain('Jigani Spice Kitchen');
    expect(en).toContain('x.max Digital Marketing & Creative Agency');
    expect(kn).toContain('Jigani Spice Kitchen');
    expect(hi).toContain('Jigani Spice Kitchen');
  });
});
