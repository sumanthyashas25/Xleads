import React, {useEffect, useMemo, useState} from 'react';
import {Calendar, CheckCircle2, FileSpreadsheet, Plus, RefreshCw} from 'lucide-react';
import {db, logActivity} from '../db/database';
import {
  getWorkspaceAccessToken,
  googleWorkspaceSignIn,
  googleWorkspaceSignOut,
  initGoogleWorkspaceAuth,
} from '../services/googleAuth';
import {createLeadIntakeGoogleForm, syncLeadsFromGoogleForm} from '../services/googleForms';
import {
  BusinessRecord,
  CrmRecord,
  CrmStage,
  FollowUpItem,
  PhoneNumberRecord,
} from '../types/leads';
import {isSafeExternalUrl} from '../utils/security';

interface CrmPipelineViewProps {
  businesses: BusinessRecord[];
  phones: PhoneNumberRecord[];
  crmRecords: CrmRecord[];
  followUps: FollowUpItem[];
  onSelectBusiness: (biz: BusinessRecord) => void;
  onDataChanged: () => Promise<void>;
}

const KANBAN_STAGES: CrmStage[] = [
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

export const CrmPipelineView: React.FC<CrmPipelineViewProps> = ({
  businesses,
  phones,
  crmRecords,
  followUps,
  onSelectBusiness,
  onDataChanged,
}) => {
  const [subView, setSubView] = useState<'kanban' | 'table' | 'followups'>('kanban');
  const [stageFilter, setStageFilter] = useState<string>('ALL');

  // Google Forms Workspace OAuth state
  const [needsGoogleAuth, setNeedsGoogleAuth] = useState(true);
  const [googleUserEmail, setGoogleUserEmail] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState('x.max Client Lead Discovery Form');
  const [formIdInput, setFormIdInput] = useState('');
  const [createdFormLink, setCreatedFormLink] = useState<string | null>(null);
  const [formsStatus, setFormsStatus] = useState<string | null>(null);
  const [formsLoading, setFormsLoading] = useState(false);

  useEffect(() => {
    const unsub = initGoogleWorkspaceAuth(
      (user) => {
        setNeedsGoogleAuth(false);
        setGoogleUserEmail(user.email);
      },
      () => {
        setNeedsGoogleAuth(true);
        setGoogleUserEmail(null);
      }
    );
    return () => unsub();
  }, []);

  const bizMap = useMemo(() => {
    const map: Record<string, BusinessRecord> = {};
    for (const b of businesses) map[b.id] = b;
    return map;
  }, [businesses]);

  const phoneMap = useMemo(() => {
    const map: Record<string, PhoneNumberRecord> = {};
    for (const p of phones) {
      if (!map[p.businessId]) map[p.businessId] = p;
    }
    return map;
  }, [phones]);

  const crmList = useMemo(() => {
    return crmRecords
      .filter((r) => Boolean(bizMap[r.businessId]))
      .filter((r) => stageFilter === 'ALL' || r.stage === stageFilter);
  }, [crmRecords, bizMap, stageFilter]);

  const handleStageChange = async (businessId: string, nextStage: CrmStage) => {
    const existing = crmRecords.find((r) => r.businessId === businessId);
    const now = new Date().toISOString();
    await db.crm_records.put({
      businessId,
      stage: nextStage,
      notes: existing?.notes ?? '',
      estimatedValueInr: existing?.estimatedValueInr ?? null,
      serviceRequirements: existing?.serviceRequirements ?? [],
      nextFollowUpAt: existing?.nextFollowUpAt ?? null,
      lastContactedAt: nextStage === 'Contacted' ? now : existing?.lastContactedAt ?? null,
      updatedAt: now,
    });
    await logActivity('crm', `Moved "${bizMap[businessId]?.name}" to stage "${nextStage}".`);
    await onDataChanged();
  };

  const handleCompleteFollowUp = async (item: FollowUpItem) => {
    await db.follow_ups.update(item.id, {completed: !item.completed});
    await onDataChanged();
  };

  const handleGoogleSignIn = async () => {
    setFormsLoading(true);
    setFormsStatus(null);
    try {
      const res = await googleWorkspaceSignIn();
      if (res) {
        setNeedsGoogleAuth(false);
        setGoogleUserEmail(res.user.email);
        setFormsStatus('Signed in with Google Forms access.');
      }
    } catch (err) {
      setFormsStatus(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setFormsLoading(false);
    }
  };

  const handleCreateGoogleForm = async () => {
    const token = getWorkspaceAccessToken();
    if (!token) {
      setNeedsGoogleAuth(true);
      return;
    }
    setFormsLoading(true);
    setFormsStatus(null);
    try {
      const created = await createLeadIntakeGoogleForm(token, formTitle);
      setFormIdInput(created.formId);
      setCreatedFormLink(created.responderUri);
      setFormsStatus(`Created Google Form "${created.title}".`);
    } catch (err) {
      setFormsStatus(err instanceof Error ? err.message : 'Failed to create Google Form.');
    } finally {
      setFormsLoading(false);
    }
  };

  const handleSyncFormResponses = async () => {
    const token = getWorkspaceAccessToken();
    if (!token) {
      setNeedsGoogleAuth(true);
      return;
    }
    if (!formIdInput.trim()) {
      setFormsStatus('Enter a Google Form ID to sync responses.');
      return;
    }
    setFormsLoading(true);
    setFormsStatus(null);
    try {
      const result = await syncLeadsFromGoogleForm(token, formIdInput);
      setFormsStatus(
        `Synced ${result.imported} new lead(s) out of ${result.totalResponses} form response(s).`
      );
      await onDataChanged();
    } catch (err) {
      setFormsStatus(err instanceof Error ? err.message : 'Failed to sync form responses.');
    } finally {
      setFormsLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-neutral-200 dark:border-neutral-800 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0A0A0A] dark:text-white">
            Agency CRM & Follow-Ups
          </h1>
          <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
            Track outreach stages, estimated ₹ project values, in-app follow-up reminders, and Google Forms client intake responses.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border border-neutral-300 dark:border-neutral-700 p-0.5 bg-white dark:bg-[#171717]">
            <button
              type="button"
              onClick={() => setSubView('kanban')}
              className={`px-3 py-1.5 text-xs font-medium rounded ${
                subView === 'kanban' ? 'bg-[#E50914] text-white' : 'text-neutral-600 dark:text-neutral-300'
              }`}
            >
              Kanban Board
            </button>
            <button
              type="button"
              onClick={() => setSubView('table')}
              className={`px-3 py-1.5 text-xs font-medium rounded ${
                subView === 'table' ? 'bg-[#E50914] text-white' : 'text-neutral-600 dark:text-neutral-300'
              }`}
            >
              CRM Table
            </button>
            <button
              type="button"
              onClick={() => setSubView('followups')}
              className={`px-3 py-1.5 text-xs font-medium rounded ${
                subView === 'followups' ? 'bg-[#E50914] text-white' : 'text-neutral-600 dark:text-neutral-300'
              }`}
            >
              Follow-Ups ({followUps.filter((f) => !f.completed).length})
            </button>
          </div>
        </div>
      </div>

      {/* Google Forms Integration Bar */}
      <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold flex items-center gap-2 text-[#0A0A0A] dark:text-white">
              <FileSpreadsheet className="h-4 w-4 text-[#E50914]" />
              Google Forms Lead Intake Sync (Optional)
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Create an intake questionnaire in Google Forms or import form submissions directly into your local CRM.
            </p>
          </div>

          {needsGoogleAuth ? (
            <button
              type="button"
              disabled={formsLoading}
              onClick={handleGoogleSignIn}
              className="inline-flex items-center gap-2.5 rounded border border-neutral-300 dark:border-neutral-600 bg-white px-4 py-2 text-xs font-medium text-[#1f1f1f] hover:bg-neutral-50 shadow-sm min-h-[40px]"
            >
              <svg className="h-4 w-4" viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
              </svg>
              <span>Sign in with Google</span>
            </button>
          ) : (
            <div className="flex items-center gap-3 text-xs">
              <span className="text-neutral-600 dark:text-neutral-300">{googleUserEmail}</span>
              <button
                type="button"
                onClick={googleWorkspaceSignOut}
                className="text-[#E50914] hover:underline font-medium"
              >
                Sign out
              </button>
            </div>
          )}
        </div>

        {!needsGoogleAuth && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-neutral-200 dark:border-neutral-800">
            <div className="flex gap-2">
              <input
                type="text"
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="New Google Form title"
                className="flex-1 rounded-md border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#0A0A0A] px-3 py-2 text-xs"
              />
              <button
                type="button"
                disabled={formsLoading}
                onClick={handleCreateGoogleForm}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#E50914] px-3 py-2 text-xs font-medium text-white whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                Create Form
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={formIdInput}
                onChange={(e) => setFormIdInput(e.target.value)}
                placeholder="Existing Google Form ID"
                className="flex-1 rounded-md border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#0A0A0A] px-3 py-2 text-xs font-mono"
              />
              <button
                type="button"
                disabled={formsLoading}
                onClick={handleSyncFormResponses}
                className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-xs font-medium whitespace-nowrap hover:border-[#E50914]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Sync Responses
              </button>
            </div>
          </div>
        )}

        {createdFormLink && isSafeExternalUrl(createdFormLink) && (
          <p className="text-xs">
            Shareable intake link:{' '}
            <a
              href={createdFormLink}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#E50914] underline"
            >
              {createdFormLink}
            </a>
          </p>
        )}
        {formsStatus && <p className="text-xs text-neutral-600 dark:text-neutral-300">{formsStatus}</p>}
      </div>

      {/* Subview Content */}
      {subView === 'followups' ? (
        <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">In-App Follow-Up Reminders</h2>
            <span className="text-[11px] text-neutral-500">
              Reminders display inside the app while open (no background push notifications).
            </span>
          </div>
          {followUps.length === 0 ? (
            <p className="text-xs text-neutral-500 py-4">
              No follow-ups scheduled yet. Open any lead profile to schedule a follow-up date.
            </p>
          ) : (
            <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {followUps.map((item) => (
                <div key={item.id} className="py-3 flex items-center justify-between gap-4 text-xs">
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => handleCompleteFollowUp(item)}
                      aria-label="Toggle follow-up completion"
                      className={`mt-0.5 ${
                        item.completed ? 'text-emerald-500' : 'text-neutral-400 hover:text-[#E50914]'
                      }`}
                    >
                      <CheckCircle2 className="h-4 w-4" />
                    </button>
                    <div>
                      <button
                        type="button"
                        onClick={() => {
                          const b = bizMap[item.businessId];
                          if (b) onSelectBusiness(b);
                        }}
                        className={`font-semibold text-left hover:text-[#E50914] ${
                          item.completed ? 'line-through text-neutral-500' : ''
                        }`}
                      >
                        {item.businessName}
                      </button>
                      <p className="text-neutral-500 mt-0.5">{item.note}</p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums text-neutral-500 shrink-0">
                    <Calendar className="h-3.5 w-3.5" />
                    {item.dueAt.slice(0, 10)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : subView === 'table' ? (
        <div className="space-y-3">
          <div className="flex justify-end">
            <select
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value)}
              aria-label="Filter CRM table by stage"
              className="rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171717] px-3 py-2 text-xs"
            >
              <option value="ALL">All Stages ({crmRecords.length})</option>
              {KANBAN_STAGES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
          <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0A0A0A] text-neutral-500">
                <tr>
                  <th className="p-3 font-medium">Business</th>
                  <th className="p-3 font-medium">Phone</th>
                  <th className="p-3 font-medium">Stage</th>
                  <th className="p-3 font-medium text-right">Est. Value (₹)</th>
                  <th className="p-3 font-medium">Follow-Up</th>
                  <th className="p-3 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {crmList.map((rec) => {
                  const biz = bizMap[rec.businessId];
                  const ph = phoneMap[rec.businessId];
                  if (!biz) return null;
                  return (
                    <tr key={rec.businessId}>
                      <td className="p-3 font-medium">
                        <button
                          type="button"
                          onClick={() => onSelectBusiness(biz)}
                          className="hover:text-[#E50914] text-left"
                        >
                          {biz.name}
                        </button>
                      </td>
                      <td className="p-3 font-mono tabular-nums">
                        {ph ? ph.normalizedPhone : 'Missing'}
                      </td>
                      <td className="p-3">
                        <select
                          value={rec.stage}
                          onChange={(e) => handleStageChange(rec.businessId, e.target.value as CrmStage)}
                          aria-label={`Stage for ${biz.name}`}
                          className="rounded border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#0A0A0A] px-2 py-1 text-xs"
                        >
                          {KANBAN_STAGES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-3 text-right font-mono tabular-nums">
                        {rec.estimatedValueInr ? `₹${rec.estimatedValueInr.toLocaleString('en-IN')}` : '—'}
                      </td>
                      <td className="p-3 font-mono tabular-nums">
                        {rec.nextFollowUpAt ? rec.nextFollowUpAt.slice(0, 10) : '—'}
                      </td>
                      <td className="p-3 text-neutral-500 max-w-[220px] truncate">
                        {rec.notes || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Horizontal Scrollable Kanban Board */
        <div className="flex gap-3 overflow-x-auto pb-4">
          {KANBAN_STAGES.map((stage) => {
            const stageItems = crmRecords.filter((r) => r.stage === stage && bizMap[r.businessId]);
            return (
              <div
                key={stage}
                className="w-64 shrink-0 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] flex flex-col max-h-[540px]"
              >
                <div className="flex items-center justify-between px-3 py-2.5 border-b border-neutral-200 dark:border-neutral-800">
                  <span className="text-xs font-semibold truncate">{stage}</span>
                  <span className="font-mono tabular-nums text-xs text-neutral-500">
                    {stageItems.length}
                  </span>
                </div>
                <div className="p-2.5 space-y-2 overflow-y-auto flex-1">
                  {stageItems.length === 0 ? (
                    <p className="text-[11px] text-neutral-500 text-center py-6">Empty</p>
                  ) : (
                    stageItems.map((rec) => {
                      const biz = bizMap[rec.businessId];
                      const ph = phoneMap[rec.businessId];
                      if (!biz) return null;
                      return (
                        <div
                          key={rec.businessId}
                          className="rounded border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0A0A0A] p-2.5 space-y-1.5 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => onSelectBusiness(biz)}
                            className="font-semibold text-left hover:text-[#E50914] line-clamp-1 w-full"
                          >
                            {biz.name}
                          </button>
                          <p className="text-[11px] text-neutral-500 truncate">
                            {biz.primaryArea} · Score {biz.leadScore}
                          </p>
                          <p className="text-[11px] font-mono tabular-nums text-neutral-600 dark:text-neutral-300">
                            {ph ? ph.normalizedPhone : 'No phone'}
                          </p>
                          <select
                            value={rec.stage}
                            onChange={(e) =>
                              handleStageChange(rec.businessId, e.target.value as CrmStage)
                            }
                            aria-label={`Move ${biz.name} stage`}
                            className="w-full rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171717] px-2 py-1 text-[11px]"
                          >
                            {KANBAN_STAGES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
