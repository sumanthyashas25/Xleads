import React from 'react';
import {ArrowRight, Search} from 'lucide-react';
import {
  BusinessRecord,
  CrmRecord,
  PhoneNumberRecord,
  SearchJob,
} from '../types/leads';

interface DashboardViewProps {
  businesses: BusinessRecord[];
  phones: PhoneNumberRecord[];
  crmRecords: CrmRecord[];
  searchJobs: SearchJob[];
  onNavigate: (tab: 'discover' | 'leads' | 'crm') => void;
}

interface BarItem {
  label: string;
  count: number;
  accent?: boolean;
}

const HorizontalBarList: React.FC<{title: string; items: BarItem[]; emptyText: string}> = ({
  title,
  items,
  emptyText,
}) => {
  const max = Math.max(1, ...items.map((i) => i.count));

  return (
    <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-5">
      <h3 className="text-sm font-semibold text-[#0A0A0A] dark:text-white">{title}</h3>
      {items.length === 0 ? (
        <p className="mt-4 text-xs text-neutral-500 dark:text-neutral-400">{emptyText}</p>
      ) : (
        <div className="mt-4 space-y-3">
          {items.map((item) => (
            <div key={item.label} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-neutral-700 dark:text-neutral-300 truncate pr-3">
                  {item.label}
                </span>
                <span className="font-mono tabular-nums font-medium text-[#0A0A0A] dark:text-white shrink-0">
                  {item.count}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    item.accent ? 'bg-[#E50914]' : 'bg-neutral-500 dark:bg-neutral-400'
                  }`}
                  style={{width: `${Math.max(4, Math.round((item.count / max) * 100))}%`}}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  businesses,
  phones,
  crmRecords,
  searchJobs,
  onNavigate,
}) => {
  const totalBusinesses = businesses.length;
  const qualifiedLeads = businesses.filter((b) => b.qualificationStatus === 'Qualified').length;
  const potentialLeads = businesses.filter((b) => b.qualificationStatus === 'Potential').length;
  const verificationPending = businesses.filter(
    (b) => b.websiteStatus === 'Verification Pending' || b.qualificationStatus === 'Verification Pending'
  ).length;
  const withoutWebsite = businesses.filter(
    (b) =>
      b.websiteStatus === 'No Official Website Found' ||
      b.websiteStatus === 'Social Media Only' ||
      b.websiteStatus === 'Directory Listing Only'
  ).length;
  const bizWithPhone = new Set(
    phones.filter((p) => p.verificationStatus !== 'Unavailable').map((p) => p.businessId)
  ).size;
  const highPriority = businesses.filter((b) => b.leadPriority === 'High').length;

  const crmMap = new Map<string, CrmRecord>();
  for (const r of crmRecords) crmMap.set(r.businessId, r);

  const contactedCount = crmRecords.filter((r) =>
    ['Contacted', 'No Response', 'Interested', 'Meeting Scheduled', 'Proposal Sent', 'Negotiation', 'Converted'].includes(r.stage)
  ).length;
  const interestedCount = crmRecords.filter((r) =>
    ['Interested', 'Meeting Scheduled', 'Proposal Sent', 'Negotiation'].includes(r.stage)
  ).length;
  const convertedCount = crmRecords.filter((r) => r.stage === 'Converted').length;

  // Aggregations
  const catCounts = new Map<string, number>();
  const locCounts = new Map<string, number>();
  const webCounts = new Map<string, number>();

  for (const b of businesses) {
    for (const c of b.categoryNames) {
      catCounts.set(c, (catCounts.get(c) ?? 0) + 1);
    }
    const area = b.primaryArea || 'Unknown';
    locCounts.set(area, (locCounts.get(area) ?? 0) + 1);
    webCounts.set(b.websiteStatus, (webCounts.get(b.websiteStatus) ?? 0) + 1);
  }

  const categoryItems: BarItem[] = Array.from(catCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 7)
    .map(([label, count], idx) => ({label, count, accent: idx === 0}));

  const locationItems: BarItem[] = Array.from(locCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 7)
    .map(([label, count], idx) => ({label, count, accent: idx === 0}));

  const websiteItems: BarItem[] = Array.from(webCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([label, count]) => ({
      label,
      count,
      accent: label === 'No Official Website Found',
    }));

  const qualificationFunnel: BarItem[] =
    totalBusinesses === 0
      ? []
      : [
          {label: 'Discovered Total', count: totalBusinesses},
          {label: 'With Public Phone', count: bizWithPhone},
          {label: 'Verification Pending', count: verificationPending},
          {label: 'Potential Leads', count: potentialLeads},
          {label: 'Qualified Leads', count: qualifiedLeads, accent: true},
        ];

  const crmFunnel: BarItem[] =
    crmRecords.length === 0
      ? []
      : [
          {label: 'In Pipeline', count: crmRecords.length},
          {label: 'Contacted', count: contactedCount},
          {label: 'Interested / Active', count: interestedCount},
          {label: 'Converted Clients', count: convertedCount, accent: true},
        ];

  const kpis = [
    {label: 'Total Businesses', value: totalBusinesses},
    {label: 'Qualified Leads', value: qualifiedLeads, highlight: true},
    {label: 'Potential Leads', value: potentialLeads},
    {label: 'Verification Pending', value: verificationPending},
    {label: 'No Identifiable Website', value: withoutWebsite},
    {label: 'Public Phone Numbers', value: bizWithPhone},
    {label: 'High-Priority (80+)', value: highPriority},
    {label: 'Contacted', value: contactedCount},
    {label: 'Interested', value: interestedCount},
    {label: 'Converted', value: convertedCount, highlight: true},
  ];

  return (
    <div className="space-y-8">
      {/* Header & Empty-State Launch Banner */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-neutral-200 dark:border-neutral-800 pb-6">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-[#0A0A0A] dark:text-white text-balance">
            Agency Lead Operations
          </h1>
          <p className="mt-1.5 text-sm text-neutral-600 dark:text-neutral-400">
            Real-time metrics computed strictly from locally stored IndexedDB records for x.max Digital Marketing & Creative Agency.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('discover')}
            className="inline-flex items-center gap-2 rounded-md bg-[#E50914] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#c80812] transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
          >
            <Search className="h-4 w-4" />
            Discover Local Leads
          </button>
        </div>
      </div>

      {totalBusinesses === 0 && (
        <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-6 md:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="max-w-xl">
            <h2 className="text-lg font-semibold text-[#0A0A0A] dark:text-white">
              Ready to discover genuine businesses in South Bengaluru
            </h2>
            <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
              Your local database starts cleanly at zero — no fabricated statistics or sample leads are preloaded. Run your first OpenStreetMap Overpass search in Jigani (2 km radius) or import an existing CSV/XLSX list.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('discover')}
            className="inline-flex items-center gap-2 rounded-md border border-[#E50914] bg-[#E50914]/10 px-4 py-2.5 text-sm font-semibold text-[#E50914] hover:bg-[#E50914] hover:text-white transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
          >
            Launch Jigani Search
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 10 Real Calculated KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {kpis.map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-4"
          >
            <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">{kpi.label}</p>
            <p
              className={`mt-2 text-2xl font-bold font-mono tabular-nums ${
                kpi.highlight ? 'text-[#E50914]' : 'text-[#0A0A0A] dark:text-white'
              }`}
            >
              {kpi.value}
            </p>
          </div>
        ))}
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        <HorizontalBarList
          title="Leads by Category"
          items={categoryItems}
          emptyText="Run a discovery search to inspect category distribution."
        />
        <HorizontalBarList
          title="Leads by Location"
          items={locationItems}
          emptyText="No location counts recorded yet."
        />
        <HorizontalBarList
          title="Website Verification Status"
          items={websiteItems}
          emptyText="Website statuses will populate as businesses are discovered and verified."
        />
        <HorizontalBarList
          title="Lead Qualification Funnel"
          items={qualificationFunnel}
          emptyText="No businesses discovered yet."
        />
        <HorizontalBarList
          title="CRM Conversion Funnel"
          items={crmFunnel}
          emptyText="Start outreach in the CRM Pipeline to track conversion stages."
        />

        {/* Search History */}
        <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#0A0A0A] dark:text-white">
              Recent Search History
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('leads')}
              className="text-xs font-medium text-[#E50914] hover:underline"
            >
              View All Leads
            </button>
          </div>
          {searchJobs.length === 0 ? (
            <p className="mt-4 text-xs text-neutral-500 dark:text-neutral-400">
              No searches executed yet.
            </p>
          ) : (
            <div className="mt-4 divide-y divide-neutral-200 dark:divide-neutral-800">
              {searchJobs.slice(0, 5).map((job) => (
                <div key={job.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-[#0A0A0A] dark:text-white truncate">
                      {job.locationName} · {job.radiusKm} km
                    </p>
                    <p className="text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                      {job.categoryNames.length} categories · {job.status}
                    </p>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <p className="text-[#0A0A0A] dark:text-white font-semibold">
                      {job.businessesDiscovered} found
                    </p>
                    <p className="text-neutral-500 dark:text-neutral-400">
                      {job.qualifiedLeads} qual.
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
