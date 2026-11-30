import React, {useMemo, useState} from 'react';
import {
  Bookmark,
  Download,
  ExternalLink,
  Filter,
  Globe,
  LayoutGrid,
  Map as MapIcon,
  MessageSquare,
  Phone,
  Search,
  Sparkles,
  Table as TableIcon,
} from 'lucide-react';
import {db, logActivity} from '../db/database';
import {
  AppSettings,
  BusinessRecord,
  CategoryDefinition,
  CrmRecord,
  CrmStage,
  PhoneNumberRecord,
  SavedFilterPreset,
} from '../types/leads';
import {formatDistance} from '../utils/geo';
import {buildTelHref, buildWhatsAppHref} from '../utils/phone';
import {generateSafeCsv, generateSafeXlsxArrayBuffer, isSafeExternalUrl} from '../utils/security';
import {BusinessMap} from './BusinessMap';

interface LeadsExplorerViewProps {
  businesses: BusinessRecord[];
  phones: PhoneNumberRecord[];
  crmRecords: CrmRecord[];
  categories: CategoryDefinition[];
  settings: AppSettings;
  onSelectBusiness: (biz: BusinessRecord) => void;
  onDataChanged: () => Promise<void>;
}

const PAGE_SIZE = 25;

export const LeadsExplorerView: React.FC<LeadsExplorerViewProps> = ({
  businesses,
  phones,
  crmRecords,
  categories,
  settings,
  onSelectBusiness,
  onDataChanged,
}) => {
  const [viewMode, setViewMode] = useState<'table' | 'cards' | 'map'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'cards' : 'table'
  );
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  // Target Leads filter: online Google/source presence + phone + no website
  const [primeTargetOnly, setPrimeTargetOnly] = useState<boolean>(true);
  const [websiteFilter, setWebsiteFilter] = useState<string>('ALL');
  const [qualificationFilter, setQualificationFilter] = useState<string>('ALL');
  const [crmStageFilter, setCrmStageFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [areaFilter, setAreaFilter] = useState<string>('ALL');
  const [phoneOnly, setPhoneOnly] = useState<boolean>(false);
  const [mobileOnly, setMobileOnly] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<'score' | 'distance' | 'name' | 'checked'>('score');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkStage, setBulkStage] = useState<CrmStage>('Contacted');
  const [presetName, setPresetName] = useState('');

  const phonesByBiz = useMemo(() => {
    const map: Record<string, PhoneNumberRecord[]> = {};
    for (const p of phones) {
      if (!map[p.businessId]) map[p.businessId] = [];
      map[p.businessId].push(p);
    }
    return map;
  }, [phones]);

  const crmByBiz = useMemo(() => {
    const map: Record<string, CrmRecord> = {};
    for (const c of crmRecords) map[c.businessId] = c;
    return map;
  }, [crmRecords]);

  const uniqueAreas = useMemo(() => {
    return Array.from(new Set(businesses.map((b) => b.primaryArea).filter(Boolean))).sort();
  }, [businesses]);

  const filteredLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = businesses.filter((b) => {
      const bizPhones = phonesByBiz[b.id] ?? [];
      const hasPhone = bizPhones.length > 0;
      const hasOnlinePresence = Boolean(b.primarySourceUrl && b.primarySourceUrl.length > 0);
      const hasNoWebsite = b.websiteStatus === 'No Official Website Found' || !b.officialWebsiteUrl;

      // Prime Target: Google/online presence + phone + NO website
      if (primeTargetOnly) {
        if (!hasPhone) return false;
        if (!hasOnlinePresence) return false;
        if (!hasNoWebsite) return false;
      }

      if (q) {
        const hay = `${b.name} ${b.address} ${b.primaryArea} ${b.categoryNames.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (websiteFilter !== 'ALL' && b.websiteStatus !== websiteFilter) return false;
      if (qualificationFilter !== 'ALL' && b.qualificationStatus !== qualificationFilter) return false;
      const stage = crmByBiz[b.id]?.stage ?? 'New';
      if (crmStageFilter !== 'ALL' && stage !== crmStageFilter) return false;
      if (categoryFilter !== 'ALL' && !b.categoryIds.includes(categoryFilter)) return false;
      if (areaFilter !== 'ALL' && b.primaryArea !== areaFilter) return false;
      if (phoneOnly && !hasPhone) return false;
      if (mobileOnly && !bizPhones.some((p) => p.type === 'mobile')) return false;
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'score') return b.leadScore - a.leadScore;
      if (sortBy === 'distance') return (a.distanceKm ?? 999) - (b.distanceKm ?? 999);
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      return b.lastCheckedAt.localeCompare(a.lastCheckedAt);
    });

    return list;
  }, [
    businesses,
    primeTargetOnly,
    searchQuery,
    websiteFilter,
    qualificationFilter,
    crmStageFilter,
    categoryFilter,
    areaFilter,
    phoneOnly,
    mobileOnly,
    sortBy,
    crmByBiz,
    phonesByBiz,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredLeads.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedLeads = filteredLeads.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectPage = () => {
    const pageIds = pagedLeads.map((b) => b.id);
    const allSelected = pageIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const handleBulkStageUpdate = async () => {
    if (selectedIds.length === 0) return;
    const now = new Date().toISOString();
    for (const id of selectedIds) {
      const existing = crmByBiz[id];
      await db.crm_records.put({
        businessId: id,
        stage: bulkStage,
        notes: existing?.notes ?? '',
        estimatedValueInr: existing?.estimatedValueInr ?? null,
        serviceRequirements: existing?.serviceRequirements ?? [],
        nextFollowUpAt: existing?.nextFollowUpAt ?? null,
        lastContactedAt: bulkStage === 'Contacted' ? now : existing?.lastContactedAt ?? null,
        updatedAt: now,
      });
    }
    await logActivity('crm', `Bulk updated ${selectedIds.length} lead(s) to "${bulkStage}".`);
    setSelectedIds([]);
    await onDataChanged();
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleExport = async (format: 'csv' | 'xlsx', scope: 'filtered' | 'selected' | 'qualified') => {
    let target = filteredLeads;
    if (scope === 'selected') {
      target = businesses.filter((b) => selectedIds.includes(b.id));
    } else if (scope === 'qualified') {
      target = businesses.filter((b) => b.qualificationStatus === 'Qualified');
    }
    if (target.length === 0) return;

    const rows = target.map((business) => ({
      business,
      phones: phonesByBiz[business.id] ?? [],
      crm: crmByBiz[business.id],
    }));

    const stamp = new Date().toISOString().slice(0, 10);
    if (format === 'csv') {
      const csv = generateSafeCsv(rows);
      triggerDownload(new Blob([csv], {type: 'text/csv;charset=utf-8;'}), `xmax-leads-${scope}-${stamp}.csv`);
    } else {
      const buf = generateSafeXlsxArrayBuffer(rows);
      triggerDownload(
        new Blob([buf], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
        `xmax-leads-${scope}-${stamp}.xlsx`
      );
    }
    await logActivity('export', `Exported ${target.length} lead(s) as ${format.toUpperCase()} (${scope}).`);
  };

  const handleSavePreset = async () => {
    if (!presetName.trim()) return;
    const preset: SavedFilterPreset = {
      id: `flt-${Date.now()}`,
      name: presetName.trim(),
      searchQuery,
      websiteStatus: websiteFilter,
      qualificationStatus: qualificationFilter,
      crmStage: crmStageFilter,
      categoryId: categoryFilter,
      phoneOnly,
    };
    await db.settings.update('default', {
      savedFilters: [...(settings.savedFilters ?? []), preset],
    });
    setPresetName('');
    await onDataChanged();
  };

  const applyPreset = (p: SavedFilterPreset) => {
    setSearchQuery(p.searchQuery);
    setWebsiteFilter(p.websiteStatus);
    setQualificationFilter(p.qualificationStatus);
    setCrmStageFilter(p.crmStage);
    setCategoryFilter(p.categoryId);
    setPhoneOnly(p.phoneOnly);
    setPrimeTargetOnly(false);
    setPage(1);
  };

  const mapCenter = useMemo(() => {
    const firstWithCoords = filteredLeads.find((b) => b.lat !== null && b.lng !== null);
    return {
      lat: firstWithCoords?.lat ?? 12.7824,
      lng: firstWithCoords?.lng ?? 77.6431,
      name: areaFilter !== 'ALL' ? areaFilter : firstWithCoords?.primaryArea ?? 'Jigani',
    };
  }, [filteredLeads, areaFilter]);

  return (
    <div className="space-y-6">
      {/* Top Header & View Modes */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-neutral-200 dark:border-neutral-800 pb-5">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#E50914] bg-[#E50914]/10 dark:bg-[#E50914]/20 px-2 py-0.5 rounded border border-[#E50914]/20">
              Agency Leads
            </span>
            {primeTargetOnly && (
              <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                • Target: Google Page + Phone + No Website
              </span>
            )}
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#0A0A0A] dark:text-white">
            Lead Database ({filteredLeads.length} / {businesses.length})
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-neutral-600 dark:text-neutral-400">
            Reach out via 1-tap WhatsApp and direct phone calls with customized agency pitch scripts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* View Mode Switcher */}
          <div className="inline-flex rounded-xl border border-neutral-300 dark:border-neutral-700 p-1 bg-white dark:bg-[#1A1A1A] shadow-xs">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                viewMode === 'table' ? 'bg-[#E50914] text-white shadow-xs' : 'text-neutral-600 dark:text-neutral-300'
              }`}
            >
              <TableIcon className="h-3.5 w-3.5" />
              Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                viewMode === 'cards' ? 'bg-[#E50914] text-white shadow-xs' : 'text-neutral-600 dark:text-neutral-300'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Cards
            </button>
            <button
              type="button"
              onClick={() => setViewMode('map')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                viewMode === 'map' ? 'bg-[#E50914] text-white shadow-xs' : 'text-neutral-600 dark:text-neutral-300'
              }`}
            >
              <MapIcon className="h-3.5 w-3.5" />
              Map
            </button>
          </div>

          <button
            type="button"
            disabled={filteredLeads.length === 0}
            onClick={() => handleExport('csv', selectedIds.length > 0 ? 'selected' : 'filtered')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#1A1A1A] px-3.5 py-2 text-xs font-semibold shadow-xs disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5 text-[#E50914]" />
            Export CSV ({selectedIds.length > 0 ? selectedIds.length : filteredLeads.length})
          </button>
          <button
            type="button"
            disabled={filteredLeads.length === 0}
            onClick={() => handleExport('xlsx', selectedIds.length > 0 ? 'selected' : 'filtered')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#1A1A1A] px-3.5 py-2 text-xs font-semibold shadow-xs disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5 text-[#E50914]" />
            Export XLSX
          </button>
        </div>
      </div>

      {/* Target Leads & Quick Filter Toolbar */}
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121212] p-4 sm:p-5 space-y-3.5 shadow-sm">
        {/* Prominent Quick Filter Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setPrimeTargetOnly(true);
              setWebsiteFilter('ALL');
              setQualificationFilter('ALL');
              setPhoneOnly(false);
              setMobileOnly(false);
              setCrmStageFilter('ALL');
              setPage(1);
            }}
            className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition-all min-h-[38px] flex items-center gap-1.5 ${
              primeTargetOnly
                ? 'border-[#E50914] bg-[#E50914] text-white shadow-sm'
                : 'border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1A1A1A] text-neutral-700 dark:text-neutral-300 hover:border-[#E50914]'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Prime Targets (Google + Phone + No Website)
          </button>

          <button
            type="button"
            onClick={() => {
              setPrimeTargetOnly(false);
              setMobileOnly((prev) => !prev);
              setPage(1);
            }}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-all min-h-[38px] ${
              !primeTargetOnly && mobileOnly
                ? 'border-[#E50914] bg-[#E50914]/15 text-[#E50914]'
                : 'border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300'
            }`}
          >
            Mobile Telecall Ready
          </button>

          <button
            type="button"
            onClick={() => {
              setPrimeTargetOnly(false);
              setPhoneOnly((prev) => !prev);
              setPage(1);
            }}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-all min-h-[38px] ${
              !primeTargetOnly && phoneOnly
                ? 'border-[#E50914] bg-[#E50914]/15 text-[#E50914]'
                : 'border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300'
            }`}
          >
            Has Phone
          </button>

          <button
            type="button"
            onClick={() => {
              setPrimeTargetOnly(false);
              setWebsiteFilter((prev) =>
                prev === 'No Official Website Found' ? 'ALL' : 'No Official Website Found'
              );
              setPage(1);
            }}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-all min-h-[38px] ${
              !primeTargetOnly && websiteFilter === 'No Official Website Found'
                ? 'border-[#E50914] bg-[#E50914]/15 text-[#E50914]'
                : 'border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300'
            }`}
          >
            No Website Yet
          </button>

          <button
            type="button"
            onClick={() => {
              setPrimeTargetOnly(false);
              setWebsiteFilter('ALL');
              setQualificationFilter('ALL');
              setPhoneOnly(false);
              setMobileOnly(false);
              setCrmStageFilter('ALL');
              setPage(1);
            }}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-all min-h-[38px] ${
              !primeTargetOnly &&
              websiteFilter === 'ALL' &&
              qualificationFilter === 'ALL' &&
              !phoneOnly &&
              !mobileOnly &&
              crmStageFilter === 'ALL'
                ? 'border-[#E50914] bg-[#E50914]/15 text-[#E50914]'
                : 'border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300'
            }`}
          >
            All Found Leads ({businesses.length})
          </button>
        </div>

        {/* Search Input Bar */}
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search name, address, area, or category..."
              className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1A1A1A] text-xs text-[#0A0A0A] dark:text-white focus:outline-none focus:border-[#E50914] min-h-[42px]"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowAdvancedFilters((v) => !v)}
            className="md:hidden inline-flex items-center justify-center gap-1.5 rounded-xl border border-neutral-300 dark:border-neutral-700 px-3.5 py-2 text-xs font-semibold min-h-[42px]"
          >
            <Filter className="h-3.5 w-3.5 text-[#E50914]" />
            {showAdvancedFilters ? 'Hide Filters' : 'More Filters'}
          </button>
        </div>

        {/* Detailed Secondary Filters */}
        <div className={`${showAdvancedFilters ? 'space-y-3' : 'hidden md:block space-y-3'}`}>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <select
              value={websiteFilter}
              onChange={(e) => {
                setWebsiteFilter(e.target.value);
                setPrimeTargetOnly(false);
                setPage(1);
              }}
              aria-label="Filter by website status"
              className="rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1A1A1A] px-3 py-2 text-xs font-medium text-[#0A0A0A] dark:text-white"
            >
              <option value="ALL">All Website Statuses</option>
              <option value="No Official Website Found">No Official Website Found</option>
              <option value="Verification Pending">Verification Pending</option>
              <option value="Official Website Found">Official Website Found</option>
              <option value="Social Media Only">Social Media Only</option>
              <option value="Directory Listing Only">Directory Listing Only</option>
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by category"
              className="rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1A1A1A] px-3 py-2 text-xs font-medium text-[#0A0A0A] dark:text-white"
            >
              <option value="ALL">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              value={areaFilter}
              onChange={(e) => {
                setAreaFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by area"
              className="rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1A1A1A] px-3 py-2 text-xs font-medium text-[#0A0A0A] dark:text-white"
            >
              <option value="ALL">All Areas</option>
              {uniqueAreas.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'score' | 'distance' | 'name' | 'checked')}
              aria-label="Sort results"
              className="rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1A1A1A] px-3 py-2 text-xs font-medium text-[#0A0A0A] dark:text-white"
            >
              <option value="score">Sort: Lead Score (Highest)</option>
              <option value="distance">Sort: Distance (Closest)</option>
              <option value="name">Sort: Business Name</option>
              <option value="checked">Sort: Recently Checked</option>
            </select>
          </div>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="rounded-xl border border-[#E50914]/50 bg-[#E50914]/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="font-bold">{selectedIds.length} lead(s) selected</span>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={bulkStage}
              onChange={(e) => setBulkStage(e.target.value as CrmStage)}
              aria-label="Bulk CRM stage"
              className="rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0A0A0A] px-3 py-1.5 text-xs font-medium"
            >
              <option value="Qualified">Qualified</option>
              <option value="Contacted">Contacted</option>
              <option value="Interested">Interested</option>
              <option value="Not Interested">Not Interested</option>
              <option value="Do Not Contact">Do Not Contact</option>
            </select>
            <button
              type="button"
              onClick={handleBulkStageUpdate}
              className="rounded-lg bg-[#E50914] px-3.5 py-1.5 font-bold text-white shadow-xs"
            >
              Apply Stage
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-neutral-600 dark:text-neutral-300 hover:underline px-2 font-medium"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Results View */}
      {filteredLeads.length === 0 ? (
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121212] p-10 text-center space-y-3">
          <p className="text-base font-bold text-[#0A0A0A] dark:text-white">
            No matching business records found.
          </p>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-md mx-auto">
            {primeTargetOnly
              ? 'No leads matching the strict "Google Page + Phone + No Website" filter in this view. Tap "All Found Leads" above or run a 5 km discovery search.'
              : 'Adjust your search filters or run a 5 km discovery search in South Bengaluru.'}
          </p>
          {primeTargetOnly && (
            <button
              type="button"
              onClick={() => setPrimeTargetOnly(false)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#E50914] px-4 py-2 text-xs font-bold text-white hover:bg-[#c80812]"
            >
              View All Found Leads
            </button>
          )}
        </div>
      ) : viewMode === 'map' ? (
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121212] p-4 shadow-sm">
          <BusinessMap
            centerLat={mapCenter.lat}
            centerLng={mapCenter.lng}
            locationName={mapCenter.name}
            radiusKm={5}
            businesses={filteredLeads}
            onSelectBusiness={onSelectBusiness}
            heightClass="h-[540px]"
          />
        </div>
      ) : viewMode === 'cards' ? (
        /* Modern Cards Grid */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {pagedLeads.map((biz) => {
            const bizPhones = phonesByBiz[biz.id] ?? [];
            const primary = bizPhones[0];
            const crmStage = crmByBiz[biz.id]?.stage ?? 'New';
            const isNoWebsite = biz.websiteStatus === 'No Official Website Found' || !biz.officialWebsiteUrl;
            const waHref = buildWhatsAppHref(
              primary?.whatsappDigits ?? null,
              `Hello ${biz.name}, I came across your business online in ${biz.primaryArea}. I noticed you do not have an official website yet. At x.max Creative Agency, we build high-converting websites and digital marketing for local brands. Can we share a quick portfolio preview with you?`
            );

            return (
              <div
                key={biz.id}
                className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121212] p-5 flex flex-col justify-between gap-4 shadow-sm hover:border-[#E50914]/50 transition-all"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onSelectBusiness(biz)}
                      className="text-left text-base font-bold text-[#0A0A0A] dark:text-white hover:text-[#E50914] transition-colors leading-snug"
                    >
                      {biz.name}
                    </button>
                    <span className="font-mono tabular-nums text-xs font-bold text-[#E50914] bg-[#E50914]/10 px-2 py-0.5 rounded-full shrink-0">
                      {biz.leadScore}/100
                    </span>
                  </div>

                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    {biz.categoryNames.join(', ')} · {biz.primaryArea} ·{' '}
                    <span className="font-mono tabular-nums">{formatDistance(biz.distanceKm)}</span>
                  </p>

                  {/* Highlights / Badges */}
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    {isNoWebsite ? (
                      <span className="font-bold text-[#E50914] bg-[#E50914]/10 dark:bg-[#E50914]/20 px-2 py-0.5 rounded-full border border-[#E50914]/20">
                        🎯 No Website (Prime Lead)
                      </span>
                    ) : (
                      <span className="font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full">
                        Has Website
                      </span>
                    )}

                    {isSafeExternalUrl(biz.primarySourceUrl) && (
                      <a
                        href={biz.primarySourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-neutral-600 dark:text-neutral-300 bg-neutral-100 dark:bg-[#1E1E1E] px-2 py-0.5 rounded-full hover:text-[#E50914]"
                      >
                        <Globe className="h-3 w-3" />
                        {biz.sourceSummary.includes('Google Maps')
                          ? 'Google Maps Page'
                          : biz.sourceSummary.includes('Google Search')
                          ? 'Google Search'
                          : biz.sourceSummary || 'Source'}
                        <ExternalLink className="h-2.5 w-2.5 opacity-60" />
                      </a>
                    )}

                    <span className="font-mono text-neutral-500 dark:text-neutral-400 bg-neutral-100 dark:bg-[#1E1E1E] px-2 py-0.5 rounded-full">
                      CRM: {crmStage}
                    </span>
                  </div>

                  {primary && (
                    <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1A1A1A] p-2.5 flex items-center justify-between text-xs font-mono">
                      <span className="font-bold text-[#0A0A0A] dark:text-white">
                        {primary.normalizedPhone}
                      </span>
                      <span className="text-[10px] uppercase font-semibold text-neutral-500">
                        {primary.type}
                      </span>
                    </div>
                  )}
                </div>

                {/* 1-tap Outreach Actions */}
                <div className="flex items-center gap-2 pt-3 border-t border-neutral-200 dark:border-neutral-800">
                  {primary && (
                    <a
                      href={buildTelHref(primary.normalizedPhone)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#E50914] px-3 py-2.5 text-xs font-bold text-white hover:bg-[#c80812] shadow-xs min-h-[44px]"
                    >
                      <Phone className="h-4 w-4" />
                      Call
                    </a>
                  )}
                  {waHref && isSafeExternalUrl(waHref) && (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#16A34A] px-3 py-2.5 text-xs font-bold text-white hover:bg-[#15803d] shadow-xs min-h-[44px]"
                    >
                      <MessageSquare className="h-4 w-4" />
                      WhatsApp
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => onSelectBusiness(biz)}
                    className="rounded-xl border border-neutral-300 dark:border-neutral-700 px-3.5 py-2.5 text-xs font-bold hover:border-[#E50914] min-h-[44px]"
                  >
                    Pitch
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* High-Density Modern Table */
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121212] overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#181818] text-neutral-500 dark:text-neutral-400">
                <tr>
                  <th className="p-3.5 w-8">
                    <input
                      type="checkbox"
                      aria-label="Select all on page"
                      checked={
                        pagedLeads.length > 0 &&
                        pagedLeads.every((b) => selectedIds.includes(b.id))
                      }
                      onChange={toggleSelectPage}
                      className="accent-[#E50914]"
                    />
                  </th>
                  <th className="p-3.5 font-bold">Business Name</th>
                  <th className="p-3.5 font-bold">Category</th>
                  <th className="p-3.5 font-bold">Area</th>
                  <th className="p-3.5 font-bold text-right">Distance</th>
                  <th className="p-3.5 font-bold">Phone Number</th>
                  <th className="p-3.5 font-bold">Website Status</th>
                  <th className="p-3.5 font-bold">Online Page</th>
                  <th className="p-3.5 font-bold text-right">Score</th>
                  <th className="p-3.5 font-bold">CRM Stage</th>
                  <th className="p-3.5 font-bold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {pagedLeads.map((biz) => {
                  const primary = (phonesByBiz[biz.id] ?? [])[0];
                  const stage = crmByBiz[biz.id]?.stage ?? 'New';
                  const waHref = buildWhatsAppHref(
                    primary?.whatsappDigits ?? null,
                    `Hello ${biz.name}, I found your listing online in ${biz.primaryArea}. Are you looking to launch an official website for your business?`
                  );

                  return (
                    <tr
                      key={biz.id}
                      className="hover:bg-neutral-50 dark:hover:bg-neutral-900/60 transition-colors"
                    >
                      <td className="p-3.5">
                        <input
                          type="checkbox"
                          aria-label={`Select ${biz.name}`}
                          checked={selectedIds.includes(biz.id)}
                          onChange={() => toggleSelect(biz.id)}
                          className="accent-[#E50914]"
                        />
                      </td>
                      <td className="p-3.5 font-semibold text-[#0A0A0A] dark:text-white max-w-[200px]">
                        <button
                          type="button"
                          onClick={() => onSelectBusiness(biz)}
                          className="text-left hover:text-[#E50914] truncate block w-full"
                        >
                          {biz.name}
                        </button>
                      </td>
                      <td className="p-3.5 text-neutral-600 dark:text-neutral-300 max-w-[140px] truncate">
                        {biz.categoryNames.join(', ')}
                      </td>
                      <td className="p-3.5 text-neutral-600 dark:text-neutral-300 whitespace-nowrap">
                        {biz.primaryArea}
                      </td>
                      <td className="p-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatDistance(biz.distanceKm)}
                      </td>
                      <td className="p-3.5 font-mono tabular-nums whitespace-nowrap">
                        {primary ? (
                          <span className="font-semibold">{primary.normalizedPhone}</span>
                        ) : (
                          <span className="text-neutral-400">Missing</span>
                        )}
                      </td>
                      <td className="p-3.5 whitespace-nowrap">
                        <span
                          className={
                            biz.websiteStatus === 'No Official Website Found'
                              ? 'text-[#E50914] font-bold'
                              : biz.websiteStatus === 'Official Website Found'
                              ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                              : 'text-neutral-600 dark:text-neutral-300'
                          }
                        >
                          {biz.websiteStatus}
                        </span>
                      </td>
                      <td className="p-3.5 whitespace-nowrap">
                        {isSafeExternalUrl(biz.primarySourceUrl) ? (
                          <a
                            href={biz.primarySourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#E50914] hover:underline"
                          >
                            {biz.sourceSummary.includes('Google Maps')
                              ? 'Google Maps'
                              : biz.sourceSummary.includes('Google Search')
                              ? 'Google Search'
                              : biz.sourceSummary || 'Source'}
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          <span className="text-neutral-500">{biz.sourceSummary}</span>
                        )}
                      </td>
                      <td className="p-3.5 text-right font-mono tabular-nums font-bold text-[#E50914]">
                        {biz.leadScore}
                      </td>
                      <td className="p-3.5 whitespace-nowrap text-neutral-600 dark:text-neutral-300 font-medium">
                        {stage}
                      </td>
                      <td className="p-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          {primary && (
                            <a
                              href={buildTelHref(primary.normalizedPhone)}
                              title="Call"
                              className="p-1.5 rounded-lg text-neutral-500 hover:text-[#E50914] hover:bg-neutral-100 dark:hover:bg-[#1E1E1E]"
                            >
                              <Phone className="h-3.5 w-3.5" />
                            </a>
                          )}
                          {waHref && isSafeExternalUrl(waHref) && (
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="WhatsApp"
                              className="p-1.5 rounded-lg text-neutral-500 hover:text-emerald-500 hover:bg-neutral-100 dark:hover:bg-[#1E1E1E]"
                            >
                              <MessageSquare className="h-3.5 w-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => onSelectBusiness(biz)}
                            className="text-xs font-bold text-[#E50914] hover:underline px-1"
                          >
                            Pitch
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-neutral-600 dark:text-neutral-400 pt-2">
          <span className="font-mono tabular-nums font-semibold">
            Page {safePage} of {totalPages} ({filteredLeads.length} leads)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-xl border border-neutral-300 dark:border-neutral-700 px-3.5 py-2 font-semibold disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-xl border border-neutral-300 dark:border-neutral-700 px-3.5 py-2 font-semibold disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
