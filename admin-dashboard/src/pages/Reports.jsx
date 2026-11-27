import { Link, useSearchParams } from 'react-router';
import { qs, useLoad } from '../api.js';
import { Notice, Select, STATUS_LABEL, Waiting, classLabel, toOptions } from '../components/ui.jsx';

const iso = (d) => d.toLocaleDateString('en-CA');
function presetRange(preset) {
  const now = new Date();
  if (preset === 'today') return { from: iso(now), to: iso(now) };
  if (preset === 'week') return { from: iso(new Date(now.getTime() - 6 * 86_400_000)), to: iso(now) };
  if (preset === 'month') return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: iso(now) };
  return {};
}

// Date, department, course, class and status filters shared by History and Reports.
export function FilterFields({ values }) {
  const lists = [useLoad('/departments'), useLoad('/courses'), useLoad('/classes')];
  const [departments, courses, classes] = lists.map((l) => l.data);
  if (!departments || !courses || !classes) return <Waiting error={lists.find((l) => l.error)?.error} />;
  return (
    <>
      <label>From<input type="date" name="from" defaultValue={values.from} /></label>
      <label>To<input type="date" name="to" defaultValue={values.to} /></label>
      <Select label="Department" name="department" defaultValue={values.department ?? ''} options={toOptions(departments, (d) => d.code)} />
      <Select label="Course" name="course" defaultValue={values.course ?? ''} options={toOptions(courses, (c) => c.code)} />
      <Select label="Class" name="class" defaultValue={values.class ?? ''} options={toOptions(classes, classLabel)} />
      <Select label="Status" name="status" defaultValue={values.status ?? ''} options={Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))} />
    </>
  );
}

const GROUPS = [
  { value: 'date', label: 'Day' },
  { value: 'student', label: 'Student' },
  { value: 'class', label: 'Class' },
  { value: 'course', label: 'Course' },
  { value: 'department', label: 'Department' },
];

function downloadCsv(rows, groupLabel, filters) {
  const head = [groupLabel, 'Present', 'Late', 'Absent', 'Excused', 'Total', 'Rate %'];
  const cell = (v) => `"${String(v).replaceAll('"', '""')}"`;
  const csv = [head, ...rows.map((r) => [r.label, r.present, r.late, r.absent, r.excused, r.total, r.rate])].map((r) => r.map(cell).join(',')).join('\r\n');
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' })), // BOM so Excel reads UTF-8
    download: `attendance-by-${filters.groupBy}-${filters.from || 'all'}-${filters.to || 'all'}.csv`,
  });
  a.click();
  URL.revokeObjectURL(a.href);
}

export default function Reports() {
  const [params, setParams] = useSearchParams();
  const filters = { groupBy: 'date', ...Object.fromEntries(params) };
  const { data, error, loading } = useLoad(`/reports${qs(filters)}`);
  const groupLabel = GROUPS.find((g) => g.value === filters.groupBy)?.label ?? 'Group';

  function onFilter(e) {
    e.preventDefault();
    const { preset, ...form } = Object.fromEntries([...new FormData(e.currentTarget)].filter(([, v]) => v));
    setParams({ ...form, ...presetRange(preset) });
  }

  const totals = (data ?? []).reduce(
    (t, r) => ({ present: t.present + r.present, late: t.late + r.late, absent: t.absent + r.absent, excused: t.excused + r.excused, total: t.total + r.total }),
    { present: 0, late: 0, absent: 0, excused: 0, total: 0 }
  );

  return (
    <>
      <header className="page-head">
        <h1>Reports</h1>
        <div className="head-actions no-print">
          <button type="button" className="btn" disabled={!data?.length} onClick={() => downloadCsv(data, groupLabel, filters)}>Export CSV</button>
          <button type="button" className="btn" disabled={!data?.length} onClick={() => window.print()}>Print / PDF</button>
        </div>
      </header>

      <form className="toolbar no-print" onSubmit={onFilter} key={params.toString()}>
        <Select label="Group by" name="groupBy" required defaultValue={filters.groupBy} options={GROUPS} />
        <Select
          label="Quick range"
          name="preset"
          allLabel="Custom dates"
          defaultValue=""
          options={[{ value: 'today', label: 'Today' }, { value: 'week', label: 'Last 7 days' }, { value: 'month', label: 'This month' }]}
        />
        <FilterFields values={filters} />
        <button className="btn">Apply</button>
      </form>

      <p className="print-only">
        Attendance by {groupLabel.toLowerCase()} · {filters.from || 'start'} to {filters.to || 'today'}
        {filters.status && ` · ${STATUS_LABEL[filters.status]} only`}
      </p>
      <Notice error={error} />
      <section className="panel flush">
        <table>
          <thead>
            <tr><th>{groupLabel}</th><th className="num">Present</th><th className="num">Late</th><th className="num">Absent</th><th className="num">Excused</th><th className="num">Total</th><th className="num">Rate</th></tr>
          </thead>
          <tbody>
            {data?.map((r) => (
              <tr key={r.key}>
                <td>{r.label}</td>
                <td className="num">{r.present}</td>
                <td className="num">{r.late}</td>
                <td className="num">{r.absent}</td>
                <td className="num">{r.excused}</td>
                <td className="num">{r.total}</td>
                <td className="num"><strong>{r.rate}%</strong></td>
              </tr>
            ))}
          </tbody>
          {data?.length > 1 && (
            <tfoot>
              <tr>
                <th>All</th>
                <th className="num">{totals.present}</th>
                <th className="num">{totals.late}</th>
                <th className="num">{totals.absent}</th>
                <th className="num">{totals.excused}</th>
                <th className="num">{totals.total}</th>
                <th className="num">{totals.total ? Math.round(((totals.present + totals.late) / totals.total) * 1000) / 10 : 0}%</th>
              </tr>
            </tfoot>
          )}
        </table>
        {data && !data.length && <p className="empty-row">{loading ? 'Loading…' : 'No attendance in this range.'}</p>}
      </section>
      <p className="hint no-print">Rate counts late arrivals as attended. For the list of late or absent students, filter by status in <Link to={`/history${qs({ ...filters, groupBy: '' })}`}>Attendance history</Link>.</p>
    </>
  );
}
