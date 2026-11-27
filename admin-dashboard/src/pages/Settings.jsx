import { useState } from 'react';
import { api, useLoad } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Notice, Waiting } from '../components/ui.jsx';

const METHODS = [
  { key: 'rfid', label: 'RFID card' },
  { key: 'fingerprint', label: 'Fingerprint' },
  { key: 'face', label: 'Face recognition' },
];

export default function Settings() {
  const { admin } = useAuth();
  const canEdit = admin.role === 'superadmin';
  const { data, error, reload } = useLoad('/settings');
  const [message, setMessage] = useState({});

  if (!data) return <Waiting error={error} />;

  async function onSubmit(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = {
      methods: Object.fromEntries(METHODS.map((m) => [m.key, f.has(`method-${m.key}`)])),
      multiFactor: { enabled: f.has('mf-enabled'), factors: METHODS.filter((m) => f.has(`mf-${m.key}`)).map((m) => m.key) },
      lateAfterMinutes: Number(f.get('lateAfterMinutes')),
    };
    try {
      await api('/settings', { method: 'PUT', body });
      setMessage({ success: 'Settings saved. Terminals pick them up with their next heartbeat.' });
      reload();
    } catch (err) {
      setMessage({ error: err.message });
    }
  }

  return (
    <>
      <header className="page-head">
        <h1>Attendance settings</h1>
        {!canEdit && <p>Only a super admin can change these.</p>}
      </header>

      <form className="settings" onSubmit={onSubmit} key={data.updatedAt}>
        <fieldset className="panel" disabled={!canEdit}>
          <legend>Methods students may use</legend>
          {METHODS.map((m) => (
            <label key={m.key} className="check">
              <input type="checkbox" name={`method-${m.key}`} defaultChecked={data.methods[m.key]} />
              {m.label}
            </label>
          ))}
        </fieldset>

        <fieldset className="panel" disabled={!canEdit}>
          <legend>Multi-factor</legend>
          <label className="check">
            <input type="checkbox" name="mf-enabled" defaultChecked={data.multiFactor.enabled} />
            Require more than one method for a check-in
          </label>
          <p className="hint">Tick the methods that must all succeed within two minutes, for example card + fingerprint.</p>
          <div className="checks-row">
            {METHODS.map((m) => (
              <label key={m.key} className="check">
                <input type="checkbox" name={`mf-${m.key}`} defaultChecked={data.multiFactor.factors.includes(m.key)} />
                {m.label}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="panel" disabled={!canEdit}>
          <legend>Late threshold</legend>
          <label>
            Minutes after the session starts
            <input type="number" name="lateAfterMinutes" min="0" max="180" required defaultValue={data.lateAfterMinutes} />
          </label>
          <p className="hint">A check-in after this counts as late. Times always come from the server clock.</p>
        </fieldset>

        <Notice {...message} />
        {canEdit && <button className="btn-primary">Save settings</button>}
      </form>
    </>
  );
}
