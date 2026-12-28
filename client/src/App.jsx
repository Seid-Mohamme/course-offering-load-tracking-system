import { useCallback, useEffect, useState } from 'react';
import { get, send, token } from './api.js';
import { Icon, ThemeToggle } from './components/brand.jsx';
import { Form, Modal } from './components/ui.jsx';
import Login from './pages/Login.jsx';
import Home from './pages/Home.jsx';
import Announcements from './pages/Announcements.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Load from './pages/Load.jsx';
import Offerings from './pages/Offerings.jsx';
import Priority from './pages/Priority.jsx';
import Agreements from './pages/Agreements.jsx';
import Courses from './pages/Courses.jsx';
import Reports from './pages/Reports.jsx';
import Users from './pages/Users.jsx';
import Profile from './pages/Profile.jsx';
import Notifications from './pages/Notifications.jsx';
import Interest from './pages/Interest.jsx';
import Review from './pages/Review.jsx';
import AdminHome from './pages/AdminHome.jsx';
import CourseOffering from './pages/CourseOffering.jsx';
import Timetable from './pages/Timetable.jsx';
import MyOffered from './pages/MyOffered.jsx';
import Experience from './pages/Experience.jsx';
import { Staff, Settings, Audit } from './pages/Admin.jsx';

const ALL = ['admin', 'committee', 'department_head', 'school_dean', 'finance', 'registrar', 'deputy_director', 'director', 'instructor'];
const DIRECTORS = ['deputy_director', 'director']; // sign agreements and view offerings, loads and the catalog
const WORK = ['department_head', 'school_dean', 'finance', 'instructor']; // roles with teaching loads and agreements
const MANAGERS = ['department_head', 'school_dean'];
// [address, title, component, roles that see it, needs an academic period]
const GROUPS = [
  ['Overview', [['dashboard', 'Dashboard', Dashboard, ALL.filter((r) => !['admin', 'registrar'].includes(r)), true], ['dashboard', 'System overview', AdminHome, ['admin']], ['dashboard', 'Calendar Class Schedule', Timetable, ['registrar'], true], ['notifications', 'Notifications', Notifications, ALL]]],
  ['Academic load', [['load', 'Teaching load', Load, WORK, true], ['load', 'Instructor Loads', Load, DIRECTORS, true], ['interest', 'Course interest', Interest, ['department_head', 'committee', 'instructor'], true], ['offering', 'Course Offering', CourseOffering, ['department_head', 'committee', 'school_dean', ...DIRECTORS], true], ['myoffer', 'My offered courses', MyOffered, ['instructor']], ['timetable', 'Calendar Class Schedule', Timetable, ['department_head', 'committee', 'school_dean', 'finance', 'instructor'], true],
    ['priority', 'Extension Summer Priority', Priority, [...MANAGERS, 'committee', 'instructor'], true], ['agreements', 'Agreements', Agreements, [...WORK, ...DIRECTORS], true]]],
  ['Management', [['staff', 'Staff', Staff, [...MANAGERS, 'admin']], ['courses', 'Courses', Courses, [...MANAGERS, 'committee', ...DIRECTORS]], ['announcements', 'Announcements', Announcements, ['department_head', 'committee']], ['experience', 'Instructor track', Experience, [...MANAGERS, 'committee']], ['reports', 'Reports', Reports, [...MANAGERS, 'finance']],
    ['users', 'User accounts', Users, ['admin']], ['settings', 'Calculation settings', Settings, ['admin']], ['audit', 'Audit log', Audit, [...MANAGERS, 'admin']]]],
  ['My account', [['experience', 'Teaching experience', Experience, ['instructor']], ['profile', 'My profile', Profile, ['instructor']]]],
];
const periodName = (p) => `${p.year} ${p.term === 3 ? 'Summer' : `Semester ${p.term}`} · ${p.program[0].toUpperCase()}${p.program.slice(1)}`;
const ALIAS = { offerings: 'offering', review: 'offering', approvals: 'offering' }; // older notification links
const address = () => { const h = location.hash.slice(1); return ALIAS[h] ?? h; };

function PasswordForm({ done }) {
  return <Form initial={{}} label="Change password" fields={[['current', 'Current password', 'password'], ['next', 'New password (8+ characters)', 'password']]}
    submit={async (v) => { await send('/auth/password', 'POST', v); done(); }} />;
}

export default function App() {
  const [me, setMe] = useState(null);
  const [signedIn, setSignedIn] = useState(!!token.get());
  const [periods, setPeriods] = useState([]);
  const [periodId, setPeriodId] = useState(null);
  const [page, setPage] = useState(address);
  const [modal, setModal] = useState(null);
  const [menu, setMenu] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { // the browser tab names the page, like other university sites
    const t = GROUPS.flatMap(([, l]) => l).find(([k]) => k === page)?.[1];
    if (signedIn && page !== 'home') document.title = `${t ?? 'Dashboard'} · COALTS`;
  }, [page, signedIn]);
  const refresh = useCallback(() => get('/me').then(setMe).catch(() => {}), []);
  const load = async (select) => {
    try {
      const user = await get('/me');
      setMe(user);
      if (user.must_change) return;
      const list = await get('/periods');
      setPeriods(list);
      setPeriodId((old) => select ?? old ?? (list.find((p) => p.is_current && p.program === 'regular') ?? list[0])?.id);
    } catch (e) { setError(e.message); }
  };
  useEffect(() => { if (signedIn) load(); }, [signedIn]);
  useEffect(() => {
    const f = () => { setPage(address()); setMenu(false); scrollTo(0, 0); };
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  useEffect(() => { // new notifications appear within half a minute
    if (!signedIn) return;
    const timer = setInterval(refresh, 30000);
    return () => clearInterval(timer);
  }, [signedIn, refresh]);

  const goto = (h) => { location.hash = h; };
  if (!signedIn) {
    if (page === 'signin') return <Login done={() => { goto('dashboard'); setSignedIn(true); }} back={() => goto('')} />;
    return <Home signedIn={false} onSignIn={() => goto('signin')} />;
  }
  if (page === 'home') return <Home signedIn onPortal={() => goto('dashboard')} />;
  if (error) return <p className="notice bad">{error}</p>;
  if (!me) return <p className="muted pad">Loading…</p>;
  if (me.must_change) return <main className="gate"><div><img src="/ddu-logo.png" alt="" /><h1>Set your own password</h1><PasswordForm done={() => load()} /></div></main>;

  const groups = GROUPS.map(([g, list]) => [g, list.filter((p) => p[3].includes(me.role))]).filter(([, list]) => list.length);
  const pages = groups.flatMap(([, list]) => list);
  const [key, title, Page, , needsPeriod] = pages.find(([k]) => k === (page || 'dashboard')) ?? pages[0];
  const period = periods.find((p) => p.id === periodId);
  const props = { me, refresh };

  return (
    <div className="shell">
      <nav className={`no-print ${menu ? 'open' : ''}`}>
        <div className="brand"><img src="/ddu-logo.png" alt="" /><div>Dire Dawa University<span>Institute of Technology</span><span>School Of Computing COALTS</span></div>
          <button type="button" className="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>Menu</button></div>
        <ul>{groups.map(([group, list]) => [<li key={group} className="group">{group}</li>, ...list.map(([k, t]) => (
          <li key={k}><a href={`#${k}`} aria-current={k === key ? 'page' : undefined}>{t}{k === 'notifications' && me.unread > 0 && <b className="count">{me.unread}</b>}</a></li>
        ))])}</ul>
      </nav>
      <main>
        <header>
          <h1>{title}</h1>
          {needsPeriod && (
            <div className="actions no-print">
              <select aria-label="Academic period" value={periodId ?? ''} onChange={(e) => setPeriodId(Number(e.target.value))}>
                {periods.map((p) => <option key={p.id} value={p.id}>{periodName(p)}{p.is_current ? ' (current)' : ''}</option>)}
              </select>
              {me.role === 'department_head' && <button className="ghost" onClick={() => setModal('period')}>New period</button>}
            </div>
          )}
          <div className="tools no-print">
            <span className="who" title={me.username}>{me.role === 'committee' ? 'Course offering committee' : me.role === 'admin' ? <>{me.full_name ?? me.username} · system administrator</> : <>{me.staff?.name ?? me.username} · {me.role.replace('_', ' ')}{me.dept_code && ` (${me.dept_code})`}</>}</span>
            <a className="ghost-link" href="#home">Go To Public Dashboard</a>
            <button className="ghost" onClick={() => setModal('password')}>Change Password</button>
            <button className="ghost" onClick={() => { token.set(null); location.hash = ''; location.reload(); }}>Sign out</button>
            <a className="theme" href="#notifications" aria-label={`Notifications, ${me.unread} unread`}><Icon name="bell" />{me.unread > 0 && <b className="count">{me.unread}</b>}</a>
            <ThemeToggle />
          </div>
        </header>
        {me.demo && <p className="notice warn no-print">Demo mode: sample data and public demo passwords. Do not use for real records.</p>}
        {needsPeriod && !period && <div className="empty"><p className="lead">No academic period yet.</p>{me.role === 'department_head'
          ? <p><button onClick={() => setModal('period')}>Open the first period</button></p> : <p className="muted">A department head opens the first period.</p>}</div>}
        {needsPeriod ? period && <Page key={`${key}-${period.id}`} {...props} period={period} /> : <Page key={key} {...props} />}
      </main>
      {modal === 'password' && <Modal title="Change password" onClose={() => setModal(null)}><PasswordForm done={() => setModal(null)} /></Modal>}
      {modal === 'period' && (
        <Modal title="Open a new period" onClose={() => setModal(null)}>
          <Form initial={{ year: 2019, term: 2, program: 'regular' }} label="Open period" fields={[
            ['year', 'Year (E.C.)', 'number'], ['program', 'Program', [['regular', 'Regular'], ['extension', 'Extension'], ['summer', 'Summer']]],
            ['term', 'Semester (ignored for summer)', [[1, 'First'], [2, 'Second']]],
          ]} submit={async (v) => { const p = await send('/periods', 'POST', v); await load(p.id); setModal(null); }} />
        </Modal>
      )}
    </div>
  );
}
