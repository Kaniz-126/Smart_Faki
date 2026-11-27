import { useState } from 'react';
import { qs, useLoad } from '../api.js';
import { Notice, Pager, Select, fmtDateTime } from '../components/ui.jsx';

const AREAS = ['auth', 'student', 'enrollment', 'attendance', 'session', 'department', 'course', 'class', 'device', 'settings', 'admin'];

// Short readable form of the details object.
const describe = (d) =>
  d && typeof d === 'object'
    ? Object.entries(d).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · ')
    : '';

export default function Audit() {
  const [action, setAction] = useState('');
  const [page, setPage] = useState(1);
  const { data, error } = useLoad(`/audit${qs({ action, page })}`);

  return (
    <>
      <header className="page-head">
        <h1>Audit log</h1>
        <p>Every login, change, enrollment and correction, newest first.</p>
      </header>
      <div className="toolbar">
        <Select
          label="Area"
          name="action"
          value={action}
          onChange={(e) => { setAction(e.target.value); setPage(1); }}
          options={AREAS.map((a) => ({ value: `${a}.`, label: a[0].toUpperCase() + a.slice(1) }))}
        />
      </div>
      <Notice error={error} />
      <section className="panel flush">
        <table>
          <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Details</th><th>IP</th></tr></thead>
          <tbody>
            {data?.items.map((l) => (
              <tr key={l._id}>
                <td>{fmtDateTime(l.createdAt)}</td>
                <td>{l.actor?.name ?? <span className="muted">Device / system</span>}</td>
                <td className="mono">{l.action}</td>
                <td className="details">{describe(l.details)}</td>
                <td className="mono">{l.ip?.replace(/^::ffff:/, '')}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && !data.items.length && <p className="empty-row">Nothing logged yet.</p>}
      </section>
      <Pager data={data} page={page} onPage={setPage} />
    </>
  );
}
