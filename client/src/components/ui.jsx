import { useCallback, useEffect, useState } from 'react';
import { get } from '../api.js';

export const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }));

export function useData(path) {
  const [state, set] = useState({ data: null, error: '', path: null });
  const reload = useCallback(async () => {
    if (!path) return;
    try { set({ data: await get(path), error: '', path }); } catch (e) { set({ data: null, error: e.message, path }); }
  }, [path]);
  useEffect(() => { reload(); }, [reload]);
  const fresh = state.path === path;
  return { data: fresh ? state.data : null, error: fresh ? state.error : '', reload };
}

/** Runs an action and reports success or failure. */
export function useAction(reload) {
  const [msg, setMsg] = useState(null);
  const run = async (fn, ok) => {
    setMsg(null);
    try { const out = await fn(); await reload?.(); if (ok) setMsg({ text: typeof ok === 'function' ? ok(out) : ok }); return true; }
    catch (e) { setMsg({ text: e.message, bad: true }); return false; }
  };
  return [msg && <p className={`notice ${msg.bad ? 'bad' : 'good'}`} role="status">{msg.text}</p>, run];
}

export const Status = ({ error, data }) => error ? <p className="notice bad">{error}</p> : !data ? <p className="muted">Loading…</p> : null;

// visible text of a cell, used for searching and sorting
const textOf = (node) => (node == null || typeof node === 'boolean' ? ''
  : Array.isArray(node) ? node.map(textOf).join(' ') : typeof node === 'object' ? textOf(node.props?.children) : String(node));
const compare = (a, b) => {
  const [x, y] = [a, b].map((v) => v.replaceAll(',', ''));
  return x !== '' && y !== '' && !Number.isNaN(+x) && !Number.isNaN(+y) ? x - y : x.localeCompare(y, undefined, { numeric: true });
};

export function Table({ head, rows, foot, empty = 'Nothing here yet.', search = false }) {
  const [find, setFind] = useState('');
  const [sort, setSort] = useState(null);
  if (!rows.length) return <p className="empty">{empty}</p>;
  let shown = find ? rows.filter((r) => textOf(r.cells).toLowerCase().includes(find.toLowerCase())) : rows;
  if (sort) shown = [...shown].sort((a, b) => sort.dir * compare(textOf(a.cells[sort.i]).trim(), textOf(b.cells[sort.i]).trim()));
  const label = (i) => (typeof head[i] === 'string' ? head[i] : '');
  return (
    <>
      {search && <input type="search" className="search no-print" placeholder="Search this table…" aria-label="Search this table" value={find} onChange={(e) => setFind(e.target.value)} />}
      <div className="scroll"><table>
        <thead><tr>{head.map((h, i) => (
          <th key={i} aria-sort={sort?.i === i ? (sort.dir > 0 ? 'ascending' : 'descending') : undefined}>
            {search && h ? <button type="button" className="sort" onClick={() => setSort({ i, dir: sort?.i === i ? -sort.dir : 1 })}>{h}{sort?.i === i ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''}</button> : h}
          </th>))}</tr></thead>
        <tbody>{shown.map((r) => <tr key={r.key} className={r.className}>{r.cells.map((c, i) => <td key={i} data-label={label(i)}>{c}</td>)}</tr>)}</tbody>
        {foot && !find && <tfoot><tr>{foot.map((c, i) => <td key={i} data-label={label(i)}>{c}</td>)}</tr></tfoot>}
      </table></div>
      {find && !shown.length && <p className="muted">Nothing matches "{find}".</p>}
    </>
  );
}

export const readFile = (file) => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(file);
});

export function Modal({ title, onClose, children }) {
  useEffect(() => {
    const esc = (e) => e.key === 'Escape' && onClose();
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <header><h2>{title}</h2><button className="ghost" onClick={onClose}>Close</button></header>
        {children}
      </div>
    </div>
  );
}

/** fields: [name, label, type | [[value,label]]] */
export function Form({ fields, initial, submit, label = 'Save', onChange }) {
  const [v, setV] = useState(initial);
  const set = (n) => { setV(n); onChange?.(n); };
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const onSubmit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await submit(v); } catch (x) { setError(x.message); }
    setBusy(false);
  };
  return (
    <form className="grid" onSubmit={onSubmit}>
      {fields.map(([name, text, type = 'text']) => (
        <label key={name} className={type === 'wide' ? 'wide' : ''}>{text}
          {Array.isArray(type)
            ? <select value={v[name] ?? ''} onChange={(e) => set({ ...v, [name]: e.target.value })}>{type.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
            : <input type={type === 'wide' ? 'text' : type} step="any" min={type === 'number' ? 0 : undefined} value={v[name] ?? ''}
                onChange={(e) => set({ ...v, [name]: e.target.value })} />}
        </label>
      ))}
      {error && <p className="notice bad wide">{error}</p>}
      <div className="wide"><button disabled={busy}>{busy ? 'Saving…' : label}</button></div>
    </form>
  );
}
