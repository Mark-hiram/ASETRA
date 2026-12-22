import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Building2,
  CheckCircle2,
  CreditCard,
  Database,
  FileText,
  Globe,
  Keyboard,
  LayoutDashboard,
  LogOut,
  Menu,
  Play,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { resolvePlatformBackSection } from '../lib/navigation';
import { getPlatformSectionFromPath } from '../lib/platformRouting';
import {
  getPlatformShortcutHint,
  PLATFORM_SECTION_SHORTCUTS,
  resolvePlatformShortcut,
} from '../lib/platformShortcuts';
import { BackButton } from './BackButton';
import { HeaderCircuitBand } from './DashboardMotionPrimitives';
import { IctBackground } from './IctBackground';
import { MobileBottomNav, ResponsiveModal } from './MobilePrimitives';
import type {
  EditManualInvoiceInput,
  InvoiceRevisionItem,
  InvoiceStatusType,
  PlatformAuditLogRecord,
  PlatformBillingOverviewPayload,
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
import { PlatformDashboardHome } from './platform/PlatformDashboardHome';
import {
  OrganisationsSection,
  PlatformAuditLogsSection,
  SecurityAuditSection,
  SubscriptionsSection,
  UsersAccessSection,
} from './platform/PlatformGovernanceViews';
import type {
  CreateManualInvoiceInput,
  CreatePlatformOrgInput,
  UpdatePlatformSubscriptionInput,
} from './platform/PlatformGovernanceViews';
import {
  BackgroundJobsSection,
  GlobalConfigSection,
  InfrastructureSection,
  IntegrationsSection,
  NotificationsSection,
} from './platform/PlatformOpsViews';
import { AccessRestrictedDark, formatDateTime } from './platform/PlatformVisuals';

interface Props {
  initialSection?: PlatformCommandSection;
  onSectionChange?: (section: PlatformCommandSection) => void;
  onRequireReauth?: () => void;
  shortcutsDisabled?: boolean;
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
    title: 'Platform Dashboard',
    subtitle: 'Real-time tenant overview, capacity monitoring, system health, audit trail, and governance.',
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

function sanitizePlatformErrorMessage(err: unknown, fallbackMessage: string): string {
  const errObj = err as { code?: unknown; status?: unknown; message?: unknown } | null;
  if (errObj?.code === 'REAUTH_REQUIRED') {
    return 'Recent Google authentication is required before performing sensitive platform actions.';
  }
  if (errObj?.status === 403) {
    return 'You do not have authorization for this platform operation.';
  }
  if (errObj?.status === 429) {
    return 'Too many platform control requests. Please wait a moment and try again.';
  }
  const msg = typeof errObj?.message === 'string' ? errObj.message.trim() : '';
  if (!msg) return fallbackMessage;

  const looksInternal =
    msg.length > 160 ||
    /\b(SQL|SELECT|INSERT|UPDATE|DELETE|ECONN|ENOTFOUND|TypeError|ReferenceError|SyntaxError|stack|postgres|drizzle|firebase|auth\/)\b/i.test(
      msg
    ) ||
    msg.includes('\n') ||
    msg.includes('{');

  if (looksInternal) return fallbackMessage;
  return msg;
}

export const PlatformAdminView: React.FC<Props> = ({
  initialSection = 'overview',
  onSectionChange,
  onRequireReauth,
  shortcutsDisabled = false,
}) => {
  const { authUser, getToken, refreshSession, signOutUser } = useAuth();
  const [section, setSection] = useState<PlatformCommandSection>(initialSection);
  const [sectionHistory, setSectionHistory] = useState<PlatformCommandSection[]>([]);
  const [mobileRailOpen, setMobileRailOpen] = useState(false);
  const [shortcutsHelpOpen, setShortcutsHelpOpen] = useState(false);

  const [overview, setOverview] = useState<PlatformOverviewPayload | null>(null);
  const [organisations, setOrganisations] = useState<PlatformOrganisationSummary[]>([]);
  const [recentAuditLogs, setRecentAuditLogs] = useState<PlatformAuditLogRecord[]>([]);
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
  const [billingData, setBillingData] = useState<PlatformBillingOverviewPayload | null>(null);

  const [loadingOverview, setLoadingOverview] = useState(true);
  const [loadingOrganisations, setLoadingOrganisations] = useState(true);
  const [loadingRecentAudit, setLoadingRecentAudit] = useState(true);
  const [loadingSupportSessions, setLoadingSupportSessions] = useState(true);
  const [loadingSection, setLoadingSection] = useState(false);

  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [organisationsError, setOrganisationsError] = useState<string | null>(null);
  const [recentAuditError, setRecentAuditError] = useState<string | null>(null);
  const [supportSessionsError, setSupportSessionsError] = useState<string | null>(null);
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

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const resolved = getPlatformSectionFromPath(window.location.pathname);
      setSection(resolved);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleActionError = useCallback(
    (err: unknown, fallbackMessage: string) => {
      const errObj = err as { code?: unknown } | null;
      if (errObj?.code === 'REAUTH_REQUIRED' && onRequireReauth) {
        onRequireReauth();
      }
      setError(sanitizePlatformErrorMessage(err, fallbackMessage));
    },
    [onRequireReauth]
  );

  const loadRecentAuditLogs = useCallback(async () => {
    if (!authUser?.isPlatformSuperAdmin) {
      setLoadingRecentAudit(false);
      return;
    }
    setLoadingRecentAudit(true);
    setRecentAuditError(null);
    try {
      const token = await getToken();
      const res = await apiRequest<{ auditLogs: PlatformAuditLogRecord[] }>(
        '/api/platform/audit-logs?limit=20',
        { token }
      );
      setRecentAuditLogs(res.auditLogs);
    } catch (err) {
      setRecentAuditError(
        sanitizePlatformErrorMessage(err, 'Unable to load recent platform audit log entries.')
      );
    } finally {
      setLoadingRecentAudit(false);
    }
  }, [authUser?.isPlatformSuperAdmin, getToken]);

  const loadCore = useCallback(async () => {
    if (!authUser?.isPlatformSuperAdmin) {
      setLoadingOverview(false);
      setLoadingOrganisations(false);
      setLoadingRecentAudit(false);
      setLoadingSupportSessions(false);
      return;
    }

    setLoadingOverview(true);
    setLoadingOrganisations(true);
    setLoadingSupportSessions(true);
    setOverviewError(null);
    setOrganisationsError(null);
    setSupportSessionsError(null);

    let token: string;
    try {
      token = await getToken();
    } catch (err) {
      const safe = sanitizePlatformErrorMessage(err, 'Unable to authenticate platform session.');
      setOverviewError(safe);
      setOrganisationsError(safe);
      setSupportSessionsError(safe);
      setLoadingOverview(false);
      setLoadingOrganisations(false);
      setLoadingSupportSessions(false);
      setLoadingRecentAudit(false);
      return;
    }

    const overviewPromise = apiRequest<PlatformOverviewPayload>('/api/platform/overview', { token })
      .then((ov) => {
        setOverview(ov);
        setSettingsForm({
          maintenanceMode: ov.settings.maintenanceMode,
          allowPublicOrgRegistration: ov.settings.allowPublicOrgRegistration,
          defaultSubscriptionPlan: ov.settings.defaultSubscriptionPlan || 'starter',
          supportEmail: ov.settings.supportEmail || 'support@asetra.app',
          platformNotice: ov.settings.platformNotice || '',
          webhookUrl: ov.settings.webhookUrl || '',
        });
      })
      .catch((err) => {
        setOverviewError(
          sanitizePlatformErrorMessage(err, 'Unable to load platform summary and system health.')
        );
      })
      .finally(() => setLoadingOverview(false));

    const orgsPromise = apiRequest<{ organisations: PlatformOrganisationSummary[] }>(
      '/api/platform/organisations',
      { token }
    )
      .then((res) => {
        setOrganisations(res.organisations);
      })
      .catch((err) => {
        setOrganisationsError(
          sanitizePlatformErrorMessage(err, 'Unable to load organisations directory.')
        );
      })
      .finally(() => setLoadingOrganisations(false));

    const supportPromise = apiRequest<{ sessions: PlatformSupportSessionRecord[] }>(
      '/api/platform/support-access',
      { token }
    )
      .then((res) => {
        setSupportSessions(res.sessions);
      })
      .catch((err) => {
        setSupportSessionsError(
          sanitizePlatformErrorMessage(err, 'Unable to load Support Access sessions.')
        );
      })
      .finally(() => setLoadingSupportSessions(false));

    await Promise.all([overviewPromise, orgsPromise, supportPromise, loadRecentAuditLogs()]);
  }, [authUser?.isPlatformSuperAdmin, getToken, loadRecentAuditLogs]);

  const loadSectionData = useCallback(
    async (target: PlatformCommandSection) => {
      if (!authUser?.isPlatformSuperAdmin) return;
      if (
        ![
          'subscriptions',
          'users',
          'audit_logs',
          'security',
          'infrastructure',
          'integrations',
          'notifications',
        ].includes(target)
      ) {
        return;
      }
      setLoadingSection(true);
      setError(null);
      try {
        const token = await getToken();
        if (target === 'subscriptions') {
          setBillingData(
            await apiRequest<PlatformBillingOverviewPayload>('/api/platform/billing', { token })
          );
        } else if (target === 'users') {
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
      } catch (err) {
        handleActionError(err, `Unable to load ${SECTION_META[target].title.toLowerCase()}.`);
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

  const refreshAll = useCallback(async () => {
    await loadCore();
    await loadSectionData(section);
  }, [loadCore, loadSectionData, section]);

  const navigateSection = useCallback(
    (next: PlatformCommandSection) => {
      setMobileRailOpen(false);
      setShortcutsHelpOpen(false);
      if (next === section) return;
      setSectionHistory((prev) => {
        if (prev[prev.length - 1] === section) return prev;
        const updated = [...prev, section];
        return updated.length > 20 ? updated.slice(updated.length - 20) : updated;
      });
      setSection(next);
      onSectionChange?.(next);
    },
    [onSectionChange, section]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!authUser?.isPlatformSuperAdmin) return;

    const handleGlobalShortcut = (event: KeyboardEvent) => {
      const resolved = resolvePlatformShortcut(event, {
        disabled: shortcutsDisabled,
        helpOpen: shortcutsHelpOpen,
      });
      if (!resolved) return;

      event.preventDefault();
      if (resolved.type === 'navigate') {
        navigateSection(resolved.section);
      } else if (resolved.type === 'refresh') {
        void refreshAll();
      } else if (resolved.type === 'toggle_help') {
        setShortcutsHelpOpen((prev) => !prev);
      } else if (resolved.type === 'close_help') {
        setShortcutsHelpOpen(false);
      }
    };

    window.addEventListener('keydown', handleGlobalShortcut);
    return () => window.removeEventListener('keydown', handleGlobalShortcut);
  }, [
    authUser?.isPlatformSuperAdmin,
    navigateSection,
    refreshAll,
    shortcutsDisabled,
    shortcutsHelpOpen,
  ]);

  if (!authUser?.isPlatformSuperAdmin) {
    return <AccessRestrictedDark />;
  }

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
    } catch (err) {
      handleActionError(err, 'Unable to update organisation settings.');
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
    } catch (err) {
      handleActionError(err, 'Unable to create organisation.');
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
    } catch (err) {
      handleActionError(err, 'Unable to delete organisation.');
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
      setMessage(
        `Started Support Access session #${started.session.id} for ${started.organisation.name}.`
      );
      await loadCore();
      return true;
    } catch (err) {
      handleActionError(err, 'Unable to open Support Access session.');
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
    } catch (err) {
      handleActionError(err, 'Unable to inspect Support Access session.');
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
    } catch (err) {
      handleActionError(err, 'Unable to end Support Access session.');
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
      await Promise.all([
        loadCore(),
        refreshSession(),
        ...(section === 'subscriptions' ? [loadSectionData('subscriptions')] : []),
      ]);
    } catch (err) {
      handleActionError(err, 'Unable to update subscription plan.');
    }
  };

  const handleUpdateSubscription = async (
    orgId: number,
    payload: UpdatePlatformSubscriptionInput
  ): Promise<boolean> => {
    setError(null);
    setMessage(null);
    try {
      const token = await getToken();
      await apiRequest(`/api/platform/billing/organisations/${orgId}`, {
        method: 'PATCH',
        token,
        body: payload,
      });
      setMessage('Tenant subscription policy updated.');
      await Promise.all([loadCore(), loadSectionData('subscriptions'), refreshSession()]);
      return true;
    } catch (err) {
      handleActionError(err, 'Unable to update tenant subscription policy.');
      return false;
    }
  };

  const handleResolveUpgradeRequest = async (
    requestId: number,
    payload: { decision: 'approved' | 'declined'; reason: string }
  ): Promise<boolean> => {
    setError(null);
    setMessage(null);
    try {
      const token = await getToken();
      await apiRequest(`/api/platform/billing/upgrade-requests/${requestId}/resolve`, {
        method: 'POST',
        token,
        body: payload,
      });
      setMessage(
        payload.decision === 'approved'
          ? 'Plan upgrade request approved and organisation updated.'
          : 'Plan upgrade request declined.'
      );
      await Promise.all([loadCore(), loadSectionData('subscriptions')]);
      return true;
    } catch (err) {
      handleActionError(err, 'Unable to resolve plan upgrade request.');
      return false;
    }
  };

  const handleCreateManualInvoice = async (payload: CreateManualInvoiceInput): Promise<boolean> => {
    setError(null);
    setMessage(null);
    try {
      const token = await getToken();
      const res = await apiRequest<{ invoice?: { invoiceNumber?: string } }>(
        '/api/platform/billing/invoices',
        {
          method: 'POST',
          token,
          body: payload,
        }
      );
      setMessage(
        res.invoice?.invoiceNumber
          ? `Recorded manual invoice ${res.invoice.invoiceNumber}.`
          : 'Manual invoice recorded.'
      );
      await Promise.all([loadCore(), loadSectionData('subscriptions')]);
      return true;
    } catch (err) {
      handleActionError(err, 'Unable to record manual invoice.');
      return false;
    }
  };

  const handleUpdateInvoiceStatus = async (
    invoiceId: number,
    payload: { status: InvoiceStatusType; paidDate?: string; reason: string; expectedVersion?: number }
  ): Promise<boolean> => {
    setError(null);
    setMessage(null);
    try {
      const token = await getToken();
      await apiRequest(`/api/platform/billing/invoices/${invoiceId}`, {
        method: 'PATCH',
        token,
        body: payload,
      });
      setMessage('Manual invoice updated.');
      await Promise.all([loadCore(), loadSectionData('subscriptions')]);
      return true;
    } catch (err) {
      handleActionError(err, 'Unable to update manual invoice status.');
      return false;
    }
  };

  const handleEditInvoice = async (
    invoiceId: number,
    payload: EditManualInvoiceInput
  ): Promise<boolean> => {
    setError(null);
    setMessage(null);
    try {
      const token = await getToken();
      const res = await apiRequest<{ invoice?: { invoiceNumber?: string }; noChange?: boolean }>(
        `/api/platform/billing/invoices/${invoiceId}`,
        {
          method: 'PATCH',
          token,
          body: payload,
        }
      );
      setMessage(
        res.noChange
          ? 'No invoice fields were changed.'
          : res.invoice?.invoiceNumber
          ? `Saved revision for invoice ${res.invoice.invoiceNumber}.`
          : 'Invoice revision saved.'
      );
      await Promise.all([loadCore(), loadSectionData('subscriptions')]);
      return true;
    } catch (err) {
      handleActionError(err, 'Unable to save invoice changes.');
      return false;
    }
  };

  const handleVoidInvoice = async (
    invoiceId: number,
    payload: { reason: string; expectedVersion?: number }
  ): Promise<boolean> => {
    setError(null);
    setMessage(null);
    try {
      const token = await getToken();
      const res = await apiRequest<{ invoice?: { invoiceNumber?: string } }>(
        `/api/platform/billing/invoices/${invoiceId}/void`,
        {
          method: 'POST',
          token,
          body: payload,
        }
      );
      setMessage(
        res.invoice?.invoiceNumber
          ? `Voided invoice ${res.invoice.invoiceNumber}.`
          : 'Invoice voided.'
      );
      await Promise.all([loadCore(), loadSectionData('subscriptions')]);
      return true;
    } catch (err) {
      handleActionError(err, 'Unable to void invoice.');
      return false;
    }
  };

  const handleReplaceInvoice = async (
    originalInvoiceId: number,
    payload: CreateManualInvoiceInput
  ): Promise<boolean> => {
    setError(null);
    setMessage(null);
    try {
      const token = await getToken();
      const res = await apiRequest<{ invoice?: { invoiceNumber?: string } }>(
        `/api/platform/billing/invoices/${originalInvoiceId}/replace`,
        {
          method: 'POST',
          token,
          body: payload,
        }
      );
      setMessage(
        res.invoice?.invoiceNumber
          ? `Created replacement invoice ${res.invoice.invoiceNumber}.`
          : 'Replacement invoice created.'
      );
      await Promise.all([loadCore(), loadSectionData('subscriptions')]);
      return true;
    } catch (err) {
      handleActionError(err, 'Unable to create replacement invoice.');
      return false;
    }
  };

  const handleFetchInvoiceRevisions = async (
    invoiceId: number
  ): Promise<{ invoiceNumber: string; revisions: InvoiceRevisionItem[] } | null> => {
    try {
      const token = await getToken();
      return await apiRequest<{ invoiceNumber: string; revisions: InvoiceRevisionItem[] }>(
        `/api/platform/billing/invoices/${invoiceId}/revisions`,
        { token }
      );
    } catch (err) {
      handleActionError(err, 'Unable to load invoice revision history.');
      return null;
    }
  };

  const handleUpdateExchangeRate = async (
    currency: string,
    payload: { ratePerUsd: number; reason: string }
  ): Promise<boolean> => {
    setError(null);
    setMessage(null);
    try {
      const token = await getToken();
      await apiRequest(`/api/platform/billing/exchange-rates/${encodeURIComponent(currency)}`, {
        method: 'PATCH',
        token,
        body: payload,
      });
      setMessage(`Updated manual exchange rate for ${currency}.`);
      await loadSectionData('subscriptions');
      return true;
    } catch (err) {
      handleActionError(err, `Unable to update exchange rate for ${currency}.`);
      return false;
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
      return true;
    } catch (err) {
      handleActionError(err, 'Unable to complete platform ownership transfer.');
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
    } catch (err) {
      handleActionError(err, 'Unable to save global configuration.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleRunJob = async (
    jobType: 'expiry_scan' | 'health_check' | 'subscription_lifecycle',
    testWebhook: boolean
  ) => {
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
      if (jobType === 'subscription_lifecycle' && section !== 'subscriptions') {
        setBillingData(null);
      }
      await Promise.all([loadCore(), loadSectionData(section)]);
    } catch (err) {
      handleActionError(err, 'Unable to execute platform job.');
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
      setMessage(
        `Broadcast delivered to ${res.createdCount} organisation administrator inbox(es).`
      );
      await loadSectionData('notifications');
      return true;
    } catch (err) {
      handleActionError(err, 'Unable to dispatch broadcast.');
      return false;
    }
  };

  const goBackSection = () => {
    setMobileRailOpen(false);
    const { target, remainingHistory } = resolvePlatformBackSection(section, sectionHistory);
    setSectionHistory(remainingHistory);
    setSection(target);
    onSectionChange?.(target);
  };

  // Dedicated Platform Console sidebar (no ICT background here; amber active accent on dark navy)
  const commandRail = (
    <div className="flex flex-col h-full bg-[#081221] border-r border-slate-800/90 text-slate-200 select-none">
      <div className="px-5 h-16 flex items-center justify-between border-b border-slate-800/90 shrink-0">
        <div>
          <div className="text-sm font-bold tracking-wider text-white font-display flex items-center gap-2">
            <span className="w-2 h-2 rounded-xs bg-amber-400 inline-block" />
            <span>ASETRA</span>
          </div>
          <div className="text-[11px] text-amber-300 font-medium mt-0.5">
            Platform Console
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileRailOpen(false)}
          aria-label="Close platform navigation"
          className="lg:hidden p-1.5 text-slate-300 hover:text-white cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav aria-label="Platform Console navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.heading}>
            <div className="px-2.5 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {group.heading}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                const shortcutHint = getPlatformShortcutHint(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    title={shortcutHint ? `${item.label} (${shortcutHint})` : item.label}
                    onClick={() => navigateSection(item.id)}
                    className={`w-full min-h-[44px] lg:min-h-0 flex items-center justify-between gap-2 px-3 py-2 rounded-md text-xs font-medium transition-colors motion-reduce:transition-none cursor-pointer ${
                      active
                        ? 'bg-amber-500/15 text-amber-300 border border-amber-500/35'
                        : 'text-slate-300 hover:bg-white/5 hover:text-white border border-transparent'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-amber-400' : 'text-slate-400'}`} />
                      <span className="truncate">{item.label}</span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      {item.id === 'subscriptions' &&
                        (billingData?.summary.pendingUpgradeRequests ??
                          overview?.stats.pendingUpgradeRequests ??
                          0) > 0 && (
                          <span
                            aria-label={`${
                              billingData?.summary.pendingUpgradeRequests ??
                              overview?.stats.pendingUpgradeRequests ??
                              0
                            } pending upgrade requests`}
                            className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] font-bold font-mono tabular-nums rounded bg-amber-400 text-[#060D1A]"
                          >
                            {billingData?.summary.pendingUpgradeRequests ??
                              overview?.stats.pendingUpgradeRequests ??
                              0}
                          </span>
                        )}
                      {shortcutHint && (
                        <kbd
                          className={`hidden lg:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono rounded border shrink-0 ${
                            active
                              ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                              : 'bg-[#0C182B] border-slate-700/80 text-slate-400'
                          }`}
                        >
                          {shortcutHint}
                        </kbd>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-slate-800/90 shrink-0 pb-safe">
        <div className="flex items-center gap-2.5 px-1">
          {authUser.avatarUrl ? (
            <img
              src={authUser.avatarUrl}
              alt={authUser.fullName}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded object-cover border border-slate-700 shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded bg-amber-500/20 border border-amber-500/35 text-amber-300 text-xs font-semibold flex items-center justify-center shrink-0">
              {(authUser.fullName || authUser.email).slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-white truncate">
              {authUser.fullName || authUser.email}
            </div>
            <div className="text-[11px] text-amber-300 truncate">Platform Super Admin</div>
          </div>
          <button
            type="button"
            onClick={signOutUser}
            title="Sign Out"
            aria-label="Sign Out"
            className="min-w-[44px] min-h-[44px] lg:min-w-0 lg:min-h-0 inline-flex items-center justify-center p-1.5 text-slate-300 hover:text-white rounded hover:bg-white/5 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  const meta = SECTION_META[section];
  const coreBusy =
    loadingOverview || loadingOrganisations || loadingRecentAudit || loadingSupportSessions;

  return (
    <div className="min-h-screen bg-[#060D1A] text-slate-100 flex">
      {/* Desktop Command Rail */}
      <aside className="hidden lg:block w-[268px] shrink-0 sticky top-0 h-screen no-print">
        {commandRail}
      </aside>

      {/* Mobile Drawer */}
      {mobileRailOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="w-[268px] max-w-[85vw] h-full shrink-0">{commandRail}</div>
          <div className="flex-1 bg-black/70" onClick={() => setMobileRailOpen(false)} />
        </div>
      )}

      {/* Main Command Canvas */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Header ONLY has ICT circuit/grid background */}
        <header className="relative overflow-hidden h-12 sm:h-16 pt-safe bg-[#081221] border-b border-slate-800/90 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 sticky top-0 z-30 no-print">
          <IctBackground variant="subtle" tone="dark" />
          <div className="relative z-10 flex items-center justify-between gap-2 sm:gap-4 w-full">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileRailOpen(true)}
                aria-label="Open platform navigation"
                className="lg:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-200 hover:text-white rounded-md hover:bg-white/5 cursor-pointer shrink-0"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="min-w-0 flex items-center gap-2.5">
                <span className="font-bold font-display text-white text-sm sm:text-base tracking-tight truncate">
                  ASETRA Platform Console
                </span>
                <span className="hidden sm:inline text-slate-500">/</span>
                <span className="hidden sm:inline text-xs font-medium text-amber-300 truncate">
                  {meta.title}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
              {overview && (
                <div className="hidden xl:flex items-center gap-3 px-3 py-1.5 rounded bg-[#0C182B] border border-slate-800 text-[11px] font-mono tabular-nums text-slate-200">
                  <span>
                    DB{' '}
                    <strong
                      className={
                        overview.health.databaseStatus === 'healthy'
                          ? 'text-emerald-300'
                          : 'text-rose-300'
                      }
                    >
                      {overview.health.databaseStatus === 'healthy' ? 'OK' : 'DEGRADED'}
                    </strong>{' '}
                    ({overview.health.databaseLatencyMs}ms)
                  </span>
                  <span className="text-slate-600">|</span>
                  <span>
                    API{' '}
                    <strong className="text-teal-300">
                      {overview.apiTelemetry?.availabilityPercent != null
                        ? `${overview.apiTelemetry.availabilityPercent}%`
                        : 'Active'}
                    </strong>
                  </span>
                </div>
              )}

              <button
                type="button"
                onClick={() => setShortcutsHelpOpen(true)}
                aria-label="Keyboard shortcuts"
                title="Keyboard shortcuts (?)"
                className="hidden lg:inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-[#0C182B] hover:bg-[#102038] border border-slate-700 rounded-md cursor-pointer"
              >
                <Keyboard className="w-3.5 h-3.5 text-amber-300" />
                <span>Shortcuts</span>
                <kbd className="px-1 py-0.2 bg-[#081221] border border-slate-700 rounded text-[10px] font-mono text-slate-300">
                  ?
                </kbd>
              </button>

              <button
                type="button"
                onClick={refreshAll}
                disabled={coreBusy || loadingSection}
                aria-label="Refresh platform data"
                title="Refresh platform data (Alt+R)"
                className="min-w-[44px] min-h-[44px] lg:min-w-0 lg:min-h-0 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-slate-100 bg-[#0C182B] hover:bg-[#102038] border border-slate-700 rounded-md disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${
                    coreBusy || loadingSection ? 'animate-spin motion-reduce:animate-none' : ''
                  }`}
                />
                <span className="hidden sm:inline">Refresh</span>
              </button>

              <button
                type="button"
                onClick={signOutUser}
                aria-label="Sign Out"
                className="min-w-[44px] min-h-[44px] lg:min-w-0 lg:min-h-0 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-slate-100 bg-[#0C182B] hover:bg-rose-950/50 border border-slate-700 hover:border-rose-500/40 rounded-md cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 text-rose-300" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-6 lg:p-8 pb-20 lg:pb-8 max-w-[1440px] w-full mx-auto space-y-5 sm:space-y-6">
          {section !== 'overview' && (
            <div className="flex items-center gap-3 no-print">
              <BackButton
                variant="dark"
                onClick={goBackSection}
                destinationHint={
                  SECTION_META[resolvePlatformBackSection(section, sectionHistory).target].title
                }
              />
              <span className="text-xs text-slate-300 truncate">
                Return to{' '}
                {SECTION_META[resolvePlatformBackSection(section, sectionHistory).target].title}
              </span>
            </div>
          )}

          <div
            className={`relative overflow-hidden rounded-lg flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2 ${
              section === 'overview'
                ? 'px-4 py-3 sm:px-5 sm:py-4 bg-[#0C182B]/70 border border-slate-800/80'
                : ''
            }`}
          >
            {section === 'overview' && <HeaderCircuitBand />}
            <div className="relative z-10">
              <h1 className="text-xl font-bold text-white font-display tracking-tight">
                {meta.title}
              </h1>
              <p className="text-xs text-slate-300 mt-1">{meta.subtitle}</p>
            </div>
            {overview && (
              <div className="relative z-10 text-[11px] font-mono text-slate-300 tabular-nums">
                Snapshot {formatDateTime(overview.health.serverTimestamp)}
              </div>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="bg-rose-500/10 border border-rose-500/35 rounded-md px-4 py-3 text-xs text-rose-100 flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {message && (
            <div
              role="status"
              className="bg-teal-500/10 border border-teal-500/35 rounded-md px-4 py-3 text-xs text-teal-100 flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0" />
              <span>{message}</span>
            </div>
          )}

          {section === 'overview' && (
            <PlatformDashboardHome
              overview={overview}
              organisations={organisations}
              recentAuditLogs={recentAuditLogs}
              supportSessions={supportSessions}
              activeSupportInspection={activeSupportInspection}
              loadingOverview={loadingOverview}
              loadingOrganisations={loadingOrganisations}
              loadingAuditLogs={loadingRecentAudit}
              loadingSupportSessions={loadingSupportSessions}
              overviewError={overviewError}
              organisationsError={organisationsError}
              auditLogsError={recentAuditError}
              supportSessionsError={supportSessionsError}
              onRetryCore={loadCore}
              onRetryAuditLogs={loadRecentAuditLogs}
              onNavigateSection={navigateSection}
              onSaveOrgGovernance={handleSaveOrgGovernance}
              onUpdatePlan={handleQuickPlanChange}
              onInspectSupportSession={handleInspectSupportSession}
              onEndSupportSession={handleEndSupportSession}
              onClearSupportInspection={() => setActiveSupportInspection(null)}
            />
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
              billingData={billingData}
              loadingBilling={loadingSection && !billingData}
              onUpdatePlan={handleQuickPlanChange}
              onUpdateSubscription={handleUpdateSubscription}
              onResolveUpgradeRequest={handleResolveUpgradeRequest}
              onCreateManualInvoice={handleCreateManualInvoice}
              onUpdateInvoiceStatus={handleUpdateInvoiceStatus}
              onEditInvoice={handleEditInvoice}
              onVoidInvoice={handleVoidInvoice}
              onReplaceInvoice={handleReplaceInvoice}
              onFetchInvoiceRevisions={handleFetchInvoiceRevisions}
              onUpdateExchangeRate={handleUpdateExchangeRate}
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

      <MobileBottomNav
        dark
        items={[
          {
            id: 'overview',
            label: 'Home',
            icon: LayoutDashboard,
            active: section === 'overview',
            onClick: () => navigateSection('overview'),
          },
          {
            id: 'organisations',
            label: 'Orgs',
            icon: Building2,
            active: section === 'organisations',
            onClick: () => navigateSection('organisations'),
          },
          {
            id: 'subscriptions',
            label: 'Plans',
            icon: CreditCard,
            active: section === 'subscriptions',
            onClick: () => navigateSection('subscriptions'),
          },
          {
            id: 'audit_logs',
            label: 'Audit',
            icon: FileText,
            active: section === 'audit_logs',
            onClick: () => navigateSection('audit_logs'),
          },
          {
            id: 'more',
            label: 'More',
            icon: Menu,
            active: mobileRailOpen,
            onClick: () => setMobileRailOpen(true),
          },
        ]}
      />
      <ResponsiveModal
        open={shortcutsHelpOpen}
        onClose={() => setShortcutsHelpOpen(false)}
        title="Platform Console Keyboard Shortcuts"
        subtitle="Global shortcuts are paused automatically when typing inside a form field."
        maxWidthClass="sm:max-w-lg"
        dark
      >
        <div className="p-4 sm:p-5 space-y-4">
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Section Navigation
            </div>
            <div className="divide-y divide-slate-800 border border-slate-800 rounded-md bg-[#081221]">
              {PLATFORM_SECTION_SHORTCUTS.map((item) => {
                const active = section === item.section;
                return (
                  <button
                    key={item.section}
                    type="button"
                    onClick={() => navigateSection(item.section)}
                    className={`w-full px-3 py-2 flex items-center justify-between text-left text-xs transition-colors cursor-pointer ${
                      active
                        ? 'bg-amber-500/10 text-amber-200'
                        : 'text-slate-200 hover:bg-white/5'
                    }`}
                  >
                    <span>{item.label}</span>
                    <kbd className="px-2 py-0.5 text-[11px] font-mono bg-[#0C182B] border border-slate-700 rounded text-amber-300">
                      {item.keyDisplay}
                    </kbd>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Actions
            </div>
            <div className="divide-y divide-slate-800 border border-slate-800 rounded-md bg-[#081221]">
              <div className="px-3 py-2 flex items-center justify-between text-xs text-slate-200">
                <span>Refresh console telemetry</span>
                <kbd className="px-2 py-0.5 text-[11px] font-mono bg-[#0C182B] border border-slate-700 rounded text-amber-300">
                  Alt+R
                </kbd>
              </div>
              <div className="px-3 py-2 flex items-center justify-between text-xs text-slate-200">
                <span>Toggle shortcuts directory</span>
                <kbd className="px-2 py-0.5 text-[11px] font-mono bg-[#0C182B] border border-slate-700 rounded text-amber-300">
                  ?
                </kbd>
              </div>
              <div className="px-3 py-2 flex items-center justify-between text-xs text-slate-200">
                <span>Close shortcuts modal</span>
                <kbd className="px-2 py-0.5 text-[11px] font-mono bg-[#0C182B] border border-slate-700 rounded text-amber-300">
                  Esc
                </kbd>
              </div>
            </div>
          </div>
        </div>
      </ResponsiveModal>
    </div>
  );
};
