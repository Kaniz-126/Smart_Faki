import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, qs, useLoad } from '../api.js';
import { Badge, METHOD_LABEL, Notice, Pager, Select, STATUS_LABEL, classLabel, fmtTime } from '../components/ui.jsx';
import { FilterFields } from './Reports.jsx';

function CorrectRow({ record, onDone, onCancel }) {
  const [error, setError] = useState('');
  async function save(e) {
    e.preventDefault();
    try {
      onDone(await api(`/attendance/${record._id}`, { method: 'PATCH', body: Object.fromEntries(new FormData(e.currentTarget)) }));
    } catch (err) {
      setError(err.message);
    }
  }
  return (
    <form className="correct" onSubmit={save}>
      <Select label="New status" name="status" required defaultValue={record.status} options={Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))} />
      <label className="grow">Reason<input name="note" required maxLength={300} placeholder="e.g. Medical certificate submitted" /></label>
      <button className="btn-primary">Save</button>
      <button type="button" className="btn" onClick={onCancel}>Cancel</button>
      <Notice error={error} />
    </form>
  );
}

export default function History() {
  const [params, setParams] = useSearchParams();
  const filters = Object.fromEntries(params);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null);
  const { data, error, reload } = useLoad(`/attendance${qs({ ...filters, page })}`);

  function onFilter(e) {
    e.preventDefault();
    setParams(Object.fromEntries([...new FormData(e.currentTarget)].filter(([, v]) => v)));
    setPage(1);
  }

  return (
    <>
      <header className="page-head">
        <h1>Attendance history</h1>
        <Link className="btn" to={`/reports${qs(filters)}`}>Summarise in Reports</Link>
      </header>

      <form className="toolbar" onSubmit={onFilter} key={params.toString()}>
        <FilterFields values={filters} />
        <button className="btn">Apply</button>
      </form>

      <Notice error={error} />
      <section className="panel flush">
        <table>
          <thead>
            <tr><th>Date</th><th>Time</th><th>Student</th><th>Class</th><th>Method</th><th>Status</th><th /></tr>
          </thead>
          <tbody>
            {data?.items.map((a) =>
              editing === a._id ? (
                <tr key={a._id}>
                  <td colSpan={7}>
                    <strong>{a.student?.fullName}</strong> · {a.attendanceDate} · {classLabel(a.class)}
                    <CorrectRow record={a} onCancel={() => setEditing(null)} onDone={() => { setEditing(null); reload(); }} />
                  </td>
                </tr>
              ) : (
                <tr key={a._id}>
                  <td>{a.attendanceDate}</td>
                  <td>{fmtTime(a.checkInTime)}</td>
                  <td>
                    <Link to={`/students/${a.student?._id}`}>{a.student?.fullName}</Link>
                    <small className="block mono">{a.student?.studentId}</small>
                  </td>
                  <td>{classLabel(a.class)}</td>
                  <td>{a.methods.map((m) => METHOD_LABEL[m]).join(' + ') || '—'}{a.device && <small className="block">{a.device.deviceId}</small>}</td>
                  <td>
                    <Badge status={a.status} />
                    {a.correctedBy && <small className="block muted">Corrected by {a.correctedBy.name}: {a.correctionNote}</small>}
                  </td>
                  <td className="actions"><button type="button" className="btn" onClick={() => setEditing(a._id)}>Correct</button></td>
                </tr>
              )
            )}
          </tbody>
        </table>
        {data && !data.items.length && <p className="empty-row">No records match these filters.</p>}
      </section>
      <Pager data={data} page={page} onPage={setPage} />
    </>
  );
}
