import { useState } from 'react';
import { api, useLoad } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Badge, Notice, Select, fmtDateTime } from '../components/ui.jsx';

const ROLES = [{ value: 'admin', label: 'Admin' }, { value: 'superadmin', label: 'Super admin' }];

export default function Admins() {
  const { admin: me } = useAuth();
  const { data, error, reload } = useLoad('/admins');
  const [resetting, setResetting] = useState(null);
  const [message, setMessage] = useState({});

  async function run(fn, success) {
    try {
      await fn();
      setMessage({ success });
      reload();
      return true;
    } catch (err) {
      setMessage({ error: err.message });
      return false;
    }
  }

  function add(e) {
    e.preventDefault();
    const form = e.currentTarget;
    run(() => api('/admins', { method: 'POST', body: Object.fromEntries(new FormData(form)) }), 'Admin added.').then((ok) => ok && form.reset());
  }

  function resetPassword(e, a) {
    e.preventDefault();
    const password = new FormData(e.currentTarget).get('password');
    run(() => api(`/admins/${a._id}`, { method: 'PATCH', body: { password } }), `New password set for ${a.username}. Tell them to change it from their profile.`).then(
      (ok) => ok && setResetting(null)
    );
  }

  return (
    <>
      <header className="page-head">
        <h1>Admins</h1>
        <p>Super admins manage devices, settings, admins and the audit log. Admins handle students and attendance.</p>
      </header>

      <form className="panel toolbar" onSubmit={add}>
        <label>Username<input name="username" required minLength={3} autoComplete="off" size={12} /></label>
        <label className="grow">Full name<input name="name" required /></label>
        <Select label="Role" name="role" required defaultValue="admin" options={ROLES} />
        <label>Password<input name="password" type="password" required minLength={8} autoComplete="new-password" size={12} /></label>
        <button className="btn-primary">Add admin</button>
      </form>
      <Notice {...message} />
      <Notice error={error} />

      <section className="panel flush">
        <table>
          <thead><tr><th>Name</th><th>Role</th><th>Last login</th><th>Status</th><th /></tr></thead>
          <tbody>
            {data?.map((a) => {
              const self = a._id === me.id;
              return (
                <tr key={a._id} className={a.isActive ? '' : 'inactive'}>
                  <td><strong>{a.name}</strong>{self && ' (you)'}<small className="block mono">{a.username}</small></td>
                  <td>
                    <select
                      aria-label={`Role of ${a.username}`}
                      value={a.role}
                      disabled={self}
                      onChange={(e) => run(() => api(`/admins/${a._id}`, { method: 'PATCH', body: { role: e.target.value } }), 'Role changed.')}
                    >
                      {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                    </select>
                  </td>
                  <td>{fmtDateTime(a.lastLoginAt)}</td>
                  <td><Badge status={a.isActive ? 'active' : 'inactive'}>{a.isActive ? 'Active' : 'Disabled'}</Badge></td>
                  <td className="actions">
                    {resetting === a._id ? (
                      <form className="inline" onSubmit={(e) => resetPassword(e, a)}>
                        <input name="password" type="password" required minLength={8} placeholder="New password" aria-label="New password" autoComplete="new-password" />
                        <button className="btn-primary">Set</button>
                        <button type="button" className="btn" onClick={() => setResetting(null)}>Cancel</button>
                      </form>
                    ) : (
                      <>
                        {!self && <button type="button" className="btn" onClick={() => setResetting(a._id)}>Reset password</button>}
                        {!self && (
                          <button
                            type="button"
                            className="btn"
                            onClick={() => run(() => api(`/admins/${a._id}`, { method: 'PATCH', body: { isActive: !a.isActive } }), a.isActive ? 'Admin disabled.' : 'Admin enabled.')}
                          >
                            {a.isActive ? 'Disable' : 'Enable'}
                          </button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </>
  );
}
