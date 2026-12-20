import { useCallback, useEffect, useRef, useState } from 'react';

export interface BarcodeScannerOptions {
  /** Whether keyboard-wedge barcode scanner capture is active. */
  enabled: boolean;
  /** Called immediately when a complete barcode/QR burst ends with Enter. */
  onScan: (code: string) => void;
  /** Max inter-keystroke interval (ms) considered part of a scanner burst. Default 50ms. */
  maxIntervalMs?: number;
  /** Minimum scanned code length to accept. Default 4 chars. */
  minLength?: number;
  /** Optional ref to a search input that should also allow scanner bursts when focused. */
  allowInInputElement?: HTMLInputElement | null;
}

export interface ScannerBurstState {
  buffer: string;
  lastKeyTime: number;
}

export type ScannerKeyAction =
  | { type: 'ignore' }
  | { type: 'append'; next: ScannerBurstState }
  | { type: 'reset'; next: ScannerBurstState }
  | { type: 'commit'; code: string; next: ScannerBurstState };

/**
 * Pure state transition for detecting continuous HID keyboard-wedge barcode scanner bursts.
 * Hardware scanners emit characters very quickly (typically <30-50ms apart) terminated by Enter.
 */
export function processScannerKey(
  state: ScannerBurstState,
  key: string,
  timestampMs: number,
  options: { maxIntervalMs?: number; minLength?: number; isModifierDown?: boolean } = {}
): ScannerKeyAction {
  const maxIntervalMs = options.maxIntervalMs ?? 50;
  const minLength = options.minLength ?? 4;

  if (options.isModifierDown) {
    return { type: 'reset', next: { buffer: '', lastKeyTime: 0 } };
  }

  if (key === 'Enter') {
    const elapsed = state.lastKeyTime > 0 ? timestampMs - state.lastKeyTime : Infinity;
    const trimmed = state.buffer.trim();
    const empty: ScannerBurstState = { buffer: '', lastKeyTime: 0 };
    if (trimmed.length >= minLength && elapsed <= maxIntervalMs * 2) {
      return { type: 'commit', code: trimmed, next: empty };
    }
    return { type: 'reset', next: empty };
  }

  // Only accumulate single printable characters.
  if (key.length !== 1) {
    return { type: 'ignore' };
  }

  const elapsed = state.lastKeyTime > 0 ? timestampMs - state.lastKeyTime : Infinity;
  const nextBuffer = elapsed <= maxIntervalMs ? state.buffer + key : key;
  return {
    type: 'append',
    next: { buffer: nextBuffer, lastKeyTime: timestampMs },
  };
}

/**
 * Returns true if the event target is a form control where global scanner capture
 * should not hijack normal user typing.
 */
export function shouldIgnoreScannerTarget(
  target: EventTarget | null,
  allowInInputElement?: HTMLInputElement | null
): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  if (allowInInputElement && target === allowInInputElement) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const input = target as HTMLInputElement;
    const type = (input.type || 'text').toLowerCase();
    // Allow burst detection only inside dedicated search boxes or the explicitly allowed input.
    if (type !== 'search') return true;
  }
  return false;
}

/**
 * Continuous HID keyboard-wedge barcode/QR scanner gun hook.
 * Accumulates rapid keystroke bursts and invokes `onScan(code)` on Enter,
 * immediately clearing the buffer so operators can scan back-to-back continuously.
 */
export function useBarcodeScanner({
  enabled,
  onScan,
  maxIntervalMs = 50,
  minLength = 4,
  allowInInputElement,
}: BarcodeScannerOptions) {
  const [lastScan, setLastScan] = useState<string | null>(null);
  const [scanCount, setScanCount] = useState(0);
  const stateRef = useRef<ScannerBurstState>({ buffer: '', lastKeyTime: 0 });
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const clearLastScan = useCallback(() => {
    setLastScan(null);
  }, []);

  useEffect(() => {
    if (!enabled) {
      stateRef.current = { buffer: '', lastKeyTime: 0 };
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (shouldIgnoreScannerTarget(event.target, allowInInputElement)) {
        return;
      }

      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const action = processScannerKey(stateRef.current, event.key, now, {
        maxIntervalMs,
        minLength,
        isModifierDown: event.ctrlKey || event.metaKey || event.altKey,
      });

      if (action.type === 'ignore') return;
      stateRef.current = action.next;

      if (action.type === 'commit') {
        event.preventDefault();
        setLastScan(action.code);
        setScanCount((c) => c + 1);
        onScanRef.current(action.code);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [enabled, maxIntervalMs, minLength, allowInInputElement]);

  return { lastScan, scanCount, clearLastScan };
}
