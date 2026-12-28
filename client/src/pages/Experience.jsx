import { useState } from 'react';
import { send } from '../api.js';
import { useData, useAction, Status, Table, Form } from '../components/ui.jsx';

/** Earlier teaching experience, and the track of every instructor of the school. */
export default function Experience({ me }) {
  const isInstructor = me.role === 'instructor';
  const staff = useData(isInstructor ? null : '/staff');
  const track = useData(isInstructor ? null : '/track');
  const [staffId, setStaffId] = useState('');
  const id = isInstructor ? me.staff_id : staffId;
  const mine = useData(id ? `/experience?staff_id=${id}` : null);
  const [msg, run] = useAction(mine.reload);
  const canEdit = isInstructor || ['committee', 'department_head'].includes(me.role);
  return (
    <>
      {msg}
      {!isInstructor && <>
        <h2>Track of all instructors</h2>
        <Table search empty="No staff." head={['Instructor', 'Dept', 'Courses taught (system)', 'Different courses', 'Semesters', 'Declared earlier semesters', 'Chosen now', '']} rows={(track.data ?? []).map((s) => ({
          key: s.id, cells: [`${s.title}${s.name}`, <b className={`dept ${s.dept_code}`}>{s.dept_code}</b>, s.courses_taught, s.different_courses, s.semesters, s.declared_semesters, s.interests,
            <button className="ghost" onClick={() => { setStaffId(String(s.id)); scrollTo(0, document.body.scrollHeight); }}>Details</button>] }))} />
        <h2>One instructor</h2>
        <label>Instructor<select value={staffId} onChange={(e) => setStaffId(e.target.value)}><option value="">Choose…</option>{(staff.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.dept_code})</option>)}</select></label>
      </>}
      {id && !mine.data && <Status error={mine.error} data={mine.data} />}
      {mine.data && <>
        <h2>Courses recorded by the system{!isInstructor && ` for ${mine.data.staff.name}`}</h2>
        <Table empty="No offered courses recorded yet. The record grows each time the committee approves an offering." head={['Course', 'Semesters', 'Which']} rows={mine.data.recorded.map((r) => ({ key: r.title, cells: [r.title, r.semesters, r.periods.join(', ')] }))} />
        <h2>Earlier experience declared</h2>
        <p className="muted">Semesters taught before the system was in use. They count together with the recorded semesters when the system proposes the offering.</p>
        <Table empty="Nothing declared yet." head={['Course', 'Semesters', 'Note', 'Entered by', '']} rows={mine.data.declared.map((d) => ({ key: d.id, cells: [d.title, d.semesters, d.note, d.entered_by,
          canEdit ? <button className="ghost danger" onClick={() => run(() => send(`/experience/${d.id}`, 'DELETE'), 'Removed.')}>Remove</button> : ''] }))} />
        {canEdit && <Form key={mine.data.declared.length} initial={{ course_title: '', semesters: 1, note: '' }} label="Add or update" fields={[['course_title', 'Course title', 'wide'], ['semesters', 'Semesters taught', 'number'], ['note', 'Note (optional)']]}
          submit={async (v) => { await send('/experience', 'PUT', { ...v, staff_id: id }); await mine.reload(); }} />}
      </>}
    </>
  );
}
