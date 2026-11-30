import React, {useEffect, useState} from 'react';
import {AlertTriangle, Download, Moon, RotateCcw, Sun, Trash2, Upload} from 'lucide-react';
import {
  db,
  exportFullDatabaseBackup,
  logActivity,
  restoreDatabaseBackup,
} from '../db/database';
import {
  ActivityLogEntry,
  AppSettings,
  DEFAULT_SCORING_WEIGHTS,
  DoNotContactEntry,
  ScoringWeights,
  SearchJob,
} from '../types/leads';

interface ZeroBudgetSettingsViewProps {
  settings: AppSettings;
  searchJobs: SearchJob[];
  dncEntries: DoNotContactEntry[];
  activityLogs: ActivityLogEntry[];
  onDataChanged: () => Promise<void>;
}

export const ZeroBudgetSettingsView: React.FC<ZeroBudgetSettingsViewProps> = ({
  settings,
  searchJobs,
  dncEntries,
  activityLogs,
  onDataChanged,
}) => {
  const [weights, setWeights] = useState<ScoringWeights>(settings.scoringWeights);
  const [delayMs, setDelayMs] = useState(settings.overpassRequestDelayMs);
  const [batchLimit, setBatchLimit] = useState(settings.batchCategoryLimit);
  const [storageInfo, setStorageInfo] = useState<{usageMb: string; quotaMb: string} | null>(null);
  const [cacheCount, setCacheCount] = useState(0);
  const [healthStatus, setHealthStatus] = useState<{
    overpass: string;
    nominatim: string;
    gemini: string;
  }>({
    overpass: 'Checking...',
    nominatim: 'Checking...',
    gemini: 'Checking...',
  });
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    setWeights(settings.scoringWeights);
    setDelayMs(settings.overpassRequestDelayMs);
    setBatchLimit(settings.batchCategoryLimit);
  }, [settings]);

  useEffect(() => {
    (async () => {
      setCacheCount(await db.search_cache.count());
      if (navigator.storage?.estimate) {
        const est = await navigator.storage.estimate();
        const usage = ((est.usage ?? 0) / (1024 * 1024)).toFixed(2);
        const quota = est.quota ? ((est.quota / (1024 * 1024)).toFixed(0) + ' MB') : 'Unknown';
        setStorageInfo({usageMb: `${usage} MB`, quotaMb: quota});
      }
      try {
        const res = await fetch('/api/health');
        if (res.ok) {
          const data = (await res.json()) as any;
          setHealthStatus({
            overpass: data.providers?.overpass?.available ? 'Active (₹0)' : 'Unavailable',
            nominatim: data.providers?.nominatim?.available ? 'Active (₹0)' : 'Unavailable',
            gemini: data.providers?.gemini?.available
              ? 'Configured (Optional)'
              : 'Disabled / Key Not Configured (Non-AI Templates Active)',
          });
        } else {
          setHealthStatus({
            overpass: 'Backend unreachable',
            nominatim: 'Backend unreachable',
            gemini: 'Unavailable',
          });
        }
      } catch {
        setHealthStatus({
          overpass: 'Offline / Static Mode',
          nominatim: 'Offline / Static Mode',
          gemini: 'Unavailable offline',
        });
      }
    })();
  }, []);

  const handleToggleTheme = async (theme: 'dark' | 'light') => {
    await db.settings.update('default', {theme});
    document.documentElement.classList.toggle('dark', theme === 'dark');
    await onDataChanged();
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 500_000) {
      setStatusMessage('Logo image must be under 500 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        await db.settings.update('default', {customLogoDataUrl: reader.result});
        setStatusMessage('Official logo uploaded locally.');
        await onDataChanged();
      }
    };
    reader.readAsDataURL(file);
  };

  const handleClearLogo = async () => {
    await db.settings.update('default', {customLogoDataUrl: undefined});
    await onDataChanged();
  };

  const handleSaveConfig = async () => {
    await db.settings.update('default', {
      scoringWeights: weights,
      overpassRequestDelayMs: Math.max(500, Math.min(5000, delayMs)),
      batchCategoryLimit: Math.max(2, Math.min(10, batchLimit)),
    });
    setStatusMessage('Scoring weights and scheduler limits saved.');
    await onDataChanged();
  };

  const handleDownloadBackup = async () => {
    const json = await exportFullDatabaseBackup();
    const blob = new Blob([json], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `xmax-leads-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    await logActivity('export', 'Exported full IndexedDB JSON backup.');
    setStatusMessage('Full JSON database backup downloaded.');
  };

  const handleRestoreBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await restoreDatabaseBackup(text);
      setStatusMessage(`Restored backup (${res.restoredBusinesses} business records).`);
      await onDataChanged();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      e.target.value = '';
    }
  };

  const handleClearCache = async () => {
    await db.search_cache.clear();
    setCacheCount(0);
    setStatusMessage('Geographical Overpass cache cleared.');
  };

  const handleRemoveDnc = async (entry: DoNotContactEntry) => {
    await db.do_not_contact.delete(entry.id);
    if (entry.businessId) {
      await db.businesses.update(entry.businessId, {doNotContact: false});
    }
    await onDataChanged();
  };

  const pendingJobsCount = searchJobs.filter(
    (j) => j.status === 'queued' || j.status === 'paused' || j.status === 'running'
  ).length;
  const totalWeight = Object.values(weights).reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-6">
      <div className="border-b border-neutral-200 dark:border-neutral-800 pb-5">
        <h1 className="text-2xl font-bold tracking-tight text-[#0A0A0A] dark:text-white">
          Zero-Budget Monitor & Settings
        </h1>
        <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
          Inspect provider health, recorded request counters, IndexedDB storage usage, scoring weights, and local JSON backups.
        </p>
      </div>

      {statusMessage && (
        <div className="rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] px-4 py-2.5 text-xs flex items-center justify-between">
          <span>{statusMessage}</span>
          <button type="button" onClick={() => setStatusMessage(null)} className="text-[#E50914]">
            Dismiss
          </button>
        </div>
      )}

      {/* Storage Warning */}
      <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold">Local-Only Storage Notice (₹0 Budget)</p>
          <p className="mt-0.5">
            All leads, phone evidence, verifications, and CRM records live locally in your browser&apos;s IndexedDB. Clearing browser site data will remove local records, and data does not automatically sync across devices. Use JSON Backup below regularly.
          </p>
        </div>
      </div>

      {/* Zero-Budget Usage Monitoring Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-4 space-y-2">
          <p className="text-xs font-semibold">Overpass API (Primary)</p>
          <p className="text-xs text-neutral-500">{healthStatus.overpass}</p>
          <p className="text-xs font-mono tabular-nums">
            Requests: {settings.recordedOverpassRequests} · Failed: {settings.failedOverpassRequests}
          </p>
          <p className="text-[11px] text-neutral-500">Quota: Unknown (Public Fair Use)</p>
        </div>

        <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-4 space-y-2">
          <p className="text-xs font-semibold">OpenStreetMap Nominatim</p>
          <p className="text-xs text-neutral-500">{healthStatus.nominatim}</p>
          <p className="text-xs font-mono tabular-nums">
            Requests: {settings.recordedNominatimRequests} · Failed: {settings.failedNominatimRequests}
          </p>
          <p className="text-[11px] text-neutral-500">Rate limit: Max 1 req/sec policy</p>
        </div>

        <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-4 space-y-2">
          <p className="text-xs font-semibold">Optional Gemini AI</p>
          <p className="text-xs text-neutral-500">{healthStatus.gemini}</p>
          <p className="text-xs font-mono tabular-nums">
            Requests: {settings.recordedGeminiRequests} · Failed: {settings.failedGeminiRequests}
          </p>
          <p className="text-[11px] text-neutral-500">Quota balance: Unknown (Managed by Google AI Studio)</p>
        </div>

        <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-4 space-y-2">
          <p className="text-xs font-semibold">IndexedDB & Cache</p>
          <p className="text-xs font-mono tabular-nums">
            Storage: {storageInfo?.usageMb ?? 'Unknown'} / {storageInfo?.quotaMb ?? 'Unknown'}
          </p>
          <p className="text-xs font-mono tabular-nums">
            Cached areas: {cacheCount} · Pending jobs: {pendingJobsCount}
          </p>
          <button
            type="button"
            onClick={handleClearCache}
            className="text-[11px] text-[#E50914] hover:underline"
          >
            Clear Area Cache
          </button>
        </div>
      </div>

      {/* Theme, Logo, Backups & Scoring */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-5 space-y-5">
          <h2 className="text-sm font-semibold">Appearance, Branding & Backups</h2>

          <div className="flex items-center justify-between">
            <span className="text-xs text-neutral-600 dark:text-neutral-300">Interface Theme</span>
            <div className="inline-flex rounded-md border border-neutral-300 dark:border-neutral-700 p-0.5">
              <button
                type="button"
                onClick={() => handleToggleTheme('dark')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded ${
                  settings.theme === 'dark' ? 'bg-[#E50914] text-white' : ''
                }`}
              >
                <Moon className="h-3.5 w-3.5" />
                Dark
              </button>
              <button
                type="button"
                onClick={() => handleToggleTheme('light')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded ${
                  settings.theme === 'light' ? 'bg-[#E50914] text-white' : ''
                }`}
              >
                <Sun className="h-3.5 w-3.5" />
                Light
              </button>
            </div>
          </div>

          <div className="space-y-2 pt-3 border-t border-neutral-200 dark:border-neutral-800">
            <p className="text-xs font-medium">Official x.max Logo Upload</p>
            <p className="text-[11px] text-neutral-500">
              Currently using temporary typographic X.MAX wordmark. Upload your official PNG/SVG logo to display it in the header.
            </p>
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-2 rounded-md border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-xs font-medium cursor-pointer hover:border-[#E50914]">
                <Upload className="h-3.5 w-3.5" />
                Upload Official Logo
                <input type="file" accept="image/*" className="hidden" onChange={handleLogoUpload} />
              </label>
              {settings.customLogoDataUrl && (
                <button
                  type="button"
                  onClick={handleClearLogo}
                  className="text-xs text-[#E50914] hover:underline"
                >
                  Revert to Wordmark
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2 pt-3 border-t border-neutral-200 dark:border-neutral-800">
            <p className="text-xs font-medium">Database JSON Backup & Restore</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleDownloadBackup}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#E50914] px-3.5 py-2 text-xs font-semibold text-white"
              >
                <Download className="h-3.5 w-3.5" />
                Download JSON Backup
              </button>
              <label className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 dark:border-neutral-700 px-3.5 py-2 text-xs font-medium cursor-pointer hover:border-[#E50914]">
                <RotateCcw className="h-3.5 w-3.5" />
                Restore from JSON
                <input type="file" accept=".json" className="hidden" onChange={handleRestoreBackup} />
              </label>
            </div>
          </div>
        </div>

        {/* Configurable Scoring Weights & Overpass Scheduler */}
        <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Lead Scoring Weights (Total: {totalWeight})</h2>
            <button
              type="button"
              onClick={() => setWeights(DEFAULT_SCORING_WEIGHTS)}
              className="text-xs text-[#E50914] hover:underline"
            >
              Reset Defaults
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            {(
              [
                ['noOfficialWebsite', 'Verified No Website'],
                ['publicPhone', 'Public Phone'],
                ['crossCheckedPhone', 'Cross-Checked Phone'],
                ['verifiedLocation', 'Verified Location'],
                ['relevantCategory', 'Relevant Category'],
                ['additionalDetails', 'Additional Details'],
                ['recentlyVerified', 'Recently Verified'],
              ] as Array<[keyof ScoringWeights, string]>
            ).map(([key, label]) => (
              <div key={key} className="flex items-center justify-between gap-2">
                <label className="text-neutral-600 dark:text-neutral-300">{label}</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={weights[key]}
                  onChange={(e) =>
                    setWeights((prev) => ({...prev, [key]: Number(e.target.value) || 0}))
                  }
                  className="w-16 rounded border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#0A0A0A] px-2 py-1 text-right font-mono tabular-nums"
                />
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-neutral-200 dark:border-neutral-800 text-xs">
            <div>
              <label className="block text-neutral-500 mb-1">Batch Delay (ms)</label>
              <input
                type="number"
                min={500}
                max={5000}
                step={100}
                value={delayMs}
                onChange={(e) => setDelayMs(Number(e.target.value))}
                className="w-full rounded border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#0A0A0A] px-2.5 py-1.5 font-mono"
              />
            </div>
            <div>
              <label className="block text-neutral-500 mb-1">Categories / Batch</label>
              <input
                type="number"
                min={2}
                max={10}
                value={batchLimit}
                onChange={(e) => setBatchLimit(Number(e.target.value))}
                className="w-full rounded border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#0A0A0A] px-2.5 py-1.5 font-mono"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={handleSaveConfig}
            className="w-full rounded-md bg-[#0A0A0A] dark:bg-white text-white dark:text-[#0A0A0A] py-2 text-xs font-semibold hover:opacity-90"
          >
            Save Configuration
          </button>
        </div>
      </div>

      {/* Do Not Contact Suppression List & Activity Log */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-5 space-y-3">
          <h2 className="text-sm font-semibold">
            Do Not Contact Suppression List ({dncEntries.length})
          </h2>
          {dncEntries.length === 0 ? (
            <p className="text-xs text-neutral-500">No suppressed businesses or numbers.</p>
          ) : (
            <div className="divide-y divide-neutral-200 dark:divide-neutral-800 max-h-56 overflow-y-auto">
              {dncEntries.map((entry) => (
                <div key={entry.id} className="py-2 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-medium">{entry.businessName}</p>
                    <p className="text-neutral-500 font-mono">
                      {entry.normalizedPhone || 'No phone'} · {entry.reason}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveDnc(entry)}
                    aria-label={`Remove ${entry.businessName} from Do Not Contact`}
                    className="p-1.5 text-neutral-500 hover:text-[#E50914]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-5 space-y-3">
          <h2 className="text-sm font-semibold">Recent System & Audit Logs</h2>
          {activityLogs.length === 0 ? (
            <p className="text-xs text-neutral-500">No activity recorded yet.</p>
          ) : (
            <div className="divide-y divide-neutral-200 dark:divide-neutral-800 max-h-56 overflow-y-auto">
              {activityLogs.slice(0, 20).map((log) => (
                <div key={log.id} className="py-2 text-xs">
                  <p className="text-[#0A0A0A] dark:text-white">{log.message}</p>
                  <p className="text-[11px] font-mono text-neutral-500 mt-0.5">
                    {new Date(log.timestamp).toLocaleString()} · {log.type}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
