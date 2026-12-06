import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Bell,
  Building2,
  CheckCircle2,
  CreditCard,
  Database,
  FileText,
  Globe,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Package,
  Play,
  RefreshCw,
  Server,
  ShieldCheck,
  Sliders,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { resolvePlatformBackSection } from '../lib/navigation';
import { BackButton } from './BackButton';
import { IctBackground } from './IctBackground';
import type {
  PlatformAuditLogRecord,
  PlatformCommandSection,
  PlatformInfrastructurePayload,
  PlatformIntegrationsPayload,
  PlatformNotificationsPayload,
  PlatformOrganisationSummary,
  PlatformOverviewPayload,
  PlatformSecurityPayload,
  PlatformSupportInspectionPayload,
  PlatformSupportSessionRecord,
  PlatformUsersPayload,
} from '../types/client';
import {
  OrganisationsSection,
  PlatformAuditLogsSection,
  SecurityAuditSection,
  SubscriptionsSection,
  UsersAccessSection,
} from './platform/PlatformGovernanceViews';
import type { CreatePlatformOrgInput } from './platform/PlatformGovernanceViews';
import {
  BackgroundJobsSection,
  GlobalConfigSection,
  InfrastructureSection,
  IntegrationsSection,
  NotificationsSection,
} from './platform/PlatformOpsViews';
import {
  AccessRestrictedDark,
  EmptyStateRow,
  PlanDistributionVisual,
  PlatformGrowthChart,
  StatusLabel,
  formatDateTime,
} from './platform/PlatformVisuals';

interface Props {
  onExitPlatformShell?: () => void;
  onRequireReauth?: () => void;
  hasOrgMemberships?: boolean;
}

const NAV_GROUPS: Array<{
  heading: string;
  items: Array<{
    id: PlatformCommandSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }>;
}> = [
  {
    heading: 'Command & Governance',
    items: [
      { id: 'overview', label: 'Platform Overview', icon: LayoutDashboard },
      { id: 'organisations', label: 'Organisation Management', icon: Building2 },
      { id: 'subscriptions', label: 'Subscription & Plans', icon: CreditCard },
      { id: 'users', label: 'Platform Users & Access', icon: Users },
    ],
  },
  {
    heading: 'Security & Operations',
    items: [
      { id: 'audit_logs', label: 'Platform Audit Log', icon: FileText },
      { id: 'security', label: 'Security & Audit Centre', icon: ShieldCheck },
      { id: 'infrastructure', label: 'Infrastructure & DB Health', icon: Database },
      { id: 'jobs', label: 'Background Jobs', icon: Play },
      { id: 'integrations', label: 'API & Integrations', icon: Globe },
    ],
  },
  {
    heading: 'Communications & Policy',
    items: [
      { id: 'notifications', label: 'Platform Notifications', icon: Bell },
      { id: 'settings', label: 'Global Configuration', icon: Sliders },
    ],
  },
];

const SECTION_META: Record<PlatformCommandSection, { title: string; subtitle: string }> = {
  overview: {
    title: 'Platform Overview',
    subtitle: 'Cross-tenant adoption, database & API health, subscription mix, and active governance alerts.',
  },
  organisations: {
    title: 'Organisation Management',
    subtitle: 'Provision tenants, apply lifecycle holds or deletions, manage quotas, and open read-only Support Access.',
  },
  subscriptions: {
    title: 'Subscription & Plan Management',
    subtitle: 'Tier allocations across Starter, Professional, and Enterprise plans with live capacity tracking.',
  },
  users: {
    title: 'Platform Users & Access',
    subtitle: 'Global identity directory, organisation role bindings, and sole Platform Super Administrator ownership.',
  },
  audit_logs: {
    title: 'Platform Audit Log',
    subtitle: 'Immutable ledger of platform console sign-ins, tenant lifecycle actions, and Support Access sessions.',
  },
  security: {
    title: 'Security & Audit Centre',
    subtitle: 'Privileged activity stream, tenant security posture, offline sync anomalies, and enforcement checks.',
  },
  infrastructure: {
    title: 'Infrastructure & Database Health',
    subtitle: 'Live PostgreSQL telemetry, Express API availability, Node runtime footprint, and error logs.',
  },
  jobs: {
    title: 'Background Jobs & Automation',
    subtitle: 'On-demand platform scans, health checks, outbound webhook dispatch, and execution history.',
  },
  integrations: {
    title: 'API & Integrations',
    subtitle: 'Firebase Identity status, SSRF-hardened webhooks, offline PWA sync ledger, and API endpoints.',
  },
  notifications: {
    title: 'Platform Notifications',
    subtitle: 'Dispatch targeted or global broadcasts to Organisation Administrators and monitor notice delivery.',
  },
  settings: {
    title: 'Global Configuration',
    subtitle: 'Default subscription tier, registration gating, global maintenance banner, and webhook policy.',
  },
};

export const PlatformAdminView: React.FC<Props> = ({
  onExitPlatformShell,
  onRequireReauth,
  hasOrgMemberships = false,
}) => {
  const { authUser, getToken, refreshSession, signOutUser } = useAuth();
  const [section, setSection] = useState<PlatformCommandSection>('overview');
  const [sectionHistory, setSectionHistory] = useState<PlatformCommandSection[]>([]);
  const [mobileRailOpen, setMobileRailOpen] = useState(false);

  const [overview, setOverview] = useState<PlatformOverviewPayload | null>(null);
  const [organisations, setOrganisations] = useState<PlatformOrganisationSummary[]>([]);
  const [supportSessions, setSupportSessions] = useState<PlatformSupportSessionRecord[]>([]);
  const [activeSupportInspection, setActiveSupportInspection] =
    useState<PlatformSupportInspectionPayload | null>(null);
  const [platformAuditLogs, setPlatformAuditLogs] = useState<PlatformAuditLogRecord[]>([]);
  const [usersData, setUsersData] = useState<PlatformUsersPayload | null>(null);
  const [securityData, setSecurityData] = useState<PlatformSecurityPayload | null>(null);
  const [infraData, setInfraData] = useState<PlatformInfrastructurePayload | null>(null);
  const [integrationsData, setIntegrationsData] = useState<PlatformIntegrationsPayload | null>(null);
  const [notificationsData, setNotificationsData] = useState<PlatformNotificationsPayload | null>(
    null
  );

  const [loadingCore, setLoadingCore] = useState(true);
  const [loadingSection, setLoadingSection] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [runningJob, setRunningJob] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  const [settingsForm, setSettingsForm] = useState({
    maintenanceMode: false,
    allowPublicOrgRegistration: true,
    defaultSubscriptionPlan: 'starter',
    supportEmail: 'support@asetra.app',
    platformNotice: '',
    webhookUrl: '',
  });

  const handleActionError = useCallback(
    (err: any, fallbackMessage: string) => {
      if (err?.code === 'REAUTH_REQUIRED' && onRequireReauth) {
        onRequireReauth();
      }
      setError(err?.message || fallbackMessage);
    },
    [onRequireReauth]
  );

  const loadCore = useCallback(async () => {
    if (!authUser?.isPlatformSuperAdmin) {
      setLoadingCore(false);
      return;
    }
    setLoadingCore(true);
    setError(null);
    try {
      const token = await getToken();
      const [ov, orgList, supRes] = await Promise.all([
        apiRequest<PlatformOverviewPayload>('/api/platform/overview', { token }),
        apiRequest<{ organisations: PlatformOrganisationSummary[] }>('/api/platform/organisations', {
          token,
        }),
        apiRequest<{ sessions: PlatformSupportSessionRecord[] }>('/api/platform/support-access', {
          token,
        }).catch(() => ({ sessions: [] })),
      ]);
      setOverview(ov);
      setOrganisations(orgList.organisations);
      setSupportSessions(supRes.sessions);
      setSettingsForm({
        maintenanceMode: ov.settings.maintenanceMode,
        allowPublicOrgRegistration: ov.settings.allowPublicOrgRegistration,
        defaultSubscriptionPlan: ov.settings.defaultSubscriptionPlan || 'starter',
        supportEmail: ov.settings.supportEmail || 'support@asetra.app',
        platformNotice: ov.settings.platformNotice || '',
        webhookUrl: ov.settings.webhookUrl || '',
      });
    } catch (err: any) {
      handleActionError(err, 'Failed to load platform command telemetry.');
    } finally {
      setLoadingCore(false);
    }
  }, [authUser?.isPlatformSuperAdmin, getToken, handleActionError]);

  const loadSectionData = useCallback(
    async (target: PlatformCommandSection) => {
      if (!authUser?.isPlatformSuperAdmin) return;
      if (
        !['users', 'audit_logs', 'security', 'infrastructure', 'integrations', 'notifications'].includes(
          target
        )
      ) {
        return;
      }
      setLoadingSection(true);
      setError(null);
      try {
        const token = await getToken();
        if (target === 'users') {
          setUsersData(await apiRequest<PlatformUsersPayload>('/api/platform/users', { token }));
        } else if (target === 'audit_logs') {
          const res = await apiRequest<{ auditLogs: PlatformAuditLogRecord[] }>(
            '/api/platform/audit-logs',
            { token }
          );
          setPlatformAuditLogs(res.auditLogs);
        } else if (target === 'security') {
          setSecurityData(
            await apiRequest<PlatformSecurityPayload>('/api/platform/security', { token })
          );
        } else if (target === 'infrastructure') {
          setInfraData(
            await apiRequest<PlatformInfrastructurePayload>('/api/platform/infrastructure', {
              token,
            })
          );
        } else if (target === 'integrations') {
          setIntegrationsData(
            await apiRequest<PlatformIntegrationsPayload>('/api/platform/integrations', { token })
          );
        } else if (target === 'notifications') {
          setNotificationsData(
            await apiRequest<PlatformNotificationsPayload>('/api/platform/notifications', {
              token,
            })
          );
        }
      } catch (err: any) {
        handleActionError(err, `Failed to load ${SECTION_META[target].title.toLowerCase()}.`);
      } finally {
        setLoadingSection(false);
      }
    },
    [authUser?.isPlatformSuperAdmin, getToken, handleActionError]
  );

  useEffect(() => {
    loadCore();
  }, [loadCore]);

  useEffect(() => {
    loadSectionData(section);
  }, [section, loadSectionData]);

  if (!authUser?.isPlatformSuperAdmin) {
    return <AccessRestrictedDark />;
  }

  const refreshAll = async () => {
    await loadCore();
    await loadSectionData(section);
  };

  const handleSaveOrgGovernance = async (
    orgId: number,
    payload: {
      status: string;
      reason: string;
      suspensionReason: string;
      subscriptionPlan: string;
      maxAssetsLimit: number | null;
      maxUsersLimit: number | null;
    }
  ): Promise<boolean> => {
    setError(null);
    setMessage(null);
    try {
      const token = await getToken();
      await apiRequest(`/api/platform/organisations/${orgId}`, {
        method: 'PATCH',
        token,
        body: payload,
      });
      setMessage('Organisation governance policy updated.');
      await Promise.all([loadCore(), refreshSession()]);
      return true;
    } catch (err: any) {
      handleActionError(err, 'Failed to update organisation settings.');
      return false;
    }
  };

  const handleCreateOrganisation = async (payload: CreatePlatformOrgInput): Promise<boolean> => {
    setError(null);
    setMessage(null);
    try {
      const token = await getToken();
      const res = await apiRequest<{
        organisation: { name: string };
        invitedAdminEmail: string | null;
      }>('/api/platform/organisations', {
        method: 'POST',
        token,
        body: payload,
      });
      setMessage(
        `Provisioned organisation "${res.organisation.name}"${
          res.invitedAdminEmail ? ` and invited ${res.invitedAdminEmail}` : ''
        }.`
      );
      await loadCore();
      return true;
    } catch (err: any) {
      handleActionError(err, 'Failed to create organisation.');
      return false;
    }
  };

  const handleDeleteOrganisation = async (
    orgId: number,
    payload: { confirmName: string; reason: string }
  ): Promise<boolean> => {
    setError(null);
    setMessage(null);
    try {
      const token = await getToken();
      const res = await apiRequest<{ name: string }>(`/api/platform/organisations/${orgId}`, {
        method: 'DELETE',
        token,
        body: payload,
      });
      setMessage(`Permanently deleted organisation "${res.name}".`);
      await Promise.all([loadCore(), refreshSession()]);
      return true;
    } catch (err: any) {
      handleActionError(err, 'Failed to delete organisation.');
      return false;
    }
  };

  const handleStartSupportSession = async (payload: {
    organisationId: number;
    reason: string;
    durationMinutes: number;
  }): Promise<boolean> => {
    setError(null);
    setMessage(null);
    try {
      const token = await getToken();
      const started = await apiRequest<{
        session: PlatformSupportSessionRecord;
        organisation: { name: string };
      }>('/api/platform/support-access/start', {
        method: 'POST',
        token,
        body: payload,
      });
      const snapshot = await apiRequest<PlatformSupportInspectionPayload>(
        `/api/platform/support-access/${started.session.id}/organisation`,
        { token }
      );
      setActiveSupportInspection(snapshot);
      setMessage(`Started Support Access session #${started.session.id} for ${started.organisation.name}.`);
      await loadCore();
      return true;
    } catch (err: any) {
      handleActionError(err, 'Failed to open Support Access session.');
      return false;
    }
  };

  const handleInspectSupportSession = async (sessionId: number): Promise<boolean> => {
    setError(null);
    try {
      const token = await getToken();
      const snapshot = await apiRequest<PlatformSupportInspectionPayload>(
        `/api/platform/support-access/${sessionId}/organisation`,
        { token }
      );
      setActiveSupportInspection(snapshot);
      return true;
    } catch (err: any) {
      handleActionError(err, 'Failed to inspect Support Access session.');
      await loadCore();
      return false;
    }
  };

  const handleEndSupportSession = async (sessionId: number): Promise<boolean> => {
    setError(null);
    setMessage(null);
    try {
      const token = await getToken();
      await apiRequest(`/api/platform/support-access/${sessionId}/end`, {
        method: 'POST',
        token,
      });
      if (activeSupportInspection?.session.id === sessionId) {
        setActiveSupportInspection(null);
      }
      setMessage(`Closed Support Access session #${sessionId}.`);
      await loadCore();
      return true;
    } catch (err: any) {
      handleActionError(err, 'Failed to end Support Access session.');
      return false;
    }
  };

  const handleQuickPlanChange = async (orgId: number, subscriptionPlan: string) => {
    setError(null);
    setMessage(null);
    try {
      const token = await getToken();
      await apiRequest(`/api/platform/organisations/${orgId}`, {
        method: 'PATCH',
        token,
        body: { subscriptionPlan },
      });
      setMessage(`Updated subscription plan to ${subscriptionPlan}.`);
      await Promise.all([loadCore(), refreshSession()]);
    } catch (err: any) {
      handleActionError(err, 'Failed to update subscription tier.');
    }
  };

  const handleTransferOwnership = async (payload: {
    targetUserId: number;
    confirmTargetEmail: string;
    confirmationPhrase: string;
    reason: string;
  }): Promise<boolean> => {
    setError(null);
    setMessage(null);
    try {
      const token = await getToken();
      await apiRequest('/api/platform/transfer-ownership', {
        method: 'POST',
        token,
        body: payload,
      });
      await refreshSession();
      onExitPlatformShell?.();
      return true;
    } catch (err: any) {
      handleActionError(err, 'Failed to complete platform ownership transfer.');
      return false;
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
      setMessage('Global platform configuration saved.');
      await Promise.all([loadCore(), refreshSession()]);
    } catch (err: any) {
      handleActionError(err, 'Failed to save global configuration.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleRunJob = async (jobType: 'expiry_scan' | 'health_check', testWebhook: boolean) => {
    setRunningJob(true);
    setError(null);
    setMessage(null);
    try {
      const token = await getToken();
      const res = await apiRequest<{ job: { summary: string } }>('/api/platform/jobs/run', {
        method: 'POST',
        token,
        body: { jobType, testWebhook },
      });
      setMessage(res.job?.summary || 'Background job executed.');
      await Promise.all([loadCore(), loadSectionData(section)]);
    } catch (err: any) {
      handleActionError(err, 'Failed to run platform job.');
    } finally {
      setRunningJob(false);
    }
  };

  const handleBroadcast = async (payload: {
    title: string;
    message: string;
    category: 'platform_advisory' | 'security_alert' | 'maintenance_notice';
    targetScope: 'all_active_orgs' | 'single_org';
    organisationId?: number;
  }): Promise<boolean> => {
    setError(null);
    setMessage(null);
    try {
      const token = await getToken();
      const res = await apiRequest<{ createdCount: number }>('/api/platform/notifications/broadcast', {
        method: 'POST',
        token,
        body: payload,
      });
      setMessage(`Broadcast delivered to ${res.createdCount} organisation administrator inbox(es).`);
      await loadSectionData('notifications');
      return true;
    } catch (err: any) {
      handleActionError(err, 'Failed to dispatch broadcast.');
      return false;
    }
  };

  const navigateSection = (next: PlatformCommandSection) => {
    setMobileRailOpen(false);
    if (next === section) return;
    setSectionHistory((prev) => {
      if (prev[prev.length - 1] === section) return prev;
      const updated = [...prev, section];
      return updated.length > 20 ? updated.slice(updated.length - 20) : updated;
    });
    setSection(next);
  };

  const goBackSection = () => {
    setMobileRailOpen(false);
    const { target, remainingHistory } = resolvePlatformBackSection(section, sectionHistory);
    setSectionHistory(remainingHistory);
    setSection(target);
  };

  const commandRail = (
    <div className="relative overflow-hidden flex flex-col h-full bg-[#081221] border-r border-slate-800/90 text-slate-200 select-none">
      <IctBackground variant="subtle" tone="dark" />
      <div className="relative z-10 flex flex-col h-full">
        {/* Brand */}
        <div className="px-5 h-16 flex items-center justify-between border-b border-slate-800/90 shrink-0">
          <div>
            <div className="text-sm font-bold tracking-wider text-white font-display flex items-center gap-2">
              <span className="w-2 h-2 rounded-xs bg-teal-400 inline-block" />
              <span>ASETRA</span>
            </div>
            <div className="text-[11px] text-cyan-300 font-medium mt-0.5">
              Platform Console
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileRailOpen(false)}
            aria-label="Close platform navigation"
            className="lg:hidden p-1.5 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.heading}>
              <div className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {group.heading}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = section === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateSection(item.id)}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-teal-500/15 text-teal-300 border border-teal-500/30'
                          : 'text-slate-300 hover:bg-white/5 hover:text-white border border-transparent'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-teal-300' : 'text-slate-400'}`} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Bottom Identity & Sign Out */}
        <div className="p-3 border-t border-slate-800/90 space-y-2.5 shrink-0">
          {onExitPlatformShell && hasOrgMemberships && (
            <button
              type="button"
              onClick={onExitPlatformShell}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-200 bg-[#0C182B] hover:bg-[#102038] border border-slate-700 rounded-md cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-cyan-300" />
              <span>Return to Application</span>
            </button>
          )}

          <div className="flex items-center gap-2.5 px-1 pt-1">
            {authUser.avatarUrl ? (
              <img
                src={authUser.avatarUrl}
                alt={authUser.fullName}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded object-cover border border-slate-700 shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded bg-teal-500/20 border border-teal-500/30 text-teal-300 text-xs font-semibold flex items-center justify-center shrink-0">
                {(authUser.fullName || authUser.email).slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-white truncate">
                {authUser.fullName || authUser.email}
              </div>
              <div className="text-[11px] text-cyan-300 truncate">Sole Platform Owner (1/1)</div>
            </div>
            <button
              type="button"
              onClick={signOutUser}
              title="Sign Out"
              aria-label="Sign Out"
              className="p-1.5 text-slate-400 hover:text-white rounded hover:bg-white/5 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  const meta = SECTION_META[section];

  return (
    <div className="min-h-screen bg-[#060D1A] text-slate-100 flex">
      {/* Desktop Command Rail */}
      <aside className="hidden lg:block w-[268px] shrink-0 sticky top-0 h-screen no-print">
        {commandRail}
      </aside>

      {/* Mobile Drawer */}
      {mobileRailOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="w-[268px] h-full shrink-0">{commandRail}</div>
          <div className="flex-1 bg-black/70" onClick={() => setMobileRailOpen(false)} />
        </div>
      )}

      {/* Main Command Canvas */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="relative overflow-hidden h-16 bg-[#081221]/95 backdrop-blur-xs border-b border-slate-800/90 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30 no-print">
          <IctBackground variant="subtle" tone="dark" />
          <div className="relative z-10 flex items-center justify-between gap-4 w-full">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileRailOpen(true)}
                aria-label="Open platform navigation"
                className="lg:hidden p-2 text-slate-300 hover:text-white rounded-md hover:bg-white/5 cursor-pointer"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <span className="font-mono text-cyan-300 hidden sm:inline">Platform Console</span>
                  <span className="hidden sm:inline text-slate-600">/</span>
                  <span className="font-semibold text-white text-sm truncate">{meta.title}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {overview && (
                <div className="hidden xl:flex items-center gap-3 px-3 py-1.5 rounded bg-[#0C182B] border border-slate-800 text-[11px] font-mono tabular-nums text-slate-300">
                  <span>
                    PG{' '}
                    <strong
                      className={
                        overview.health.databaseStatus === 'healthy' ? 'text-emerald-300' : 'text-rose-300'
                      }
                    >
                      {overview.health.databaseStatus === 'healthy' ? 'OK' : 'DEGRADED'}
                    </strong>{' '}
                    ({overview.health.databaseLatencyMs}ms)
                  </span>
                  <span className="text-slate-700">|</span>
                  <span>
                    API{' '}
                    <strong className="text-cyan-300">
                      {overview.apiTelemetry?.availabilityPercent != null
                        ? `${overview.apiTelemetry.availabilityPercent}%`
                        : 'Active'}
                    </strong>
                  </span>
                </div>
              )}

              <button
                type="button"
                onClick={refreshAll}
                disabled={loadingCore || loadingSection}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#0C182B] hover:bg-[#102038] border border-slate-700 rounded-md disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${loadingCore || loadingSection ? 'animate-spin' : ''}`}
                />
                <span className="hidden sm:inline">Refresh</span>
              </button>

              <button
                type="button"
                onClick={signOutUser}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#0C182B] hover:bg-rose-950/50 border border-slate-700 hover:border-rose-500/40 rounded-md cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 text-rose-300" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto space-y-6">
          {/* Section Title + Back Button on internal platform pages */}
          {section !== 'overview' && (
            <div className="flex items-center gap-3 no-print">
              <BackButton
                variant="dark"
                onClick={goBackSection}
                destinationHint={
                  SECTION_META[resolvePlatformBackSection(section, sectionHistory).target].title
                }
              />
              <span className="text-xs text-slate-400 truncate">
                Return to{' '}
                {SECTION_META[resolvePlatformBackSection(section, sectionHistory).target].title}
              </span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
            <div>
              <h1 className="text-xl font-bold text-white font-display tracking-tight">
                {meta.title}
              </h1>
              <p className="text-xs text-slate-400 mt-1">{meta.subtitle}</p>
            </div>
            {overview && (
              <div className="text-[11px] font-mono text-slate-500">
                Snapshot {formatDateTime(overview.health.serverTimestamp)}
              </div>
            )}
          </div>

          {error && (
            <div className="bg-rose-500/10 border border-rose-500/30 rounded-md px-4 py-3 text-xs text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {message && (
            <div className="bg-teal-500/10 border border-teal-500/30 rounded-md px-4 py-3 text-xs text-teal-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0" />
              <span>{message}</span>
            </div>
          )}

          {/* 1. Platform Overview */}
          {section === 'overview' && (
            <>
              {loadingCore && !overview ? (
                <EmptyStateRow message="Synchronizing global platform telemetry…" />
              ) : overview ? (
                <div className="space-y-6">
                  {/* KPI Strip */}
                  <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3.5">
                    <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-4">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>Organisations</span>
                        <Building2 className="w-3.5 h-3.5 text-teal-400" />
                      </div>
                      <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-white">
                        {overview.stats.totalOrganisations}
                      </div>
                      <div className="mt-1 text-[11px] font-mono text-slate-400">
                        {overview.stats.activeOrganisations} active · {overview.stats.onboardingOrganisations} onboarding
                      </div>
                    </div>

                    <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-4">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>Suspended Orgs</span>
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                      </div>
                      <div
                        className={`mt-2 text-2xl font-bold font-mono tabular-nums ${
                          overview.stats.suspendedOrganisations > 0 ? 'text-rose-300' : 'text-white'
                        }`}
                      >
                        {overview.stats.suspendedOrganisations}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-400">
                        {overview.stats.suspendedOrganisations === 0
                          ? 'All tenants operational'
                          : 'Access currently locked'}
                      </div>
                    </div>

                    <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-4">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>Registered Users</span>
                        <Users className="w-3.5 h-3.5 text-cyan-400" />
                      </div>
                      <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-white">
                        {overview.stats.totalUsers.toLocaleString()}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-400">Verified identities</div>
                    </div>

                    <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-4">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>Managed Assets</span>
                        <Package className="w-3.5 h-3.5 text-teal-400" />
                      </div>
                      <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-white">
                        {overview.stats.totalAssets.toLocaleString()}
                      </div>
                      <div className="mt-1 text-[11px] font-mono text-slate-400">
                        {overview.stats.totalWorkOrders.toLocaleString()} work orders
                      </div>
                    </div>

                    <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-4">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>Database Health</span>
                        <Database className="w-3.5 h-3.5 text-emerald-400" />
                      </div>
                      <div className="mt-2 flex items-baseline gap-2">
                        <span
                          className={`text-xl font-bold font-mono tabular-nums ${
                            overview.health.databaseStatus === 'healthy'
                              ? 'text-emerald-300'
                              : 'text-rose-300'
                          }`}
                        >
                          {overview.health.databaseLatencyMs} ms
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-400">
                        PostgreSQL {overview.health.databaseStatus}
                      </div>
                    </div>

                    <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-4">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>API Availability</span>
                        <Server className="w-3.5 h-3.5 text-cyan-400" />
                      </div>
                      <div className="mt-2 text-xl font-bold font-mono tabular-nums text-cyan-300">
                        {overview.apiTelemetry?.availabilityPercent != null
                          ? `${overview.apiTelemetry.availabilityPercent}%`
                          : 'Active'}
                      </div>
                      <div className="mt-1 text-[11px] font-mono text-slate-400">
                        {overview.apiTelemetry
                          ? `${overview.apiTelemetry.totalRequests} reqs · ${overview.apiTelemetry.status5xx} err`
                          : `Node ${overview.health.nodeVersion}`}
                      </div>
                    </div>
                  </div>

                  {/* Recovery Safeguard Status Card */}
                  {overview.recoveryStatus && (
                    <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded bg-teal-500/15 border border-teal-500/30 flex items-center justify-center">
                          <Lock className="w-4 h-4 text-teal-400" />
                        </div>
                        <div>
                          <div className="text-xs font-semibold text-white">
                            Platform Super Administrator Recovery Posture
                          </div>
                          <div className="text-[11px] text-slate-400">
                            Sole-owner constraint enforced with audited recovery and 15-minute re-authentication checks.
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusLabel
                          tone={overview.recoveryStatus.recoveryEmailConfigured ? 'emerald' : 'amber'}
                          label={
                            overview.recoveryStatus.recoveryEmailConfigured
                              ? 'Recovery Email Configured'
                              : 'Recovery Email Unset'
                          }
                          icon={overview.recoveryStatus.recoveryEmailConfigured ? 'ok' : 'warn'}
                        />
                        <StatusLabel
                          tone={overview.recoveryStatus.recoveryCodeConfigured ? 'teal' : 'slate'}
                          label={
                            overview.recoveryStatus.recoveryCodeConfigured
                              ? 'Recovery Code Required'
                              : 'Code Optional'
                          }
                        />
                        <StatusLabel
                          tone={overview.recoveryStatus.bootstrapEmailConfigured ? 'cyan' : 'slate'}
                          label={
                            overview.recoveryStatus.bootstrapEmailConfigured
                              ? 'Bootstrap Identity Set'
                              : 'Bootstrap Unset'
                          }
                        />
                      </div>
                    </div>
                  )}

                  {/* Growth Trend + Subscription Distribution */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                    <div className="lg:col-span-2 bg-[#0C182B] border border-slate-800 rounded-lg p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <h2 className="text-sm font-bold text-white font-display">
                            Platform Growth Trend
                          </h2>
                          <p className="text-[11px] text-slate-400">
                            Monthly tenant onboarding, user registrations, and asset growth from database records
                          </p>
                        </div>
                      </div>
                      <PlatformGrowthChart data={overview.growthTrend || []} />
                    </div>

                    <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-5 flex flex-col justify-between space-y-4">
                      <div>
                        <div className="flex items-center justify-between">
                          <h2 className="text-sm font-bold text-white font-display">
                            Subscription Mix
                          </h2>
                          <button
                            type="button"
                            onClick={() => navigateSection('subscriptions')}
                            className="text-[11px] text-cyan-300 hover:underline cursor-pointer"
                          >
                            Manage Tiers →
                          </button>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Distribution across {overview.stats.totalOrganisations} tenant(s)
                        </p>
                        <div className="mt-4">
                          <PlanDistributionVisual
                            planBreakdown={overview.stats.planBreakdown}
                            totalOrganisations={overview.stats.totalOrganisations}
                          />
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-800 text-[11px] flex items-center justify-between text-slate-400">
                        <span>Default New Tenant Plan</span>
                        <span className="capitalize font-mono text-teal-300 font-semibold">
                          {overview.settings.defaultSubscriptionPlan}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Critical Alerts + Platform Activity Feed */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                    <div className="bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden">
                      <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
                        <h2 className="text-sm font-bold text-white font-display">
                          Critical Alerts & Signals
                        </h2>
                        <span className="font-mono text-xs text-slate-400">
                          {overview.criticalAlerts?.length ?? 0}
                        </span>
                      </div>
                      <div className="divide-y divide-slate-800/80">
                        {overview.criticalAlerts && overview.criticalAlerts.length > 0 ? (
                          overview.criticalAlerts.map((alert) => (
                            <button
                              key={alert.id}
                              type="button"
                              onClick={() => navigateSection(alert.targetSection)}
                              className="w-full text-left px-5 py-3.5 hover:bg-[#102038]/60 transition-colors cursor-pointer space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-mono text-slate-400">
                                  {alert.category}
                                </span>
                                <StatusLabel
                                  tone={
                                    alert.severity === 'critical'
                                      ? 'rose'
                                      : alert.severity === 'warning'
                                      ? 'amber'
                                      : 'cyan'
                                  }
                                  label={alert.severity}
                                  icon={alert.severity === 'critical' ? 'bad' : 'warn'}
                                />
                              </div>
                              <div className="text-xs font-semibold text-white">{alert.title}</div>
                              <div className="text-[11px] text-slate-400">{alert.detail}</div>
                            </button>
                          ))
                        ) : (
                          <div className="p-6 text-center space-y-1">
                            <CheckCircle2 className="w-6 h-6 text-emerald-400 mx-auto" />
                            <div className="text-xs font-semibold text-white">No Active Platform Alerts</div>
                            <div className="text-[11px] text-slate-400">
                              All tenants, quotas, and infrastructure probes are nominal.
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="lg:col-span-2 bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden">
                      <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Activity className="w-4 h-4 text-teal-400" />
                          <h2 className="text-sm font-bold text-white font-display">
                            Recent Platform Activity
                          </h2>
                        </div>
                        <button
                          type="button"
                          onClick={() => navigateSection('audit_logs')}
                          className="text-[11px] text-cyan-300 hover:underline cursor-pointer"
                        >
                          Platform Audit Log →
                        </button>
                      </div>
                      <div className="divide-y divide-slate-800/80 max-h-[340px] overflow-y-auto">
                        {overview.activityFeed && overview.activityFeed.length > 0 ? (
                          overview.activityFeed.map((item) => (
                            <div
                              key={item.id}
                              className="px-5 py-3 flex items-start justify-between gap-4 text-xs hover:bg-[#102038]/40"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono text-[11px] text-cyan-300">
                                    {item.action}
                                  </span>
                                  <span className="text-slate-600">·</span>
                                  <span className="text-slate-300 font-medium">
                                    {item.organisationName || 'Platform'}
                                  </span>
                                </div>
                                <div className="text-slate-300">{item.summary}</div>
                                <div className="text-[11px] text-slate-500 font-mono">
                                  Actor: {item.actor}
                                </div>
                              </div>
                              <div className="text-[11px] font-mono text-slate-500 whitespace-nowrap shrink-0">
                                {formatDateTime(item.createdAt)}
                              </div>
                            </div>
                          ))
                        ) : (
                          <EmptyStateRow message="No recent platform audit or background job activity recorded." />
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </>
          )}

          {section === 'organisations' && (
            <OrganisationsSection
              organisations={organisations}
              supportSessions={supportSessions}
              activeSupportInspection={activeSupportInspection}
              onSaveOrgGovernance={handleSaveOrgGovernance}
              onCreateOrganisation={handleCreateOrganisation}
              onDeleteOrganisation={handleDeleteOrganisation}
              onStartSupportSession={handleStartSupportSession}
              onInspectSupportSession={handleInspectSupportSession}
              onEndSupportSession={handleEndSupportSession}
              onClearSupportInspection={() => setActiveSupportInspection(null)}
            />
          )}

          {section === 'subscriptions' && (
            <SubscriptionsSection
              organisations={organisations}
              planBreakdown={overview?.stats.planBreakdown || {}}
              defaultPlan={overview?.settings.defaultSubscriptionPlan || 'starter'}
              onUpdatePlan={handleQuickPlanChange}
              onNavigateOrganisations={() => navigateSection('organisations')}
            />
          )}

          {section === 'users' && (
            <UsersAccessSection
              data={usersData}
              currentUserId={authUser.id}
              loading={loadingSection}
              onTransferOwnership={handleTransferOwnership}
            />
          )}

          {section === 'audit_logs' && (
            <PlatformAuditLogsSection logs={platformAuditLogs} loading={loadingSection} />
          )}

          {section === 'security' && (
            <SecurityAuditSection data={securityData} loading={loadingSection} />
          )}

          {section === 'infrastructure' && (
            <InfrastructureSection
              data={infraData}
              loading={loadingSection}
              onRefresh={() => loadSectionData('infrastructure')}
            />
          )}

          {section === 'jobs' && (
            <BackgroundJobsSection
              jobs={overview?.recentJobs || []}
              webhookConfigured={Boolean(overview?.settings.webhookUrl)}
              runningJob={runningJob}
              onRunJob={handleRunJob}
            />
          )}

          {section === 'integrations' && (
            <IntegrationsSection
              data={integrationsData}
              loading={loadingSection}
              onTestWebhook={() => handleRunJob('health_check', true)}
              onNavigateSettings={() => navigateSection('settings')}
            />
          )}

          {section === 'notifications' && (
            <NotificationsSection
              data={notificationsData}
              organisations={organisations}
              loading={loadingSection}
              onBroadcast={handleBroadcast}
            />
          )}

          {section === 'settings' && (
            <GlobalConfigSection
              settingsForm={settingsForm}
              onChange={setSettingsForm}
              saving={savingSettings}
              onSubmit={handleSaveSettings}
            />
          )}
        </main>
      </div>
    </div>
  );
};
