import * as XLSX from 'xlsx';
import {db, logActivity} from '../db/database';
import {BusinessRecord, PhoneNumberRecord} from '../types/leads';
import {evaluateDuplicateCandidate, normalizeBusinessName} from '../utils/dedupe';
import {isValidLatLng} from '../utils/geo';
import {buildPhoneRecords} from '../utils/phone';
import {computeLeadScore, determineQualificationStatus, recommendXmaxServices} from '../utils/scoring';
import {sanitizePlainText} from '../utils/security';
import {classifyInitialWebsiteFromSource} from '../utils/website';

export interface ImportSummary {
  importedCount: number;
  mergedDuplicates: number;
  skippedInvalid: number;
  errors: string[];
}

export async function importLeadsFromFile(file: File): Promise<ImportSummary> {
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.csv') && !lower.endsWith('.xlsx') && !lower.endsWith('.xls')) {
    throw new Error('Unsupported file format. Upload a .csv, .xlsx, or .xls spreadsheet.');
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, {type: 'array'});
  const firstSheet = workbook.SheetNames[0];
  if (!firstSheet) {
    throw new Error('Uploaded file has no worksheet.');
  }
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[firstSheet]);

  if (rows.length === 0) {
    throw new Error('Uploaded spreadsheet contains no data rows.');
  }

  const allCategories = await db.categories.toArray();
  const settings = await db.settings.get('default');
  const existingBusinesses = await db.businesses.toArray();
  const existingPhones = await db.phone_numbers.toArray();
  const phonesByBiz: Record<string, PhoneNumberRecord[]> = {};
  for (const p of existingPhones) {
    if (!phonesByBiz[p.businessId]) phonesByBiz[p.businessId] = [];
    phonesByBiz[p.businessId].push(p);
  }

  const now = new Date().toISOString();
  const provider = lower.endsWith('.csv') ? 'CSV Import' : 'XLSX Import';
  let importedCount = 0;
  let mergedDuplicates = 0;
  let skippedInvalid = 0;
  const errors: string[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rawName =
      row['Business Name'] ?? row['name'] ?? row['Name'] ?? row['business_name'] ?? '';
    const name = sanitizePlainText(String(rawName), 140);
    if (!name) {
      skippedInvalid++;
      errors.push(`Row ${i + 2}: Missing business name.`);
      continue;
    }

    const rawPhone = String(
      row['Phone'] ?? row['Primary Phone'] ?? row['phone'] ?? row['Mobile'] ?? ''
    );
    const rawArea = sanitizePlainText(
      String(row['Area'] ?? row['area'] ?? row['Locality'] ?? 'Bengaluru'),
      80
    );
    const rawAddress = sanitizePlainText(
      String(row['Address'] ?? row['address'] ?? ''),
      240
    );
    const rawWebsite = String(row['Website'] ?? row['Official Website'] ?? row['website'] ?? '').trim();
    const rawCat = sanitizePlainText(
      String(row['Category'] ?? row['Categories'] ?? row['category'] ?? ''),
      120
    );
    const lat = Number(row['Lat'] ?? row['lat'] ?? row['Latitude']);
    const lng = Number(row['Lng'] ?? row['lng'] ?? row['Longitude']);
    const hasCoords = isValidLatLng(lat, lng);

    const matchedCat = allCategories.find((c) =>
      rawCat.toLowerCase().includes(c.name.toLowerCase())
    );
    const bizId = `imp-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`;
    const phones = buildPhoneRecords({
      businessId: bizId,
      rawFields: [rawPhone],
      source: provider,
      sourceUrl: `file://${encodeURIComponent(file.name)}`,
      retrievedAt: now,
      defaultStatus: 'Published',
    });

    const siteInfo = classifyInitialWebsiteFromSource({
      rawWebsite,
      socialLinks: [],
      directoryLinks: [],
    });

    const business: BusinessRecord = {
      id: bizId,
      name,
      normalizedName: normalizeBusinessName(name),
      categoryIds: matchedCat ? [matchedCat.id] : [],
      categoryNames: matchedCat ? [matchedCat.name] : [rawCat || 'Imported Business'],
      primaryArea: rawArea || 'Bengaluru',
      searchLocationId: 'imported',
      address: rawAddress,
      lat: hasCoords ? lat : null,
      lng: hasCoords ? lng : null,
      coordinateVerified: hasCoords,
      distanceKm: null,
      rawWebsiteField: rawWebsite || undefined,
      socialLinks: [],
      directoryLinks: [],
      websiteStatus: siteInfo.status,
      officialWebsiteUrl: siteInfo.officialWebsiteUrl,
      websiteDomain: siteInfo.domain,
      websiteVerifiedAt: siteInfo.status === 'Official Website Found' ? now : null,
      qualificationStatus: determineQualificationStatus({
        name,
        coordinateVerified: hasCoords,
        withinRadius: true,
        hasCategory: Boolean(matchedCat),
        phones,
        websiteStatus: siteInfo.status,
        doNotContact: false,
      }),
      leadScore: 0,
      leadPriority: 'Low',
      scoreBreakdown: [],
      recommendedServices: [],
      sourceSummary: `${provider} (${file.name})`,
      primarySourceUrl: `file://${encodeURIComponent(file.name)}`,
      lastCheckedAt: now,
      createdAt: now,
      updatedAt: now,
      potentialDuplicateIds: [],
      duplicateReviewFlag: false,
      doNotContact: false,
    };

    const dup = evaluateDuplicateCandidate({
      incoming: business,
      incomingPhones: phones,
      existingBusinesses,
      existingPhonesByBusinessId: phonesByBiz,
    });

    if (dup.action === 'merge' && dup.matchedBusiness) {
      mergedDuplicates++;
      continue;
    }

    const score = computeLeadScore({business, phones, weights: settings?.scoringWeights});
    business.leadScore = score.total;
    business.leadPriority = score.priority;
    business.scoreBreakdown = score.breakdown;
    business.recommendedServices = recommendXmaxServices(business, allCategories);

    await db.businesses.put(business);
    if (phones.length > 0) await db.phone_numbers.bulkPut(phones);
    await db.sources.put({
      id: `src-${bizId}`,
      businessId: bizId,
      provider,
      externalId: `${file.name}#${i + 2}`,
      sourceUrl: `file://${encodeURIComponent(file.name)}`,
      retrievedAt: now,
    });
    await db.crm_records.put({
      businessId: bizId,
      stage: 'New',
      notes: '',
      estimatedValueInr: null,
      serviceRequirements: business.recommendedServices,
      nextFollowUpAt: null,
      lastContactedAt: null,
      updatedAt: now,
    });

    existingBusinesses.push(business);
    phonesByBiz[bizId] = phones;
    importedCount++;
  }

  await logActivity(
    'import',
    `Imported ${importedCount} leads from ${file.name} (${mergedDuplicates} duplicates skipped).`
  );

  return {importedCount, mergedDuplicates, skippedInvalid, errors};
}
