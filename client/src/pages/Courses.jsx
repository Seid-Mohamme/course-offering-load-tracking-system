import { useState } from 'react';
import { send } from '../api.js';
import { useData, Status, Table, Modal, Form } from '../components/ui.jsx';
import CsvUpload from '../components/CsvUpload.jsx';

export default function Courses({ me }) {
  const { data, error, reload } = useData('/courses');
  const [edit, setEdit] = useState(null);
  const [upload, setUpload] = useState(false);
  if (!data) return <Status error={error} data={data} />;
  const isHead = me.role === 'department_head'; // only a department head adds or uploads courses, for the own department
  return (
    <>
      <p className="lead">{isHead ? `Courses of ${me.dept_code} by batch and semester. The committee offers them each semester.` : 'The courses of every department by batch and semester, kept by each department head.'}</p>
      {isHead && <p className="actions"><button className="ghost" onClick={() => setUpload(true)}>Upload courses (CSV)</button><button onClick={() => setEdit({ school_dept: me.dept_code, dept: me.dept_code, cr_hr: 3, lec_hr: 2, lab_hr: 3, tut_hr: 0, active: 'true' })}>Add course</button></p>}
      {upload && <CsvUpload title="Upload courses" hint={`Columns: code, title, class_year (batch), semr (I or II), cr_hr, ects, lec_hr, lab_hr, tut_hr. Courses are added to ${me.dept_code}; a title that already exists is updated.`} template="/templates/courses" templateName="courses-template.csv" endpoint="/courses/import" onClose={() => setUpload(false)} onDone={reload} />}
      <Table search head={['Code', 'Course title', 'Dept', 'Cr.Hr', 'ECTS', 'Lec / Lab / Tut', 'Year · Sem', 'Status', '']} rows={data.map((c) => ({
        key: c.id, cells: [c.code ?? '—', c.title, <b className={`dept ${c.school_dept}`}>{c.school_dept}</b>, c.cr_hr, c.ects ?? '—', `${c.lec_hr} / ${c.lab_hr} / ${c.tut_hr}`,
          `${c.class_year ?? '—'} · ${c.semr || '—'}`, c.active ? 'Active' : <span className="tag warn">Inactive</span>,
          isHead && c.school_dept === me.dept_code ? <button className="ghost" onClick={() => setEdit({ ...c, active: String(c.active) })}>Edit</button> : ''],
      }))} />
      {edit && (
        <Modal title={edit.id ? 'Edit course' : 'Add course'} onClose={() => setEdit(null)}>
          <Form initial={edit} fields={[
            ['title', 'Course title', 'wide'], ['code', 'Course code'], ['cr_hr', 'Credit hours', 'number'], ['ects', 'ECTS', 'number'],
            ['lec_hr', 'Lecture hours', 'number'], ['lab_hr', 'Lab hours', 'number'], ['tut_hr', 'Tutorial hours', 'number'], ['class_year', 'Class year', 'number'],
            ['semr', 'Semester', [['', '—'], ['I', 'I'], ['II', 'II']]], ['active', 'Status', [['true', 'Active'], ['false', 'Inactive']]],
          ]} submit={async (v) => { await send(edit.id ? `/courses/${edit.id}` : '/courses', edit.id ? 'PUT' : 'POST', v); await reload(); setEdit(null); }} />
        </Modal>
      )}
    </>
  );
}
