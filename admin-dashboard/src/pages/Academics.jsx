import { useState } from 'react';
import { Link } from 'react-router';
import { api, useLoad } from '../api.js';
import { Badge, Notice, Select, Waiting, classLabel, toOptions } from '../components/ui.jsx';

// One list + one form (add or edit) for departments, courses and classes.
function Resource({ title, path, fields, columns, rowActions }) {
  const { data, error, reload } = useLoad(path);
  const [editing, setEditing] = useState(null);
  const [message, setMessage] = useState({});

  async function onSubmit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    try {
      await api(editing ? `${path}/${editing._id}` : path, { method: editing ? 'PATCH' : 'POST', body: Object.fromEntries(new FormData(form)) });
      setMessage({ success: editing ? 'Saved.' : 'Added.' });
      setEditing(null);
      form.reset();
      reload();
    } catch (err) {
      setMessage({ error: err.message });
    }
  }

  async function toggle(row) {
    try {
      await api(`${path}/${row._id}`, { method: 'PATCH', body: { isActive: !row.isActive } });
      reload();
    } catch (err) {
      setMessage({ error: err.message });
    }
  }

  return (
    <>
      <header className="page-head"><h1>{title}</h1></header>

      <form className="panel toolbar" onSubmit={onSubmit} key={editing?._id ?? 'new'}>
        {fields.map((f) =>
          f.options ? (
            <Select
              key={f.name}
              label={f.label}
              name={f.name}
              required
              defaultValue={editing ? (editing[f.name]?._id ?? editing[f.name]) : ''}
              // Keep the current choice visible when editing a row whose parent was deactivated.
              options={editing && !f.options.some((o) => o.value === (editing[f.name]?._id ?? editing[f.name])) && editing[f.name]?._id
                ? [{ value: editing[f.name]._id, label: `${editing[f.name].code} (inactive)` }, ...f.options]
                : f.options}
              empty={f.empty}
            />
          ) : (
            <label key={f.name} className={f.grow ? 'grow' : undefined}>
              {f.label}
              <input name={f.name} required defaultValue={editing?.[f.name]} placeholder={f.placeholder} size={f.size} />
            </label>
          )
        )}
        <button className="btn-primary">{editing ? 'Save' : 'Add'}</button>
        {editing && <button type="button" className="btn" onClick={() => setEditing(null)}>Cancel</button>}
      </form>
      <Notice {...message} />
      <Notice error={error} />

      <section className="panel flush">
        <table>
          <thead><tr>{columns.map((c) => <th key={c.label}>{c.label}</th>)}<th>Status</th><th /></tr></thead>
          <tbody>
            {data?.map((row) => (
              <tr key={row._id} className={row.isActive ? '' : 'inactive'}>
                {columns.map((c) => <td key={c.label}>{c.render(row)}</td>)}
                <td><Badge status={row.isActive ? 'active' : 'inactive'}>{row.isActive ? 'Active' : 'Inactive'}</Badge></td>
                <td className="actions">
                  {rowActions?.(row)}
                  <button type="button" className="btn" onClick={() => setEditing(row)}>Edit</button>
                  <button type="button" className="btn" onClick={() => toggle(row)}>{row.isActive ? 'Deactivate' : 'Activate'}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && !data.length && <p className="empty-row">Nothing added yet.</p>}
      </section>
    </>
  );
}

export function Departments() {
  return (
    <Resource
      title="Departments"
      path="/departments"
      fields={[{ name: 'code', label: 'Code', placeholder: 'CSE', size: 8 }, { name: 'name', label: 'Name', placeholder: 'Computer Science & Engineering', grow: true }]}
      columns={[{ label: 'Code', render: (r) => <span className="mono">{r.code}</span> }, { label: 'Name', render: (r) => r.name }]}
    />
  );
}

export function Courses() {
  const departments = useLoad('/departments');
  if (!departments.data) return <Waiting error={departments.error} />;
  return (
    <Resource
      title="Courses"
      path="/courses"
      fields={[
        { name: 'code', label: 'Code', placeholder: 'CSE-101', size: 10 },
        { name: 'title', label: 'Title', placeholder: 'Structured Programming', grow: true },
        {
          name: 'department',
          label: 'Department',
          options: toOptions(departments.data, (d) => d.code),
          empty: <>No active departments. <Link to="/departments">Add one first.</Link></>,
        },
      ]}
      columns={[
        { label: 'Code', render: (r) => <span className="mono">{r.code}</span> },
        { label: 'Title', render: (r) => r.title },
        { label: 'Department', render: (r) => r.department?.code },
      ]}
    />
  );
}

export function Classes() {
  const courses = useLoad('/courses');
  const [error, setError] = useState('');
  if (!courses.data) return <Waiting error={courses.error} />;

  async function openSession(row) {
    try {
      await api('/sessions', { method: 'POST', body: { class: row._id } });
      setError('');
      window.alert(`Session opened for ${classLabel(row)}. Students can check in now.`);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <Notice error={error} />
      <Resource
        title="Classes & sessions"
        path="/classes"
        fields={[
          {
            name: 'course',
            label: 'Course',
            options: toOptions(courses.data, (c) => `${c.code} · ${c.title}`),
            empty: <>No active courses. <Link to="/courses">Add one first.</Link></>,
          },
          { name: 'batch', label: 'Batch', placeholder: '2024', size: 6 },
          { name: 'section', label: 'Section', placeholder: 'A', size: 4 },
        ]}
        columns={[
          { label: 'Course', render: (r) => <><span className="mono">{r.course?.code}</span> {r.course?.title}</> },
          { label: 'Department', render: (r) => r.course?.department?.code },
          { label: 'Batch / Sec', render: (r) => `${r.batch} / ${r.section}` },
        ]}
        rowActions={(r) => r.isActive && <button type="button" className="btn" onClick={() => openSession(r)}>Open session</button>}
      />
      <p className="hint">A class's students are the active students of the course's department with the same batch and section. Close sessions from Live attendance.</p>
    </>
  );
}
