import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, qs, useLoad } from '../api.js';
import { Notice, Waiting, fmtDateTime } from '../components/ui.jsx';
import { EnrollmentChips } from './Students.jsx';

const METHODS = [
  { key: 'rfid', label: 'RFID card', device: 'terminal', prompt: 'Ask the student to tap their card on', done: (e) => e.rfidUid && `Enrolled ${fmtDateTime(e.rfidAt)}` },
  { key: 'fingerprint', label: 'Fingerprint', device: 'terminal', prompt: 'Ask the student to place the same finger on the sensor twice at', done: (e) => e.fingerprintId != null && `Slot ${e.fingerprintId} on ${e.fingerprintSensor}` },
  { key: 'face', label: 'Face', device: 'face-service', prompt: 'Ask the student to look straight at the webcam of', done: (e) => e.faceAt && `Enrolled ${fmtDateTime(e.faceAt)}` },
];

function StudentPicker({ onPick }) {
  const [q, setQ] = useState('');
  const results = useLoad(q.trim().length >= 2 ? `/students${qs({ q, status: 'active', limit: 8 })}` : null);
  return (
    <section className="panel">
      <h2>Choose a student</h2>
      <label>
        Search by ID or name
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type at least 2 characters" autoFocus />
      </label>
      <ul className="pick-list">
        {results.data?.items.map((s) => (
          <li key={s._id}>
            <button type="button" onClick={() => onPick(s._id)}>
              <span className="mono">{s.studentId}</span> {s.fullName}
              <EnrollmentChips e={s.enrollment} />
            </button>
          </li>
        ))}
      </ul>
      {results.data && !results.data.items.length && <p className="muted">No active student matches.</p>}
    </section>
  );
}

export default function Enrollment() {
  const [params, setParams] = useSearchParams();
  const studentId = params.get('student');
  const student = useLoad(studentId ? `/students/${studentId}` : null);
  const devices = useLoad('/devices');
  const [deviceIds, setDeviceIds] = useState({});
  const [command, setCommand] = useState(null); // { device, method, data }
  const [error, setError] = useState('');

  // Follow the running command until the device reports back.
  useEffect(() => {
    if (command?.data.status !== 'pending') return undefined;
    const t = setInterval(async () => {
      try {
        const data = await api(`/enrollment/${command.device._id}`);
        if (data?.id === command.data.id && data.status !== 'pending') {
          setCommand((c) => ({ ...c, data }));
          student.reload();
        }
      } catch (err) {
        setError(err.message);
      }
    }, 2000);
    return () => clearInterval(t);
  }, [command]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!studentId) {
    return (
      <>
        <header className="page-head"><h1>Biometric enrollment</h1></header>
        <StudentPicker onPick={(id) => setParams({ student: id })} />
      </>
    );
  }

  const s = student.data;
  if (!s) return <Waiting error={student.error} />;
  const e = s.enrollment ?? {};
  const active = (devices.data ?? []).filter((d) => d.isActive);
  const busy = command?.data.status === 'pending';

  async function start(method) {
    const device = active.find((d) => d._id === (deviceIds[method.device] ?? active.find((x) => x.type === method.device)?._id));
    if (!device) return setError(`No ${method.device === 'terminal' ? 'terminal' : 'face service'} registered.`);
    if (method.done(e) && !window.confirm(`${s.fullName} already has ${method.label.toLowerCase()} enrolled. Replace it?`)) return;
    setError('');
    try {
      const data = await api('/enrollment', { method: 'POST', body: { student: s._id, device: device._id, method: method.key } });
      setCommand({ device, method, data });
    } catch (err) {
      setError(err.message);
    }
  }

  async function cancel() {
    await api(`/enrollment/${command.device._id}/cancel`, { method: 'POST' }).catch(() => {});
    setCommand(null);
  }

  return (
    <>
      <header className="page-head">
        <h1>Enroll {s.fullName}</h1>
        <p className="mono">{s.studentId}</p>
        <div className="head-actions">
          <Link className="btn" to={`/students/${s._id}`}>Profile</Link>
          <button type="button" className="btn" onClick={() => { setParams({}); setCommand(null); }}>Choose another student</button>
        </div>
      </header>
      <Notice error={error} />

      {command && (
        <section className={`panel command ${command.data.status}`} aria-live="polite">
          {command.data.status === 'pending' ? (
            <>
              <h2>Waiting for {command.device.name}…</h2>
              <p>{command.method.prompt} <strong>{command.device.deviceId}</strong>.</p>
              {command.data.templateId != null && <p className="muted">Sensor slot {command.data.templateId}. Expires {fmtDateTime(command.data.expiresAt)}.</p>}
              <button type="button" className="btn" onClick={cancel}>Cancel</button>
            </>
          ) : (
            <>
              <h2>{command.data.status === 'done' ? `${command.method.label} enrolled` : `${command.method.label} enrollment ${command.data.status}`}</h2>
              <p>{command.data.message}</p>
              <button type="button" className="btn" onClick={() => setCommand(null)}>Dismiss</button>
            </>
          )}
        </section>
      )}

      <section className="panel flush">
        <table>
          <thead><tr><th>Method</th><th>Current</th><th>Device</th><th /></tr></thead>
          <tbody>
            {METHODS.map((m) => {
              const options = active.filter((d) => d.type === m.device);
              return (
                <tr key={m.key}>
                  <td><strong>{m.label}</strong></td>
                  <td>{m.done(e) || <span className="muted">Not enrolled</span>}</td>
                  <td>
                    {options.length ? (
                      <select
                        aria-label={`Device for ${m.label}`}
                        value={deviceIds[m.device] ?? options[0]._id}
                        onChange={(ev) => setDeviceIds((x) => ({ ...x, [m.device]: ev.target.value }))}
                      >
                        {options.map((d) => <option key={d._id} value={d._id}>{d.name} ({d.online ? 'online' : 'offline'})</option>)}
                      </select>
                    ) : (
                      <span className="muted">None registered · <Link to="/devices">add</Link></span>
                    )}
                  </td>
                  <td className="actions">
                    <button type="button" className="btn" disabled={busy || !options.length} onClick={() => start(m)}>
                      {m.done(e) ? 'Re-enroll' : 'Start'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <p className="hint">Registration is complete when all three are enrolled. Each method can be redone on its own.</p>
    </>
  );
}
