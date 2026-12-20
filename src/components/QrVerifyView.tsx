import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  CloudOff,
  QrCode,
  ScanBarcode,
  Search,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useOfflineSync } from '../context/OfflineSyncContext';
import { apiRequest } from '../lib/api';
import { useBarcodeScanner } from '../lib/useBarcodeScanner';
import {
  ASSET_CONDITIONS,
  ASSET_STATUSES,
  extractQrVerifyToken,
  getRoleLabel,
  hasPermission,
} from '../shared/asetra';
import { QrCameraScanner } from './QrCameraScanner';
import type { AssetRecord } from '../types/client';

interface VerificationResult {
  isOfflineCached?: boolean;
  verification: {
    asset: AssetRecord;
    organisationName: string;
    organisationCurrency: string;
    categoryName: string | null;
    branchName: string | null;
    buildingName: string | null;
    departmentName: string | null;
  };
  role: string;
}

interface QrVerifyViewProps {
  initialToken?: string | null;
  autoStartScanNonce?: number;
  onClearInitialToken?: () => void;
  onOpenAssetInOrg: (organisationId: number, assetId: number) => void;
  onReportFault?: (organisationId: number, assetId: number) => void;
  onOpenOfflineSync?: () => void;
}

export const QrVerifyView: React.FC<QrVerifyViewProps> = ({
  initialToken,
  autoStartScanNonce,
  onClearInitialToken,
  onOpenAssetInOrg,
  onReportFault,
  onOpenOfflineSync,
}) => {
  const { activeOrg, getToken } = useAuth();
  const { isOnline, bundle, enqueueAction } = useOfflineSync();
  const [query, setQuery] = useState(initialToken || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offlineDraftNotice, setOfflineDraftNotice] = useState<string | null>(null);
  const [result, setResult] = useState<VerificationResult | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [scannerGunEnabled, setScannerGunEnabled] = useState(true);
  const [queryInputEl, setQueryInputEl] = useState<HTMLInputElement | null>(null);

  const verifyCode = useCallback(
    async (rawInput: string) => {
      const cleaned = extractQrVerifyToken(rawInput);
      if (!cleaned) return;
      setOfflineDraftNotice(null);

      if (!isOnline) {
        const lower = cleaned.toLowerCase();
        const cachedMatch = (bundle?.assets ?? []).find(
          (row) =>
            row.asset.qrToken.toLowerCase() === lower ||
            row.asset.assetCode.toLowerCase() === lower
        );
        if (cachedMatch && bundle) {
          setError(null);
          setResult({
            isOfflineCached: true,
            verification: {
              asset: cachedMatch.asset,
              organisationName: bundle.organisationName,
              organisationCurrency: bundle.currency,
              categoryName: cachedMatch.categoryName,
              branchName: cachedMatch.branchName,
              buildingName: cachedMatch.buildingName,
              departmentName: cachedMatch.departmentName,
            },
            role: activeOrg?.role || 'staff_member',
          });
        } else {
          setResult(null);
          setError(
            'You are offline and this asset was not found in your cached IndexedDB register.'
          );
        }
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await apiRequest<VerificationResult>(
          `/api/assets/verify/${encodeURIComponent(cleaned)}`,
          { token }
        );
        setResult(res);
      } catch (err: any) {
        setResult(null);
        setError(err?.message || 'Verification failed.');
      } finally {
        setLoading(false);
      }
    },
    [activeOrg?.role, bundle, getToken, isOnline]
  );

  useEffect(() => {
    if (initialToken) {
      setQuery(initialToken);
      verifyCode(initialToken);
      onClearInitialToken?.();
    }
  }, [initialToken, verifyCode, onClearInitialToken]);

  useEffect(() => {
    if (autoStartScanNonce && autoStartScanNonce > 0) {
      setError(null);
      setCameraActive(true);
    }
  }, [autoStartScanNonce]);

  const handleHardwareScan = useCallback(
    (code: string) => {
      setCameraActive(false);
      setQuery(code);
      verifyCode(code);
    },
    [verifyCode]
  );

  const { lastScan, scanCount } = useBarcodeScanner({
    enabled: scannerGunEnabled && !cameraActive,
    onScan: handleHardwareScan,
    allowInInputElement: queryInputEl,
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    verifyCode(query);
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-xl font-bold text-[#0F1E36] tracking-tight">
          QR & Asset ID Verification
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Verify authorised asset records across your organisations using an Asset ID, QR token, or
          camera scan.
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-4 sm:p-6">
        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              ref={setQueryInputEl}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Enter Asset ID (e.g. AST-HQ-2026-0001) or QR Token / URL"
              className="w-full min-h-[44px] pl-9 pr-3 py-2.5 text-base sm:text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md whitespace-nowrap cursor-pointer"
          >
            {loading ? 'Verifying…' : 'Verify Asset'}
          </button>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setCameraActive((prev) => !prev);
            }}
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap cursor-pointer"
          >
            <Camera className="w-4 h-4" />
            <span>{cameraActive ? 'Stop Camera' : 'Scan QR'}</span>
          </button>
        </form>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <button
            type="button"
            onClick={() => setScannerGunEnabled((v) => !v)}
            className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1 rounded-md border font-medium cursor-pointer transition-colors ${
              scannerGunEnabled
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : 'bg-slate-50 border-slate-300 text-slate-600'
            }`}
          >
            <ScanBarcode className="w-3.5 h-3.5" />
            <span>
              {scannerGunEnabled ? 'Scanner Gun Ready (Continuous)' : 'Scanner Gun Paused'}
            </span>
          </button>
          {lastScan && (
            <span className="font-mono text-slate-500">
              Last scan #{scanCount}: <strong className="text-[#0F1E36]">{lastScan}</strong>
            </span>
          )}
        </div>

        {cameraActive && (
          <div className="mt-4 max-w-md">
            <QrCameraScanner
              onScan={(val) => {
                setCameraActive(false);
                setQuery(val);
                verifyCode(val);
              }}
              onClose={() => setCameraActive(false)}
              hint="Point camera at an ASETRA QR asset tag…"
            />
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-4 p-4 bg-red-50 border border-red-200 rounded-md flex items-start gap-2.5 text-sm text-red-800"
          >
            <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {offlineDraftNotice && (
        <div
          role="status"
          className="bg-amber-50 border border-amber-200 text-amber-900 rounded-md px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2"
        >
          <span>{offlineDraftNotice}</span>
          {onOpenOfflineSync && (
            <button
              type="button"
              onClick={onOpenOfflineSync}
              className="font-semibold underline cursor-pointer"
            >
              View Sync Queue
            </button>
          )}
        </div>
      )}

      {result && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
            <div className="flex items-start gap-3">
              {result.isOfflineCached ? (
                <CloudOff className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              )}
              <div>
                <div
                  className={`text-xs font-semibold ${
                    result.isOfflineCached ? 'text-amber-800' : 'text-emerald-700'
                  }`}
                >
                  {result.isOfflineCached
                    ? 'Offline Cache Match — Draft until synced'
                    : 'Authorised Verification Recorded'}
                </div>
                <h2 className="text-lg font-bold text-[#0F1E36] mt-0.5">
                  {result.verification.asset.name}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {result.verification.organisationName} · Your role: {getRoleLabel(result.role)}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {result.isOfflineCached &&
                (hasPermission(result.role, 'assets:verify') ||
                  hasPermission(result.role, 'audits:verify')) && (
                  <button
                    type="button"
                    onClick={async () => {
                      await enqueueAction({
                        operationType: 'qr_verification',
                        payload: {
                          assetId: result.verification.asset.id,
                          verificationOutcome: 'verified',
                          observedCondition: result.verification.asset.condition,
                          observedRoom: result.verification.asset.room,
                          findingsNotes: 'Quick offline QR scan match',
                          photoUrl: '',
                          verifiedDate: new Date().toISOString().slice(0, 10),
                        },
                      });
                      setOfflineDraftNotice(
                        `Draft — not official until synced: queued verification for ${result.verification.asset.assetCode}.`
                      );
                    }}
                    className="min-h-[44px] sm:min-h-0 flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md whitespace-nowrap cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Queue Verification Draft</span>
                  </button>
                )}
              {onReportFault && hasPermission(result.role, 'faults:create') && (
                <button
                  type="button"
                  onClick={() =>
                    onReportFault(
                      result.verification.asset.organisationId,
                      result.verification.asset.id
                    )
                  }
                  className="min-h-[44px] sm:min-h-0 flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-300 hover:bg-amber-100 rounded-md whitespace-nowrap cursor-pointer"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Report Fault</span>
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  onOpenAssetInOrg(
                    result.verification.asset.organisationId,
                    result.verification.asset.id
                  )
                }
                className="min-h-[44px] sm:min-h-0 flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F1E36] hover:bg-[#172b4d] rounded-md whitespace-nowrap cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>Open Full Record</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
            <div>
              <div className="text-xs text-slate-500">Asset ID</div>
              <div className="font-mono font-semibold text-[#0F1E36] mt-0.5">
                {result.verification.asset.assetCode}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Serial Number</div>
              <div className="font-mono text-slate-800 mt-0.5">
                {result.verification.asset.serialNumber || '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Category</div>
              <div className="font-medium text-slate-800 mt-0.5">
                {result.verification.categoryName || '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Status & Condition</div>
              <div className="font-medium text-slate-800 mt-0.5">
                {ASSET_STATUSES.find((s) => s.value === result.verification.asset.status)?.label ||
                  result.verification.asset.status}{' '}
                ·{' '}
                {ASSET_CONDITIONS.find((c) => c.value === result.verification.asset.condition)
                  ?.label || result.verification.asset.condition}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Location</div>
              <div className="font-medium text-slate-800 mt-0.5">
                {[
                  result.verification.branchName,
                  result.verification.buildingName,
                  result.verification.departmentName,
                  result.verification.asset.room,
                ]
                  .filter(Boolean)
                  .join(' / ') || 'Unassigned'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Custodian</div>
              <div className="font-medium text-slate-800 mt-0.5">
                {result.verification.asset.custodianName || 'Unassigned'}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
