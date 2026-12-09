import { RotateCcw } from 'lucide-react';
import { relative } from './components';
import type { UpdateHistory } from './types';

const stamp = (value: string) => new Date(value).toLocaleString();

type HistoryGroup = {
  row: UpdateHistory;
  ids: number[];
  attempts: number;
  restoreId: number | null;
};

export function HistoryPanel({ items, busy, onRollback }: {
  items: UpdateHistory[];
  busy: boolean;
  onRollback: (id: number) => void;
}) {
  const done = items.filter((item) => item.status === 'done').length;
  const failed = items.filter((item) => item.status === 'error' || item.status === 'failed' || item.status === 'failed-install').length;
  const groups = new Map<string, HistoryGroup>();
  for (const item of items) {
    const signature = `${item.package_key}|${item.from_version}|${item.to_version}|${item.status}|${item.error || ''}`;
    const group = groups.get(signature);
    if (!group) {
      groups.set(signature, { row: item, ids: [item.id], attempts: 1, restoreId: item.status === 'done' && item.backup_path ? item.id : null });
      continue;
    }
    group.attempts += 1;
    group.ids.push(item.id);
    if (Date.parse(item.at) > Date.parse(group.row.at)) group.row = item;
    if (!group.restoreId && item.status === 'done' && item.backup_path) group.restoreId = item.id;
  }
  const rows = [...groups.values()].sort((a, b) => Date.parse(b.row.at) - Date.parse(a.row.at));
  return (
    <div className="history-page">
      <div className="panel history-head">
        <div>
          <h2>Update history</h2>
          <span>Every attempted update, its version change, backup and result. Repeated attempts are grouped.</span>
        </div>
        <div className="history-stats">
          <span><strong>{items.length}</strong> attempts</span>
          <span><strong>{done}</strong> completed</span>
          <span><strong>{failed}</strong> failed</span>
          {!!items.length && <span>latest {relative(items[0].at)}</span>}
        </div>
      </div>
      <div className="panel history-table">
        <div className="history-columns">
          <span>When</span><span>Module</span><span>Version change</span><span>Result</span><span>Backup</span><span>Detail</span><span />
        </div>
        {!rows.length && <div className="updates-empty">No updates have been applied yet. Applied updates and their backups appear here.</div>}
        {rows.map(({ row, attempts, restoreId }) => (
          <div className="history-row" key={row.id}>
            <time title={stamp(row.at)}>{relative(row.at)}</time>
            <strong title={row.package_key}>{row.package_key}</strong>
            <span className="mono">{row.from_version || '?'} <span className="history-arrow">→</span> {row.to_version || '?'}</span>
            <span className={`history-status ${row.status}`}><span className={`history-dot ${row.status}`} />{row.status}{attempts > 1 ? ` ×${attempts}` : ''}</span>
            <span className="history-backup" title={row.backup_path || 'No backup recorded'}>{row.backup_path ? row.backup_path.split(/[\\/]/).slice(-2).join('/') : 'none'}</span>
            <span className="history-detail" title={row.error || ''}>{row.error || 'No error reported'}</span>
            {restoreId
              ? <button disabled={busy} onClick={() => onRollback(restoreId)}><RotateCcw size={13} /> Restore</button>
              : <span />}
          </div>
        ))}
      </div>
    </div>
  );
}
