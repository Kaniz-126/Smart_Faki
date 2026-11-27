import { createContext, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken } from './api.js';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [admin, setAdmin] = useState(null);
  const [checking, setChecking] = useState(Boolean(getToken()));

  useEffect(() => {
    if (getToken()) {
      api('/auth/me').then(setAdmin, () => setToken(null)).finally(() => setChecking(false));
    }
    const onLogout = () => setAdmin(null);
    window.addEventListener('sa:logout', onLogout);
    return () => window.removeEventListener('sa:logout', onLogout);
  }, []);

  async function login(username, password) {
    const data = await api('/auth/login', { method: 'POST', body: { username, password } });
    setToken(data.token);
    setAdmin(data.admin);
  }

  async function logout() {
    await api('/auth/logout', { method: 'POST' }).catch(() => {}); // audit only; leave even if the server is down
    setToken(null);
    setAdmin(null);
  }

  return <AuthContext.Provider value={{ admin, checking, login, logout }}>{children}</AuthContext.Provider>;
}
