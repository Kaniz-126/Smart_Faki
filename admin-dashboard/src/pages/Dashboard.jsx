import { useEffect } from 'react';
import { Link } from 'react-router';
import { useLive, useLoad } from '../api.js';
import { Badge, METHOD_LABEL, Notice, STATUS_LABEL, classLabel, fmtTime } from '../components/ui.jsx';

const STATUSES = ['present', 'late', 'absent', 'excused'];
const MODULES = ['rfid', 'fingerprint', 'oled', 'rtc', 'tft', 'wifi', 'camera'];

export default function Dashboard() {
  const { data, error, reload } = useLoad('/dashboard/summary');
  useLive({ attendance: reload, session: reload, device: reload });
  useEffect(() => {
    const t = setInterval(reload, 15_000); // offline is detected by silence, so refresh periodically
    return () => clearInterval(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = data?.today;
  const total = counts ? STATUSES.reduce((n, s) => n + counts[s], 0) : 0;
  const longDate = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <>
      <header className="page-head">
        <h1>Today</h1>
        <p>{longDate}</p>
      </header>
      <Notice error={error} />

      <section className="register" aria-labelledby="register-title">
        <div className="register-head">
          <h2 id="register-title">
            Attendance across today’s sessions
            {data && <small> · {data.openSessions} open now · <Link to="/live">Live view</Link></small>}
          </h2>
          <p className="register-rate">
            {total ? `${Math.round(((counts.present + counts.late) / total) * 100)}%` : '—'}
            <span>attendance rate</span>
          </p>
        </div>

        <div className={`register-bar${total ? '' : ' empty'}`} role="img" aria-label={total ? 'Share of records by status' : 'No attendance recorded yet'}>
          {total > 0 && STATUSES.filter((s) => counts[s]).map((s) => <span key={s} className={`seg ${s}`} style={{ flexGrow: counts[s] }} />)}
        </div>

        <dl className="register-counts">
          {STATUSES.map((s) => (
            <div key={s}>
              <dt><span className={`dot ${s}`} aria-hidden="true" />{STATUS_LABEL[s]}</dt>
              <dd>{counts ? counts[s] : '—'}</dd>
            </div>
          ))}
        </dl>
        <p className="hint">Absent students are counted when a session is closed.</p>
      </section>

      <div className="split">
        <section className="panel" aria-labelledby="activity-title">
          <h2 id="activity-title">Recent check-ins</h2>
          {data?.recent.length ? (
            <ul className="feed">
              {data.recent.map((a) => (
                <li key={a._id}>
                  <time>{fmtTime(a.checkInTime)}</time>
                  <span className="feed-main">
                    <Link to={`/students/${a.student?._id}`}>{a.student?.fullName}</Link>
                    <small>{a.student?.studentId} · {classLabel(a.class)} · {a.methods.map((m) => METHOD_LABEL[m]).join(' + ')}</small>
                  </span>
                  <Badge status={a.status} />
                </li>
              ))}
            </ul>
          ) : (
            <div className="empty-state">
              <p>No check-ins yet today.</p>
              <p className="muted">They appear here the moment a student scans a card, a finger or their face at a terminal.</p>
            </div>
          )}
        </section>

        <div className="side">
          <section className="panel" aria-labelledby="students-title">
            <h2 id="students-title">Students</h2>
            <dl className="facts">
              <div><dt>Registered</dt><dd>{data?.students.total ?? '—'}</dd></div>
              <div><dt>Active</dt><dd>{data?.students.active ?? '—'}</dd></div>
              <div>
                <dt><Link to="/enrollment">Enrollment incomplete</Link></dt>
                <dd>{data?.students.incomplete ?? '—'}</dd>
              </div>
            </dl>
          </section>

          <section className="panel" aria-labelledby="devices-title">
            <h2 id="devices-title">Devices</h2>
            {data?.devices.length ? (
              <ul className="device-list">
                {data.devices.map((d) => (
                  <li key={d.id}>
                    <span>
                      <strong>{d.name}</strong>
                      <small>{d.deviceId}</small>
                    </span>
                    <Badge status={d.online ? 'online' : 'offline'}>{d.online ? 'Online' : 'Offline'}</Badge>
                    {d.online && (
                      <span className="chips">
                        {MODULES.filter((m) => d.modules?.[m]).map((m) => (
                          <span key={m} className={`chip ${d.modules[m] === 'ok' ? 'on' : 'bad'}`}>{m.toUpperCase()}</span>
                        ))}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="empty-state">
                <p>No devices registered.</p>
                <p className="muted"><Link to="/devices">Add the ESP32 terminal</Link> to see its RFID, fingerprint and display status here.</p>
              </div>
            )}
          </section>
        </div>
      </div>

      {data?.students.total === 0 && (
        <section className="panel setup" aria-labelledby="setup-title">
          <h2 id="setup-title">Getting started</h2>
          <ol>
            <li><Link to="/departments">Add departments</Link>, then <Link to="/courses">courses</Link></li>
            <li><Link to="/students/new">Add students</Link></li>
            <li><Link to="/classes">Create classes</Link> (course + batch + section)</li>
            <li><Link to="/devices">Register the terminal</Link> and <Link to="/enrollment">enroll card, fingerprint and face</Link></li>
            <li><Link to="/live">Open a session</Link> and let students check in</li>
          </ol>
        </section>
      )}
    </>
  );
}
