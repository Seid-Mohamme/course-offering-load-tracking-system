import { useData, Status, Table } from '../components/ui.jsx';

const ordinal = (n) => `${n}${(n % 100 > 10 && n % 100 < 14) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;

export default function MyOffered() {
  const { data, error } = useData('/my-offered');
  const pr = useData('/my-priority');
  if (!data) return <Status error={error} data={data} />;
  return (
    <>
      <p className="lead">The courses offered to you, for regular, extension and summer. They appear here after the course offering committee prepared the offering and the department heads and the school dean approved it.</p>
      {(pr.data ?? []).map((p) => (
        <section key={p.program} className="review">
          <h2>My {p.program} priority · {p.period}</h2>
          <p><b className="rank">{ordinal(p.position)}</b> of {p.of} instructors (the lower total load comes first)</p>
          <Table head={[...p.terms.map((t) => t.label), 'This term', 'Total']} rows={[{ key: 'r', cells: [...p.terms.map((t) => t.load), p.current, <b>{p.total}</b>] }]} />
        </section>
      ))}
      <Table empty="No approved courses for you yet. You will get a notification when the offering is approved." head={['Period', 'Course', 'Dept', 'Batch', 'Cr.Hr', 'Sections (lec / lab / tut)', 'Load', 'Class schedule']}
        rows={data.map((o) => ({ key: o.id, cells: [o.period, o.title, <b className={`dept ${o.dept}`}>{o.dept}</b>, `Year ${o.class_year ?? '—'}${o.semr ? ` · Sem ${o.semr}` : ''}`, o.cr_hr, o.sections, o.load,
          o.schedule.length ? <ul className="slots">{o.schedule.map((s, i) => <li key={i}>{s.day.slice(0, 3)} {s.start}–{s.end} · {s.kind}{s.section && ` ${s.section}`}{s.room && ` · ${s.room}`}</li>)}</ul> : <span className="muted">Not uploaded yet</span>] }))} />
    </>
  );
}
