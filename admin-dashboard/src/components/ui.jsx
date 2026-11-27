// Small shared pieces used across pages.
export const STATUS_LABEL = { present: 'Present', late: 'Late', absent: 'Absent', excused: 'Excused' };
export const METHOD_LABEL = { rfid: 'Card', fingerprint: 'Fingerprint', face: 'Face', manual: 'Manual' };

export const fmtTime = (d) => (d ? new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '—');
export const fmtDateTime = (d) =>
  d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
export const classLabel = (c) => (c?.course ? `${c.course.code} · Batch ${c.batch} · Sec ${c.section}` : '—');
export const today = () => new Date().toLocaleDateString('en-CA');

export function Badge({ status, children }) {
  return <span className={`badge ${status}`}>{children ?? STATUS_LABEL[status] ?? status}</span>;
}

export function Notice({ error, success }) {
  if (error) return <p className="notice error" role="alert">{error}</p>;
  if (success) return <p className="notice success" role="status">{success}</p>;
  return null;
}

export function Pager({ data, page, onPage }) {
  if (!data || data.total <= data.limit) return null;
  const pages = Math.ceil(data.total / data.limit);
  return (
    <nav className="pager" aria-label="Pages">
      <button type="button" className="btn" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span>Page {page} of {pages} · {data.total} records</span>
      <button type="button" className="btn" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
    </nav>
  );
}

export function Select({ label, name, options, value, onChange, allLabel = 'All', required, defaultValue }) {
  return (
    <label>
      {label}
      <select name={name} value={value} defaultValue={defaultValue} onChange={onChange} required={required}>
        {!required && <option value="">{allLabel}</option>}
        {required && <option value="" disabled>Choose…</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </label>
  );
}

export const toOptions = (rows, label) => (rows ?? []).filter((r) => r.isActive !== false).map((r) => ({ value: r._id, label: label(r) }));
