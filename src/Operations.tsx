import React from 'react';
import { AlertTriangle, Check, ChevronRight, Loader2, X } from 'lucide-react';
import { relative } from './components';

export type OperationKind = 'install' | 'update' | 'uninstall' | 'preview';
export type ItemStatus = 'queued' | 'active' | 'done' | 'error';
export type OperationState = 'running' | 'done' | 'failed';

export interface OperationItem {
  id: string;
  label: string;
  status: ItemStatus;
  detail?: string;
}

export interface Operation {
  id: number;
  kind: OperationKind;
  state: OperationState;
  startedAt: string;
  finishedAt?: string;
  items: OperationItem[];
}

export interface Toast {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error';
}

const KIND_TITLE: Record<OperationKind, string> = {
  install: 'Installing',
  update: 'Updating',
  uninstall: 'Uninstalling',
  preview: 'Previewing updates',
};

export function OperationDrawer({ operations, selectedId, onSelect, onClose }: {
  operations: Operation[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  onClose: () => void;
}) {
  const operation = operations.find((item) => item.id === selectedId) || operations[0];
  if (!operation) return null;
  const done = operation.items.filter((item) => item.status === 'done').length;
  const failed = operation.items.filter((item) => item.status === 'error').length;
  const active = operation.items.find((item) => item.status === 'active');
  const progress = operation.items.length ? Math.round((done + failed) / operation.items.length * 100) : 0;
  return (
    <div className="ops-backdrop" onClick={onClose}>
      <aside className="ops-drawer" role="dialog" aria-modal="true" aria-label="Package operations" onClick={(event) => event.stopPropagation()}>
        <header className="ops-header">
          <div>
            <span className="ops-eyebrow">Package operations</span>
            <h2>{KIND_TITLE[operation.kind]}</h2>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close operations"><X size={19} /></button>
        </header>
        <div className="ops-body">
          <div className={`ops-current ${operation.state}`}>
            <span className="ops-current-icon">
              {operation.state === 'running' ? <Loader2 size={18} className="spin" /> : failed ? <AlertTriangle size={18} /> : <Check size={18} />}
            </span>
            <div>
              <strong>{active ? active.label : operation.state === 'running' ? 'Starting…' : operation.state === 'failed' ? 'Finished with errors' : 'Finished'}</strong>
              <span>{active?.detail || `${done} done${failed ? `, ${failed} failed` : ''} · started ${relative(operation.startedAt)}`}</span>
            </div>
          </div>
          <div className="ops-progress"><span style={{ width: `${progress}%` }} /></div>
          <div className="ops-progress-label">{progress}% complete · {done + failed} of {operation.items.length}</div>
          <div className="ops-list">
            {operation.items.map((item, index) => (
              <div className={`ops-item ${item.status}`} key={item.id}>
                <span className="ops-index">{item.status === 'done' ? <Check size={12} /> : item.status === 'error' ? <AlertTriangle size={12} /> : index + 1}</span>
                <span className="ops-item-body"><strong>{item.label}</strong><span>{item.detail || STATUS_TEXT[item.status]}</span></span>
                {item.status === 'active' && <Loader2 size={13} className="spin" />}
              </div>
            ))}
          </div>
        </div>
        {operations.length > 1 && (
          <footer className="ops-history">
            <span>Earlier operations</span>
            {operations.filter((item) => item.id !== operation.id).slice(0, 5).map((item) => (
              <button key={item.id} onClick={() => onSelect(item.id)}>
                <ChevronRight size={13} /> {KIND_TITLE[item.kind]} · {relative(item.startedAt)}
              </button>
            ))}
          </footer>
        )}
      </aside>
    </div>
  );
}

const STATUS_TEXT: Record<ItemStatus, string> = {
  queued: 'Waiting',
  active: 'Working now',
  done: 'Done',
  error: 'Failed',
};

function OperationToast({ operations, onOpen }: { operations: Operation[]; onOpen: (id: number) => void }) {
  const running = operations.filter((operation) => operation.state === 'running');
  if (!running.length) return null;
  const operation = running[0];
  const active = operation.items.find((item) => item.status === 'active');
  const title = running.length > 1 ? `${running.length} operations running` : `${KIND_TITLE[operation.kind]} ${operation.items.length} ${operation.items.length === 1 ? 'package' : 'packages'}`;
  const detail = active ? active.label : 'Working now';
  return (
    <button className="operation-toast" onClick={() => onOpen(operation.id)} aria-label="Open package operations">
      <span className="toast-glyph"><Loader2 size={14} className="spin" /></span>
      <span className="op-toast-body"><strong>{title}</strong><small>{detail}</small></span>
      <ChevronRight size={14} className="op-toast-arrow" />
    </button>
  );
}

export function ToastStack({ toasts, onDismiss, operations, onOpenOperation }: {
  toasts: Toast[];
  onDismiss: (id: number) => void;
  operations: Operation[];
  onOpenOperation: (id: number) => void;
}) {
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      <OperationToast operations={operations} onOpen={onOpenOperation} />
      {toasts.map((toast) => <Toast key={toast.id} toast={toast} onDismiss={onDismiss} />)}
    </div>
  );
}

function Toast({ toast, onDismiss }: { toast: Toast; onDismiss: (id: number) => void }) {
  React.useEffect(() => {
    const timer = setTimeout(() => onDismiss(toast.id), toast.tone === 'error' ? 9000 : 6000);
    return () => clearTimeout(timer);
  }, [toast.id, toast.tone, onDismiss]);
  return (
    <div className={`toast ${toast.tone}`}>
      <span className="toast-glyph">{toast.tone === 'error' ? <AlertTriangle size={14} /> : toast.tone === 'success' ? <Check size={14} /> : <Loader2 size={14} />}</span>
      <span>{toast.message}</span>
      <button onClick={() => onDismiss(toast.id)} aria-label="Dismiss"><X size={13} /></button>
    </div>
  );
}
