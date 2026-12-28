import { useState } from 'react';
import { send } from '../api.js';
import { useData, useAction, Status, Table, Form, Modal } from '../components/ui.jsx';

const when = (d) => new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Addis_Ababa', dateStyle: 'medium', timeStyle: 'short' });
const stateOf = (w, now) => (!w ? 'none' : new Date(w.opens_at) > now ? 'soon' : new Date(w.deadline) <= now ? 'closed' : 'open');
const LABEL = { none: 'Not opened', soon: 'Opens later', open: 'Open', closed: 'Closed' };

export default function Interest({ me, period }) {
  const { data, error, reload } = useData(`/periods/${period.id}/interest`);
  if (!data) return <Status error={error} data={data} />;
  return me.role === 'instructor' ? <Choose period={period} data={data} reload={reload} /> : <Overview me={me} period={period} data={data} reload={reload} />;
}

/** The instructor chooses up to 3 courses, from different batches, before the deadline. */
function Choose({ period, data, reload }) {
  const now = new Date(data.now);
  const w = data.windows[0];
  const state = stateOf(w, now);
  const [picked, setPicked] = useState(data.picks.map((p) => p.offering_id));
  const [msg, run] = useAction(reload);
  const byId = Object.fromEntries(data.offerings.map((o) => [o.id, o]));
  const years = picked.map((id) => byId[id]?.class_year).filter((y) => y != null);
  const toggle = (o) => setPicked((p) => (p.includes(o.id) ? p.filter((x) => x !== o.id) : [...p, o.id]));
  const blocked = (o) => !picked.includes(o.id) && (picked.length >= data.max || (o.class_year != null && years.includes(o.class_year)));
  const depts = [...new Set(data.offerings.map((o) => o.school_dept))];
  return (
    <>
      {msg}
      <p className={`notice ${state === 'open' ? 'good' : 'bad'}`}>
        {state === 'open' ? `Choose up to ${data.max} courses, each from a different batch. Deadline: ${when(w.deadline)}.`
          : state === 'soon' ? `Course interest opens on ${when(w.opens_at)}.` : state === 'closed' ? `The deadline was ${when(w.deadline)}. Your choices are final; ask the committee for a change.`
            : 'Course interest has not been opened for your department yet.'}
      </p>
      <div className="picks" aria-live="polite">
        <h2>Your choices ({picked.length} of {data.max})</h2>
        {picked.length === 0 ? <p className="muted">Select courses below. Your first choice counts most when experience is equal.</p> : (
          <ol>{picked.map((id, i) => <li key={id}><b>{byId[id]?.title}</b> <span className={`dept ${byId[id]?.school_dept}`}>{byId[id]?.school_dept}</span> Year {byId[id]?.class_year ?? '—'}
            <button className="ghost" disabled={i === 0 || state !== 'open'} onClick={() => setPicked((p) => { const n = [...p]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n; })}>Up</button>
            <button className="ghost" disabled={state !== 'open'} onClick={() => toggle(byId[id])}>Remove</button></li>)}</ol>)}
        <button disabled={state !== 'open'} onClick={() => run(() => send(`/periods/${period.id}/interest/mine`, 'PUT', { offering_ids: picked }), 'Your choices are saved.')}>Save my choices</button>
      </div>
      {depts.map((d) => (
        <section key={d}>
          <h2><span className={`dept ${d}`}>{d}</span> courses</h2>
          <Table search empty="No open courses." head={['Course', 'Batch', 'Cr.Hr', 'Your earlier semesters', '']} rows={data.offerings.filter((o) => o.school_dept === d).map((o) => ({
            key: o.id, cells: [o.title, `Year ${o.class_year ?? '—'} · Sem ${o.semr || '—'}`, o.cr_hr,
              o.experience.recorded + o.experience.declared > 0 ? <span className="tag">{o.experience.recorded + o.experience.declared} semester(s)</span> : '—',
              <button className={picked.includes(o.id) ? '' : 'ghost'} disabled={state !== 'open' || blocked(o)} onClick={() => toggle(o)}>{picked.includes(o.id) ? 'Chosen' : 'Choose'}</button>],
          }))} />
        </section>
      ))}
      <p className="muted">Courses you have taught before are offered to the instructor with the most earlier semesters. Add your earlier courses under Teaching experience.</p>
    </>
  );
}

/** Committee: sets the deadline, sees who chose what. Heads and dean: view. */
function Overview({ me, period, data, reload }) {
  const now = new Date(data.now);
  const isCommittee = me.role === 'committee';
  const [setting, setSetting] = useState(null);
  const [msg, run] = useAction(reload);
  const depts = me.departments;
  const toLocal = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };
  const chosen = data.instructors.filter((i) => i.submitted).length;
  return (
    <>
      {msg}
      <div className="stats">
        {depts.map((d) => { const w = data.windows.find((x) => x.dept_code === d.code); const st = stateOf(w, now);
          return <div key={d.code}><b>{d.code}</b><span>{LABEL[st]}{w && ` · until ${when(w.deadline)}`}</span></div>; })}
        <div><b>{chosen} / {data.instructors.length}</b><span>Instructors who chose courses</span></div>
      </div>
      {isCommittee && (
        <div className="filters">
          <button onClick={() => setSetting({ dept: 'ALL', opens_at: toLocal(new Date()), deadline: toLocal(new Date(Date.now() + 14 * 864e5)) })}>Set deadline</button>
          <button className="ghost" onClick={() => run(() => send(`/periods/${period.id}/interest/remind`, 'POST'), (o) => `Reminder sent to ${o.sent} instructor(s) who have not chosen.`)}>Remind instructors who have not chosen</button>
        </div>
      )}
      {setting && (
        <Modal title="Course interest deadline" onClose={() => setSetting(null)}>
          <Form initial={setting} label="Open course interest" fields={[
            ['dept', 'Department', [['ALL', 'All departments (IT, CS, SE)'], ...depts.map((d) => [d.code, `${d.code} · ${d.name}`])]],
            ['opens_at', 'Opens', 'datetime-local'], ['deadline', 'Deadline', 'datetime-local']]}
          submit={async (v) => { await send(`/periods/${period.id}/interest/windows`, 'PUT', { dept: v.dept, opens_at: new Date(v.opens_at).toISOString(), deadline: new Date(v.deadline).toISOString() }); await reload(); setSetting(null); }} />
          <p className="muted">Instructors of the chosen departments are notified.</p>
        </Modal>
      )}
      <h2>Choices by course</h2>
      <Table search empty="No courses offered in this period yet." head={['Course', 'Dept', 'Batch', 'Interested instructors (earlier semesters, choice)']} rows={data.offerings.map((o) => ({
        key: o.id, cells: [<span>{o.title}{o.staff_name && <small>Assigned: {o.staff_name}</small>}</span>, <b className={`dept ${o.school_dept}`}>{o.school_dept}</b>, `Year ${o.class_year ?? '—'}`,
          o.interested.length ? <span className="chips">{o.interested.map((i) => <span key={i.staff_id} className="tag" title={`${i.recorded} recorded + ${i.declared} declared`}>{i.name} · {i.total} sem · #{i.choice}</span>)}</span> : <span className="muted">No one yet</span>],
      }))} />
      <h2>Instructors who have not chosen</h2>
      <p>{data.instructors.filter((i) => !i.submitted).map((i) => `${i.name} (${i.dept_code})`).join(', ') || 'Everyone has chosen.'}</p>
    </>
  );
}
