import { useState } from 'react';
import { send, download } from '../api.js';
import { useData, useAction, Status, Table, Modal, fmt, readFile } from '../components/ui.jsx';

export const PAY = {
  awaiting_grades: 'Awaiting grade submission', grade_submitted: 'Grade submitted', verified: 'Grades verified',
  submitted_to_dsd: 'With Deputy Scientific Director', financial_review: 'Under financial review', approved: 'Approved', paid: 'Paid', returned: 'Returned for correction',
};
const NEXT = {
  grade_submitted: [['verified', 'Verify grades']], verified: [['submitted_to_dsd', 'Submit to Deputy Director']],
  submitted_to_dsd: [['financial_review', 'Mark in financial review']], financial_review: [['approved', 'Mark approved']], approved: [['paid', 'Mark paid']],
};

export default function Agreements({ me, period }) {
  const { data, error, reload } = useData(`/periods/${period.id}/agreements`);
  const [openId, setOpen] = useState(null);
  const [msg, run] = useAction(reload);
  if (!data) return <Status error={error} data={data} />;
  const isHead = me.role === 'department_head';
  const isFinance = me.role === 'finance';
  const financeTurn = (s) => ['submitted_to_dsd', 'financial_review', 'approved'].includes(s);
  const a = data.find((x) => x.id === openId);
  const patch = (body, ok) => run(() => send(`/agreements/${a.id}`, 'PATCH', body), ok);

  return (
    <>
      {!a && msg}
      <p className="actions">
        {isHead && <button onClick={() => run(() => send(`/periods/${period.id}/agreements/generate`, 'POST', {}),
          (r) => `${r.created} created, ${r.updated} updated.${r.skipped.length ? ` Skipped: ${r.skipped.join('; ')}` : ''}`)}>Generate agreements</button>}
        {me.role !== 'instructor' && data.length > 0 && <button className="ghost" onClick={() => run(() => download(`/periods/${period.id}/agreements-docx`, 'Agreements.docx'))}>Download all (Word)</button>}
      </p>
      <Table empty={period.program === 'regular' ? 'No agreements yet.' : 'No agreements yet. Assign courses and record class start dates, then generate.'}
        search head={['Instructor', 'Hours', 'Gross (Birr)', 'Deduction', 'Net (Birr)', 'Signatures', 'Payment status', '']} rows={data.map((x) => ({
          key: x.id,
          cells: [<span>{x.snapshot.staff.title}{x.snapshot.staff.name}{x.outdated && <small><span className="tag warn">load changed</span></small>}</span>,
            x.hours, fmt(x.amount), fmt(x.deduction), <b>{fmt(x.amount - x.deduction)}</b>, `${Object.keys(x.signatures).length} of ${me.signers.length}`,
            <span className="tag">{PAY[x.payment_status]}</span>, <button className="ghost" onClick={() => setOpen(x.id)}>Open</button>],
        }))}
        foot={data.length > 1 ? ['Total', '', fmt(data.reduce((t, x) => t + x.amount, 0)), fmt(data.reduce((t, x) => t + x.deduction, 0)),
          fmt(data.reduce((t, x) => t + x.amount - x.deduction, 0)), '', '', ''] : null} />

      {a && (
        <Modal title={`${a.snapshot.staff.name} · version ${a.version}`} onClose={() => setOpen(null)}>
          {msg}
          <p className="actions no-print">
            <button onClick={() => run(() => download(`/agreements/${a.id}/docx`, 'Agreement.docx'))}>Download Word</button>
            <button className="ghost" onClick={() => print()}>Print</button>
            {me.role !== 'instructor' && !['awaiting_grades', 'grade_submitted', 'returned'].includes(a.payment_status) &&
              <button className="ghost" onClick={() => run(() => download(`/agreements/${a.id}/package`, 'Payment package.zip'))}>Payment package (ZIP)</button>}
          </p>
          <article className="letter">
            {a.text.heading.map((h) => <p key={h} className="center">{h}</p>)}
            {a.text.to.map((t) => <p key={t}><b>{t}</b></p>)}
            {a.text.body.map((t) => <p key={t}>{t}</p>)}
            {me.signers.map(([k, label]) => (
              <div className="sign" key={k}>
                <span>{label} Signature / Date {a.signatures[k] && <em>signed {a.signatures[k]}</em>}</span>
                {(isHead ? !['deputy_director', 'director'].includes(k) : me.role === k || (isFinance && k === 'finance')) && <button className="ghost no-print" onClick={() => patch({ sign: k }, 'Signature record updated.')}>{a.signatures[k] ? 'Undo' : ['deputy_director', 'director'].includes(me.role) ? 'Sign' : 'Record signed'}</button>}
              </div>
            ))}
            <h3>Attachment: course load</h3>
            <Table head={['Course', "Dep't", 'Load']} rows={a.snapshot.courses.map((c, i) => ({ key: i, cells: [c.title, c.dept, fmt(c.load)] }))} />
            <dl>{a.snapshot.summary.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{fmt(v)}</dd></div>)}</dl>
          </article>

          <section className="no-print">
            <h3>Grades and payment</h3>
            <p><span className="tag">{PAY[a.payment_status]}</span> {a.comment}</p>
            {a.submission && <p><button className="link" onClick={() => run(() => download(`/submissions/${a.submission.id}/file`, a.submission.name))}>{a.submission.name}</button></p>}
            {(isHead || me.role === 'instructor') && ['awaiting_grades', 'grade_submitted', 'returned'].includes(a.payment_status) && (
              <label>Upload grade sheet (PDF, image, Excel or Word, up to 3 MB)
                <input type="file" accept=".pdf,.png,.jpg,.jpeg,.xlsx,.docx" onChange={(e) => {
                  const f = e.target.files[0];
                  if (f) run(async () => send(`/agreements/${a.id}/submission`, 'POST', { name: f.name, mime: f.type, data: await readFile(f) }), 'Grades submitted.');
                }} /></label>
            )}
            {(isHead || (isFinance && financeTurn(a.payment_status))) && (
              <p className="actions">
                {(NEXT[a.payment_status] ?? []).map(([status, label]) => <button key={status} onClick={() => patch({ status }, 'Status updated.')}>{label}</button>)}
                {!['awaiting_grades', 'returned', 'paid'].includes(a.payment_status) && <button className="ghost danger" onClick={() => {
                  const comment = prompt('Why is it returned?'); if (comment) patch({ status: 'returned', comment }, 'Returned.'); }}>Return</button>}
                <button className="ghost" onClick={() => { const d = prompt('Approved deduction in Birr (income tax etc.)', a.deduction); if (d !== null) patch({ deduction: d }, 'Deduction saved.'); }}>Set deduction</button>
              </p>
            )}
          </section>
        </Modal>
      )}
    </>
  );
}
