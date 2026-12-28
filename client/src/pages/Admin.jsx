import { useState } from 'react';
import { send } from '../api.js';
import { useData, useAction, Status, Table, Modal, Form } from '../components/ui.jsx';
import StaffImport from '../components/StaffImport.jsx';

const POSITIONS = { none: 'No position', dept_head: 'Department head', coordinator: 'Coordinator', school_dean: 'School dean' };
const STATUSES = { active: 'Active', requested: 'Requested', study_leave: 'Study leave', maternity_leave: 'Maternity leave', inactive: 'Inactive' };

function RankHistory({ me, staff, onClose }) {
  const { data, error, reload } = useData(`/staff/${staff.id}/ranks`);
  return (
    <Modal title={`Academic rank history: ${staff.name}`} onClose={onClose}>
      {!data ? <Status error={error} data={data} /> : <Table empty="No history yet." head={['From year', 'Rank', 'Note', 'Recorded by']} rows={data.map((r) => ({ key: r.id, cells: [r.effective_year ?? '—', me.ranks[r.rank] ?? '—', r.note, r.changed_by] }))} />}
      {me.role === 'department_head' && <Form key={data?.length} initial={{ rank: staff.rank ?? 'lecturer', effective_year: new Date().getFullYear(), note: '' }} label="Add to history" fields={[['rank', 'Rank', Object.entries(me.ranks)], ['effective_year', 'Started in year (e.g. 2017)', 'number'], ['note', 'Note']]}
        submit={async (v) => { await send(`/staff/${staff.id}/ranks`, 'POST', v); await reload(); }} />}
    </Modal>
  );
}

export function Staff({ me }) {
  const { data, error, reload } = useData('/staff');
  const [edit, setEdit] = useState(null);
  const [history, setHistory] = useState(null);
  const [upload, setUpload] = useState(false);
  if (!data) return <Status error={error} data={data} />;
  const isHead = ['department_head', 'admin'].includes(me.role);
  return (
    <>
      {history && <RankHistory me={me} staff={history} onClose={() => setHistory(null)} />}
      {isHead && <p className="actions"><button onClick={() => setEdit({ position: 'none', status: 'active', rank: '', dept_code: me.dept_code ?? 'IT' })}>Add instructor</button>
        <button className="ghost" onClick={() => setUpload(true)}>Upload instructors (CSV)</button></p>}
      {upload && <StaffImport me={me} onClose={() => setUpload(false)} onDone={reload} />}
      <Table search head={['Staff ID', 'Name', 'Dept', 'Academic rank', 'Position', 'Status', '']} rows={data.map((s) => ({
        key: s.id, cells: [s.staff_no, <span>{s.title}{s.name}<small>{[s.qualification, s.specialization].filter(Boolean).join(' · ')}</small></span>, <b className={`dept ${s.dept_code}`}>{s.dept_code}</b>,
          me.ranks[s.rank] ?? <span className="tag warn">Not set</span>, POSITIONS[s.position], STATUSES[s.status],
          <span className="actions">{isHead && <button className="ghost" onClick={() => setEdit(s)}>Edit</button>}<button className="ghost" onClick={() => setHistory(s)}>Rank history</button></span>],
      }))} />
      {edit && (
        <Modal title={edit.id ? 'Edit instructor' : 'Add instructor'} onClose={() => setEdit(null)}>
          <Form initial={edit} fields={[
            ['staff_no', 'Staff ID'], ['title', 'Title (e.g. Dr. )'], ['name', 'Full name'], ['email', 'Email (for sign-in)', 'email'], ['dept_code', 'Department', me.departments.map((d) => [d.code, `${d.code} · ${d.name}`])], ['phone', 'Phone'],
            ['rank', 'Academic rank', [['', 'Not set'], ...Object.entries(me.ranks)]], ['position', 'Position', Object.entries(POSITIONS)],
            ['status', 'Status', Object.entries(STATUSES)], ['qualification', 'Qualification'], ['specialization', 'Specialization'],
            ...(edit.id || me.role !== 'admin' ? [] : [['password', 'Temporary password for sign-in (optional, 10+ characters)', 'password']]),
          ]} submit={async (v) => { await send(edit.id ? `/staff/${edit.id}` : '/staff', edit.id ? 'PUT' : 'POST', v); await reload(); setEdit(null); }} />
        </Modal>
      )}
    </>
  );
}

export function Settings({ me }) {
  const { data, error } = useData('/settings');
  if (!data) return <Status error={error} data={data} />;
  return <SettingsForm me={me} initial={data} />;
}

function SettingsForm({ me, initial }) {
  const [v, set] = useState(initial);
  const [msg, run] = useAction();
  const isHead = me.role === 'admin'; // calculation settings belong to the system administrator
  const put = (path, value) => set((old) => { const next = structuredClone(old); let o = next; path.slice(0, -1).forEach((k) => (o = o[k])); o[path.at(-1)] = value; return next; });
  const at = (path) => path.reduce((o, k) => o[k], v) ?? '';
  const input = (...path) => <input type="number" min="0" step="any" disabled={!isHead} value={at(path)} aria-label={path.join(' ')} onChange={(e) => put(path, e.target.value)} />;
  const select = (key, options) => <select disabled={!isHead} value={v[key]} onChange={(e) => put([key], e.target.value)}>{options.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>;

  return (
    <form onSubmit={(e) => { e.preventDefault(); run(() => send('/settings', 'PUT', v), 'Settings saved. Loads are recalculated; regenerate agreements to apply to them.'); }}>
      <p className="lead">{isHead ? 'These rules apply to every calculation.' : 'Only the department head can change these rules.'}</p>
      <h2>Load formula</h2>
      <div className="grid">
        <label>Lab hour factor{input('labFactor')}</label><label>Tutorial hour factor{input('tutFactor')}</label>
        <label>Regular weeks paid{input('weeks', 'regular')}</label><label>Extension weeks paid{input('weeks', 'extension')}</label><label>Summer weeks paid{input('weeks', 'summer')}</label>
        <label>Extension / summer hours are{select('additionalHoursBasis', [['load', 'Calculated load (as regular)'], ['credit', 'Course credit hours']])}</label>
      </div>
      <h2>Position load</h2>
      <div className="grid">
        <label>Department head{input('positionLoad', 'dept_head')}</label><label>Coordinator{input('positionLoad', 'coordinator')}</label><label>School dean{input('positionLoad', 'school_dean')}</label>
      </div>
      <h2>By academic rank</h2>
      <p className="muted">Rates are Birr per hour. Leave a rate empty if the rank is not paid.</p>
      <Table head={['Rank', 'Normal load', 'Regular overload rate', 'Extension rate', 'Summer rate']} rows={Object.entries(me.ranks).map(([k, label]) => ({
        key: k, cells: [label, input('normalLoadByRank', k), input('rates', 'regular', k), input('rates', 'extension', k), input('rates', 'summer', k)],
      }))} />
      <h2>Priority ranking</h2>
      <div className="grid">
        <label>Previous terms considered (2 previous + the current term = 3 consecutive terms){input('lookbackTerms')}</label>
        <label>Load counted{select('rankingBasis', [['additional', 'Extension and summer only'], ['all', 'All load, including regular']])}</label>
      </div>
      {msg}
      {isHead && <p><button>Save settings</button></p>}
    </form>
  );
}

export function Audit() {
  const { data, error } = useData('/audit');
  if (!data) return <Status error={error} data={data} />;
  return <Table search head={['When', 'User', 'Action', 'Detail']} rows={data.map((a) => ({
    key: a.id, cells: [new Date(a.at).toLocaleString(), a.username, a.action, <small className="clip">{a.detail}</small>],
  }))} />;
}
