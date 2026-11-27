import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, useLoad } from '../api.js';
import { Notice, Select, toOptions } from '../components/ui.jsx';

export default function StudentForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const existing = useLoad(id ? `/students/${id}` : null);
  const departments = useLoad('/departments').data;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Wait for options too: an uncontrolled <select> only applies defaultValue on first render.
  if ((id && !existing.data) || !departments) return <Notice error={existing.error} />;
  const s = existing.data;

  async function onSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = Object.fromEntries(new FormData(e.currentTarget));
      const saved = await api(id ? `/students/${id}` : '/students', { method: id ? 'PATCH' : 'POST', body });
      navigate(`/students/${saved._id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <>
      <header className="page-head">
        <h1>{id ? `Edit ${s.fullName}` : 'Add student'}</h1>
      </header>
      <form className="panel form-grid" onSubmit={onSubmit}>
        <label>Student ID<input name="studentId" required defaultValue={s?.studentId} placeholder="CSE-001" /></label>
        <label>Full name<input name="fullName" required defaultValue={s?.fullName} /></label>
        <Select label="Department" name="department" required defaultValue={s?.department?._id ?? ''} options={toOptions(departments, (d) => `${d.code} · ${d.name}`)} />
        <label>Batch<input name="batch" required defaultValue={s?.batch} placeholder="2024" /></label>
        <label>Section<input name="section" required defaultValue={s?.section} placeholder="A" /></label>
        <label>Email <small>optional</small><input name="email" type="email" defaultValue={s?.email} /></label>
        <label>Phone <small>optional</small><input name="phone" type="tel" defaultValue={s?.phone} /></label>
        <div className="form-actions">
          <Notice error={error} />
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : id ? 'Save changes' : 'Add student'}</button>
          <Link className="btn" to={id ? `/students/${id}` : '/students'}>Cancel</Link>
        </div>
      </form>
      {!departments?.length && <p className="hint">No departments yet. <Link to="/departments">Add one first.</Link></p>}
    </>
  );
}
