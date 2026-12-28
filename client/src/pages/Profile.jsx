import { useState } from 'react';
import { send } from '../api.js';
import { Form } from '../components/ui.jsx';

export default function Profile({ me, refresh }) {
  const [saved, setSaved] = useState(false);
  const s = me.staff;
  if (!s) return <p className="empty">This account has no staff profile.</p>;
  return (
    <>
      <dl className="profile">
        {[['Staff ID', s.staff_no], ['Name', `${s.title}${s.name}`], ['Department', s.department], ['Academic rank', me.ranks[s.rank] ?? 'Not set'],
          ['Status', s.status.replace('_', ' ')]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      <p className="muted">Ask the department head to correct the details above.</p>
      <h2>Details you can update</h2>
      {saved && <p className="notice good" role="status">Profile saved.</p>}
      <Form initial={s} fields={[['phone', 'Phone'], ['qualification', 'Qualification'], ['specialization', 'Specialization']]}
        submit={async (v) => { await send('/profile', 'PUT', v); await refresh(); setSaved(true); }} />
    </>
  );
}
