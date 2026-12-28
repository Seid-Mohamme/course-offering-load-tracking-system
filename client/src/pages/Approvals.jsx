import { useState } from 'react';
import { send } from '../api.js';
import { useData, useAction, Status, Table } from '../components/ui.jsx';

/** The school dean's page: offerings approved by the committee and every department head, waiting for the last approval. */
export default function Approvals() {
  const { data, error, reload } = useData('/approvals');
  const [msg, run] = useAction(reload);
  const [note, setNote] = useState({});
  if (!data) return <Status error={error} data={data} />;
  const decide = (id, decision) => run(async () => {
    const r = await send(`/periods/${id}/review/dean`, 'POST', { decision, note: note[id] });
    return r;
  }, (r) => (r.status === 'dean_approved' ? 'Approved. It goes back to the committee to publish.' : 'Returned to the committee.'));
  return (
    <>
      {msg}
      <p className="lead">An offering reaches you after the course offering committee prepared it and every department head approved it. After your approval it goes back to the committee, which publishes it on the public website and Telegram.</p>
      {!data.pending.length && <p className="empty">Nothing is waiting for your approval.</p>}
      {data.pending.map((p) => (
        <section key={p.period.id} className="review">
          <h2>{p.period.name}</h2>
          <div className="depts">{p.departments.map((d) => (
            <article key={d.dept_code} className="rv approved"><b className={`dept ${d.dept_code}`}>{d.dept_code}</b>
              <h3>Approved by the {d.dept_code} head</h3><p className="muted">{d.courses} courses · {d.assigned} with an instructor</p></article>))}</div>
          <Table search head={['Dept', 'Batch', 'Course', 'Instructor']} rows={p.courses.map((c, i) => ({ key: i, cells: [<b className={`dept ${c.dept}`}>{c.dept}</b>, `Year ${c.class_year ?? '—'}`, c.title, c.instructor ?? <span className="tag warn">Unassigned</span>] }))} />
          <div className="actions">
            <button onClick={() => run(() => send(`/periods/${p.period.id}/review/dean`, 'POST', { decision: 'approve' }), 'Approved. It goes back to the committee to publish.')}>Approve</button>
            <input aria-label="Reason for returning" placeholder="Reason (needed to return)" value={note[p.period.id] ?? ''} onChange={(e) => setNote({ ...note, [p.period.id]: e.target.value })} />
            <button className="ghost danger" onClick={() => decide(p.period.id, 'return')}>Return to committee</button>
          </div>
        </section>
      ))}
      {data.approved.length > 0 && <><h2>Recently approved</h2><Table head={['Offering', 'Approved by', 'When']} rows={data.approved.map((a) => ({ key: a.id, cells: [a.name, a.by, new Date(a.at).toLocaleString()] }))} /></>}
    </>
  );
}
