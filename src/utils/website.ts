import {WebsiteStatus} from '../types/leads';

const DIRECTORY_DOMAINS = [
  'justdial.com',
  'practo.com',
  'indiamart.com',
  'sulekha.com',
  'zomato.com',
  'swiggy.com',
  'magicbricks.com',
  '99acres.com',
  'housing.com',
  'nobroker.in',
  'urbancompany.com',
  'tradeindia.com',
  'yellowpages.in',
  'asklaila.com',
  'yelp.com',
  'foursquare.com',
  'tripadvisor.in',
  'tripadvisor.com',
  'google.com',
  'maps.google.com',
  'goo.gl',
  'g.page',
  'bing.com',
  'lybrate.com',
  'medibuddy.in',
  '1mg.com',
  'pharmeasy.in',
  'ambitionbox.com',
  'glassdoor.co.in',
  'shiksha.com',
  'collegedunia.com',
  'wedmegood.com',
  'weddingwire.in',
];

const SOCIAL_MEDIA_DOMAINS = [
  'instagram.com',
  'facebook.com',
  'fb.com',
  'fb.me',
  'm.facebook.com',
  'linkedin.com',
  'twitter.com',
  'x.com',
  'youtube.com',
  'youtu.be',
  'wa.me',
  'whatsapp.com',
  'linktr.ee',
  'linktree.com',
  'pinterest.com',
  'threads.net',
];

export interface ParsedUrlInfo {
  valid: boolean;
  normalizedUrl: string | null;
  domain: string | null;
  classification: 'independent' | 'social' | 'directory' | 'invalid';
}

export function normalizeWebsiteUrl(rawUrl: string | undefined | null): ParsedUrlInfo {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return {valid: false, normalizedUrl: null, domain: null, classification: 'invalid'};
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {valid: false, normalizedUrl: null, domain: null, classification: 'invalid'};
  }

  // Reject dangerous schemes immediately
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:')) {
    return {valid: false, normalizedUrl: null, domain: null, classification: 'invalid'};
  }

  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {valid: false, normalizedUrl: null, domain: null, classification: 'invalid'};
    }
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (!host || !host.includes('.')) {
      return {valid: false, normalizedUrl: null, domain: null, classification: 'invalid'};
    }

    const isSocial = SOCIAL_MEDIA_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
    if (isSocial) {
      return {
        valid: true,
        normalizedUrl: parsed.toString(),
        domain: host,
        classification: 'social',
      };
    }

    // Check google.com/maps specifically or directory domains
    const isDirectory =
      DIRECTORY_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`)) ||
      (host === 'google.co.in' && parsed.pathname.includes('/maps'));
    if (isDirectory) {
      return {
        valid: true,
        normalizedUrl: parsed.toString(),
        domain: host,
        classification: 'directory',
      };
    }

    return {
      valid: true,
      normalizedUrl: parsed.toString(),
      domain: host,
      classification: 'independent',
    };
  } catch {
    return {valid: false, normalizedUrl: null, domain: null, classification: 'invalid'};
  }
}

export function classifyInitialWebsiteFromOsm(params: {
  rawWebsite?: string;
  socialLinks: string[];
  directoryLinks: string[];
}): {
  status: WebsiteStatus;
  officialWebsiteUrl: string | null;
  domain: string | null;
  evidence: string;
} {
  const parsed = normalizeWebsiteUrl(params.rawWebsite);

  if (parsed.valid && parsed.classification === 'independent') {
    return {
      status: 'Official Website Found',
      officialWebsiteUrl: parsed.normalizedUrl,
      domain: parsed.domain,
      evidence: `Independent domain listed in source metadata (${parsed.domain}). Live reachability check recommended.`,
    };
  }

  if (parsed.valid && parsed.classification === 'social') {
    return {
      status: 'Verification Pending',
      officialWebsiteUrl: null,
      domain: null,
      evidence: `Only social media URL (${parsed.domain}) was listed in source tags. Independent website search still required before confirming No Official Website Found.`,
    };
  }

  if (parsed.valid && parsed.classification === 'directory') {
    return {
      status: 'Verification Pending',
      officialWebsiteUrl: null,
      domain: null,
      evidence: `Only directory URL (${parsed.domain}) was listed in source tags. Directory profiles do not prove absence of an official website.`,
    };
  }

  if (params.socialLinks.length > 0 || params.directoryLinks.length > 0) {
    return {
      status: 'Verification Pending',
      officialWebsiteUrl: null,
      domain: null,
      evidence: 'Source lists social/directory links only. Independent verification pending.',
    };
  }

  // IMPORTANT RULE (Section 12): Never mark a business as No Official Website Found solely because the OSM website field is missing.
  return {
    status: 'Verification Pending',
    officialWebsiteUrl: null,
    domain: null,
    evidence: 'No website field present in OpenStreetMap tags. Assigned Verification Pending until web search or manual review completes.',
  };
}

export function buildManualVerificationSearchUrls(params: {
  name: string;
  area: string;
  phone?: string;
}): Array<{label: string; url: string}> {
  const cleanName = params.name.trim();
  const cleanArea = params.area.trim();
  const queryBase = `${cleanName} ${cleanArea} Bengaluru official website`;
  const queryPhone = params.phone ? `${cleanName} ${params.phone}` : `${cleanName} ${cleanArea}`;

  return [
    {
      label: 'Google Search (Website)',
      url: `https://www.google.com/search?q=${encodeURIComponent(queryBase)}`,
    },
    {
      label: 'Google Search (Name + Phone)',
      url: `https://www.google.com/search?q=${encodeURIComponent(queryPhone)}`,
    },
    {
      label: 'Google Maps Lookup',
      url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${cleanName} ${cleanArea}`)}`,
    },
  ];
}
