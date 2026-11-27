import { useEffect, useState } from 'react';
import { api, useLive, useLoad } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Badge, Notice, Select, fmtDateTime } from '../components/ui.jsx';

const MODULES = ['rfid', 'fingerprint', 'oled', 'rtc', 'tft', 'wifi', 'camera'];

export default function Devices() {
  const { admin } = useAuth();
  const canManage = admin.role === 'superadmin';
  const { data, error, reload } = useLoad('/devices');
  const [secret, setSecret] = useState(null); // { deviceId, apiKey } shown once
  const [message, setMessage] = useState({});

  useLive({ device: reload });
  useEffect(() => {
    const t = setInterval(reload, 10_000); // offline is detected by silence, so poll
    return () => clearInterval(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(fn) {
    try {
      await fn();
      setMessage({});
      reload();
    } catch (err) {
      setMessage({ error: err.message });
    }
  }

  const add = (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    run(async () => {
      const r = await api('/devices', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
      setSecret({ deviceId: r.device.deviceId, apiKey: r.apiKey });
      form.reset();
    });
  };

  const rotate = (d) =>
    window.confirm(`Make a new key for ${d.deviceId}? The old key stops working at once, so the device must be updated.`) &&
    run(async () => {
      const r = await api(`/devices/${d._id}/rotate-key`, { method: 'POST' });
      setSecret({ deviceId: d.deviceId, apiKey: r.apiKey });
    });

  const remove = (d) =>
    window.confirm(`Remove ${d.deviceId}? Its API key will stop working at once.`) &&
    run(async () => {
      await api(`/devices/${d._id}`, { method: 'DELETE' });
      if (secret?.deviceId === d.deviceId) setSecret(null);
    });

  return (
    <>
      <header className="page-head">
        <h1>Devices</h1>
        <p>Refreshes every 10 seconds. A device is offline after 30 seconds without a heartbeat.</p>
      </header>

      {secret && (
        <section className="panel callout" role="status">
          <h2>API key for {secret.deviceId}</h2>
          <p>Copy it into the device configuration now. It is not stored in readable form and will not be shown again.</p>
          <code className="secret">{secret.apiKey}</code>
          <div className="head-actions">
            <button type="button" className="btn" onClick={() => navigator.clipboard.writeText(secret.apiKey)}>Copy</button>
            <button type="button" className="btn" onClick={() => setSecret(null)}>I saved it</button>
          </div>
        </section>
      )}

      {canManage && (
        <form className="panel toolbar" onSubmit={add}>
          <label>Device ID<input name="deviceId" required placeholder="TERMINAL-001" size={14} /></label>
          <label className="grow">Name<input name="name" required placeholder="Room 301 entrance" /></label>
          <Select label="Type" name="type" required defaultValue="terminal" options={[{ value: 'terminal', label: 'ESP32 terminal' }, { value: 'face-service', label: 'Face recognition service' }]} />
          <button className="btn-primary">Register device</button>
        </form>
      )}
      <Notice {...message} />
      <Notice error={error} />

      <section className="panel flush">
        <table>
          <thead><tr><th>Device</th><th>Status</th><th>Last heartbeat</th><th>IP / firmware</th><th>Modules</th>{canManage && <th />}</tr></thead>
          <tbody>
            {data?.map((d) => (
              <tr key={d._id} className={d.isActive ? '' : 'inactive'}>
                <td>
                  <strong>{d.name}</strong>
                  <small className="block mono">{d.deviceId} · {d.type === 'terminal' ? 'Terminal' : 'Face service'}</small>
                </td>
                <td>
                  {d.isActive ? <Badge status={d.online ? 'online' : 'offline'}>{d.online ? 'Online' : 'Offline'}</Badge> : <Badge status="inactive">Disabled</Badge>}
                </td>
                <td>{fmtDateTime(d.lastHeartbeat)}</td>
                <td className="mono">{d.ipAddress || '—'}<small className="block">{d.firmwareVersion || '—'}</small></td>
                <td>
                  <span className="chips">
                    {MODULES.filter((m) => d.modules?.[m]).map((m) => (
                      <span key={m} className={`chip ${d.modules[m] === 'ok' ? 'on' : 'bad'}`} title={d.modules[m]}>{m.toUpperCase()} {d.modules[m] !== 'ok' && d.modules[m]}</span>
                    ))}
                    {!Object.keys(d.modules ?? {}).length && <span className="muted">Not reported</span>}
                  </span>
                </td>
                {canManage && (
                  <td className="actions">
                    <button type="button" className="btn" onClick={() => rotate(d)}>New key</button>
                    <button type="button" className="btn" onClick={() => run(() => api(`/devices/${d._id}`, { method: 'PATCH', body: { isActive: !d.isActive } }))}>
                      {d.isActive ? 'Disable' : 'Enable'}
                    </button>
                    <button type="button" className="btn btn-danger" onClick={() => remove(d)}>Remove</button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {data && !data.length && <p className="empty-row">No devices yet. Register the ESP32 terminal and the face service.</p>}
      </section>
      <p className="hint">No hardware yet? Test with the simulator: <code>npm run device -- TERMINAL-001 &lt;key&gt; heartbeat</code> in the backend folder.</p>
    </>
  );
}
