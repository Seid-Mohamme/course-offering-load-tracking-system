import { useData, Status, Table, fmt } from '../components/ui.jsx';

const label = (c) => `${c.year} ${c.term === 3 ? 'Summer' : `S${c.term}`}${c.program === 'past' ? ' (earlier)' : c.program === 'summer' ? '' : ` ${c.program}`}`;
const csv = (rows) => rows.map((r) => r.map((v) => {
  const s = String(v ?? '');
  return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`; // never let a cell run as a formula
}).join(',')).join('\n');

export default function Reports() {
  const { data, error } = useData('/reports/history');
  if (!data) return <Status error={error} data={data} />;
  const { columns, rows } = data;
  const table = rows.map((r) => [r.name, r.rank, ...columns.map((c) => r.cells[c.key] ?? 0)]);
  const save = () => {
    const url = URL.createObjectURL(new Blob(['﻿' + csv([['Instructor', 'Rank', ...columns.map(label)], ...table])], { type: 'text/csv' }));
    Object.assign(document.createElement('a'), { href: url, download: 'Workload by period.csv' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  return (
    <>
      <p className="lead">Each instructor's load in every period, including how extension and summer opportunities were shared.</p>
      <p className="actions no-print"><button className="ghost" onClick={save}>Download CSV</button><button className="ghost" onClick={() => print()}>Print</button></p>
      <div className="report"><Table search head={['Instructor', ...columns.map(label)]} rows={rows.map((r) => ({
        key: r.id, cells: [<span>{r.name}<small>{r.rank}</small></span>, ...columns.map((c) => (r.cells[c.key] ? fmt(r.cells[c.key]) : '—'))],
      }))} /></div>
    </>
  );
}
