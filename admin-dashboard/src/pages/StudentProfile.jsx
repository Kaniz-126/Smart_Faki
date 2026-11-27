import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, useLoad } from '../api.js';
import { Badge, METHOD_LABEL, Notice, Waiting, classLabel, fmtDateTime, fmtTime } from '../components/ui.jsx';

export default function StudentProfile() {
  const { id } = useParams();
  const student = useLoad(`/students/${id}`);
  const history = useLoad(`/attendance?student=${id}&limit=50`);
  const report = useLoad(`/reports?student=${id}&groupBy=student`);
  const [error, setError] = useState('');

  const s = student.data;
  if (!s) return <Waiting error={student.error} />;
  const e = s.enrollment ?? {};
  const stats = report.data?.[0];

  async function setStatus(status) {
    const warn = {
      inactive: 'Deactivate? The student cannot mark attendance until reactivated.',
      archived: 'Archive this student? Their card and fingerprint slot are released for reuse. Attendance history is kept. This cannot be undone.',
    }[status];
    if (warn && !window.confirm(warn)) return;
    try {
      await api(`/students/${id}/status`, { method: 'PATCH', body: { status } });
      student.reload();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <header className="page-head">
        {s.photo && <img className="avatar" src={s.photo} alt="" />}
        <h1>{s.fullName}</h1>
        <p className="mono">{s.studentId}</p>
        <Badge status={s.status}>{s.status[0].toUpperCase() + s.status.slice(1)}</Badge>
        {s.status !== 'archived' && (
          <div className="head-actions">
            <Link className="btn" to={`/students/${id}/edit`}>Edit</Link>
            {s.status === 'active' ? (
              <button type="button" className="btn" onClick={() => setStatus('inactive')}>Deactivate</button>
            ) : (
              <button type="button" className="btn" onClick={() => setStatus('active')}>Activate</button>
            )}
            <button type="button" className="btn btn-danger" onClick={() => setStatus('archived')}>Archive</button>
          </div>
        )}
      </header>
      <Notice error={error} />

      <div className="split">
        <section className="panel">
          <h2>Details</h2>
          <dl className="facts">
            <div><dt>Department</dt><dd>{s.department?.code} · {s.department?.name}</dd></div>
            <div><dt>Batch / Section</dt><dd>{s.batch} / {s.section}</dd></div>
            <div><dt>Email</dt><dd>{s.email || '—'}</dd></div>
            <div><dt>Phone</dt><dd>{s.phone || '—'}</dd></div>
            <div><dt>Attendance rate</dt><dd>{stats ? `${stats.rate}% of ${stats.total} sessions` : '—'}</dd></div>
          </dl>
        </section>

        <section className="panel">
          <h2>Biometric enrollment</h2>
          <dl className="facts">
            <div><dt>RFID card</dt><dd>{e.rfidUid ? `Enrolled ${fmtDateTime(e.rfidAt)}` : 'Not enrolled'}</dd></div>
            <div><dt>Fingerprint</dt><dd>{e.fingerprintId != null ? `Slot ${e.fingerprintId} on ${e.fingerprintSensor}` : 'Not enrolled'}</dd></div>
            <div><dt>Face</dt><dd>{e.faceAt ? `Enrolled ${fmtDateTime(e.faceAt)}` : 'Not enrolled'}</dd></div>
          </dl>
          {s.status === 'active' && <Link className="btn" to={`/enrollment?student=${id}`}>Open enrollment</Link>}
        </section>
      </div>

      <section className="panel flush">
        <h2 className="pad">Attendance history</h2>
        <table>
          <thead><tr><th>Date</th><th>Time</th><th>Class</th><th>Method</th><th>Status</th></tr></thead>
          <tbody>
            {history.data?.items.map((a) => (
              <tr key={a._id}>
                <td>{a.attendanceDate}</td>
                <td>{fmtTime(a.checkInTime)}</td>
                <td>{classLabel(a.class)}</td>
                <td>{a.methods.map((m) => METHOD_LABEL[m]).join(' + ') || '—'}</td>
                <td><Badge status={a.status} />{a.correctionNote && <small className="muted"> · {a.correctionNote}</small>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {history.data && !history.data.items.length && <p className="empty-row">No attendance yet.</p>}
      </section>
    </>
  );
}
