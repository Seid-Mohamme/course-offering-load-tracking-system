import { useState } from 'react';
import { send, download } from '../api.js';
import { useAction, Modal } from './ui.jsx';

const readText = (file) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsText(file); });

/** One upload window for every module: download the template, fill it in Excel, save as CSV, upload. */
export default function CsvUpload({ title, hint, template, templateName, endpoint, extraBody, extra, onClose, onDone }) {
  const [csv, setCsv] = useState('');
  const [result, setResult] = useState(null);
  const [msg, run] = useAction();
  return (
    <Modal title={title} onClose={() => { onClose(); if (result) onDone?.(); }}>
      <p className="muted">{hint}</p>
      <p><button className="ghost" onClick={() => download(template, templateName)}>Download template</button></p>
      <input type="file" accept=".csv,.txt" aria-label="CSV file" onChange={(e) => e.target.files[0] && readText(e.target.files[0]).then(setCsv)} />
      <label>or paste the rows<textarea rows="6" value={csv} onChange={(e) => setCsv(e.target.value)} /></label>
      {extra}
      {msg}
      {result ? (
        <>
          <p className="notice good">{['added', 'updated'].filter((k) => result[k] !== undefined).map((k) => `${result[k]} ${k}`).join(', ')}, {result.skipped.length} skipped.</p>
          <ul>{result.skipped.map((x) => <li key={x}>{x}</li>)}</ul>
        </>
      ) : <p><button disabled={!csv.trim()} onClick={() => run(async () => setResult(await send(endpoint, 'POST', { csv, ...extraBody })))}>Upload</button></p>}
    </Modal>
  );
}
