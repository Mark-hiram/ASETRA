import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Building2,
  CheckCircle2,
  Database,
  Play,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { ORGANISATION_STATUSES, SUBSCRIPTION_PLANS } from '../shared/asetra';
import type { PlatformOrganisationSummary, PlatformOverviewPayload } from '../types/client';

interface Props {
  onOpenNewOrgModal?: () => void;
}

export const PlatformAdminView: React.FC<Props> = ({ onOpenNewOrgModal }) => {
  const { authUser, getToken, refreshSession } = useAuth();
  const [overview, setOverview] = useState<PlatformOverviewPayload | null>(null);
  const [organisations, setOrganisations] = useState<PlatformOrganisationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [tab, setTab] = useState<'organisations' | 'settings' | 'jobs'>('organisations');
  const [runningJob, setRunningJob] = useState(false);
  const [testWebhookOnJob, setTestWebhookOnJob] = useState(false);

  const [editingOrg, setEditingOrg] = useState<PlatformOrganisationSummary | null>(null);
  const [orgForm, setOrgForm] = useState({
    status: 'active',
    suspensionReason: '',
    subscriptionPlan: 'starter',
    maxAssetsLimit: '',
    maxUsersLimit: '',
  });
  const [savingOrg, setSavingOrg] = useState(false);

  const [settingsForm, setSettingsForm] = useState({
    maintenanceMode: false,
    allowPublicOrgRegistration: true,
    defaultSubscriptionPlan: 'starter',
    supportEmail: 'support@asetra.app',
    platformNotice: '',
    webhookUrl: '',
  });
  const [savingSettings, setSavingSettings] = useState(false);

  const loadData = useCallback(async () => {
    if (!authUser?.isPlatformSuperAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const [ov, orgList] = await Promise.all([
        apiRequest<PlatformOverviewPayload>('/api/platform/overview', { token }),
        apiRequest<{ organisations: PlatformOrganisationSummary[] }>('/api/platform/organisations', {
          token,
        }),
      ]);
      setOverview(ov);
      setOrganisations(orgList.organisations);
      setSettingsForm({
        maintenanceMode: ov.settings.maintenanceMode,
        allowPublicOrgRegistration: ov.settings.allowPublicOrgRegistration,
        defaultSubscriptionPlan: ov.settings.defaultSubscriptionPlan || 'starter',
        supportEmail: ov.settings.supportEmail || 'support@asetra.app',
        platformNotice: ov.settings.platformNotice || '',
        webhookUrl: ov.settings.webhookUrl || '',
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to load platform governance telemetry.');
    } finally {
      setLoading(false);
    }
  }, [authUser?.isPlatformSuperAdmin, getToken]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  if (!authUser?.isPlatformSuperAdmin) {
    return (
      <div className="bg-white border border-red-200 rounded-lg p-6 text-center max-w-lg mx-auto my-8">
        <ShieldAlert className="w-8 h-8 text-red-600 mx-auto" />
        <h2 className="mt-2 text-base font-bold text-[#0F1E36]">Platform Access Restricted</h2>
        <p className="mt-1 text-xs text-slate-600">
          Platform Super Administrator privileges are required to view multi-tenant governance,
          subscription limits, and infrastructure telemetry.
        </p>
      </div>
    );
  }

  const openEditModal = (row: PlatformOrganisationSummary) => {
    setEditingOrg(row);
    setOrgForm({
      status: row.organisation.status || 'active',
      suspensionReason: row.organisation.suspensionReason || '',
      subscriptionPlan: row.organisation.subscriptionPlan || 'starter',
      maxAssetsLimit:
        row.organisation.maxAssetsLimit != null ? String(row.organisation.maxAssetsLimit) : '',
      maxUsersLimit:
        row.organisation.maxUsersLimit != null ? String(row.organisation.maxUsersLimit) : '',
    });
  };

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrg) return;
    setSavingOrg(true);
    setError(null);
    setMessage(null);
    try {
      const token = await getToken();
      await apiRequest(`/api/platform/organisations/${editingOrg.organisation.id}`, {
        method: 'PATCH',
        token,
        body: {
          status: orgForm.status,
          suspensionReason: orgForm.suspensionReason,
          subscriptionPlan: orgForm.subscriptionPlan,
          maxAssetsLimit: orgForm.maxAssetsLimit.trim() ? Number(orgForm.maxAssetsLimit) : null,
          maxUsersLimit: orgForm.maxUsersLimit.trim() ? Number(orgForm.maxUsersLimit) : null,
        },
      });
      setMessage(`Updated governance policy for "${editingOrg.organisation.name}".`);
      setEditingOrg(null);
      await loadData();
      await refreshSession();
    } catch (err: any) {
      setError(err?.message || 'Failed to update organisation.');
    } finally {
      setSavingOrg(false);
    }
  };

  const handleQuickToggleStatus = async (row: PlatformOrganisationSummary) => {
    const nextStatus = row.organisation.status === 'suspended' ? 'active' : 'suspended';
    setError(null);
    setMessage(null);
    try {
      const token = await getToken();
      await apiRequest(`/api/platform/organisations/${row.organisation.id}`, {
        method: 'PATCH',
        token,
        body: {
          status: nextStatus,
          suspensionReason:
            nextStatus === 'suspended' ? 'Suspended via Platform Governance Console' : '',
        },
      });
      setMessage(
        `${nextStatus === 'suspended' ? 'Suspended' : 'Activated'} "${row.organisation.name}".`
      );
      await loadData();
      await refreshSession();
    } catch (err: any) {
      setError(err?.message || 'Failed to update organisation status.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setError(null);
    setMessage(null);
    try {
      const token = await getToken();
      await apiRequest('/api/platform/settings', {
        method: 'PATCH',
        token,
        body: settingsForm,
      });
      setMessage('Platform governance settings updated.');
      await loadData();
      await refreshSession();
    } catch (err: any) {
      setError(err?.message || 'Failed to update platform settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleRunJob = async (jobType: 'expiry_scan' | 'health_check') => {
    setRunningJob(true);
    setError(null);
    setMessage(null);
    try {
      const token = await getToken();
      const res = await apiRequest<{
        job: { summary: string } | null;
      }>('/api/platform/jobs/run', {
        method: 'POST',
        token,
        body: {
          jobType,
          testWebhook: testWebhookOnJob,
        },
      });
      setMessage(res.job?.summary || 'Background job completed.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to run platform job.');
    } finally {
      setRunningJob(false);
    }
  };

  if (loading && !overview) {
    return (
      <div className="py-12 text-center text-sm text-slate-500">
        Loading platform governance metrics…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700">
            <ShieldCheck className="w-4 h-4" />
            <span>Platform Super Administrator Console</span>
          </div>
          <h1 className="text-xl font-bold text-[#0F1E36] mt-0.5">
            Multi-Organisation Governance & System Health
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Manage tenant lifecycle, plan quotas, platform configuration, and scheduled maintenance jobs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
          {onOpenNewOrgModal && (
            <button
              type="button"
              onClick={onOpenNewOrgModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0F1E36] text-white rounded-md hover:bg-[#172b4d] cursor-pointer"
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Onboard Organisation</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
          {error}
        </div>
      )}
      {message && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {/* Platform KPI Strip */}
      {overview && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">Organisations</div>
            <div className="mt-1 text-2xl font-bold font-mono text-[#0F1E36]">
              {overview.stats.totalOrganisations}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {overview.stats.activeOrganisations} active · {overview.stats.suspendedOrganisations} suspended
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">Registered Users</div>
            <div className="mt-1 text-2xl font-bold font-mono text-[#0F1E36]">
              {overview.stats.totalUsers}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">Verified Firebase identities</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">Platform Assets</div>
            <div className="mt-1 text-2xl font-bold font-mono text-[#0F1E36]">
              {overview.stats.totalAssets}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {overview.stats.totalWorkOrders} work orders
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">Offline Sync Batches</div>
            <div className="mt-1 text-2xl font-bold font-mono text-[#0F1E36]">
              {overview.stats.totalOfflineSyncOps}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">Idempotent sync ledger rows</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500 flex items-center gap-1">
              <Database className="w-3.5 h-3.5 text-teal-600" />
              <span>PostgreSQL & Auth</span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <span
                className={`px-2 py-0.5 text-xs font-semibold rounded ${
                  overview.health.databaseStatus === 'healthy'
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-red-100 text-red-800'
                }`}
              >
                {overview.health.databaseStatus.toUpperCase()}
              </span>
              <span className="text-xs font-mono text-slate-600">
                {overview.health.databaseLatencyMs} ms
              </span>
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Firebase Admin:{' '}
              <span className="font-medium text-slate-700">
                {overview.health.firebaseAdminConfigured ? 'Configured' : 'Default Env'}
              </span>{' '}
              · {overview.health.nodeVersion}
            </div>
          </div>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="border-b border-slate-200 flex items-center gap-4">
        {[
          { id: 'organisations', label: `Organisations (${organisations.length})`, icon: Building2 },
          { id: 'settings', label: 'Platform Settings', icon: Settings },
          { id: 'jobs', label: 'Background Jobs & Health', icon: Activity },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as typeof tab)}
              className={`inline-flex items-center gap-1.5 py-2.5 px-1 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                active
                  ? 'border-teal-600 text-teal-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Organisations */}
      {tab === 'organisations' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="py-3 px-4">Organisation</th>
                  <th className="py-3 px-4">Plan & Quotas</th>
                  <th className="py-3 px-4 text-right">Assets</th>
                  <th className="py-3 px-4 text-right">Users</th>
                  <th className="py-3 px-4 text-right">Open WO</th>
                  <th className="py-3 px-4 text-right">Recorded Value</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Governance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {organisations.map((row) => {
                  const org = row.organisation;
                  const status = org.status || 'active';
                  return (
                    <tr key={org.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#0F1E36]">{org.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {org.type} · prefix <span className="font-mono">{org.assetIdPrefix}</span>
                          {org.country ? ` · ${org.country}` : ''}
                        </div>
                        {status === 'suspended' && org.suspensionReason && (
                          <div className="text-[11px] text-red-700 mt-0.5">
                            Reason: {org.suspensionReason}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span className="capitalize font-medium text-slate-800">
                          {org.subscriptionPlan}
                        </span>
                        <div className="text-[11px] text-slate-500 font-mono">
                          Max Assets: {org.maxAssetsLimit ?? 'Plan Default'} · Max Users:{' '}
                          {org.maxUsersLimit ?? 'Plan Default'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono">{row.assetsCount}</td>
                      <td className="py-3 px-4 text-right font-mono">{row.membersCount}</td>
                      <td className="py-3 px-4 text-right font-mono">{row.openWorkOrdersCount}</td>
                      <td className="py-3 px-4 text-right font-mono">
                        {org.currency} {row.totalAssetValue.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold capitalize ${
                            status === 'active'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : status === 'suspended'
                              ? 'bg-red-50 text-red-700 border border-red-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditModal(row)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                          >
                            <Sliders className="w-3 h-3" />
                            <span>Configure</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickToggleStatus(row)}
                            className={`px-2.5 py-1 text-[11px] font-semibold rounded border cursor-pointer ${
                              status === 'suspended'
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                                : 'bg-red-50 border-red-200 text-red-700 hover:bg-red-100'
                            }`}
                          >
                            {status === 'suspended' ? 'Activate' : 'Suspend'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {organisations.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-xs text-slate-500">
                      No organisations registered yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Platform Settings */}
      {tab === 'settings' && (
        <form
          onSubmit={handleSaveSettings}
          className="bg-white border border-slate-200 rounded-lg p-6 max-w-3xl space-y-5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="flex items-start gap-3 p-3.5 border border-slate-200 rounded-md cursor-pointer">
              <input
                type="checkbox"
                checked={settingsForm.allowPublicOrgRegistration}
                onChange={(e) =>
                  setSettingsForm((prev) => ({
                    ...prev,
                    allowPublicOrgRegistration: e.target.checked,
                  }))
                }
                className="mt-0.5 h-4 w-4 text-teal-600 rounded border-slate-300"
              />
              <span className="text-xs">
                <strong className="block font-semibold text-slate-900">
                  Allow Self-Service Organisation Registration
                </strong>
                <span className="text-slate-500">
                  When unchecked, only Platform Super Administrators can provision new tenants.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-3 p-3.5 border border-slate-200 rounded-md cursor-pointer">
              <input
                type="checkbox"
                checked={settingsForm.maintenanceMode}
                onChange={(e) =>
                  setSettingsForm((prev) => ({
                    ...prev,
                    maintenanceMode: e.target.checked,
                  }))
                }
                className="mt-0.5 h-4 w-4 text-amber-600 rounded border-slate-300"
              />
              <span className="text-xs">
                <strong className="block font-semibold text-slate-900">
                  Platform Maintenance Notice Mode
                </strong>
                <span className="text-slate-500">
                  Displays a scheduled maintenance advisory banner to active users.
                </span>
              </span>
            </label>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Default Subscription Plan
              </label>
              <select
                value={settingsForm.defaultSubscriptionPlan}
                onChange={(e) =>
                  setSettingsForm((prev) => ({ ...prev, defaultSubscriptionPlan: e.target.value }))
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                {SUBSCRIPTION_PLANS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Platform Support Email
              </label>
              <input
                type="email"
                value={settingsForm.supportEmail}
                onChange={(e) =>
                  setSettingsForm((prev) => ({ ...prev, supportEmail: e.target.value }))
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Global Platform Notice Banner
              </label>
              <input
                type="text"
                maxLength={500}
                value={settingsForm.platformNotice}
                onChange={(e) =>
                  setSettingsForm((prev) => ({ ...prev, platformNotice: e.target.value }))
                }
                placeholder="Optional platform-wide announcement shown to signed-in members"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Optional Governance Webhook URL (Public HTTPS/HTTP Only)
              </label>
              <input
                type="url"
                value={settingsForm.webhookUrl}
                onChange={(e) =>
                  setSettingsForm((prev) => ({ ...prev, webhookUrl: e.target.value }))
                }
                placeholder="https://hooks.example.org/asetra-platform"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Receives platform job summaries when explicitly tested. Private/loopback IP ranges are blocked.
              </p>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingSettings}
              className="px-4 py-2 text-xs font-semibold bg-teal-600 hover:bg-teal-700 text-white rounded-md disabled:opacity-60 cursor-pointer"
            >
              {savingSettings ? 'Saving…' : 'Save Platform Settings'}
            </button>
          </div>
        </form>
      )}

      {/* Tab 3: Background Jobs & Health */}
      {tab === 'jobs' && overview && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h2 className="text-sm font-bold text-[#0F1E36]">Execute Platform Job</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Run cross-organisation warranty/contract/insurance expiry scans or system health diagnostics.
              </p>
              <label className="mt-2 inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={testWebhookOnJob}
                  onChange={(e) => setTestWebhookOnJob(e.target.checked)}
                  className="h-3.5 w-3.5 text-teal-600 rounded border-slate-300"
                />
                <span>Dispatch summary to configured Webhook URL</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={runningJob}
                onClick={() => handleRunJob('expiry_scan')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-teal-600 hover:bg-teal-700 text-white rounded-md disabled:opacity-60 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Run 30-Day Expiry Scan</span>
              </button>
              <button
                type="button"
                disabled={runningJob}
                onClick={() => handleRunJob('health_check')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0F1E36] hover:bg-[#172b4d] text-white rounded-md disabled:opacity-60 cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5" />
                <span>Run Health Check</span>
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 text-xs font-bold text-[#0F1E36]">
              Recent Background Job History
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4">Timestamp</th>
                    <th className="py-2.5 px-4">Job Type</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4 text-right">Items</th>
                    <th className="py-2.5 px-4 text-right">Duration</th>
                    <th className="py-2.5 px-4">Triggered By</th>
                    <th className="py-2.5 px-4">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {overview.recentJobs.map((job) => (
                    <tr key={job.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {new Date(job.createdAt).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px] font-semibold text-[#0F1E36]">
                        {job.jobType}
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold capitalize ${
                            job.status === 'completed'
                              ? 'bg-emerald-50 text-emerald-700'
                              : job.status === 'warning'
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {job.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono">{job.itemsProcessed}</td>
                      <td className="py-2.5 px-4 text-right font-mono">{job.durationMs} ms</td>
                      <td className="py-2.5 px-4 text-slate-600">{job.triggeredByName}</td>
                      <td className="py-2.5 px-4 text-slate-700">{job.summary}</td>
                    </tr>
                  ))}
                  {overview.recentJobs.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-xs text-slate-500">
                        No background jobs recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Edit Organisation Governance Modal */}
      {editingOrg && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveOrg}
            className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-sm font-bold text-[#0F1E36]">
                  Governance: {editingOrg.organisation.name}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Update tenant status, subscription tier, or explicit quota overrides.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingOrg(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Organisation Status
                </label>
                <select
                  value={orgForm.status}
                  onChange={(e) => setOrgForm((p) => ({ ...p, status: e.target.value }))}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                >
                  {ORGANISATION_STATUSES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              {orgForm.status === 'suspended' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Suspension Reason
                  </label>
                  <input
                    type="text"
                    value={orgForm.suspensionReason}
                    onChange={(e) =>
                      setOrgForm((p) => ({ ...p, suspensionReason: e.target.value }))
                    }
                    placeholder="e.g. Account billing review"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Subscription Plan
                </label>
                <select
                  value={orgForm.subscriptionPlan}
                  onChange={(e) =>
                    setOrgForm((p) => ({ ...p, subscriptionPlan: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                >
                  {SUBSCRIPTION_PLANS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label} ({p.assetLimit})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Max Assets Override
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={orgForm.maxAssetsLimit}
                    onChange={(e) =>
                      setOrgForm((p) => ({ ...p, maxAssetsLimit: e.target.value }))
                    }
                    placeholder="Unlimited"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Max Users Override
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={orgForm.maxUsersLimit}
                    onChange={(e) =>
                      setOrgForm((p) => ({ ...p, maxUsersLimit: e.target.value }))
                    }
                    placeholder="Unlimited"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingOrg(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingOrg}
                className="px-4 py-2 text-xs font-semibold bg-[#0F1E36] text-white rounded-md hover:bg-[#172b4d] disabled:opacity-60 cursor-pointer"
              >
                {savingOrg ? 'Saving…' : 'Save Governance'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
