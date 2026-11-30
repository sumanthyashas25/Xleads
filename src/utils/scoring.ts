import {
  BusinessRecord,
  CategoryDefinition,
  DEFAULT_SCORING_WEIGHTS,
  LeadPriority,
  PhoneNumberRecord,
  QualificationStatus,
  ScoreBreakdownItem,
  ScoreResult,
  ScoringWeights,
  XmaxService,
} from '../types/leads';

export function computeLeadScore(params: {
  business: Pick<
    BusinessRecord,
    | 'websiteStatus'
    | 'coordinateVerified'
    | 'categoryIds'
    | 'address'
    | 'openingHours'
    | 'email'
    | 'socialLinks'
    | 'websiteVerifiedAt'
    | 'lastCheckedAt'
  >;
  phones: PhoneNumberRecord[];
  weights?: ScoringWeights;
  nowMs?: number;
}): ScoreResult {
  const weights = params.weights ?? DEFAULT_SCORING_WEIGHTS;
  const now = params.nowMs ?? Date.now();
  const {business, phones} = params;

  const breakdown: ScoreBreakdownItem[] = [];

  // 1. Verified no official website found
  const noWebsiteVerified =
    business.websiteStatus === 'No Official Website Found' ||
    business.websiteStatus === 'Social Media Only' ||
    business.websiteStatus === 'Directory Listing Only';
  const websiteAwarded =
    business.websiteStatus === 'No Official Website Found'
      ? weights.noOfficialWebsite
      : noWebsiteVerified
      ? Math.round(weights.noOfficialWebsite * 0.75)
      : 0;
  breakdown.push({
    key: 'noOfficialWebsite',
    label: 'Verified no official website',
    awarded: websiteAwarded,
    max: weights.noOfficialWebsite,
    reason:
      business.websiteStatus === 'No Official Website Found'
        ? 'Verified absence of an independent official website.'
        : noWebsiteVerified
        ? `Presence limited to ${business.websiteStatus.toLowerCase()}.`
        : `Website status is "${business.websiteStatus}" (no points awarded without verification).`,
  });

  // 2. Public phone number
  const validPhones = phones.filter((p) => p.verificationStatus !== 'Unavailable');
  const phoneAwarded = validPhones.length > 0 ? weights.publicPhone : 0;
  breakdown.push({
    key: 'publicPhone',
    label: 'Public phone number',
    awarded: phoneAwarded,
    max: weights.publicPhone,
    reason:
      validPhones.length > 0
        ? `${validPhones.length} public business number(s) recorded.`
        : 'No public business phone number found.',
  });

  // 3. Cross-checked / manually confirmed phone
  const crossChecked = validPhones.some(
    (p) => p.verificationStatus === 'Cross-checked' || p.verificationStatus === 'Manually confirmed'
  );
  const crossAwarded = crossChecked ? weights.crossCheckedPhone : 0;
  breakdown.push({
    key: 'crossCheckedPhone',
    label: 'Cross-checked phone',
    awarded: crossAwarded,
    max: weights.crossCheckedPhone,
    reason: crossChecked
      ? 'Phone number cross-checked or manually confirmed.'
      : 'Phone verification has not yet been cross-checked.',
  });

  // 4. Verified location
  const locAwarded = business.coordinateVerified ? weights.verifiedLocation : 0;
  breakdown.push({
    key: 'verifiedLocation',
    label: 'Verified coordinates',
    awarded: locAwarded,
    max: weights.verifiedLocation,
    reason: business.coordinateVerified
      ? 'Coordinates verified within target search radius.'
      : 'Coordinates missing or unverified.',
  });

  // 5. Relevant category
  const catAwarded = business.categoryIds.length > 0 ? weights.relevantCategory : 0;
  breakdown.push({
    key: 'relevantCategory',
    label: 'Relevant category',
    awarded: catAwarded,
    max: weights.relevantCategory,
    reason:
      business.categoryIds.length > 0
        ? `Matched ${business.categoryIds.length} target category(ies).`
        : 'No target category matched.',
  });

  // 6. Additional business details (address, hours, email, social links)
  let detailSignals = 0;
  if (business.address && business.address.trim().length > 6) detailSignals++;
  if (business.openingHours) detailSignals++;
  if (business.email) detailSignals++;
  if (business.socialLinks.length > 0) detailSignals++;
  const detailAwarded =
    detailSignals >= 2
      ? weights.additionalDetails
      : detailSignals === 1
      ? Math.ceil(weights.additionalDetails / 2)
      : 0;
  breakdown.push({
    key: 'additionalDetails',
    label: 'Additional business details',
    awarded: detailAwarded,
    max: weights.additionalDetails,
    reason:
      detailSignals > 0
        ? `${detailSignals} supporting detail field(s) available.`
        : 'No address, hours, email, or social details recorded.',
  });

  // 7. Recently verified information (within 30 days)
  const checkDateStr = business.websiteVerifiedAt ?? business.lastCheckedAt;
  const checkTs = checkDateStr ? Date.parse(checkDateStr) : NaN;
  const isRecent = Number.isFinite(checkTs) && now - checkTs <= 30 * 24 * 60 * 60 * 1000;
  const recentAwarded =
    isRecent && business.websiteStatus !== 'Verification Pending' ? weights.recentlyVerified : 0;
  breakdown.push({
    key: 'recentlyVerified',
    label: 'Recently verified',
    awarded: recentAwarded,
    max: weights.recentlyVerified,
    reason:
      recentAwarded > 0
        ? 'Verified within the last 30 days.'
        : 'Awaiting recent independent verification.',
  });

  const rawTotal = breakdown.reduce((sum, b) => sum + b.awarded, 0);
  const total = Math.max(0, Math.min(100, rawTotal));
  const priority: LeadPriority = total >= 80 ? 'High' : total >= 60 ? 'Medium' : 'Low';

  return {total, priority, breakdown};
}

export function determineQualificationStatus(params: {
  name: string;
  coordinateVerified: boolean;
  withinRadius: boolean;
  hasCategory: boolean;
  phones: PhoneNumberRecord[];
  websiteStatus: BusinessRecord['websiteStatus'];
  doNotContact: boolean;
}): QualificationStatus {
  if (params.doNotContact || !params.name.trim()) {
    return 'Excluded';
  }
  if (!params.coordinateVerified || !params.withinRadius) {
    return 'Incomplete';
  }
  if (params.websiteStatus === 'Official Website Found') {
    return 'Excluded';
  }
  const hasUsablePhone = params.phones.some((p) => p.verificationStatus !== 'Unavailable');
  if (!hasUsablePhone) {
    return 'Incomplete';
  }
  if (params.websiteStatus === 'Verification Pending' || params.websiteStatus === 'Insufficient Evidence') {
    return 'Verification Pending';
  }
  if (
    params.hasCategory &&
    (params.websiteStatus === 'No Official Website Found' ||
      params.websiteStatus === 'Social Media Only' ||
      params.websiteStatus === 'Directory Listing Only' ||
      params.websiteStatus === 'Website Inaccessible' ||
      params.websiteStatus === 'Possible Outdated Website')
  ) {
    return params.websiteStatus === 'No Official Website Found' ? 'Qualified' : 'Potential';
  }
  return 'Potential';
}

export function recommendXmaxServices(
  business: Pick<BusinessRecord, 'websiteStatus' | 'socialLinks' | 'categoryIds'>,
  categoryRegistry: CategoryDefinition[]
): XmaxService[] {
  const services = new Set<XmaxService>();

  if (
    business.websiteStatus === 'No Official Website Found' ||
    business.websiteStatus === 'Social Media Only' ||
    business.websiteStatus === 'Directory Listing Only' ||
    business.websiteStatus === 'Website Inaccessible' ||
    business.websiteStatus === 'Possible Outdated Website'
  ) {
    services.add('Website design');
    services.add('SEO');
  }

  if (business.socialLinks.length === 0) {
    services.add('Social media management');
    services.add('Social media content creation');
  }

  for (const catId of business.categoryIds) {
    const cat = categoryRegistry.find((c) => c.id === catId);
    if (cat) {
      for (const svc of cat.recommendedServices) {
        services.add(svc);
      }
    }
  }

  if (services.size === 0) {
    services.add('Website design');
    services.add('Digital marketing');
    services.add('Brand identity design');
  }

  return Array.from(services).slice(0, 6);
}
