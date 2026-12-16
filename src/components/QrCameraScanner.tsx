import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { AlertCircle, Camera, Flashlight, FlashlightOff, X } from 'lucide-react';

interface QrCameraScannerProps {
  onScan: (rawValue: string) => void;
  onClose?: () => void;
  onError?: (friendlyMessage: string) => void;
  hint?: string;
  className?: string;
}

function toFriendlyCameraError(err: unknown): string {
  const name = (err as { name?: string } | null)?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'Camera access was blocked. Allow camera permission in your browser settings, or enter the Asset ID, QR token, or URL manually.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No camera was detected on this device. Enter the Asset ID, QR token, or URL manually.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Your camera is currently busy in another app or browser tab. Close the other camera session or type the Asset ID manually.';
  }
  return 'Unable to start the camera on this browser. Enter the Asset ID, QR token, or verification URL manually.';
}

export const QrCameraScanner: React.FC<QrCameraScannerProps> = ({
  onScan,
  onClose,
  onError,
  hint = 'Point camera at an ASETRA QR asset tag…',
  className = '',
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const detectedRef = useRef(false);
  const onScanRef = useRef(onScan);
  const onErrorRef = useRef(onError);
  onScanRef.current = onScan;
  onErrorRef.current = onError;

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [engineLabel, setEngineLabel] = useState<'native' | 'fallback'>('native');

  const stopTracks = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    detectedRef.current = false;

    const start = async () => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        const msg =
          'Camera scanning requires HTTPS and browser camera support. Enter the Asset ID, QR token, or URL manually.';
        if (mounted) {
          setCameraError(msg);
          onErrorRef.current?.(msg);
        }
        return;
      }

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
      } catch (primaryErr: unknown) {
        const errName = (primaryErr as { name?: string } | null)?.name;
        if (errName === 'OverconstrainedError' || errName === 'ConstraintNotSatisfiedError') {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: false,
            });
          } catch (fallbackErr) {
            const msg = toFriendlyCameraError(fallbackErr);
            if (mounted) {
              setCameraError(msg);
              onErrorRef.current?.(msg);
            }
            return;
          }
        } else {
          const msg = toFriendlyCameraError(primaryErr);
          if (mounted) {
            setCameraError(msg);
            onErrorRef.current?.(msg);
          }
          return;
        }
      }

      if (!mounted) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }

      streamRef.current = stream;

      const videoTrack = stream.getVideoTracks()[0];
      try {
        const caps = videoTrack?.getCapabilities?.() as
          | (MediaTrackCapabilities & { torch?: boolean })
          | undefined;
        if (caps?.torch) {
          setTorchSupported(true);
        }
      } catch {
        setTorchSupported(false);
      }

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        try {
          await videoRef.current.play();
        } catch {
          // playsInline + autoPlay usually starts playback; ignore transient play promise warnings
        }
      }

      let nativeDetector: { detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>> } | null = null;
      if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
        try {
          const DetectorCtor = (window as unknown as {
            BarcodeDetector: new (opts?: { formats?: string[] }) => {
              detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
            };
          }).BarcodeDetector;
          nativeDetector = new DetectorCtor({ formats: ['qr_code'] });
          if (mounted) setEngineLabel('native');
        } catch {
          nativeDetector = null;
        }
      }
      if (!nativeDetector && mounted) {
        setEngineLabel('fallback');
      }

      if (!canvasRef.current) {
        canvasRef.current = document.createElement('canvas');
      }

      let lastScanMs = 0;
      let nativeFailures = 0;

      const scanFrame = async (timestamp: number) => {
        if (!mounted || !streamRef.current || detectedRef.current) return;
        const video = videoRef.current;

        if (video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0 && timestamp - lastScanMs >= 90) {
          lastScanMs = timestamp;

          if (nativeDetector && nativeFailures < 5) {
            try {
              const codes = await nativeDetector.detect(video);
              const val = codes.find((c) => c.rawValue && c.rawValue.trim())?.rawValue?.trim();
              if (val && !detectedRef.current) {
                detectedRef.current = true;
                stopTracks();
                onScanRef.current(val);
                return;
              }
            } catch {
              nativeFailures += 1;
              if (nativeFailures >= 5) {
                nativeDetector = null;
                if (mounted) setEngineLabel('fallback');
              }
            }
          }

          if (!nativeDetector) {
            try {
              const canvas = canvasRef.current!;
              const scale = Math.min(1, 640 / video.videoWidth);
              const width = Math.max(1, Math.floor(video.videoWidth * scale));
              const height = Math.max(1, Math.floor(video.videoHeight * scale));
              if (canvas.width !== width || canvas.height !== height) {
                canvas.width = width;
                canvas.height = height;
              }
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(video, 0, 0, width, height);
                const imageData = ctx.getImageData(0, 0, width, height);
                const decoded = jsQR(imageData.data, width, height, {
                  inversionAttempts: 'attemptBoth',
                });
                if (decoded?.data && decoded.data.trim() && !detectedRef.current) {
                  detectedRef.current = true;
                  stopTracks();
                  onScanRef.current(decoded.data.trim());
                  return;
                }
              }
            } catch {
              // ignore transient canvas read issues while camera warms up
            }
          }
        }

        if (mounted && streamRef.current && !detectedRef.current) {
          rafRef.current = requestAnimationFrame(scanFrame);
        }
      };

      rafRef.current = requestAnimationFrame(scanFrame);
    };

    start();

    return () => {
      mounted = false;
      stopTracks();
    };
  }, [stopTracks]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchEnabled;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchEnabled(next);
    } catch {
      setTorchSupported(false);
    }
  };

  if (cameraError) {
    return (
      <div className={`border border-amber-200 bg-amber-50 rounded-lg p-4 text-xs text-amber-900 space-y-2 ${className}`}>
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">Camera unavailable</div>
              <p className="mt-0.5 leading-relaxed">{cameraError}</p>
            </div>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close scanner"
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-amber-800 hover:bg-amber-100 rounded-md cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={`border border-slate-300 rounded-lg overflow-hidden bg-slate-950 ${className}`}>
      <div className="relative">
        <video
          ref={videoRef}
          className="w-full aspect-video object-cover bg-slate-950"
          muted
          playsInline
          autoPlay
        />

        {/* QR Framing Reticle */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <div className="w-44 h-44 sm:w-52 sm:h-52 border-2 border-teal-400/80 rounded-lg shadow-[0_0_0_9999px_rgba(15,30,54,0.35)]" />
        </div>

        {/* Camera Controls */}
        <div className="absolute top-2 right-2 flex items-center gap-2">
          {torchSupported && (
            <button
              type="button"
              onClick={toggleTorch}
              aria-label={torchEnabled ? 'Turn torch off' : 'Turn torch on'}
              className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md border cursor-pointer ${
                torchEnabled
                  ? 'bg-amber-400 text-slate-950 border-amber-300'
                  : 'bg-slate-900/85 text-white border-white/25 hover:bg-slate-800'
              }`}
            >
              {torchEnabled ? <FlashlightOff className="w-4 h-4" /> : <Flashlight className="w-4 h-4" />}
              <span className="hidden sm:inline">{torchEnabled ? 'Torch Off' : 'Torch'}</span>
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={() => {
                stopTracks();
                onClose();
              }}
              aria-label="Stop camera scanner"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold bg-slate-900/85 text-white border border-white/25 rounded-md hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span className="hidden sm:inline">Stop</span>
            </button>
          )}
        </div>
      </div>

      <div className="px-3 py-2 text-xs text-slate-200 bg-[#0F1E36] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Camera className="w-3.5 h-3.5 text-teal-400 shrink-0" />
          <span className="truncate">{hint}</span>
        </div>
        <span className="text-[10px] font-mono text-slate-400 shrink-0">
          {engineLabel === 'native' ? 'Native QR' : 'Camera JS'}
        </span>
      </div>
    </div>
  );
};
