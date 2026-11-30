import React, {useEffect, useState} from 'react';
import {
  Ban,
  Calendar,
  Check,
  Copy,
  ExternalLink,
  Globe,
  MapPin,
  MessageSquare,
  Phone,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {db, logActivity} from '../db/database';
import {
  BusinessRecord,
  CategoryDefinition,
  ContactHistoryEntry,
  CrmRecord,
  CrmStage,
  PhoneNumberRecord,
  SourceRecord,
  WebsiteStatus,
  WebsiteVerificationRecord,
  XMAX_SERVICES,
  XmaxService,
} from '../types/leads';
import {formatDistance} from '../utils/geo';
import {safeFetchJson} from '../utils/http';
import {buildTelHref, buildWhatsAppHref} from '../utils/phone';
import {computeLeadScore, determineQualificationStatus} from '../utils/scoring';
import {isSafeExternalUrl} from '../utils/security';
import {AssistantLanguage, AssistantTask, buildNonAiTemplate} from '../utils/templates';
import {buildManualVerificationSearchUrls, normalizeWebsiteUrl} from '../utils/website';

interface BusinessProfileModalProps {
  business: BusinessRecord;
  phones: PhoneNumberRecord[];
  crm?: CrmRecord;
  categories: CategoryDefinition[];
  onClose: () => void;
  onUpdated: () => Promise<void>;
}

const WEBSITE_STATUS_OPTIONS: WebsiteStatus[] = [
  'Official Website Found',
  'No Official Website Found',
  'Social Media Only',
  'Directory Listing Only',
  'Website Inaccessible',
  'Possible Outdated Website',
  'Verification Pending',
  'Insufficient Evidence',
];

const CRM_STAGE_OPTIONS: CrmStage[] = [
  'New',
  'Verification Pending',
  'Qualified',
  'Contacted',
  'No Response',
  'Interested',
  'Meeting Scheduled',
  'Proposal Sent',
  'Negotiation',
  'Converted',
  'Not Interested',
  'Invalid',
  'Do Not Contact',
];

export const BusinessProfileModal: React.FC<BusinessProfileModalProps> = ({
  business,
  phones,
  crm,
  categories,
  onClose,
  onUpdated,
}) => {
  const [sources, setSources] = useState<SourceRecord[]>([]);
  const [verifications, setVerifications] = useState<WebsiteVerificationRecord[]>([]);
  const [contactHistory, setContactHistory] = useState<ContactHistoryEntry[]>([]);
  const [copiedPhone, setCopiedPhone] = useState<string | null>(null);

  // Manual website verification state
  const [manualSiteStatus, setManualSiteStatus] = useState<WebsiteStatus>(business.websiteStatus);
  const [manualSiteUrl, setManualSiteUrl] = useState(business.officialWebsiteUrl ?? '');
  const [manualSiteNotes, setManualSiteNotes] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [probeFeedback, setProbeFeedback] = useState<string | null>(null);
  const [groundingResult, setGroundingResult] = useState<{
    mode: string;
    summary: string;
    groundingUrls: Array<{title: string; uri: string}>;
  } | null>(null);

  // CRM state
  const [crmStage, setCrmStage] = useState<CrmStage>(crm?.stage ?? 'New');
  const [crmNotes, setCrmNotes] = useState(crm?.notes ?? '');
  const [estimatedValue, setEstimatedValue] = useState(
    crm?.estimatedValueInr ? String(crm.estimatedValueInr) : ''
  );
  const [followUpDate, setFollowUpDate] = useState(
    crm?.nextFollowUpAt ? crm.nextFollowUpAt.slice(0, 10) : ''
  );
  const [selectedServices, setSelectedServices] = useState<XmaxService[]>(
    crm?.serviceRequirements ?? business.recommendedServices
  );

  // Sales assistant state
  const [assistantLang, setAssistantLang] = useState<AssistantLanguage>('English');
  const [assistantTask, setAssistantTask] = useState<AssistantTask>('WhatsApp Draft');
  const [draftText, setDraftText] = useState(() =>
    buildNonAiTemplate({
      business,
      phones,
      language: 'English',
      task: 'WhatsApp Draft',
    })
  );
  const [aiLoading, setAiLoading] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const [srcs, vers, hist] = await Promise.all([
        db.sources.where('businessId').equals(business.id).toArray(),
        db.website_verifications.where('businessId').equals(business.id).toArray(),
        db.contact_history.where('businessId').equals(business.id).reverse().sortBy('createdAt'),
      ]);
      setSources(srcs);
      setVerifications(vers);
      setContactHistory(hist);
    })();
  }, [business.id]);

  const primaryPhone = phones[0];
  const searchLinks = buildManualVerificationSearchUrls({
    name: business.name,
    area: business.primaryArea,
    phone: primaryPhone?.normalizedPhone,
  });

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedPhone(text);
      setTimeout(() => setCopiedPhone(null), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleSaveManualVerification = async () => {
    setVerifying(true);
    try {
      const now = new Date().toISOString();
      const parsed = normalizeWebsiteUrl(manualSiteUrl);
      const settings = await db.settings.get('default');

      const updated: BusinessRecord = {
        ...business,
        websiteStatus: manualSiteStatus,
        officialWebsiteUrl:
          manualSiteStatus === 'Official Website Found' && parsed.valid
            ? parsed.normalizedUrl
            : manualSiteUrl.trim() || null,
        websiteDomain: parsed.domain,
        websiteVerifiedAt: now,
        lastCheckedAt: now,
        updatedAt: now,
      };

      updated.qualificationStatus = determineQualificationStatus({
        name: updated.name,
        coordinateVerified: updated.coordinateVerified,
        withinRadius: true,
        hasCategory: updated.categoryIds.length > 0,
        phones,
        websiteStatus: updated.websiteStatus,
        doNotContact: updated.doNotContact,
      });

      const score = computeLeadScore({
        business: updated,
        phones,
        weights: settings?.scoringWeights,
      });
      updated.leadScore = score.total;
      updated.leadPriority = score.priority;
      updated.scoreBreakdown = score.breakdown;

      await db.businesses.put(updated);
      await db.website_verifications.put({
        id: `ver-${Date.now()}`,
        businessId: business.id,
        candidateUrl: updated.officialWebsiteUrl,
        normalizedDomain: parsed.domain,
        status: manualSiteStatus,
        evidenceSummary:
          manualSiteNotes.trim() || `Manually verified as "${manualSiteStatus}".`,
        searchUrls: searchLinks.map((s) => s.url),
        verifiedBy: 'manual_review',
        verifiedAt: now,
        notes: manualSiteNotes.trim() || undefined,
      });

      // Sync CRM stage if still New/Pending
      if (crmStage === 'New' || crmStage === 'Verification Pending') {
        const nextStage: CrmStage =
          updated.qualificationStatus === 'Qualified' ? 'Qualified' : crmStage;
        setCrmStage(nextStage);
        await db.crm_records.put({
          businessId: business.id,
          stage: nextStage,
          notes: crmNotes,
          estimatedValueInr: estimatedValue ? Number(estimatedValue) : null,
          serviceRequirements: selectedServices,
          nextFollowUpAt: followUpDate ? new Date(followUpDate).toISOString() : null,
          lastContactedAt: crm?.lastContactedAt ?? null,
          updatedAt: now,
        });
      }

      await logActivity('verification', `Updated website verification for "${business.name}" -> ${manualSiteStatus}`);
      setProbeFeedback('Verification saved with timestamp.');
      await onUpdated();
    } finally {
      setVerifying(false);
    }
  };

  const handleHttpProbe = async () => {
    const targetUrl = manualSiteUrl.trim() || business.rawWebsiteField || '';
    if (!targetUrl) {
      setProbeFeedback('Enter a candidate URL above to test reachability.');
      return;
    }
    setVerifying(true);
    setProbeFeedback('Checking URL reachability...');
    try {
      const res = await safeFetchJson<{
        reachable?: boolean;
        statusCode?: number;
        pageTitle?: string;
        finalUrl?: string;
        error?: string;
      }>('/api/verify/website', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({url: targetUrl}),
      });
      const data = res.data;
      if (!res.ok || !data) {
        setProbeFeedback(data?.error || res.errorText || 'Probe failed.');
      } else if (data.reachable) {
        setProbeFeedback(
          `Reachable (HTTP ${data.statusCode}) · Title: "${data.pageTitle || 'No title'}" · Final URL: ${data.finalUrl}`
        );
      } else {
        setProbeFeedback(`Website unreachable (${data.error || `HTTP ${data.statusCode}`}).`);
        setManualSiteStatus('Website Inaccessible');
      }
    } catch {
      setProbeFeedback('Network error running reachability probe.');
    } finally {
      setVerifying(false);
    }
  };

  const handleGeminiGroundingVerify = async (mode: 'search' | 'maps') => {
    setVerifying(true);
    setProbeFeedback(
      mode === 'search'
        ? 'Checking via Gemini Search Grounding...'
        : 'Checking via Gemini Maps Grounding...'
    );
    try {
      const res = await safeFetchJson<{
        available?: boolean;
        mode?: string;
        summary?: string;
        groundingUrls?: Array<{title: string; uri: string}>;
        error?: string;
      }>('/api/gemini/verify-website', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          name: business.name,
          area: business.primaryArea,
          phone: primaryPhone?.normalizedPhone ?? '',
          lat: business.lat,
          lng: business.lng,
          mode,
        }),
      });
      const data = res.data;
      if (!res.ok || !data?.available) {
        setProbeFeedback(
          data?.error || res.errorText || 'Gemini verification unavailable. Use manual Google Search links below.'
        );
        return;
      }

      setGroundingResult({
        mode: data.mode || mode,
        summary: data.summary || '',
        groundingUrls: data.groundingUrls || [],
      });

      await db.website_verifications.put({
        id: `ver-gem-${Date.now()}`,
        businessId: business.id,
        candidateUrl: manualSiteUrl || null,
        normalizedDomain: null,
        status: manualSiteStatus,
        evidenceSummary: (data.summary ?? '').slice(0, 400),
        searchUrls: searchLinks.map((s) => s.url),
        groundingUrls: data.groundingUrls || [],
        verifiedBy: mode === 'maps' ? 'gemini_maps_grounding' : 'gemini_search_grounding',
        verifiedAt: new Date().toISOString(),
      });
      setProbeFeedback('Grounding evidence recorded. Review summary and confirm status.');
      await onUpdated();
    } catch {
      setProbeFeedback('Unable to contact verification service.');
    } finally {
      setVerifying(false);
    }
  };

  const handleSaveCrm = async () => {
    const now = new Date().toISOString();
    await db.crm_records.put({
      businessId: business.id,
      stage: crmStage,
      notes: crmNotes,
      estimatedValueInr: estimatedValue ? Number(estimatedValue) : null,
      serviceRequirements: selectedServices,
      nextFollowUpAt: followUpDate ? new Date(followUpDate).toISOString() : null,
      lastContactedAt:
        crmStage === 'Contacted' ? now : crm?.lastContactedAt ?? null,
      updatedAt: now,
    });

    if (followUpDate) {
      await db.follow_ups.put({
        id: `fu-${business.id}`,
        businessId: business.id,
        businessName: business.name,
        dueAt: new Date(followUpDate).toISOString(),
        note: crmNotes || `Follow up with ${business.name}`,
        completed: false,
        createdAt: now,
      });
    }

    await logActivity('crm', `Updated CRM for ${business.name} (${crmStage})`);
    await onUpdated();
  };

  const handleLogContact = async (
    channel: ContactHistoryEntry['channel'],
    outcome: string
  ) => {
    const now = new Date().toISOString();
    const entry: ContactHistoryEntry = {
      id: `ch-${Date.now()}`,
      businessId: business.id,
      channel,
      outcome,
      notes: crmNotes || `${channel} initiated manually.`,
      createdAt: now,
    };
    await db.contact_history.put(entry);
    setContactHistory((prev) => [entry, ...prev]);

    if (crmStage === 'New' || crmStage === 'Qualified' || crmStage === 'Verification Pending') {
      setCrmStage('Contacted');
      await db.crm_records.put({
        businessId: business.id,
        stage: 'Contacted',
        notes: crmNotes,
        estimatedValueInr: estimatedValue ? Number(estimatedValue) : null,
        serviceRequirements: selectedServices,
        nextFollowUpAt: followUpDate ? new Date(followUpDate).toISOString() : null,
        lastContactedAt: now,
        updatedAt: now,
      });
    }
    await onUpdated();
  };

  const handleToggleDnc = async () => {
    const nextDnc = !business.doNotContact;
    const now = new Date().toISOString();
    await db.businesses.update(business.id, {
      doNotContact: nextDnc,
      qualificationStatus: nextDnc ? 'Excluded' : 'Potential',
      updatedAt: now,
    });
    if (nextDnc) {
      await db.do_not_contact.put({
        id: `dnc-${business.id}`,
        businessId: business.id,
        businessName: business.name,
        normalizedPhone: primaryPhone?.normalizedPhone,
        reason: 'Marked Do Not Contact by user',
        addedAt: now,
      });
      setCrmStage('Do Not Contact');
      await db.crm_records.put({
        businessId: business.id,
        stage: 'Do Not Contact',
        notes: crmNotes,
        estimatedValueInr: estimatedValue ? Number(estimatedValue) : null,
        serviceRequirements: selectedServices,
        nextFollowUpAt: null,
        lastContactedAt: crm?.lastContactedAt ?? null,
        updatedAt: now,
      });
    } else {
      await db.do_not_contact.delete(`dnc-${business.id}`);
    }
    await onUpdated();
  };

  const handleApplyTemplate = (lang: AssistantLanguage, task: AssistantTask) => {
    setAssistantLang(lang);
    setAssistantTask(task);
    setAiNotice(null);
    setDraftText(
      buildNonAiTemplate({
        business,
        phones,
        language: lang,
        task,
      })
    );
  };

  const handleGenerateAiDraft = async (deepThinking: boolean) => {
    setAiLoading(true);
    setAiNotice(null);
    try {
      const res = await safeFetchJson<{
        available?: boolean;
        model?: string;
        text?: string;
        error?: string;
      }>('/api/gemini/assist', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          business,
          language: assistantLang,
          task: assistantTask,
          deepThinking,
        }),
      });
      const data = res.data;
      if (!res.ok || !data?.available || !data.text) {
        setAiNotice(
          data?.error ||
            res.errorText ||
            'Gemini AI unavailable — showing editable non-AI agency template.'
        );
      } else {
        setDraftText(data.text);
        setAiNotice(
          `Generated with ${data.model}${deepThinking ? ' (High Thinking)' : ' (Low Latency)'}`
        );
      }
    } catch {
      setAiNotice('Gemini endpoint unreachable — editable template active.');
    } finally {
      setAiLoading(false);
    }
  };

  const whatsappHref = buildWhatsAppHref(primaryPhone?.whatsappDigits ?? null, draftText);
  const googleMapsUrl =
    business.lat !== null && business.lng !== null
      ? `https://www.google.com/maps/search/?api=1&query=${business.lat},${business.lng}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${business.name} ${business.primaryArea}`)}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2 sm:p-4 overflow-y-auto">
      <div className="w-full max-w-4xl max-h-[94vh] overflow-y-auto rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-[#0A0A0A] dark:text-white shadow-2xl">
        {/* Top Modal Header */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-lg font-bold truncate">{business.name}</h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              {business.categoryNames.join(', ')} · {business.primaryArea} ·{' '}
              <span className="font-mono tabular-nums">{formatDistance(business.distanceKm)}</span> · Score{' '}
              <span className="font-mono tabular-nums font-semibold text-[#E50914]">
                {business.leadScore}/100 ({business.leadPriority})
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close business profile"
            className="p-2 rounded-md text-neutral-500 hover:text-[#0A0A0A] dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-6">
          {/* Beginner 3-Step Workflow Guide */}
          <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#171717] p-3 text-xs">
            <p className="font-semibold text-[#0A0A0A] dark:text-white mb-2">
              Quick Lead Checklist (3 Simple Steps)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-neutral-600 dark:text-neutral-300">
              <div className="rounded border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] px-2.5 py-2">
                <span className="font-semibold text-[#E50914]">1. Check Website:</span> Use the Google links below to see if they already have an official site.
              </div>
              <div className="rounded border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] px-2.5 py-2">
                <span className="font-semibold text-[#E50914]">2. Save Status:</span> Choose their real website status and save your review.
              </div>
              <div className="rounded border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] px-2.5 py-2">
                <span className="font-semibold text-[#E50914]">3. Reach Out:</span> Call directly or send the ready-made WhatsApp message below.
              </div>
            </div>
          </div>

          {/* Manual Quick Actions Bar */}
          <div className="flex flex-wrap gap-2">
            {primaryPhone && (
              <a
                href={buildTelHref(primaryPhone.normalizedPhone)}
                onClick={() => handleLogContact('Phone Call', 'Manual call initiated')}
                className="inline-flex items-center gap-2 rounded-md bg-[#E50914] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#c80812] min-h-[44px]"
              >
                <Phone className="h-3.5 w-3.5" />
                Call {primaryPhone.normalizedPhone}
              </a>
            )}
            {whatsappHref && isSafeExternalUrl(whatsappHref) && (
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => handleLogContact('WhatsApp', 'Manual WhatsApp draft opened')}
                className="inline-flex items-center gap-2 rounded-md bg-[#16A34A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#15803d] min-h-[44px]"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                WhatsApp
              </a>
            )}
            {primaryPhone && (
              <button
                type="button"
                onClick={() => handleCopy(primaryPhone.normalizedPhone)}
                className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-xs font-medium min-h-[44px]"
              >
                {copiedPhone ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedPhone ? 'Copied' : 'Copy Number'}
              </button>
            )}
            <a
              href={googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-xs font-medium min-h-[44px]"
            >
              <MapPin className="h-3.5 w-3.5" />
              Google Maps
            </a>
            {isSafeExternalUrl(business.primarySourceUrl) && (
              <a
                href={business.primarySourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-xs font-medium min-h-[44px]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open Source
              </a>
            )}
            <button
              type="button"
              onClick={handleToggleDnc}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium min-h-[44px] ${
                business.doNotContact
                  ? 'border-[#E50914] bg-[#E50914]/15 text-[#E50914]'
                  : 'border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300'
              }`}
            >
              <Ban className="h-3.5 w-3.5" />
              {business.doNotContact ? 'Remove Do Not Contact' : 'Mark Do Not Contact'}
            </button>
          </div>

          {/* 2-Column Details + Website Verification */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Identity, Phones & Sources */}
            <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#171717] p-4 space-y-4">
              <h3 className="text-sm font-semibold">Identity, Contact & Source Evidence</h3>
              <dl className="space-y-2 text-xs">
                <div>
                  <dt className="text-neutral-500 dark:text-neutral-400">Address</dt>
                  <dd className="mt-0.5">{business.address || 'Not listed in source'}</dd>
                </div>
                <div>
                  <dt className="text-neutral-500 dark:text-neutral-400">Coordinates</dt>
                  <dd className="mt-0.5 font-mono tabular-nums">
                    {business.lat !== null && business.lng !== null
                      ? `${business.lat.toFixed(6)}, ${business.lng.toFixed(6)}`
                      : 'Unverified'}
                  </dd>
                </div>
                {business.openingHours && (
                  <div>
                    <dt className="text-neutral-500 dark:text-neutral-400">Opening Hours</dt>
                    <dd className="mt-0.5 font-mono">{business.openingHours}</dd>
                  </div>
                )}
              </dl>

              <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800">
                <p className="text-xs font-semibold mb-2">Recorded Phone Numbers ({phones.length})</p>
                {phones.length === 0 ? (
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    No public business phone number recorded in source data.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {phones.map((p) => (
                      <div
                        key={p.id}
                        className="rounded border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] p-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-semibold">{p.normalizedPhone}</span>
                          <span className="text-neutral-500">{p.verificationStatus}</span>
                        </div>
                        <p className="text-[11px] text-neutral-500 mt-0.5">
                          Original: {p.originalPhone} · Source: {p.source}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800">
                <p className="text-xs font-semibold mb-1.5">Score Breakdown ({business.leadScore}/100)</p>
                <div className="space-y-1.5">
                  {business.scoreBreakdown.map((item) => (
                    <div key={item.key} className="flex items-center justify-between text-[11px]">
                      <span className="text-neutral-600 dark:text-neutral-300" title={item.reason}>
                        {item.label}
                      </span>
                      <span className="font-mono tabular-nums font-medium">
                        {item.awarded}/{item.max}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800">
                <p className="text-xs font-semibold mb-1">Traceable Sources ({sources.length})</p>
                {sources.map((s) => (
                  <div key={s.id} className="text-[11px] text-neutral-500 dark:text-neutral-400 flex items-center justify-between gap-2 py-0.5">
                    <span>{s.provider}</span>
                    {isSafeExternalUrl(s.sourceUrl) && (
                      <a
                        href={s.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#E50914] hover:underline truncate max-w-[200px]"
                      >
                        {s.externalId}
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Official Website Verification Panel */}
            <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#171717] p-4 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Globe className="h-4 w-4 text-[#E50914]" />
                  Official Website Verification
                </h3>
                <span className="text-xs font-medium text-[#E50914]">{business.websiteStatus}</span>
              </div>

              <div className="flex flex-wrap gap-2">
                {searchLinks.map((link) => (
                  <a
                    key={link.label}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0A0A0A] px-2.5 py-1.5 text-[11px] font-medium hover:border-[#E50914]"
                  >
                    <Search className="h-3 w-3 text-[#E50914]" />
                    {link.label}
                  </a>
                ))}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={verifying}
                  onClick={() => handleGeminiGroundingVerify('search')}
                  className="inline-flex items-center gap-1.5 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0A0A0A] px-2.5 py-1.5 text-[11px] font-medium hover:border-[#E50914] disabled:opacity-50"
                >
                  <Sparkles className="h-3 w-3 text-[#E50914]" />
                  Verify via Search Grounding
                </button>
                <button
                  type="button"
                  disabled={verifying}
                  onClick={() => handleGeminiGroundingVerify('maps')}
                  className="inline-flex items-center gap-1.5 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0A0A0A] px-2.5 py-1.5 text-[11px] font-medium hover:border-[#E50914] disabled:opacity-50"
                >
                  <MapPin className="h-3 w-3 text-[#E50914]" />
                  Verify via Maps Grounding
                </button>
              </div>

              {probeFeedback && (
                <p className="text-xs text-neutral-700 dark:text-neutral-300 rounded border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] p-2.5">
                  {probeFeedback}
                </p>
              )}

              {groundingResult && (
                <div className="rounded border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] p-3 space-y-2 text-xs">
                  <p className="font-semibold">
                    {groundingResult.mode === 'maps' ? 'Maps Grounding Findings' : 'Search Grounding Findings'}
                  </p>
                  <p className="text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap leading-relaxed">
                    {groundingResult.summary}
                  </p>
                  {groundingResult.groundingUrls.length > 0 && (
                    <div className="pt-1 border-t border-neutral-200 dark:border-neutral-800 space-y-1">
                      <p className="text-[11px] text-neutral-500">Grounded References:</p>
                      {groundingResult.groundingUrls.map((g, i) =>
                        isSafeExternalUrl(g.uri) ? (
                          <a
                            key={`${g.uri}-${i}`}
                            href={g.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block text-[11px] text-[#E50914] hover:underline truncate"
                          >
                            {g.title || g.uri}
                          </a>
                        ) : null
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-3 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                <div>
                  <label className="block text-xs text-neutral-500 dark:text-neutral-400 mb-1">
                    Confirmed Website Status
                  </label>
                  <select
                    value={manualSiteStatus}
                    onChange={(e) => setManualSiteStatus(e.target.value as WebsiteStatus)}
                    className="w-full rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0A0A0A] px-3 py-2 text-xs"
                  >
                    {WEBSITE_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={manualSiteUrl}
                    onChange={(e) => setManualSiteUrl(e.target.value)}
                    placeholder="Candidate website URL (optional)"
                    className="flex-1 rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0A0A0A] px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    disabled={verifying}
                    onClick={handleHttpProbe}
                    className="rounded-md border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-xs font-medium hover:border-[#E50914]"
                  >
                    Test URL
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={manualSiteNotes}
                  onChange={(e) => setManualSiteNotes(e.target.value)}
                  placeholder="Supporting verification notes (e.g., 'Checked Google Search, only Justdial & Instagram found')"
                  className="w-full rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0A0A0A] px-3 py-2 text-xs"
                />
                <button
                  type="button"
                  disabled={verifying}
                  onClick={handleSaveManualVerification}
                  className="w-full rounded-md bg-[#E50914] py-2 text-xs font-semibold text-white hover:bg-[#c80812]"
                >
                  Save Verification Status
                </button>
              </div>

              {verifications.length > 0 && (
                <div className="text-[11px] text-neutral-500 dark:text-neutral-400 space-y-1 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                  <p className="font-semibold text-neutral-700 dark:text-neutral-300">
                    Verification Log ({verifications.length})
                  </p>
                  {verifications.slice(0, 3).map((v) => (
                    <p key={v.id}>
                      {v.status} ({v.verifiedBy}) — {new Date(v.verifiedAt).toLocaleDateString()}
                    </p>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* CRM & Sales Assistant */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* CRM Section */}
            <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#171717] p-4 space-y-3">
              <h3 className="text-sm font-semibold">CRM & Follow-Up Management</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-neutral-500 dark:text-neutral-400 mb-1">
                    CRM Stage
                  </label>
                  <select
                    value={crmStage}
                    onChange={(e) => setCrmStage(e.target.value as CrmStage)}
                    className="w-full rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0A0A0A] px-3 py-2 text-xs"
                  >
                    {CRM_STAGE_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 dark:text-neutral-400 mb-1">
                    Estimated Project Value (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={estimatedValue}
                    onChange={(e) => setEstimatedValue(e.target.value)}
                    placeholder="e.g. 25000"
                    className="w-full rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0A0A0A] px-3 py-2 text-xs font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-neutral-500 dark:text-neutral-400 mb-1">
                  In-App Follow-Up Date
                </label>
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-neutral-400" />
                  <input
                    type="date"
                    value={followUpDate}
                    onChange={(e) => setFollowUpDate(e.target.value)}
                    className="flex-1 rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0A0A0A] px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mb-1.5">
                  Recommended x.max Services
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {XMAX_SERVICES.map((svc) => {
                    const active = selectedServices.includes(svc);
                    return (
                      <button
                        key={svc}
                        type="button"
                        onClick={() =>
                          setSelectedServices((prev) =>
                            prev.includes(svc) ? prev.filter((x) => x !== svc) : [...prev, svc]
                          )
                        }
                        className={`rounded border px-2 py-1 text-[11px] transition-colors ${
                          active
                            ? 'border-[#E50914] bg-[#E50914]/15 text-[#E50914] font-medium'
                            : 'border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-400'
                        }`}
                      >
                        {svc}
                      </button>
                    );
                  })}
                </div>
              </div>

              <textarea
                rows={3}
                value={crmNotes}
                onChange={(e) => setCrmNotes(e.target.value)}
                placeholder="Call notes, decision maker name, objections, requirements..."
                className="w-full rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0A0A0A] px-3 py-2 text-xs"
              />

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleSaveCrm}
                  className="flex-1 rounded-md bg-[#0A0A0A] dark:bg-white text-white dark:text-[#0A0A0A] py-2 text-xs font-semibold hover:opacity-90"
                >
                  Save CRM Update
                </button>
                <button
                  type="button"
                  onClick={() => handleLogContact('Note', 'Marked contacted')}
                  className="rounded-md border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-xs font-medium"
                >
                  Mark Contacted
                </button>
              </div>

              {contactHistory.length > 0 && (
                <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 space-y-1 max-h-28 overflow-y-auto">
                  <p className="text-[11px] font-semibold">Contact History</p>
                  {contactHistory.map((h) => (
                    <p key={h.id} className="text-[11px] text-neutral-500">
                      {new Date(h.createdAt).toLocaleString()} · {h.channel}: {h.outcome}
                    </p>
                  ))}
                </div>
              )}
            </div>

            {/* Sales Assistant (Optional AI + Non-AI Templates) */}
            <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#171717] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Sales Outreach & Pitch Assistant</h3>
                <span className="text-[11px] text-neutral-500">Works with or without AI</span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={assistantLang}
                  onChange={(e) =>
                    handleApplyTemplate(e.target.value as AssistantLanguage, assistantTask)
                  }
                  aria-label="Outreach language"
                  className="rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0A0A0A] px-2.5 py-2 text-xs"
                >
                  <option value="English">English</option>
                  <option value="Kannada">Kannada</option>
                  <option value="Hindi">Hindi</option>
                </select>
                <select
                  value={assistantTask}
                  onChange={(e) =>
                    handleApplyTemplate(assistantLang, e.target.value as AssistantTask)
                  }
                  aria-label="Outreach format"
                  className="rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0A0A0A] px-2.5 py-2 text-xs"
                >
                  <option value="WhatsApp Draft">WhatsApp Draft</option>
                  <option value="Cold-Call Script">Cold-Call Script</option>
                  <option value="Introductory Sales Message">Introductory Sales Message</option>
                  <option value="Follow-Up Draft">Follow-Up Draft</option>
                  <option value="Proposal Introduction">Proposal Introduction</option>
                </select>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleApplyTemplate(assistantLang, assistantTask)}
                  className="rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0A0A0A] px-2.5 py-1.5 text-[11px] font-medium"
                >
                  Reset Template
                </button>
                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={() => handleGenerateAiDraft(false)}
                  className="rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0A0A0A] px-2.5 py-1.5 text-[11px] font-medium hover:border-[#E50914] disabled:opacity-50"
                >
                  {aiLoading ? 'Generating...' : 'AI Draft (Fast Lite)'}
                </button>
                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={() => handleGenerateAiDraft(true)}
                  className="rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0A0A0A] px-2.5 py-1.5 text-[11px] font-medium hover:border-[#E50914] disabled:opacity-50"
                >
                  {aiLoading ? 'Thinking...' : 'AI Deep Strategy'}
                </button>
              </div>

              {aiNotice && <p className="text-[11px] text-neutral-500 dark:text-neutral-400">{aiNotice}</p>}

              <textarea
                rows={8}
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                className="w-full rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0A0A0A] p-3 text-xs leading-relaxed"
              />

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => handleCopy(draftText)}
                  className="rounded-md border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-xs font-medium"
                >
                  Copy Draft
                </button>
                {whatsappHref && isSafeExternalUrl(whatsappHref) && (
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => handleLogContact('WhatsApp', 'Sent drafted WhatsApp message')}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#16A34A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#15803d]"
                  >
                    Send via WhatsApp
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
