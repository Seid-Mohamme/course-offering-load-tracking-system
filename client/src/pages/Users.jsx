import { useState } from 'react';
import { send } from '../api.js';
import { useData, useAction, Status, Table, Modal, Form } from '../components/ui.jsx';

const ROLES = { admin: 'System administrator', committee: 'Course offering committee', department_head: 'Department head', school_dean: 'School dean', finance: 'Finance officer', registrar: 'Registrar (calendar and class schedule)', deputy_director: 'Deputy Scientific Director (signs agreements)', director: 'Scientific Director (signs agreements)', instructor: 'Instructor' };

function csvOf(rows) { return ['staff_no,name,username,temporary_password', ...rows.map((r) => [r.staff_no, `"${r.name}"`, r.username, r.password].join(','))].join('\n'); }
function save(name, text) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'text/csv' })), download: name });
  document.body.appendChild(a); a.click(); a.remove();
}

function Credentials({ rows, onClose }) {
  return (
    <Modal title="Temporary passwords" onClose={onClose}>
      <p className="notice warn">These passwords are shown only once. Download or print them now and hand them out. Each person must choose a new password at first sign-in.</p>
      <Table head={['Staff ID', 'Name', 'Username', 'Temporary password']} rows={rows.map((r) => ({ key: r.username, cells: [r.staff_no, r.name, r.username, <code>{r.password}</code>] }))} empty="No accounts were created." />
      {rows.length > 0 && <p><button onClick={() => save('coalts-logins.csv', csvOf(rows))}>Download CSV</button> <button className="ghost" onClick={() => print()}>Print</button></p>}
    </Modal>
  );
}

export default function Users({ me }) {
  const { data, error, reload } = useData('/users');
  const staff = useData('/staff');
  const [add, setAdd] = useState(null);
  const [creds, setCreds] = useState(null);
  const [imp, setImp] = useState(null);
  const [msg, run] = useAction(async () => { await reload(); await staff.reload(); });
  if (!data) return <Status error={error} data={data} />;
  const without = (staff.data ?? []).filter((s) => !s.user_id);
  const reset = (u) => confirm(`Reset the password of ${u.username}? A new temporary password will be shown once.`) && run(async () => {
    const r = await send(`/users/${u.id}`, 'PATCH', { reset: true });
    setCreds([{ staff_no: u.staff_no ?? '', name: u.name ?? u.full_name ?? '', username: u.username, password: r.password }]);
  }, 'Password reset. The person must choose a new one at next sign-in.');
  const bulk = () => run(async () => { const r = await send('/users/bulk-staff', 'POST', {}); setCreds(r.created); }, 'Logins created.');
  return (
    <>
      {msg}
      <p className="actions">
        <button onClick={() => setAdd({ role: 'committee', dept_code: 'IT' })}>Add account</button>
        <button className="ghost" disabled={!without.length} onClick={bulk}>Create logins for all staff ({without.length} without)</button>
        <button className="ghost" onClick={() => setImp({ csv: '', create_accounts: true })}>Import staff list (CSV)</button>
      </p>
      <Table search head={['Username', 'Name', 'Email', 'Role', 'Status', '']} rows={data.map((u) => ({
        key: u.id, cells: [u.username, u.name ?? u.full_name ?? '—', u.email ?? '—', `${ROLES[u.role]}${u.dept_code ? ` (${u.dept_code})` : ''}`,
          !u.active ? <span className="tag warn">Disabled</span> : u.must_change ? 'Not signed in yet' : 'Active',
          u.id === me.id ? <small>You</small> : <span className="actions"><button className="ghost" onClick={() => reset(u)}>Reset password</button>
            <button className={`ghost ${u.active ? 'danger' : ''}`} onClick={() => run(() => send(`/users/${u.id}`, 'PATCH', { active: !u.active }), u.active ? 'Account disabled.' : 'Account enabled.')}>
              {u.active ? 'Disable' : 'Enable'}</button></span>],
      }))} />
      {add && (
        <Modal title="Add account" onClose={() => setAdd(null)}>
          <Form initial={add} label="Create account" fields={[
            ['role', 'Role', Object.entries(ROLES).filter(([k]) => k !== 'instructor').map(([k, t]) => [k, t]).concat([['instructor', 'Instructor (linked to a staff record)']])],
            ...(add.role === 'instructor' ? [['staff_id', 'Instructor', [['', 'Choose…'], ...without.map((s) => [s.id, `${s.staff_no} · ${s.name}`])]]]
              : [['full_name', 'Full name'], ['username', 'Username']]),
            ...(add.role === 'department_head' ? [['dept_code', 'Department', me.departments.map((d) => [d.code, `${d.code} · ${d.name}`])]] : []),
            ['email', 'Email (optional)', 'email'], ['password', 'Temporary password (10+ characters)', 'password'],
          ]} submit={async (v) => { await send('/users', 'POST', v); await reload(); await staff.reload(); setAdd(null); }} onChange={(v) => v.role !== add.role && setAdd({ ...add, ...v })} />
        </Modal>
      )}
      {imp && (
        <Modal title="Import staff list" onClose={() => setImp(null)}>
          {imp.result ? (
            <>
              <p className="notice good">{imp.result.created.length} added, {imp.result.skipped.length} skipped.</p>
              {imp.result.skipped.length > 0 && <ul>{imp.result.skipped.map((s) => <li key={s}>{s}</li>)}</ul>}
              {imp.result.accounts.length > 0 && <p><button onClick={() => { setCreds(imp.result.accounts); setImp(null); }}>Show temporary passwords</button></p>}
            </>
          ) : (
            <form className="grid" onSubmit={async (e) => { e.preventDefault(); await run(async () => { const result = await send('/staff/import', 'POST', imp); setImp({ ...imp, result }); }); }}>
              <label className="wide">Paste rows copied from Excel or a CSV file. Columns: staff_no, name, dept (IT / CS / SE), title, email, rank
                <textarea rows="8" value={imp.csv} onChange={(e) => setImp({ ...imp, csv: e.target.value })} placeholder={'DDU-0101,Abebe Kebede,CS,Mr.,abebe@ddu.edu.et,lecturer'} /></label>
              <label className="wide"><input type="checkbox" checked={imp.create_accounts} onChange={(e) => setImp({ ...imp, create_accounts: e.target.checked })} /> Also create an instructor login for each person</label>
              <div className="wide"><button>Import</button></div>
            </form>
          )}
        </Modal>
      )}
      {creds && <Credentials rows={creds} onClose={() => setCreds(null)} />}
    </>
  );
}
