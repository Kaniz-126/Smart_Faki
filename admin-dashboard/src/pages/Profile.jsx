import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Notice } from '../components/ui.jsx';

export default function Profile() {
  const { admin } = useAuth();
  const [message, setMessage] = useState({});

  async function changePassword(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = Object.fromEntries(new FormData(form));
    if (f.newPassword !== f.confirm) return setMessage({ error: 'The two new passwords do not match' });
    try {
      await api('/auth/password', { method: 'POST', body: { currentPassword: f.currentPassword, newPassword: f.newPassword } });
      form.reset();
      setMessage({ success: 'Password changed.' });
    } catch (err) {
      setMessage({ error: err.message });
    }
  }

  return (
    <>
      <header className="page-head">
        <h1>{admin.name}</h1>
        <p>Your admin account</p>
      </header>
      <div className="split">
        <section className="panel">
          <h2>Account</h2>
          <dl className="facts">
            <div><dt>Username</dt><dd>{admin.username}</dd></div>
            <div><dt>Role</dt><dd>{admin.role === 'superadmin' ? 'Super admin' : 'Admin'}</dd></div>
          </dl>
        </section>
        <form className="panel stack" onSubmit={changePassword}>
          <h2>Change password</h2>
          <label>Current password<input type="password" name="currentPassword" required autoComplete="current-password" /></label>
          <label>New password<input type="password" name="newPassword" required minLength={8} autoComplete="new-password" /></label>
          <label>Repeat new password<input type="password" name="confirm" required minLength={8} autoComplete="new-password" /></label>
          <Notice {...message} />
          <button className="btn-primary">Change password</button>
        </form>
      </div>
    </>
  );
}
