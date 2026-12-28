import { useState } from 'react';
import { send } from '../api.js';
import ReviewPanel from '../components/ReviewPanel.jsx';
import { download } from '../api.js';
import { useData, useAction, Status, Table, Form, Modal, fmt } from '../components/ui.jsx';

const ordinal = (n) => `${n}${(n % 100 > 10 && n % 100 < 14) ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"}`;
const termLabel = (me, t) => `${t.year} ${t.term === 3 ? 'Summer' : `Sem ${t.term}`}`;

export default function Priority({ me, period }) {
  const rank = useData(period.program === 'regular' ? null : `/periods/${period.id}/ranking`);
  const past = useData(me.role === 'instructor' ? null : '/past-loads');
  const staff = useData('/staff');
  const [add, setAdd] = useState(false);
  const [bulk, setBulk] = useState(null);
  const reload = async () => { await rank.reload(); await past.reload(); };
  const [msg, run] = useAction(reload);
  if (period.program === 'regular') return <p className="empty">Priority ranking is used for extension and summer. Choose an extension or summer period above.</p>;
  if (!rank.data) return <Status error={rank.error} data={rank.data} />;
  const { ranking, proposal, excluded } = rank.data;
  const isHead = me.role === 'committee'; // the committee feeds the earlier loads and offers automatically
  const terms = ranking[0]?.terms ?? [];
  const ready = proposal.filter((p) => p.staffId);

  return (
    <>
      {msg}
      {me.role !== 'instructor' && <ReviewPanel me={me} period={period} onChange={reload} />}
      <p className="lead">The lower ranking total (extension and summer load in the previous {terms.length} terms plus this term) ranks higher. Ties go to fewer courses, then longest wait, lower regular load, higher academic rank.</p>
      <Table head={['Priority', 'Instructor', ...terms.map((t) => termLabel(me, t)), 'Previous total', 'This term', 'Ranking total', 'Last assigned']} rows={ranking.map((r) => ({
        key: r.staff.id, className: r.position === 1 ? 'first' : '',
        cells: [<b className="rank">{ordinal(r.position)}</b>, <span>{r.staff.name}<small>{me.ranks[r.staff.rank] ?? 'Rank not set'}</small></span>,
          ...r.terms.map((t) => fmt(t.load)), fmt(r.pastLoad), fmt(r.currentAdditional), <b>{fmt(r.pastLoad + r.currentAdditional)}</b>, r.waited == null ? 'Never' : `${r.waited} term(s) ago`],
      }))} />
      {excluded.length > 0 && <p className="muted">Not eligible (on leave, inactive or no rate for rank): {excluded.join(', ')}</p>}

      {me.role !== 'instructor' && (
        <section>
          <h2>Proposed allocation</h2>
          <Table empty="There are no unassigned courses in this period." head={['Course', '1st choice', '2nd choice', 'Why']} rows={proposal.map((p) => ({
            key: p.offeringId, cells: [p.title, p.name ?? '—', p.second ?? '—', p.reason],
          }))} />
          {isHead && ready.length > 0 && <p><button onClick={() => confirm(`Assign ${ready.length} course(s) as proposed? Instructors do not see them until the department heads approve.`) &&
            run(() => send(`/periods/${period.id}/allocate`, 'POST', { items: ready }), 'Courses assigned. Change any on the Course offering page, then send each department to its head.')}>Offer automatically (least load first)</button></p>}

          <h2>Earlier extension and summer load</h2>
          <p className="muted">Feed the 3 previous consecutive terms (staff ID, year, term 1/2/3, load, courses) so the ranking starts fairly. Sample data is marked DEMO; remove it and upload the real terms after deployment.</p>
          {isHead && <p className="actions"><button className="ghost" onClick={() => setAdd(true)}>Add earlier load</button><button className="ghost" onClick={() => setBulk({ csv: '' })}>Upload earlier loads (CSV)</button><button className="ghost" onClick={() => download('/templates/past-loads', 'earlier-loads-template.csv')}>Download template</button><button className="ghost danger" onClick={() => confirm('Remove all DEMO sample loads?') && run(() => send('/past-loads/demo', 'DELETE'), 'Sample loads removed.')}>Remove sample data</button></p>}
          <Table head={['Instructor', 'Term', 'Load', 'Courses', 'Note', '']} rows={(past.data ?? []).map((p) => ({
            key: p.id, cells: [p.name, termLabel(me, p), fmt(p.load), p.courses, p.note === 'DEMO' ? <span className="tag warn">DEMO</span> : p.note,
              isHead ? <button className="ghost danger" onClick={() => run(() => send(`/past-loads/${p.id}`, 'DELETE'), 'Removed.')}>Remove</button> : ''],
          }))} />
        </section>
      )}
      {bulk && (
        <Modal title="Upload earlier loads" onClose={() => setBulk(null)}>
          {bulk.result ? <><p className="notice good">{bulk.result.added} added, {bulk.result.skipped.length} skipped.</p><ul>{bulk.result.skipped.map((x) => <li key={x}>{x}</li>)}</ul></> : (
            <form className="grid" onSubmit={async (e) => { e.preventDefault(); await run(async () => setBulk({ ...bulk, result: await send('/past-loads/import', 'POST', bulk) })); }}>
              <label className="wide">Paste from Excel or CSV. Columns: staff_no, year, term (1, 2 or 3), load, courses, note
                <textarea rows="8" value={bulk.csv} onChange={(e) => setBulk({ ...bulk, csv: e.target.value })} placeholder="DDU-0101,2018,1,6.02,1," /></label>
              <div className="wide"><button>Upload</button></div>
            </form>)}
        </Modal>
      )}
      {add && (
        <Modal title="Add earlier load" onClose={() => setAdd(false)}>
          <Form initial={{ staff_id: staff.data?.[0]?.id, year: period.year - 1, term: 1, courses: 1 }} fields={[
            ['staff_id', 'Instructor', (staff.data ?? []).map((s) => [s.id, s.name])], ['year', 'Year (E.C.)', 'number'],
            ['term', 'Term', [[1, 'First semester'], [2, 'Second semester'], [3, 'Summer']]], ['load', 'Load', 'number'], ['courses', 'Courses', 'number'], ['note', 'Note'],
          ]} submit={async (v) => { await send('/past-loads', 'POST', v); await reload(); setAdd(false); }} />
        </Modal>
      )}
    </>
  );
}
