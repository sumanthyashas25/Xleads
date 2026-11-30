import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  KanbanSquare,
  LayoutDashboard,
  Moon,
  Search,
  Settings,
  Sun,
  Users,
  LogOut,
} from 'lucide-react';
import {BusinessProfileModal} from './components/BusinessProfileModal';
import {CrmPipelineView} from './components/CrmPipelineView';
import {DashboardView} from './components/DashboardView';
import {DiscoveryView} from './components/DiscoveryView';
import {LeadsExplorerView} from './components/LeadsExplorerView';
import {LoginGate} from './components/LoginGate';
import {OfflineIndicator} from './components/OfflineIndicator';
import {PWAInstallButton} from './components/PWAInstallButton';
import {ZeroBudgetSettingsView} from './components/ZeroBudgetSettingsView';
import {DEFAULT_APP_SETTINGS, db, ensureDatabaseSeeded} from './db/database';
import {initFirebaseAuth, googleWorkspaceSignOut} from './services/googleAuth';
import {testConnection} from './services/cloudFirestore';
import {
  ActivityLogEntry,
  AppSettings,
  BusinessRecord,
  CategoryDefinition,
  CrmRecord,
  DoNotContactEntry,
  FollowUpItem,
  LocationRecord,
  PhoneNumberRecord,
  SearchJob,
} from './types/leads';

type AppTab = 'discover' | 'dashboard' | 'leads' | 'crm' | 'settings';

export default function App() {
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>('discover');
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  // IndexedDB state
  const [locations, setLocations] = useState<LocationRecord[]>([]);
  const [categories, setCategories] = useState<CategoryDefinition[]>([]);
  const [businesses, setBusinesses] = useState<BusinessRecord[]>([]);
  const [phones, setPhones] = useState<PhoneNumberRecord[]>([]);
  const [crmRecords, setCrmRecords] = useState<CrmRecord[]>([]);
  const [searchJobs, setSearchJobs] = useState<SearchJob[]>([]);
  const [followUps, setFollowUps] = useState<FollowUpItem[]>([]);
  const [dncEntries, setDncEntries] = useState<DoNotContactEntry[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLogEntry[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);

  const [selectedBusinessId, setSelectedBusinessId] = useState<string | null>(null);

  useEffect(() => {
    void testConnection();
    const unsubscribe = initFirebaseAuth(
      (user) => {
        setCurrentUser(user);
      },
      () => {
        setCurrentUser(null);
        setAuthToken(null);
      }
    );
    return () => unsubscribe();
  }, []);

  const refreshData = useCallback(async () => {
    const [
      locs,
      cats,
      bizs,
      phs,
      crms,
      jobs,
      fus,
      dncs,
      logs,
      cfg,
    ] = await Promise.all([
      db.locations.toArray(),
      db.categories.toArray(),
      db.businesses.toArray(),
      db.phone_numbers.toArray(),
      db.crm_records.toArray(),
      db.search_jobs.orderBy('createdAt').reverse().toArray(),
      db.follow_ups.orderBy('dueAt').toArray(),
      db.do_not_contact.orderBy('addedAt').reverse().toArray(),
      db.activity_logs.orderBy('timestamp').reverse().limit(100).toArray(),
      db.settings.get('default'),
    ]);

    setLocations(locs);
    setCategories(cats);
    setBusinesses(bizs);
    setPhones(phs);
    setCrmRecords(crms);
    setSearchJobs(jobs);
    setFollowUps(fus);
    setDncEntries(dncs);
    setActivityLogs(logs);
    const activeSettings = cfg ?? DEFAULT_APP_SETTINGS;
    setSettings(activeSettings);

    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', activeSettings.theme === 'dark');
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        await ensureDatabaseSeeded();
        if (mounted) {
          await refreshData();
          setReady(true);
        }
      } catch (err) {
        if (mounted) {
          setLoadError(err instanceof Error ? err.message : 'Unable to initialize local IndexedDB.');
          setReady(true);
        }
      }
    })();

    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => {
      mounted = false;
      window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
    };
  }, [refreshData]);

  const handleToggleTheme = async () => {
    const nextTheme = settings.theme === 'dark' ? 'light' : 'dark';
    await db.settings.update('default', {theme: nextTheme});
    document.documentElement.classList.toggle('dark', nextTheme === 'dark');
    await refreshData();
  };

  const handleSignOut = async () => {
    await googleWorkspaceSignOut();
    setCurrentUser(null);
    setAuthToken(null);
  };

  const selectedBusiness = useMemo(
    () => businesses.find((b) => b.id === selectedBusinessId) ?? null,
    [businesses, selectedBusinessId]
  );

  const selectedPhones = useMemo(
    () => (selectedBusinessId ? phones.filter((p) => p.businessId === selectedBusinessId) : []),
    [phones, selectedBusinessId]
  );

  const selectedCrm = useMemo(
    () =>
      selectedBusinessId
        ? crmRecords.find((c) => c.businessId === selectedBusinessId)
        : undefined,
    [crmRecords, selectedBusinessId]
  );

  const dueFollowUpsCount = useMemo(() => {
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    return followUps.filter((f) => !f.completed && Date.parse(f.dueAt) <= endOfToday.getTime()).length;
  }, [followUps]);

  const primeLeadsCount = useMemo(() => {
    return businesses.filter(
      (b) =>
        (b.websiteStatus === 'No Official Website Found' || !b.officialWebsiteUrl) &&
        phones.some((p) => p.businessId === b.id)
    ).length;
  }, [businesses, phones]);

  const navItems: Array<{id: AppTab; label: string; shortLabel: string; icon: React.ReactNode}> = [
    {id: 'discover', label: 'Discover', shortLabel: 'Discover', icon: <Search className="h-4 w-4" />},
    {id: 'dashboard', label: 'Dashboard', shortLabel: 'Stats', icon: <LayoutDashboard className="h-4 w-4" />},
    {id: 'leads', label: `Leads (${businesses.length})`, shortLabel: 'Leads', icon: <Users className="h-4 w-4" />},
    {
      id: 'crm',
      label: dueFollowUpsCount > 0 ? `CRM (${dueFollowUpsCount})` : 'CRM',
      shortLabel: 'CRM',
      icon: <KanbanSquare className="h-4 w-4" />,
    },
    {id: 'settings', label: 'Settings', shortLabel: 'Settings', icon: <Settings className="h-4 w-4" />},
  ];

  // If not signed in via Google, show stunning LoginGate
  if (!currentUser) {
    return <LoginGate onSignedIn={(user, token) => { setCurrentUser(user); if (token) setAuthToken(token); }} />;
  }

  return (
    <div className="min-h-screen bg-[#F5F5F5] dark:bg-[#0A0A0A] text-[#0A0A0A] dark:text-white flex flex-col font-['Plus_Jakarta_Sans',sans-serif]">
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Top Navigation Bar (Logo ONLY - No X.MAX text per user request) */}
      <header className="sticky top-0 z-40 border-b border-[#F97316]/30 bg-[#0A0A0A]/95 backdrop-blur-md">
        <div className="max-w-[1750px] mx-auto px-6 sm:px-8 lg:px-12 h-20 flex items-center justify-between gap-6">
          {/* Logo Only */}
          <button
            type="button"
            onClick={() => setActiveTab('discover')}
            className="flex items-center gap-3 text-left shrink-0 group cursor-pointer"
          >
            <img
              src="/assets/xmax-logo-white.png"
              alt="Logo"
              className="h-8 w-auto max-w-[140px] object-contain hidden dark:block transition-transform group-hover:scale-105"
            />
            <img
              src="/assets/xmax-logo-black.png"
              alt="Logo"
              className="h-8 w-auto max-w-[140px] object-contain block dark:hidden transition-transform group-hover:scale-105"
            />
            <span className="text-[10px] font-bold uppercase tracking-widest text-[#F97316] bg-[#C2410C]/10 border border-[#F97316]/30 px-2 py-0.5 rounded-full">
              Elite Agency
            </span>
          </button>

          {/* Center Zone: Desktop Navigation */}
          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-1">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                    active
                      ? 'bg-gradient-to-r from-[#C2410C] to-[#F97316] text-white shadow-[0_0_15px_rgba(234,88,12,0.3)]'
                      : 'text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-[#171717] hover:text-[#0A0A0A] dark:hover:text-white'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right Zone: Prime Leads + User Avatar + Sign Out */}
          <div className="flex items-center gap-2.5 shrink-0">
            {primeLeadsCount > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('leads')}
                className="hidden lg:inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl border border-[#F97316]/40 bg-[#C2410C]/10 text-[#F97316] hover:bg-[#C2410C]/20 transition-colors cursor-pointer"
              >
                <span className="font-mono tabular-nums">{primeLeadsCount}</span>
                <span>Prime Targets</span>
              </button>
            )}

            <PWAInstallButton />

            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label="Toggle theme"
              className="inline-flex items-center justify-center rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171717] p-2.5 text-neutral-700 dark:text-neutral-300 hover:border-[#F97316] transition-colors cursor-pointer"
            >
              {settings.theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {currentUser?.photoURL ? (
              <img
                src={currentUser.photoURL}
                alt={currentUser.displayName || 'User'}
                className="w-8 h-8 rounded-full border border-white/20 object-cover"
                title={currentUser.displayName || currentUser.email}
              />
            ) : null}

            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-neutral-200 dark:bg-[#262626] text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-red-950/40 hover:text-red-400 hover:border-red-900 transition-colors cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1750px] w-full mx-auto px-6 sm:px-8 lg:px-12 py-8 pb-28 md:pb-12">
        {loadError ? (
          <div className="rounded-2xl border border-red-500/40 bg-red-950/20 p-6 text-sm text-red-400">
            <p className="font-semibold">Local Database Error</p>
            <p className="mt-1">{loadError}</p>
          </div>
        ) : !ready ? (
          <div className="py-20 text-center text-sm text-neutral-500 dark:text-neutral-400">
            Loading local IndexedDB workspace &amp; cloud sync...
          </div>
        ) : (
          <>
            {activeTab === 'discover' && (
              <DiscoveryView
                locations={locations}
                categories={categories}
                businesses={businesses}
                searchJobs={searchJobs}
                onDataChanged={refreshData}
                onSelectBusiness={(b) => setSelectedBusinessId(b.id)}
                onNavigateToLeads={() => setActiveTab('leads')}
              />
            )}

            {activeTab === 'dashboard' && (
              <DashboardView
                businesses={businesses}
                phones={phones}
                crmRecords={crmRecords}
                searchJobs={searchJobs}
                onNavigate={(tab) => setActiveTab(tab)}
              />
            )}

            {activeTab === 'leads' && (
              <LeadsExplorerView
                businesses={businesses}
                phones={phones}
                crmRecords={crmRecords}
                categories={categories}
                settings={settings}
                onSelectBusiness={(b) => setSelectedBusinessId(b.id)}
                onDataChanged={refreshData}
              />
            )}

            {activeTab === 'crm' && (
              <CrmPipelineView
                businesses={businesses}
                phones={phones}
                crmRecords={crmRecords}
                followUps={followUps}
                onSelectBusiness={(b) => setSelectedBusinessId(b.id)}
                onDataChanged={refreshData}
              />
            )}

            {activeTab === 'settings' && (
              <ZeroBudgetSettingsView
                settings={settings}
                searchJobs={searchJobs}
                dncEntries={dncEntries}
                activityLogs={activityLogs}
                onDataChanged={refreshData}
              />
            )}
          </>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-[#0A0A0A]/95 backdrop-blur-md px-1"
      >
        <div className="grid grid-cols-5 h-14">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium min-h-[44px] ${
                  active ? 'text-[#F97316]' : 'text-neutral-500 dark:text-neutral-400'
                }`}
              >
                {item.icon}
                <span>{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Business Detail Modal */}
      {selectedBusiness && (
        <BusinessProfileModal
          business={selectedBusiness}
          phones={selectedPhones}
          crm={selectedCrm}
          categories={categories}
          onClose={() => setSelectedBusinessId(null)}
          onUpdated={refreshData}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}
