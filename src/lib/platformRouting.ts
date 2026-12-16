import type { PlatformCommandSection } from '../types/client';

export function normalizePathname(pathname: string): string {
  const trimmed = (pathname || '/').trim().replace(/\/+$/, '');
  return trimmed || '/';
}

export function isPlatformConsolePath(pathname: string): boolean {
  const normalized = normalizePathname(pathname).toLowerCase();
  return (
    normalized === '/platform' ||
    normalized.startsWith('/platform/') ||
    normalized === '/admin' ||
    normalized.startsWith('/admin/')
  );
}

const PATH_SEGMENT_TO_SECTION: Record<string, PlatformCommandSection> = {
  '': 'overview',
  login: 'overview',
  overview: 'overview',
  organisations: 'organisations',
  organizations: 'organisations',
  subscriptions: 'subscriptions',
  users: 'users',
  'audit-logs': 'audit_logs',
  audit_logs: 'audit_logs',
  security: 'security',
  infrastructure: 'infrastructure',
  jobs: 'jobs',
  integrations: 'integrations',
  notifications: 'notifications',
  settings: 'settings',
};

export function getPlatformSectionFromPath(pathname: string): PlatformCommandSection {
  const normalized = normalizePathname(pathname).toLowerCase();
  if (!isPlatformConsolePath(normalized)) return 'overview';
  const stripped = normalized
    .replace(/^\/platform\/?/, '')
    .replace(/^\/admin\/?/, '');
  const firstSegment = stripped.split('/')[0] || '';
  return PATH_SEGMENT_TO_SECTION[firstSegment] ?? 'overview';
}

export function getPlatformPathForSection(section: PlatformCommandSection): string {
  if (section === 'overview') return '/platform';
  if (section === 'audit_logs') return '/platform/audit-logs';
  return `/platform/${section}`;
}

export type ResolvedShell = 'loading' | 'platform_console' | 'organisation_workspace';

export function resolvePostAuthShell(params: {
  pathname: string;
  loading: boolean;
  isAuthenticated: boolean;
  isPlatformSuperAdmin: boolean;
}): { shell: ResolvedShell; redirectPath: string | null } {
  const onConsolePath = isPlatformConsolePath(params.pathname);

  if (params.loading) {
    return { shell: 'loading', redirectPath: null };
  }

  if (params.isAuthenticated && params.isPlatformSuperAdmin) {
    const normalized = normalizePathname(params.pathname).toLowerCase();
    const needsCanonicalRedirect =
      !onConsolePath ||
      normalized === '/platform/login' ||
      normalized === '/admin' ||
      normalized.startsWith('/admin/');
    return {
      shell: 'platform_console',
      redirectPath: needsCanonicalRedirect ? '/platform' : null,
    };
  }

  if (params.isAuthenticated && !params.isPlatformSuperAdmin) {
    return {
      shell: 'organisation_workspace',
      redirectPath: onConsolePath ? '/' : null,
    };
  }

  return {
    shell: onConsolePath ? 'platform_console' : 'organisation_workspace',
    redirectPath: null,
  };
}
