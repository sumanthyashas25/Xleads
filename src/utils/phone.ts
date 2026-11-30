import {PhoneNumberRecord, PhoneVerificationStatus} from '../types/leads';

export interface NormalizedPhoneResult {
  original: string;
  normalized: string;
  whatsappDigits: string | null;
  type: 'mobile' | 'landline' | 'tollfree' | 'unknown';
  isValidIndianNumber: boolean;
}

export function normalizeIndianPhone(raw: string): NormalizedPhoneResult {
  const original = raw.trim();
  const digitsOnly = original.replace(/\D/g, '');

  // Toll-free 1800 / 1860
  if (/^(1800|1860)\d{6,7}$/.test(digitsOnly)) {
    return {
      original,
      normalized: digitsOnly,
      whatsappDigits: null,
      type: 'tollfree',
      isValidIndianNumber: true,
    };
  }

  // Bengaluru landline: 080-XXXXXXXX, (080) XXXXXXXX, +91 80 XXXXXXXX, or 080/9180 + [1-5]XXXXXXX
  let blrLocal: string | null = null;
  const explicitBlrMatch = original.match(
    /^(?:\+?91[\s-]*)?\(?0?80\)?[\s./-]+(\d{4}[\s-]?\d{4})$/
  );
  if (explicitBlrMatch) {
    blrLocal = explicitBlrMatch[1].replace(/\D/g, '');
  } else if (/^080[1-5]\d{7}$/.test(digitsOnly)) {
    blrLocal = digitsOnly.slice(3);
  } else if (/^9180[1-5]\d{7}$/.test(digitsOnly)) {
    blrLocal = digitsOnly.slice(4);
  } else if (/^80[1-5]\d{7}$/.test(digitsOnly)) {
    blrLocal = digitsOnly.slice(2);
  }

  if (blrLocal && blrLocal.length === 8) {
    return {
      original,
      normalized: `080-${blrLocal}`,
      whatsappDigits: null,
      type: 'landline',
      isValidIndianNumber: true,
    };
  }

  // Indian mobile number: 10 digits starting with 6-9, or 0 + 10 digits, or 91 + 10 digits
  let mobile10: string | null = null;
  if (/^[6-9]\d{9}$/.test(digitsOnly)) {
    mobile10 = digitsOnly;
  } else if (/^0[6-9]\d{9}$/.test(digitsOnly)) {
    mobile10 = digitsOnly.slice(1);
  } else if (/^91[6-9]\d{9}$/.test(digitsOnly)) {
    mobile10 = digitsOnly.slice(2);
  }

  if (mobile10) {
    return {
      original,
      normalized: `+91 ${mobile10.slice(0, 5)} ${mobile10.slice(5)}`,
      whatsappDigits: `91${mobile10}`,
      type: 'mobile',
      isValidIndianNumber: true,
    };
  }

  // Other Indian STD landline (0 + 10 digits, e.g., 044, 022, 011, 08110, etc.)
  if (/^0\d{10}$/.test(digitsOnly)) {
    return {
      original,
      normalized: `${digitsOnly.slice(0, 4)}-${digitsOnly.slice(4)}`,
      whatsappDigits: null,
      type: 'landline',
      isValidIndianNumber: true,
    };
  }

  if (/^91\d{10}$/.test(digitsOnly)) {
    return {
      original,
      normalized: `+91-${digitsOnly.slice(2)}`,
      whatsappDigits: null,
      type: 'landline',
      isValidIndianNumber: true,
    };
  }

  return {
    original,
    normalized: original,
    whatsappDigits: null,
    type: 'unknown',
    isValidIndianNumber: false,
  };
}

export function extractPhoneCandidates(rawFields: Array<string | undefined | null>): string[] {
  const seen = new Set<string>();
  const results: string[] = [];

  for (const field of rawFields) {
    if (!field || typeof field !== 'string') continue;

    // Extract inline Indian mobile / 080 / toll-free numbers from messy snippets
    const inlineMatches =
      field.match(/(?:\+?91[\s.-]?|0)?[6-9]\d{4}[\s.-]?\d{5}|(?:\+?91[\s.-]?)?\(?0?80\)?[\s./-]?\d{4}[\s.-]?\d{4}|(?:1800|1860)[\s.-]?\d{3,4}[\s.-]?\d{3,4}/g) ??
      [];

    // Split on semicolon, comma, slash, pipe as standard delimiter pass
    const parts = field
      .split(/[;,/|]+/)
      .map((s) => s.trim())
      .filter((s) => s.replace(/\D/g, '').length >= 7);

    for (const candidate of [...parts, ...inlineMatches]) {
      const cleaned = candidate.trim();
      if (cleaned && !seen.has(cleaned)) {
        seen.add(cleaned);
        results.push(cleaned);
      }
    }
  }
  return results;
}

export function buildPhoneRecords(params: {
  businessId: string;
  rawFields: Array<string | undefined | null>;
  source: string;
  sourceUrl: string;
  retrievedAt: string;
  defaultStatus?: PhoneVerificationStatus;
}): PhoneNumberRecord[] {
  const candidates = extractPhoneCandidates(params.rawFields);
  const seenNormalized = new Set<string>();
  const records: PhoneNumberRecord[] = [];

  for (let i = 0; i < candidates.length; i++) {
    const raw = candidates[i];
    const norm = normalizeIndianPhone(raw);
    if (!norm.isValidIndianNumber) continue;
    if (seenNormalized.has(norm.normalized)) continue;
    seenNormalized.add(norm.normalized);

    records.push({
      id: `${params.businessId}-ph-${i}-${norm.normalized.replace(/\W/g, '')}`,
      businessId: params.businessId,
      originalPhone: norm.original,
      normalizedPhone: norm.normalized,
      whatsappDigits: norm.whatsappDigits,
      type: norm.type,
      source: params.source,
      sourceUrl: params.sourceUrl,
      retrievedAt: params.retrievedAt,
      verificationStatus: params.defaultStatus ?? 'Published',
    });
  }

  return records;
}

export function buildTelHref(normalizedPhone: string): string {
  const cleaned = normalizedPhone.replace(/[^\d+]/g, '');
  return `tel:${cleaned}`;
}

export function buildWhatsAppHref(whatsappDigits: string | null, prefilledMessage?: string): string | null {
  if (!whatsappDigits || !/^91[6-9]\d{9}$/.test(whatsappDigits)) return null;
  if (prefilledMessage && prefilledMessage.trim()) {
    return `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(prefilledMessage.trim())}`;
  }
  return `https://wa.me/${whatsappDigits}`;
}
