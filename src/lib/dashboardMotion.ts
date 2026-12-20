import { useEffect, useRef, useState } from 'react';
import { useReducedMotionConfig } from 'motion/react';

/**
 * Pure math & policy helpers for ASETRA dashboard animations.
 * Kept free of DOM globals so they are fast and directly unit-testable.
 */

export function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3);
}

/**
 * Computes an intermediate animated counter value for progress in [0, 1].
 * Always returns the exact target value once progress >= 1.
 */
export function computeAnimatedCounterValue(target: number, progress: number): number {
  if (!Number.isFinite(target)) return 0;
  if (progress >= 1) return target;
  if (progress <= 0) return 0;
  const eased = easeOutCubic(progress);
  const raw = target * eased;
  if (Number.isInteger(target)) {
    return Math.round(raw);
  }
  return Math.round(raw * 100) / 100;
}

/**
 * Formats a counter value with locale grouping or a caller-provided formatter (e.g. currency).
 */
export function formatCounterValue(
  value: number,
  target: number,
  formatFn?: (n: number) => string
): string {
  const safeValue = Object.is(value, -0) ? 0 : value;
  const effective = safeValue === target ? target : safeValue;
  if (formatFn) return formatFn(effective);
  return effective.toLocaleString('en-US');
}

export interface EntranceTiming {
  stagger: number;
  duration: number;
  maxRows: number;
}

/**
 * Desktop: 60ms stagger, 340ms duration, up to 10 animated rows.
 * Mobile (<768px): shorter durations, tighter stagger, capped at 6 animated items.
 */
export function getEntranceTiming(isMobile: boolean): EntranceTiming {
  if (isMobile) {
    return { stagger: 0.04, duration: 0.24, maxRows: 6 };
  }
  return { stagger: 0.06, duration: 0.34, maxRows: 10 };
}

/**
 * Determines whether a table/list row should animate on entrance.
 * Only the first 10 rows (desktop) or 6 rows (mobile) animate; later rows & pages stay static.
 */
export function shouldAnimateRow(
  index: number,
  options: { enabled: boolean; isMobile: boolean; page?: number }
): boolean {
  if (!options.enabled) return false;
  if ((options.page ?? 1) > 1) return false;
  const { maxRows } = getEntranceTiming(options.isMobile);
  return index >= 0 && index < maxRows;
}

/**
 * Determines whether entrance animation should run.
 * Never runs when reduced motion is active, while loading, or if the dashboard already entered once.
 */
export function shouldAnimateDashboard(options: {
  prefersReducedMotion: boolean;
  hasEnteredOnce: boolean;
  isLoading: boolean;
}): boolean {
  if (options.prefersReducedMotion) return false;
  if (options.hasEnteredOnce) return false;
  if (options.isLoading) return false;
  return true;
}

/**
 * Detects newly added or changed row IDs across refetches so only those rows briefly highlight.
 * Returns an empty set on the initial snapshot (when prevSnapshot.size === 0).
 */
export function computeRowChangeIds(
  prevSnapshot: Map<string | number, string>,
  nextRows: Array<{ id: string | number; fingerprint: string }>
): Set<string | number> {
  const changed = new Set<string | number>();
  if (prevSnapshot.size === 0) return changed;
  for (const row of nextRows) {
    const prev = prevSnapshot.get(row.id);
    if (prev === undefined || prev !== row.fingerprint) {
      changed.add(row.id);
    }
  }
  return changed;
}

/**
 * Detects whether a status label should display a soft pulsing dot.
 */
export function isUrgentStatusLabel(label: string): boolean {
  const lower = label.toLowerCase();
  return (
    lower.includes('overdue') ||
    lower.includes('pending') ||
    lower.includes('failed')
  );
}

/* ----------------------------------------------------------------------------
 * Module-level entrance cache so refetch, tab focus, and dashboard route revisits
 * never replay entrance animations during the same browser session.
 * -------------------------------------------------------------------------- */
const enteredDashboards = new Set<string>();

export function hasDashboardEntered(key: string): boolean {
  return enteredDashboards.has(key);
}

export function markDashboardEntered(key: string): void {
  enteredDashboards.add(key);
}

export function resetDashboardEntranceCache(): void {
  enteredDashboards.clear();
}

/* ----------------------------------------------------------------------------
 * React hooks
 * -------------------------------------------------------------------------- */

export function useDashboardReducedMotion(): boolean {
  const motionPref = useReducedMotionConfig();
  return Boolean(motionPref);
}

export function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(max-width: 767px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    setIsMobile(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  return isMobile;
}

export function usePageVisible(): boolean {
  const [visible, setVisible] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : document.visibilityState === 'visible'
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibility = () => {
      setVisible(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  return visible;
}

/**
 * Returns `true` only during the first entrance of a given dashboard key.
 * Automatically marks the key entered after mount so subsequent refetches,
 * tab focus switches, and route revisits do not replay entrance animations.
 */
export function useDashboardFirstEntrance(key: string, ready: boolean): boolean {
  const prefersReducedMotion = useDashboardReducedMotion();
  const [shouldAnimate] = useState<boolean>(() =>
    shouldAnimateDashboard({
      prefersReducedMotion,
      hasEnteredOnce: enteredDashboards.has(key),
      isLoading: false,
    })
  );

  useEffect(() => {
    if (ready && !enteredDashboards.has(key)) {
      enteredDashboards.add(key);
    }
  }, [key, ready]);

  if (prefersReducedMotion) return false;
  return shouldAnimate && ready;
}

/**
 * Counts from 0 to `target` once on initial load (~800ms ease-out).
 * Immediately returns the exact `target` if reduced motion is enabled,
 * if the counter has already animated once, or while loading.
 */
export function useCountUp(
  target: number,
  options: {
    key: string;
    durationMs?: number;
    enabled?: boolean;
    isLoading?: boolean;
  }
): number {
  const prefersReducedMotion = useDashboardReducedMotion();
  const durationMs = options.durationMs ?? 800;
  const enabled = options.enabled ?? true;
  const isLoading = options.isLoading ?? false;
  const isBrowser = typeof window !== 'undefined';
  const alreadyDone = enteredDashboards.has(`counter:${options.key}`);
  const shouldCount =
    isBrowser &&
    enabled &&
    !isLoading &&
    !prefersReducedMotion &&
    !alreadyDone &&
    Number.isFinite(target) &&
    target !== 0;

  const [displayValue, setDisplayValue] = useState<number>(() =>
    shouldCount ? 0 : target
  );

  useEffect(() => {
    if (isLoading) return;
    if (!shouldCount) {
      setDisplayValue(target);
      enteredDashboards.add(`counter:${options.key}`);
      return;
    }

    let rafId = 0;
    const start = typeof performance !== 'undefined' ? performance.now() : Date.now();

    const tick = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(1, elapsed / durationMs);
      setDisplayValue(computeAnimatedCounterValue(target, progress));
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setDisplayValue(target);
        enteredDashboards.add(`counter:${options.key}`);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [target, durationMs, shouldCount, isLoading, options.key]);

  // If reduced motion, disabled, loading, or SSR, guarantee exact final value synchronously on render.
  if (!isBrowser || prefersReducedMotion || !enabled || isLoading) {
    return target;
  }

  return displayValue;
}

/**
 * Briefly flips to `true` (~750ms) when `value` changes after the initial render.
 * Never triggers on first mount or under reduced motion.
 */
export function useFlashOnChange<T extends string | number | null | undefined>(
  value: T,
  disabled = false
): boolean {
  const prefersReducedMotion = useDashboardReducedMotion();
  const prevRef = useRef<T | undefined>(undefined);
  const [flashing, setFlashing] = useState(false);

  useEffect(() => {
    if (disabled || prefersReducedMotion) {
      prevRef.current = value;
      return;
    }
    if (prevRef.current === undefined) {
      prevRef.current = value;
      return;
    }
    if (value !== null && value !== undefined && prevRef.current !== value) {
      prevRef.current = value;
      setFlashing(true);
      const timer = window.setTimeout(() => setFlashing(false), 750);
      return () => window.clearTimeout(timer);
    }
    prevRef.current = value;
  }, [value, disabled, prefersReducedMotion]);

  return flashing;
}
