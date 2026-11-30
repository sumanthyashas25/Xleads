import * as XLSX from 'xlsx';
import {BusinessRecord, CrmRecord, PhoneNumberRecord} from '../types/leads';

const DANGEROUS_FORMULA_PREFIX = /^[=+\-@\t\r]/;

/**
 * Prevents CSV/Excel formula injection (DDE / CSV injection) by prefixing
 * values starting with =, +, -, @, tab, or CR with a single quote.
 */
export function sanitizeSpreadsheetCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value).replace(/\r?\n/g, ' ').trim();
  if (!str) return '';
  if (DANGEROUS_FORMULA_PREFIX.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Validates external URLs before rendering in href attributes.
 */
export function isSafeExternalUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'tel:' ||
      parsed.protocol === 'mailto:'
    );
  } catch {
    return false;
  }
}

export function sanitizePlainText(input: string, maxLen = 500): string {
  return input
    .replace(/[<>]/g, '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export interface ExportRowInput {
  business: BusinessRecord;
  phones: PhoneNumberRecord[];
  crm?: CrmRecord;
}

export function buildExportRows(items: ExportRowInput[]): Array<Record<string, string | number>> {
  return items.map(({business, phones, crm}) => ({
    'Business Name': sanitizeSpreadsheetCell(business.name),
    Categories: sanitizeSpreadsheetCell(business.categoryNames.join('; ')),
    Area: sanitizeSpreadsheetCell(business.primaryArea),
    Address: sanitizeSpreadsheetCell(business.address),
    'Distance (km)': business.distanceKm !== null ? Number(business.distanceKm.toFixed(2)) : '',
    'Primary Phone': sanitizeSpreadsheetCell(phones[0]?.normalizedPhone ?? ''),
    'All Phones': sanitizeSpreadsheetCell(phones.map((p) => p.normalizedPhone).join('; ')),
    'Phone Verification': sanitizeSpreadsheetCell(phones[0]?.verificationStatus ?? 'Unavailable'),
    'Website Status': sanitizeSpreadsheetCell(business.websiteStatus),
    'Official Website': sanitizeSpreadsheetCell(business.officialWebsiteUrl ?? ''),
    'Qualification Status': sanitizeSpreadsheetCell(business.qualificationStatus),
    'Lead Score': business.leadScore,
    Priority: sanitizeSpreadsheetCell(business.leadPriority),
    'Recommended Services': sanitizeSpreadsheetCell(business.recommendedServices.join('; ')),
    'CRM Stage': sanitizeSpreadsheetCell(crm?.stage ?? 'New'),
    'Estimated Value (INR)': crm?.estimatedValueInr ?? '',
    'Next Follow-up': sanitizeSpreadsheetCell(crm?.nextFollowUpAt ?? ''),
    Notes: sanitizeSpreadsheetCell(crm?.notes ?? ''),
    Source: sanitizeSpreadsheetCell(business.sourceSummary),
    'Source URL': sanitizeSpreadsheetCell(business.primarySourceUrl),
    'Last Verified': sanitizeSpreadsheetCell(business.websiteVerifiedAt ?? business.lastCheckedAt),
  }));
}

export function generateSafeCsv(items: ExportRowInput[]): string {
  const rows = buildExportRows(items);
  if (rows.length === 0) return '';
  const headers = Object.keys(rows[0]);
  const escapeCsv = (val: string | number): string => {
    const s = String(val);
    if (s.includes('"') || s.includes(',') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const lines = [headers.map(escapeCsv).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsv(row[h])).join(','));
  }
  return lines.join('\r\n');
}

export function generateSafeXlsxArrayBuffer(items: ExportRowInput[]): ArrayBuffer {
  const rows = buildExportRows(items);
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'XMAX_LEADS');
  return XLSX.write(workbook, {bookType: 'xlsx', type: 'array'}) as ArrayBuffer;
}
