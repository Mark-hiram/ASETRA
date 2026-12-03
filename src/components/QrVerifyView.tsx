import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Camera, CheckCircle2, QrCode, Search, XCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { ASSET_CONDITIONS, ASSET_STATUSES, getRoleLabel, hasPermission } from '../shared/asetra';
import type { AssetRecord } from '../types/client';

interface VerificationResult {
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
  onClearInitialToken?: () => void;
  onOpenAssetInOrg: (organisationId: number, assetId: number) => void;
  onReportFault?: (organisationId: number, assetId: number) => void;
  onOpenOfflineSync?: () => void;
}

export const QrVerifyView: React.FC<QrVerifyViewProps> = ({
  initialToken,
  onClearInitialToken,
  onOpenAssetInOrg,
  onReportFault,
  onOpenOfflineSync,
}) => {
  const { getToken } = useAuth();
  const [query, setQuery] = useState(initialToken || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VerificationResult | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraSupported] = useState(() => typeof window !== 'undefined' && 'BarcodeDetector' in window);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  const verifyCode = useCallback(
    async (rawInput: string) => {
      let cleaned = rawInput.trim();
      if (!cleaned) return;
      // Extract ?verify= token if a full URL was pasted or scanned
      try {
        if (cleaned.startsWith('http://') || cleaned.startsWith('https://')) {
          const parsed = new URL(cleaned);
          const v = parsed.searchParams.get('verify');
          if (v) cleaned = v;
        }
      } catch {
        // treat as literal token/code
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setResult(null);
        setError('You are currently offline. Use the Offline & Sync Center to verify against your locally cached register.');
        if (onOpenOfflineSync) {
          onOpenOfflineSync();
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
    [getToken, onOpenOfflineSync]
  );

  useEffect(() => {
    if (initialToken) {
      setQuery(initialToken);
      verifyCode(initialToken);
      onClearInitialToken?.();
    }
  }, [initialToken, verifyCode, onClearInitialToken]);

  const startCameraScan = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia || !('BarcodeDetector' in window)) {
      setError('In-browser QR camera detection is unavailable on this browser. Scan using your phone camera or enter the Asset ID.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      const BarcodeDetectorCtor = (window as any).BarcodeDetector;
      const detector = new BarcodeDetectorCtor({ formats: ['qr_code'] });

      const scanFrame = async () => {
        if (!streamRef.current || !videoRef.current) return;
        try {
          const barcodes = await detector.detect(videoRef.current);
          if (barcodes.length > 0 && barcodes[0].rawValue) {
            const val = barcodes[0].rawValue as string;
            stopCamera();
            setQuery(val);
            await verifyCode(val);
            return;
          }
        } catch {
          // continue scanning
        }
        if (streamRef.current) {
          requestAnimationFrame(scanFrame);
        }
      };

      requestAnimationFrame(scanFrame);
    } catch {
      stopCamera();
      setError('Camera permission was denied or no camera is attached.');
    }
  };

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

      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Enter Asset ID (e.g. AST-HQ-2026-0001) or QR Token / URL"
              className="w-full pl-9 pr-3 py-2.5 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="px-5 py-2.5 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md whitespace-nowrap cursor-pointer"
          >
            {loading ? 'Verifying…' : 'Verify Asset'}
          </button>
          {cameraSupported && (
            <button
              type="button"
              onClick={cameraActive ? stopCamera : startCameraScan}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              <span>{cameraActive ? 'Stop Camera' : 'Scan QR'}</span>
            </button>
          )}
        </form>

        {cameraActive && (
          <div className="mt-4 border border-slate-200 rounded-lg overflow-hidden bg-slate-950 max-w-md">
            <video ref={videoRef} className="w-full aspect-video object-cover" muted playsInline />
            <div className="px-3 py-2 text-xs text-slate-300 bg-[#0F1E36]">
              Point camera at an ASETRA QR asset tag…
            </div>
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

      {result && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-semibold text-emerald-700">
                  Authorised Verification Recorded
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
              {onReportFault && hasPermission(result.role, 'faults:create') && (
                <button
                  type="button"
                  onClick={() =>
                    onReportFault(
                      result.verification.asset.organisationId,
                      result.verification.asset.id
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-300 hover:bg-amber-100 rounded-md whitespace-nowrap cursor-pointer"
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
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F1E36] hover:bg-[#172b4d] rounded-md whitespace-nowrap cursor-pointer"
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
