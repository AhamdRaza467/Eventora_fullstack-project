import { useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { planNavigation, type ScrollPosition } from './navigation';

function focusWithoutScrolling(target: HTMLElement): () => void {
  const temporaryTabIndex = !target.hasAttribute('tabindex');
  if (temporaryTabIndex) target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
  const cleanup = () => {
    if (temporaryTabIndex && target.getAttribute('tabindex') === '-1') {
      target.removeAttribute('tabindex');
    }
    target.removeEventListener('blur', cleanup);
  };
  target.addEventListener('blur', cleanup, { once: true });
  return cleanup;
}

function findAnchor(hash: string): HTMLElement | null {
  let name = hash.slice(1);
  try {
    name = decodeURIComponent(name);
  } catch {
    /* Keep malformed fragments literal. */
  }
  return (
    document.getElementById(name) ??
    Array.from(document.getElementsByName(name)).find(
      (element): element is HTMLElement => element instanceof HTMLElement,
    ) ??
    null
  );
}

/** BrowserRouter has no data-router ScrollRestoration. Keep this outside Routes
 * so history survives page/guard changes without keying or remounting forms. */
export function RouteNavigation() {
  const location = useLocation();
  const action = useNavigationType();
  const previous = useRef<typeof location | null>(null);
  const positions = useRef(new Map<string, ScrollPosition>());

  useLayoutEffect(() => {
    const original = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    return () => {
      window.history.scrollRestoration = original;
    };
  }, []);

  useLayoutEffect(() => {
    const saved = positions.current.get(location.key);
    const plan = planNavigation(previous.current, location, action, saved);
    previous.current = location;
    let frame = 0;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let resize: ResizeObserver | undefined;
    let mutations: MutationObserver | undefined;
    let stopped = false;
    const cleanups: Array<() => void> = [];

    const remember = () => {
      positions.current.set(location.key, {
        x: window.scrollX,
        y: window.scrollY,
      });
    };
    const stop = () => {
      stopped = true;
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
      resize?.disconnect();
      mutations?.disconnect();
    };
    const interactionEvents = [
      'pointerdown',
      'touchstart',
      'wheel',
      'keydown',
    ] as const;
    const handleInteraction = () => {
      remember();
      stop();
    };
    for (const event of interactionEvents)
      window.addEventListener(event, handleInteraction, { passive: true });

    if (plan.focusPage) {
      const target =
        document.querySelector<HTMLElement>('main h1') ??
        document.querySelector<HTMLElement>('main');
      if (target) cleanups.push(focusWithoutScrolling(target));
    }
    if (plan.scroll === 'top' || (plan.scroll === 'anchor' && plan.focusPage)) {
      window.scrollTo({ left: 0, top: 0, behavior: 'instant' });
    }

    const attemptScroll = () => {
      if (stopped) return;
      if (plan.scroll === 'restore' && saved) {
        window.scrollTo({ left: saved.x, top: saved.y, behavior: 'instant' });
        if (
          Math.abs(window.scrollY - saved.y) <= 1 &&
          Math.abs(window.scrollX - saved.x) <= 1
        )
          stop();
      } else if (plan.scroll === 'anchor') {
        const target = findAnchor(location.hash);
        if (target) {
          target.scrollIntoView({ block: 'start', behavior: 'instant' });
          cleanups.push(focusWithoutScrolling(target));
          stop();
        }
      } else stop();
    };
    const schedule = () => {
      if (stopped) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(attemptScroll);
    };

    attemptScroll();
    if (!stopped) {
      // Retry only while async content makes a history position/anchor unavailable.
      // Any user input cancels retries so late data cannot pull them away.
      resize = new ResizeObserver(schedule);
      resize.observe(document.body);
      mutations = new MutationObserver(schedule);
      mutations.observe(document.body, { childList: true, subtree: true });
      timeout = setTimeout(stop, 4000);
    }
    remember();
    window.addEventListener('scroll', remember, { passive: true });
    return () => {
      stop();
      window.removeEventListener('scroll', remember);
      for (const event of interactionEvents)
        window.removeEventListener(event, handleInteraction);
      for (const cleanup of cleanups) cleanup();
    };
  }, [location, action]);

  return null;
}
