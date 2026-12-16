import React, { useCallback, useEffect, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ClipboardCheck,
  QrCode,
  Search,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { MobileRecordCard } from './MobilePrimitives';
import { QrCameraScanner } from './QrCameraScanner';
import { PhotoCaptureField, PhotoEvidencePreview } from './PhotoCaptureField';
import {
  ASSET_CONDITIONS,
  VERIFICATION_OUTCOMES,
  extractQrVerifyToken,
  getTodayIsoDate,
  hasPermission,
} from '../shared/asetra';
import type {
  AssetListRow,
  AuditCampaignRow,
  Branch,
  Building,
  Department,
  PhysicalVerificationRow,
} from '../types/client';

interface PhysicalVerificationViewProps {
  prefillCampaignId?: number | null;
  prefillAssetId?: number | null;
  onPrefillHandled?: () => void;
}

function getOutcomeClass(outcome: string): string {
  switch (outcome) {
    case 'verified':
      return 'text-emerald-700';
    case 'missing':
    case 'unregistered':
      return 'text-red-700';
    default:
      return 'text-amber-700';
  }
}

export const PhysicalVerificationView: React.FC<PhysicalVerificationViewProps> = ({
  prefillCampaignId,
  prefillAssetId,
  onPrefillHandled,
}) => {
  const { activeOrg, getToken } = useAuth();
  const [history, setHistory] = useState<PhysicalVerificationRow[]>([]);
  const [assetsList, setAssetsList] = useState<AssetListRow[]>([]);
  const [campaigns, setCampaigns] = useState<AuditCampaignRow[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Scanner & Lookup state
  const [scanInput, setScanInput] = useState('');
  const [selectedAssetId, setSelectedAssetId] = useState<string>(
    prefillAssetId ? String(prefillAssetId) : ''
  );
  const [auditCampaignId, setAuditCampaignId] = useState<string>(
    prefillCampaignId ? String(prefillCampaignId) : ''
  );
  const [verificationMethod, setVerificationMethod] = useState<'qr_scan' | 'manual'>('qr_scan');
  const [verificationOutcome, setVerificationOutcome] = useState('verified');
  const [observedBranchId, setObservedBranchId] = useState('');
  const [observedBuildingId, setObservedBuildingId] = useState('');
  const [observedDepartmentId, setObservedDepartmentId] = useState('');
  const [observedRoom, setObservedRoom] = useState('');
  const [observedCustodianName, setObservedCustodianName] = useState('');
  const [observedCondition, setObservedCondition] = useState('good');
  const [unregisteredAssetLabel, setUnregisteredAssetLabel] = useState('');
  const [findingsNotes, setFindingsNotes] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [createFindingOnIssue, setCreateFindingOnIssue] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Camera Scanner
  const [cameraActive, setCameraActive] = useState(false);

  const orgId = activeOrg?.organisation.id;
  const canVerify = hasPermission(activeOrg?.role, 'audits:verify');

  const loadData = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const [verRes, assetsRes, campRes, structRes] = await Promise.all([
        apiRequest<{ verifications: PhysicalVerificationRow[] }>(
          '/api/accountability/verifications',
          { token, organisationId: orgId }
        ),
        apiRequest<{ assets: AssetListRow[] }>('/api/assets', { token, organisationId: orgId }),
        apiRequest<{ campaigns: AuditCampaignRow[] }>('/api/accountability/campaigns', {
          token,
          organisationId: orgId,
        }),
        apiRequest<{ branches: Branch[]; buildings: Building[]; departments: Department[] }>(
          '/api/structure',
          { token, organisationId: orgId }
        ),
      ]);

      setHistory(verRes.verifications);
      setAssetsList(assetsRes.assets);
      setCampaigns(
        campRes.campaigns.filter((c) => !['approved', 'closed'].includes(c.campaign.status))
      );
      setBranches(structRes.branches);
      setBuildings(structRes.buildings);
      setDepartments(structRes.departments);
    } catch (err: any) {
      setError(err?.message || 'Failed to load verification workspace.');
    } finally {
      setLoading(false);
    }
  }, [orgId, getToken]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (prefillCampaignId) {
      setAuditCampaignId(String(prefillCampaignId));
      onPrefillHandled?.();
    }
    if (prefillAssetId) {
      setSelectedAssetId(String(prefillAssetId));
      const matched = assetsList.find((a) => a.asset.id === prefillAssetId);
      if (matched) {
        setObservedBranchId(matched.asset.branchId ? String(matched.asset.branchId) : '');
        setObservedBuildingId(matched.asset.buildingId ? String(matched.asset.buildingId) : '');
        setObservedDepartmentId(
          matched.asset.departmentId ? String(matched.asset.departmentId) : ''
        );
        setObservedRoom(matched.asset.room || '');
        setObservedCustodianName(matched.asset.custodianName || '');
        setObservedCondition(matched.asset.condition || 'good');
      }
      onPrefillHandled?.();
    }
  }, [prefillCampaignId, prefillAssetId, assetsList, onPrefillHandled]);

  const matchScannedInput = useCallback(
    (raw: string) => {
      const cleaned = extractQrVerifyToken(raw);
      if (!cleaned) return;
      const upper = cleaned.toUpperCase();
      const matched = assetsList.find(
        (r) => r.asset.qrToken === cleaned || r.asset.assetCode.toUpperCase() === upper
      );
      if (matched) {
        setSelectedAssetId(String(matched.asset.id));
        setVerificationMethod('qr_scan');
        setObservedBranchId(matched.asset.branchId ? String(matched.asset.branchId) : '');
        setObservedBuildingId(matched.asset.buildingId ? String(matched.asset.buildingId) : '');
        setObservedDepartmentId(
          matched.asset.departmentId ? String(matched.asset.departmentId) : ''
        );
        setObservedRoom(matched.asset.room || '');
        setObservedCustodianName(matched.asset.custodianName || '');
        setObservedCondition(matched.asset.condition || 'good');
        setError(null);
      } else {
        setSelectedAssetId('');
        setError(`No registered asset matched "${cleaned}". You may record it as an Unregistered Asset.`);
      }
    },
    [assetsList]
  );

  const selectedAssetRow = assetsList.find((r) => String(r.asset.id) === selectedAssetId) || null;
  const filteredBuildings = observedBranchId
    ? buildings.filter((b) => String(b.branchId) === observedBranchId)
    : buildings;

  const handleRecordVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId) return;
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const token = await getToken();
      const res = await apiRequest<{
        verification: PhysicalVerificationRow['verification'];
        finding: { findingCode: string } | null;
      }>('/api/accountability/verifications', {
        method: 'POST',
        token,
        organisationId: orgId,
        body: {
          assetId:
            verificationOutcome === 'unregistered' && !selectedAssetId
              ? null
              : selectedAssetId
                ? Number(selectedAssetId)
                : null,
          qrOrAssetCode: scanInput.trim() || undefined,
          auditCampaignId: auditCampaignId ? Number(auditCampaignId) : null,
          verificationMethod,
          verificationOutcome,
          observedBranchId: observedBranchId ? Number(observedBranchId) : null,
          observedBuildingId: observedBuildingId ? Number(observedBuildingId) : null,
          observedDepartmentId: observedDepartmentId ? Number(observedDepartmentId) : null,
          observedRoom,
          observedCustodianName,
          observedCondition,
          unregisteredAssetLabel,
          findingsNotes,
          photoUrl,
          verifiedDate: getTodayIsoDate(),
          createFindingOnIssue,
        },
      });

      setSuccessMsg(
        `Recorded ${res.verification.verificationCode}${res.finding ? ` and logged audit finding ${res.finding.findingCode}` : ''}.`
      );
      setFindingsNotes('');
      setPhotoUrl('');
      setUnregisteredAssetLabel('');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to save verification.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[#0F1E36] tracking-tight">
          Physical Asset Verification & Field Inspection
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Scan QR tags or inspect assets on site, compare expected vs observed custody and locations, and log audit discrepancies.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2 text-xs text-red-800"
        >
          <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md flex items-start gap-2 text-xs text-emerald-800 font-medium">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{successMsg}</span>
        </div>
      )}

      {canVerify && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Scanner & Lookup Panel */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[#0F1E36] flex items-center gap-2">
              <QrCode className="w-4 h-4 text-teal-600" />
              <span>1. Identify Asset (QR Scan or Lookup)</span>
            </h2>

            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={scanInput}
                  onChange={(e) => setScanInput(e.target.value)}
                  placeholder="Asset ID or QR token…"
                  className="w-full min-h-[44px] sm:min-h-0 pl-9 pr-3 py-2 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>
              <button
                type="button"
                onClick={() => matchScannedInput(scanInput)}
                className="min-h-[44px] sm:min-h-0 px-3 py-2 text-xs font-semibold text-white bg-[#0F1E36] hover:bg-[#172b4d] rounded-md cursor-pointer"
              >
                Lookup
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setCameraActive((prev) => !prev);
                }}
                className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{cameraActive ? 'Stop' : 'Scan QR'}</span>
              </button>
            </div>

            {cameraActive && (
              <QrCameraScanner
                onScan={(val) => {
                  setCameraActive(false);
                  setScanInput(val);
                  matchScannedInput(val);
                }}
                onClose={() => setCameraActive(false)}
                hint="Point camera at the asset QR label…"
              />
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Or Select Registered Asset
              </label>
              <select
                value={selectedAssetId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedAssetId(id);
                  setVerificationMethod('manual');
                  const matched = assetsList.find((r) => String(r.asset.id) === id);
                  if (matched) {
                    setObservedBranchId(matched.asset.branchId ? String(matched.asset.branchId) : '');
                    setObservedBuildingId(
                      matched.asset.buildingId ? String(matched.asset.buildingId) : ''
                    );
                    setObservedDepartmentId(
                      matched.asset.departmentId ? String(matched.asset.departmentId) : ''
                    );
                    setObservedRoom(matched.asset.room || '');
                    setObservedCustodianName(matched.asset.custodianName || '');
                    setObservedCondition(matched.asset.condition || 'good');
                  }
                }}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
              >
                <option value="">None / Unregistered Asset</option>
                {assetsList.map((r) => (
                  <option key={r.asset.id} value={r.asset.id}>
                    {r.asset.assetCode} — {r.asset.name}
                  </option>
                ))}
              </select>
            </div>

            {selectedAssetRow && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-2 text-xs">
                <div className="font-mono font-bold text-[#0F1E36]">
                  Expected Baseline · {selectedAssetRow.asset.assetCode}
                </div>
                <div>
                  <span className="text-slate-500">Expected Location:</span>{' '}
                  <span className="font-medium text-slate-900">
                    {[
                      selectedAssetRow.branchName,
                      selectedAssetRow.buildingName,
                      selectedAssetRow.departmentName,
                      selectedAssetRow.asset.room && `Room ${selectedAssetRow.asset.room}`,
                    ]
                      .filter(Boolean)
                      .join(' / ') || 'Unassigned'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Expected Custodian:</span>{' '}
                  <span className="font-medium text-slate-900">
                    {selectedAssetRow.asset.custodianName || 'Unassigned'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Condition / Status:</span>{' '}
                  <span className="capitalize font-medium text-slate-900">
                    {selectedAssetRow.asset.condition} · {selectedAssetRow.asset.status}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Inspection Form */}
          <form
            onSubmit={handleRecordVerification}
            className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <h2 className="text-sm font-semibold text-[#0F1E36] flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-teal-600" />
              <span>2. Observed Inspection & Outcome</span>
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Verification Outcome *
                </label>
                <select
                  value={verificationOutcome}
                  onChange={(e) => setVerificationOutcome(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                >
                  {VERIFICATION_OUTCOMES.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Link to Audit Campaign (Optional)
                </label>
                <select
                  value={auditCampaignId}
                  onChange={(e) => setAuditCampaignId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                >
                  <option value="">Standalone spot verification…</option>
                  {campaigns.map((c) => (
                    <option key={c.campaign.id} value={c.campaign.id}>
                      {c.campaign.campaignCode} — {c.campaign.title}
                    </option>
                  ))}
                </select>
              </div>

              {verificationOutcome === 'unregistered' && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Unregistered Asset Description *
                  </label>
                  <input
                    type="text"
                    required
                    value={unregisteredAssetLabel}
                    onChange={(e) => setUnregisteredAssetLabel(e.target.value)}
                    placeholder="e.g. Unlabelled HP LaserJet Printer found in Finance Corridor"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Observed Branch
                </label>
                <select
                  value={observedBranchId}
                  onChange={(e) => {
                    setObservedBranchId(e.target.value);
                    setObservedBuildingId('');
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                >
                  <option value="">Not specified</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Observed Building
                </label>
                <select
                  value={observedBuildingId}
                  onChange={(e) => setObservedBuildingId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                >
                  <option value="">Not specified</option>
                  {filteredBuildings.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Observed Department
                </label>
                <select
                  value={observedDepartmentId}
                  onChange={(e) => setObservedDepartmentId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                >
                  <option value="">Not specified</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Observed Room
                </label>
                <input
                  type="text"
                  value={observedRoom}
                  onChange={(e) => setObservedRoom(e.target.value)}
                  placeholder="Room or bay"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Observed Custodian
                </label>
                <input
                  type="text"
                  value={observedCustodianName}
                  onChange={(e) => setObservedCustodianName(e.target.value)}
                  placeholder="Custodian physically holding asset"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Observed Condition
                </label>
                <select
                  value={observedCondition}
                  onChange={(e) => setObservedCondition(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                >
                  {ASSET_CONDITIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <PhotoCaptureField
                  label="Evidence Photo (Optional)"
                  value={photoUrl}
                  onChange={setPhotoUrl}
                  hint="Capture a photo with your phone camera or choose an image file."
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Field Notes & Observations
                </label>
                <textarea
                  rows={2}
                  value={findingsNotes}
                  onChange={(e) => setFindingsNotes(e.target.value)}
                  placeholder="Record tag readability, discrepancy details, or physical state…"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              {verificationOutcome !== 'verified' && (
                <label className="sm:col-span-2 flex items-center gap-2 text-xs font-medium text-amber-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={createFindingOnIssue}
                    onChange={(e) => setCreateFindingOnIssue(e.target.checked)}
                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                  />
                  <span>Automatically open an Audit Finding for corrective follow-up</span>
                </label>
              )}
            </div>

            <div className="sticky bottom-0 bg-white pt-3 border-t border-slate-200 flex justify-end pb-safe">
              <button
                type="submit"
                disabled={submitting}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-5 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md cursor-pointer"
              >
                {submitting ? 'Saving Verification…' : 'Record Physical Verification'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Verification History Log */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#0F1E36]">Verification Log</h2>
          <span className="text-xs font-mono text-slate-500">{history.length} inspections</span>
        </div>

        {loading ? (
          <div className="p-6 space-y-2">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-9 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : history.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No physical verifications logged yet.
          </div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-200">
              {history.map((row) => {
                const v = row.verification;
                return (
                  <MobileRecordCard
                    key={v.id}
                    code={`${v.verificationCode} · ${v.verifiedDate}`}
                    title={row.assetCode || 'Unregistered'}
                    subtitle={row.assetName || v.unregisteredAssetLabel}
                    badge={
                      <span
                        className={`text-xs font-semibold capitalize ${getOutcomeClass(
                          v.verificationOutcome
                        )}`}
                      >
                        {VERIFICATION_OUTCOMES.find((o) => o.value === v.verificationOutcome)
                          ?.label ?? v.verificationOutcome}
                      </span>
                    }
                    summaryFields={[
                      { label: 'Observed Location', value: v.observedLocationSummary || 'Unassigned' },
                      { label: 'Custodian', value: v.observedCustodianName || 'Unassigned' },
                    ]}
                    detailFields={[
                      { label: 'Inspector', value: v.verifiedByName },
                      { label: 'Campaign', value: row.campaignCode || 'Spot check' },
                      { label: 'Notes', value: v.findingsNotes || '—' },
                      ...(v.photoUrl
                        ? [
                            {
                              label: 'Photo',
                              value: <PhotoEvidencePreview photoUrl={v.photoUrl} label="Inspection Photo" />,
                            },
                          ]
                        : []),
                    ]}
                  />
                );
              })}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4 whitespace-nowrap">Code / Date</th>
                    <th className="py-2.5 px-4">Asset</th>
                    <th className="py-2.5 px-4">Outcome</th>
                    <th className="py-2.5 px-4">Observed Location & Custodian</th>
                    <th className="py-2.5 px-4">Campaign / Inspector</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {history.map((row) => {
                    const v = row.verification;
                    return (
                      <tr key={v.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-mono whitespace-nowrap">
                          <div className="font-semibold text-[#0F1E36]">{v.verificationCode}</div>
                          <div className="text-[11px] text-slate-500">{v.verifiedDate}</div>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-mono font-medium text-teal-800">
                            {row.assetCode || 'Unregistered'}
                          </div>
                          <div className="text-slate-700 truncate max-w-[180px]">
                            {row.assetName || v.unregisteredAssetLabel}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span className={`font-semibold capitalize ${getOutcomeClass(v.verificationOutcome)}`}>
                            {VERIFICATION_OUTCOMES.find((o) => o.value === v.verificationOutcome)
                              ?.label ?? v.verificationOutcome}
                          </span>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="text-slate-800 truncate max-w-[240px]">
                            {v.observedLocationSummary || 'Unassigned'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Custodian: {v.observedCustodianName || 'Unassigned'}
                          </div>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-800">{v.verifiedByName}</div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {row.campaignCode ? `${row.campaignCode}` : 'Spot check'}
                          </div>
                          {v.photoUrl && (
                            <div className="mt-1.5">
                              <PhotoEvidencePreview photoUrl={v.photoUrl} label="Photo" />
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
