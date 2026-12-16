import type { PlatformCommandSection } from '../types/client';

export interface PlatformShortcutDefinition {
  section: PlatformCommandSection;
  keyDisplay: string;
  code: string;
  key: string;
  label: string;
}

export const PLATFORM_SECTION_SHORTCUTS: readonly PlatformShortcutDefinition[] = [
  { section: 'overview', keyDisplay: 'Alt+1', code: 'Digit1', key: '1', label: 'Platform Overview' },
  { section: 'organisations', keyDisplay: 'Alt+2', code: 'Digit2', key: '2', label: 'Organisation Management' },
  { section: 'audit_logs', keyDisplay: 'Alt+3', code: 'Digit3', key: '3', label: 'Platform Audit Log' },
  { section: 'subscriptions', keyDisplay: 'Alt+4', code: 'Digit4', key: '4', label: 'Subscription & Plans' },
  { section: 'users', keyDisplay: 'Alt+5', code: 'Digit5', key: '5', label: 'Platform Users & Access' },
  { section: 'security', keyDisplay: 'Alt+6', code: 'Digit6', key: '6', label: 'Security & Audit Centre' },
  { section: 'infrastructure', keyDisplay: 'Alt+7', code: 'Digit7', key: '7', label: 'Infrastructure & DB Health' },
  { section: 'jobs', keyDisplay: 'Alt+8', code: 'Digit8', key: '8', label: 'Background Jobs' },
  { section: 'integrations', keyDisplay: 'Alt+9', code: 'Digit9', key: '9', label: 'API & Integrations' },
  { section: 'notifications', keyDisplay: 'Alt+0', code: 'Digit0', key: '0', label: 'Platform Notifications' },
  { section: 'settings', keyDisplay: 'Alt+,', code: 'Comma', key: ',', label: 'Global Configuration' },
] as const;

const SECTION_SHORTCUT_BY_SECTION = new Map<PlatformCommandSection, PlatformShortcutDefinition>(
  PLATFORM_SECTION_SHORTCUTS.map((entry) => [entry.section, entry])
);

export function getPlatformShortcutHint(section: PlatformCommandSection): string | undefined {
  return SECTION_SHORTCUT_BY_SECTION.get(section)?.keyDisplay;
}

export interface ShortcutTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
}

export function isEditableShortcutTarget(target: unknown): boolean {
  if (!target || typeof target !== 'object') return false;
  const candidate = target as ShortcutTargetLike;
  const tag = typeof candidate.tagName === 'string' ? candidate.tagName.toUpperCase() : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  if (candidate.isContentEditable) {
    return true;
  }
  if (typeof candidate.closest === 'function') {
    if (candidate.closest('[contenteditable="true"]') || candidate.closest('[contenteditable=""]')) {
      return true;
    }
  }
  return false;
}

export interface KeyboardShortcutEventLike {
  key: string;
  code?: string;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  repeat?: boolean;
  target?: unknown;
}

export type ResolvedPlatformShortcut =
  | { type: 'navigate'; section: PlatformCommandSection }
  | { type: 'refresh' }
  | { type: 'toggle_help' }
  | { type: 'close_help' };

export function resolvePlatformShortcut(
  event: KeyboardShortcutEventLike,
  options?: { disabled?: boolean; helpOpen?: boolean }
): ResolvedPlatformShortcut | null {
  if (options?.disabled) return null;

  if (event.key === 'Escape' && options?.helpOpen) {
    return { type: 'close_help' };
  }

  if (event.repeat) return null;
  if (isEditableShortcutTarget(event.target)) return null;

  if (event.key === '?' && !event.altKey && !event.ctrlKey && !event.metaKey) {
    return { type: 'toggle_help' };
  }

  // Require pure Alt modifier (never Ctrl/Meta/AltGr combinations)
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return null;
  }

  const normalizedKey = (event.key || '').toLowerCase();
  const code = event.code || '';

  if (code === 'KeyR' || normalizedKey === 'r') {
    return { type: 'refresh' };
  }

  for (const def of PLATFORM_SECTION_SHORTCUTS) {
    if ((code && code === def.code) || normalizedKey === def.key) {
      return { type: 'navigate', section: def.section };
    }
  }

  return null;
}
