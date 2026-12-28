import { useState } from 'react';
import { send, download } from '../api.js';
import { useData, useAction, Status, Table, Modal } from '../components/ui.jsx';

const readText = (file) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsText(file); });

function Upload({ title, hint, onClose, onSend, extra }) {
  const [csv, setCsv] = useState('');
  const [result, setResult] = useState(null);
  const [msg, run] = useAction();
  return (
    <Modal title={title} onClose={onClose}>
      <p className="muted">{hint}</p>
      <input type="file" accept=".csv,.txt" aria-label="CSV file" onChange={(e) => e.target.files[0] && readText(e.target.files[0]).then(setCsv)} />
      <label>or paste the rows<textarea rows="6" value={csv} onChange={(e) => setCsv(e.target.value)} /></label>
      {extra}
      {msg}
      {result ? (
        <>
          <p className="notice good">{result.added} added, {result.skipped.length} skipped.</p>
          {result.unmatched?.length > 0 && <p className="notice warn">Not in this period's offering (check the spelling): {result.unmatched.join(', ')}</p>}
          <ul>{result.skipped.map((x) => <li key={x}>{x}</li>)}</ul>
        </>
      ) : <p><button disabled={!csv.trim()} onClick={() => run(async () => setResult(await onSend(csv)))}>Upload</button></p>}
    </Modal>
  );
}

export default function Timetable({ me, period }) {
  const cal = useData('/calendar');
  const sched = useData(`/periods/${period.id}/schedule`);
  const [modal, setModal] = useState(null);
  const [replace, setReplace] = useState(false);
  const [dept, setDept] = useState(me.departments?.[0]?.code ?? 'IT');
  const [msg, run] = useAction(async () => { await cal.reload(); await sched.reload(); });
  const canUpload = me.role === 'registrar'; // only the registrar uploads; everyone else views
  if (!cal.data || !sched.data) return <Status error={cal.error || sched.error} data={cal.data && sched.data} />;
  return (
    <>
      {msg}
      <h2>Academic calendar</h2>
      {canUpload && <p className="actions">
        <button className="ghost" onClick={() => download('/templates/calendar', 'academic-calendar-template.csv')}>Download template</button>
        <button onClick={() => setModal('cal')}>Upload calendar</button></p>}
      <Table search empty="No calendar uploaded yet." head={['Date', 'Event', 'Category', canUpload ? '' : null].filter((h) => h !== null)} rows={cal.data.map((e) => ({
        key: e.id, cells: [`${e.start_date}${e.end_date ? ` to ${e.end_date}` : ''}`, e.title, e.category,
          ...(canUpload ? [<button className="ghost danger" onClick={() => run(() => send(`/calendar/${e.id}`, 'DELETE'), 'Event removed.')}>Remove</button>] : [])] }))} />
      <h2>Class schedule · {period.year} {period.term === 3 ? 'Summer' : `Semester ${period.term}`} {period.program}</h2>
      <p className="muted">Each course name must match a course offered in this period. The registrar uploads it. It is shown on the public website, and to each instructor beside the course, after the dean approves the offering.</p>
      {canUpload && <p className="actions">
        <button className="ghost" onClick={() => download('/templates/schedule', 'class-schedule-template.csv')}>Download template</button>
        <button onClick={() => setModal('sched')}>Upload schedule</button>
        <label className="inline">Department<select value={dept} onChange={(e) => setDept(e.target.value)}>{me.departments.map((d) => <option key={d.code}>{d.code}</option>)}</select></label>
        <button className="ghost danger" onClick={() => confirm(`Remove the ${dept} schedule of this period?`) && run(() => send(`/periods/${period.id}/schedule?dept=${dept}`, 'DELETE'), 'Schedule removed.')}>Clear</button></p>}
      <Table search empty="No class schedule uploaded for this period." head={['Dept', 'Batch', 'Course', 'Type', 'Day', 'Time', 'Room', 'Instructor', ...(canUpload || me.role === 'committee' || me.role === 'department_head' ? ['Aligned'] : [])]} rows={sched.data.map((r) => ({
        key: r.id, cells: [<b className={`dept ${r.dept_code}`}>{r.dept_code}</b>, `Year ${r.class_year ?? '—'}${r.section && ` · ${r.section}`}`, r.course_title, r.kind, r.day_name, `${r.start_time}–${r.end_time}`, r.room,
          r.instructor ?? '—', ...(canUpload || me.role === 'committee' || me.role === 'department_head' ? [r.matched ? <span className="tag">Yes</span> : <span className="tag warn">No matching course</span>] : [])] }))} />
      {modal === 'cal' && <Upload title="Upload academic calendar" hint="CSV with: title, start_date, end_date, category, note. Dates are YYYY-MM-DD. Download the template to start."
        onClose={() => { setModal(null); cal.reload(); }} onSend={(csv) => send('/calendar/import', 'POST', { csv, replace })}
        extra={<label><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Replace the whole calendar</label>} />}
      {modal === 'sched' && <Upload title="Upload class schedule" hint={`CSV with: course, class_year, section, type, day, start, end, room. It replaces the schedule of the chosen department for this period.`}
        onClose={() => { setModal(null); sched.reload(); }} onSend={(csv) => send(`/periods/${period.id}/schedule/import`, 'POST', { csv, dept })}
        extra={<label>Department<select value={dept} onChange={(e) => setDept(e.target.value)}>{me.departments.map((d) => <option key={d.code}>{d.code}</option>)}</select></label>} />}
    </>
  );
}
