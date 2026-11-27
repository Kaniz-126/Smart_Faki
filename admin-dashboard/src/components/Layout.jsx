import { NavLink, Outlet } from 'react-router';
import { useAuth } from '../auth.jsx';

const NAV = [
  { group: 'Today', items: [
    { to: '/', label: 'Dashboard', end: true },
    { to: '/live', label: 'Live attendance' },
  ] },
  { group: 'People', items: [
    { to: '/students', label: 'Students' },
    { to: '/enrollment', label: 'Biometric enrollment' },
  ] },
  { group: 'Academics', items: [
    { to: '/departments', label: 'Departments' },
    { to: '/courses', label: 'Courses' },
    { to: '/classes', label: 'Classes & sessions' },
  ] },
  { group: 'Records', items: [
    { to: '/history', label: 'Attendance history' },
    { to: '/reports', label: 'Reports' },
  ] },
  { group: 'System', items: [
    { to: '/devices', label: 'Devices' },
    { to: '/settings', label: 'Attendance settings' },
    { to: '/admins', label: 'Admins', superadmin: true },
    { to: '/audit', label: 'Audit log', superadmin: true },
  ] },
];

export default function Layout() {
  const { admin, logout } = useAuth();

  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to content</a>
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          Smart Attendance
        </div>
        <nav aria-label="Main">
          {NAV.map((g) => (
            <div className="nav-group" key={g.group}>
              <h2>{g.group}</h2>
              {g.items.filter((item) => !item.superadmin || admin.role === 'superadmin').map((item) => (
                <NavLink key={item.to} to={item.to} end={item.end}>
                  {item.label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="me">
          <NavLink to="/profile" className="me-name">
            {admin.name}
            <small>{admin.role === 'superadmin' ? 'Super admin' : 'Admin'}</small>
          </NavLink>
          <button type="button" className="btn-quiet" onClick={logout}>Log out</button>
        </div>
      </aside>
      <main id="main">
        <Outlet />
      </main>
    </div>
  );
}
