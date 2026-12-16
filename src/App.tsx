import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRightLeft,
  BarChart3,
  Bell,
  Boxes,
  Building,
  Building2,
  Calculator,
  CalendarClock,
  ChevronDown,
  ClipboardCheck,
  CloudOff,
  Coins,
  CreditCard,
  FileCheck2,
  FileSpreadsheet,
  FileWarning,
  FolderTree,
  Hand,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Package,
  Plus,
  QrCode,
  Receipt,
  Repeat,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Tags,
  TrendingDown,
  UserCheck,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { OfflineSyncProvider, useOfflineSync } from './context/OfflineSyncContext';
import { apiRequest } from './lib/api';
import { listAllQueuedOfflineOperations } from './lib/offlineDb';
import {
  ROUTE_LABELS,
  isRoutePermitted,
  resolveBackDestination,
} from './lib/navigation';
import type { ActiveRoute } from './lib/navigation';
import {
  isPlatformConsolePath,
  resolvePostAuthShell,
} from './lib/platformRouting';
import { BackButton } from './components/BackButton';
import { GestureConsentModal } from './components/GestureConsentModal';
import { IctBackground, IctTerminalLoader } from './components/IctBackground';
import {
  DEFAULT_GESTURE_PREFS,
  buildGestureMenuItems,
  detectGestureCameraAvailability,
  loadGesturePrefs,
  saveGesturePrefs,
} from './lib/gestureMenu';
import type { GesturePrefs } from './lib/gestureMenu';
import { SignInView } from './components/SignInView';
import { GoodbyeView } from './components/GoodbyeView';
import { RegisterOrgModal } from './components/RegisterOrgModal';
import { DashboardView } from './components/DashboardView';
import { AssetsView } from './components/AssetsView';
import { QrVerifyView } from './components/QrVerifyView';
import { CategoriesView } from './components/CategoriesView';
import { StructureView } from './components/StructureView';
import { OrganisationTeamView } from './components/OrganisationTeamView';
import { MaintenanceOverviewView } from './components/MaintenanceOverviewView';
import { FaultReportsView } from './components/FaultReportsView';
import { WorkOrdersView } from './components/WorkOrdersView';
import { TechniciansView } from './components/TechniciansView';
import { SparePartsView } from './components/SparePartsView';
import { AssignmentsView } from './components/AssignmentsView';
import { TransfersView } from './components/TransfersView';
import { PhysicalVerificationView } from './components/PhysicalVerificationView';
import { AuditCampaignsView } from './components/AuditCampaignsView';
import { AuditFindingsView } from './components/AuditFindingsView';
import { OfflineSyncView } from './components/OfflineSyncView';
import { MobileBottomNav, ResponsiveModal } from './components/MobilePrimitives';
import type { MobileNavItem } from './components/MobilePrimitives';
import {
  OfflineConnectivityBanner,
  OfflineStatusChip,
  PWAInstallButton,
  ServiceWorkerUpdateBanner,
} from './components/PWAInstallButton';
import { getRoleLabel, hasPermission } from './shared/asetra';
import type {
  BillingSummaryResponse,
  MaintenanceNotificationsPayload,
} from './types/client';

const PlatformConsoleApp = React.lazy(() => import('./components/PlatformConsoleApp'));
const MaintenanceReportsView = React.lazy(() =>
  import('./components/MaintenanceReportsView').then((m) => ({
    default: m.MaintenanceReportsView,
  }))
);
const AccountabilityReportsView = React.lazy(() =>
  import('./components/AccountabilityReportsView').then((m) => ({
    default: m.AccountabilityReportsView,
  }))
);
const FinanceOverviewView = React.lazy(() =>
  import('./components/FinanceOverviewView').then((m) => ({
    default: m.FinanceOverviewView,
  }))
);
const DepreciationView = React.lazy(() =>
  import('./components/DepreciationView').then((m) => ({
    default: m.DepreciationView,
  }))
);
const MaintenanceCostsView = React.lazy(() =>
  import('./components/MaintenanceCostsView').then((m) => ({
    default: m.MaintenanceCostsView,
  }))
);
const SuppliersContractsView = React.lazy(() =>
  import('./components/SuppliersContractsView').then((m) => ({
    default: m.SuppliersContractsView,
  }))
);
const AssetIntelligenceView = React.lazy(() =>
  import('./components/AssetIntelligenceView').then((m) => ({
    default: m.AssetIntelligenceView,
  }))
);
const FinancialReportsView = React.lazy(() =>
  import('./components/FinancialReportsView').then((m) => ({
    default: m.FinancialReportsView,
  }))
);
const BillingView = React.lazy(() =>
  import('./components/BillingView').then((m) => ({
    default: m.BillingView,
  }))
);
const GestureHologramMenu = React.lazy(() =>
  import('./components/GestureHologramMenu').then((m) => ({
    default: m.GestureHologramMenu,
  }))
);

const REGISTER_AFTER_SIGNIN_KEY = 'asetra_open_register_after_signin';

function WorkspaceShell({
  accessDeniedNotice = false,
  onDismissAccessDeniedNotice,
}: {
  accessDeniedNotice?: boolean;
  onDismissAccessDeniedNotice?: () => void;
}) {
  const {
    firebaseUser,
    authUser,
    memberships,
    activeOrg,
    platformStatus,
    setActiveOrgId,
    signInWithGoogle,
    signOutUser,
    showGoodbye,
    dismissGoodbye,
    sessionExpiredMessage,
    getToken,
    loading,
    authError,
  } = useAuth();

  const [pendingVerifyToken, setPendingVerifyToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('verify');
  });
  const [pendingLaunchAction, setPendingLaunchAction] = useState<'scan' | 'fault' | null>(() => {
    if (typeof window === 'undefined') return null;
    const action = new URLSearchParams(window.location.search).get('action');
    if (action === 'scan' || action === 'fault') return action;
    return null;
  });

  const [route, setRoute] = useState<ActiveRoute>(() => {
    if (pendingVerifyToken || pendingLaunchAction === 'scan') return 'verify';
    if (pendingLaunchAction === 'fault') return 'faults';
    return 'dashboard';
  });
  const [routeHistory, setRouteHistory] = useState<ActiveRoute[]>([]);
  const routeRef = useRef<ActiveRoute>(route);
  routeRef.current = route;
  const historyRef = useRef<ActiveRoute[]>(routeHistory);
  historyRef.current = routeHistory;

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showNewOrgModal, setShowNewOrgModal] = useState(false);
  const [openRegisterAssetFlag, setOpenRegisterAssetFlag] = useState(false);
  const [openReportFaultFlag, setOpenReportFaultFlag] = useState(false);
  const [selectedAssetId, setSelectedAssetId] = useState<number | null>(null);
  const [prefillFaultAssetId, setPrefillFaultAssetId] = useState<number | null>(null);
  const [prefillAssignAssetId, setPrefillAssignAssetId] = useState<number | null>(null);
  const [prefillVerifyCampaignId, setPrefillVerifyCampaignId] = useState<number | null>(null);
  const [prefillVerifyAssetId, setPrefillVerifyAssetId] = useState<number | null>(null);
  const [selectedWorkOrderId, setSelectedWorkOrderId] = useState<number | null>(null);
  const [scanQrSignal, setScanQrSignal] = useState(() =>
    pendingLaunchAction === 'scan' ? 1 : 0
  );
  const [showNotificationsMenu, setShowNotificationsMenu] = useState(false);
  const [notificationsData, setNotificationsData] = useState<MaintenanceNotificationsPayload | null>(
    null
  );
  const [billingSummary, setBillingSummary] = useState<BillingSummaryResponse | null>(null);

  const {
    isOnline: offlineIsOnline,
    unsyncedTotal,
    isSyncing,
    syncNow,
  } = useOfflineSync();
  const [pendingLeaveAction, setPendingLeaveAction] = useState<
    | { kind: 'signout'; totalQueued: number }
    | { kind: 'switch_org'; orgId: number; orgName: string; totalQueued: number }
    | null
  >(null);

  const [gestureMenuOpen, setGestureMenuOpen] = useState(false);
  const [gestureModalMode, setGestureModalMode] = useState<'consent' | 'settings' | null>(null);
  const [showGestureButton, setShowGestureButton] = useState(false);
  const gestureUserKey = authUser?.uid || authUser?.email || null;
  const [gesturePrefs, setGesturePrefs] = useState<GesturePrefs>(() => ({ ...DEFAULT_GESTURE_PREFS }));

  const isOrgSuspended =
    Boolean(activeOrg?.organisation.status === 'suspended') && !authUser?.isPlatformSuperAdmin;

  const handleRequestSwitchOrg = useCallback(
    async (orgId: number) => {
      if (orgId === activeOrg?.organisation.id) return;
      const targetOrgName =
        memberships.find((m) => m.organisation.id === orgId)?.organisation.name ||
        'selected organisation';
      if (unsyncedTotal > 0) {
        setPendingLeaveAction({
          kind: 'switch_org',
          orgId,
          orgName: targetOrgName,
          totalQueued: unsyncedTotal,
        });
        return;
      }
      setActiveOrgId(orgId);
    },
    [activeOrg?.organisation.id, memberships, setActiveOrgId, unsyncedTotal]
  );

  const handleRequestSignOut = useCallback(async () => {
    let totalQueued = unsyncedTotal;
    try {
      const allQueued = await listAllQueuedOfflineOperations();
      totalQueued = Math.max(totalQueued, allQueued.length);
    } catch {
      // ignore IndexedDB check errors
    }
    if (totalQueued > 0) {
      setPendingLeaveAction({ kind: 'signout', totalQueued });
      return;
    }
    await signOutUser();
  }, [signOutUser, unsyncedTotal]);

  const navigate = useCallback(
    (next: ActiveRoute, opts?: { replace?: boolean; skipBrowserPush?: boolean }) => {
      const current = routeRef.current;
      setSidebarOpen(false);
      setShowNotificationsMenu(false);
      if (next === current) return;

      if (!opts?.replace) {
        setRouteHistory((prev) => {
          if (prev[prev.length - 1] === current) return prev;
          const updated = [...prev, current];
          return updated.length > 30 ? updated.slice(updated.length - 30) : updated;
        });
      }
      setRoute(next);

      if (typeof window !== 'undefined' && !opts?.skipBrowserPush) {
        const currentUrl = window.location.pathname + window.location.search;
        if (opts?.replace) {
          window.history.replaceState({ asetraRoute: next }, '', currentUrl);
        } else {
          window.history.pushState({ asetraRoute: next }, '', currentUrl);
        }
      }
    },
    []
  );

  const goBack = useCallback(() => {
    setSidebarOpen(false);
    setShowNotificationsMenu(false);
    const { target, remainingHistory } = resolveBackDestination(
      routeRef.current,
      historyRef.current,
      activeOrg?.role,
      Boolean(authUser?.isPlatformSuperAdmin)
    );
    setRouteHistory(remainingHistory);
    setRoute(target);
    if (typeof window !== 'undefined') {
      const currentUrl = window.location.pathname + window.location.search;
      window.history.replaceState({ asetraRoute: target }, '', currentUrl);
    }
  }, [activeOrg?.role, authUser?.isPlatformSuperAdmin]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!window.history.state?.asetraRoute) {
      window.history.replaceState(
        { asetraRoute: routeRef.current },
        '',
        window.location.pathname + window.location.search
      );
    }

    const handlePopState = (event: PopStateEvent) => {
      const poppedRoute = event.state?.asetraRoute as ActiveRoute | undefined;
      if (
        poppedRoute &&
        isRoutePermitted(poppedRoute, activeOrg?.role, Boolean(authUser?.isPlatformSuperAdmin))
      ) {
        setRouteHistory((prev) =>
          prev[prev.length - 1] === poppedRoute ? prev.slice(0, -1) : prev
        );
        setRoute(poppedRoute);
      } else if (routeRef.current !== 'dashboard') {
        goBack();
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [activeOrg?.role, authUser?.isPlatformSuperAdmin, goBack]);

  useEffect(() => {
    if (
      authUser &&
      activeOrg &&
      !isRoutePermitted(route, activeOrg.role, Boolean(authUser.isPlatformSuperAdmin))
    ) {
      navigate('dashboard', { replace: true });
    }
  }, [authUser, activeOrg, route, navigate]);

  const loadNotifications = useCallback(async () => {
    if (!firebaseUser || !authUser || !activeOrg || isOrgSuspended) return;
    try {
      const token = await getToken();
      const data = await apiRequest<MaintenanceNotificationsPayload>(
        '/api/maintenance/notifications',
        { token, organisationId: activeOrg.organisation.id }
      );
      setNotificationsData(data);
    } catch {
      // keep existing notifications state if background refresh fails
    }
  }, [firebaseUser, authUser, activeOrg, isOrgSuspended, getToken]);

  const loadBillingSummary = useCallback(async () => {
    if (!firebaseUser || !authUser || !activeOrg || isOrgSuspended) return;
    try {
      const token = await getToken();
      const data = await apiRequest<BillingSummaryResponse>('/api/billing/summary', {
        token,
        organisationId: activeOrg.organisation.id,
      });
      setBillingSummary(data);
    } catch {
      // ignore background billing banner refresh failures
    }
  }, [firebaseUser, authUser, activeOrg, isOrgSuspended, getToken]);

  useEffect(() => {
    loadNotifications();
    void loadBillingSummary();
  }, [loadNotifications, loadBillingSummary, route]);

  useEffect(() => {
    if (pendingVerifyToken && activeOrg) {
      navigate('verify', { replace: true });
    }
  }, [pendingVerifyToken, activeOrg, navigate]);

  useEffect(() => {
    if (!pendingLaunchAction || !activeOrg) return;
    if (pendingLaunchAction === 'scan') {
      setScanQrSignal((n) => n + 1);
      navigate(
        typeof navigator !== 'undefined' && !navigator.onLine ? 'offline_sync' : 'verify',
        { replace: true }
      );
    } else if (pendingLaunchAction === 'fault') {
      setOpenReportFaultFlag(true);
      navigate('faults', { replace: true });
    }
    setPendingLaunchAction(null);
    if (typeof window !== 'undefined') {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.delete('action');
      window.history.replaceState(
        window.history.state,
        '',
        nextUrl.pathname + (nextUrl.search || '')
      );
    }
  }, [pendingLaunchAction, activeOrg, navigate]);

  useEffect(() => {
    setGesturePrefs(loadGesturePrefs(gestureUserKey));
  }, [gestureUserKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let active = true;
    const refreshCameraAvailability = async () => {
      const result = await detectGestureCameraAvailability({
        width: window.innerWidth,
        height: window.innerHeight,
        mediaDevices: typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined,
      });
      if (active) {
        setShowGestureButton(result.showButton);
      }
    };
    void refreshCameraAvailability();
    const handleResize = () => {
      void refreshCameraAvailability();
    };
    window.addEventListener('resize', handleResize);
    return () => {
      active = false;
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  useEffect(() => {
    if (!authUser || isOrgSuspended) {
      setGestureMenuOpen(false);
      setGestureModalMode(null);
    }
  }, [authUser, isOrgSuspended]);

  useEffect(() => {
    if (!authUser) {
      setSidebarOpen(false);
      setShowNewOrgModal(false);
      setOpenRegisterAssetFlag(false);
      setSelectedAssetId(null);
      setPrefillFaultAssetId(null);
      setPrefillAssignAssetId(null);
      setPrefillVerifyCampaignId(null);
      setPrefillVerifyAssetId(null);
      setSelectedWorkOrderId(null);
      setShowNotificationsMenu(false);
      setNotificationsData(null);
      setBillingSummary(null);
      setRouteHistory([]);
      setRoute(pendingVerifyToken ? 'verify' : 'dashboard');
    }
  }, [authUser, pendingVerifyToken]);

  const gestureMenuItems = useMemo(
    () =>
      buildGestureMenuItems(activeOrg?.role, Boolean(authUser?.isPlatformSuperAdmin)),
    [activeOrg?.role, authUser?.isPlatformSuperAdmin]
  );

  const handleGestureButtonClick = useCallback(() => {
    if (!gesturePrefs.consented) {
      setGestureModalMode('consent');
      return;
    }
    if (!gesturePrefs.enabled) {
      setGestureModalMode('settings');
      return;
    }
    setGestureMenuOpen(true);
  }, [gesturePrefs.consented, gesturePrefs.enabled]);

  const handleSaveGesturePrefs = useCallback(
    (nextPrefs: GesturePrefs, launchAfterSave?: boolean) => {
      saveGesturePrefs(gestureUserKey, nextPrefs);
      setGesturePrefs(nextPrefs);
      setGestureModalMode(null);
      if (launchAfterSave && nextPrefs.consented && nextPrefs.enabled) {
        setGestureMenuOpen(true);
      }
    },
    [gestureUserKey]
  );

  useEffect(() => {
    if (authUser && memberships.length > 0 && typeof sessionStorage !== 'undefined') {
      const pendingRegister = sessionStorage.getItem(REGISTER_AFTER_SIGNIN_KEY) === '1';
      if (pendingRegister) {
        sessionStorage.removeItem(REGISTER_AFTER_SIGNIN_KEY);
        if (authUser.isPlatformSuperAdmin || (platformStatus?.allowPublicOrgRegistration ?? true)) {
          setShowNewOrgModal(true);
        }
      }
    }
  }, [authUser, memberships.length, platformStatus?.allowPublicOrgRegistration]);

  if (loading) {
    return <IctTerminalLoader variant="light" />;
  }

  if (!firebaseUser || !authUser) {
    if (showGoodbye) {
      return (
        <GoodbyeView
          onSignInAgain={signInWithGoogle}
          onReturnToOverview={dismissGoodbye}
          sessionExpiredNotice={sessionExpiredMessage}
        />
      );
    }

    return (
      <SignInView
        onSignIn={async () => {
          try {
            sessionStorage.removeItem(REGISTER_AFTER_SIGNIN_KEY);
          } catch {
            // ignore storage errors
          }
          await signInWithGoogle();
        }}
        onRegisterOrganisation={async () => {
          try {
            sessionStorage.setItem(REGISTER_AFTER_SIGNIN_KEY, '1');
          } catch {
            // ignore storage errors
          }
          await signInWithGoogle();
        }}
        authError={authError}
        pendingVerifyToken={pendingVerifyToken}
      />
    );
  }

  if (memberships.length === 0 || !activeOrg) {
    if (
      platformStatus &&
      !platformStatus.allowPublicOrgRegistration &&
      !authUser.isPlatformSuperAdmin
    ) {
      return (
        <div className="min-h-screen bg-slate-50 flex flex-col">
          <header className="bg-white border-b border-slate-200 px-6 h-16 flex items-center justify-between">
            <div className="text-lg font-bold tracking-tight text-[#0F1E36] font-display">ASETRA</div>
            <button
              type="button"
              onClick={signOutUser}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Sign Out
            </button>
          </header>
          <main className="flex-1 flex items-center justify-center p-6">
            <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 text-center space-y-3">
              <ShieldAlert className="w-8 h-8 text-amber-600 mx-auto" />
              <h1 className="text-lg font-bold text-[#0F1E36]">Organisation Invitation Required</h1>
              <p className="text-xs text-slate-600 leading-relaxed">
                Self-service organisation registration is currently disabled by the Platform
                Administrator. Ask your Organisation Administrator to invite{' '}
                <span className="font-semibold text-slate-900">{authUser.email}</span> or contact{' '}
                <span className="font-mono">{platformStatus.supportEmail || 'support@asetra.app'}</span>.
              </p>
            </div>
          </main>
        </div>
      );
    }
    return <RegisterOrgModal isOnboarding={true} />;
  }

  const canCreateAsset = !isOrgSuspended && hasPermission(activeOrg.role, 'assets:create');
  const canSelfRegisterOrg =
    authUser.isPlatformSuperAdmin || (platformStatus?.allowPublicOrgRegistration ?? true);

  const currentBreadcrumb = ROUTE_LABELS[route] || 'Dashboard';
  const showPageBackBar = route !== 'dashboard' && !isOrgSuspended;
  const backTargetInfo = showPageBackBar
    ? resolveBackDestination(
        route,
        routeHistory,
        activeOrg.role,
        Boolean(authUser.isPlatformSuperAdmin)
      )
    : null;

  const handleMarkNotificationRead = async (id: number) => {
    if (!activeOrg) return;
    try {
      const token = await getToken();
      await apiRequest(`/api/maintenance/notifications/${id}/read`, {
        method: 'PATCH',
        token,
        organisationId: activeOrg.organisation.id,
      });
      await loadNotifications();
    } catch {
      // ignore transient error
    }
  };

  const handleMarkAllRead = async () => {
    if (!activeOrg) return;
    try {
      const token = await getToken();
      await apiRequest('/api/maintenance/notifications/read-all', {
        method: 'POST',
        token,
        organisationId: activeOrg.organisation.id,
      });
      await loadNotifications();
    } catch {
      // ignore transient error
    }
  };

  const maintenanceNavItems = [
    {
      id: 'maintenance' as ActiveRoute,
      label: 'Maintenance & Calendar',
      icon: CalendarClock,
      visible: hasPermission(activeOrg.role, 'maintenance:read'),
    },
    {
      id: 'faults' as ActiveRoute,
      label: 'Fault Reports',
      icon: AlertTriangle,
      visible: hasPermission(activeOrg.role, 'faults:read'),
    },
    {
      id: 'work_orders' as ActiveRoute,
      label: 'Work Orders',
      icon: Wrench,
      visible: hasPermission(activeOrg.role, 'maintenance:read'),
    },
    {
      id: 'technicians' as ActiveRoute,
      label: 'Technicians',
      icon: UserCheck,
      visible:
        hasPermission(activeOrg.role, 'maintenance:read') ||
        hasPermission(activeOrg.role, 'faults:manage'),
    },
    {
      id: 'parts' as ActiveRoute,
      label: 'Spare Parts',
      icon: Boxes,
      visible: hasPermission(activeOrg.role, 'parts:read'),
    },
    {
      id: 'maint_reports' as ActiveRoute,
      label: 'Maintenance Reports',
      icon: BarChart3,
      visible: hasPermission(activeOrg.role, 'reports:maintenance'),
    },
  ].filter((item) => item.visible);

  const accountabilityNavItems = [
    {
      id: 'assignments' as ActiveRoute,
      label: 'Asset Assignments',
      icon: Users,
      visible: hasPermission(activeOrg.role, 'assignments:read'),
    },
    {
      id: 'handovers' as ActiveRoute,
      label: 'Handovers & Returns',
      icon: Repeat,
      visible: hasPermission(activeOrg.role, 'assignments:read'),
    },
    {
      id: 'transfers' as ActiveRoute,
      label: 'Asset Transfers',
      icon: ArrowRightLeft,
      visible: hasPermission(activeOrg.role, 'transfers:read'),
    },
    {
      id: 'physical_verify' as ActiveRoute,
      label: 'Physical Verification',
      icon: ClipboardCheck,
      visible:
        hasPermission(activeOrg.role, 'audits:verify') ||
        hasPermission(activeOrg.role, 'audits:read'),
    },
    {
      id: 'audit_campaigns' as ActiveRoute,
      label: 'Audit Campaigns',
      icon: ListChecks,
      visible: hasPermission(activeOrg.role, 'audits:read'),
    },
    {
      id: 'audit_findings' as ActiveRoute,
      label: 'Audit Findings',
      icon: FileWarning,
      visible: hasPermission(activeOrg.role, 'audits:read'),
    },
    {
      id: 'accountability_reports' as ActiveRoute,
      label: 'Accountability Reports',
      icon: BarChart3,
      visible: hasPermission(activeOrg.role, 'reports:accountability'),
    },
  ].filter((item) => item.visible);

  const financeNavItems = [
    {
      id: 'finance_overview' as ActiveRoute,
      label: 'Financial Overview',
      icon: Coins,
      visible: hasPermission(activeOrg.role, 'finance:read'),
    },
    {
      id: 'finance_valuation' as ActiveRoute,
      label: 'Valuation & Book Value',
      icon: ShieldCheck,
      visible: hasPermission(activeOrg.role, 'finance:read'),
    },
    {
      id: 'finance_depreciation' as ActiveRoute,
      label: 'Depreciation',
      icon: TrendingDown,
      visible: hasPermission(activeOrg.role, 'finance:read'),
    },
    {
      id: 'finance_costs' as ActiveRoute,
      label: 'Maintenance Costs',
      icon: Receipt,
      visible: hasPermission(activeOrg.role, 'finance:read'),
    },
    {
      id: 'finance_warranties' as ActiveRoute,
      label: 'Warranties & Claims',
      icon: FileCheck2,
      visible: hasPermission(activeOrg.role, 'finance:read'),
    },
    {
      id: 'finance_suppliers' as ActiveRoute,
      label: 'Suppliers & Vendors',
      icon: Building,
      visible: hasPermission(activeOrg.role, 'finance:read'),
    },
    {
      id: 'finance_contracts' as ActiveRoute,
      label: 'Service Contracts',
      icon: Calculator,
      visible: hasPermission(activeOrg.role, 'finance:read'),
    },
    {
      id: 'finance_insurance' as ActiveRoute,
      label: 'Insurance Policies',
      icon: Shield,
      visible: hasPermission(activeOrg.role, 'finance:read'),
    },
    {
      id: 'asset_intelligence' as ActiveRoute,
      label: 'Asset Intelligence',
      icon: Activity,
      visible: hasPermission(activeOrg.role, 'finance:read'),
    },
    {
      id: 'finance_reports' as ActiveRoute,
      label: 'Financial Reports',
      icon: FileSpreadsheet,
      visible: hasPermission(activeOrg.role, 'reports:financial'),
    },
  ].filter((item) => item.visible);

  const sidebarContent = (
    <div className="relative overflow-hidden flex flex-col h-full bg-[#0F1E36] text-slate-200 select-none">
      <IctBackground variant="subtle" tone="dark" />
      <div className="relative z-10 flex flex-col h-full">
        {/* Brand */}
        <div className="px-5 h-16 flex items-center justify-between border-b border-white/10 shrink-0">
          <div>
            <div className="text-base font-bold tracking-tight text-white font-display">ASETRA</div>
            <div className="text-[10px] text-teal-300 tracking-wide">
              Asset & Accountability
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
            className="lg:hidden p-1.5 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

      {/* Organisation Switcher */}
      <div className="p-4 border-b border-white/10">
        <label className="block text-[10px] font-medium text-slate-400 mb-1.5">
          Active Organisation
        </label>
        <div className="relative">
          <select
            value={activeOrg.organisation.id}
            onChange={(e) => void handleRequestSwitchOrg(Number(e.target.value))}
            className="w-full appearance-none bg-[#172b4d] text-white text-xs font-medium px-3 py-2 pr-8 rounded border border-white/15 focus:outline-none focus:border-teal-400 cursor-pointer"
          >
            {memberships.map((m) => (
              <option key={m.organisation.id} value={m.organisation.id}>
                {m.organisation.name}
                {m.organisation.status === 'suspended' ? ' (Suspended)' : ''}
              </option>
            ))}
          </select>
            <ChevronDown className="w-3.5 h-3.5 text-slate-300 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
          {canSelfRegisterOrg && (
            <button
              type="button"
              onClick={() => setShowNewOrgModal(true)}
              className="mt-2 w-full min-h-[44px] lg:min-h-0 inline-flex items-center justify-center gap-1.5 py-2 lg:py-1.5 text-[11px] font-medium text-teal-300 hover:text-white hover:bg-white/5 rounded transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Register Organisation</span>
            </button>
          )}
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
          <div>
            <div className="px-2.5 mb-2 text-[11px] font-semibold text-slate-400">
              Core Asset Operations
            </div>
            <div className="space-y-1">
              {[
                { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
                { id: 'assets', label: 'Asset Register', icon: Package },
                { id: 'verify', label: 'QR Verification', icon: QrCode },
                { id: 'categories', label: 'Categories', icon: Tags },
                { id: 'structure', label: 'Locations & Structure', icon: FolderTree },
                { id: 'team', label: 'Organisation & Team', icon: Shield },
                ...(hasPermission(activeOrg.role, 'org:update')
                  ? [{ id: 'billing', label: 'Subscription & Billing', icon: CreditCard }]
                  : []),
              ].map((item) => {
                const Icon = item.icon;
                const active = route === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id as ActiveRoute)}
                    className={`w-full min-h-[44px] lg:min-h-0 flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-teal-600 text-white'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

        {maintenanceNavItems.length > 0 && (
          <div>
            <div className="px-2.5 mb-2 text-[11px] font-semibold text-slate-400">
              Maintenance & Repairs
            </div>
            <div className="space-y-1">
              {maintenanceNavItems.map((item) => {
                const Icon = item.icon;
                const active = route === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`w-full min-h-[44px] lg:min-h-0 flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-teal-600 text-white'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {accountabilityNavItems.length > 0 && (
          <div>
            <div className="px-2.5 mb-2 text-[11px] font-semibold text-slate-400">
              Accountability & Audits
            </div>
            <div className="space-y-1">
              {accountabilityNavItems.map((item) => {
                const Icon = item.icon;
                const active = route === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`w-full min-h-[44px] lg:min-h-0 flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-teal-600 text-white'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {financeNavItems.length > 0 && (
          <div>
            <div className="px-2.5 mb-2 text-[11px] font-semibold text-slate-400">
              Financial & Intelligence
            </div>
            <div className="space-y-1">
              {financeNavItems.map((item) => {
                const Icon = item.icon;
                const active = route === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`w-full min-h-[44px] lg:min-h-0 flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-teal-600 text-white'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div>
          <div className="px-2.5 mb-2 text-[11px] font-semibold text-slate-400">
            Mobile & Offline
          </div>
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => navigate('offline_sync')}
              className={`w-full min-h-[44px] lg:min-h-0 flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                route === 'offline_sync'
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <CloudOff className="w-4 h-4 shrink-0" />
              <span className="truncate">Offline & Sync Center</span>
            </button>
          </div>
        </div>
      </nav>

      {/* User Footer */}
      <div className="p-4 border-t border-white/10 shrink-0">
        <div className="flex items-center gap-2.5">
          {authUser.avatarUrl ? (
            <img
              src={authUser.avatarUrl}
              alt={authUser.fullName}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-full object-cover border border-white/20 shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-teal-700 text-white text-xs font-semibold flex items-center justify-center shrink-0">
              {(authUser.fullName || authUser.email).slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-white truncate">
              {authUser.fullName || authUser.email}
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              {getRoleLabel(activeOrg.role)}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleRequestSignOut()}
            title="Sign Out"
            aria-label="Sign Out"
            className="min-w-[44px] min-h-[44px] lg:min-w-0 lg:min-h-0 inline-flex items-center justify-center p-1.5 text-slate-400 hover:text-white rounded hover:bg-white/10 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
      </div>
    </div>
  );

  const routeFromEntityType = (entityType: string, entityId: string) => {
    if (entityType === 'work_order') {
      setSelectedWorkOrderId(Number(entityId));
      navigate('work_orders');
    } else if (entityType === 'fault_report' || entityType === 'fault') {
      navigate('faults');
    } else if (entityType === 'spare_part') {
      navigate('parts');
    } else if (entityType === 'assignment') {
      navigate('handovers');
    } else if (entityType === 'transfer') {
      navigate('transfers');
    } else if (entityType === 'audit_campaign') {
      navigate('audit_campaigns');
    } else if (entityType === 'audit_finding') {
      navigate('audit_findings');
    } else if (entityType === 'finance_overview') {
      navigate('finance_warranties');
    } else if (entityType === 'subscription' || entityType === 'billing') {
      if (hasPermission(activeOrg.role, 'org:update')) {
        navigate('billing');
      } else {
        navigate('dashboard');
      }
    } else {
      navigate('maintenance');
    }
  };

  const mobileBottomItems: MobileNavItem[] = [
    {
      id: 'assets',
      label: 'Assets',
      icon: Package,
      active: route === 'assets' || route === 'dashboard',
      onClick: () => navigate(route === 'assets' ? 'dashboard' : 'assets'),
    },
    {
      id: 'verify',
      label: 'Scan QR',
      icon: QrCode,
      active: route === 'verify',
      highlight: route !== 'verify',
      onClick: () => {
        setScanQrSignal((n) => n + 1);
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          navigate('offline_sync');
        } else {
          navigate('verify');
        }
      },
    },
    hasPermission(activeOrg.role, 'faults:read')
      ? {
          id: 'faults',
          label: 'Faults',
          icon: AlertTriangle,
          active: route === 'faults',
          onClick: () => navigate('faults'),
        }
      : {
          id: 'physical_verify',
          label: 'Verify',
          icon: ClipboardCheck,
          active: route === 'physical_verify',
          onClick: () => navigate('physical_verify'),
        },
    hasPermission(activeOrg.role, 'maintenance:read')
      ? {
          id: 'work_orders',
          label: 'Repairs',
          icon: Wrench,
          active: route === 'work_orders',
          onClick: () => navigate('work_orders'),
        }
      : hasPermission(activeOrg.role, 'transfers:read')
      ? {
          id: 'transfers',
          label: 'Transfers',
          icon: ArrowRightLeft,
          active: route === 'transfers',
          onClick: () => navigate('transfers'),
        }
      : {
          id: 'offline_sync',
          label: 'Sync',
          icon: CloudOff,
          active: route === 'offline_sync',
          onClick: () => navigate('offline_sync'),
        },
    {
      id: 'more',
      label: 'More',
      icon: Menu,
      active: sidebarOpen,
      onClick: () => setSidebarOpen(true),
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen no-print">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="w-72 max-w-[85vw] h-full shrink-0">{sidebarContent}</div>
          <div
            className="flex-1 bg-slate-900/50"
            onClick={() => setSidebarOpen(false)}
          />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <ServiceWorkerUpdateBanner />
        <OfflineConnectivityBanner onOpenSyncCenter={() => navigate('offline_sync')} />

        {accessDeniedNotice && (
          <div
            role="alert"
            className="bg-rose-50 border-b border-rose-200 px-3 sm:px-6 py-2 text-xs text-rose-900 flex items-center justify-between gap-2 no-print"
          >
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-700 shrink-0" />
              <span className="font-medium">Access denied</span>
            </div>
            {onDismissAccessDeniedNotice && (
              <button
                type="button"
                onClick={onDismissAccessDeniedNotice}
                aria-label="Dismiss notice"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-rose-700 hover:text-rose-950 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {(platformStatus?.maintenanceMode || platformStatus?.platformNotice) && (
          <div className="bg-amber-50 border-b border-amber-200 px-3 sm:px-6 py-2 text-xs text-amber-900 flex items-center gap-2 no-print">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              {platformStatus.maintenanceMode && <strong>Maintenance Advisory: </strong>}
              {platformStatus.platformNotice ||
                'Platform maintenance is underway. Contact support for urgent assistance.'}
            </span>
          </div>
        )}

        {!isOrgSuspended &&
          billingSummary?.subscription &&
          (billingSummary.subscription.isWriteLocked ? (
            <div className="bg-rose-50 border-b border-rose-200 px-3 sm:px-6 py-2 text-xs text-rose-900 flex flex-wrap items-center justify-between gap-2 no-print">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-700 shrink-0" />
                <span>
                  <strong>Workspace Read-Only Mode:</strong>{' '}
                  {billingSummary.subscription.writeLockReason ||
                    'Subscription suspended or grace expired. Existing records remain readable and exportable.'}
                </span>
              </div>
              {hasPermission(activeOrg.role, 'org:update') && route !== 'billing' && (
                <button
                  type="button"
                  onClick={() => navigate('billing')}
                  className="px-2.5 py-1 text-[11px] font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded cursor-pointer shrink-0"
                >
                  Manage Subscription
                </button>
              )}
            </div>
          ) : hasPermission(activeOrg.role, 'org:update') &&
            billingSummary.subscription.overLimitResources.length > 0 ? (
            <div className="bg-rose-50 border-b border-rose-200 px-3 sm:px-6 py-2 text-xs text-rose-900 flex flex-wrap items-center justify-between gap-2 no-print">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
                <span>
                  <strong>Plan Limit Reached:</strong> Capacity reached or exceeded for{' '}
                  {billingSummary.subscription.overLimitResources.join(', ')}.
                  {billingSummary.subscription.status === 'grace' &&
                  billingSummary.subscription.daysUntilGraceEnds !== null
                    ? ` Grace ends in ${Math.max(0, billingSummary.subscription.daysUntilGraceEnds)} day(s).`
                    : ''}
                </span>
              </div>
              {route !== 'billing' && (
                <button
                  type="button"
                  onClick={() => navigate('billing')}
                  className="px-2.5 py-1 text-[11px] font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded cursor-pointer shrink-0"
                >
                  View Quota & Upgrade
                </button>
              )}
            </div>
          ) : hasPermission(activeOrg.role, 'org:update') &&
            (billingSummary.subscription.nearLimitResources.length > 0 ||
              billingSummary.subscription.status === 'grace' ||
              (billingSummary.subscription.status === 'trial' &&
                billingSummary.subscription.daysUntilTrialEnds !== null &&
                billingSummary.subscription.daysUntilTrialEnds <= 7)) ? (
            <div className="bg-amber-50 border-b border-amber-200 px-3 sm:px-6 py-2 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2 no-print">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  {billingSummary.subscription.status === 'grace'
                    ? `Grace period active (${Math.max(
                        0,
                        billingSummary.subscription.daysUntilGraceEnds ?? 0
                      )} day(s) left). `
                    : billingSummary.subscription.status === 'trial' &&
                      billingSummary.subscription.daysUntilTrialEnds !== null &&
                      billingSummary.subscription.daysUntilTrialEnds <= 7
                    ? `Free trial ends in ${Math.max(
                        0,
                        billingSummary.subscription.daysUntilTrialEnds
                      )} day(s). `
                    : ''}
                  {billingSummary.subscription.nearLimitResources.length > 0
                    ? `Approaching plan limit (≥80%) on: ${billingSummary.subscription.nearLimitResources.join(
                        ', '
                      )}.`
                    : 'Request a plan upgrade in Subscription & Billing to avoid write locks.'}
                </span>
              </div>
              {route !== 'billing' && (
                <button
                  type="button"
                  onClick={() => navigate('billing')}
                  className="px-2.5 py-1 text-[11px] font-semibold text-amber-950 bg-amber-200 hover:bg-amber-300 rounded cursor-pointer shrink-0"
                >
                  Subscription & Billing
                </button>
              )}
            </div>
          ) : null)}

        <header className="relative h-12 sm:h-16 bg-white border-b border-slate-200 px-2.5 sm:px-6 pt-safe flex items-center justify-between gap-2 sm:gap-4 sticky top-0 z-30 no-print">
          <IctBackground variant="subtle" tone="light" />
          <div className="relative z-10 flex items-center gap-1.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-600 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm min-w-0">
              <Building2 className="w-4 h-4 text-slate-400 shrink-0 hidden sm:block" />
              <span className="text-slate-500 truncate max-w-[90px] sm:max-w-[160px] hidden sm:inline">
                {activeOrg.organisation.name}
              </span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-semibold text-[#0F1E36] truncate">{currentBreadcrumb}</span>
            </div>
          </div>

          <div className="relative z-10 flex items-center gap-1.5 sm:gap-3 shrink-0">
            <OfflineStatusChip onClick={() => navigate('offline_sync')} />
            {!isOrgSuspended && showGestureButton && (
              <button
                type="button"
                onClick={handleGestureButtonClick}
                title="Open hands-free Gesture Hologram Menu"
                className="min-h-[44px] lg:min-h-0 inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-[#0F1E36] bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md whitespace-nowrap cursor-pointer shrink-0"
              >
                <Hand className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                <span>Gesture menu</span>
              </button>
            )}
            <PWAInstallButton compact />

            <span className="hidden xl:inline text-xs text-slate-500">
              {getRoleLabel(activeOrg.role)}
            </span>

            {/* Alerts & Notifications Bell */}
            <div className="relative">
              <button
                type="button"
                aria-label="Alerts and notifications"
                onClick={() => {
                  const next = !showNotificationsMenu;
                  setShowNotificationsMenu(next);
                  if (next) loadNotifications();
                }}
                className="relative min-w-[44px] min-h-[44px] lg:min-w-0 lg:min-h-0 p-2 text-slate-600 hover:text-[#0F1E36] rounded-md hover:bg-slate-100 inline-flex items-center justify-center cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {notificationsData && notificationsData.unreadCount > 0 && (
                  <span className="absolute top-1 right-1 lg:-top-0.5 lg:-right-0.5 min-w-[16px] h-4 px-1 bg-red-600 text-white text-[10px] font-mono font-bold rounded flex items-center justify-center">
                    {notificationsData.unreadCount > 99 ? '99+' : notificationsData.unreadCount}
                  </span>
                )}
              </button>

              {showNotificationsMenu && (
                <div className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-14 sm:top-auto sm:mt-2 sm:w-96 bg-white border border-slate-200 rounded-lg shadow-lg z-50 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#0F1E36]">
                      Alerts & Notifications
                    </span>
                    <div className="flex items-center gap-2">
                      {notificationsData &&
                        notificationsData.notifications.some((n) => !n.isRead) && (
                          <button
                            type="button"
                            onClick={handleMarkAllRead}
                            className="text-[11px] font-medium text-teal-700 hover:underline cursor-pointer"
                          >
                            Mark all read
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() => setShowNotificationsMenu(false)}
                        className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
                    {notificationsData?.alerts.map((alert) => (
                      <button
                        key={alert.id}
                        type="button"
                        onClick={() => routeFromEntityType(alert.entityType, alert.entityId)}
                        className="w-full text-left px-4 py-2.5 hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        <div
                          className={`text-xs font-semibold ${
                            alert.severity === 'critical'
                              ? 'text-red-700'
                              : alert.severity === 'warning'
                              ? 'text-amber-700'
                              : 'text-[#0F1E36]'
                          }`}
                        >
                          {alert.title}
                        </div>
                        <div className="text-[11px] text-slate-600 mt-0.5">{alert.message}</div>
                      </button>
                    ))}

                    {notificationsData?.notifications.map((n) => (
                      <div
                        key={n.id}
                        className={`px-4 py-2.5 flex items-start justify-between gap-2 ${
                          n.isRead ? 'bg-white' : 'bg-teal-50/40'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (!n.isRead) handleMarkNotificationRead(n.id);
                            routeFromEntityType(n.entityType, n.entityId);
                          }}
                          className="text-left flex-1 min-w-0 cursor-pointer"
                        >
                          <div className="text-xs font-medium text-slate-900">{n.title}</div>
                          <div className="text-[11px] text-slate-600 mt-0.5">{n.message}</div>
                        </button>
                        {!n.isRead && (
                          <button
                            type="button"
                            onClick={() => handleMarkNotificationRead(n.id)}
                            className="text-[10px] font-medium text-teal-700 hover:underline shrink-0 cursor-pointer"
                          >
                            Read
                          </button>
                        )}
                      </div>
                    ))}

                    {(!notificationsData ||
                      (notificationsData.alerts.length === 0 &&
                        notificationsData.notifications.length === 0)) && (
                      <div className="px-4 py-6 text-center text-xs text-slate-500">
                        No overdue tasks, low-stock parts, or unread alerts.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {canCreateAsset && (
              <button
                type="button"
                onClick={() => {
                  navigate('assets');
                  setOpenRegisterAssetFlag(true);
                }}
                className="hidden sm:inline-flex px-3.5 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md whitespace-nowrap cursor-pointer"
              >
                + Register Asset
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-6 lg:p-8 pb-20 lg:pb-8 max-w-[1400px] w-full mx-auto">
          {showPageBackBar && backTargetInfo && (
            <div className="mb-4 flex items-center gap-3 no-print">
              <BackButton
                onClick={goBack}
                destinationHint={ROUTE_LABELS[backTargetInfo.target]}
              />
              <span className="text-xs text-slate-500 truncate">
                Return to {ROUTE_LABELS[backTargetInfo.target]}
              </span>
            </div>
          )}

          {isOrgSuspended ? (
            <div className="bg-white border border-red-200 rounded-lg p-8 max-w-xl mx-auto my-8 text-center space-y-3">
              <ShieldAlert className="w-10 h-10 text-red-600 mx-auto" />
              <h2 className="text-lg font-bold text-[#0F1E36]">
                Organisation Workspace Suspended
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Access to <span className="font-semibold">{activeOrg.organisation.name}</span> is
                currently suspended.
                {activeOrg.organisation.suspensionReason
                  ? ` Reason: ${activeOrg.organisation.suspensionReason}`
                  : ''}
              </p>
              <p className="text-xs text-slate-500">
                Switch to another active organisation from the sidebar or contact{' '}
                <span className="font-mono">
                  {platformStatus?.supportEmail || 'support@asetra.app'}
                </span>
                .
              </p>
            </div>
          ) : (
            <Suspense
              fallback={
                <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
                  Loading module…
                </div>
              }
            >
              {route === 'dashboard' && (
                <DashboardView
                  onOpenAssets={() => navigate('assets')}
                  onOpenRegisterAsset={() => {
                    navigate('assets');
                    setOpenRegisterAssetFlag(true);
                  }}
                  onSelectAssetId={(id) => {
                    setSelectedAssetId(id);
                    navigate('assets');
                  }}
                  onOpenStructure={() => navigate('structure')}
                />
              )}

              {route === 'assets' && (
                <AssetsView
                  openRegisterOnMount={openRegisterAssetFlag}
                  onRegisterModalHandled={() => setOpenRegisterAssetFlag(false)}
                  selectedAssetIdExternal={selectedAssetId}
                  onClearExternalSelection={() => setSelectedAssetId(null)}
                  onReportFault={(assetId) => {
                    setPrefillFaultAssetId(assetId);
                    navigate('faults');
                  }}
                  onAssignAsset={(assetId) => {
                    setPrefillAssignAssetId(assetId);
                    navigate('assignments');
                  }}
                  onVerifyAsset={(assetId) => {
                    setPrefillVerifyAssetId(assetId);
                    setPrefillVerifyCampaignId(null);
                    navigate('physical_verify');
                  }}
                />
              )}

              {route === 'verify' && (
                <QrVerifyView
                  initialToken={pendingVerifyToken}
                  autoStartScanNonce={scanQrSignal}
                  onClearInitialToken={() => setPendingVerifyToken(null)}
                  onOpenAssetInOrg={(orgId, assetId) => {
                    setActiveOrgId(orgId);
                    setSelectedAssetId(assetId);
                    navigate('assets');
                  }}
                  onReportFault={(orgId, assetId) => {
                    setActiveOrgId(orgId);
                    setPrefillFaultAssetId(assetId);
                    navigate('faults');
                  }}
                  onOpenOfflineSync={() => navigate('offline_sync')}
                />
              )}

              {route === 'categories' && <CategoriesView />}
              {route === 'structure' && <StructureView />}
              {route === 'team' && <OrganisationTeamView />}

              {route === 'maintenance' && (
                <MaintenanceOverviewView
                  onOpenFaults={() => navigate('faults')}
                  onOpenWorkOrders={() => navigate('work_orders')}
                />
              )}

              {route === 'faults' && (
                <FaultReportsView
                  prefillAssetId={prefillFaultAssetId}
                  openReportOnMount={openReportFaultFlag}
                  onReportModalHandled={() => setOpenReportFaultFlag(false)}
                  onPrefillHandled={() => setPrefillFaultAssetId(null)}
                  onWorkOrderCreated={(woId) => {
                    setSelectedWorkOrderId(woId);
                    navigate('work_orders');
                  }}
                />
              )}

              {route === 'work_orders' && (
                <WorkOrdersView
                  selectedWorkOrderIdExternal={selectedWorkOrderId}
                  onClearExternalSelection={() => setSelectedWorkOrderId(null)}
                />
              )}

              {route === 'technicians' && (
                <TechniciansView
                  onOpenWorkOrder={(woId) => {
                    setSelectedWorkOrderId(woId);
                    navigate('work_orders');
                  }}
                  onOpenSchedules={() => navigate('maintenance')}
                />
              )}

              {route === 'parts' && <SparePartsView />}
              {route === 'maint_reports' && <MaintenanceReportsView />}

              {route === 'assignments' && (
                <AssignmentsView
                  mode="assignments"
                  prefillAssetId={prefillAssignAssetId}
                  onPrefillHandled={() => setPrefillAssignAssetId(null)}
                />
              )}

              {route === 'handovers' && (
                <AssignmentsView
                  mode="handovers"
                  prefillAssetId={prefillAssignAssetId}
                  onPrefillHandled={() => setPrefillAssignAssetId(null)}
                />
              )}

              {route === 'transfers' && <TransfersView />}

              {route === 'physical_verify' && (
                <PhysicalVerificationView
                  prefillCampaignId={prefillVerifyCampaignId}
                  prefillAssetId={prefillVerifyAssetId}
                  onPrefillHandled={() => {
                    setPrefillVerifyCampaignId(null);
                    setPrefillVerifyAssetId(null);
                  }}
                />
              )}

              {route === 'audit_campaigns' && (
                <AuditCampaignsView
                  onVerifyInCampaign={(campaignId, assetId) => {
                    setPrefillVerifyCampaignId(campaignId);
                    setPrefillVerifyAssetId(assetId ?? null);
                    navigate('physical_verify');
                  }}
                />
              )}

              {route === 'audit_findings' && <AuditFindingsView />}
              {route === 'accountability_reports' && <AccountabilityReportsView />}

              {route === 'finance_overview' && (
                <FinanceOverviewView
                  mode="overview"
                  onOpenAsset={(id) => {
                    setSelectedAssetId(id);
                    navigate('assets');
                  }}
                  onOpenReports={() => navigate('finance_reports')}
                />
              )}
              {route === 'finance_valuation' && (
                <FinanceOverviewView
                  mode="valuation"
                  onOpenAsset={(id) => {
                    setSelectedAssetId(id);
                    navigate('assets');
                  }}
                  onOpenReports={() => navigate('finance_reports')}
                />
              )}
              {route === 'finance_depreciation' && <DepreciationView />}
              {route === 'finance_costs' && <MaintenanceCostsView />}
              {route === 'finance_warranties' && <SuppliersContractsView mode="warranties" />}
              {route === 'finance_suppliers' && <SuppliersContractsView mode="suppliers" />}
              {route === 'finance_contracts' && <SuppliersContractsView mode="contracts" />}
              {route === 'finance_insurance' && <SuppliersContractsView mode="insurance" />}
              {route === 'asset_intelligence' && <AssetIntelligenceView />}
              {route === 'finance_reports' && <FinancialReportsView />}

              {route === 'offline_sync' && (
                <OfflineSyncView
                  initialTab={scanQrSignal > 0 ? 'verify' : undefined}
                  autoOpenScanNonce={scanQrSignal}
                />
              )}

              {route === 'billing' && (
                <BillingView
                  initialSummary={billingSummary}
                  onSummaryUpdated={setBillingSummary}
                />
              )}
            </Suspense>
          )}
        </main>
      </div>

      {!isOrgSuspended && <MobileBottomNav items={mobileBottomItems} />}

      {showNewOrgModal && (
        <RegisterOrgModal
          isOnboarding={false}
          onClose={() => setShowNewOrgModal(false)}
        />
      )}

      <ResponsiveModal
        open={Boolean(pendingLeaveAction)}
        onClose={() => setPendingLeaveAction(null)}
        title={
          pendingLeaveAction?.kind === 'signout'
            ? 'Unsynced Offline Changes Detected'
            : 'Switch Organisation With Unsynced Changes?'
        }
        subtitle={`${pendingLeaveAction?.totalQueued ?? 0} queued or conflicted offline operation(s) have not been confirmed by the server.`}
        maxWidthClass="sm:max-w-md"
      >
        <div className="p-4 sm:p-5 space-y-4 text-xs text-slate-600">
          {pendingLeaveAction?.kind === 'signout' ? (
            <p>
              Signing out wipes all cached IndexedDB data and queued offline drafts on this device to protect your organisation’s records. Sync first to avoid losing your work.
            </p>
          ) : (
            <p>
              You have {pendingLeaveAction?.totalQueued ?? 0} unsynced item(s) in{' '}
              <span className="font-semibold text-[#0F1E36]">{activeOrg.organisation.name}</span>.
              Sync before switching to{' '}
              <span className="font-semibold text-[#0F1E36]">
                {pendingLeaveAction?.kind === 'switch_org' ? pendingLeaveAction.orgName : ''}
              </span>
              , or keep them queued locally while switching.
            </p>
          )}
          <div className="flex flex-col sm:flex-row sm:justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setPendingLeaveAction(null)}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 border border-slate-300 rounded-md font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            {offlineIsOnline && (
              <button
                type="button"
                disabled={isSyncing}
                onClick={async () => {
                  await syncNow();
                  setPendingLeaveAction(null);
                  navigate('offline_sync');
                }}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 bg-teal-600 text-white rounded-md font-semibold hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
              >
                {isSyncing ? 'Syncing…' : 'Sync First'}
              </button>
            )}
            <button
              type="button"
              onClick={async () => {
                const action = pendingLeaveAction;
                setPendingLeaveAction(null);
                if (!action) return;
                if (action.kind === 'signout') {
                  await signOutUser();
                } else {
                  setActiveOrgId(action.orgId);
                }
              }}
              className={`w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 rounded-md font-semibold cursor-pointer ${
                pendingLeaveAction?.kind === 'signout'
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'bg-[#0F1E36] text-white hover:bg-[#172b4d]'
              }`}
            >
              {pendingLeaveAction?.kind === 'signout' ? 'Discard & Sign Out' : 'Switch Anyway'}
            </button>
          </div>
        </div>
      </ResponsiveModal>

      <GestureConsentModal
        open={gestureModalMode !== null}
        mode={gestureModalMode ?? 'consent'}
        prefs={gesturePrefs}
        onClose={() => setGestureModalMode(null)}
        onSavePrefs={handleSaveGesturePrefs}
      />

      {gestureMenuOpen && (
        <Suspense fallback={null}>
          <GestureHologramMenu
            isOpen={gestureMenuOpen}
            items={gestureMenuItems}
            activeRoute={route}
            smoothingAlpha={gesturePrefs.smoothingAlpha}
            isAuthenticated={Boolean(firebaseUser && authUser && !isOrgSuspended)}
            onSelectRoute={(nextRoute) => {
              setGestureMenuOpen(false);
              navigate(nextRoute);
            }}
            onOpenSettings={() => {
              setGestureMenuOpen(false);
              setGestureModalMode('settings');
            }}
            onClose={() => setGestureMenuOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}

function AppRouter() {
  const { firebaseUser, authUser, loading } = useAuth();
  const [pathname, setPathname] = useState<string>(() =>
    typeof window === 'undefined' ? '/' : window.location.pathname
  );
  const [accessDeniedNotice, setAccessDeniedNotice] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      setPathname(window.location.pathname);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const resolution = resolvePostAuthShell({
    pathname,
    loading,
    isAuthenticated: Boolean(firebaseUser && authUser),
    isPlatformSuperAdmin: Boolean(authUser?.isPlatformSuperAdmin),
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !resolution.redirectPath) return;
    if (
      firebaseUser &&
      authUser &&
      !authUser.isPlatformSuperAdmin &&
      isPlatformConsolePath(pathname) &&
      resolution.redirectPath === '/'
    ) {
      setAccessDeniedNotice(true);
    }
    if (window.location.pathname !== resolution.redirectPath) {
      window.history.replaceState({}, '', resolution.redirectPath);
      setPathname(resolution.redirectPath);
    }
  }, [resolution.redirectPath, firebaseUser, authUser, pathname]);

  if (resolution.shell === 'loading') {
    const darkLoader = isPlatformConsolePath(pathname);
    return (
      <IctTerminalLoader
        variant={darkLoader ? 'dark' : 'light'}
        label={darkLoader ? 'Verifying Session' : 'Initializing ASETRA session'}
      />
    );
  }

  if (resolution.shell === 'platform_console') {
    return (
      <Suspense
        fallback={
          <IctTerminalLoader
            variant="dark"
            label="Loading Platform Console"
            sublabel="Please wait…"
          />
        }
      >
        <PlatformConsoleApp />
      </Suspense>
    );
  }

  return (
    <OfflineSyncProvider>
      <WorkspaceShell
        accessDeniedNotice={accessDeniedNotice}
        onDismissAccessDeniedNotice={() => setAccessDeniedNotice(false)}
      />
    </OfflineSyncProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppRouter />
    </AuthProvider>
  );
}
