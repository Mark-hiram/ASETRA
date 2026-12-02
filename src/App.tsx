import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  BarChart3,
  Bell,
  Boxes,
  Building2,
  CalendarClock,
  ChevronDown,
  ClipboardCheck,
  FileWarning,
  FolderTree,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Package,
  Plus,
  QrCode,
  Repeat,
  Shield,
  Tags,
  UserCheck,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { apiRequest } from './lib/api';
import { SignInView } from './components/SignInView';
import { RegisterOrgModal } from './components/RegisterOrgModal';
import { DashboardView } from './components/DashboardView';
import { AssetsView } from './components/AssetsView';
import { QrVerifyView } from './components/QrVerifyView';
import { CategoriesView } from './components/CategoriesView';
import { StructureView } from './components/StructureView';
import { OrganisationTeamView } from './components/OrganisationTeamView';
import { PlannedModuleView } from './components/PlannedModuleView';
import { MaintenanceOverviewView } from './components/MaintenanceOverviewView';
import { FaultReportsView } from './components/FaultReportsView';
import { WorkOrdersView } from './components/WorkOrdersView';
import { TechniciansView } from './components/TechniciansView';
import { SparePartsView } from './components/SparePartsView';
import { MaintenanceReportsView } from './components/MaintenanceReportsView';
import { AssignmentsView } from './components/AssignmentsView';
import { TransfersView } from './components/TransfersView';
import { PhysicalVerificationView } from './components/PhysicalVerificationView';
import { AuditCampaignsView } from './components/AuditCampaignsView';
import { AuditFindingsView } from './components/AuditFindingsView';
import { AccountabilityReportsView } from './components/AccountabilityReportsView';
import { PLANNED_MODULES, getRoleLabel, hasPermission } from './shared/asetra';
import type { MaintenanceNotificationsPayload } from './types/client';

type ActiveRoute =
  | 'dashboard'
  | 'assets'
  | 'verify'
  | 'categories'
  | 'structure'
  | 'team'
  | 'maintenance'
  | 'faults'
  | 'work_orders'
  | 'technicians'
  | 'parts'
  | 'maint_reports'
  | 'assignments'
  | 'handovers'
  | 'transfers'
  | 'physical_verify'
  | 'audit_campaigns'
  | 'audit_findings'
  | 'accountability_reports'
  | `planned:${string}`;

function WorkspaceShell() {
  const {
    firebaseUser,
    authUser,
    memberships,
    activeOrg,
    setActiveOrgId,
    signInWithGoogle,
    signOutUser,
    getToken,
    loading,
    authError,
  } = useAuth();

  const [pendingVerifyToken, setPendingVerifyToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('verify');
  });

  const [route, setRoute] = useState<ActiveRoute>(() =>
    pendingVerifyToken ? 'verify' : 'dashboard'
  );
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showNewOrgModal, setShowNewOrgModal] = useState(false);
  const [openRegisterAssetFlag, setOpenRegisterAssetFlag] = useState(false);
  const [selectedAssetId, setSelectedAssetId] = useState<number | null>(null);
  const [prefillFaultAssetId, setPrefillFaultAssetId] = useState<number | null>(null);
  const [prefillAssignAssetId, setPrefillAssignAssetId] = useState<number | null>(null);
  const [prefillVerifyCampaignId, setPrefillVerifyCampaignId] = useState<number | null>(null);
  const [prefillVerifyAssetId, setPrefillVerifyAssetId] = useState<number | null>(null);
  const [selectedWorkOrderId, setSelectedWorkOrderId] = useState<number | null>(null);
  const [showNotificationsMenu, setShowNotificationsMenu] = useState(false);
  const [notificationsData, setNotificationsData] = useState<MaintenanceNotificationsPayload | null>(
    null
  );

  const loadNotifications = useCallback(async () => {
    if (!firebaseUser || !authUser || !activeOrg) return;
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
  }, [firebaseUser, authUser, activeOrg, getToken]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications, route]);

  useEffect(() => {
    if (pendingVerifyToken && activeOrg) {
      setRoute('verify');
    }
  }, [pendingVerifyToken, activeOrg]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center">
          <div className="text-lg font-bold text-[#0F1E36] font-display tracking-tight">ASETRA</div>
          <p className="mt-2 text-xs text-slate-500">Verifying workspace session…</p>
        </div>
      </div>
    );
  }

  if (!firebaseUser || !authUser) {
    return (
      <SignInView
        onSignIn={signInWithGoogle}
        authError={authError}
        pendingVerifyToken={pendingVerifyToken}
      />
    );
  }

  if (memberships.length === 0 || !activeOrg) {
    return <RegisterOrgModal isOnboarding={true} />;
  }

  const canCreateAsset = hasPermission(activeOrg.role, 'assets:create');

  const routeLabelMap: Record<string, string> = {
    dashboard: 'Dashboard',
    assets: 'Asset Register',
    verify: 'QR Verification',
    categories: 'Asset Categories',
    structure: 'Branches & Departments',
    team: 'Organisation & Team',
    maintenance: 'Preventive Maintenance',
    faults: 'Fault Reports',
    work_orders: 'Work Orders & Repairs',
    technicians: 'Technician Workload',
    parts: 'Spare Parts Inventory',
    maint_reports: 'Maintenance Reports',
    assignments: 'Asset Assignments',
    handovers: 'Handovers & Returns',
    transfers: 'Asset Transfers',
    physical_verify: 'Physical Verification',
    audit_campaigns: 'Audit Campaigns',
    audit_findings: 'Audit Findings',
    accountability_reports: 'Accountability Reports',
  };

  const currentBreadcrumb = route.startsWith('planned:')
    ? PLANNED_MODULES.find((m) => `planned:${m.id}` === route)?.title || 'Planned Module'
    : routeLabelMap[route] || 'Dashboard';

  const navigate = (next: ActiveRoute) => {
    setRoute(next);
    setSidebarOpen(false);
    setShowNotificationsMenu(false);
  };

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

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0F1E36] text-slate-200 select-none">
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
            onChange={(e) => setActiveOrgId(Number(e.target.value))}
            className="w-full appearance-none bg-[#172b4d] text-white text-xs font-medium px-3 py-2 pr-8 rounded border border-white/15 focus:outline-none focus:border-teal-400 cursor-pointer"
          >
            {memberships.map((m) => (
              <option key={m.organisation.id} value={m.organisation.id}>
                {m.organisation.name}
              </option>
            ))}
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-slate-300 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
        <button
          type="button"
          onClick={() => setShowNewOrgModal(true)}
          className="mt-2 w-full inline-flex items-center justify-center gap-1.5 py-1.5 text-[11px] font-medium text-teal-300 hover:text-white hover:bg-white/5 rounded transition-colors cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Register Organisation</span>
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        <div>
          <div className="px-2.5 mb-2 text-[11px] font-semibold text-slate-400">
            Phase 1 Core
          </div>
          <div className="space-y-1">
            {[
              { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
              { id: 'assets', label: 'Asset Register', icon: Package },
              { id: 'verify', label: 'QR Verification', icon: QrCode },
              { id: 'categories', label: 'Categories', icon: Tags },
              { id: 'structure', label: 'Locations & Structure', icon: FolderTree },
              { id: 'team', label: 'Organisation & Team', icon: Shield },
            ].map((item) => {
              const Icon = item.icon;
              const active = route === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id as ActiveRoute)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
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
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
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
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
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
            Planned Modules (Phase 3–4)
          </div>
          <div className="space-y-0.5">
            {PLANNED_MODULES.map((mod) => {
              const target = `planned:${mod.id}` as ActiveRoute;
              const active = route === target;
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => navigate(target)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                    active
                      ? 'bg-white/15 text-white font-medium'
                      : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                  }`}
                >
                  <span className="truncate">{mod.title}</span>
                  <span className="text-[10px] font-mono text-slate-500 shrink-0">
                    {mod.phase.replace('Phase ', 'P')}
                  </span>
                </button>
              );
            })}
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
            onClick={signOutUser}
            title="Sign Out"
            aria-label="Sign Out"
            className="p-1.5 text-slate-400 hover:text-white rounded hover:bg-white/10 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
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
    } else {
      navigate('maintenance');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen no-print">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="w-64 h-full shrink-0">{sidebarContent}</div>
          <div
            className="flex-1 bg-slate-900/50"
            onClick={() => setSidebarOpen(false)}
          />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 text-slate-600 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <Building2 className="w-4 h-4 text-slate-400 shrink-0 hidden sm:block" />
              <span className="text-slate-500 truncate max-w-[180px]">
                {activeOrg.organisation.name}
              </span>
              <span className="text-slate-300">/</span>
              <span className="font-semibold text-[#0F1E36] truncate">{currentBreadcrumb}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-xs text-slate-500">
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
                className="relative p-2 text-slate-600 hover:text-[#0F1E36] rounded-md hover:bg-slate-100 cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {notificationsData && notificationsData.unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 bg-red-600 text-white text-[10px] font-mono font-bold rounded flex items-center justify-center">
                    {notificationsData.unreadCount > 99 ? '99+' : notificationsData.unreadCount}
                  </span>
                )}
              </button>

              {showNotificationsMenu && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-lg shadow-lg z-50 overflow-hidden">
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
                  setRoute('assets');
                  setOpenRegisterAssetFlag(true);
                }}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md whitespace-nowrap cursor-pointer"
              >
                + Register Asset
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
          {route === 'dashboard' && (
            <DashboardView
              onOpenAssets={() => setRoute('assets')}
              onOpenRegisterAsset={() => {
                setRoute('assets');
                setOpenRegisterAssetFlag(true);
              }}
              onSelectAssetId={(id) => {
                setSelectedAssetId(id);
                setRoute('assets');
              }}
              onOpenStructure={() => setRoute('structure')}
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
                setRoute('faults');
              }}
              onAssignAsset={(assetId) => {
                setPrefillAssignAssetId(assetId);
                setRoute('assignments');
              }}
              onVerifyAsset={(assetId) => {
                setPrefillVerifyAssetId(assetId);
                setPrefillVerifyCampaignId(null);
                setRoute('physical_verify');
              }}
            />
          )}

          {route === 'verify' && (
            <QrVerifyView
              initialToken={pendingVerifyToken}
              onClearInitialToken={() => setPendingVerifyToken(null)}
              onOpenAssetInOrg={(orgId, assetId) => {
                setActiveOrgId(orgId);
                setSelectedAssetId(assetId);
                setRoute('assets');
              }}
              onReportFault={(orgId, assetId) => {
                setActiveOrgId(orgId);
                setPrefillFaultAssetId(assetId);
                setRoute('faults');
              }}
            />
          )}

          {route === 'categories' && <CategoriesView />}
          {route === 'structure' && <StructureView />}
          {route === 'team' && <OrganisationTeamView />}

          {route === 'maintenance' && (
            <MaintenanceOverviewView
              onOpenFaults={() => setRoute('faults')}
              onOpenWorkOrders={() => setRoute('work_orders')}
            />
          )}

          {route === 'faults' && (
            <FaultReportsView
              prefillAssetId={prefillFaultAssetId}
              onPrefillHandled={() => setPrefillFaultAssetId(null)}
              onWorkOrderCreated={(woId) => {
                setSelectedWorkOrderId(woId);
                setRoute('work_orders');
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
                setRoute('work_orders');
              }}
              onOpenSchedules={() => setRoute('maintenance')}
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
                setRoute('physical_verify');
              }}
            />
          )}

          {route === 'audit_findings' && <AuditFindingsView />}
          {route === 'accountability_reports' && <AccountabilityReportsView />}

          {route.startsWith('planned:') && (
            <PlannedModuleView
              moduleInfo={
                PLANNED_MODULES.find((m) => `planned:${m.id}` === route) || PLANNED_MODULES[0]
              }
              onReturnDashboard={() => setRoute('dashboard')}
            />
          )}
        </main>
      </div>

      {showNewOrgModal && (
        <RegisterOrgModal
          isOnboarding={false}
          onClose={() => setShowNewOrgModal(false)}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <WorkspaceShell />
    </AuthProvider>
  );
}
