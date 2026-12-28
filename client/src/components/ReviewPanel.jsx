import { useState } from 'react';
import { send } from '../api.js';
import { useData, useAction, Status } from './ui.jsx';

const LABEL = { draft: 'Draft (committee)', submitted: 'Waiting for the department head', head_approved: 'Approved by the head', dean_approved: 'Approved by the dean. The committee publishes it', approved: 'Published', returned: 'Returned to the committee' };

/** Committee sends each department's offering to its head; the head approves or returns it. */
export default function ReviewPanel({ me, period, onChange }) {
  const { data, error, reload } = useData(`/periods/${period.id}/review`);
  const [msg, run] = useAction(async () => { await reload(); onChange?.(); });
  const [note, setNote] = useState('');
  if (!data) return <Status error={error} data={data} />;
  const { departments, waitingForDean, readyToPublish, telegram } = data;
  const committee = me.role === 'committee';
  const head = me.role === 'department_head';
  const submit = (dept, force) => send(`/periods/${period.id}/review/submit`, 'POST', { dept, force }).catch(async (e) => {
    if (/Send anyway/.test(e.message) && confirm(e.message)) return submit(dept, true);
    throw e;
  });
  return (
    <section className="review">
      {msg}
      <h2>Review and approval</h2>
      <p className="muted">The committee prepares the offering and sends it to each department head. After every department head approves, it goes to the school dean, then back to the committee, which publishes it. Instructors, the public website and Telegram get it only after publication.</p>
      <div className="depts">
        {departments.map((d) => (
          <article key={d.dept_code} className={`rv ${d.status}`}>
            <b className={`dept ${d.dept_code}`}>{d.dept_code}</b>
            <h3>{LABEL[d.status]}</h3>
            <p className="muted">{d.courses} courses · {d.assigned} with an instructor{d.note && ` · ${d.note}`}</p>
            {committee && d.courses > 0 && !['approved', 'submitted', 'head_approved', 'dean_approved'].includes(d.status) &&
              <button onClick={() => run(() => submit(d.dept_code), `${d.dept_code} offering sent to the department head.`)}>Send to the {d.dept_code} head</button>}
            {head && d.status === 'submitted' && (
              <>
                <label>Reason (needed to return)<input value={note} onChange={(e) => setNote(e.target.value)} /></label>
                <p className="actions">
                  <button onClick={() => run(() => send(`/periods/${period.id}/review/decision`, 'POST', { decision: 'approve' }), 'Approved. Instructors are told and the offering is published.')}>Approve</button>
                  <button className="ghost danger" onClick={() => run(() => send(`/periods/${period.id}/review/decision`, 'POST', { decision: 'return', note }), 'Returned to the committee.')}>Return</button>
                </p>
              </>
            )}
          </article>
        ))}
      </div>
      {readyToPublish && <p className="notice warn">The school dean approved. {committee ? <button onClick={() => run(() => send(`/periods/${period.id}/review/publish`, 'POST', {}), (r) => `Published on the website. ${r.telegram?.sent ? 'Posted on Telegram.' : 'Telegram: ' + (r.telegram?.error ?? 'not sent')}`)}>Publish on the website and Telegram</button> : 'The committee publishes it next.'}</p>}
      {waitingForDean && <p className="notice warn">All department heads approved. Waiting for the school dean.</p>}
      {['committee', 'school_dean'].includes(me.role) && departments.some((d) => d.status === 'approved') && (
        <p><button className="ghost" onClick={() => run(() => send(`/periods/${period.id}/share-telegram`, 'POST', {}), 'Posted on Telegram.')}>Share on Telegram</button>
          {!telegram && <small className="muted"> Telegram is not set up on the server yet (TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID).</small>}</p>)}
      {committee && departments.some((d) => d.courses > 0 && ['draft', 'returned'].includes(d.status)) && departments.filter((d) => d.courses > 0).length > 1 &&
        <p><button className="ghost" onClick={() => run(() => submit(undefined), 'Sent to the department heads.')}>Send all departments</button></p>}
    </section>
  );
}
