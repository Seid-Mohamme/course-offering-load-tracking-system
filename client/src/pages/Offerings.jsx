import { useState } from 'react';
import { send } from '../api.js';
import CsvUpload from '../components/CsvUpload.jsx';
import { useData, useAction, Status, Table, Modal, Form, fmt, readFile } from '../components/ui.jsx';

// One course offering for the whole school: the committee offers the courses of IT, CS and IS together,
// and each department head assigns instructors for the courses of their own department.
export default function Offerings({ me, period }) {
  const { data, error, reload } = useData(`/periods/${period.id}/offerings`);
  const staff = useData('/staff');
  const isCommittee = me.role === 'committee';
  const isHead = me.role === 'department_head';
  const catalog = useData(isCommittee ? '/courses' : null);
  const periods = useData(isCommittee ? '/periods' : null);
  const [importing, setImporting] = useState(false);
  const [csvUp, setCsvUp] = useState(false);
  const [edit, setEdit] = useState(null);
  const [assign, setAssign] = useState(null);
  const [dept, setDept] = useState(isHead ? me.dept_code : 'ALL');
  const [msg, run] = useAction(reload);
  if (!data) return <Status error={error} data={data} />;
  const departments = me.departments;
  const canApply = false;
  const blank = { school_dept: dept === 'ALL' ? departments[0].code : dept, dept: '', cr_hr: 3, lec_hr: 2, lab_hr: 3, tut_hr: 0, lec_sec: 1, lab_sec: 2, tut_sec: 0 };
  const rows = data.filter((o) => dept === 'ALL' || o.school_dept === dept);
  const countOf = (code) => data.filter((o) => code === 'ALL' || o.school_dept === code);
  
  return (
    <>
      {msg}
      <p className="lead">One course offering for the whole school. {isCommittee ? 'You offer the courses of all three departments and assign the instructors, then send each department to its head for approval.'
        : isHead ? `The committee prepares the offering and sends it to you. Review the ${me.dept_code} courses below, then approve or return it.` : (['deputy_director', 'director'].includes(me.role) ? 'Published offering for IT, CS and SE. View only.' : 'Prepared by the school course offering committee for IT, CS and SE.')}</p>
      <div className="tabs" role="tablist" aria-label="Department">
        {[{ code: 'ALL', name: 'All departments' }, ...departments].map((d) => {
          const list = countOf(d.code);
          const open = list.filter((o) => !o.staff_id).length;
          return <button key={d.code} role="tab" aria-selected={dept === d.code} className={dept === d.code ? 'on' : 'ghost'} onClick={() => setDept(d.code)}>
            {d.code === 'ALL' ? d.name : `${d.code} · ${d.name}`}<small>{list.length} courses{open > 0 && ` · ${open} unassigned`}</small></button>;
        })}
      </div>
      {isCommittee && (
        <div className="filters">
          <button onClick={() => setEdit(blank)}>Add course</button>
          <label>From catalog<select value="" onChange={(e) => {
            const c = catalog.data.find((x) => x.id === Number(e.target.value));
            setEdit({ ...blank, course_id: c.id, title: c.title, school_dept: c.school_dept, class_year: c.class_year, semr: c.semr, cr_hr: c.cr_hr, lec_hr: c.lec_hr, lab_hr: c.lab_hr, tut_hr: c.tut_hr });
          }}><option value="">Choose a course…</option>{(catalog.data ?? []).filter((c) => c.active && (dept === 'ALL' || c.school_dept === dept)).map((c) =>
            <option key={c.id} value={c.id}>{c.school_dept} · {c.code ? `${c.code} · ` : ''}{c.title}</option>)}</select></label>
          <button className="ghost" onClick={() => setCsvUp(true)}>Upload offering (CSV)</button>
          <button className="ghost" onClick={() => setImporting(true)}>Import from Excel</button>
          {!countOf(dept).length && <label>Copy another period<select value="" onChange={(e) => {
            const from = e.target.value;
            run(() => send(`/periods/${period.id}/copy`, 'POST', { from, dept }), (o) => `${o.added} course(s) copied without instructors.`);
          }}><option value="">Choose a period…</option>{(periods.data ?? []).filter((p) => p.id !== period.id).map((p) =>
            <option key={p.id} value={p.id}>{p.year} {p.term === 3 ? 'Summer' : `Sem ${p.term}`} {p.program}</option>)}</select></label>}
        </div>
      )}
      {csvUp && <CsvUpload title="Upload course offering" hint="Columns: title, dept (IT, CS or SE), class_year, semr (I or II), cr_hr, lec_hr, lab_hr, tut_hr, lec_sec, lab_sec, tut_sec. Courses already offered in this period are skipped." template="/templates/offerings" templateName="course-offering-template.csv" endpoint={`/periods/${period.id}/offerings/import-csv`} onClose={() => setCsvUp(false)} onDone={reload} />}
      {importing && <Import period={period} departments={departments} dept={dept} onClose={() => setImporting(false)} onDone={reload} />}
      <Table search empty="No courses offered here in this period yet." head={['Course', 'Dept', 'Class', 'Cr.Hr', 'Sections (lec / lab / tut)', 'Load', 'Instructor', 'Status', '']} rows={rows.map((o) => ({
        key: o.id,
        cells: [
          <span>{o.title}<small>{o.dept !== o.school_dept && o.dept}{o.start_date && ` · started ${o.start_date}`}</small></span>,
          <b className={`dept ${o.school_dept}`}>{o.school_dept}</b>,
          `Year ${o.class_year ?? '—'} · Sem ${o.semr || '—'}`, o.cr_hr, `${o.lec_sec} / ${o.lab_sec} / ${o.tut_sec}`, fmt(o.load),
          o.staff_name ?? <span className="tag warn">Unassigned{o.applicants > 0 && ` · ${o.applicants} applied`}</span>,
          o.review_status === 'approved' ? <span className="tag">Approved</span> : o.review_status === 'submitted' ? <span className="tag warn">With head</span> : o.review_status === 'returned' ? <span className="tag warn">Returned</span> : <span className="tag">Draft</span>,
          <span className="actions">
            {isCommittee && <button className="ghost" onClick={() => setAssign({ id: o.id, title: o.title, staff_id: o.staff_id ?? '' })}>{o.staff_id ? 'Change instructor' : 'Assign'}</button>}
            {isCommittee && <button className="ghost" onClick={() => setEdit(o)}>Edit</button>}
            {isCommittee && <button className="ghost danger" onClick={() => confirm(`Delete "${o.title}"?`) && run(() => send(`/offerings/${o.id}`, 'DELETE'), 'Course deleted.')}>Delete</button>}
            {canApply && !o.staff_id && <button className="ghost" onClick={() => run(() => send(`/offerings/${o.id}/apply`, 'POST', { apply: !o.applied }), o.applied ? 'Application withdrawn.' : 'Application sent.')}>
              {o.applied ? 'Withdraw' : 'Apply'}</button>}
          </span>,
        ],
      }))} />
      {assign && (
        <Modal title={`Assign instructor: ${assign.title}`} onClose={() => setAssign(null)}>
          <Form initial={assign} label="Save assignment" fields={[['staff_id', 'Instructor', [['', 'Unassigned'], ...(staff.data ?? []).map((s) => [s.id, `${s.name} (${s.dept_code})`])]]]}
            submit={async (v) => { await send(`/offerings/${assign.id}/assign`, 'PATCH', { staff_id: v.staff_id }); await reload(); setAssign(null); }} />
        </Modal>
      )}
      {edit && (
        <Modal title={edit.id ? 'Edit course' : 'Add course'} onClose={() => setEdit(null)}>
          <Form initial={edit} fields={[
            ['title', 'Course title', 'wide'], ['school_dept', 'Department', departments.map((d) => [d.code, `${d.code} · ${d.name}`])], ['dept', 'Given by another unit (optional)'], ['staff_id', 'Instructor', [['', 'Unassigned'], ...(staff.data ?? []).map((s) => [s.id, s.name])]],
            ['class_year', 'Class year', 'number'], ['semr', 'Class semester', [['', '—'], ['I', 'I'], ['II', 'II']]], ['size', 'Students', 'number'],
            ['cr_hr', 'Credit hours', 'number'], ['lec_hr', 'Lecture hours', 'number'], ['lab_hr', 'Lab hours', 'number'], ['tut_hr', 'Tutorial hours', 'number'],
            ['lec_sec', 'Lecture sections', 'number'], ['lab_sec', 'Lab sections', 'number'], ['tut_sec', 'Tutorial sections', 'number'],
            ['start_date', 'Class start date', 'date'],
          ]} submit={async (v) => { await send(edit.id ? `/offerings/${edit.id}` : `/periods/${period.id}/offerings`, edit.id ? 'PUT' : 'POST', v); await reload(); setEdit(null); }} />
        </Modal>
      )}
    </>
  );
}

function Import({ period, departments, dept: shown, onClose, onDone }) {
  const [school_dept, setDept] = useState(shown === 'ALL' ? departments[0].code : shown);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [msg, run] = useAction();
  const call = (data, commit) => send(`/periods/${period.id}/import`, 'POST', { data, commit, school_dept });
  return (
    <Modal title="Import course offering" onClose={onClose}>
      <p className="muted">Choose the department, then an .xlsx file in the department's course offering layout. You see a preview first. Importing replaces the courses of that department in this period; the other departments stay as they are.</p>
      <label>Department<select value={school_dept} onChange={(e) => { setDept(e.target.value); setPreview(null); }}>{departments.map((d) => <option key={d.code} value={d.code}>{d.code} · {d.name}</option>)}</select></label>
      <input type="file" accept=".xlsx" aria-label="Course offering file" onChange={(e) => {
        const f = e.target.files[0];
        setPreview(null);
        if (f) run(async () => { const data = await readFile(f); setFile(data); setPreview((await call(data, false)).rows); });
      }} />
      {msg}
      {preview && <>
        <Table head={['Instructor', 'Courses', 'Total load', 'Check']} rows={preview.map((r, i) => ({ key: i, cells: [
          <span>{r.name}{r.isNew && <span className="tag warn">new</span>}</span>, r.courses, fmt(r.total), r.warning] }))} />
        <p><button onClick={() => confirm(`Replace the ${school_dept} courses in this period with this file?`) &&
          run(async () => { await call(file, true); await onDone(); onClose(); })}>Import and replace</button></p>
      </>}
    </Modal>
  );
}
