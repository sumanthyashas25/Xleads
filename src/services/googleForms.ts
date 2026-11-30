import {db, logActivity} from '../db/database';
import {BusinessRecord} from '../types/leads';
import {normalizeBusinessName} from '../utils/dedupe';
import {safeFetchJson} from '../utils/http';
import {buildPhoneRecords} from '../utils/phone';
import {computeLeadScore, determineQualificationStatus} from '../utils/scoring';
import {sanitizePlainText} from '../utils/security';

export interface CreatedGoogleForm {
  formId: string;
  responderUri: string;
  title: string;
}

export async function createLeadIntakeGoogleForm(
  accessToken: string,
  title: string
): Promise<CreatedGoogleForm> {
  const res = await safeFetchJson<CreatedGoogleForm & {error?: string}>('/api/forms/create', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({title}),
  });

  if (!res.ok || !res.data?.formId) {
    throw new Error(res.data?.error || res.errorText || 'Failed to create Google Form');
  }
  await logActivity('crm', `Created Google Form "${res.data.title}" (${res.data.formId}).`);
  return res.data;
}

export async function syncLeadsFromGoogleForm(
  accessToken: string,
  formId: string
): Promise<{formTitle: string; imported: number; totalResponses: number}> {
  const safeId = encodeURIComponent(formId.trim());
  const res = await safeFetchJson<{
    formTitle?: string;
    items?: Array<{questionItem?: {question?: {questionId?: string}}; title?: string}>;
    responses?: Array<{
      responseId: string;
      createTime?: string;
      answers?: Record<string, {textAnswers?: {answers?: Array<{value?: string}>}}>;
    }>;
    error?: string;
  }>(`/api/forms/responses?formId=${safeId}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!res.ok || !res.data) {
    throw new Error(res.data?.error || res.errorText || 'Failed to sync Google Form responses');
  }
  const data = res.data;

  const questionTitles: Record<string, string> = {};
  for (const item of data.items ?? []) {
    const qid = item.questionItem?.question?.questionId;
    if (qid && item.title) {
      questionTitles[qid] = item.title.toLowerCase();
    }
  }

  const responses = data.responses ?? [];
  const now = new Date().toISOString();
  let imported = 0;

  for (const resp of responses) {
    const bizId = `gform-${resp.responseId}`;
    const existing = await db.businesses.get(bizId);
    if (existing) continue;

    let name = '';
    let phone = '';
    let area = 'Bengaluru';
    let notes = '';

    for (const [qid, ans] of Object.entries(resp.answers ?? {})) {
      const val = ans.textAnswers?.answers?.map((a) => a.value ?? '').join(', ').trim() ?? '';
      if (!val) continue;
      const qTitle = questionTitles[qid] ?? '';
      if (qTitle.includes('business') || qTitle.includes('name')) {
        name = sanitizePlainText(val, 140);
      } else if (qTitle.includes('phone') || qTitle.includes('whatsapp') || qTitle.includes('number')) {
        phone = val;
      } else if (qTitle.includes('area') || qTitle.includes('locality')) {
        area = sanitizePlainText(val, 80);
      } else {
        notes += `${qTitle || 'Response'}: ${sanitizePlainText(val, 300)}\n`;
      }
    }

    if (!name) name = `Form Lead (${resp.responseId.slice(0, 6)})`;

    const phones = buildPhoneRecords({
      businessId: bizId,
      rawFields: [phone],
      source: 'Google Forms',
      sourceUrl: `https://docs.google.com/forms/d/${encodeURIComponent(formId)}/edit`,
      retrievedAt: resp.createTime || now,
      defaultStatus: 'Manually confirmed',
    });

    const business: BusinessRecord = {
      id: bizId,
      name,
      normalizedName: normalizeBusinessName(name),
      categoryIds: [],
      categoryNames: ['Inbound Form Lead'],
      primaryArea: area,
      searchLocationId: 'google-form',
      address: area,
      lat: null,
      lng: null,
      coordinateVerified: false,
      distanceKm: null,
      socialLinks: [],
      directoryLinks: [],
      websiteStatus: 'Verification Pending',
      officialWebsiteUrl: null,
      websiteDomain: null,
      websiteVerifiedAt: null,
      qualificationStatus: determineQualificationStatus({
        name,
        coordinateVerified: false,
        withinRadius: true,
        hasCategory: true,
        phones,
        websiteStatus: 'Verification Pending',
        doNotContact: false,
      }),
      leadScore: 0,
      leadPriority: 'Low',
      scoreBreakdown: [],
      recommendedServices: ['Website design', 'Digital marketing', 'SEO'],
      sourceSummary: `Google Forms (${data.formTitle ?? formId})`,
      primarySourceUrl: `https://docs.google.com/forms/d/${encodeURIComponent(formId)}/edit`,
      lastCheckedAt: now,
      createdAt: resp.createTime || now,
      updatedAt: now,
      potentialDuplicateIds: [],
      duplicateReviewFlag: false,
      doNotContact: false,
    };

    const score = computeLeadScore({business, phones});
    business.leadScore = score.total;
    business.leadPriority = score.priority;
    business.scoreBreakdown = score.breakdown;

    await db.businesses.put(business);
    if (phones.length > 0) await db.phone_numbers.bulkPut(phones);
    await db.sources.put({
      id: `src-${bizId}`,
      businessId: bizId,
      provider: 'Google Forms',
      externalId: resp.responseId,
      sourceUrl: business.primarySourceUrl,
      retrievedAt: resp.createTime || now,
    });
    await db.crm_records.put({
      businessId: bizId,
      stage: 'Interested',
      notes: notes.trim(),
      estimatedValueInr: null,
      serviceRequirements: business.recommendedServices,
      nextFollowUpAt: null,
      lastContactedAt: resp.createTime || now,
      googleFormId: formId,
      updatedAt: now,
    });
    imported++;
  }

  await logActivity('crm', `Synced ${imported} new lead(s) from Google Form "${data.formTitle ?? formId}".`);
  return {
    formTitle: data.formTitle ?? formId,
    imported,
    totalResponses: responses.length,
  };
}
