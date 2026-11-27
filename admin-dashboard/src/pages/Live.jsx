import { useState } from 'react';
import { Link } from 'react-router';
import { api, useLive, useLoad } from '../api.js';
import { Badge, METHOD_LABEL, Notice, STATUS_LABEL, Select, classLabel, fmtTime, toOptions } from '../components/ui.jsx';

const RESULT_TEXT = {
  marked: 'Checked in',
  already_marked: 'Already checked in',
  duplicate_event: 'Repeated event ignored',
  unknown: 'Not recognised',
  inactive: 'Student is inactive',
  method_disabled: 'Method is turned off',
  no_session: 'No open session for this student',
  need_more_factors: 'Waiting for the next factor',
  manual: 'Marked by admin',
};

export default function Live() {
  const sessions = useLoad('/sessions?status=open');
  const classes = useLoad('/classes');
  const [feed, setFeed] = useState([]);
  const [error, setError] = useState('');
  const [marking, setMarking] = useState(null); // session id with the manual form open

  useLive({
    verification: (v) => setFeed((f) => [{ ...v, key: `${v.at}-${Math.random()}` }, ...f].slice(0, 50)),
    attendance: sessions.reload,
    session: sessions.reload,
  });

  async function openSession(e) {
    e.preventDefault();
    const form = e.currentTarget;
    setError('');
    try {
      await api('/sessions', { method: 'POST', body: { class: new FormData(form).get('class') } });
      form.reset();
      sessions.reload();
    } catch (err) {
      setError(err.message);
    }
  }

  async function markManually(e, s) {
    e.preventDefault();
    const form = e.currentTarget;
    try {
      const r = await api('/attendance/manual', { method: 'POST', body: { session: s._id, ...Object.fromEntries(new FormData(form)) } });
      setError('');
      setFeed((f) => [{ key: r._id, result: 'manual', student: r.student, status: r.status, method: 'manual', device: 'dashboard', at: new Date() }, ...f]);
      form.reset();
    } catch (err) {
      setError(err.message);
    }
  }

  async function close(s) {
    if (!window.confirm(`Close ${classLabel(s.class)}? Students who have not checked in will be marked absent.`)) return;
    try {
      const r = await api(`/sessions/${s._id}/close`, { method: 'POST' });
      setError('');
      window.alert(`Session closed. ${r.absent} student(s) marked absent.`);
      sessions.reload();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <header className="page-head">
        <h1>Live attendance</h1>
        <p><span className="live-dot" aria-hidden="true" /> Updates as students check in</p>
      </header>
      <Notice error={error || sessions.error || classes.error} />

      <div className="split">
        <section className="panel" aria-labelledby="feed-title">
          <h2 id="feed-title">Terminal activity</h2>
          {feed.length ? (
            <ul className="feed">
              {feed.map((v) => (
                <li key={v.key} className={['marked', 'manual'].includes(v.result) ? '' : 'feed-warn'}>
                  <time>{fmtTime(v.at)}</time>
                  <span className="feed-main">
                    {v.student ? `${v.student.fullName} (${v.student.studentId})` : 'Unknown'}
                    <small>
                      {RESULT_TEXT[v.result] ?? v.result}
                      {v.remaining?.length ? `: ${v.remaining.map((m) => METHOD_LABEL[m]).join(', ')}` : ''} · {METHOD_LABEL[v.method]} at {v.device}
                    </small>
                  </span>
                  {v.status && <Badge status={v.status} />}
                </li>
              ))}
            </ul>
          ) : (
            <div className="empty-state">
              <p>Waiting for scans.</p>
              <p className="muted">Every card, fingerprint and face read appears here, including rejected ones.</p>
            </div>
          )}
        </section>

        <div className="side">
          <form className="panel stack" onSubmit={openSession}>
            <h2>Open a session</h2>
            <Select
              label="Class"
              name="class"
              required
              defaultValue=""
              options={toOptions(classes.data, classLabel)}
              empty={classes.data && <>No active classes. <Link to="/classes">Create one first.</Link></>}
            />
            <button className="btn-primary">Open session now</button>
            <p className="hint">The start time is now. Check-ins after the late threshold count as late.</p>
          </form>

          <section className="panel">
            <h2>Open sessions</h2>
            {sessions.data?.length ? (
              <ul className="session-list">
                {sessions.data.map((s) => (
                  <li key={s._id}>
                    <span>
                      <strong>{classLabel(s.class)}</strong>
                      <small>Started {fmtTime(s.startTime)} · {s.counts.present} present · {s.counts.late} late</small>
                    </span>
                    <span className="head-actions">
                      <button type="button" className="btn" aria-expanded={marking === s._id} onClick={() => setMarking(marking === s._id ? null : s._id)}>
                        Mark manually
                      </button>
                      <button type="button" className="btn" onClick={() => close(s)}>Close</button>
                    </span>
                    {marking === s._id && (
                      <form className="manual" onSubmit={(e) => markManually(e, s)}>
                        <label>Student ID<input name="studentId" required placeholder="CSE-001" size={10} /></label>
                        <Select
                          label="Status"
                          name="status"
                          required
                          defaultValue="present"
                          options={Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))}
                        />
                        <label className="grow">Reason<input name="note" required maxLength={300} placeholder="Forgot card" /></label>
                        <button className="btn-primary">Save</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">No session is open. Students cannot check in until one is.</p>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
