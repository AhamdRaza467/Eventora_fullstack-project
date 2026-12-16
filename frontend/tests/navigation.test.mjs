import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isPublicNavigationSurface,
  normalizePathname,
  planNavigation,
} from '../src/components/navigation.ts';

const page = (pathname, hash = '') => ({ pathname, hash });

test('public route matching accepts trailing slashes and rejects nested/substr collisions', () => {
  for (const path of [
    '/',
    '/events',
    '/events/',
    '/events//',
    '/events/event-id/',
    '/o/society/',
    '/EVENTS/',
  ]) {
    assert.equal(isPublicNavigationSurface(path), true, path);
  }
  for (const path of [
    '/eventscape',
    '/events/id/checkout',
    '/events/id/orders',
    '/o/slug/extra',
    '/organizations/org/events/id/orders',
    '/organizations/org/events/id/reports',
    '/organizations/org/orders/needs-review',
  ]) {
    assert.equal(isPublicNavigationSurface(path), false, path);
  }
  assert.equal(normalizePathname('/o/a%2Fb///'), '/o/a%2Fb');
  assert.equal(normalizePathname('/'), '/');
});

test('new pages and replace redirects start at top and focus the new page', () => {
  for (const action of ['PUSH', 'REPLACE']) {
    assert.deepEqual(
      planNavigation(page('/events'), page('/events/id'), action),
      { scroll: 'top', focusPage: true },
    );
    assert.deepEqual(
      planNavigation(page('/events/id/checkout'), page('/login'), action),
      { scroll: 'top', focusPage: true },
    );
  }
});

test('query, pagination, state-only and trailing-slash updates preserve viewport and focus', () => {
  // Search/state/entry keys are intentionally outside page identity.
  for (const action of ['PUSH', 'REPLACE']) {
    assert.deepEqual(
      planNavigation(page('/events'), page('/events/'), action),
      { scroll: 'preserve', focusPage: false },
    );
    assert.deepEqual(planNavigation(page('/orders'), page('/orders'), action), {
      scroll: 'preserve',
      focusPage: false,
    });
  }
});

test('Back/Forward restores the entry position, including same-page filters and anchored entries', () => {
  const saved = { x: 0, y: 900 };
  assert.deepEqual(
    planNavigation(page('/events/id'), page('/events'), 'POP', saved),
    { scroll: 'restore', focusPage: true },
  );
  assert.deepEqual(
    planNavigation(page('/events'), page('/events'), 'POP', saved),
    { scroll: 'restore', focusPage: false },
  );
  assert.deepEqual(
    planNavigation(page('/'), page('/events', '#main-content'), 'POP', saved),
    { scroll: 'restore', focusPage: true },
  );
});

test('new, same-page, and initial deep-link anchors win over top reset', () => {
  assert.deepEqual(
    planNavigation(page('/'), page('/events', '#main-content'), 'PUSH'),
    { scroll: 'anchor', focusPage: true },
  );
  assert.deepEqual(
    planNavigation(page('/events'), page('/events', '#main-content'), 'PUSH'),
    { scroll: 'anchor', focusPage: false },
  );
  assert.deepEqual(
    planNavigation(null, page('/events', '#main-content'), 'POP'),
    { scroll: 'anchor', focusPage: false },
  );
  assert.deepEqual(
    planNavigation(
      page('/events', '#main-content'),
      page('/events', '#main-content'),
      'PUSH',
    ),
    { scroll: 'preserve', focusPage: false },
  );
});

test('initial unanchored loads preserve native reload position; uncached history pages start at top', () => {
  assert.deepEqual(planNavigation(null, page('/events'), 'POP'), {
    scroll: 'preserve',
    focusPage: false,
  });
  assert.deepEqual(planNavigation(page('/events/id'), page('/events'), 'POP'), {
    scroll: 'top',
    focusPage: true,
  });
});
