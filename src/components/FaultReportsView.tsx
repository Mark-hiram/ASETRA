import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowRightLeft, Plus, Search, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { BackButton } from './BackButton';
import { MobileFilterSheet, MobileRecordCard } from './MobilePrimitives';
import { PhotoCaptureField, PhotoEvidencePreview } from './PhotoCaptureField';
import {
  FAULT_SEVERITIES,
  FAULT_STATUSES,
  WORK_ORDER_PRIORITIES,
  computeNextDueDate,
  getTodayIsoDate,
  hasPermission,
} from '../shared/asetra';
import type {
  AssetListRow,
  FaultReportRow,
  TechnicianWorkloadRow,
} from '../types/client';

interface FaultReportsViewProps {
  prefillAssetId?: number | null;
  openReportOnMount?: boolean;
  onReportModalHandled?: () => void;
  onPrefillHandled?: () => void;
  onWorkOrderCreated?: (workOrderId: number) => void;
}

function getSeverityTextClass(severity: string): string {
  switch (severity) {
    case 'critical':
      return 'text-red-700 font-semibold';
    case 'high':
      return 'text-amber-700 font-semibold';
    case 'medium':
      return 'text-[#0F1E36] font-medium';
    default:
      return 'text-slate-600';
  }
}

function getFaultStatusClass(status: string): string {
  switch (status) {
    case 'reported':
      return 'text-red-700 font-semibold';
    case 'reviewed':
    case 'assigned':
    case 'in_progress':
      return 'text-amber-700 font-semibold';
    case 'resolved':
    case 'closed':
      return 'text-emerald-700 font-semibold';
    default:
      return 'text-slate-600';
  }
}

export const FaultReportsView: React.FC<FaultReportsViewProps> = ({
  prefillAssetId,
  openReportOnMount,
  onReportModalHandled,
  onPrefillHandled,
  onWorkOrderCreated,
}) => {
  const { activeOrg, getToken } = useAuth();
  const [faults, setFaults] = useState<FaultReportRow[]>([]);
  const [assetsList, setAssetsList] = useState<AssetListRow[]>([]);
  const [technicians, setTechnicians] = useState<TechnicianWorkloadRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [severityFilter, setSeverityFilter] = useState('');

  // Report Fault modal
  const [showReportModal, setShowReportModal] = useState(false);
  const [assetId, setAssetId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [severity, setSeverity] = useState('medium');
  const [reportedDate, setReportedDate] = useState(getTodayIsoDate());
  const [locationSummary, setLocationSummary] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Selected Fault Drawer & Convert to Work Order
  const [selectedFault, setSelectedFault] = useState<FaultReportRow | null>(null);
  const [editStatus, setEditStatus] = useState('');
  const [editTechId, setEditTechId] = useState('');
  const [editResolutionNotes, setEditResolutionNotes] = useState('');

  const [showConvertModal, setShowConvertModal] = useState(false);
  const [woTitle, setWoTitle] = useState('');
  const [woInstructions, setWoInstructions] = useState('');
  const [woPriority, setWoPriority] = useState('medium');
  const [woDueDate, setWoDueDate] = useState(computeNextDueDate(getTodayIsoDate(), 'weekly', 7));
  const [woTechId, setWoTechId] = useState('');
  const [markInMaint, setMarkInMaint] = useState(true);

  const orgId = activeOrg?.organisation.id;
  const canCreateFault = hasPermission(activeOrg?.role, 'faults:create');
  const canManageFaults = hasPermission(activeOrg?.role, 'faults:manage');
  const canManageMaint = hasPermission(activeOrg?.role, 'maintenance:manage');

  const loadData = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter) params.set('status', statusFilter);
      if (severityFilter) params.set('severity', severityFilter);
      const qs = params.toString();

      const requests: Promise<any>[] = [
        apiRequest<{ faults: FaultReportRow[] }>(`/api/maintenance/faults${qs ? `?${qs}` : ''}`, {
          token,
          organisationId: orgId,
        }),
        apiRequest<{ assets: AssetListRow[] }>('/api/assets', { token, organisationId: orgId }),
      ];

      if (hasPermission(activeOrg?.role, 'maintenance:read') || canManageFaults) {
        requests.push(
          apiRequest<{ technicians: TechnicianWorkloadRow[] }>('/api/maintenance/technicians', {
            token,
            organisationId: orgId,
          })
        );
      }

      const [faultsRes, assetsRes, techRes] = await Promise.all(requests);
      setFaults(faultsRes.faults);
      setAssetsList(assetsRes.assets);
      if (techRes) setTechnicians(techRes.technicians);
    } catch (err: any) {
      setError(err?.message || 'Failed to load fault reports.');
    } finally {
      setLoading(false);
    }
  }, [orgId, activeOrg?.role, canManageFaults, getToken, search, statusFilter, severityFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (prefillAssetId) {
      setAssetId(String(prefillAssetId));
      setShowReportModal(true);
      onPrefillHandled?.();
    }
  }, [prefillAssetId, onPrefillHandled]);

  useEffect(() => {
    if (openReportOnMount && canCreateFault) {
      setShowReportModal(true);
      onReportModalHandled?.();
    }
  }, [openReportOnMount, canCreateFault, onReportModalHandled]);

  const openDetail = (row: FaultReportRow) => {
    setSelectedFault(row);
    setEditStatus(row.fault.status);
    setEditTechId(
      row.fault.assignedTechnicianMembershipId
        ? String(row.fault.assignedTechnicianMembershipId)
        : ''
    );
    setEditResolutionNotes(row.fault.resolutionNotes);
  };

  const handleSubmitFault = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId) return;
    setSubmitting(true);
    setError(null);
    try {
      const token = await getToken();
      await apiRequest('/api/maintenance/faults', {
        method: 'POST',
        token,
        organisationId: orgId,
        body: {
          assetId: Number(assetId),
          title,
          description,
          severity,
          reportedDate,
          locationSummary,
          photoUrl,
        },
      });
      setShowReportModal(false);
      setTitle('');
      setDescription('');
      setLocationSummary('');
      setPhotoUrl('');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to submit fault report.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateFault = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !selectedFault) return;
    setSubmitting(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await apiRequest<{ fault: FaultReportRow['fault'] }>(
        `/api/maintenance/faults/${selectedFault.fault.id}`,
        {
          method: 'PATCH',
          token,
          organisationId: orgId,
          body: {
            status: editStatus,
            assignedTechnicianMembershipId: editTechId ? Number(editTechId) : null,
            resolutionNotes: editResolutionNotes,
          },
        }
      );
      setSelectedFault({ ...selectedFault, fault: res.fault });
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to update fault report.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConvertToWorkOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !selectedFault) return;
    setSubmitting(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await apiRequest<{ workOrder: { id: number } }>(
        `/api/maintenance/faults/${selectedFault.fault.id}/convert-to-work-order`,
        {
          method: 'POST',
          token,
          organisationId: orgId,
          body: {
            title: woTitle || selectedFault.fault.title,
            repairInstructions: woInstructions,
            priority: woPriority,
            dueDate: woDueDate,
            assignedTechnicianMembershipId: woTechId ? Number(woTechId) : null,
            markAssetInMaintenance: markInMaint,
          },
        }
      );
      setShowConvertModal(false);
      setSelectedFault(null);
      await loadData();
      onWorkOrderCreated?.(res.workOrder.id);
    } catch (err: any) {
      setError(err?.message || 'Unable to convert fault into work order.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!activeOrg) return null;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F1E36] tracking-tight">
            Asset Fault Reporting & Triage
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Capture equipment faults, track severity & inspection triage, and convert approved faults into repair work orders.
          </p>
        </div>
        {canCreateFault && (
          <button
            type="button"
            onClick={() => {
              if (!assetId && assetsList[0]) setAssetId(String(assetsList[0].asset.id));
              setShowReportModal(true);
            }}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Report Fault</span>
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4 flex flex-col md:flex-row md:items-center gap-3">
        <div className="flex-1 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search fault ID, title, Asset ID, or asset name…"
            className="w-full min-h-[44px] sm:min-h-0 pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
          />
        </div>
        <MobileFilterSheet
          activeFilterCount={[severityFilter, statusFilter].filter(Boolean).length}
          onReset={() => {
            setSeverityFilter('');
            setStatusFilter('');
          }}
          title="Filter Fault Reports"
        >
          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
          >
            <option value="">All Severities</option>
            {FAULT_SEVERITIES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
          >
            <option value="">All Statuses</option>
            {FAULT_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </MobileFilterSheet>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : faults.length === 0 ? (
          <div className="p-10 text-center">
            <AlertTriangle className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="mt-2 text-sm font-medium text-slate-800">No fault reports found</p>
            <p className="mt-1 text-xs text-slate-500">
              {search || statusFilter || severityFilter
                ? 'Try clearing your filters.'
                : 'Faults reported by staff or via QR verification will appear here.'}
            </p>
          </div>
        ) : (
          <>
            {/* Mobile stacked cards */}
            <div className="md:hidden divide-y divide-slate-100">
              {faults.map((row) => (
                <MobileRecordCard
                  key={row.fault.id}
                  code={`${row.fault.faultCode} · ${row.assetCode}`}
                  title={row.fault.title}
                  subtitle={row.assetName}
                  onTitleClick={() => openDetail(row)}
                  badge={
                    <span
                      className={`inline-block px-2 py-0.5 rounded bg-slate-100 text-[11px] capitalize ${getFaultStatusClass(
                        row.fault.status
                      )}`}
                    >
                      {row.fault.status.replace('_', ' ')}
                    </span>
                  }
                  summaryFields={[
                    {
                      label: 'Severity',
                      value: (
                        <span className={`capitalize ${getSeverityTextClass(row.fault.severity)}`}>
                          {row.fault.severity}
                        </span>
                      ),
                    },
                    { label: 'Reported', value: row.fault.reportedDate },
                  ]}
                  detailFields={[
                    { label: 'Reported By', value: row.fault.reportedByName },
                    {
                      label: 'Technician',
                      value: row.fault.assignedTechnicianName || 'Unassigned',
                    },
                    { label: 'Location', value: row.fault.locationSummary || 'N/A' },
                  ]}
                  actions={
                    <button
                      type="button"
                      onClick={() => openDetail(row)}
                      className="min-h-[44px] inline-flex items-center px-3 py-1.5 text-xs font-semibold text-teal-700 bg-teal-50 border border-teal-200 rounded-md cursor-pointer"
                    >
                      Review
                    </button>
                  }
                />
              ))}
            </div>

            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4 whitespace-nowrap">Fault ID</th>
                    <th className="py-2.5 px-4">Title & Asset</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Severity</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Reported</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Assigned To</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {faults.map((row) => (
                    <tr
                      key={row.fault.id}
                      onClick={() => openDetail(row)}
                      className="hover:bg-slate-50/90 cursor-pointer"
                    >
                      <td className="py-3 px-4 font-mono font-semibold text-[#0F1E36] whitespace-nowrap">
                        {row.fault.faultCode}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{row.fault.title}</div>
                        <div className="text-[11px] text-slate-500">
                          {row.assetCode} · {row.assetName} · {row.fault.locationSummary || 'Location N/A'}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap capitalize">
                        <span className={getSeverityTextClass(row.fault.severity)}>
                          {row.fault.severity}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono tabular-nums text-slate-800">
                          {row.fault.reportedDate}
                        </div>
                        <div className="text-[11px] text-slate-500">{row.fault.reportedByName}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                        {row.fault.assignedTechnicianName || 'Unassigned'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap capitalize">
                        <span className={getFaultStatusClass(row.fault.status)}>
                          {row.fault.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td
                        className="py-3 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => openDetail(row)}
                          className="px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded cursor-pointer"
                        >
                          Review
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Report Fault Modal */}
      {showReportModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-stretch sm:items-center justify-center sm:p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 sm:rounded-lg max-w-xl w-full min-h-[100dvh] sm:min-h-0 sm:max-h-[92dvh] p-4 sm:p-6 pt-safe pb-safe overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h2 className="text-base font-bold text-[#0F1E36]">Submit Asset Fault Report</h2>
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                aria-label="Close modal"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitFault} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Affected Asset *
                </label>
                <select
                  required
                  value={assetId}
                  onChange={(e) => setAssetId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                >
                  <option value="">Select asset…</option>
                  {assetsList.map((a) => (
                    <option key={a.asset.id} value={a.asset.id}>
                      {a.asset.assetCode} — {a.asset.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Fault Summary / Title *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Compressor overheating and tripping breaker"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Severity *
                  </label>
                  <select
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                  >
                    {FAULT_SEVERITIES.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Incident Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={reportedDate}
                    onChange={(e) => setReportedDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Detailed Fault Description *
                </label>
                <textarea
                  rows={3}
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe symptoms, error codes, safety risks, and observed impact…"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Location Override (Optional)
                  </label>
                  <input
                    type="text"
                    value={locationSummary}
                    onChange={(e) => setLocationSummary(e.target.value)}
                    placeholder="Auto-filled from asset if blank"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div className="sm:col-span-2">
                  <PhotoCaptureField
                    label="Evidence Photo (Optional)"
                    value={photoUrl}
                    onChange={setPhotoUrl}
                    hint="Capture a photo of the fault directly on mobile or attach an existing image."
                  />
                </div>
              </div>

              <div className="sticky bottom-0 bg-white flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-3 pb-safe border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowReportModal(false)}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md cursor-pointer"
                >
                  {submitting ? 'Submitting…' : 'Submit Fault Report'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Fault Detail Drawer */}
      {selectedFault && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex justify-end">
          <div className="bg-white w-full max-w-xl h-full overflow-y-auto border-l border-slate-200 p-6 space-y-6">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
              <div className="flex items-start gap-3">
                <BackButton onClick={() => setSelectedFault(null)} label="Back" destinationHint="Fault Reports" />
                <div>
                  <div className="text-xs font-mono font-semibold text-teal-700">
                    {selectedFault.fault.faultCode} · {selectedFault.assetCode}
                  </div>
                  <h2 className="text-lg font-bold text-[#0F1E36] mt-0.5">
                    {selectedFault.fault.title}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {selectedFault.assetName} · {selectedFault.fault.locationSummary}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedFault(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <div className="text-slate-500">Severity</div>
                <div className={`mt-0.5 capitalize ${getSeverityTextClass(selectedFault.fault.severity)}`}>
                  {selectedFault.fault.severity}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Current Status</div>
                <div className={`mt-0.5 capitalize ${getFaultStatusClass(selectedFault.fault.status)}`}>
                  {selectedFault.fault.status.replace('_', ' ')}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Reported By</div>
                <div className="mt-0.5 font-medium text-slate-900">
                  {selectedFault.fault.reportedByName}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Reported Date</div>
                <div className="mt-0.5 font-mono text-slate-900">
                  {selectedFault.fault.reportedDate}
                </div>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-4">
              <div className="text-xs font-semibold text-slate-700">Description</div>
              <p className="mt-1 text-sm text-slate-700 leading-relaxed">
                {selectedFault.fault.description}
              </p>
              {selectedFault.fault.photoUrl && (
                <div className="mt-3">
                  <PhotoEvidencePreview
                    photoUrl={selectedFault.fault.photoUrl}
                    label="Fault Evidence Photo"
                  />
                </div>
              )}
            </div>

            {canManageMaint && selectedFault.fault.status !== 'closed' && (
              <div className="border border-slate-200 rounded-lg p-4 bg-slate-50 flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-semibold text-[#0F1E36]">
                    Dispatch Corrective Repair
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Convert this fault into a tracked work order with spare parts and labour costing.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setWoTitle(selectedFault.fault.title);
                    setWoPriority(selectedFault.fault.severity);
                    setWoTechId(
                      selectedFault.fault.assignedTechnicianMembershipId
                        ? String(selectedFault.fault.assignedTechnicianMembershipId)
                        : ''
                    );
                    setWoInstructions('');
                    setShowConvertModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F1E36] hover:bg-[#172b4d] rounded-md whitespace-nowrap cursor-pointer"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>Convert to Work Order</span>
                </button>
              </div>
            )}

            {canManageFaults && (
              <form onSubmit={handleUpdateFault} className="border-t border-slate-200 pt-5 space-y-4">
                <h3 className="text-sm font-semibold text-[#0F1E36]">Triage & Resolution Update</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Fault Status
                    </label>
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                    >
                      {FAULT_STATUSES.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Assigned Technician
                    </label>
                    <select
                      value={editTechId}
                      onChange={(e) => setEditTechId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                    >
                      <option value="">Unassigned</option>
                      {technicians.map((t) => (
                        <option key={t.membership.id} value={t.membership.id}>
                          {t.membership.fullName || t.membership.invitedEmail}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Resolution / Triage Notes
                  </label>
                  <textarea
                    rows={3}
                    value={editResolutionNotes}
                    onChange={(e) => setEditResolutionNotes(e.target.value)}
                    placeholder="Initial triage findings or resolution outcome…"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md cursor-pointer"
                  >
                    {submitting ? 'Saving…' : 'Save Fault Update'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Convert Fault to Work Order Modal */}
      {showConvertModal && selectedFault && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <div className="text-xs font-mono text-teal-700 font-semibold">
                  From {selectedFault.fault.faultCode}
                </div>
                <h2 className="text-base font-bold text-[#0F1E36]">Create Repair Work Order</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowConvertModal(false)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConvertToWorkOrder} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Work Order Title *
                </label>
                <input
                  type="text"
                  required
                  value={woTitle}
                  onChange={(e) => setWoTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Priority</label>
                  <select
                    value={woPriority}
                    onChange={(e) => setWoPriority(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                  >
                    {WORK_ORDER_PRIORITIES.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Deadline *</label>
                  <input
                    type="date"
                    required
                    value={woDueDate}
                    onChange={(e) => setWoDueDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Technician</label>
                  <select
                    value={woTechId}
                    onChange={(e) => setWoTechId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                  >
                    <option value="">Unassigned</option>
                    {technicians.map((t) => (
                      <option key={t.membership.id} value={t.membership.id}>
                        {t.membership.fullName || t.membership.invitedEmail}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Repair Instructions
                </label>
                <textarea
                  rows={3}
                  value={woInstructions}
                  onChange={(e) => setWoInstructions(e.target.value)}
                  placeholder="Diagnostic checks, isolation steps, safety precautions…"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={markInMaint}
                  onChange={(e) => setMarkInMaint(e.target.checked)}
                />
                <span>Set asset status to "In Maintenance" immediately</span>
              </label>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowConvertModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md cursor-pointer"
                >
                  {submitting ? 'Creating…' : 'Create Work Order'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
