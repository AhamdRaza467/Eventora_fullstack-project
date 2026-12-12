import type { AuthNotice } from './auth.types';

export interface RedirectLocationState {
  from?: { pathname?: string; search?: string };
}

const AUTH_ONLY_PATHS = new Set([
  '/login',
  '/register',
  '/verify-email',
  '/forgot-password',
  '/reset-password',
]);

export function resolvePostLoginPath(params: {
  state: unknown;
  nextUserEmail?: string | null;
  previousUserEmail?: string | null;
  authNotice?: AuthNotice | null;
  skipProtectedFrom?: boolean;
}): string {
  if (
    params.skipProtectedFrom ||
    params.authNotice?.kind === 'logged_out' ||
    params.authNotice?.kind === 'account_restricted'
  ) {
    return '/account';
  }

  const prev = params.previousUserEmail?.trim().toLowerCase() || null;
  const next = params.nextUserEmail?.trim().toLowerCase() || null;
  if (prev && next && prev !== next) {
    return '/account';
  }

  const routeState = (params.state as RedirectLocationState | null) ?? null;
  const pathname = routeState?.from?.pathname;
  if (
    typeof pathname !== 'string' ||
    !pathname.startsWith('/') ||
    pathname.startsWith('//') ||
    AUTH_ONLY_PATHS.has(pathname)
  ) {
    return '/account';
  }

  const search =
    typeof routeState?.from?.search === 'string' &&
    routeState.from.search.startsWith('?')
      ? routeState.from.search
      : '';

  return `${pathname}${search}`;
}
