import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, useLoad } from '../api.js';
import { Notice, Select, Waiting, toOptions } from '../components/ui.jsx';

// Shrink the picked image to a small JPEG so it fits in the student record.
async function toPhoto(file) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 240 / Math.max(img.width, img.height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * scale), height: Math.round(img.height * scale) });
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

export default function StudentForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const existing = useLoad(id ? `/students/${id}` : null);
  const departments = useLoad('/departments');
  const [photo, setPhoto] = useState(); // undefined = unchanged, '' = removed
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Wait for options too: an uncontrolled <select> only applies defaultValue on first render.
  if ((id && !existing.data) || !departments.data) return <Waiting error={existing.error || departments.error} />;
  const s = existing.data;
  const shownPhoto = photo ?? s?.photo;

  async function onPickPhoto(e) {
    const file = e.target.files[0];
    if (!file) return;
    try {
      setPhoto(await toPhoto(file));
    } catch {
      setError('That file is not an image the browser can read');
    }
  }

  async function onSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = { ...Object.fromEntries(new FormData(e.currentTarget)), ...(photo !== undefined && { photo }) };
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
        <Select
          label="Department"
          name="department"
          required
          defaultValue={s?.department?._id ?? ''}
          options={toOptions(departments.data, (d) => `${d.code} · ${d.name}`)}
          empty={<>No departments yet. <Link to="/departments">Add one first.</Link></>}
        />
        <label>Batch<input name="batch" required defaultValue={s?.batch} placeholder="2024" /></label>
        <label>Section<input name="section" required defaultValue={s?.section} placeholder="A" /></label>
        <label><span>Email <small>optional</small></span><input name="email" type="email" defaultValue={s?.email} /></label>
        <label><span>Phone <small>optional</small></span><input name="phone" type="tel" defaultValue={s?.phone} /></label>
        <div className="photo-field">
          <span className="label">Photo <small>optional</small></span>
          {shownPhoto ? <img className="avatar large" src={shownPhoto} alt="Student" /> : <span className="avatar large empty" aria-hidden="true" />}
          <label className="btn">
            {shownPhoto ? 'Change photo' : 'Choose photo'}
            <input type="file" accept="image/*" onChange={onPickPhoto} className="visually-hidden" />
          </label>
          {shownPhoto && <button type="button" className="btn" onClick={() => setPhoto('')}>Remove</button>}
        </div>
        <div className="form-actions">
          <Notice error={error} />
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : id ? 'Save changes' : 'Add student'}</button>
          <Link className="btn" to={id ? `/students/${id}` : '/students'}>Cancel</Link>
        </div>
      </form>
    </>
  );
}
