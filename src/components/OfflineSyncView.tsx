import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  CloudOff,
  Database,
  QrCode,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Wifi,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useOfflineSync } from '../context/OfflineSyncContext';
import {
  ASSET_CONDITIONS,
  FAULT_SEVERITIES,
  TECHNICIAN_ALLOWED_WORK_ORDER_STATUSES,
  VERIFICATION_OUTCOMES,
  hasPermission,
} from '../shared/asetra';
import { PWAInstallButton } from './PWAInstallButton';

export const OfflineSyncView: React.FC = () => {
  const { activeOrg } = useAuth();
  const {
    isOnline,
    bundle,
    queue,
    pendingCount,
    failedCount,
    conflictCount,
    isSyncing,
    isDownloadingBundle,
    lastSyncSummary,
    syncError,
    downloadBundle,
    enqueueAction,
    syncNow,
    resolveConflict,
    discardOperation,
  } = useOfflineSync();

  const [tab, setTab] = useState<'cache' | 'verify' | 'fault' | 'work_order' | 'transfer'>('cache');
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  // Offline QR verification form
  const [qrLookup, setQrLookup] = useState('');
  const [verifyOutcome, setVerifyOutcome] = useState('verified');
  const [verifyCondition, setVerifyCondition] = useState('good');
  const [verifyRoom, setVerifyRoom] = useState('');
  const [verifyNotes, setVerifyNotes] = useState('');

  // Offline fault report form
  const [faultAssetId, setFaultAssetId] = useState('');
  const [faultTitle, setFaultTitle] = useState('');
  const [faultSeverity, setFaultSeverity] = useState('medium');
  const [faultDesc, setFaultDesc] = useState('');

  // Offline technician work order update
  const [woId, setWoId] = useState('');
  const [woStatus, setWoStatus] = useState('in_progress');
  const [woDiagnosis, setWoDiagnosis] = useState('');
  const [woCompletionNotes, setWoCompletionNotes] = useState('');
  const [woLabourHours, setWoLabourHours] = useState('1.00');

  // Offline transfer draft
  const [trfAssetId, setTrfAssetId] = useState('');
  const [trfBranchId, setTrfBranchId] = useState('');
  const [trfDepartmentId, setTrfDepartmentId] = useState('');
  const [trfRoom, setTrfRoom] = useState('');
  const [trfReason, setTrfReason] = useState('');

  const canVerify =
    hasPermission(activeOrg?.role, 'assets:verify') ||
    hasPermission(activeOrg?.role, 'audits:verify');
  const canReportFault = hasPermission(activeOrg?.role, 'faults:create');
  const canExecuteWo = hasPermission(activeOrg?.role, 'maintenance:execute');
  const canDraftTransfer = hasPermission(activeOrg?.role, 'transfers:request');

  const cachedAssets = bundle?.assets ?? [];
  const filteredAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return cachedAssets;
    return cachedAssets.filter(
      (row) =>
        row.asset.assetCode.toLowerCase().includes(q) ||
        row.asset.name.toLowerCase().includes(q) ||
        row.asset.serialNumber.toLowerCase().includes(q) ||
        row.asset.custodianName.toLowerCase().includes(q) ||
        (row.branchName || '').toLowerCase().includes(q) ||
        row.asset.qrToken.toLowerCase().includes(q)
    );
  }, [cachedAssets, search]);

  const matchedVerifyAsset = useMemo(() => {
    const raw = qrLookup.trim();
    if (!raw) return null;
    let needle = raw;
    try {
      if (raw.startsWith('http://') || raw.startsWith('https://')) {
        const u = new URL(raw);
        needle = u.searchParams.get('verify') || raw;
      }
    } catch {
      // plain code
    }
    const lower = needle.toLowerCase();
    return (
      cachedAssets.find(
        (r) =>
          r.asset.qrToken.toLowerCase() === lower ||
          r.asset.assetCode.toLowerCase() === lower
      ) || null
    );
  }, [qrLookup, cachedAssets]);

  const handleQueueVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matchedVerifyAsset) return;
    await enqueueAction({
      operationType: 'qr_verification',
      payload: {
        assetId: matchedVerifyAsset.asset.id,
        verificationOutcome: verifyOutcome,
        observedCondition: verifyCondition,
        observedRoom: verifyRoom || matchedVerifyAsset.asset.room,
        findingsNotes: verifyNotes,
        verifiedDate: new Date().toISOString().slice(0, 10),
      },
    });
    setFeedback(
      `Queued offline verification for ${matchedVerifyAsset.asset.assetCode}. Status: Pending Offline Verification (not server-confirmed until synced).`
    );
    setQrLookup('');
    setVerifyNotes('');
  };

  const handleQueueFault = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!faultAssetId) return;
    await enqueueAction({
      operationType: 'fault_report',
      payload: {
        assetId: Number(faultAssetId),
        title: faultTitle,
        description: faultDesc,
        severity: faultSeverity,
        reportedDate: new Date().toISOString().slice(0, 10),
      },
    });
    setFeedback('Offline fault report queued in IndexedDB. It will sync automatically when online.');
    setFaultTitle('');
    setFaultDesc('');
  };

  const handleQueueWoUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetWo = bundle?.workOrders.find((w) => String(w.workOrder.id) === woId);
    if (!targetWo) return;
    await enqueueAction({
      operationType: 'work_order_update',
      clientBaseUpdatedAt: targetWo.workOrder.updatedAt,
      payload: {
        workOrderId: targetWo.workOrder.id,
        status: woStatus,
        diagnosis: woDiagnosis || undefined,
        completionNotes: woCompletionNotes || undefined,
        labourHours: woLabourHours,
      },
    });
    setFeedback(
      `Offline update queued for ${targetWo.workOrder.workOrderCode} with server version timestamp guard.`
    );
    setWoDiagnosis('');
    setWoCompletionNotes('');
  };

  const handleQueueTransferDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trfAssetId) return;
    await enqueueAction({
      operationType: 'transfer_draft',
      payload: {
        assetId: Number(trfAssetId),
        toBranchId: trfBranchId ? Number(trfBranchId) : null,
        toDepartmentId: trfDepartmentId ? Number(trfDepartmentId) : null,
        toRoom: trfRoom,
        reason: trfReason,
      },
    });
    setFeedback(
      'Transfer saved as Offline Draft. Upon sync it creates a Pending Transfer Request requiring server validation and supervisor approval.'
    );
    setTrfReason('');
    setTrfRoom('');
  };

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F1E36] font-display">
            Mobile Offline Access & Sync Center
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Real IndexedDB offline cache for {activeOrg?.organisation.name}. Actions recorded offline are queued securely per organisation and validated on sync.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <PWAInstallButton />
          <button
            type="button"
            disabled={!isOnline || isDownloadingBundle}
            onClick={downloadBundle}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white rounded-md hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            <Database className="w-3.5 h-3.5 text-[#0F1E36]" />
            <span>{isDownloadingBundle ? 'Caching…' : 'Refresh Offline Cache'}</span>
          </button>
          <button
            type="button"
            disabled={!isOnline || isSyncing}
            onClick={syncNow}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-teal-600 text-white rounded-md hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Synchronising…' : `Sync Now (${pendingCount + failedCount})`}</span>
          </button>
        </div>
      </div>

      {/* Status Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Connectivity</span>
            {isOnline ? (
              <Wifi className="w-4 h-4 text-emerald-600" />
            ) : (
              <CloudOff className="w-4 h-4 text-amber-600" />
            )}
          </div>
          <div className="mt-1.5 text-base font-bold text-[#0F1E36]">
            {isOnline ? 'Online' : 'Offline Mode Active'}
          </div>
          <div className="text-[11px] text-slate-500">
            Last cached: {bundle?.syncedAt ? bundle.syncedAt.slice(0, 19).replace('T', ' ') : 'Not cached yet'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Cached Authorised Assets</div>
          <div className="mt-1.5 text-base font-bold font-mono text-[#0F1E36]">
            {cachedAssets.length}
          </div>
          <div className="text-[11px] text-slate-500">
            {bundle?.workOrders.length ?? 0} cached work orders
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Pending / Failed Queue</div>
          <div className="mt-1.5 text-base font-bold font-mono text-sky-700">
            {pendingCount} pending · {failedCount} failed
          </div>
          <div className="text-[11px] text-slate-500">Idempotent operationId tracking</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Sync Conflicts</div>
          <div className="mt-1.5 text-base font-bold font-mono text-red-700">
            {conflictCount}
          </div>
          <div className="text-[11px] text-slate-500">Manual resolution required</div>
        </div>
      </div>

      {syncError && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-md text-xs">
          {syncError}
        </div>
      )}
      {lastSyncSummary && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-md text-xs">
          {lastSyncSummary}
        </div>
      )}
      {feedback && (
        <div className="bg-sky-50 border border-sky-200 text-sky-900 px-4 py-3 rounded-md text-xs">
          {feedback}
        </div>
      )}

      {/* Offline Action Tabs */}
      <div className="flex flex-wrap gap-1.5 bg-white border border-slate-200 rounded-lg p-2">
        {[
          { id: 'cache', label: 'Cached Assets Lookup', icon: Search, show: true },
          { id: 'verify', label: 'Offline QR Verify', icon: QrCode, show: canVerify },
          { id: 'fault', label: 'Offline Fault Report', icon: AlertTriangle, show: canReportFault },
          { id: 'work_order', label: 'Offline Work Order Update', icon: Wrench, show: canExecuteWo },
          { id: 'transfer', label: 'Offline Transfer Draft', icon: ArrowRightLeft, show: canDraftTransfer },
        ]
          .filter((t) => t.show)
          .map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as any)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  tab === t.id ? 'bg-[#0F1E36] text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
      </div>

      {/* Tab Content */}
      {tab === 'cache' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-xs font-semibold text-[#0F1E36]">
                IndexedDB Offline Asset Snapshot ({filteredAssets.length})
              </h2>
              <p className="text-[11px] text-slate-500">
                Available without network connectivity for {activeOrg?.organisation.name}.
              </p>
            </div>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search code, name, serial, QR token…"
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-md w-full sm:w-64"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-2 font-medium">Asset</th>
                  <th className="text-left px-3 py-2 font-medium">Location</th>
                  <th className="text-left px-3 py-2 font-medium">Custodian</th>
                  <th className="text-left px-4 py-2 font-medium">Condition & Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAssets.map((r) => (
                  <tr key={r.asset.id}>
                    <td className="px-4 py-2">
                      <div className="font-mono font-semibold text-[#0F1E36]">
                        {r.asset.assetCode}
                      </div>
                      <div className="text-slate-800">{r.asset.name}</div>
                      <div className="text-[10px] font-mono text-slate-400">
                        SN: {r.asset.serialNumber || 'N/A'}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      {[r.branchName, r.buildingName, r.departmentName, r.asset.room]
                        .filter(Boolean)
                        .join(' · ') || 'Unassigned'}
                    </td>
                    <td className="px-3 py-2 text-slate-700">
                      {r.asset.custodianName || 'Unassigned'}
                    </td>
                    <td className="px-4 py-2 capitalize">
                      {r.asset.condition} · {r.asset.status.replace('_', ' ')}
                    </td>
                  </tr>
                ))}
                {filteredAssets.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                      No cached assets found. Click "Refresh Offline Cache" while online to download your organisation snapshot.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'verify' && (
        <form
          onSubmit={handleQueueVerify}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 max-w-2xl"
        >
          <div>
            <h2 className="text-sm font-bold text-[#0F1E36]">
              Offline QR / Asset Code Verification
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Matches against your cached authorised assets in IndexedDB and queues a Pending Offline Verification (not server-confirmed until synced).
            </p>
          </div>
          <div className="text-xs space-y-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Asset Code, QR Token, or Verification URL
              </label>
              <input
                type="text"
                required
                value={qrLookup}
                onChange={(e) => setQrLookup(e.target.value)}
                placeholder="Paste QR URL, UUID token, or AST-HQ-2026-0001"
                className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono"
              />
            </div>

            {qrLookup.trim() && (
              <div
                className={`p-3 rounded border text-xs ${
                  matchedVerifyAsset
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {matchedVerifyAsset ? (
                  <div>
                    <div className="font-semibold">
                      Cached Match: {matchedVerifyAsset.asset.assetCode} —{' '}
                      {matchedVerifyAsset.asset.name}
                    </div>
                    <div className="text-[11px]">
                      Expected Location: {matchedVerifyAsset.branchName || '—'} /{' '}
                      {matchedVerifyAsset.asset.room || '—'} · Custodian:{' '}
                      {matchedVerifyAsset.asset.custodianName || 'Unassigned'}
                    </div>
                  </div>
                ) : (
                  <span>No cached authorised asset matches "{qrLookup.trim()}".</span>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Outcome</label>
                <select
                  value={verifyOutcome}
                  onChange={(e) => setVerifyOutcome(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                >
                  {VERIFICATION_OUTCOMES.map((v) => (
                    <option key={v.value} value={v.value}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Observed Condition</label>
                <select
                  value={verifyCondition}
                  onChange={(e) => setVerifyCondition(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                >
                  {ASSET_CONDITIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Observed Room</label>
                <input
                  type="text"
                  value={verifyRoom}
                  onChange={(e) => setVerifyRoom(e.target.value)}
                  placeholder="Room 204"
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1">Field Notes</label>
              <textarea
                rows={2}
                value={verifyNotes}
                onChange={(e) => setVerifyNotes(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-md"
              />
            </div>

            <button
              type="submit"
              disabled={!matchedVerifyAsset}
              className="px-4 py-2 text-xs font-semibold bg-teal-600 text-white rounded-md hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
            >
              Queue Pending Offline Verification
            </button>
          </div>
        </form>
      )}

      {tab === 'fault' && (
        <form
          onSubmit={handleQueueFault}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 max-w-2xl text-xs"
        >
          <h2 className="text-sm font-bold text-[#0F1E36]">Queue Offline Fault Report</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Cached Asset</label>
              <select
                required
                value={faultAssetId}
                onChange={(e) => setFaultAssetId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-md"
              >
                <option value="">Select asset…</option>
                {cachedAssets.map((a) => (
                  <option key={a.asset.id} value={a.asset.id}>
                    {a.asset.assetCode} — {a.asset.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Severity</label>
              <select
                value={faultSeverity}
                onChange={(e) => setFaultSeverity(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-md"
              >
                {FAULT_SEVERITIES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Fault Title</label>
            <input
              type="text"
              required
              value={faultTitle}
              onChange={(e) => setFaultTitle(e.target.value)}
              placeholder="Power module overheating"
              className="w-full px-3 py-2 border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Description</label>
            <textarea
              rows={2}
              value={faultDesc}
              onChange={(e) => setFaultDesc(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-md"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 text-xs font-semibold bg-teal-600 text-white rounded-md hover:bg-teal-700 cursor-pointer"
          >
            Queue Offline Fault Report
          </button>
        </form>
      )}

      {tab === 'work_order' && (
        <form
          onSubmit={handleQueueWoUpdate}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 max-w-2xl text-xs"
        >
          <div>
            <h2 className="text-sm font-bold text-[#0F1E36]">
              Technician Offline Work Order Notes & Status Draft
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Captures the cached server timestamp so concurrent server edits trigger conflict review instead of silent overwrite.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Cached Work Order</label>
              <select
                required
                value={woId}
                onChange={(e) => setWoId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-md"
              >
                <option value="">Select work order…</option>
                {(bundle?.workOrders ?? []).map((w) => (
                  <option key={w.workOrder.id} value={w.workOrder.id}>
                    {w.workOrder.workOrderCode} — {w.workOrder.title} ({w.workOrder.status})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Target Status</label>
              <select
                value={woStatus}
                onChange={(e) => setWoStatus(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-md"
              >
                {TECHNICIAN_ALLOWED_WORK_ORDER_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st.replace('_', ' ')}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Diagnosis</label>
              <input
                type="text"
                value={woDiagnosis}
                onChange={(e) => setWoDiagnosis(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Labour Hours</label>
              <input
                type="number"
                step="0.25"
                min="0"
                value={woLabourHours}
                onChange={(e) => setWoLabourHours(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Completion / Field Notes</label>
            <textarea
              rows={2}
              value={woCompletionNotes}
              onChange={(e) => setWoCompletionNotes(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-md"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 text-xs font-semibold bg-teal-600 text-white rounded-md hover:bg-teal-700 cursor-pointer"
          >
            Queue Work Order Update
          </button>
        </form>
      )}

      {tab === 'transfer' && (
        <form
          onSubmit={handleQueueTransferDraft}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 max-w-2xl text-xs"
        >
          <div className="bg-amber-50 border border-amber-200 rounded p-3 text-amber-900">
            <span className="font-semibold">Offline Draft Control:</span> Transfers drafted offline remain <span className="font-semibold">non-authoritative drafts</span> until synchronised and approved by an authorised supervisor on the server.
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Asset</label>
              <select
                required
                value={trfAssetId}
                onChange={(e) => setTrfAssetId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-md"
              >
                <option value="">Select asset…</option>
                {cachedAssets.map((a) => (
                  <option key={a.asset.id} value={a.asset.id}>
                    {a.asset.assetCode} — {a.asset.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Destination Branch</label>
              <select
                value={trfBranchId}
                onChange={(e) => setTrfBranchId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-md"
              >
                <option value="">Same / Select branch…</option>
                {(bundle?.structure.branches ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Destination Department
              </label>
              <select
                value={trfDepartmentId}
                onChange={(e) => setTrfDepartmentId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-md"
              >
                <option value="">Select department…</option>
                {(bundle?.structure.departments ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Destination Room</label>
              <input
                type="text"
                value={trfRoom}
                onChange={(e) => setTrfRoom(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-md"
              />
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Transfer Reason</label>
            <input
              type="text"
              required
              value={trfReason}
              onChange={(e) => setTrfReason(e.target.value)}
              placeholder="Relocating diagnostic unit to Lab B"
              className="w-full px-3 py-2 border border-slate-300 rounded-md"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 text-xs font-semibold bg-[#0F1E36] text-white rounded-md hover:bg-[#172b4d] cursor-pointer"
          >
            Save Offline Transfer Draft
          </button>
        </form>
      )}

      {/* Sync Queue & Conflict Resolution */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <h2 className="text-xs font-semibold text-[#0F1E36]">
            Queued Offline Operations & Conflict Resolution ({queue.length})
          </h2>
        </div>

        <div className="divide-y divide-slate-100">
          {queue.map((op) => (
            <div key={op.operationId} className="p-4 text-xs space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                      op.status === 'conflict'
                        ? 'bg-red-100 text-red-800'
                        : op.status === 'failed'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-sky-100 text-sky-800'
                    }`}
                  >
                    {op.status === 'pending'
                      ? 'Pending Offline Queue (Not Server-Confirmed)'
                      : op.status}
                  </span>
                  <span className="font-semibold text-[#0F1E36] capitalize">
                    {op.operationType.replace(/_/g, ' ')}
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">{op.operationId}</span>
                </div>

                <div className="flex items-center gap-2">
                  {op.status === 'conflict' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => resolveConflict(op.operationId, 'discard')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                        <span>Keep Server & Discard Draft</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => resolveConflict(op.operationId, 'retry_latest')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-600 text-white rounded hover:bg-amber-700 cursor-pointer"
                      >
                        <ShieldAlert className="w-3 h-3" />
                        <span>Re-apply Over Server Version</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => discardOperation(op.operationId)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-slate-500 hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Discard</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="text-[11px] text-slate-600 font-mono bg-slate-50 p-2 rounded border border-slate-200 overflow-x-auto">
                {JSON.stringify(op.payload)}
              </div>

              {op.errorMessage && (
                <div className="text-[11px] text-red-700 font-medium">{op.errorMessage}</div>
              )}
            </div>
          ))}
          {queue.length === 0 && (
            <div className="px-4 py-8 text-center text-xs text-slate-400">
              Offline sync queue is empty. All recorded changes are synchronised with the server.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
