export type RadiusKm = 1 | 2 | 3 | 5;

export type WebsiteStatus =
  | 'Official Website Found'
  | 'No Official Website Found'
  | 'Social Media Only'
  | 'Directory Listing Only'
  | 'Website Inaccessible'
  | 'Possible Outdated Website'
  | 'Verification Pending'
  | 'Insufficient Evidence';

export type PhoneVerificationStatus =
  | 'Published'
  | 'Cross-checked'
  | 'Manually confirmed'
  | 'Conflicting'
  | 'Unverified'
  | 'Unavailable';

export type QualificationStatus =
  | 'Qualified'
  | 'Potential'
  | 'Verification Pending'
  | 'Incomplete'
  | 'Excluded';

export type CrmStage =
  | 'New'
  | 'Verification Pending'
  | 'Qualified'
  | 'Contacted'
  | 'No Response'
  | 'Interested'
  | 'Meeting Scheduled'
  | 'Proposal Sent'
  | 'Negotiation'
  | 'Converted'
  | 'Not Interested'
  | 'Invalid'
  | 'Do Not Contact';

export type LeadPriority = 'High' | 'Medium' | 'Low';

export const XMAX_SERVICES = [
  'Website design',
  'Digital marketing',
  'Social media marketing',
  'Social media management',
  'Logo design',
  'Brand identity design',
  'Graphic design',
  'Advertising creatives',
  'Social media content creation',
  'Video content creation',
  'Video editing',
  'Marketing strategy',
  'SEO',
] as const;

export type XmaxService = (typeof XMAX_SERVICES)[number];

export interface ScoringWeights {
  noOfficialWebsite: number;
  publicPhone: number;
  crossCheckedPhone: number;
  verifiedLocation: number;
  relevantCategory: number;
  additionalDetails: number;
  recentlyVerified: number;
}

export const DEFAULT_SCORING_WEIGHTS: ScoringWeights = {
  noOfficialWebsite: 35,
  publicPhone: 20,
  crossCheckedPhone: 10,
  verifiedLocation: 10,
  relevantCategory: 10,
  additionalDetails: 5,
  recentlyVerified: 10,
};

export interface ScoreBreakdownItem {
  key: keyof ScoringWeights;
  label: string;
  awarded: number;
  max: number;
  reason: string;
}

export interface ScoreResult {
  total: number;
  priority: LeadPriority;
  breakdown: ScoreBreakdownItem[];
}

export interface LocationRecord {
  id: string;
  name: string;
  areaGroup: string;
  city: string;
  state: string;
  country: string;
  lat: number | null;
  lng: number | null;
  coordinateVerified: boolean;
  source: 'preconfigured' | 'nominatim' | 'manual_pin';
  cachedAt: string;
}

export interface OsmTagFilter {
  key: string;
  value?: string | string[];
}

export type CategoryGroup =
  | 'Healthcare'
  | 'Beauty'
  | 'Food'
  | 'Construction'
  | 'Industrial'
  | 'Automotive'
  | 'Education'
  | 'Retail'
  | 'Services';

export interface CategoryDefinition {
  id: string;
  name: string;
  group: CategoryGroup;
  osmFilters: OsmTagFilter[];
  manualDiscoveryOnly?: boolean;
  recommendedServices: XmaxService[];
  isCustom?: boolean;
}

export interface SourceRecord {
  id: string;
  businessId: string;
  provider:
    | 'OpenStreetMap / Overpass'
    | 'Google Maps Places'
    | 'Google Search Grounding'
    | 'CSV Import'
    | 'XLSX Import'
    | 'Manual Entry'
    | 'Open Directory'
    | 'Google Forms'
    | 'Gemini Grounding';
  externalId: string;
  sourceUrl: string;
  retrievedAt: string;
  rawTags?: Record<string, string>;
}

export interface PhoneNumberRecord {
  id: string;
  businessId: string;
  originalPhone: string;
  normalizedPhone: string;
  whatsappDigits: string | null;
  type: 'mobile' | 'landline' | 'tollfree' | 'unknown';
  source: string;
  sourceUrl: string;
  retrievedAt: string;
  verificationStatus: PhoneVerificationStatus;
}

export interface WebsiteVerificationRecord {
  id: string;
  businessId: string;
  candidateUrl: string | null;
  normalizedDomain: string | null;
  status: WebsiteStatus;
  evidenceSummary: string;
  searchUrls: string[];
  groundingUrls?: Array<{title: string; uri: string}>;
  verifiedBy: 'osm_inspection' | 'http_probe' | 'gemini_search_grounding' | 'gemini_maps_grounding' | 'manual_review';
  verifiedAt: string;
  notes?: string;
}

export interface BusinessRecord {
  id: string;
  name: string;
  normalizedName: string;
  categoryIds: string[];
  categoryNames: string[];
  primaryArea: string;
  searchLocationId: string;
  address: string;
  lat: number | null;
  lng: number | null;
  coordinateVerified: boolean;
  distanceKm: number | null;
  osmEntityType?: 'node' | 'way' | 'relation';
  osmEntityId?: string;
  email?: string;
  openingHours?: string;
  rawWebsiteField?: string;
  socialLinks: string[];
  directoryLinks: string[];
  websiteStatus: WebsiteStatus;
  officialWebsiteUrl: string | null;
  websiteDomain: string | null;
  websiteVerifiedAt: string | null;
  qualificationStatus: QualificationStatus;
  leadScore: number;
  leadPriority: LeadPriority;
  scoreBreakdown: ScoreBreakdownItem[];
  recommendedServices: XmaxService[];
  sourceSummary: string;
  primarySourceUrl: string;
  lastCheckedAt: string;
  createdAt: string;
  updatedAt: string;
  potentialDuplicateIds: string[];
  duplicateReviewFlag: boolean;
  duplicateReason?: string;
  doNotContact: boolean;
}

export interface CrmRecord {
  businessId: string;
  stage: CrmStage;
  notes: string;
  estimatedValueInr: number | null;
  serviceRequirements: XmaxService[];
  nextFollowUpAt: string | null;
  lastContactedAt: string | null;
  googleFormId?: string;
  updatedAt: string;
}

export interface ContactHistoryEntry {
  id: string;
  businessId: string;
  channel: 'Phone Call' | 'WhatsApp' | 'Email' | 'Meeting' | 'Google Form' | 'Note';
  outcome: string;
  notes: string;
  createdAt: string;
}

export interface FollowUpItem {
  id: string;
  businessId: string;
  businessName: string;
  dueAt: string;
  note: string;
  completed: boolean;
  createdAt: string;
}

export interface SearchBatch {
  id: string;
  jobId: string;
  batchIndex: number;
  categoryIds: string[];
  categoryNames: string[];
  status: 'pending' | 'running' | 'completed' | 'failed' | 'paused';
  attempts: number;
  error?: string;
  retryAfterMs?: number;
  discoveredCount: number;
  completedAt?: string;
}

export interface SearchJob {
  id: string;
  locationId: string;
  locationName: string;
  lat: number;
  lng: number;
  radiusKm: RadiusKm;
  categoryIds: string[];
  categoryNames: string[];
  targetQualifiedCount: number | 'max';
  websiteFilter: 'No Official Website Found' | 'All';
  phoneFilter: 'Indian Mobile Number Only' | 'Public Business Phone Available' | 'All';
  sourceMode?: 'all' | 'google' | 'osm';
  status: 'queued' | 'running' | 'paused' | 'completed' | 'cancelled' | 'failed';
  businessesDiscovered: number;
  businessesProcessed: number;
  phoneNumbersFound: number;
  phoneNumbersMissing: number;
  skippedWithoutMobile?: number;
  officialWebsitesFound: number;
  noOfficialWebsiteFound: number;
  verificationPending: number;
  qualifiedLeads: number;
  duplicatesRemoved: number;
  failedRequests: number;
  completedCategories: number;
  totalCategories: number;
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export interface SearchCacheEntry {
  key: string;
  locationKey: string;
  radiusKm: RadiusKm;
  categorySignature: string;
  elementsJson: string;
  cachedAt: string;
  expiresAt: string;
}

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  type: 'search' | 'verification' | 'crm' | 'import' | 'export' | 'system' | 'error';
  message: string;
  details?: string;
}

export interface DoNotContactEntry {
  id: string;
  businessId?: string;
  businessName: string;
  normalizedPhone?: string;
  reason: string;
  addedAt: string;
}

export interface SavedFilterPreset {
  id: string;
  name: string;
  searchQuery: string;
  websiteStatus: string;
  qualificationStatus: string;
  crmStage: string;
  categoryId: string;
  phoneOnly: boolean;
}

export interface AppSettings {
  id: 'default';
  theme: 'dark' | 'light';
  customLogoDataUrl?: string;
  scoringWeights: ScoringWeights;
  defaultRadiusKm: RadiusKm;
  overpassRequestDelayMs: number;
  batchCategoryLimit: number;
  savedFilters: SavedFilterPreset[];
  recordedOverpassRequests: number;
  failedOverpassRequests: number;
  recordedNominatimRequests: number;
  failedNominatimRequests: number;
  recordedGeminiRequests: number;
  failedGeminiRequests: number;
  lastOverpassError?: string;
  lastRateLimitAt?: string;
}
