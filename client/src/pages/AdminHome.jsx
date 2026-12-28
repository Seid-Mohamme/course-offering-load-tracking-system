import { useData, Status, Table } from '../components/ui.jsx';

const ROLE = { admin: 'System administrators', committee: 'Offering committee', department_head: 'Department heads', school_dean: 'School dean', finance: 'Finance', registrar: 'Registrar', deputy_director: 'Deputy Scientific Director', director: 'Scientific Director', instructor: 'Instructors' };

export default function AdminHome() {
  const { data, error } = useData('/admin/overview');
  if (!data) return <Status error={error} data={data} />;
  return (
    <>
      {data.warnings.map((w) => <p key={w} className="notice warn">{w}</p>)}
      <p className="lead">Create and manage every account here. Start with <a href="#users">User accounts</a>, then add instructors in <a href="#staff">Staff</a>.</p>
      <Table head={['Accounts', 'Total', 'Active']} rows={data.roles.map((r) => ({ key: r.role, cells: [ROLE[r.role] ?? r.role, r.accounts, r.active] }))} empty="No accounts yet." />
      <p className="muted">Instructors on record: <b>{data.staff.total}</b> · without a login: <b>{data.staff.without_login}</b> · database: <b>{data.engine}</b> (schema v{data.schema})</p>
      <h2>Recent activity</h2>
      <Table head={['When', 'User', 'Action', 'Detail']} rows={data.recent.map((a, i) => ({ key: i, cells: [new Date(a.at).toLocaleString(), a.username, a.action, <small className="clip">{a.detail}</small>] }))} empty="No activity yet." />
    </>
  );
}
