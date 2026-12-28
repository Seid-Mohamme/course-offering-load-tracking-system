import { useState } from 'react';
import { send, download } from '../api.js';
import { useAction, Modal } from './ui.jsx';

const readText = (file) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsText(file); });

/** Upload many instructors at once from a CSV file (save the Excel sheet as CSV). */
export default function StaffImport({ me, onClose, onDone }) {
  const [csv, setCsv] = useState('');
  const [result, setResult] = useState(null);
  const [msg, run] = useAction();
  const admin = me.role === 'admin';
  const [accounts, setAccounts] = useState(false);
  return (
    <Modal title="Upload instructors" onClose={() => { onClose(); if (result) onDone(); }}>
      <p className="muted">Columns: staff_no, name, dept, title, email, rank. {admin ? 'Any department.' : `Only ${me.dept_code} instructors can be added.`} Staff IDs that already exist are skipped.</p>
      <p><button className="ghost" onClick={() => download('/templates/staff', 'instructors-template.csv')}>Download template</button></p>
      <input type="file" accept=".csv,.txt" aria-label="CSV file" onChange={(e) => e.target.files[0] && readText(e.target.files[0]).then(setCsv)} />
      <label>or paste the rows<textarea rows="6" value={csv} onChange={(e) => setCsv(e.target.value)} /></label>
      {admin && <label><input type="checkbox" checked={accounts} onChange={(e) => setAccounts(e.target.checked)} /> Also create an instructor login for each person</label>}
      {msg}
      {result ? (
        <>
          <p className="notice good">{result.created.length} added, {result.skipped.length} skipped.</p>
          <ul>{result.skipped.map((x) => <li key={x}>{x}</li>)}</ul>
          {result.accounts.length > 0 && <p className="notice warn">Temporary passwords (shown once): {result.accounts.map((a) => `${a.username} / ${a.password}`).join(' ; ')}</p>}
        </>
      ) : <p><button disabled={!csv.trim()} onClick={() => run(async () => { const r = await send('/staff/import', 'POST', { csv, create_accounts: accounts }); if (r.error) throw new Error(r.error); setResult(r); })}>Upload</button></p>}
    </Modal>
  );
}
