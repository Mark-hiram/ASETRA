import { isRoutePermitted } from './navigation';
import type { ActiveRoute } from './navigation';

export interface Point2D {
  x: number;
  y: number;
  z?: number;
}

export interface GesturePrefs {
  consented: boolean;
  enabled: boolean;
  smoothingAlpha: number;
}

export const DEFAULT_GESTURE_PREFS: GesturePrefs = {
  consented: false,
  enabled: false,
  smoothingAlpha: 0.35,
};

export const DEFAULT_PINCH_ENTER_RATIO = 0.36;
export const DEFAULT_PINCH_RELEASE_RATIO = 0.48;
export const DEFAULT_HOLD_TO_CONFIRM_MS = 550;

export const HAND_LANDMARK_INDICES = {
  WRIST: 0,
  THUMB_TIP: 4,
  INDEX_MCP: 5,
  INDEX_TIP: 8,
  MIDDLE_MCP: 9,
} as const;

export const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

export type GestureMenuItem =
  | {
      id: string;
      kind: 'route';
      route: ActiveRoute;
      label: string;
      description: string;
    }
  | {
      id: 'settings' | 'exit';
      kind: 'settings' | 'exit';
      label: string;
      description: string;
    };

export interface PinchEvaluation {
  isPinching: boolean;
  ratio: number;
  palmScale: number;
  pinchDistance: number;
}

export interface DwellConfirmState {
  hoveredId: string | null;
  pinchStartMs: number | null;
  progress: number;
  confirmedId: string | null;
  lockedUntilRelease: boolean;
}

export interface MenuItemRect {
  id: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export interface VideoInputDeviceLike {
  kind: string;
  label?: string;
  getCapabilities?: () => { facingMode?: string[] };
}

export interface MediaDevicesLike {
  getUserMedia?: (constraints?: MediaStreamConstraints) => Promise<MediaStream>;
  enumerateDevices?: () => Promise<VideoInputDeviceLike[]>;
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function distance2D(a: Point2D, b: Point2D): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Exponential moving average filter with small deadzone for fingertip smoothing.
 */
export class LowPassPointFilter {
  private alpha: number;
  private deadzone: number;
  private current: { x: number; y: number } | null = null;

  constructor(alpha = DEFAULT_GESTURE_PREFS.smoothingAlpha, deadzone = 0.0025) {
    this.alpha = Math.min(0.9, Math.max(0.08, alpha));
    this.deadzone = Math.max(0, deadzone);
  }

  setAlpha(alpha: number): void {
    this.alpha = Math.min(0.9, Math.max(0.08, alpha));
  }

  reset(): void {
    this.current = null;
  }

  update(raw: Point2D): { x: number; y: number } {
    const nx = clamp01(raw.x);
    const ny = clamp01(raw.y);

    if (!this.current) {
      this.current = { x: nx, y: ny };
      return { ...this.current };
    }

    const delta = Math.hypot(nx - this.current.x, ny - this.current.y);
    if (delta < this.deadzone) {
      return { ...this.current };
    }

    const nextX = clamp01(this.alpha * nx + (1 - this.alpha) * this.current.x);
    const nextY = clamp01(this.alpha * ny + (1 - this.alpha) * this.current.y);
    this.current = { x: nextX, y: nextY };
    return { ...this.current };
  }
}

export function mapNormalizedLandmarkToViewport(
  landmark: Point2D,
  width: number,
  height: number,
  mirror = true
): { nx: number; ny: number; x: number; y: number } {
  const nx = clamp01(mirror ? 1 - landmark.x : landmark.x);
  const ny = clamp01(landmark.y);
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  return {
    nx,
    ny,
    x: nx * safeW,
    y: ny * safeH,
  };
}

/**
 * Scale-invariant pinch detection using distance between thumb tip [4] and index tip [8]
 * normalized by palm span (wrist [0] -> middle MCP [9], fallback index MCP [5]),
 * with enter/release hysteresis to prevent flicker.
 */
export function evaluatePinchState(
  landmarks: ReadonlyArray<Point2D>,
  options?: {
    wasPinching?: boolean;
    enterRatio?: number;
    releaseRatio?: number;
  }
): PinchEvaluation {
  const wrist = landmarks[HAND_LANDMARK_INDICES.WRIST];
  const thumbTip = landmarks[HAND_LANDMARK_INDICES.THUMB_TIP];
  const indexMcp = landmarks[HAND_LANDMARK_INDICES.INDEX_MCP];
  const indexTip = landmarks[HAND_LANDMARK_INDICES.INDEX_TIP];
  const middleMcp = landmarks[HAND_LANDMARK_INDICES.MIDDLE_MCP];

  if (!wrist || !thumbTip || !indexTip || (!middleMcp && !indexMcp)) {
    return {
      isPinching: false,
      ratio: Number.POSITIVE_INFINITY,
      palmScale: 0,
      pinchDistance: Number.POSITIVE_INFINITY,
    };
  }

  const refMiddle = middleMcp ? distance2D(wrist, middleMcp) : 0;
  const refIndex = indexMcp ? distance2D(wrist, indexMcp) : 0;
  const rawPalmScale = Math.max(refMiddle, refIndex);
  const palmScale = Math.max(0.03, rawPalmScale);
  const pinchDistance = distance2D(thumbTip, indexTip);
  const ratio = pinchDistance / palmScale;

  const enterRatio = options?.enterRatio ?? DEFAULT_PINCH_ENTER_RATIO;
  const releaseRatio = options?.releaseRatio ?? DEFAULT_PINCH_RELEASE_RATIO;
  const wasPinching = Boolean(options?.wasPinching);

  const isPinching = wasPinching ? ratio <= releaseRatio : ratio <= enterRatio;

  return {
    isPinching,
    ratio,
    palmScale,
    pinchDistance,
  };
}

export function createInitialDwellState(): DwellConfirmState {
  return {
    hoveredId: null,
    pinchStartMs: null,
    progress: 0,
    confirmedId: null,
    lockedUntilRelease: false,
  };
}

/**
 * Short hold-to-confirm state machine while pinching over a highlighted item.
 */
export function advanceDwellConfirmState(
  prev: DwellConfirmState,
  input: {
    hoveredId: string | null;
    isPinching: boolean;
    nowMs: number;
    holdDurationMs?: number;
  }
): DwellConfirmState {
  const holdMs = Math.max(150, input.holdDurationMs ?? DEFAULT_HOLD_TO_CONFIRM_MS);
  const { hoveredId, isPinching, nowMs } = input;

  if (!isPinching) {
    return {
      hoveredId,
      pinchStartMs: null,
      progress: 0,
      confirmedId: null,
      lockedUntilRelease: false,
    };
  }

  if (prev.lockedUntilRelease) {
    if (hoveredId !== prev.hoveredId) {
      return {
        hoveredId,
        pinchStartMs: hoveredId ? nowMs : null,
        progress: 0,
        confirmedId: null,
        lockedUntilRelease: false,
      };
    }
    return {
      hoveredId,
      pinchStartMs: prev.pinchStartMs,
      progress: 0,
      confirmedId: null,
      lockedUntilRelease: true,
    };
  }

  if (!hoveredId) {
    return {
      hoveredId: null,
      pinchStartMs: null,
      progress: 0,
      confirmedId: null,
      lockedUntilRelease: false,
    };
  }

  if (hoveredId !== prev.hoveredId || prev.pinchStartMs === null) {
    return {
      hoveredId,
      pinchStartMs: nowMs,
      progress: 0,
      confirmedId: null,
      lockedUntilRelease: false,
    };
  }

  const elapsed = Math.max(0, nowMs - prev.pinchStartMs);
  const progress = clamp01(elapsed / holdMs);
  if (progress >= 1) {
    return {
      hoveredId,
      pinchStartMs: prev.pinchStartMs,
      progress: 1,
      confirmedId: hoveredId,
      lockedUntilRelease: true,
    };
  }

  return {
    hoveredId,
    pinchStartMs: prev.pinchStartMs,
    progress,
    confirmedId: null,
    lockedUntilRelease: false,
  };
}

export function findHoveredMenuItemId(
  cursorX: number,
  cursorY: number,
  itemRects: ReadonlyArray<MenuItemRect>
): string | null {
  for (const rect of itemRects) {
    if (
      cursorX >= rect.left &&
      cursorX <= rect.right &&
      cursorY >= rect.top &&
      cursorY <= rect.bottom
    ) {
      return rect.id;
    }
  }
  return null;
}

const REPORT_ROUTE_CANDIDATES: ActiveRoute[] = [
  'accountability_reports',
  'maint_reports',
  'finance_reports',
];

/**
 * Builds role-filtered safe navigation items for the Hologram Gesture Menu.
 * Never includes destructive actions (delete, approve, transfer mutations, or sign-out).
 */
export function buildGestureMenuItems(
  role: string | undefined | null,
  isPlatformSuperAdmin: boolean
): GestureMenuItem[] {
  const candidates: Array<{ route: ActiveRoute; label: string; description: string }> = [
    { route: 'dashboard', label: 'Dashboard', description: 'Overview and asset KPIs' },
    { route: 'assets', label: 'Assets', description: 'Asset register & details' },
    { route: 'verify', label: 'Scan QR', description: 'Verify or inspect by QR' },
    { route: 'faults', label: 'Faults', description: 'Open fault reports' },
    { route: 'work_orders', label: 'Work Orders', description: 'Repairs & maintenance queue' },
    { route: 'audit_campaigns', label: 'Audits', description: 'Audit campaigns & checks' },
  ];

  const items: GestureMenuItem[] = [];

  for (const candidate of candidates) {
    if (isRoutePermitted(candidate.route, role, isPlatformSuperAdmin)) {
      items.push({
        id: `route:${candidate.route}`,
        kind: 'route',
        route: candidate.route,
        label: candidate.label,
        description: candidate.description,
      });
    }
  }

  const permittedReportRoute = REPORT_ROUTE_CANDIDATES.find((reportRoute) =>
    isRoutePermitted(reportRoute, role, isPlatformSuperAdmin)
  );
  if (permittedReportRoute) {
    items.push({
      id: `route:${permittedReportRoute}`,
      kind: 'route',
      route: permittedReportRoute,
      label: 'Reports',
      description: 'Operational & compliance exports',
    });
  }

  items.push({
    id: 'settings',
    kind: 'settings',
    label: 'Settings',
    description: 'Gesture sensitivity & camera privacy',
  });
  items.push({
    id: 'exit',
    kind: 'exit',
    label: 'Exit',
    description: 'Close hologram menu',
  });

  return items;
}

export function getGesturePrefsStorageKey(userKey: string): string {
  return `asetra_gesture_prefs:${userKey}`;
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadGesturePrefs(
  userKey: string | undefined | null,
  storage: StorageLike | null = getDefaultStorage()
): GesturePrefs {
  if (!userKey || !storage) {
    return { ...DEFAULT_GESTURE_PREFS };
  }
  try {
    const raw = storage.getItem(getGesturePrefsStorageKey(userKey));
    if (!raw) return { ...DEFAULT_GESTURE_PREFS };
    const parsed = JSON.parse(raw) as Partial<GesturePrefs>;
    const alpha =
      typeof parsed.smoothingAlpha === 'number' && Number.isFinite(parsed.smoothingAlpha)
        ? Math.min(0.9, Math.max(0.08, parsed.smoothingAlpha))
        : DEFAULT_GESTURE_PREFS.smoothingAlpha;
    return {
      consented: parsed.consented === true,
      enabled: parsed.consented === true && parsed.enabled === true,
      smoothingAlpha: alpha,
    };
  } catch {
    return { ...DEFAULT_GESTURE_PREFS };
  }
}

export function saveGesturePrefs(
  userKey: string | undefined | null,
  prefs: GesturePrefs,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!userKey || !storage) return;
  try {
    const sanitized: GesturePrefs = {
      consented: Boolean(prefs.consented),
      enabled: Boolean(prefs.consented && prefs.enabled),
      smoothingAlpha: Math.min(0.9, Math.max(0.08, prefs.smoothingAlpha)),
    };
    storage.setItem(getGesturePrefsStorageKey(userKey), JSON.stringify(sanitized));
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export function isLikelyPhoneViewport(width: number, height: number): boolean {
  return width < 768 || Math.min(width, height) < 600;
}

export async function detectGestureCameraAvailability(options: {
  width: number;
  height: number;
  mediaDevices?: MediaDevicesLike | null;
}): Promise<{ supported: boolean; showButton: boolean }> {
  const { width, height, mediaDevices } = options;
  if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') {
    return { supported: false, showButton: false };
  }

  let videoInputs: VideoInputDeviceLike[] = [];
  if (typeof mediaDevices.enumerateDevices === 'function') {
    try {
      const devices = await mediaDevices.enumerateDevices();
      videoInputs = devices.filter((d) => d.kind === 'videoinput');
    } catch {
      return { supported: false, showButton: false };
    }
  } else {
    // Older/restricted environment with getUserMedia but without enumerateDevices:
    // allow on tablet/desktop only
    const phone = isLikelyPhoneViewport(width, height);
    return { supported: true, showButton: !phone };
  }

  if (videoInputs.length === 0) {
    return { supported: false, showButton: false };
  }

  const phone = isLikelyPhoneViewport(width, height);
  if (!phone) {
    return { supported: true, showButton: true };
  }

  // On narrow phones, only expose the gesture menu button when a front-facing camera is detected.
  const hasFrontCamera =
    videoInputs.some((device) => {
      const label = (device.label || '').toLowerCase();
      if (/front|user|facetime|selfie|integrated/.test(label)) {
        return true;
      }
      try {
        const caps = device.getCapabilities?.();
        if (caps?.facingMode?.includes('user')) {
          return true;
        }
      } catch {
        // ignore capability errors
      }
      return false;
    }) || videoInputs.length >= 2;

  return {
    supported: true,
    showButton: hasFrontCamera,
  };
}

export function toFriendlyGestureCameraError(err: unknown): string {
  const name = (err as { name?: string } | null)?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'Camera access was blocked. Allow camera permission in your browser settings to use the Gesture Menu, or continue with the standard navigation menu.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No front camera was detected on this device. You can continue using ASETRA with the standard menu.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Your camera is currently busy in another app or browser tab. Close the other camera session and retry, or use the standard menu.';
  }
  return 'Hand tracking could not start on this browser. Your data stays safe—continue with keyboard, mouse, or touch navigation.';
}
