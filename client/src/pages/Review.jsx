import { useState } from 'react';
import { send } from '../api.js';
import { useData, useAction, Status, Table, Modal, Form } from '../components/ui.jsx';
import CsvUpload from '../components/CsvUpload.jsx';

/** The system proposes the offering from the instructors' interest and experience; the committee reviews, edits and approves. */
export default function Review({ me, period }) {
  const { data, error, reload } = useData(`/periods/${period.id}/interest`);
  const staff = useData('/staff');
  const approvals = useData(`/periods/${period.id}/approvals`);
  const [dept, setDept] = useState('ALL');
  const [edit, setEdit] = useState(null);
  const [msg, run] = useAction(async () => { await reload(); await approvals.reload(); });
  if (!data) return <Status error={error} data={data} />;
  const isCommittee = me.role === 'committee';
  const rows = data.offerings.filter((o) => (dept === 'ALL' || o.school_dept === dept) && !o.staff_id);
  const assigned = data.offerings.filter((o) => (dept === 'ALL' || o.school_dept === dept) && o.staff_id).length;
  const proposed = rows.filter((o) => o.proposed_staff_id).length;
  const byInstructor = (data.instructors ?? []).filter((i) => dept === 'ALL' || i.dept_code === dept).map((i) => {
    const picks = data.offerings.flatMap((o) => (o.interested ?? []).filter((x) => x.staff_id === i.id).map((x) => ({ choice: x.choice, title: o.title, class_year: o.class_year,
      mine: !o.staff_id && o.proposed_staff_id === i.id, approved: o.staff_id === i.id, taken: o.staff_id ? `given to ${o.staff_name}` : o.proposed_name ? `proposed to ${o.proposed_name}` : null })));
    return { ...i, picks, proposedN: picks.filter((p) => p.mine).length, approvedN: picks.filter((p) => p.approved).length };
  });
  const auto = async (force) => {
    try {
      const out = await send(`/periods/${period.id}/auto-offer`, 'POST', { dept, force });
      return out;
    } catch (e) {
      if (/still open/.test(e.message) && confirm(`${e.message}`)) return send(`/periods/${period.id}/auto-offer`, 'POST', { dept, force: true });
      throw e;
    }
  };
  return (
    <>
      {msg}
      <p className="lead">Step 1: the department heads upload their staff and courses; offer the catalog courses below. Step 2: instructors choose up to 3 courses from different batches.
        Step 3: run the automatic offering (earlier experience of the same course first). Step 4: check each instructor's interests and approve them one by one.
        Step 5: send the offering to the department heads (Offering Approval). Instructors see their courses only after the dean approves and you publish.</p>
      <div className="tabs">{[{ code: 'ALL', name: 'All departments' }, ...me.departments].map((d) => (
        <button key={d.code} className={dept === d.code ? 'on' : 'ghost'} onClick={() => setDept(d.code)}>{d.code === 'ALL' ? d.name : `${d.code} · ${d.name}`}</button>))}</div>
      <div className="stats">
        <div><b>{assigned}</b><span>Approved and assigned</span></div><div><b>{proposed}</b><span>Proposed, waiting for approval</span></div>
        <div><b>{rows.length - proposed}</b><span>Without an instructor</span></div>
      </div>
      {isCommittee && (
        <div className="filters">
          <button className="ghost" onClick={() => confirm(`Offer the catalog courses of this semester${dept === 'ALL' ? ' for all departments' : ` for ${dept}`}? Courses already offered are kept.`) &&
            run(() => send(`/periods/${period.id}/offer-from-catalog`, 'POST', { dept }), (o) => `${o.added} course(s) offered from the department catalogs.`)}>Offer courses from the catalog</button>
          <button onClick={() => (!proposed || confirm('This replaces the current proposals, including your changes. Continue?')) &&
            run(() => auto(false), (o) => `${o.assigned} of ${o.courses} course(s) proposed (${o.contested} chosen by several instructors). ${o.open} still without an instructor.`)}>Run automatic offering</button>
          <button className="ghost" disabled={!proposed} onClick={() => confirm(`Approve all ${proposed} proposed assignment(s)? You still send the offering to the department heads afterwards.`) &&
            run(() => send(`/periods/${period.id}/approve`, 'POST', { dept }), (o) => `${o.approved} assignment(s) approved.`)}>Approve all</button>
        </div>
      )}
      <h2>Interests by instructor</h2>
      <Table search empty="No instructor of this department yet. The department head uploads the staff list." head={['Instructor', 'Dept', 'Choice 1', 'Choice 2', 'Choice 3', 'Status', '']} rows={byInstructor.map((i) => ({
        key: i.id, cells: [i.name, <b className={`dept ${i.dept_code}`}>{i.dept_code}</b>, ...[1, 2, 3].map((c) => { const p = i.picks.find((x) => x.choice === c);
          return p ? <span>{p.title}<small>Year {p.class_year ?? '—'} · {p.mine ? <b>proposed to this instructor</b> : p.approved ? 'approved' : p.taken ?? 'not proposed'}</small></span> : <span className="muted">—</span>; }),
          i.picks.length === 0 ? <span className="tag warn">No interest yet</span> : i.proposedN ? <span className="tag warn">{i.proposedN} waiting</span> : i.approvedN ? <span className="tag">Approved</span> : <span className="tag">No proposal</span>,
          isCommittee && <button className="ghost" disabled={!i.proposedN} onClick={() => run(() => send(`/periods/${period.id}/approve`, 'POST', { dept: i.dept_code, staff_id: i.id }), (o) => `${i.name}: ${o.approved} course(s) approved.`)}>Approve</button>] }))} />
      <h2>Courses without an approved instructor</h2>
      <Table search empty="Every course in this view already has an approved instructor." head={['Course', 'Dept', 'Batch', 'Interested', 'Proposed instructor', 'Why', '']} rows={rows.map((o) => ({
        key: o.id, cells: [o.title, <b className={`dept ${o.school_dept}`}>{o.school_dept}</b>, `Year ${o.class_year ?? '—'}`,
          o.interested.length ? o.interested.map((i) => `${i.name} (${i.total})`).join(', ') : '—',
          o.proposed_name ?? <span className="tag warn">None</span>, <small>{o.proposal_reason}</small>,
          isCommittee ? <button className="ghost" onClick={() => setEdit({ id: o.id, title: o.title, staff_id: o.proposed_staff_id ?? '' })}>Change</button> : ''],
      }))} />
      {edit && (
        <Modal title={`Instructor for ${edit.title}`} onClose={() => setEdit(null)}>
          <Form initial={edit} fields={[['staff_id', 'Instructor', [['', 'No instructor'], ...(staff.data ?? []).map((s) => [s.id, `${s.name} (${s.dept_code})`])]]]}
            submit={async (v) => { await send(`/offerings/${edit.id}/proposal`, 'PATCH', { staff_id: v.staff_id }); await reload(); setEdit(null); }} />
        </Modal>
      )}
      <h2>Approval log</h2>
      <Table empty="Nothing approved in this period yet." head={['When', 'Approved by', 'Department', 'Courses']} rows={(approvals.data ?? []).map((a) => ({
        key: a.id, cells: [new Date(a.at).toLocaleString('en-GB'), a.approved_by, a.dept_code ?? 'All', a.courses] }))} />
    </>
  );
}
