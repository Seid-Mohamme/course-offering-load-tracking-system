import { useEffect, useState } from 'react';
import { get } from '../api.js';
import { Table } from '../components/ui.jsx';
import { Icon, ThemeToggle } from '../components/brand.jsx';
import { SITE } from '../site.js';

const when = (d) => new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Addis_Ababa', dateStyle: 'medium', timeStyle: 'short' });
const day = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const windowState = (w, now) => (!w ? ['Not opened yet', 'idle'] : new Date(w.opens_at) > now ? [`Opens ${when(w.opens_at)}`, 'idle']
  : new Date(w.deadline) <= now ? [`Closed ${when(w.deadline)}`, 'closed'] : [`Open until ${when(w.deadline)}`, 'open']);
const goTo = (id) => (e) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };

const LINKS = [['about', 'About'], ['offering', 'Course offering'], ['calendar', 'Calendar'], ['curriculum', 'Batches'], ['departments', 'Departments'], ['news', 'Announcements'], ['contact', 'Contact']];
const STEPS = [
  ['Course list', 'The course offering committee lists the courses of every batch for IT, CS and Software Engineering.'],
  ['Course interest', 'Each instructor chooses up to three courses from different batches before the deadline.'],
  ['Automatic proposal', 'Where several instructors choose a course, the one with the most earlier semesters of it is proposed first.'],
  ['Committee review', 'The committee reviews the proposal, changes an instructor if needed, and sends it to each department head.'],
  ['Head approval', 'Each department head approves or returns the offering of the own department.'],
  ['Dean approval', 'When every head has approved, the school dean gives the final approval. The committee then publishes it. Only then do instructors, this page and Telegram get the offering.'],
  ['Load and agreements', 'Teaching load is calculated, and overload, extension and summer agreements are prepared and tracked.'],
];

const PROGRAMS = [['regular', 'Regular'], ['extension', 'Extension'], ['summer', 'Summer']];
const roman = { I: 'Semester I', II: 'Semester II' };

function Offering({ data }) {
  const [program, setProgram] = useState('regular');
  const [dept, setDept] = useState('ALL');
  const list = (data?.periods ?? []).filter((p) => p.program === program);
  const [pid, setPid] = useState(null);
  const [detail, setDetail] = useState(null);
  const chosen = list.find((p) => p.id === pid) ?? list[0];
  useEffect(() => { setDetail(null); if (chosen) get(`/public/period/${chosen.id}`).then(setDetail).catch(() => setDetail(null)); }, [chosen?.id]);
  const depts = data?.departments ?? [];
  const courses = (detail?.courses ?? []).filter((c) => dept === 'ALL' || c.dept === dept);
  const years = [...new Set(courses.map((c) => c.class_year))].sort((a, b) => (a ?? 99) - (b ?? 99));
  return (
    <section id="offering" className="wrap">
      <h2>Courses offered{detail && <span className="h2-sub"> · {detail.period.name}</span>}</h2>
      <div className="tabs" role="tablist" aria-label="Program">{PROGRAMS.map(([k, l]) => <button key={k} role="tab" aria-selected={program === k} className={program === k ? 'on' : 'ghost'} onClick={() => { setProgram(k); setPid(null); }}>{l}</button>)}</div>
      {list.length > 1 && <label className="inline">Semester<select value={chosen?.id ?? ''} onChange={(e) => setPid(Number(e.target.value))}>{list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
      <div className="tabs" role="tablist" aria-label="Department">{[{ code: 'ALL', name: 'All departments' }, ...depts].map((d) => (
        <button key={d.code} role="tab" aria-selected={dept === d.code} className={dept === d.code ? 'on' : 'ghost'} onClick={() => setDept(d.code)}>{d.code === 'ALL' ? d.name : `${d.code} · ${d.name}`}</button>))}</div>
      {!chosen ? <p className="empty">No {program} offering has been approved and published yet.</p> : !detail ? <p className="muted">Loading…</p> : (
        <>
          {!courses.length && <p className="empty">No courses offered here.</p>}
          {years.map((y) => (
            <div key={y ?? 'n'} className="batch">
              <h3>{y ? `Batch: Year ${y}` : 'Batch not set'}</h3>
              <Table head={['Course', 'Dept', 'Semester', 'Cr.Hr', 'Load', 'Instructor']} rows={courses.filter((c) => c.class_year === y).sort((a, b) => String(a.semr).localeCompare(String(b.semr)) || a.title.localeCompare(b.title)).map((c, i) => ({
                key: i, cells: [c.title, <b className={`dept ${c.dept}`}>{c.dept}</b>, roman[c.semr] ?? (c.semr || '—'), c.cr_hr, c.load, c.instructor ?? <span className="muted">To be announced</span>] }))} />
            </div>))}
          {detail.schedule.length > 0 && (
            <>
              <h3>Class schedule</h3>
              <Table search head={['Dept', 'Batch', 'Course', 'Type', 'Day', 'Time', 'Room', 'Instructor']} rows={detail.schedule.filter((x) => dept === 'ALL' || x.dept === dept).map((x, i) => ({
                key: i, cells: [<b className={`dept ${x.dept}`}>{x.dept}</b>, `Year ${x.class_year ?? '—'}${x.section && ` · ${x.section}`}`, x.course, x.kind, x.day_name, `${x.start}–${x.end}`, x.room, x.instructor ?? '—'] }))} />
            </>)}
          {program !== 'regular' && (detail.complete && detail.ranking.length > 0 ? (
            <>
              <h3>Load track and priority of all instructors</h3>
              <p className="muted">The 2 previous terms plus this term make 3 consecutive terms. The lower total load has the higher priority.</p>
              <Table search head={['Priority', 'Instructor', 'Dept', ...detail.terms, 'This term', 'Total']} rows={detail.ranking.filter((r) => dept === 'ALL' || r.dept === dept).map((r) => ({ key: r.position, cells: [r.position, <span>{r.name}<small>{r.rank}</small></span>, <b className={`dept ${r.dept}`}>{r.dept}</b>, ...r.terms, r.current, <b>{r.total}</b>] }))} />
            </>
          ) : null)}
          <p className="muted">Published after the committee prepared it and the department heads and the school dean approved it.
            {' '}<a href={`https://t.me/share/url?url=${encodeURIComponent(location.origin + '/#offering')}&text=${encodeURIComponent(`Course offering ${detail.period.name}`)}`} target="_blank" rel="noreferrer">Share on Telegram</a></p>
        </>)}
    </section>
  );
}

function Calendar({ events }) {
  const today = new Date().toISOString().slice(0, 10);
  if (!events?.length) return null;
  return (
    <section id="calendar" className="wrap">
      <h2>Academic calendar</h2>
      <Table search head={['Date', 'Event', 'Category']} rows={events.map((e) => ({ key: e.id, className: (e.end_date ?? e.start_date) < today ? 'past' : '',
        cells: [`${day(e.start_date)}${e.end_date ? ` – ${day(e.end_date)}` : ''}`, <span>{e.title}{e.note && <small>{e.note}</small>}</span>, <span className={`tag cat-${e.category}`}>{e.category}</span>] }))} />
    </section>
  );
}

function Curriculum({ data }) {
  const [dept, setDept] = useState('IT');
  const list = (data?.catalog ?? []).filter((c) => c.dept === dept);
  const years = [...new Set(list.map((c) => c.class_year))].sort((a, b) => (a ?? 99) - (b ?? 99));
  if (!data?.catalog?.length) return null;
  return (
    <section id="curriculum" className="wrap">
      <h2>Courses by batch and semester</h2>
      <div className="tabs" role="tablist">{data.departments.map((d) => <button key={d.code} role="tab" aria-selected={dept === d.code} className={dept === d.code ? 'on' : 'ghost'} onClick={() => setDept(d.code)}>{d.code} · {d.name}</button>)}</div>
      <div className="curr">{years.map((y) => (
        <article key={y ?? 'n'}><h3>{y ? `Year ${y}` : 'Other'}</h3>
          {['I', 'II', ''].map((sem) => { const rows = list.filter((c) => c.class_year === y && (c.semr || '') === sem); return rows.length ? (
            <div key={sem}><b>{sem ? `Semester ${sem}` : 'Semester not set'}</b><ul>{rows.map((c) => <li key={c.title}>{c.title}<span>{c.cr_hr} cr.hr</span></li>)}</ul></div>) : null; })}
        </article>))}</div>
    </section>
  );
}

export default function Home({ signedIn, onSignIn, onPortal }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [menu, setMenu] = useState(false);
  useEffect(() => { get('/public/site').then(setData).catch((e) => setError(e.message)); document.title = `${SITE.school} · ${SITE.university}`; }, []);
  const now = new Date(data?.now ?? Date.now());
  const regular = data?.published?.regular;
  const offerings = regular?.courses ?? [];
  const enter = signedIn ? onPortal : onSignIn;

  return (
    <div className="site">
      <a className="skip" href="#top" onClick={goTo('main-content')}>Skip to content</a>
      <div className="util no-print">
        <span>{SITE.university} · {SITE.institute}</span>
        <span className="util-r"><a href="#signin" onClick={(e) => { e.preventDefault(); enter(); }}>Staff portal</a><ThemeToggle /></span>
      </div>
      <header className="mast">
        <a className="mast-brand" href="#home" onClick={(e) => { e.preventDefault(); scrollTo({ top: 0 }); }}>
          <img src="/ddu-logo.png" alt="" /><span><b>{SITE.university}</b><small>{SITE.institute} · {SITE.school}</small></span>
        </a>
        <button type="button" className="ghost mast-menu" aria-expanded={menu} aria-controls="site-nav" onClick={() => setMenu(!menu)}>Menu</button>
        <nav id="site-nav" aria-label="Main" className={menu ? 'open' : ''}>
          {LINKS.map(([id, label]) => <a key={id} href={`#${id}`} onClick={(e) => { goTo(id)(e); setMenu(false); }}>{label}</a>)}
          <button type="button" className="signin" onClick={enter}>{signedIn ? 'Open portal' : 'Sign in'}</button>
        </nav>
      </header>

      <main id="main-content">
        <section className="sxhero" aria-labelledby="sxhero-title">
          <div className="sxhero-in">
            <div className="sxhero-text">
              <h1 id="sxhero-title">{SITE.school}</h1>
              <p className="sxhero-lead">Course offering and academic load for the departments of Information Technology, Computer Science and Software Engineering, decided openly and fairly.</p>
              <div className="sxhero-cta">
                <button type="button" onClick={enter}>{signedIn ? 'Open the portal' : 'Sign in to the portal'}</button>
                <a className="btn-light" href="#offering" onClick={goTo('offering')}>See the courses offered</a>
              </div>
            </div>
            <aside className="term" aria-label="Current semester">
              <h2>{data?.period?.name ?? 'Current semester'}</h2>
              {error ? <p className="notice bad">{error}</p> : !data ? <p className="muted">Loading…</p> : (
                <>
                  <p className="term-sub">Course interest, by department</p>
                  <ul>{data.departments.map((d) => {
                    const [label, st] = windowState(data.windows.find((w) => w.dept_code === d.code), now);
                    return <li key={d.code}><b className={`dept ${d.code}`}>{d.code}</b><span>{label}</span><i className={`dot ${st}`} aria-hidden="true" /></li>;
                  })}</ul>
                  <p className="term-foot"><b>{offerings.length}</b> approved courses published{regular ? ` for ${regular.period.name}` : ''}</p>
                </>
              )}
            </aside>
          </div>
        </section>

        <section className="band" aria-label="Who uses the portal">
          <div className="wrap tiles">
            {[['book', 'Instructors', 'Choose up to three courses, record the courses you taught before, and see your approved assignments and load.'],
              ['rank', 'Course offering committee', 'Set the deadline, review the automatic proposal, change an instructor if needed, and approve for the whole school.'],
              ['load', 'Department heads', 'Assign instructors for your department, follow load and overload, and manage agreements and payment.']].map(([icon, t, d]) => (
              <article key={t}><i><Icon name={icon} size={24} /></i><h3>{t}</h3><p>{d}</p></article>))}
          </div>
        </section>

        <section id="about" className="wrap about">
          <h2>About the system</h2>
          <p>The Course Offering and Academic Load Tracking System supports the {SITE.school} of the {SITE.institute} at {SITE.university}. It keeps one course offering for the whole school,
            records what every instructor has taught, and calculates teaching load, overload, extension and summer payment from the school's rules.</p>
          <p>Course choices and assignments follow the same rule for everyone: earlier experience of the course comes first, and every proposal is reviewed and approved by the course offering committee before it is published.</p>
        </section>

        <Offering data={data} />
        <Calendar events={data?.calendar} />
        <Curriculum data={data} />

        <section id="departments" className="wrap">
          <h2>Departments</h2>
          <div className="depts">
            {(data?.departments ?? []).map((d) => {
              const list = offerings.filter((o) => o.dept === d.code);
              return (
                <article key={d.code}>
                  <b className={`dept ${d.code}`}>{d.code}</b>
                  <h3>{d.name}</h3>
                  <dl><div><dt>Courses this semester</dt><dd>{list.length}</dd></div><div><dt>Instructors</dt><dd>{d.instructors}</dd></div>
                    <div><dt>Approved assignments</dt><dd>{list.filter((o) => o.instructor).length}</dd></div></dl>
                  <button type="button" className="link" onClick={() => document.getElementById('offering')?.scrollIntoView()}>See {d.code} courses</button>
                </article>);
            })}
          </div>
        </section>

        <section className="wrap steps" aria-labelledby="how">
          <h2 id="how">How the offering is decided</h2>
          <ol>{STEPS.map(([t, d]) => <li key={t}><h3>{t}</h3><p>{d}</p></li>)}</ol>
        </section>

        <section id="news" className="wrap">
          <h2>Announcements</h2>
          {data && !data.announcements.length && <p className="empty">No announcements yet.</p>}
          <div className="news">{(data?.announcements ?? []).map((a) => (
            <article key={a.id} className={a.pinned ? 'pinned' : ''}>
              <time dateTime={a.published_on}>{day(a.published_on)}</time>
              <h3>{a.title}{a.pinned && <span className="tag">Important</span>}</h3>
              {a.body && <p>{a.body}</p>}
            </article>))}</div>
        </section>
      </main>

      <footer id="contact" className="foot">
        <div className="wrap foot-in">
          <div className="foot-brand"><img src="/ddu-logo.png" alt="" /><div><b>{SITE.university}</b><span>{SITE.institute}</span><span>{SITE.school}</span></div></div>
          <div><h2>Contact</h2>
            <ul>{[SITE.office, SITE.place, SITE.phone, SITE.email && <a href={`mailto:${SITE.email}`}>{SITE.email}</a>, SITE.website && <a href={SITE.website}>{SITE.website.replace(/^https?:\/\//, '')}</a>].filter(Boolean).map((x, i) => <li key={i}>{x}</li>)}</ul></div>
          <div><h2>Quick links</h2>
            <ul>{LINKS.map(([id, l]) => <li key={id}><a href={`#${id}`} onClick={goTo(id)}>{l}</a></li>)}<li><a href="#signin" onClick={(e) => { e.preventDefault(); enter(); }}>Staff portal</a></li></ul></div>
        </div>
        <p className="copy">© {new Date().getFullYear()} {SITE.university}, {SITE.institute}. Course Offering and Academic Load Tracking System.</p>
      </footer>
    </div>
  );
}
