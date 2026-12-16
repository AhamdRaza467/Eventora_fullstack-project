import { matchPath } from 'react-router-dom';

/** Matching only: never rewrite the browser URL or route parameters. */
export function normalizePathname(pathname: string): string {
  return pathname.replace(/\/+$/, '') || '/';
}

export function isPublicNavigationSurface(pathname: string): boolean {
  return ['/', '/events', '/events/:eventId', '/o/:slug'].some((path) =>
    matchPath({ path, end: true }, normalizePathname(pathname)),
  );
}

interface PageLocation {
  pathname: string;
  hash: string;
}

export interface ScrollPosition {
  x: number;
  y: number;
}

export function planNavigation(
  previous: PageLocation | null,
  next: PageLocation,
  action: 'POP' | 'PUSH' | 'REPLACE',
  savedPosition?: ScrollPosition,
) {
  const pageChanged =
    previous !== null &&
    normalizePathname(previous.pathname) !== normalizePathname(next.pathname);
  const anchorChanged = previous?.hash !== next.hash;

  // History positions take precedence over the entry's original anchor.
  const scroll =
    action === 'POP' && savedPosition
      ? 'restore'
      : next.hash && (pageChanged || anchorChanged)
        ? 'anchor'
        : pageChanged
          ? 'top'
          : 'preserve';

  return { scroll, focusPage: pageChanged } as const;
}
