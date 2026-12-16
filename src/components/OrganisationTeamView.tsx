import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import {
  ORG_ASSIGNABLE_ROLES,
  ORGANISATION_TYPES,
  SUBSCRIPTION_PLANS,
  getRoleLabel,
  hasPermission,
} from '../shared/asetra';
import type { AuditLogEntry, OrgMember, Organisation } from '../types/client';
import { MobileRecordCard } from './MobilePrimitives';

type Tab = 'profile' | 'team' | 'plans' | 'audit';

export const OrganisationTeamView: React.FC = () => {
  const { activeOrg, getToken, refreshSession } = useAuth();
  const [tab, setTab] = useState<Tab>('profile');
  const [org, setOrg] = useState<Organisation | null>(null);
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Invite form
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState('staff_member');
  const [saving, setSaving] = useState(false);

  const orgId = activeOrg?.organisation.id;
  const canUpdateOrg = hasPermission(activeOrg?.role, 'org:update');
  const canReadUsers = hasPermission(activeOrg?.role, 'users:read');
  const canManageUsers = hasPermission(activeOrg?.role, 'users:manage');
  const canReadAudit = hasPermission(activeOrg?.role, 'audit_logs:read');

  const loadData = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const orgRes = await apiRequest<{ organisation: Organisation }>('/api/organisation', {
        token,
        organisationId: orgId,
      });
      setOrg(orgRes.organisation);

      if (canReadUsers) {
        const memRes = await apiRequest<{ members: OrgMember[] }>('/api/members', {
          token,
          organisationId: orgId,
        });
        setMembers(memRes.members);
      }

      if (canReadAudit) {
        const logRes = await apiRequest<{ logs: AuditLogEntry[] }>('/api/audit-logs', {
          token,
          organisationId: orgId,
        });
        setAuditLogs(logRes.logs);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load organisation settings.');
    } finally {
      setLoading(false);
    }
  }, [orgId, getToken, canReadUsers, canReadAudit]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!org || !orgId) return;
    setError(null);
    setSuccessMsg(null);
    setSaving(true);
    try {
      const token = await getToken();
      const res = await apiRequest<{ organisation: Organisation }>('/api/organisation', {
        method: 'PATCH',
        token,
        organisationId: orgId,
        body: {
          name: org.name,
          type: org.type,
          registrationNumber: org.registrationNumber,
          email: org.email,
          phone: org.phone,
          address: org.address,
          country: org.country,
          currency: org.currency,
          assetIdPrefix: org.assetIdPrefix,
          subscriptionPlan: org.subscriptionPlan,
        },
      });
      setOrg(res.organisation);
      await refreshSession(orgId);
      setSuccessMsg('Organisation profile updated.');
    } catch (err: any) {
      setError(err?.message || 'Failed to update organisation profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId) return;
    setError(null);
    setSuccessMsg(null);
    setSaving(true);
    try {
      const token = await getToken();
      await apiRequest('/api/members', {
        method: 'POST',
        token,
        organisationId: orgId,
        body: {
          email: inviteEmail,
          fullName: inviteName,
          role: inviteRole,
        },
      });
      setInviteEmail('');
      setInviteName('');
      setInviteRole('staff_member');
      setSuccessMsg('Member provisioned. They will receive access upon signing in with Google.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to provision member.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateMemberRole = async (memberId: number, role: string) => {
    if (!orgId) return;
    setError(null);
    try {
      const token = await getToken();
      await apiRequest(`/api/members/${memberId}`, {
        method: 'PATCH',
        token,
        organisationId: orgId,
        body: { role },
      });
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to update role.');
    }
  };

  const handleToggleMemberStatus = async (memberId: number, currentStatus: string) => {
    if (!orgId) return;
    setError(null);
    const nextStatus = currentStatus === 'suspended' ? 'active' : 'suspended';
    try {
      const token = await getToken();
      await apiRequest(`/api/members/${memberId}`, {
        method: 'PATCH',
        token,
        organisationId: orgId,
        body: { status: nextStatus },
      });
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to update member status.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F1E36] tracking-tight">
            Organisation & Team Access
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Manage tenant identity, role-based access control, subscription tier, and audit logs.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setTab('profile')}
            className={`min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
              tab === 'profile' ? 'bg-white text-[#0F1E36] shadow-xs' : 'text-slate-600'
            }`}
          >
            Profile
          </button>
          {canReadUsers && (
            <button
              type="button"
              onClick={() => setTab('team')}
              className={`min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                tab === 'team' ? 'bg-white text-[#0F1E36] shadow-xs' : 'text-slate-600'
              }`}
            >
              Users & Roles ({members.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('plans')}
            className={`min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
              tab === 'plans' ? 'bg-white text-[#0F1E36] shadow-xs' : 'text-slate-600'
            }`}
          >
            Subscription Plan
          </button>
          {canReadAudit && (
            <button
              type="button"
              onClick={() => setTab('audit')}
              className={`min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                tab === 'audit' ? 'bg-white text-[#0F1E36] shadow-xs' : 'text-slate-600'
              }`}
            >
              Audit Logs
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-sm text-emerald-800">
          {successMsg}
        </div>
      )}

      {loading || !org ? (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-sm text-slate-500">
          Loading organisation configuration…
        </div>
      ) : (
        <>
          {tab === 'profile' && (
            <form
              onSubmit={handleSaveOrg}
              className="bg-white border border-slate-200 rounded-lg p-6 max-w-3xl space-y-5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Organisation Name
                  </label>
                  <input
                    type="text"
                    disabled={!canUpdateOrg}
                    value={org.name}
                    onChange={(e) => setOrg({ ...org, name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md disabled:bg-slate-50"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Sector</label>
                  <select
                    disabled={!canUpdateOrg}
                    value={org.type}
                    onChange={(e) => setOrg({ ...org, type: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white disabled:bg-slate-50"
                  >
                    {ORGANISATION_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Registration Number
                  </label>
                  <input
                    type="text"
                    disabled={!canUpdateOrg}
                    value={org.registrationNumber}
                    onChange={(e) => setOrg({ ...org, registrationNumber: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md disabled:bg-slate-50"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Asset ID Prefix
                  </label>
                  <input
                    type="text"
                    disabled={!canUpdateOrg}
                    maxLength={6}
                    value={org.assetIdPrefix}
                    onChange={(e) =>
                      setOrg({
                        ...org,
                        assetIdPrefix: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''),
                      })
                    }
                    className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-md disabled:bg-slate-50"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Currency
                  </label>
                  <input
                    type="text"
                    disabled={!canUpdateOrg}
                    value={org.currency}
                    onChange={(e) => setOrg({ ...org, currency: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-md disabled:bg-slate-50"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    disabled={!canUpdateOrg}
                    value={org.email}
                    onChange={(e) => setOrg({ ...org, email: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md disabled:bg-slate-50"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
                  <input
                    type="tel"
                    inputMode="tel"
                    disabled={!canUpdateOrg}
                    value={org.phone}
                    onChange={(e) => setOrg({ ...org, phone: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md disabled:bg-slate-50"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Country</label>
                  <input
                    type="text"
                    disabled={!canUpdateOrg}
                    value={org.country}
                    onChange={(e) => setOrg({ ...org, country: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md disabled:bg-slate-50"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Address</label>
                  <input
                    type="text"
                    disabled={!canUpdateOrg}
                    value={org.address}
                    onChange={(e) => setOrg({ ...org, address: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md disabled:bg-slate-50"
                  />
                </div>
              </div>

              {canUpdateOrg && (
                <div className="sticky bottom-0 bg-white pt-3 border-t border-slate-100 pb-safe flex justify-end">
                  <button
                    type="submit"
                    disabled={saving}
                    className="w-full sm:w-auto min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md cursor-pointer"
                  >
                    {saving ? 'Saving…' : 'Save Profile'}
                  </button>
                </div>
              )}
            </form>
          )}

          {tab === 'team' && canReadUsers && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="md:hidden divide-y divide-slate-100">
                  {members.map((m) => (
                    <MobileRecordCard
                      key={m.id}
                      title={m.fullName || m.invitedEmail}
                      subtitle={m.invitedEmail}
                      badge={
                        <span
                          className={`text-xs font-semibold ${
                            m.status === 'active'
                              ? 'text-emerald-700'
                              : m.status === 'suspended'
                                ? 'text-red-700'
                                : 'text-amber-700'
                          }`}
                        >
                          {m.status === 'active'
                            ? 'Active'
                            : m.status === 'suspended'
                              ? 'Suspended'
                              : 'Pending Sign-In'}
                        </span>
                      }
                      summaryFields={[
                        {
                          label: 'Role',
                          value: canManageUsers ? (
                            <select
                              aria-label={`Role for ${m.fullName || m.invitedEmail}`}
                              value={m.role}
                              onChange={(e) => handleUpdateMemberRole(m.id, e.target.value)}
                              className="mt-1 w-full min-h-[44px] px-2.5 py-2 text-xs border border-slate-300 rounded bg-white"
                            >
                              {ORG_ASSIGNABLE_ROLES.map((r) => (
                                <option key={r.value} value={r.value}>
                                  {r.label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            getRoleLabel(m.role)
                          ),
                        },
                      ]}
                      actions={
                        canManageUsers ? (
                          <button
                            type="button"
                            onClick={() => handleToggleMemberStatus(m.id, m.status)}
                            className="min-h-[44px] px-3 py-1.5 text-xs font-semibold text-[#0F1E36] border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                          >
                            {m.status === 'suspended' ? 'Restore' : 'Suspend'}
                          </button>
                        ) : undefined
                      }
                    />
                  ))}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                        <th className="py-2.5 px-4">Member</th>
                        <th className="py-2.5 px-4">Role</th>
                        <th className="py-2.5 px-4">Status</th>
                        {canManageUsers && <th className="py-2.5 px-4 text-right">Access</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {members.map((m) => (
                        <tr key={m.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900">
                              {m.fullName || m.invitedEmail}
                            </div>
                            <div className="text-[11px] text-slate-500">{m.invitedEmail}</div>
                          </td>
                          <td className="py-3 px-4">
                            {canManageUsers ? (
                              <select
                                value={m.role}
                                onChange={(e) => handleUpdateMemberRole(m.id, e.target.value)}
                                className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                              >
                                {ORG_ASSIGNABLE_ROLES.map((r) => (
                                  <option key={r.value} value={r.value}>
                                    {r.label}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span>{getRoleLabel(m.role)}</span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={
                                m.status === 'active'
                                  ? 'text-emerald-700 font-medium'
                                  : m.status === 'suspended'
                                    ? 'text-red-700 font-medium'
                                    : 'text-amber-700 font-medium'
                              }
                            >
                              {m.status === 'active'
                                ? 'Active'
                                : m.status === 'suspended'
                                  ? 'Suspended'
                                  : 'Pending Sign-In'}
                            </span>
                          </td>
                          {canManageUsers && (
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => handleToggleMemberStatus(m.id, m.status)}
                                className="text-xs font-medium text-slate-600 hover:text-[#0F1E36] underline cursor-pointer"
                              >
                                {m.status === 'suspended' ? 'Restore' : 'Suspend'}
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {canManageUsers && (
                <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5">
                  <h2 className="text-sm font-semibold text-[#0F1E36]">Provision Team Member</h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Assign a role by Google email. Access activates automatically when they sign
                    in.
                  </p>
                  <form onSubmit={handleInviteMember} className="mt-4 space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Email Address *
                      </label>
                      <input
                        type="email"
                        required
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                        placeholder="colleague@organisation.org"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Full Name
                      </label>
                      <input
                        type="text"
                        value={inviteName}
                        onChange={(e) => setInviteName(e.target.value)}
                        placeholder="Full name"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Role *
                      </label>
                      <select
                        value={inviteRole}
                        onChange={(e) => setInviteRole(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                      >
                        {ORG_ASSIGNABLE_ROLES.map((r) => (
                          <option key={r.value} value={r.value}>
                            {r.label} ({r.scope})
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="submit"
                      disabled={saving}
                      className="w-full min-h-[44px] py-2.5 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md cursor-pointer"
                    >
                      {saving ? 'Provisioning…' : 'Grant Role Access'}
                    </button>
                  </form>
                </div>
              )}
            </div>
          )}

          {tab === 'plans' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {SUBSCRIPTION_PLANS.map((plan) => {
                const isCurrent = org.subscriptionPlan === plan.value;
                return (
                  <div
                    key={plan.value}
                    className={`bg-white rounded-lg p-6 border ${
                      isCurrent ? 'border-teal-600 ring-1 ring-teal-600/20' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-teal-700">{plan.audience}</span>
                      {isCurrent && (
                        <span className="text-xs font-semibold text-teal-700">Current Tier</span>
                      )}
                    </div>
                    <h3 className="mt-1.5 text-lg font-bold text-[#0F1E36]">{plan.label}</h3>
                    <p className="mt-2 text-xs text-slate-600 leading-relaxed">{plan.summary}</p>
                    <div className="mt-4 pt-4 border-t border-slate-200 text-xs font-mono tabular-nums space-y-1 text-slate-700">
                      <div>{plan.assetLimit}</div>
                      <div className="text-slate-500">{plan.branchLimit}</div>
                    </div>
                    {canUpdateOrg && !isCurrent && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (!orgId) return;
                          const token = await getToken();
                          const res = await apiRequest<{ organisation: Organisation }>(
                            '/api/organisation',
                            {
                              method: 'PATCH',
                              token,
                              organisationId: orgId,
                              body: { subscriptionPlan: plan.value },
                            }
                          );
                          setOrg(res.organisation);
                          await refreshSession(orgId);
                          setSuccessMsg(`Subscription tier set to ${plan.label}.`);
                        }}
                        className="mt-5 w-full min-h-[44px] py-2 text-xs font-semibold text-[#0F1E36] border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                      >
                        Select {plan.label} Architecture
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'audit' && canReadAudit && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="md:hidden divide-y divide-slate-100">
                {auditLogs.map((log) => (
                  <MobileRecordCard
                    key={log.id}
                    code={new Date(log.createdAt).toLocaleString()}
                    title={log.action}
                    subtitle={log.actorEmail}
                    detailFields={[{ label: 'Summary', value: log.summary }]}
                  />
                ))}
                {auditLogs.length === 0 && (
                  <div className="py-8 text-center text-xs text-slate-500">
                    No audit logs recorded yet.
                  </div>
                )}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <th className="py-2.5 px-4">Timestamp</th>
                      <th className="py-2.5 px-4">Actor</th>
                      <th className="py-2.5 px-4">Action</th>
                      <th className="py-2.5 px-4">Summary</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                          {log.actorEmail}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[#0F1E36] whitespace-nowrap">
                          {log.action}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700">{log.summary}</td>
                      </tr>
                    ))}
                    {auditLogs.length === 0 && (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-slate-500">
                          No audit logs recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
