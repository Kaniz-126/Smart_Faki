import { useState } from 'react';
import { Link } from 'react-router';
import { qs, useLoad } from '../api.js';
import { Badge, Notice, Pager, Select, toOptions } from '../components/ui.jsx';

export function EnrollmentChips({ e }) {
  return (
    <span className="chips">
      <span className={`chip ${e?.rfidUid ? 'on' : ''}`}>Card</span>
      <span className={`chip ${e?.fingerprintId != null ? 'on' : ''}`}>Finger</span>
      <span className={`chip ${e?.faceAt ? 'on' : ''}`}>Face</span>
    </span>
  );
}

export default function Students() {
  const [filters, setFilters] = useState({});
  const [page, setPage] = useState(1);
  const { data, error, loading } = useLoad(`/students${qs({ ...filters, page })}`);
  const departments = useLoad('/departments').data;

  function onSearch(e) {
    e.preventDefault();
    setFilters(Object.fromEntries(new FormData(e.currentTarget)));
    setPage(1);
  }

  return (
    <>
      <header className="page-head">
        <h1>Students</h1>
        <Link className="btn-primary" to="/students/new">Add student</Link>
      </header>

      <form className="toolbar" onSubmit={onSearch}>
        <label className="grow">
          Search
          <input name="q" type="search" placeholder="Student ID or name" />
        </label>
        <Select label="Department" name="department" options={toOptions(departments, (d) => d.code)} defaultValue="" />
        <label>Batch<input name="batch" size="6" /></label>
        <label>Section<input name="section" size="4" /></label>
        <Select
          label="Status"
          name="status"
          allLabel="Active + inactive"
          defaultValue=""
          options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }, { value: 'archived', label: 'Archived' }]}
        />
        <button className="btn">Apply</button>
      </form>

      <Notice error={error} />
      <section className="panel flush">
        <table>
          <thead>
            <tr><th>Student ID</th><th>Name</th><th>Department</th><th>Batch / Sec</th><th>Enrollment</th><th>Status</th></tr>
          </thead>
          <tbody>
            {data?.items.map((s) => (
              <tr key={s._id}>
                <td className="mono"><Link to={`/students/${s._id}`}>{s.studentId}</Link></td>
                <td>{s.fullName}</td>
                <td>{s.department?.code}</td>
                <td>{s.batch} / {s.section}</td>
                <td><EnrollmentChips e={s.enrollment} /></td>
                <td><Badge status={s.status}>{s.status[0].toUpperCase() + s.status.slice(1)}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && !data.items.length && <p className="empty-row">{loading ? 'Loading…' : 'No students match.'}</p>}
      </section>
      <Pager data={data} page={page} onPage={setPage} />
    </>
  );
}
