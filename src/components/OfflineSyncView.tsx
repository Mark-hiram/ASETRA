import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Camera,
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
import type { QueuedOfflineOperation } from '../lib/offlineDb';
import {
  ASSET_CONDITIONS,
  FAULT_SEVERITIES,
  TECHNICIAN_ALLOWED_WORK_ORDER_STATUSES,
  VERIFICATION_OUTCOMES,
  extractQrVerifyToken,
  hasPermission,
} from '../shared/asetra';
import { PWAInstallButton } from './PWAInstallButton';
import { MobileRecordCard, ResponsiveModal } from './MobilePrimitives';
import { QrCameraScanner } from './QrCameraScanner';
import { PhotoCaptureField } from './PhotoCaptureField';

interface OfflineSyncViewProps {
  initialTab?: 'cache' | 'verify' | 'fault' | 'work_order' | 'transfer';
  autoOpenScanNonce?: number;
}

type CacheExplorerSubTab =
  | 'assets'
  | 'work_orders'
  | 'faults'
  | 'parts'
  | 'assignments'
  | 'campaigns';

type QueueFilterTab = 'all' | 'pending' | 'failed' | 'conflict';

export const OfflineSyncView: React.FC<OfflineSyncViewProps> = ({
  initialTab,
  autoOpenScanNonce,
}) => {
  const { activeOrg } = useAuth();
  const {
    isOnline,
    bundle,
    queue,
    pendingCount,
    failedCount,
    conflictCount,
    isSyncing,
    syncProgress,
    isDownloadingBundle,
    lastSyncedAt,
    lastSyncSummary,
    syncError,
    downloadBundle,
    enqueueAction,
    syncNow,
    retryOperation,
    resolveConflict,
    discardOperation,
  } = useOfflineSync();

  const [tab, setTab] = useState<'cache' | 'verify' | 'fault' | 'work_order' | 'transfer'>(
    initialTab || 'cache'
  );
  const [cacheSubTab, setCacheSubTab] = useState<CacheExplorerSubTab>('assets');
  const [queueFilter, setQueueFilter] = useState<QueueFilterTab>('all');
  const [discardTarget, setDiscardTarget] = useState<QueuedOfflineOperation | null>(null);
  const [mergeNotesByOp, setMergeNotesByOp] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  // Offline QR verification form
  const [qrLookup, setQrLookup] = useState('');
  const [verifyCameraActive, setVerifyCameraActive] = useState(false);
  const [verifyCampaignId, setVerifyCampaignId] = useState('');
  const [verifyOutcome, setVerifyOutcome] = useState('verified');
  const [verifyCondition, setVerifyCondition] = useState('good');
  const [verifyRoom, setVerifyRoom] = useState('');
  const [verifyNotes, setVerifyNotes] = useState('');
  const [verifyPhotoUrl, setVerifyPhotoUrl] = useState('');

  // Offline fault report form
  const [faultAssetId, setFaultAssetId] = useState('');
  const [faultTitle, setFaultTitle] = useState('');
  const [faultSeverity, setFaultSeverity] = useState('medium');
  const [faultDesc, setFaultDesc] = useState('');
  const [faultPhotoUrl, setFaultPhotoUrl] = useState('');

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

  useEffect(() => {
    if (autoOpenScanNonce && autoOpenScanNonce > 0 && canVerify) {
      setTab('verify');
      setVerifyCameraActive(true);
    }
  }, [autoOpenScanNonce, canVerify]);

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
    const needle = extractQrVerifyToken(qrLookup);
    if (!needle) return null;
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
        auditCampaignId: verifyCampaignId ? Number(verifyCampaignId) : null,
        verificationOutcome: verifyOutcome,
        observedCondition: verifyCondition,
        observedRoom: verifyRoom || matchedVerifyAsset.asset.room,
        findingsNotes: verifyNotes,
        photoUrl: verifyPhotoUrl,
        verifiedDate: new Date().toISOString().slice(0, 10),
      },
    });
    setFeedback(
      `Saved as Draft — not official until synced: offline verification queued for ${matchedVerifyAsset.asset.assetCode}.`
    );
    setQrLookup('');
    setVerifyNotes('');
    setVerifyPhotoUrl('');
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
        photoUrl: faultPhotoUrl,
        reportedDate: new Date().toISOString().slice(0, 10),
      },
    });
    setFeedback('Offline fault report queued in IndexedDB. It will sync automatically when online.');
    setFaultTitle('');
    setFaultDesc('');
    setFaultPhotoUrl('');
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
            className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white rounded-md hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            <Database className="w-3.5 h-3.5 text-[#0F1E36]" />
            <span>{isDownloadingBundle ? 'Caching…' : 'Refresh Offline Cache'}</span>
          </button>
          <button
            type="button"
            disabled={!isOnline || isSyncing}
            onClick={syncNow}
            className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-teal-600 text-white rounded-md hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin motion-reduce:animate-none' : ''}`} />
            <span>
              {isSyncing
                ? syncProgress
                  ? `Syncing ${syncProgress.current}/${syncProgress.total}…`
                  : 'Synchronising…'
                : `Sync Now (${pendingCount + failedCount})`}
            </span>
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
            Last synced:{' '}
            {lastSyncedAt
              ? lastSyncedAt.slice(0, 19).replace('T', ' ')
              : bundle?.syncedAt
              ? bundle.syncedAt.slice(0, 19).replace('T', ' ')
              : 'Not synced yet'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Cached Offline Dataset</div>
          <div className="mt-1.5 text-base font-bold font-mono text-[#0F1E36]">
            {cachedAssets.length} assets
          </div>
          <div className="text-[11px] text-slate-500">
            {bundle?.workOrders.length ?? 0} WOs · {bundle?.faults?.length ?? 0} faults ·{' '}
            {bundle?.auditCampaigns?.length ?? 0} campaigns
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Pending / Failed Queue</div>
          <div className="mt-1.5 text-base font-bold font-mono text-sky-700">
            {pendingCount} pending · {failedCount} failed
          </div>
          <div className="text-[11px] text-slate-500">UUID & IndexedDB blob storage</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Sync Conflicts</div>
          <div className="mt-1.5 text-base font-bold font-mono text-red-700">
            {conflictCount}
          </div>
          <div className="text-[11px] text-slate-500">Side-by-side manual resolution</div>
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
      <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg p-2 overflow-x-auto max-w-full">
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
                className={`min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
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
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-xs font-semibold text-[#0F1E36]">
                  IndexedDB Offline Snapshot ({activeOrg?.organisation.name})
                </h2>
                <p className="text-[11px] text-slate-500">
                  Authorised assets, locations, work orders, open faults, spare parts, assignments, and audit campaigns cached for offline work.
                </p>
              </div>
              {cacheSubTab === 'assets' && (
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search code, name, serial, QR token…"
                  className="min-h-[44px] sm:min-h-0 px-3 py-1.5 text-base sm:text-xs border border-slate-300 rounded-md w-full sm:w-64 bg-white"
                />
              )}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {(
                [
                  { id: 'assets', label: `Assets (${cachedAssets.length})` },
                  { id: 'work_orders', label: `Work Orders (${bundle?.workOrders.length ?? 0})` },
                  { id: 'faults', label: `Open Faults (${bundle?.faults?.length ?? 0})` },
                  { id: 'parts', label: `Spare Parts (${bundle?.spareParts?.length ?? 0})` },
                  { id: 'assignments', label: `Assignments (${bundle?.assignments?.length ?? 0})` },
                  { id: 'campaigns', label: `Audit Campaigns (${bundle?.auditCampaigns?.length ?? 0})` },
                ] as Array<{ id: CacheExplorerSubTab; label: string }>
              ).map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setCacheSubTab(sub.id)}
                  className={`min-h-[38px] px-2.5 py-1 text-[11px] font-medium rounded border whitespace-nowrap cursor-pointer ${
                    cacheSubTab === sub.id
                      ? 'bg-[#0F1E36] text-white border-[#0F1E36]'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>
          </div>

          {cacheSubTab === 'assets' && (
            <>
              <div className="md:hidden divide-y divide-slate-100">
                {filteredAssets.map((r) => (
                  <MobileRecordCard
                    key={r.asset.id}
                    code={r.asset.assetCode}
                    title={r.asset.name}
                    subtitle={`SN: ${r.asset.serialNumber || 'N/A'}`}
                    badge={
                      <span className="text-[11px] font-medium capitalize text-slate-700">
                        {r.asset.status.replace('_', ' ')}
                      </span>
                    }
                    summaryFields={[
                      {
                        label: 'Location',
                        value:
                          [r.branchName, r.buildingName, r.departmentName, r.asset.room]
                            .filter(Boolean)
                            .join(' · ') || 'Unassigned',
                      },
                      { label: 'Custodian', value: r.asset.custodianName || 'Unassigned' },
                    ]}
                    detailFields={[{ label: 'Condition', value: r.asset.condition }]}
                  />
                ))}
                {filteredAssets.length === 0 && (
                  <div className="px-4 py-8 text-center text-xs text-slate-500">
                    No cached assets found. Click "Refresh Offline Cache" while online to download your organisation snapshot.
                  </div>
                )}
              </div>
              <div className="hidden md:block overflow-x-auto">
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
            </>
          )}

          {cacheSubTab === 'work_orders' && (
            <div className="divide-y divide-slate-100 text-xs">
              {(bundle?.workOrders ?? []).map((row) => (
                <div key={row.workOrder.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="font-mono font-semibold text-[#0F1E36]">
                      {row.workOrder.workOrderCode} · {row.workOrder.priority.toUpperCase()}
                    </div>
                    <div className="font-medium text-slate-800">{row.workOrder.title}</div>
                    <div className="text-[11px] text-slate-500">
                      {row.assetCode || 'Asset'} — {row.assetName || ''} · Due {row.workOrder.dueDate || '—'}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 capitalize font-medium self-start sm:self-center">
                    {row.workOrder.status.replace('_', ' ')}
                  </span>
                </div>
              ))}
              {(bundle?.workOrders ?? []).length === 0 && (
                <div className="px-4 py-8 text-center text-xs text-slate-400">
                  No open work orders cached for your role.
                </div>
              )}
            </div>
          )}

          {cacheSubTab === 'faults' && (
            <div className="divide-y divide-slate-100 text-xs">
              {(bundle?.faults ?? []).map((row) => (
                <div key={row.fault.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="font-mono font-semibold text-[#0F1E36]">
                      {row.fault.faultCode} · {row.fault.severity.toUpperCase()}
                    </div>
                    <div className="font-medium text-slate-800">{row.fault.title}</div>
                    <div className="text-[11px] text-slate-500">
                      {row.assetCode || 'Asset'} — {row.assetName || ''} · Reported {row.fault.reportedDate}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 capitalize font-medium self-start sm:self-center">
                    {row.fault.status.replace('_', ' ')}
                  </span>
                </div>
              ))}
              {(bundle?.faults ?? []).length === 0 && (
                <div className="px-4 py-8 text-center text-xs text-slate-400">
                  No open fault reports in the offline cache.
                </div>
              )}
            </div>
          )}

          {cacheSubTab === 'parts' && (
            <div className="divide-y divide-slate-100 text-xs">
              {(bundle?.spareParts ?? []).map((part) => (
                <div key={part.id} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-mono font-semibold text-[#0F1E36]">{part.partCode}</div>
                    <div className="font-medium text-slate-800">{part.name}</div>
                    <div className="text-[11px] text-slate-500">
                      Location: {part.storageLocation || 'Main store'} · Min: {part.minimumStockLevel} {part.unit}
                    </div>
                  </div>
                  <div className="text-right font-mono">
                    <div className="font-bold text-[#0F1E36]">
                      {part.quantityOnHand} {part.unit}
                    </div>
                  </div>
                </div>
              ))}
              {(bundle?.spareParts ?? []).length === 0 && (
                <div className="px-4 py-8 text-center text-xs text-slate-400">
                  No spare parts cached for your role.
                </div>
              )}
            </div>
          )}

          {cacheSubTab === 'assignments' && (
            <div className="divide-y divide-slate-100 text-xs">
              {(bundle?.assignments ?? []).map((row) => (
                <div key={row.assignment.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="font-mono font-semibold text-[#0F1E36]">
                      {row.assignment.assignmentCode} · {row.assetCode || 'Asset'}
                    </div>
                    <div className="font-medium text-slate-800">
                      Custodian: {row.assignment.custodianName}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {row.assetName || ''} · Issued {row.assignment.assignedDate}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 capitalize font-medium self-start sm:self-center">
                    {row.assignment.acknowledgementStatus.replace('_', ' ')}
                  </span>
                </div>
              ))}
              {(bundle?.assignments ?? []).length === 0 && (
                <div className="px-4 py-8 text-center text-xs text-slate-400">
                  No active assignments cached for your account.
                </div>
              )}
            </div>
          )}

          {cacheSubTab === 'campaigns' && (
            <div className="divide-y divide-slate-100 text-xs">
              {(bundle?.auditCampaigns ?? []).map((entry) => (
                <div key={entry.campaign.id} className="p-4 space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="font-mono font-semibold text-[#0F1E36]">
                        {entry.campaign.campaignCode}
                      </div>
                      <div className="font-semibold text-slate-900">{entry.campaign.title}</div>
                      <div className="text-[11px] text-slate-500">
                        Due {entry.campaign.dueDate} · {entry.items.length} target items
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 capitalize font-medium self-start sm:self-center">
                      {entry.campaign.status.replace('_', ' ')}
                    </span>
                  </div>
                  {entry.items.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                      {entry.items.slice(0, 8).map((item) => (
                        <div
                          key={item.id}
                          className="px-2.5 py-1.5 rounded bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
                        >
                          <span className="truncate">
                            <span className="font-mono font-semibold">{item.assetCode}</span> ·{' '}
                            {item.assetName}
                          </span>
                          <span className="text-[10px] capitalize text-slate-600 shrink-0">
                            {item.verificationStatus}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {(bundle?.auditCampaigns ?? []).length === 0 && (
                <div className="px-4 py-8 text-center text-xs text-slate-400">
                  No active audit campaigns cached for your account.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'verify' && (
        <form
          onSubmit={handleQueueVerify}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 max-w-2xl"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#0F1E36]">
                Offline QR / Asset Code Verification
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Matches against your cached authorised assets in IndexedDB.
              </p>
            </div>
            <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-semibold">
              Draft — not official until synced
            </span>
          </div>
          {(bundle?.auditCampaigns ?? []).length > 0 && (
            <div className="text-xs">
              <label className="block font-medium text-slate-700 mb-1">
                Audit Campaign (Optional)
              </label>
              <select
                value={verifyCampaignId}
                onChange={(e) => setVerifyCampaignId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-md"
              >
                <option value="">Standalone verification…</option>
                {(bundle?.auditCampaigns ?? []).map((entry) => (
                  <option key={entry.campaign.id} value={entry.campaign.id}>
                    {entry.campaign.campaignCode} — {entry.campaign.title}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="text-xs space-y-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Asset Code, QR Token, or Verification URL
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  required
                  value={qrLookup}
                  onChange={(e) => setQrLookup(e.target.value)}
                  placeholder="Paste QR URL, UUID token, or AST-HQ-2026-0001"
                  className="flex-1 min-h-[44px] px-3 py-2 border border-slate-300 rounded-md font-mono text-base sm:text-xs"
                />
                <button
                  type="button"
                  onClick={() => setVerifyCameraActive((prev) => !prev)}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer shrink-0"
                >
                  <Camera className="w-4 h-4" />
                  <span>{verifyCameraActive ? 'Stop Camera' : 'Scan QR'}</span>
                </button>
              </div>
              {verifyCameraActive && (
                <div className="mt-3 max-w-md">
                  <QrCameraScanner
                    onScan={(val) => {
                      setVerifyCameraActive(false);
                      setQrLookup(val);
                    }}
                    onClose={() => setVerifyCameraActive(false)}
                    hint="Scan asset QR tag against offline cache…"
                  />
                </div>
              )}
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

            <PhotoCaptureField
              label="Verification Photo (Optional)"
              value={verifyPhotoUrl}
              onChange={setVerifyPhotoUrl}
              hint="Stored locally with the offline verification until synced."
            />

            <div className="sticky bottom-0 bg-white pt-3 border-t border-slate-100 pb-safe">
              <button
                type="submit"
                disabled={!matchedVerifyAsset}
                className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-xs font-semibold bg-teal-600 text-white rounded-md hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
              >
                Queue Pending Offline Verification
              </button>
            </div>
          </div>
        </form>
      )}

      {tab === 'fault' && (
        <form
          onSubmit={handleQueueFault}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 max-w-2xl text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#0F1E36]">Queue Offline Fault Report</h2>
            <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-semibold">
              Draft — not official until synced
            </span>
          </div>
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
          <PhotoCaptureField
            label="Fault Photo (Optional)"
            value={faultPhotoUrl}
            onChange={setFaultPhotoUrl}
            hint="Compressed photo will be queued and uploaded when online."
          />
          <div className="sticky bottom-0 bg-white pt-3 border-t border-slate-100 pb-safe">
            <button
              type="submit"
              className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-xs font-semibold bg-teal-600 text-white rounded-md hover:bg-teal-700 cursor-pointer"
            >
              Queue Offline Fault Report
            </button>
          </div>
        </form>
      )}

      {tab === 'work_order' && (
        <form
          onSubmit={handleQueueWoUpdate}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 max-w-2xl text-xs"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#0F1E36]">
                Technician Offline Work Order Notes & Status Draft
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Captures the cached server timestamp so concurrent server edits trigger conflict review instead of silent overwrite.
              </p>
            </div>
            <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-semibold">
              Draft — not official until synced
            </span>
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
                inputMode="decimal"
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
          <div className="sticky bottom-0 bg-white pt-3 border-t border-slate-100 pb-safe">
            <button
              type="submit"
              className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-xs font-semibold bg-teal-600 text-white rounded-md hover:bg-teal-700 cursor-pointer"
            >
              Queue Work Order Update
            </button>
          </div>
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
          <div className="sticky bottom-0 bg-white pt-3 border-t border-slate-100 pb-safe">
            <button
              type="submit"
              className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-xs font-semibold bg-[#0F1E36] text-white rounded-md hover:bg-[#172b4d] cursor-pointer"
            >
              Save Offline Transfer Draft
            </button>
          </div>
        </form>
      )}

      {/* Sync Queue & Conflict Resolution */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-[#0F1E36]">
            Offline Sync Queue & Conflicts ({queue.length})
          </h2>
          <div className="flex items-center gap-1 overflow-x-auto">
            {(
              [
                { id: 'all', label: `All (${queue.length})` },
                { id: 'pending', label: `Pending (${pendingCount})` },
                { id: 'failed', label: `Failed (${failedCount})` },
                { id: 'conflict', label: `Conflicts (${conflictCount})` },
              ] as Array<{ id: QueueFilterTab; label: string }>
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setQueueFilter(f.id)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded border whitespace-nowrap cursor-pointer ${
                  queueFilter === f.id
                    ? 'bg-[#0F1E36] text-white border-[#0F1E36]'
                    : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {queue
            .filter((op) => (queueFilter === 'all' ? true : op.status === queueFilter))
            .map((op) => {
              const serverRec = op.serverRecord || {};
              const defaultMergedNotes =
                mergeNotesByOp[op.operationId] ??
                [
                  typeof serverRec.completionNotes === 'string' && serverRec.completionNotes
                    ? `Server: ${serverRec.completionNotes}`
                    : '',
                  typeof op.payload.completionNotes === 'string' && op.payload.completionNotes
                    ? `Offline: ${op.payload.completionNotes}`
                    : '',
                ]
                  .filter(Boolean)
                  .join('\n');

              return (
                <div key={op.operationId} className="p-4 text-xs space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                          op.status === 'conflict'
                            ? 'bg-red-100 text-red-800'
                            : op.status === 'failed'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-amber-50 border border-amber-200 text-amber-900'
                        }`}
                      >
                        {op.status === 'pending'
                          ? 'Draft — not official until synced'
                          : op.status}
                      </span>
                      <span className="font-semibold text-[#0F1E36] capitalize">
                        {op.operationType.replace(/_/g, ' ')}
                      </span>
                      {op.photoBlobKey && (
                        <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 text-[10px] font-medium">
                          Photo stored offline (IndexedDB)
                        </span>
                      )}
                      <span className="font-mono text-[10px] text-slate-400">
                        {op.operationId}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {op.status === 'failed' && (
                        <button
                          type="button"
                          disabled={!isOnline || isSyncing}
                          onClick={() => void retryOperation(op.operationId)}
                          className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1 px-3 py-1.5 bg-teal-600 text-white rounded hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Retry</span>
                        </button>
                      )}
                      {op.status !== 'conflict' && (
                        <button
                          type="button"
                          onClick={() => setDiscardTarget(op)}
                          className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1 px-3 py-1.5 text-slate-600 border border-slate-200 rounded hover:text-red-700 hover:border-red-200 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Discard</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {op.status === 'conflict' ? (
                    <div className="space-y-3 bg-red-50/40 border border-red-200 rounded-md p-3">
                      {op.errorMessage && (
                        <div className="text-[11px] text-red-800 font-medium flex items-center gap-1.5">
                          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                          <span>{op.errorMessage}</span>
                        </div>
                      )}

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="bg-white border border-slate-200 rounded p-3 space-y-1.5">
                          <div className="text-[11px] font-bold uppercase text-slate-500">
                            Server Version (Latest)
                          </div>
                          <div>
                            <span className="text-slate-500">Status:</span>{' '}
                            <span className="font-semibold capitalize">
                              {String(serverRec.status || '—').replace('_', ' ')}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500">Diagnosis:</span>{' '}
                            <span>{String(serverRec.diagnosis || '—')}</span>
                          </div>
                          <div>
                            <span className="text-slate-500">Notes:</span>{' '}
                            <span>{String(serverRec.completionNotes || '—')}</span>
                          </div>
                          <div>
                            <span className="text-slate-500">Labour Hours:</span>{' '}
                            <span className="font-mono">{String(serverRec.labourHours || '—')}</span>
                          </div>
                        </div>

                        <div className="bg-white border border-amber-200 rounded p-3 space-y-1.5">
                          <div className="text-[11px] font-bold uppercase text-amber-800">
                            Your Offline Draft
                          </div>
                          <div>
                            <span className="text-slate-500">Status:</span>{' '}
                            <span className="font-semibold capitalize">
                              {String(op.payload.status || '—').replace('_', ' ')}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500">Diagnosis:</span>{' '}
                            <span>{String(op.payload.diagnosis || '—')}</span>
                          </div>
                          <div>
                            <span className="text-slate-500">Notes:</span>{' '}
                            <span>{String(op.payload.completionNotes || '—')}</span>
                          </div>
                          <div>
                            <span className="text-slate-500">Labour Hours:</span>{' '}
                            <span className="font-mono">{String(op.payload.labourHours || '—')}</span>
                          </div>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">
                          Merged Notes (for "Merge Notes & Sync")
                        </label>
                        <textarea
                          rows={2}
                          value={defaultMergedNotes}
                          onChange={(e) =>
                            setMergeNotesByOp((prev) => ({
                              ...prev,
                              [op.operationId]: e.target.value,
                            }))
                          }
                          className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white text-xs"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void resolveConflict(op.operationId, 'keep_server')}
                          className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1 px-3 py-1.5 bg-white border border-slate-300 text-slate-800 rounded hover:bg-slate-50 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Keep Server</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void resolveConflict(op.operationId, 'apply_mine')}
                          className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1 px-3 py-1.5 bg-amber-600 text-white rounded hover:bg-amber-700 cursor-pointer"
                        >
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>Apply Mine Again</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void resolveConflict(op.operationId, 'merge_notes', {
                              ...op.payload,
                              diagnosis:
                                op.payload.diagnosis ||
                                (typeof serverRec.diagnosis === 'string'
                                  ? serverRec.diagnosis
                                  : undefined),
                              completionNotes: defaultMergedNotes,
                            })
                          }
                          className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1 px-3 py-1.5 bg-[#0F1E36] text-white rounded hover:bg-[#172b4d] cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Merge Notes & Sync</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="text-[11px] text-slate-600 font-mono bg-slate-50 p-2 rounded border border-slate-200 overflow-x-auto">
                        {JSON.stringify(op.payload)}
                      </div>
                      {op.errorMessage && (
                        <div className="text-[11px] text-red-700 font-medium">{op.errorMessage}</div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          {queue.filter((op) => (queueFilter === 'all' ? true : op.status === queueFilter))
            .length === 0 && (
            <div className="px-4 py-8 text-center text-xs text-slate-400">
              {queue.length === 0
                ? 'Offline sync queue is empty. All recorded changes are synchronised with the server.'
                : `No operations in the "${queueFilter}" state.`}
            </div>
          )}
        </div>
      </div>

      <ResponsiveModal
        open={Boolean(discardTarget)}
        onClose={() => setDiscardTarget(null)}
        title="Discard Offline Draft?"
        subtitle="This removes the queued action and any locally stored photo."
        maxWidthClass="sm:max-w-md"
      >
        <div className="p-4 sm:p-5 space-y-4 text-xs text-slate-600">
          <p>
            Are you sure you want to permanently discard queued{' '}
            <span className="font-semibold text-[#0F1E36] capitalize">
              {discardTarget?.operationType.replace(/_/g, ' ')}
            </span>{' '}
            (<span className="font-mono">{discardTarget?.operationId}</span>)? This cannot be undone.
          </p>
          <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setDiscardTarget(null)}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 border border-slate-300 rounded-md font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Keep Draft
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!discardTarget) return;
                await discardOperation(discardTarget.operationId);
                setDiscardTarget(null);
              }}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 bg-red-600 text-white rounded-md font-semibold hover:bg-red-700 cursor-pointer"
            >
              Discard Permanently
            </button>
          </div>
        </div>
      </ResponsiveModal>
    </div>
  );
};
