import { useEffect, useRef, useState } from 'react';

// shortcut: token lives in localStorage (readable by any script on the page); move to an httpOnly cookie if the dashboard ever leaves the trusted LAN.
const TOKEN_KEY = 'sa_token';

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (token) => (token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY));

// Every backend reply is { success, data } or { success: false, message }.
export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Cannot reach the server. Is the backend running?');
  }

  const json = await res.json().catch(() => null);
  if (res.status === 401 && path !== '/auth/login') {
    setToken(null);
    window.dispatchEvent(new Event('sa:logout'));
  }
  if (!res.ok || !json?.success) {
    throw new Error(json?.message || (res.status >= 500 ? 'Server error. Is the backend running?' : `Request failed (${res.status})`));
  }
  return json.data;
}

// Query string from an object, skipping empty values.
export function qs(params) {
  const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
  return s ? `?${s}` : '';
}

// Load a GET endpoint; keeps the old data visible while reloading.
export function useLoad(path) {
  const [state, setState] = useState({ data: null, error: '', loading: Boolean(path) });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return undefined;
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    api(path).then(
      (data) => alive && setState({ data, error: '', loading: false }),
      (err) => alive && setState((s) => ({ ...s, error: err.message, loading: false }))
    );
    return () => {
      alive = false;
    };
  }, [path, tick]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}

// Live server events (attendance, verification, session, enrollment, device).
export function useLive(handlers) {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    const es = new EventSource(`/api/events?token=${encodeURIComponent(getToken() ?? '')}`);
    for (const type of ['attendance', 'verification', 'session', 'enrollment', 'device']) {
      es.addEventListener(type, (e) => ref.current[type]?.(JSON.parse(e.data)));
    }
    return () => es.close();
  }, []);
}
