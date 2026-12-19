import { useEffect, useState } from 'react';

export type Route = { page: 'home' } | { page: 'invite'; code: string } | { page: 'room'; roomId: string };

export function parseRoute(path: string): Route {
  const m1 = path.match(/^\/i\/([A-Za-z0-9_-]+)\/?$/);
  if (m1) return { page: 'invite', code: m1[1] };
  const m2 = path.match(/^\/p\/([A-Za-z0-9_-]+)\/?$/);
  if (m2) return { page: 'room', roomId: m2[1] };
  return { page: 'home' };
}

export function navigate(path: string, replace = false) {
  if (replace) history.replaceState(null, '', path);
  else history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(location.pathname));
  useEffect(() => {
    const h = () => setRoute(parseRoute(location.pathname));
    window.addEventListener('popstate', h);
    return () => window.removeEventListener('popstate', h);
  }, []);
  return route;
}

export const inviteLink = (code: string) => `${location.origin}/i/${code}`;
