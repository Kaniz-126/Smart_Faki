import { useEffect, useState } from 'react';
import { Navigate } from 'react-router';
import { useAuth } from '../auth.jsx';

function useServerHealth() {
  const [health, setHealth] = useState(null);
  useEffect(() => {
    const check = () =>
      fetch('/api/health')
        .then((r) => r.json())
        .then((j) => setHealth(j.data), () => setHealth({ server: 'down' }));
    check();
    const id = setInterval(check, 5000);
    return () => clearInterval(id);
  }, []);
  return health;
}

export default function Login() {
  const { admin, login } = useAuth();
  const health = useServerHealth();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (admin) return <Navigate to="/" replace />;

  async function onSubmit(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      await login(form.get('username'), form.get('password'));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const serverUp = health?.server === 'ok';
  const dbUp = health?.database === 'connected';

  return (
    <div className="login">
      <form className="login-form" onSubmit={onSubmit}>
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          Smart Attendance
        </div>
        <h1>Admin sign in</h1>

        <label>
          Username
          <input name="username" autoComplete="username" required autoFocus />
        </label>
        <label>
          Password
          <input name="password" type="password" autoComplete="current-password" required />
        </label>

        {error && <p className="form-error" role="alert">{error}</p>}

        <button className="btn-primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>

        <dl className="health" aria-live="polite">
          <div>
            <dt>Server</dt>
            <dd className={health ? (serverUp ? 'ok' : 'bad') : ''}>{health ? (serverUp ? 'Online' : 'Offline') : 'Checking…'}</dd>
          </div>
          <div>
            <dt>Database</dt>
            <dd className={health ? (dbUp ? 'ok' : 'bad') : ''}>{health ? (dbUp ? 'Connected' : 'Not connected') : 'Checking…'}</dd>
          </div>
        </dl>
      </form>
    </div>
  );
}
