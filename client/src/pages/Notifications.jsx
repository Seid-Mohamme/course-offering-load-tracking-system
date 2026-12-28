import { useEffect } from 'react';
import { send } from '../api.js';
import { useData, Status, Table } from '../components/ui.jsx';

export default function Notifications({ refresh }) {
  const { data, error } = useData('/notifications');
  useEffect(() => { if (data?.some((n) => !n.is_read)) send('/notifications/read', 'POST', {}).then(refresh).catch(() => {}); }, [data, refresh]);
  if (!data) return <Status error={error} data={data} />;
  return <Table empty="No notifications yet." head={['When', 'Message', '']} rows={data.map((n) => ({
    key: n.id, className: n.is_read ? '' : 'first', cells: [new Date(n.at).toLocaleString(), n.message, n.link ? <a href={`#${n.link}`}>Open</a> : ''],
  }))} />;
}
