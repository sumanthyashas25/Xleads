import React, {useMemo, useState} from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Coffee,
  Crosshair,
  ExternalLink,
  MapPin,
  Package,
  Pause,
  PhoneCall,
  Play,
  Plus,
  RefreshCw,
  Search,
  Shirt,
  Sparkles,
  Upload,
  UtensilsCrossed,
  XCircle,
} from 'lucide-react';
import {CATEGORY_GROUPS, DEFAULT_SELECTED_CATEGORY_IDS} from '../data/categories';
import {DEFAULT_LOCATION_ID} from '../data/locations';
import {db, logActivity} from '../db/database';
import {
  cancelSearchJob,
  createManualBusinessEntry,
  createSearchJob,
  geocodeLocationQuery,
  pauseSearchJob,
  retryFailedBatches,
  runSearchJob,
} from '../services/discoveryEngine';
import {importLeadsFromFile} from '../services/importers';
import {
  BusinessRecord,
  CategoryDefinition,
  LocationRecord,
  RadiusKm,
  SearchJob,
} from '../types/leads';
import {BusinessMap} from './BusinessMap';

interface DiscoveryViewProps {
  locations: LocationRecord[];
  categories: CategoryDefinition[];
  businesses: BusinessRecord[];
  searchJobs: SearchJob[];
  onDataChanged: () => Promise<void>;
  onSelectBusiness: (biz: BusinessRecord) => void;
  onNavigateToLeads?: () => void;
}

const TARGET_OPTIONS: Array<{label: string; value: number | 'max'}> = [
  {label: '25 leads', value: 25},
  {label: '50 leads', value: 50},
  {label: '100 leads', value: 100},
  {label: '250 leads', value: 250},
  {label: 'Maximum available', value: 'max'},
];

const POPULAR_BENGALURU_HUBS = [
  {id: 'loc-jigani', label: 'Jigani'},
  {id: 'loc-ecity-1', label: 'Electronic City'},
  {id: 'loc-btm-1', label: 'BTM Layout'},
  {id: 'loc-jp-nagar', label: 'JP Nagar'},
  {id: 'loc-bommasandra', label: 'Bommasandra'},
  {id: 'loc-koramangala', label: 'Koramangala'},
  {id: 'loc-indiranagar', label: 'Indiranagar'},
  {id: 'loc-hsr-layout', label: 'HSR Layout'},
];

export const DiscoveryView: React.FC<DiscoveryViewProps> = ({
  locations,
  categories,
  businesses,
  searchJobs,
  onDataChanged,
  onSelectBusiness,
  onNavigateToLeads,
}) => {
  // Location selection (default Jigani)
  const [selectedLocationId, setSelectedLocationId] = useState<string>(DEFAULT_LOCATION_ID);
  const [locationSearchQuery, setLocationSearchQuery] = useState('');
  const [customLocationInput, setCustomLocationInput] = useState('');
  const [showCustomLocation, setShowCustomLocation] = useState(false);
  const [geocodingLoading, setGeocodingLoading] = useState(false);
  const [geocodeError, setGeocodeError] = useState<string | null>(null);

  // Radius (default 5 km as requested by user)
  const [radiusKm, setRadiusKm] = useState<RadiusKm>(5);

  // Selected Categories (default: cafe, clothing brands, product brands, restaurant)
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>(
    DEFAULT_SELECTED_CATEGORY_IDS
  );
  const [showAllCategories, setShowAllCategories] = useState(false);
  const [categorySearch, setCategorySearch] = useState('');

  // Target & Filters (preconfigured for: Google page present + mobile number + no website)
  const [showAdvancedOptions, setShowAdvancedOptions] = useState(false);
  const [targetQualifiedCount, setTargetQualifiedCount] = useState<number | 'max'>(100);
  const [websiteFilter, setWebsiteFilter] = useState<'No Official Website Found' | 'All'>(
    'No Official Website Found'
  );
  const [phoneFilter, setPhoneFilter] = useState<
    'Indian Mobile Number Only' | 'Public Business Phone Available' | 'All'
  >('Indian Mobile Number Only');
  const [sourceMode, setSourceMode] = useState<'all' | 'places' | 'search'>('all');

  // Active search job & errors
  const [activeJob, setActiveJob] = useState<SearchJob | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [importStatus, setImportStatus] = useState<string | null>(null);

  // Manual business entry modal
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualAddress, setManualAddress] = useState('');
  const [manualWebsite, setManualWebsite] = useState('');
  const [manualCatId, setManualCatId] = useState(DEFAULT_SELECTED_CATEGORY_IDS[0]);

  // Active Location resolved record
  const activeLocation = useMemo(() => {
    return (
      locations.find((l) => l.id === selectedLocationId) ??
      locations[0] ?? {
        id: 'loc-jigani',
        name: 'Jigani',
        areaGroup: 'South Bengaluru',
        city: 'Bengaluru',
        state: 'Karnataka',
        country: 'India',
        lat: 12.7824,
        lng: 77.6431,
        coordinateVerified: true,
        source: 'preconfigured' as const,
        cachedAt: '',
      }
    );
  }, [locations, selectedLocationId]);

  const filteredLocations = useMemo(() => {
    const q = locationSearchQuery.trim().toLowerCase();
    if (!q) return locations;
    return locations.filter(
      (l) =>
        l.name.toLowerCase().includes(q) ||
        l.areaGroup.toLowerCase().includes(q) ||
        l.city.toLowerCase().includes(q)
    );
  }, [locations, locationSearchQuery]);

  const selectedCategories = useMemo(
    () => categories.filter((c) => selectedCategoryIds.includes(c.id)),
    [categories, selectedCategoryIds]
  );

  const mapBusinesses = useMemo(() => {
    return businesses.filter((b) => {
      if (b.searchLocationId === activeLocation.id) return true;
      if (b.lat !== null && b.lng !== null && activeLocation.lat !== null && activeLocation.lng !== null) {
        const dLat = Math.abs(b.lat - activeLocation.lat);
        const dLng = Math.abs(b.lng - activeLocation.lng);
        return dLat < 0.08 && dLng < 0.08;
      }
      return false;
    });
  }, [businesses, activeLocation]);

  const resumableJobs = useMemo(
    () => searchJobs.filter((j) => j.status === 'paused' || j.status === 'running' || j.status === 'queued'),
    [searchJobs]
  );

  // Core 4 default categories matching user instruction
  const coreCategoryCards = useMemo(() => {
    const icons: Record<string, React.ReactNode> = {
      'cat-cafes': <Coffee className="h-5 w-5 text-amber-500" />,
      'cat-clothing': <Shirt className="h-5 w-5 text-rose-500" />,
      'cat-product-brands': <Package className="h-5 w-5 text-indigo-500" />,
      'cat-restaurants': <UtensilsCrossed className="h-5 w-5 text-red-500" />,
    };

    const definitions = [
      {
        id: 'cat-cafes',
        name: 'Cafés',
        subtitle: 'Specialty coffee & eateries',
      },
      {
        id: 'cat-clothing',
        name: 'Clothing Brands',
        subtitle: 'Apparel, boutiques & fashion',
      },
      {
        id: 'cat-product-brands',
        name: 'Product Brands',
        subtitle: 'D2C, retail & merchandise',
      },
      {
        id: 'cat-restaurants',
        name: 'Restaurants',
        subtitle: 'Fine dining & local dining',
      },
    ];

    return definitions.map((def) => ({
      ...def,
      icon: icons[def.id],
      selected: selectedCategoryIds.includes(def.id),
    }));
  }, [selectedCategoryIds]);

  const toggleCategory = (id: string) => {
    setSelectedCategoryIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSelectAllCategories = () => {
    setSelectedCategoryIds(categories.map((c) => c.id));
  };

  const handleClearAllCategories = () => {
    setSelectedCategoryIds([]);
  };

  const handleSelectCoreOnly = () => {
    setSelectedCategoryIds([
      'cat-cafes',
      'cat-clothing',
      'cat-product-brands',
      'cat-restaurants',
    ]);
  };

  const handleResolveCustomLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customLocationInput.trim()) return;
    setGeocodingLoading(true);
    setGeocodeError(null);
    try {
      const resolved = await geocodeLocationQuery(customLocationInput);
      if (resolved.length === 0) {
        setGeocodeError('No Indian location matched that query. Try adding city/state (e.g., "Indiranagar, Bengaluru").');
      } else {
        await onDataChanged();
        setSelectedLocationId(resolved[0].id);
        setCustomLocationInput('');
        setShowCustomLocation(false);
      }
    } catch (err) {
      setGeocodeError(err instanceof Error ? err.message : 'Unable to resolve coordinates.');
    } finally {
      setGeocodingLoading(false);
    }
  };

  const handleUseLiveLocation = () => {
    if (!navigator.geolocation) {
      setGeocodeError('Geolocation is not supported by your browser.');
      return;
    }
    setGeocodingLoading(true);
    setGeocodeError(null);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          const lat = position.coords.latitude;
          const lng = position.coords.longitude;
          const now = new Date().toISOString();
          const customLoc: LocationRecord = {
            id: `loc-gps-${Date.now()}`,
            name: 'My Live Location',
            areaGroup: 'GPS Coordinates',
            city: 'Current Location',
            state: 'India',
            country: 'India',
            lat,
            lng,
            coordinateVerified: true,
            source: 'manual_pin',
            cachedAt: now,
          };
          await db.locations.put(customLoc);
          await onDataChanged();
          setSelectedLocationId(customLoc.id);
          await logActivity('search', `Pinpointed user live location: ${lat.toFixed(4)}, ${lng.toFixed(4)}.`);
        } catch (err) {
          setGeocodeError('Failed to save live location.');
        } finally {
          setGeocodingLoading(false);
        }
      },
      (error) => {
        setGeocodingLoading(false);
        setGeocodeError(`Unable to retrieve live location: ${error.message}`);
      },
      {timeout: 10000, enableHighAccuracy: true}
    );
  };

  const handleMapCenterChange = async (lat: number, lng: number) => {
    const now = new Date().toISOString();
    const customLoc: LocationRecord = {
      id: `loc-pin-${lat.toFixed(4)}-${lng.toFixed(4)}`,
      name: `Pinned (${lat.toFixed(3)}, ${lng.toFixed(3)})`,
      areaGroup: 'Custom Google Map Pin',
      city: activeLocation.city || 'Bengaluru',
      state: activeLocation.state || 'Karnataka',
      country: 'India',
      lat,
      lng,
      coordinateVerified: true,
      source: 'manual_pin',
      cachedAt: now,
    };
    await db.locations.put(customLoc);
    await onDataChanged();
    setSelectedLocationId(customLoc.id);
    await logActivity('search', `Pinned search center on Google Maps: ${lat.toFixed(4)}, ${lng.toFixed(4)}.`);
  };

  const handleStartSearch = async () => {
    setSearchError(null);
    try {
      const job = await createSearchJob({
        location: activeLocation,
        radiusKm,
        categories: selectedCategories,
        targetQualifiedCount,
        websiteFilter,
        phoneFilter,
        sourceMode,
      });
      setActiveJob(job);
      await onDataChanged();

      if (job.status === 'failed') {
        setSearchError(job.errorMessage ?? 'Cannot start search.');
        return;
      }

      const finalJob = await runSearchJob(job.id, (progress) => {
        setActiveJob(progress);
      });
      setActiveJob(finalJob);
      if (finalJob.status === 'failed' && finalJob.errorMessage) {
        setSearchError(finalJob.errorMessage);
      }
      await onDataChanged();
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Discovery search failed.');
    }
  };

  const handleResumeJob = async (jobId: string) => {
    setSearchError(null);
    try {
      const finalJob = await runSearchJob(jobId, (progress) => setActiveJob(progress));
      setActiveJob(finalJob);
      if (finalJob.status === 'failed' && finalJob.errorMessage) {
        setSearchError(finalJob.errorMessage);
      }
      await onDataChanged();
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Unable to resume job.');
    }
  };

  const handleRetryFailed = async (jobId: string) => {
    setSearchError(null);
    try {
      const finalJob = await retryFailedBatches(jobId, (progress) => setActiveJob(progress));
      setActiveJob(finalJob);
      if (finalJob.status === 'failed' && finalJob.errorMessage) {
        setSearchError(finalJob.errorMessage);
      }
      await onDataChanged();
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Retry failed.');
    }
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportStatus('Importing file...');
    try {
      const summary = await importLeadsFromFile(file);
      setImportStatus(
        `Imported ${summary.importedCount} leads (${summary.mergedDuplicates} duplicates merged, ${summary.skippedInvalid} skipped).`
      );
      await onDataChanged();
    } catch (err) {
      setImportStatus(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      e.target.value = '';
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualName.trim()) return;
    await createManualBusinessEntry({
      name: manualName,
      area: activeLocation.name,
      locationId: activeLocation.id,
      address: manualAddress,
      phoneRaw: manualPhone,
      websiteRaw: manualWebsite,
      categoryIds: manualCatId ? [manualCatId] : [],
      lat: activeLocation.lat,
      lng: activeLocation.lng,
    });
    setManualName('');
    setManualPhone('');
    setManualAddress('');
    setManualWebsite('');
    setShowManualModal(false);
    await onDataChanged();
  };

  const displayJob = activeJob ?? searchJobs[0] ?? null;
  const displayError = searchError || (displayJob?.status === 'failed' ? displayJob.errorMessage : null);

  return (
    <div className="space-y-6">
      {/* MK Consulting Rust Orange Industrial Editorial Hero Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-[#F97316]/30 bg-gradient-to-r from-[#1E0A00] via-[#431407] to-[#171717] p-6 sm:p-8 shadow-[0_20px_50px_rgba(194,65,12,0.25)] text-white">
        <div className="absolute top-0 right-0 w-[400px] h-[400px] bg-[#EA580C]/15 rounded-full blur-[120px] pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="flex items-center gap-3">
              <img
                src="/assets/xmax-logo-white.png"
                alt="Logo"
                className="h-8 w-auto object-contain"
              />
              <span className="text-xs font-bold tracking-widest uppercase text-[#F97316] bg-[#C2410C]/20 px-3 py-1 rounded-full border border-[#F97316]/40">
                Elite Marketing Studio
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl md:text-4xl font-extrabold tracking-tight text-white leading-tight">
              LEGAL &amp; MARKETING STUDIO FOR <br />
              <span className="bg-gradient-to-r from-[#EA580C] via-[#F97316] to-[#FDBA74] bg-clip-text text-transparent">
                HIGH-END CREATIVES &amp; ENTERPRISES
              </span>
            </h1>
            <p className="text-xs sm:text-sm text-white/70 leading-relaxed font-light">
              Target mid-range to high-end companies, fine dining, luxury brands, and premium clinics with zero-budget Google intelligence, 5 km live geolocation, and AI-powered outreach.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <label className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/40 hover:bg-black/60 px-4 py-3 text-xs font-semibold text-white cursor-pointer shadow-lg transition-all min-h-[44px] backdrop-blur-sm">
              <Upload className="h-4 w-4 text-[#F97316]" />
              Import CSV / Excel
              <input type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={handleFileImport} />
            </label>
            <button
              type="button"
              onClick={() => setShowManualModal(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-[#F97316]/40 bg-gradient-to-r from-[#C2410C] to-[#EA580C] px-4 py-3 text-xs font-bold text-white shadow-lg hover:shadow-xl transition-all min-h-[44px] cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Add Manually
            </button>
          </div>
        </div>
      </div>

      {importStatus && (
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] px-4 py-3 text-xs text-neutral-700 dark:text-neutral-300 flex items-center justify-between">
          <span>{importStatus}</span>
          <button type="button" onClick={() => setImportStatus(null)} className="text-[#E50914] font-medium">
            Dismiss
          </button>
        </div>
      )}

      {resumableJobs.length > 0 && (!activeJob || activeJob.status !== 'running') && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-amber-900 dark:text-amber-200">
            <p className="font-semibold">Paused Search Ready to Resume</p>
            <p className="mt-0.5">
              {resumableJobs[0].locationName} ({resumableJobs[0].radiusKm} km) — {resumableJobs[0].completedCategories}/{resumableJobs[0].totalCategories} categories searched.
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleResumeJob(resumableJobs[0].id)}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-amber-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-amber-700 shrink-0 min-h-[42px]"
          >
            <Play className="h-4 w-4" />
            Resume Search
          </button>
        </div>
      )}

      {/* Main 2-Column Responsive Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Search Configuration */}
        <div className="lg:col-span-6 space-y-5">
          {/* Step 1: Area & 5 km Radius */}
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121212] p-5 sm:p-6 space-y-4 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold tracking-tight text-[#0A0A0A] dark:text-white flex items-center gap-2">
                <MapPin className="h-4 w-4 text-[#E50914]" />
                1. Location &amp; Search Radius
              </h2>
              <span className="text-[11px] font-mono font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded">
                {activeLocation.coordinateVerified ? 'GPS Centered' : 'Unverified'}
              </span>
            </div>

            {/* Quick Bengaluru Hubs */}
            <div>
              <span className="block text-[11px] font-medium text-neutral-500 dark:text-neutral-400 mb-2">
                Quick Select South Bengaluru Areas
              </span>
              <div className="flex flex-wrap gap-1.5">
                {POPULAR_BENGALURU_HUBS.map((hub) => {
                  const active = hub.id === activeLocation.id;
                  return (
                    <button
                      key={hub.id}
                      type="button"
                      onClick={() => setSelectedLocationId(hub.id)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-all min-h-[36px] ${
                        active
                          ? 'border-[#E50914] bg-[#E50914] text-white shadow-sm'
                          : 'border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1A1A1A] text-neutral-700 dark:text-neutral-300 hover:border-[#E50914]'
                      }`}
                    >
                      {hub.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="location-select" className="block text-xs font-medium text-neutral-500 dark:text-neutral-400">
                Selected Location (All 29 Bengaluru Areas)
              </label>
              <select
                id="location-select"
                value={selectedLocationId}
                onChange={(e) => setSelectedLocationId(e.target.value)}
                className="w-full rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1A1A1A] px-3.5 py-2.5 text-sm font-semibold text-[#0A0A0A] dark:text-white focus:outline-none focus:border-[#E50914]"
              >
                {filteredLocations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name} — {loc.areaGroup}
                  </option>
                ))}
              </select>
            </div>

            {/* Custom Location Search & Live GPS Location */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={() => setShowCustomLocation((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F97316] hover:underline cursor-pointer"
              >
                <Crosshair className="h-3.5 w-3.5" />
                {showCustomLocation ? 'Hide custom search' : 'Search any other locality'}
              </button>

              <button
                type="button"
                onClick={handleUseLiveLocation}
                disabled={geocodingLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#C2410C]/20 border border-[#F97316]/40 text-[#F97316] text-xs font-semibold hover:bg-[#C2410C]/30 transition-colors cursor-pointer disabled:opacity-50"
              >
                <MapPin className="h-3.5 w-3.5" /> Use My Live GPS Location (5 km)
              </button>
            </div>

            {showCustomLocation && (
              <form onSubmit={handleResolveCustomLocation} className="mt-2.5 flex gap-2">
                <input
                  type="text"
                  value={customLocationInput}
                  onChange={(e) => setCustomLocationInput(e.target.value)}
                  placeholder="e.g. Indiranagar, Whitefield, Koramangala..."
                  className="flex-1 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1A1A1A] px-3 py-2 text-xs text-[#0A0A0A] dark:text-white focus:outline-none focus:border-[#F97316]"
                />
                <button
                  type="submit"
                  disabled={geocodingLoading}
                  className="rounded-lg bg-gradient-to-r from-[#C2410C] to-[#F97316] px-3.5 py-2 text-xs font-bold text-white disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {geocodingLoading ? 'Searching...' : 'Find'}
                </button>
              </form>
            )}
            {geocodeError && <p className="mt-1 text-xs text-red-400">{geocodeError}</p>}

            {/* Radius Selector: 1, 2, 3, 5 km (Default 5 km) */}
            <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-[#0A0A0A] dark:text-white">
                  Search Radius: <span className="text-[#E50914] font-mono">{radiusKm} km</span>
                </span>
                <span className="text-[11px] text-neutral-500">Increased coverage</span>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {([1, 2, 3, 5] as RadiusKm[]).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRadiusKm(r)}
                    className={`rounded-xl py-2.5 text-xs font-mono font-bold border transition-all min-h-[42px] ${
                      radiusKm === r
                        ? 'border-[#E50914] bg-[#E50914] text-white shadow-sm'
                        : 'border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1A1A1A] text-neutral-700 dark:text-neutral-300 hover:border-[#E50914]'
                    }`}
                  >
                    {r} km {r === 5 && '★'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Step 2: Target Categories (Cafe, Clothing Brands, Product Brands, Restaurant) */}
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121212] p-5 sm:p-6 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold tracking-tight text-[#0A0A0A] dark:text-white">
                  2. Multiple Categories ({selectedCategoryIds.length} selected)
                </h2>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                  Default: Cafés, Clothing Brands, Product Brands &amp; Restaurants
                </p>
              </div>

              <div className="flex items-center gap-2 text-xs font-semibold">
                <button
                  type="button"
                  onClick={handleSelectCoreOnly}
                  className="text-neutral-600 dark:text-neutral-300 hover:text-[#E50914] py-1"
                >
                  Reset Defaults (4)
                </button>
                <span className="text-neutral-400">·</span>
                <button
                  type="button"
                  onClick={handleSelectAllCategories}
                  className="text-neutral-600 dark:text-neutral-300 hover:text-[#E50914] py-1"
                >
                  Select All
                </button>
                <span className="text-neutral-400">·</span>
                <button
                  type="button"
                  onClick={handleClearAllCategories}
                  className="text-neutral-600 dark:text-neutral-300 hover:text-[#E50914] py-1"
                >
                  Clear All
                </button>
              </div>
            </div>

            {/* 4 Core Visual Cards */}
            <div className="grid grid-cols-2 gap-2.5">
              {coreCategoryCards.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => toggleCategory(cat.id)}
                  className={`flex flex-col items-start p-3.5 rounded-xl border text-left transition-all ${
                    cat.selected
                      ? 'border-[#E50914] bg-[#E50914]/10 dark:bg-[#E50914]/15 shadow-sm'
                      : 'border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1A1A1A] hover:border-neutral-400'
                  }`}
                >
                  <div className="flex items-center justify-between w-full mb-1.5">
                    <div className="p-2 rounded-lg bg-white dark:bg-[#0A0A0A] shadow-xs">
                      {cat.icon}
                    </div>
                    {cat.selected ? (
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#E50914] text-white">
                        <Check className="h-3 w-3 stroke-[3]" />
                      </span>
                    ) : (
                      <span className="h-5 w-5 rounded-full border border-neutral-300 dark:border-neutral-700" />
                    )}
                  </div>
                  <span className="text-xs font-bold text-[#0A0A0A] dark:text-white">
                    {cat.name}
                  </span>
                  <span className="text-[10px] text-neutral-500 dark:text-neutral-400 mt-0.5 line-clamp-1">
                    {cat.subtitle}
                  </span>
                </button>
              ))}
            </div>

            {/* Expandable Other Categories Drawer */}
            <div>
              <button
                type="button"
                onClick={() => setShowAllCategories((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-600 dark:text-neutral-400 hover:text-[#E50914]"
              >
                <span>{showAllCategories ? 'Hide additional categories' : '+ Show 40+ other business categories'}</span>
                {showAllCategories ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>

              {showAllCategories && (
                <div className="mt-3 space-y-3 pt-3 border-t border-neutral-200 dark:border-neutral-800">
                  <input
                    type="text"
                    value={categorySearch}
                    onChange={(e) => setCategorySearch(e.target.value)}
                    placeholder="Search additional niches (dental, salon, gym, real estate)..."
                    className="w-full rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1A1A1A] px-3.5 py-2 text-xs text-[#0A0A0A] dark:text-white"
                  />
                  <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                    {categories
                      .filter((c) => !DEFAULT_SELECTED_CATEGORY_IDS.includes(c.id))
                      .filter((c) => !categorySearch || c.name.toLowerCase().includes(categorySearch.toLowerCase()))
                      .map((cat) => {
                        const checked = selectedCategoryIds.includes(cat.id);
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => toggleCategory(cat.id)}
                            className={`flex items-center justify-between w-full p-2 rounded-lg border text-xs text-left ${
                              checked
                                ? 'border-[#E50914] bg-[#E50914]/10 font-semibold'
                                : 'border-neutral-200 dark:border-neutral-800 hover:border-neutral-400'
                            }`}
                          >
                            <span>{cat.name}</span>
                            <span className="text-[10px] text-neutral-400">{cat.group}</span>
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}
            </div>

            {/* Agency Sales Filter Checklist Card */}
            <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#171717] p-3.5 space-y-2">
              <span className="text-xs font-bold text-[#0A0A0A] dark:text-white flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-[#E50914]" />
                Targeting Formula (Strict Agency Qualification)
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2 text-emerald-800 dark:text-emerald-300">
                  <span className="font-bold">✓ Google Page</span>
                  <p className="text-[10px] opacity-80 mt-0.5">Online Google Maps/Search listing verified</p>
                </div>
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2 text-emerald-800 dark:text-emerald-300">
                  <span className="font-bold">✓ Mobile Phone</span>
                  <p className="text-[10px] opacity-80 mt-0.5">Direct +91 mobile for telecall &amp; WhatsApp</p>
                </div>
                <div className="rounded-lg border border-[#E50914]/30 bg-[#E50914]/10 p-2 text-[#E50914]">
                  <span className="font-bold">🎯 No Website</span>
                  <p className="text-[10px] opacity-80 mt-0.5">Prime candidate to pitch website creation!</p>
                </div>
              </div>
            </div>

            {/* Advanced Discovery Options Toggle */}
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setShowAdvancedOptions((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-neutral-500 hover:text-[#E50914]"
              >
                <span>{showAdvancedOptions ? 'Hide advanced settings' : 'Advanced discovery options'}</span>
                {showAdvancedOptions ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </button>

              {showAdvancedOptions && (
                <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1A1A1A]">
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-500 mb-1">
                      Data Sources
                    </label>
                    <select
                      value={sourceMode}
                      onChange={(e) => setSourceMode(e.target.value as 'all' | 'places' | 'search')}
                      className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#121212] px-2.5 py-1.5 text-xs text-[#0A0A0A] dark:text-white"
                    >
                      <option value="all">Google Maps Places + Google Search Grounding</option>
                      <option value="places">Google Maps Places Only</option>
                      <option value="search">Google Search Grounding Only</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-500 mb-1">
                      Target Lead Limit
                    </label>
                    <select
                      value={String(targetQualifiedCount)}
                      onChange={(e) => setTargetQualifiedCount(e.target.value === 'max' ? 'max' : Number(e.target.value))}
                      className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#121212] px-2.5 py-1.5 text-xs text-[#0A0A0A] dark:text-white"
                    >
                      {TARGET_OPTIONS.map((opt) => (
                        <option key={String(opt.value)} value={String(opt.value)}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* Primary Search Action Button */}
            <button
              type="button"
              disabled={selectedCategoryIds.length === 0 || activeJob?.status === 'running'}
              onClick={handleStartSearch}
              className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl bg-[#E50914] px-5 py-4 text-sm font-bold text-white hover:bg-[#c80812] active:scale-[0.99] disabled:opacity-50 transition-all shadow-md min-h-[52px]"
            >
              <Search className="h-5 w-5" />
              {activeJob?.status === 'running'
                ? `Searching ${activeLocation.name} (${radiusKm} km)...`
                : `Find Businesses in ${activeLocation.name} (${radiusKm} km)`}
            </button>
          </div>
        </div>

        {/* Right Column: Search Results, Progress & Map Preview */}
        <div className="lg:col-span-6 space-y-5">
          {/* Results & Progress Box */}
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121212] p-5 sm:p-6 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold tracking-tight text-[#0A0A0A] dark:text-white">
                  Live Results &amp; Leads Progress
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  {displayJob
                    ? `${displayJob.locationName} (${displayJob.radiusKm} km) · ${
                        displayJob.status === 'completed'
                          ? 'Search finished'
                          : displayJob.status === 'running'
                          ? 'Searching Google Maps & Google Search...'
                          : displayJob.status === 'failed'
                          ? 'Connection notice'
                          : `Status: ${displayJob.status}`
                      }`
                    : 'Tap the red button to discover prospects in 5 km radius.'}
                </p>
              </div>

              {displayJob && (
                <div className="flex flex-wrap items-center gap-2">
                  {displayJob.status === 'running' ? (
                    <button
                      type="button"
                      onClick={() => pauseSearchJob(displayJob.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-1.5 text-xs font-semibold text-[#0A0A0A] dark:text-white hover:border-[#E50914]"
                    >
                      <Pause className="h-3.5 w-3.5" />
                      Pause
                    </button>
                  ) : displayJob.status === 'paused' ? (
                    <button
                      type="button"
                      onClick={() => handleResumeJob(displayJob.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#E50914] px-3.5 py-1.5 text-xs font-semibold text-white"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Resume
                    </button>
                  ) : null}

                  {(displayJob.failedRequests > 0 || displayJob.status === 'failed') &&
                    displayJob.status !== 'running' && (
                      <button
                        type="button"
                        onClick={() => handleRetryFailed(displayJob.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#E50914] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#c80812]"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Retry Search
                      </button>
                    )}
                </div>
              )}
            </div>

            {displayError && (
              <div className="rounded-xl border border-[#E50914]/40 bg-[#E50914]/10 p-3.5 flex items-start gap-2.5 text-xs text-[#E50914]">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold">Notice while querying data source</p>
                  <p className="text-neutral-700 dark:text-neutral-300">
                    {displayError}
                  </p>
                </div>
              </div>
            )}

            {/* 4 Clean Metric Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1A1A1A] p-3 text-center">
                <span className="text-[11px] text-neutral-500 block truncate">Discovered</span>
                <span className="text-xl font-extrabold font-mono text-[#0A0A0A] dark:text-white mt-1 block">
                  {displayJob ? displayJob.businessesDiscovered : 0}
                </span>
              </div>
              <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1A1A1A] p-3 text-center">
                <span className="text-[11px] text-neutral-500 block truncate">With Phone</span>
                <span className="text-xl font-extrabold font-mono text-emerald-600 dark:text-emerald-400 mt-1 block">
                  {displayJob ? displayJob.phoneNumbersFound : 0}
                </span>
              </div>
              <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1A1A1A] p-3 text-center">
                <span className="text-[11px] text-neutral-500 block truncate">No Website</span>
                <span className="text-xl font-extrabold font-mono text-[#E50914] mt-1 block">
                  {displayJob ? displayJob.noOfficialWebsiteFound + displayJob.verificationPending : 0}
                </span>
              </div>
              <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1A1A1A] p-3 text-center">
                <span className="text-[11px] text-neutral-500 block truncate">Duplicates Cleaned</span>
                <span className="text-xl font-extrabold font-mono text-neutral-600 dark:text-neutral-300 mt-1 block">
                  {displayJob ? displayJob.duplicatesRemoved : 0}
                </span>
              </div>
            </div>

            {/* Success Completion Banner with 1-click Leads Navigation */}
            {displayJob && displayJob.status === 'completed' && displayJob.businessesDiscovered > 0 && (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-3">
                <div className="flex items-start gap-2.5 text-xs">
                  <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-[#0A0A0A] dark:text-white text-sm">
                      Found {displayJob.businessesDiscovered} Qualified Leads in {displayJob.locationName}!
                    </p>
                    <p className="text-neutral-600 dark:text-neutral-300 mt-0.5 text-xs leading-relaxed">
                      All leads have their Google listing and phone ready for manual calling and WhatsApp pitch scripts.
                    </p>
                  </div>
                </div>

                {onNavigateToLeads && (
                  <button
                    type="button"
                    onClick={onNavigateToLeads}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#0A0A0A] dark:bg-white text-white dark:text-[#0A0A0A] py-2.5 text-xs font-bold shadow-sm hover:opacity-95 transition-all"
                  >
                    View Qualified Leads in Database
                    <ArrowRight className="h-4 w-4" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Map Preview (Showing 5 km radius) */}
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121212] p-4 sm:p-5 space-y-3 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#0A0A0A] dark:text-white">
                Interactive Area Map — {activeLocation.name} ({radiusKm} km)
              </span>
              <span className="text-[11px] text-neutral-500">
                {mapBusinesses.length} pinned leads
              </span>
            </div>

            <BusinessMap
              centerLat={activeLocation.lat ?? 12.7824}
              centerLng={activeLocation.lng ?? 77.6431}
              locationName={activeLocation.name}
              radiusKm={radiusKm}
              businesses={mapBusinesses}
              onCenterChange={handleMapCenterChange}
              onSelectBusiness={onSelectBusiness}
              heightClass="h-[300px] sm:h-[360px]"
            />

            {displayJob?.groundingUrls && displayJob.groundingUrls.length > 0 && (
              <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 space-y-1.5">
                <p className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                  Google Maps &amp; Search Grounding Sources ({displayJob.groundingUrls.length})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {displayJob.groundingUrls.slice(0, 8).map((g, idx) => (
                    <a
                      key={`${g.uri}-${idx}`}
                      href={g.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1A1A1A] px-2 py-1 text-[11px] text-neutral-700 dark:text-neutral-300 hover:border-[#E50914] hover:text-[#E50914] max-w-[220px] truncate"
                    >
                      <ExternalLink className="h-3 w-3 shrink-0" />
                      <span className="truncate">{g.title || 'Google Source'}</span>
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Manual Entry Modal */}
      {showManualModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
          <form
            onSubmit={handleManualSubmit}
            className="w-full max-w-md rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-6 space-y-4 shadow-2xl"
          >
            <h3 className="text-base font-bold text-[#0A0A0A] dark:text-white">
              Add Business Manually ({activeLocation.name})
            </h3>
            <div>
              <label className="block text-xs font-semibold text-neutral-500 dark:text-neutral-400 mb-1">
                Business Name *
              </label>
              <input
                required
                type="text"
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
                className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#0A0A0A] px-3 py-2 text-sm text-[#0A0A0A] dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-neutral-500 dark:text-neutral-400 mb-1">
                Category
              </label>
              <select
                value={manualCatId}
                onChange={(e) => setManualCatId(e.target.value)}
                className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#0A0A0A] px-3 py-2 text-sm text-[#0A0A0A] dark:text-white"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.group})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-neutral-500 dark:text-neutral-400 mb-1">
                Public Mobile / Phone Number
              </label>
              <input
                type="text"
                value={manualPhone}
                onChange={(e) => setManualPhone(e.target.value)}
                placeholder="+91 98XXXXXXXX"
                className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#0A0A0A] px-3 py-2 text-sm text-[#0A0A0A] dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-neutral-500 dark:text-neutral-400 mb-1">
                Address
              </label>
              <input
                type="text"
                value={manualAddress}
                onChange={(e) => setManualAddress(e.target.value)}
                className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#0A0A0A] px-3 py-2 text-sm text-[#0A0A0A] dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-neutral-500 dark:text-neutral-400 mb-1">
                Website URL (Leave blank if No Website)
              </label>
              <input
                type="text"
                value={manualWebsite}
                onChange={(e) => setManualWebsite(e.target.value)}
                placeholder="Leave blank to mark as No Official Website"
                className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#0A0A0A] px-3 py-2 text-sm text-[#0A0A0A] dark:text-white"
              />
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowManualModal(false)}
                className="rounded-lg border border-neutral-300 dark:border-neutral-700 px-4 py-2 text-xs font-semibold text-neutral-700 dark:text-neutral-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#E50914] px-4 py-2 text-xs font-bold text-white hover:bg-[#c80812]"
              >
                Save Business
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
