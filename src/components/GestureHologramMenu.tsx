import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  Camera,
  Hand,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { ActiveRoute } from '../lib/navigation';
import {
  DEFAULT_HOLD_TO_CONFIRM_MS,
  HAND_CONNECTIONS,
  HAND_LANDMARK_INDICES,
  LowPassPointFilter,
  advanceDwellConfirmState,
  clamp01,
  createInitialDwellState,
  evaluatePinchState,
  findHoveredMenuItemId,
  toFriendlyGestureCameraError,
} from '../lib/gestureMenu';
import type { GestureMenuItem, Point2D } from '../lib/gestureMenu';
import { IctBackground } from './IctBackground';

interface GestureHologramMenuProps {
  isOpen: boolean;
  items: GestureMenuItem[];
  activeRoute: ActiveRoute;
  smoothingAlpha: number;
  isAuthenticated: boolean;
  onSelectRoute: (route: ActiveRoute) => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

interface CursorVisualState {
  visible: boolean;
  x: number;
  y: number;
  isPinching: boolean;
  progress: number;
}

function getCoverTransform(
  videoWidth: number,
  videoHeight: number,
  containerWidth: number,
  containerHeight: number
) {
  const safeVw = Math.max(1, videoWidth);
  const safeVh = Math.max(1, videoHeight);
  const safeCw = Math.max(1, containerWidth);
  const safeCh = Math.max(1, containerHeight);
  const scale = Math.max(safeCw / safeVw, safeCh / safeVh);
  const renderedWidth = safeVw * scale;
  const renderedHeight = safeVh * scale;
  const offsetX = (safeCw - renderedWidth) / 2;
  const offsetY = (safeCh - renderedHeight) / 2;
  return { renderedWidth, renderedHeight, offsetX, offsetY };
}

export const GestureHologramMenu: React.FC<GestureHologramMenuProps> = ({
  isOpen,
  items,
  activeRoute,
  smoothingAlpha,
  isAuthenticated,
  onSelectRoute,
  onOpenSettings,
  onClose,
}) => {
  const prefersReducedMotion = useReducedMotion();

  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const landmarkerRef = useRef<{
    detectForVideo: (
      video: HTMLVideoElement,
      timestampMs: number
    ) => { landmarks?: Point2D[][] };
    close?: () => void;
  } | null>(null);

  const buttonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const filterRef = useRef<LowPassPointFilter>(new LowPassPointFilter(smoothingAlpha));
  const dwellRef = useRef(createInitialDwellState());
  const wasPinchingRef = useRef(false);
  const actionTriggeredRef = useRef(false);

  const itemsRef = useRef(items);
  itemsRef.current = items;
  const onSelectRouteRef = useRef(onSelectRoute);
  onSelectRouteRef.current = onSelectRoute;
  const onOpenSettingsRef = useRef(onOpenSettings);
  onOpenSettingsRef.current = onOpenSettings;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    filterRef.current.setAlpha(smoothingAlpha);
  }, [smoothingAlpha]);

  const [streamActive, setStreamActive] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [handDetected, setHandDetected] = useState(false);
  const [hoveredItemId, setHoveredItemId] = useState<string | null>(null);
  const [mouseHoveredId, setMouseHoveredId] = useState<string | null>(null);
  const [cursorVisual, setCursorVisual] = useState<CursorVisualState>({
    visible: false,
    x: 0,
    y: 0,
    isPinching: false,
    progress: 0,
  });

  const stopResources = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore track stop failures
        }
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      try {
        videoRef.current.pause();
      } catch {
        // ignore
      }
      videoRef.current.srcObject = null;
    }
    if (landmarkerRef.current) {
      try {
        landmarkerRef.current.close?.();
      } catch {
        // ignore landmarker close failures
      }
      landmarkerRef.current = null;
    }
    setStreamActive(false);
    setHandDetected(false);
    setHoveredItemId(null);
    wasPinchingRef.current = false;
    dwellRef.current = createInitialDwellState();
    filterRef.current.reset();
    setCursorVisual({
      visible: false,
      x: 0,
      y: 0,
      isPinching: false,
      progress: 0,
    });
  }, []);

  const triggerItemAction = useCallback(
    (item: GestureMenuItem) => {
      if (actionTriggeredRef.current) return;
      actionTriggeredRef.current = true;
      stopResources();
      if (item.kind === 'exit') {
        onCloseRef.current();
        return;
      }
      if (item.kind === 'settings') {
        onOpenSettingsRef.current();
        return;
      }
      if (item.kind === 'route') {
        onSelectRouteRef.current(item.route);
      }
    },
    [stopResources]
  );

  // Immediately tear down if user signs out
  useEffect(() => {
    if (!isAuthenticated && isOpen) {
      stopResources();
      onCloseRef.current();
    }
  }, [isAuthenticated, isOpen, stopResources]);

  // Keyboard shortcuts: Esc or Q closes immediately
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'q' || event.key === 'Q') {
        event.preventDefault();
        stopResources();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, stopResources]);

  // Stop camera immediately if tab becomes hidden
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        stopResources();
        onCloseRef.current();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [isOpen, stopResources]);

  // Camera + MediaPipe HandLandmarker lifecycle
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    if (!isOpen || !isAuthenticated) {
      stopResources();
      return;
    }

    let cancelled = false;
    actionTriggeredRef.current = false;
    setCameraError(null);
    setInitializing(true);

    const startSession = async () => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        if (!cancelled) {
          setCameraError(
            'Browser camera access is unavailable here. Use the standard menu to navigate ASETRA.'
          );
          setInitializing(false);
        }
        return;
      }

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'user' },
            width: { ideal: 960 },
            height: { ideal: 540 },
            frameRate: { ideal: 30 },
          },
          audio: false,
        });
      } catch (primaryErr: unknown) {
        const errName = (primaryErr as { name?: string } | null)?.name;
        if (errName === 'OverconstrainedError' || errName === 'ConstraintNotSatisfiedError') {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: 'user' },
              audio: false,
            });
          } catch {
            try {
              stream = await navigator.mediaDevices.getUserMedia({
                video: true,
                audio: false,
              });
            } catch (fallbackErr) {
              if (!cancelled) {
                setCameraError(toFriendlyGestureCameraError(fallbackErr));
                setInitializing(false);
              }
              return;
            }
          }
        } else {
          if (!cancelled) {
            setCameraError(toFriendlyGestureCameraError(primaryErr));
            setInitializing(false);
          }
          return;
        }
      }

      if (cancelled) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }

      streamRef.current = stream;
      setStreamActive(true);

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        try {
          await videoRef.current.play();
        } catch {
          // autoPlay + playsInline starts playback cleanly
        }
      }

      try {
        const visionModule = await import('@mediapipe/tasks-vision');
        if (cancelled) {
          stopResources();
          return;
        }
        const vision = await visionModule.FilesetResolver.forVisionTasks('/mediapipe/wasm');
        if (cancelled) {
          stopResources();
          return;
        }

        let landmarker: {
          detectForVideo: (
            video: HTMLVideoElement,
            timestampMs: number
          ) => { landmarks?: Point2D[][] };
          close?: () => void;
        };

        try {
          landmarker = await visionModule.HandLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: '/mediapipe/hand_landmarker.task',
              delegate: 'GPU',
            },
            runningMode: 'VIDEO',
            numHands: 1,
            minHandDetectionConfidence: 0.55,
            minHandPresenceConfidence: 0.55,
            minTrackingConfidence: 0.5,
          });
        } catch {
          landmarker = await visionModule.HandLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: '/mediapipe/hand_landmarker.task',
              delegate: 'CPU',
            },
            runningMode: 'VIDEO',
            numHands: 1,
            minHandDetectionConfidence: 0.55,
            minHandPresenceConfidence: 0.55,
            minTrackingConfidence: 0.5,
          });
        }

        if (cancelled) {
          landmarker.close?.();
          stopResources();
          return;
        }

        landmarkerRef.current = landmarker;
        setInitializing(false);
      } catch {
        if (!cancelled) {
          stopResources();
          setCameraError(
            'Unable to load browser hand-tracking engine. Your camera has been turned off—please use the standard navigation menu.'
          );
          setInitializing(false);
        }
        return;
      }

      let lastVideoTime = -1;
      let lastDetectorTimestampMs = 0;
      let rollingInferenceMs = 0;
      let inferenceSamples = 0;
      let downgradedResolution = false;

      const tick = (frameTimeMs: number) => {
        if (cancelled || !streamRef.current || actionTriggeredRef.current) return;

        const video = videoRef.current;
        const canvas = canvasRef.current;
        const stage = stageRef.current;
        const detector = landmarkerRef.current;

        if (
          video &&
          canvas &&
          stage &&
          detector &&
          video.readyState >= 2 &&
          video.videoWidth > 0 &&
          video.videoHeight > 0
        ) {
          const rect = stage.getBoundingClientRect();
          const stageW = Math.max(1, Math.round(rect.width));
          const stageH = Math.max(1, Math.round(rect.height));

          if (canvas.width !== stageW || canvas.height !== stageH) {
            canvas.width = stageW;
            canvas.height = stageH;
          }

          if (video.currentTime !== lastVideoTime) {
            lastVideoTime = video.currentTime;
            const t0 = performance.now();
            const detectorTs = Math.max(lastDetectorTimestampMs + 1, Math.round(t0));
            lastDetectorTimestampMs = detectorTs;
            const result = detector.detectForVideo(video, detectorTs);
            const dt = performance.now() - t0;

            rollingInferenceMs += dt;
            inferenceSamples += 1;
            if (!downgradedResolution && inferenceSamples >= 18) {
              const avgMs = rollingInferenceMs / inferenceSamples;
              if (avgMs > 42) {
                downgradedResolution = true;
                const videoTrack = streamRef.current.getVideoTracks()[0];
                if (videoTrack) {
                  void videoTrack
                    .applyConstraints({
                      width: { ideal: 640 },
                      height: { ideal: 360 },
                      frameRate: { ideal: 30 },
                    })
                    .catch(() => {
                      // ignore unsupported dynamic constraint updates
                    });
                }
              }
              rollingInferenceMs = 0;
              inferenceSamples = 0;
            }

            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.clearRect(0, 0, stageW, stageH);
            }

            const hand = result.landmarks?.[0];
            if (hand && hand.length >= 21) {
              setHandDetected(true);

              if (ctx) {
                const cover = getCoverTransform(
                  video.videoWidth,
                  video.videoHeight,
                  stageW,
                  stageH
                );
                const toStagePoint = (pt: Point2D) => ({
                  x: cover.offsetX + (1 - pt.x) * cover.renderedWidth,
                  y: cover.offsetY + pt.y * cover.renderedHeight,
                });

                ctx.save();
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
                ctx.strokeStyle = 'rgba(45, 212, 191, 0.85)';
                ctx.lineWidth = 2.5;
                for (const [aIdx, bIdx] of HAND_CONNECTIONS) {
                  const a = toStagePoint(hand[aIdx]);
                  const b = toStagePoint(hand[bIdx]);
                  ctx.beginPath();
                  ctx.moveTo(a.x, a.y);
                  ctx.lineTo(b.x, b.y);
                  ctx.stroke();
                }

                for (let idx = 0; idx < hand.length; idx += 1) {
                  const pt = toStagePoint(hand[idx]);
                  const isIndexOrThumb =
                    idx === HAND_LANDMARK_INDICES.INDEX_TIP ||
                    idx === HAND_LANDMARK_INDICES.THUMB_TIP;
                  ctx.beginPath();
                  ctx.arc(pt.x, pt.y, isIndexOrThumb ? 5 : 3.2, 0, Math.PI * 2);
                  ctx.fillStyle = isIndexOrThumb ? '#34d399' : '#e2e8f0';
                  ctx.fill();
                  ctx.strokeStyle = '#081221';
                  ctx.lineWidth = 1;
                  ctx.stroke();
                }
                ctx.restore();
              }

              // Map index fingertip with slight ergonomic edge margin so all menu items
              // are reachable comfortably without pushing hand outside webcam view.
              const rawIndex = hand[HAND_LANDMARK_INDICES.INDEX_TIP];
              const mirroredX = clamp01((1 - rawIndex.x - 0.08) / 0.84);
              const comfortableY = clamp01((rawIndex.y - 0.08) / 0.84);
              const smoothed = filterRef.current.update({
                x: mirroredX,
                y: comfortableY,
              });
              const cursorX = smoothed.x * stageW;
              const cursorY = smoothed.y * stageH;

              const pinch = evaluatePinchState(hand, {
                wasPinching: wasPinchingRef.current,
              });
              wasPinchingRef.current = pinch.isPinching;

              const rects = itemsRef.current
                .map((item) => {
                  const btn = buttonRefs.current.get(item.id);
                  if (!btn) return null;
                  const bRect = btn.getBoundingClientRect();
                  return {
                    id: item.id,
                    left: bRect.left - rect.left,
                    top: bRect.top - rect.top,
                    right: bRect.right - rect.left,
                    bottom: bRect.bottom - rect.top,
                  };
                })
                .filter((r): r is NonNullable<typeof r> => r !== null);

              const nextHoveredId = findHoveredMenuItemId(cursorX, cursorY, rects);
              setHoveredItemId(nextHoveredId);

              const nextDwell = advanceDwellConfirmState(dwellRef.current, {
                hoveredId: nextHoveredId,
                isPinching: pinch.isPinching,
                nowMs: frameTimeMs,
                holdDurationMs: DEFAULT_HOLD_TO_CONFIRM_MS,
              });
              dwellRef.current = nextDwell;

              setCursorVisual({
                visible: true,
                x: cursorX,
                y: cursorY,
                isPinching: pinch.isPinching,
                progress: nextDwell.progress,
              });

              if (nextDwell.confirmedId) {
                const chosen = itemsRef.current.find((it) => it.id === nextDwell.confirmedId);
                if (chosen) {
                  triggerItemAction(chosen);
                  return;
                }
              }
            } else {
              setHandDetected(false);
              setHoveredItemId(null);
              wasPinchingRef.current = false;
              dwellRef.current = createInitialDwellState();
              filterRef.current.reset();
              setCursorVisual((prev) =>
                prev.visible
                  ? { visible: false, x: 0, y: 0, isPinching: false, progress: 0 }
                  : prev
              );
            }
          }
        }

        if (!cancelled && streamRef.current && !actionTriggeredRef.current) {
          rafRef.current = requestAnimationFrame(tick);
        }
      };

      rafRef.current = requestAnimationFrame(tick);
    };

    void startSession();

    return () => {
      cancelled = true;
      stopResources();
    };
  }, [isOpen, isAuthenticated, retryNonce, stopResources, triggerItemAction]);

  const effectiveHoveredId = hoveredItemId ?? mouseHoveredId;

  const activeSelectionItem = useMemo(
    () => items.find((it) => it.id === effectiveHoveredId) ?? null,
    [items, effectiveHoveredId]
  );

  if (!isOpen) return null;

  const statusText = activeSelectionItem
    ? `SELECTED: ${activeSelectionItem.label.toUpperCase()}`
    : handDetected
    ? 'HAND DETECTED — POINT AT A SECTION & PINCH'
    : 'SHOW YOUR HAND';

  const ringRadius = 22;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - cursorVisual.progress);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ASETRA Gesture Hologram Menu"
      className="fixed inset-0 z-50 bg-[#081221] text-white flex flex-col overflow-hidden select-none no-print"
    >
      {/* Existing ASETRA ICT circuit backdrop */}
      <IctBackground variant="hero" tone="dark" />

      {/* Top Holographic Status Bar */}
      <header className="relative z-20 px-4 sm:px-6 py-3 pt-safe border-b border-teal-500/25 bg-[#081221]/90 backdrop-blur-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-md border border-teal-400/40 bg-[#0C182B] flex items-center justify-center shrink-0">
            <Hand className="w-4 h-4 text-teal-300" />
          </div>
          <div className="min-w-0">
            <div
              aria-live="polite"
              className="text-sm sm:text-base font-bold font-display tracking-wide text-white truncate"
            >
              {statusText}
            </div>
            <div className="text-[11px] text-slate-300 flex items-center gap-2 truncate">
              <ShieldCheck className="w-3.5 h-3.5 text-teal-400 shrink-0" />
              <span>On-device tracking only · Hover &amp; hold pinch to open</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {streamActive && (
            <div
              role="status"
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md border border-emerald-400/50 bg-[#0C182B] text-xs font-semibold text-emerald-200"
            >
              <span
                aria-hidden="true"
                className={`w-2.5 h-2.5 rounded-full bg-emerald-400 ${
                  prefersReducedMotion ? '' : 'animate-pulse'
                }`}
              />
              <Camera className="w-3.5 h-3.5 text-emerald-300" />
              <span>Camera On</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              stopResources();
              onOpenSettings();
            }}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md border border-slate-600 bg-[#0C182B] text-slate-100 hover:bg-slate-800 hover:border-teal-400 cursor-pointer"
          >
            <Settings className="w-4 h-4 text-teal-300" />
            <span className="hidden sm:inline">Settings</span>
          </button>

          <button
            type="button"
            onClick={() => {
              stopResources();
              onClose();
            }}
            aria-label="Close gesture menu"
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md border border-teal-400/50 bg-[#0F1E36] text-white hover:bg-teal-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
            <span>Close (Esc)</span>
          </button>
        </div>
      </header>

      {/* Main Mirrored Camera + Hologram Stage */}
      <div ref={stageRef} className="relative z-10 flex-1 min-h-0 overflow-hidden">
        {/* Live Mirrored Webcam Feed */}
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className="absolute inset-0 w-full h-full object-cover -scale-x-100 opacity-75"
        />

        {/* Holographic Navy/Teal Tint Scrim for WCAG AA Contrast */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#081221]/55 via-[#081221]/45 to-[#081221]/85 pointer-events-none"
        />

        {/* Hand Landmarks & Bone Connections Canvas */}
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="absolute inset-0 w-full h-full pointer-events-none"
        />

        {/* Center Loading or Error Fallback */}
        {initializing && !cameraError && (
          <div className="absolute inset-0 z-20 flex items-center justify-center p-6 pointer-events-none">
            <div className="max-w-sm w-full rounded-lg border border-teal-500/40 bg-[#0C182B]/95 p-5 text-center space-y-2 shadow-xl">
              <div className="text-sm font-bold font-display text-white">
                Starting Camera &amp; Hand Tracking…
              </div>
              <p className="text-xs text-slate-300">
                Loading local MediaPipe model inside your browser. No video is recorded or transmitted.
              </p>
            </div>
          </div>
        )}

        {cameraError && (
          <div className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-[#081221]/90">
            <div className="max-w-md w-full rounded-lg border border-amber-400/50 bg-[#0C182B] p-6 space-y-4 shadow-2xl">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h2 className="text-base font-bold font-display text-white">
                    Camera Unavailable
                  </h2>
                  <p className="text-xs text-slate-200 leading-relaxed">{cameraError}</p>
                </div>
              </div>
              <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-700">
                <button
                  type="button"
                  onClick={() => setRetryNonce((n) => n + 1)}
                  className="min-h-[44px] px-4 py-2 text-xs font-semibold rounded-md border border-slate-500 text-slate-100 hover:bg-slate-800 cursor-pointer"
                >
                  Retry Camera
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopResources();
                    onClose();
                  }}
                  className="min-h-[44px] px-4 py-2 text-xs font-semibold rounded-md bg-teal-600 hover:bg-teal-700 text-white cursor-pointer"
                >
                  Use Standard Menu
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Vertical Holographic Navigation Rail */}
        <nav
          aria-label="Hologram navigation menu"
          className="relative z-20 h-full flex items-center justify-end p-4 sm:p-6 lg:p-8"
        >
          <div className="w-full max-w-[300px] sm:max-w-[330px] max-h-full overflow-y-auto flex flex-col gap-2 pr-1">
            {items.map((item) => {
              const isHovered = effectiveHoveredId === item.id;
              const isCurrentRoute = item.kind === 'route' && item.route === activeRoute;
              const itemProgress =
                hoveredItemId === item.id && cursorVisual.isPinching ? cursorVisual.progress : 0;

              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    if (el) {
                      buttonRefs.current.set(item.id, el);
                    } else {
                      buttonRefs.current.delete(item.id);
                    }
                  }}
                  type="button"
                  onMouseEnter={() => setMouseHoveredId(item.id)}
                  onMouseLeave={() =>
                    setMouseHoveredId((prev) => (prev === item.id ? null : prev))
                  }
                  onClick={() => triggerItemAction(item)}
                  className={`relative w-full min-h-[54px] px-4 py-2.5 rounded-lg border-2 text-left transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                    isHovered
                      ? 'border-emerald-400 bg-emerald-950/85 ring-2 ring-emerald-400/60 shadow-[0_0_24px_rgba(52,211,153,0.28)]'
                      : isCurrentRoute
                      ? 'border-teal-400/75 bg-[#0F2740]/90'
                      : 'border-teal-500/35 bg-[#0B172B]/90 hover:border-emerald-400'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm sm:text-base font-bold font-display text-white truncate">
                        {item.label}
                      </span>
                      {isCurrentRoute && (
                        <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-teal-500/25 text-teal-200 border border-teal-400/40 shrink-0">
                          Current
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-300 truncate">{item.description}</div>
                  </div>

                  {itemProgress > 0 && (
                    <span className="text-[11px] font-mono font-bold text-emerald-300 shrink-0">
                      {Math.round(itemProgress * 100)}%
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>

        {/* Glowing Index Fingertip Cursor + Hold-to-Confirm Progress Ring */}
        {cursorVisual.visible && !cameraError && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-1/2"
            style={{
              left: `${cursorVisual.x}px`,
              top: `${cursorVisual.y}px`,
            }}
          >
            <svg width="56" height="56" viewBox="0 0 56 56" className="block">
              {/* Outer guide track */}
              <circle
                cx="28"
                cy="28"
                r={ringRadius}
                fill="rgba(8, 18, 33, 0.25)"
                stroke={
                  cursorVisual.isPinching
                    ? 'rgba(52, 211, 153, 0.35)'
                    : 'rgba(45, 212, 191, 0.45)'
                }
                strokeWidth="3"
              />
              {/* Hold-to-confirm pinch ring */}
              {cursorVisual.isPinching && (
                <circle
                  cx="28"
                  cy="28"
                  r={ringRadius}
                  fill="none"
                  stroke="#34d399"
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringDashOffset}
                  transform="rotate(-90 28 28)"
                />
              )}
              {/* Glowing fingertip center dot */}
              <circle
                cx="28"
                cy="28"
                r={cursorVisual.isPinching ? 7 : 5.5}
                fill={cursorVisual.isPinching ? '#34d399' : '#2dd4bf'}
                stroke="#ffffff"
                strokeWidth="2"
              />
            </svg>
          </div>
        )}
      </div>

      {/* Bottom Hint Bar */}
      <footer className="relative z-20 px-4 sm:px-6 py-2 pb-safe border-t border-teal-500/25 bg-[#081221]/90 text-[11px] text-slate-300 flex flex-wrap items-center justify-between gap-2">
        <span>
          Index fingertip moves cursor · Pinch thumb &amp; index together to select · Keyboard: Q or Esc closes
        </span>
        <span className="font-mono text-teal-300">ASETRA HOLOGRAM HUD</span>
      </footer>
    </div>
  );
};
