import { useState } from 'react';
import { send, download } from '../api.js';
import { useData, useAction, Status, Table, Modal, Form, fmt } from '../components/ui.jsx';

export default function Load({ me, period }) {
  const { data, error, reload } = useData(`/periods/${period.id}/load`);
  const [edit, setEdit] = useState(null);
  const [open, setOpen] = useState(null);
  const [msg, run] = useAction();
  if (!data) return <Status error={error} data={data} />;
  const regular = period.program === 'regular';
  const isHead = me.role === 'department_head';
  const rows = data.filter((r) => r.courses.length || r.total > 0 || me.role === 'instructor');
  const idle = data.filter((r) => !rows.includes(r));
  const sum = (f) => fmt(rows.reduce((t, r) => t + (f(r) || 0), 0));

  const name = (r) => (
    <div>
      <button className="link" onClick={() => setOpen(r)}>{r.staff.title}{r.staff.name}</button>
      <small>{me.ranks[r.staff.rank] ?? 'Rank not set'}{r.staff.status !== 'active' && <span className="tag">{r.staff.status.replace('_', ' ')}</span>}
        {r.note && <span className="tag warn" title={r.note}>check</span>}</small>
    </div>
  );
  const head = regular
    ? ['Instructor', 'Courses', 'Teaching', 'Position', 'Other duties', 'Total load', 'Normal', 'Overload', 'Payment (Birr)']
    : ['Instructor', 'Courses', 'Hours', 'Rate', 'Payment (Birr)'];
  if (isHead && regular) head.push('');

  return (
    <>
      <div className="stats">
        <div><b>{rows.length}</b><span>Instructors with load</span></div>
        <div><b>{sum((r) => r.total)}</b><span>Total load</span></div>
        {regular && <div><b>{rows.filter((r) => r.overload > 0).length}</b><span>With overload</span></div>}
        <div><b>{sum((r) => r.amount)}</b><span>Gross payment, Birr</span></div>
      </div>
      <p className="actions no-print">{me.role !== 'instructor' && <button className="ghost" onClick={() => run(() => download(`/periods/${period.id}/export`, 'Course offering.xlsx'))}>Export to Excel</button>}</p>
      {msg}
      <Table search head={head} rows={rows.map((r) => ({
        key: r.staff.id,
        cells: regular
          ? [name(r), r.courseCount, fmt(r.teaching), fmt(r.position), fmt(r.hdp + r.project + r.batch + r.qa + r.other), <b>{fmt(r.total)}</b>, fmt(r.normal),
            <b className={r.overload > 0 ? 'over' : ''}>{fmt(r.overload)}</b>,
            <span>{r.hours > 0 ? fmt(r.amount) : '—'}{r.hours !== r.overload && <small>on {fmt(r.hours)} hrs</small>}</span>,
            ...(isHead ? [<button className="ghost" onClick={() => setEdit(r)}>Adjust</button>] : [])]
          : [name(r), r.courseCount, <b>{fmt(r.total)}</b>, fmt(r.rate), fmt(r.amount)],
      }))} empty="No courses are assigned in this period yet." />
      {idle.length > 0 && <p className="muted">No load this period: {idle.map((r) => `${r.staff.name}${r.staff.status !== 'active' ? ` (${r.staff.status.replace('_', ' ')})` : ''}`).join(', ')}</p>}

      {open && (
        <Modal title={`${open.staff.title}${open.staff.name}`} onClose={() => setOpen(null)}>
          {open.note && <p className="notice warn">{open.note}</p>}
          <Table head={['Course', 'Lecture × sections', 'Lab × sections', 'Tutorial × sections', 'Load']} rows={open.courses.map((c) => ({
            key: c.id, cells: [<span>{c.title}<small>{c.dept}</small></span>, `${c.lec_hr} × ${c.lec_sec}`, `${c.lab_hr} × ${c.lab_sec}`, `${c.tut_hr} × ${c.tut_sec}`, fmt(c.load)],
          }))} />
          <p className="muted">Load = lecture hours × sections + lab and tutorial hours × their factor × sections.</p>
        </Modal>
      )}
      {edit && (
        <Modal title={`Adjust load: ${edit.staff.name}`} onClose={() => setEdit(null)}>
          <p className="muted">Calculated total {fmt(edit.computedTotal)}. Leave a box empty to use the default.</p>
          <Form initial={{ hdp: 0, project: 0, batch: 0, qa: 0, other: 0, ...edit.adjustment }} fields={[
            ['normal_load', 'Normal load', 'number'], ['position_load', 'Position load', 'number'], ['hdp', 'HDP', 'number'],
            ['project', 'Project advising', 'number'], ['batch', 'Batch advisor', 'number'], ['qa', 'Quality assurance', 'number'],
            ['other', 'Other load', 'number'], ['override_total', 'Override total load', 'number'],
            ['override_agreement_hours', 'Override agreement hours', 'number'], ['note', 'Note or reason for override', 'wide'],
          ]} submit={async (v) => { await send(`/periods/${period.id}/staff/${edit.staff.id}`, 'PUT', v); await reload(); setEdit(null); }} />
        </Modal>
      )}
    </>
  );
}
