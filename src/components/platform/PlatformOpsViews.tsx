import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  CheckCircle2,
  Cpu,
  CreditCard,
  Database,
  Globe,
  HardDrive,
  Play,
  RefreshCw,
  Send,
  Server,
  Shield,
  Sliders,
  Webhook,
} from 'lucide-react';
import { SUBSCRIPTION_PLANS } from '../../shared/asetra';
import type {
  BackgroundJobRecord,
  PlatformInfrastructurePayload,
  PlatformIntegrationsPayload,
  PlatformNotificationsPayload,
  PlatformOrganisationSummary,
} from '../../types/client';
import { MobileRecordCard } from '../MobilePrimitives';
import {
  EmptyStateRow,
  StatusLabel,
  formatBytes,
  formatDateTime,
  formatUptime,
} from './PlatformVisuals';

/* ============================================================================
   6. Infrastructure & Database Health
   ============================================================================ */
export const InfrastructureSection: React.FC<{
  data: PlatformInfrastructurePayload | null;
  loading: boolean;
  onRefresh: () => void;
}> = ({ data, loading, onRefresh }) => {
  if (loading && !data) {
    return <EmptyStateRow message="Probing PostgreSQL and Express runtime telemetry…" />;
  }
  if (!data) {
    return <EmptyStateRow message="Infrastructure telemetry unavailable." />;
  }

  const maxRows = Math.max(1, ...data.database.tableCounts.map((t) => t.count));

  return (
    <div className="space-y-6">
      {data.security?.revocationCheckWarningInProduction && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-amber-500/15 border border-amber-500/45 flex items-start gap-3 text-xs text-amber-100"
        >
          <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-amber-200">
              Production Security Warning: Token Revocation Check Disabled
            </div>
            <p className="mt-1 text-amber-100/90 leading-relaxed">
              <code className="font-mono">FIREBASE_CHECK_REVOKED</code> is not set to{' '}
              <code className="font-mono">&quot;true&quot;</code> in production. Set{' '}
              <code className="font-mono">FIREBASE_CHECK_REVOKED=true</code> and verify Identity
              Toolkit permissions.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>PostgreSQL Database</span>
            <Database className="w-4 h-4 text-teal-400" />
          </div>
          <div className="mt-2 flex items-center justify-between">
            <StatusLabel
              tone={data.database.status === 'healthy' ? 'emerald' : 'rose'}
              label={data.database.status === 'healthy' ? 'Connected' : 'Degraded'}
              icon={data.database.status === 'healthy' ? 'ok' : 'bad'}
            />
            <span className="font-mono tabular-nums text-sm font-bold text-white">
              {data.database.latencyMs} ms
            </span>
          </div>
          <div className="mt-2 text-[11px] text-slate-400 font-mono truncate">
            {data.database.version || 'PostgreSQL'} · Size {formatBytes(data.database.databaseSizeBytes)}
          </div>
        </div>

        <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>API Availability (Boot)</span>
            <Activity className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-white">
            {data.api.availabilityPercent !== null ? `${data.api.availabilityPercent}%` : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-400 font-mono tabular-nums">
            {data.api.totalRequests} reqs · avg {data.api.avgLatencyMs} ms · max {data.api.maxLatencyMs} ms
          </div>
        </div>

        <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Node Runtime</span>
            <Cpu className="w-4 h-4 text-teal-400" />
          </div>
          <div className="mt-2 text-lg font-bold font-mono tabular-nums text-white">
            {data.runtime.nodeVersion}
          </div>
          <div className="mt-1 text-[11px] text-slate-400 font-mono tabular-nums">
            Uptime {formatUptime(data.api.uptimeSeconds)} · RSS {data.runtime.memoryRssMb} MB
          </div>
        </div>

        <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Database Backups</span>
            <HardDrive className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2">
            <StatusLabel
              tone={data.backups.configured ? 'emerald' : 'slate'}
              label={data.backups.statusLabel}
              icon={data.backups.configured ? 'ok' : 'info'}
            />
          </div>
          <div className="mt-2 text-[11px] text-slate-400">{data.backups.provider}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Table Record Distribution */}
        <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-white">PostgreSQL Table Footprint</h3>
              <p className="text-[11px] text-slate-400">
                Active connections: {data.database.activeConnections ?? 'Restricted'} · Snapshot{' '}
                {formatDateTime(data.runtime.serverTimestamp)}
              </p>
            </div>
            <button
              type="button"
              onClick={onRefresh}
              className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-slate-300 border border-slate-700 rounded hover:text-white cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Probe
            </button>
          </div>

          <div className="space-y-2.5">
            {data.database.tableCounts.map((t) => {
              const pct = Math.round((t.count / maxRows) * 100);
              return (
                <div key={t.table}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-mono text-slate-300">{t.table}</span>
                    <span className="font-mono tabular-nums text-white font-semibold">
                      {t.count.toLocaleString()}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded bg-[#060D1A] border border-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-teal-400"
                      style={{ width: `${Math.max(pct, t.count > 0 ? 3 : 0)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Express API Response Telemetry & Errors */}
        <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-white">Express API & Error Monitoring</h3>
            <p className="text-[11px] text-slate-400">
              Live in-process HTTP counters recorded since {formatDateTime(data.api.startedAt)}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="bg-[#081221] border border-slate-800 rounded p-3">
              <div className="text-[11px] text-slate-400">2xx Success</div>
              <div className="text-lg font-bold font-mono tabular-nums text-emerald-300 mt-0.5">
                {data.api.status2xx}
              </div>
            </div>
            <div className="bg-[#081221] border border-slate-800 rounded p-3">
              <div className="text-[11px] text-slate-400">4xx Client / Auth</div>
              <div className="text-lg font-bold font-mono tabular-nums text-amber-300 mt-0.5">
                {data.api.status4xx}
              </div>
            </div>
            <div className="bg-[#081221] border border-slate-800 rounded p-3">
              <div className="text-[11px] text-slate-400">5xx Server Errors</div>
              <div className="text-lg font-bold font-mono tabular-nums text-rose-300 mt-0.5">
                {data.api.status5xx}
              </div>
            </div>
          </div>

          <div className="bg-[#081221] border border-slate-800 rounded p-3.5 text-xs text-slate-300 space-y-1">
            <div className="font-semibold text-white">Backup Telemetry Notice</div>
            <p className="text-[11px] text-slate-400 leading-relaxed">{data.backups.note}</p>
          </div>

          <div>
            <div className="text-xs font-semibold text-slate-200 mb-2">
              Recent 5xx Server Error Events
            </div>
            <div className="border border-slate-800 rounded bg-[#081221] max-h-44 overflow-y-auto divide-y divide-slate-800/80">
              {data.api.recentErrors.map((err) => (
                <div key={err.id} className="px-3 py-2 text-[11px] flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono text-rose-300 truncate">{err.summary}</div>
                    <div className="text-slate-500 font-mono">{formatDateTime(err.timestamp)}</div>
                  </div>
                  <span className="font-mono text-slate-400 shrink-0">{err.durationMs}ms</span>
                </div>
              ))}
              {data.api.recentErrors.length === 0 && (
                <div className="p-4 text-center text-[11px] text-slate-400">
                  Zero 5xx server errors recorded since server startup.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
   7. Background Jobs & Automation
   ============================================================================ */
export const BackgroundJobsSection: React.FC<{
  jobs: BackgroundJobRecord[];
  webhookConfigured: boolean;
  runningJob: boolean;
  onRunJob: (
    jobType: 'expiry_scan' | 'health_check' | 'subscription_lifecycle',
    testWebhook: boolean
  ) => Promise<void>;
}> = ({ jobs, webhookConfigured, runningJob, onRunJob }) => {
  const [dispatchWebhook, setDispatchWebhook] = useState(false);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white font-display">30-Day Coverage Expiry Scan</h3>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                Scans active warranties, service contracts, and insurance policies across all tenants
                and dispatches expiry alerts to organisation administrators.
              </p>
            </div>
            <Server className="w-5 h-5 text-teal-400 shrink-0" />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
            <label className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={dispatchWebhook}
                disabled={!webhookConfigured}
                onChange={(e) => setDispatchWebhook(e.target.checked)}
                className="w-4 h-4 rounded border-slate-600 bg-[#060D1A]"
              />
              <span>{webhookConfigured ? 'Notify outbound webhook' : 'No webhook configured'}</span>
            </label>
            <button
              type="button"
              disabled={runningJob}
              onClick={() => onRunJob('expiry_scan', dispatchWebhook)}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-teal-500 hover:bg-teal-400 text-[#060D1A] rounded-md disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {runningJob ? 'Executing…' : 'Execute Expiry Scan'}
            </button>
          </div>
        </div>

        <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white font-display">Platform Health Verification</h3>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                Verifies PostgreSQL connectivity, measures roundtrip query latency, audits active
                tenants, and records a formal execution entry in the platform job ledger.
              </p>
            </div>
            <Activity className="w-5 h-5 text-cyan-400 shrink-0" />
          </div>
          <div className="flex items-center justify-end pt-2 border-t border-slate-800">
            <button
              type="button"
              disabled={runningJob}
              onClick={() => onRunJob('health_check', dispatchWebhook)}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#102038] hover:bg-slate-800 text-cyan-300 border border-cyan-500/40 rounded-md disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {runningJob ? 'Running…' : 'Run Health Check'}
            </button>
          </div>
        </div>

        <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-5 space-y-3 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white font-display">
                Subscription Lifecycle &amp; Quotas
              </h3>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                Issues 7/3/1-day trial alerts, starts 7-day grace or read-only suspension when
                periods lapse, and alerts org admins at 80% / 100% quota thresholds.
              </p>
            </div>
            <CreditCard className="w-5 h-5 text-amber-400 shrink-0" />
          </div>
          <div className="flex items-center justify-end pt-2 border-t border-slate-800">
            <button
              type="button"
              disabled={runningJob}
              onClick={() => onRunJob('subscription_lifecycle', false)}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-500/40 rounded-md disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {runningJob ? 'Checking…' : 'Run Subscription Lifecycle Check'}
            </button>
          </div>
        </div>
      </div>

      <div className="bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">Background Job Execution Ledger</h3>
          <span className="text-xs font-mono tabular-nums text-slate-400">{jobs.length} runs</span>
        </div>

        {/* Mobile stacked job cards */}
        <div className="md:hidden divide-y divide-slate-800/80">
          {jobs.map((job) => (
            <MobileRecordCard
              key={job.id}
              dark
              code={formatDateTime(job.createdAt)}
              title={job.jobType}
              subtitle={job.summary}
              badge={
                job.status === 'failed' ? (
                  <StatusLabel tone="rose" label="Failed" icon="bad" />
                ) : job.status === 'warning' ? (
                  <StatusLabel tone="amber" label="Warning" icon="warn" />
                ) : (
                  <StatusLabel tone="emerald" label="Completed" icon="ok" />
                )
              }
              summaryFields={[
                { label: 'Processed', value: job.itemsProcessed },
                { label: 'Duration', value: `${job.durationMs} ms` },
              ]}
              detailFields={[{ label: 'Triggered By', value: job.triggeredByName }]}
            />
          ))}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#081221] border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-2.5 font-medium">Executed At</th>
                <th className="px-4 py-2.5 font-medium">Job Type</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Processed</th>
                <th className="px-4 py-2.5 font-medium">Duration</th>
                <th className="px-4 py-2.5 font-medium">Triggered By</th>
                <th className="px-4 py-2.5 font-medium">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {jobs.map((job) => (
                <tr key={job.id} className="hover:bg-[#102038]/50">
                  <td className="px-4 py-3 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                    {formatDateTime(job.createdAt)}
                  </td>
                  <td className="px-4 py-3 font-mono text-cyan-300 whitespace-nowrap">{job.jobType}</td>
                  <td className="px-4 py-3">
                    {job.status === 'failed' ? (
                      <StatusLabel tone="rose" label="Failed" icon="bad" />
                    ) : job.status === 'warning' ? (
                      <StatusLabel tone="amber" label="Warning" icon="warn" />
                    ) : (
                      <StatusLabel tone="emerald" label="Completed" icon="ok" />
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums text-white">{job.itemsProcessed}</td>
                  <td className="px-4 py-3 font-mono tabular-nums text-slate-300">{job.durationMs} ms</td>
                  <td className="px-4 py-3 text-slate-300">{job.triggeredByName}</td>
                  <td className="px-4 py-3 text-slate-300 max-w-md">{job.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {jobs.length === 0 && (
          <EmptyStateRow message="No background jobs recorded yet. Run a scan above to generate telemetry." />
        )}
      </div>
    </div>
  );
};

/* ============================================================================
   8. API & Integrations
   ============================================================================ */
export const IntegrationsSection: React.FC<{
  data: PlatformIntegrationsPayload | null;
  loading: boolean;
  onTestWebhook: () => Promise<void>;
  onNavigateSettings: () => void;
}> = ({ data, loading, onTestWebhook, onNavigateSettings }) => {
  const [testing, setTesting] = useState(false);

  if (loading && !data) {
    return <EmptyStateRow message="Loading API endpoints and integration telemetry…" />;
  }
  if (!data) {
    return <EmptyStateRow message="Integration diagnostics unavailable." />;
  }

  const handleTest = async () => {
    setTesting(true);
    await onTestWebhook();
    setTesting(false);
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white">Firebase Authentication</span>
            <Shield className="w-4 h-4 text-teal-400" />
          </div>
          <div>
            <StatusLabel
              tone={data.firebase.configured ? 'emerald' : 'amber'}
              label={data.firebase.configured ? 'Project Connected' : 'Default ADC / Config'}
              icon={data.firebase.configured ? 'ok' : 'warn'}
            />
          </div>
          <div className="text-[11px] font-mono text-slate-400 pt-1">
            Project ID: {data.firebase.projectId || 'Not explicitly set'} · Revocation check active
          </div>
        </div>

        <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white">Outbound Governance Webhook</span>
            <Webhook className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-[11px] font-mono text-slate-300 truncate">
            {data.webhook.configured ? data.webhook.url : 'No outbound webhook URL set'}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <StatusLabel tone="teal" label="SSRF Guard Active" icon="ok" />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onNavigateSettings}
                className="min-h-[44px] sm:min-h-0 px-2 text-[11px] text-slate-300 hover:text-white underline cursor-pointer"
              >
                Configure
              </button>
              {data.webhook.configured && (
                <button
                  type="button"
                  disabled={testing}
                  onClick={handleTest}
                  className="min-h-[44px] sm:min-h-0 px-3 py-1.5 text-[11px] font-semibold bg-teal-500/15 text-teal-300 border border-teal-500/40 rounded hover:bg-teal-500/25 disabled:opacity-50 cursor-pointer"
                >
                  {testing ? 'Sending…' : 'Dispatch Test'}
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white">Offline PWA Sync API</span>
            <Globe className="w-4 h-4 text-teal-400" />
          </div>
          <div className="grid grid-cols-3 gap-2 text-center pt-1">
            <div>
              <div className="text-[10px] text-slate-400">Applied</div>
              <div className="text-sm font-bold font-mono tabular-nums text-emerald-300">
                {data.offlineSync.appliedOps}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Conflict</div>
              <div className="text-sm font-bold font-mono tabular-nums text-amber-300">
                {data.offlineSync.conflictOps}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Rejected</div>
              <div className="text-sm font-bold font-mono tabular-nums text-rose-300">
                {data.offlineSync.rejectedOps}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800">
            <h3 className="text-sm font-semibold text-white">Mounted REST Service Surfaces</h3>
            <p className="text-[11px] text-slate-400">
              Active Express routers verified at runtime with RBAC & tenant isolation guards.
            </p>
          </div>
          <div className="divide-y divide-slate-800/80">
            {data.endpoints.map((ep) => (
              <div key={ep.path} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-mono font-semibold text-cyan-300">{ep.path}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">{ep.description}</div>
                </div>
                <StatusLabel tone="slate" label={ep.scope} />
              </div>
            ))}
          </div>
        </div>

        <div className="bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-white">Recent Offline Sync Operations</h3>
              <p className="text-[11px] text-slate-400">
                Total ledger operations: {data.offlineSync.totalOps.toLocaleString()}
              </p>
            </div>
          </div>
          <div className="divide-y divide-slate-800/80 max-h-[380px] overflow-y-auto">
            {data.offlineSync.recentOps.map((op) => (
              <div key={op.id} className="px-5 py-3 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-white">{op.organisationName}</span>
                  <StatusLabel
                    tone={
                      op.status === 'applied'
                        ? 'emerald'
                        : op.status === 'conflict'
                        ? 'amber'
                        : 'rose'
                    }
                    label={op.status}
                  />
                </div>
                <div className="text-[11px] text-slate-300">{op.summary || op.operationType}</div>
                <div className="text-[10px] font-mono text-slate-500">
                  {op.operationType} · {formatDateTime(op.createdAt)}
                </div>
              </div>
            ))}
            {data.offlineSync.recentOps.length === 0 && (
              <EmptyStateRow message="No offline sync operations recorded yet." />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
   9. Platform Notifications
   ============================================================================ */
export const NotificationsSection: React.FC<{
  data: PlatformNotificationsPayload | null;
  organisations: PlatformOrganisationSummary[];
  loading: boolean;
  onBroadcast: (payload: {
    title: string;
    message: string;
    category: 'platform_advisory' | 'security_alert' | 'maintenance_notice';
    targetScope: 'all_active_orgs' | 'single_org';
    organisationId?: number;
  }) => Promise<boolean>;
}> = ({ data, organisations, loading, onBroadcast }) => {
  const [form, setForm] = useState({
    title: '',
    message: '',
    category: 'platform_advisory' as 'platform_advisory' | 'security_alert' | 'maintenance_notice',
    targetScope: 'all_active_orgs' as 'all_active_orgs' | 'single_org',
    organisationId: '',
  });
  const [sending, setSending] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    const ok = await onBroadcast({
      title: form.title,
      message: form.message,
      category: form.category,
      targetScope: form.targetScope,
      organisationId:
        form.targetScope === 'single_org' && form.organisationId
          ? Number(form.organisationId)
          : undefined,
    });
    setSending(false);
    if (ok) {
      setForm((f) => ({ ...f, title: '', message: '' }));
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-2 bg-[#0C182B] border border-slate-800 rounded-lg p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-white font-display">
                Dispatch Platform Advisory Broadcast
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Delivers real persistent notifications to Organisation Administrators inside target workspaces.
              </p>
            </div>
            <Bell className="w-4 h-4 text-teal-400" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Category</label>
              <select
                value={form.category}
                onChange={(e) =>
                  setForm((f) => ({ ...f, category: e.target.value as typeof form.category }))
                }
                className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
              >
                <option value="platform_advisory">Platform Advisory</option>
                <option value="maintenance_notice">Maintenance Notice</option>
                <option value="security_alert">Security Alert</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Target Scope</label>
              <select
                value={form.targetScope}
                onChange={(e) =>
                  setForm((f) => ({ ...f, targetScope: e.target.value as typeof form.targetScope }))
                }
                className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
              >
                <option value="all_active_orgs">All Active Organisations</option>
                <option value="single_org">Specific Organisation</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Target Tenant
              </label>
              <select
                value={form.organisationId}
                disabled={form.targetScope !== 'single_org'}
                onChange={(e) => setForm((f) => ({ ...f, organisationId: e.target.value }))}
                className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-xs text-white disabled:opacity-40 focus:outline-none focus:border-teal-400"
              >
                <option value="">Select organisation…</option>
                {organisations.map((o) => (
                  <option key={o.organisation.id} value={o.organisation.id}>
                    {o.organisation.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Headline</label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={140}
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="e.g. Scheduled PostgreSQL Upgrade Window — Sunday 02:00 UTC"
              className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-400"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Message Body</label>
            <textarea
              rows={3}
              required
              minLength={5}
              maxLength={600}
              value={form.message}
              onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))}
              placeholder="Clear operational notice for organisation administrators…"
              className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-400"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={sending}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-500 hover:bg-teal-400 text-[#060D1A] rounded-md disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              {sending ? 'Dispatching…' : 'Send Broadcast'}
            </button>
          </div>
        </form>

        <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-bold text-white font-display">Global Banner & Metrics</h3>
          {data?.settings.maintenanceMode || data?.settings.platformNotice ? (
            <div className="bg-amber-500/10 border border-amber-500/30 rounded p-3 text-xs text-amber-200 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                <span>
                  {data.settings.maintenanceMode ? 'Maintenance Banner Active' : 'Global Notice Active'}
                </span>
              </div>
              <p className="text-[11px] text-amber-100/90">
                {data.settings.platformNotice || 'Default maintenance advisory displayed.'}
              </p>
            </div>
          ) : (
            <div className="bg-[#081221] border border-slate-800 rounded p-3 text-xs text-slate-400">
              No global header banner is currently active across workspaces.
            </div>
          )}

          {data && (
            <div className="space-y-2 text-xs pt-2 border-t border-slate-800">
              <div className="flex justify-between">
                <span className="text-slate-400">Recent notifications</span>
                <span className="font-mono tabular-nums text-white">{data.summary.total}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Unread across tenants</span>
                <span className="font-mono tabular-nums text-cyan-300">{data.summary.unread}</span>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">Cross-Organisation Notification Ledger</h3>
          <span className="text-xs font-mono text-slate-400">
            {loading && !data ? 'Loading…' : `${data?.recentNotifications.length ?? 0} latest`}
          </span>
        </div>

        {/* Mobile stacked notification cards */}
        <div className="md:hidden divide-y divide-slate-800/80">
          {data?.recentNotifications.map((n) => (
            <MobileRecordCard
              key={n.id}
              dark
              code={formatDateTime(n.createdAt)}
              title={n.title}
              subtitle={n.message}
              badge={n.isRead ? <StatusLabel tone="slate" label="Read" /> : <StatusLabel tone="teal" label="Unread" />}
              summaryFields={[
                { label: 'Organisation', value: n.organisationName },
                { label: 'Category', value: n.category },
              ]}
            />
          ))}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#081221] border-b border-slate-800 text-[11px] text-slate-400">
              <tr>
                <th className="px-4 py-2.5 font-medium">Created</th>
                <th className="px-4 py-2.5 font-medium">Organisation</th>
                <th className="px-4 py-2.5 font-medium">Category</th>
                <th className="px-4 py-2.5 font-medium">Title & Message</th>
                <th className="px-4 py-2.5 font-medium">State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {data?.recentNotifications.map((n) => (
                <tr key={n.id} className="hover:bg-[#102038]/40">
                  <td className="px-4 py-2.5 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                    {formatDateTime(n.createdAt)}
                  </td>
                  <td className="px-4 py-2.5 text-white font-medium whitespace-nowrap">
                    {n.organisationName}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-cyan-300 whitespace-nowrap">
                    {n.category}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="font-semibold text-slate-200">{n.title}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{n.message}</div>
                  </td>
                  <td className="px-4 py-2.5">
                    {n.isRead ? (
                      <StatusLabel tone="slate" label="Read" />
                    ) : (
                      <StatusLabel tone="teal" label="Unread" />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {(!data || data.recentNotifications.length === 0) && (
          <EmptyStateRow message="No cross-tenant notifications recorded yet." />
        )}
      </div>
    </div>
  );
};

/* ============================================================================
   10. Global Configuration
   ============================================================================ */
export const GlobalConfigSection: React.FC<{
  settingsForm: {
    maintenanceMode: boolean;
    allowPublicOrgRegistration: boolean;
    defaultSubscriptionPlan: string;
    supportEmail: string;
    platformNotice: string;
    webhookUrl: string;
  };
  onChange: (next: {
    maintenanceMode: boolean;
    allowPublicOrgRegistration: boolean;
    defaultSubscriptionPlan: string;
    supportEmail: string;
    platformNotice: string;
    webhookUrl: string;
  }) => void;
  saving: boolean;
  onSubmit: (e: React.FormEvent) => Promise<void>;
}> = ({ settingsForm, onChange, saving, onSubmit }) => {
  return (
    <form
      onSubmit={onSubmit}
      className="bg-[#0C182B] border border-slate-800 rounded-lg p-6 max-w-3xl space-y-5"
    >
      <div className="flex items-center justify-between pb-3 border-b border-slate-800">
        <div>
          <h3 className="text-base font-bold text-white font-display">
            Platform Governance & Global Defaults
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Controls global registration gates, tenant default plans, maintenance banners, and
            SSRF-hardened webhook targets.
          </p>
        </div>
        <Sliders className="w-5 h-5 text-teal-400 shrink-0" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">
            Default Subscription Plan (New Tenants)
          </label>
          <select
            value={settingsForm.defaultSubscriptionPlan}
            onChange={(e) =>
              onChange({ ...settingsForm, defaultSubscriptionPlan: e.target.value })
            }
            className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
          >
            {SUBSCRIPTION_PLANS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">
            Platform Support Email
          </label>
          <input
            type="email"
            value={settingsForm.supportEmail}
            onChange={(e) => onChange({ ...settingsForm, supportEmail: e.target.value })}
            placeholder="support@asetra.app"
            className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-teal-400"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="flex items-start gap-3 p-3.5 bg-[#081221] border border-slate-800 rounded-md cursor-pointer">
          <input
            type="checkbox"
            checked={settingsForm.allowPublicOrgRegistration}
            onChange={(e) =>
              onChange({ ...settingsForm, allowPublicOrgRegistration: e.target.checked })
            }
            className="mt-0.5 rounded border-slate-600 bg-[#060D1A]"
          />
          <div className="text-xs">
            <div className="font-semibold text-white">Allow Public Organisation Registration</div>
            <div className="text-slate-400 mt-0.5">
              When disabled, only Platform Super Admins or existing workspace invitations can admit new accounts.
            </div>
          </div>
        </label>

        <label className="flex items-start gap-3 p-3.5 bg-[#081221] border border-slate-800 rounded-md cursor-pointer">
          <input
            type="checkbox"
            checked={settingsForm.maintenanceMode}
            onChange={(e) => onChange({ ...settingsForm, maintenanceMode: e.target.checked })}
            className="mt-0.5 rounded border-slate-600 bg-[#060D1A]"
          />
          <div className="text-xs">
            <div className="font-semibold text-white">Maintenance Advisory Mode</div>
            <div className="text-slate-400 mt-0.5">
              Displays the platform advisory notice banner across all active organisation workspaces.
            </div>
          </div>
        </label>
      </div>

      <div>
        <label className="block text-xs font-medium text-slate-300 mb-1">
          Global Platform Notice Banner
        </label>
        <input
          type="text"
          maxLength={500}
          value={settingsForm.platformNotice}
          onChange={(e) => onChange({ ...settingsForm, platformNotice: e.target.value })}
          placeholder="Optional advisory displayed in tenant headers when active or during maintenance…"
          className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-400"
        />
      </div>

      <div>
        <label className="block text-xs font-medium text-slate-300 mb-1">
          Governance Alert Webhook URL (Public HTTPS/HTTP only)
        </label>
        <input
          type="url"
          value={settingsForm.webhookUrl}
          onChange={(e) => onChange({ ...settingsForm, webhookUrl: e.target.value })}
          placeholder="https://hooks.example.com/asetra-alerts"
          className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-xs text-white font-mono placeholder:text-slate-500 focus:outline-none focus:border-teal-400"
        />
        <p className="text-[11px] text-slate-400 mt-1">
          Private networks, localhost, and cloud metadata addresses are strictly blocked by backend validation.
        </p>
      </div>

      <div className="flex justify-end pt-3 border-t border-slate-800">
        <button
          type="submit"
          disabled={saving}
          className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-500 hover:bg-teal-400 text-[#060D1A] rounded-md disabled:opacity-50 cursor-pointer"
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          {saving ? 'Saving Configuration…' : 'Save Global Configuration'}
        </button>
      </div>
    </form>
  );
};
