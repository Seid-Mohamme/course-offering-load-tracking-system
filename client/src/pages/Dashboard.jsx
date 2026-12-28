import { useData, Status, Table, fmt } from '../components/ui.jsx';
import { PAY } from './Agreements.jsx';

export default function Dashboard({ me, period }) {
  const { data: d, error } = useData(`/periods/${period.id}/dashboard`);
  const waiting = useData(me.role === 'school_dean' ? '/approvals' : null);
  if (!d) return <Status error={error} data={d} />;
  const mine = me.role === 'instructor';
  const committee = me.role === 'committee';
  const max = Math.max(1, ...d.chart.map((c) => c.total));
  const todo = [
    d.unassigned > 0 && ['offerings', `${d.unassigned} course(s) have no instructor`],
    !mine && !committee && !['deputy_director', 'director'].includes(me.role) && d.noRank.length > 0 && ['staff', `Set the academic rank of ${d.noRank.join(', ')}`],
    !committee && d.agreements > 0 && d.unsigned > 0 && ['agreements', `${d.unsigned} agreement(s) still need signatures`],
    !committee && d.byStatus.grade_submitted > 0 && ['agreements', `${d.byStatus.grade_submitted} grade submission(s) to verify`],
    !mine && !committee && !['deputy_director', 'director'].includes(me.role) && d.agreements === 0 && d.gross > 0 && ['agreements', 'Agreements are not generated yet'],
  ].filter(Boolean);
  return (
    <>
      {waiting.data?.pending.length > 0 && <p className="notice warn"><b>{waiting.data.pending.length} offering(s) waiting for your approval</b>: {waiting.data.pending.map((p) => p.period.name).join(', ')}. <a href="#approvals">Review and approve</a></p>}
      <div className="stats">
        <div><b>{d.courses}</b><span>{mine ? 'My courses' : 'Courses offered'}</span></div>
        <div><b>{fmt(d.totalLoad)}</b><span>{mine ? 'My total load' : 'Total load'}</span></div>
        {!mine && <div><b>{d.overloaded}</b><span>Instructors with overload</span></div>}
        {!committee && <div><b>{fmt(d.gross)}</b><span>Gross payment, Birr</span></div>}
      </div>
      {todo.length > 0 && <><h2>Needs attention</h2><ul className="todo">{todo.map(([to, t]) => <li key={t}><a href={`#${to}`}>{t}</a></li>)}</ul></>}
      {!mine && !committee && d.chart.length > 0 && <>
        <h2>Load by instructor</h2>
        <div className="bars">{d.chart.map((c) => (
          <div key={c.name}><span>{c.name}</span>
            <i><u className={c.normal != null && c.total > c.normal ? 'over' : ''} style={{ width: `${(c.total / max) * 100}%` }} />
              {c.normal != null && <s style={{ left: `${Math.min(100, (c.normal / max) * 100)}%` }} title={`Normal load ${c.normal}`} />}</i>
            <b>{fmt(c.total)}</b></div>
        ))}</div>
        {period.program === 'regular' && <p className="muted">The line marks each person's normal load. Gold bars are above it.</p>}
      </>}
      {!committee && d.agreements > 0 && <>
        <h2>Payment progress</h2>
        <Table head={['Status', 'Agreements']} rows={Object.entries(d.byStatus).map(([k, n]) => ({ key: k, cells: [PAY[k], n] }))} />
      </>}
    </>
  );
}
