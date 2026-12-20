// A very small client-side router on the History API.
import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';

const listeners = new Set();
export function navigate(to, { replace = false } = {}) {
  if (to === location.pathname + location.search) return;
  history[replace ? 'replaceState' : 'pushState'](null, '', to);
  const update = () => {
    flushSync(() => listeners.forEach((fn) => fn()));
    window.scrollTo(0, 0);
  };
  // A short cross-fade between screens where the browser supports it.
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (document.startViewTransition && !calm && !replace) document.startViewTransition(update);
  else update();
}

export function usePath() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const update = () => setPath(location.pathname);
    listeners.add(update);
    addEventListener('popstate', update);
    return () => {
      listeners.delete(update);
      removeEventListener('popstate', update);
    };
  }, []);
  return path;
}

/** Returns [routeName, params] for the current path. */
export function matchRoute(path) {
  const table = [
    ['markets', /^\/$/],
    ['settled', /^\/settled$/],
    ['market', /^\/m\/(\d+)$/],
    ['new', /^\/new$/],
    ['ledger', /^\/ledger$/],
    ['debt', /^\/debts\/(\d+)$/],
  ];
  for (const [name, re] of table) {
    const m = path.match(re);
    if (m) return [name, m.slice(1)];
  }
  return ['notfound', []];
}

export function Link({ to, onClick, ...props }) {
  return (
    <a
      href={to}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        navigate(to);
      }}
      {...props}
    />
  );
}
