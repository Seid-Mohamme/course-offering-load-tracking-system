import { useState } from 'react';
import { send } from '../api.js';
import { useData, useAction, Status, Table, Form, Modal } from '../components/ui.jsx';

/** News shown on the public front page. */
export default function Announcements() {
  const { data, error, reload } = useData('/announcements');
  const [adding, setAdding] = useState(false);
  const [msg, run] = useAction(reload);
  if (!data) return <Status error={error} data={data} />;
  return (
    <>
      {msg}
      <p className="lead">Announcements appear on the public front page for everyone. Do not put personal or confidential information in them.</p>
      <p><button onClick={() => setAdding(true)}>New announcement</button></p>
      {adding && (
        <Modal title="New announcement" onClose={() => setAdding(false)}>
          <Form initial={{ title: '', body: '', pinned: 'false' }} label="Publish" fields={[['title', 'Title', 'wide'], ['body', 'Text (optional)', 'wide'], ['pinned', 'Importance', [['false', 'Normal'], ['true', 'Important (shown first)']]]]}
            submit={async (v) => { await send('/announcements', 'POST', v); await reload(); setAdding(false); }} />
        </Modal>
      )}
      <Table empty="No announcements yet." head={['Date', 'Title', 'Posted by', '']} rows={data.map((a) => ({
        key: a.id, cells: [a.published_on, <span>{a.title}{a.pinned && <span className="tag">Important</span>}<small>{a.body}</small></span>, a.created_by,
          <button className="ghost danger" onClick={() => confirm(`Delete "${a.title}"?`) && run(() => send(`/announcements/${a.id}`, 'DELETE'), 'Announcement deleted.')}>Delete</button>] }))} />
    </>
  );
}
