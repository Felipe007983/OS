import { useEffect, useState } from 'react';
import { Search, Shield, ChevronDown } from 'lucide-react';
import api from '../../../lib/api';
import { PageHeader } from '../../../components/PageHeader';
import { Alert, EmptyState, LoadingState } from '../../../components/ui';
import { useDebounce } from '../../../lib/hooks';
import { cn, formatDateTime, getErrorMessage, initials } from '../../../lib/utils';
import { AUDIT_ACTION_COLORS, AUDIT_ACTION_LABELS, ENTITY_LABELS } from '../../../lib/constants';
import type { AuditLog } from '../../../types';

function prettyJson(value?: string | null) {
  if (!value) return null;
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}

export function AuditPage() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [actionFilter, setActionFilter] = useState('TODAS');
  const [entityFilter, setEntityFilter] = useState('TODAS');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const debouncedSearch = useDebounce(search);

  useEffect(() => {
    setLoading(true);
    setError('');
    api.get('/audit', { params: { action: actionFilter, entity: entityFilter, search: debouncedSearch, limit: 200 } })
      .then((res) => setLogs(res.data))
      .catch((err) => setError(getErrorMessage(err, 'Erro ao carregar auditoria')))
      .finally(() => setLoading(false));
  }, [actionFilter, entityFilter, debouncedSearch]);

  return (
    <div className="page-container">
      <PageHeader title="Auditoria" subtitle="Registros de ações e rastreabilidade do sistema (últimos 200)" />

      <div className="filter-bar">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por usuário, e-mail ou IP..." className="input-field pl-9" />
        </div>
        <select value={actionFilter} onChange={(e) => setActionFilter(e.target.value)} className="input-field sm:w-48">
          <option value="TODAS">Todas as ações</option>
          {Object.entries(AUDIT_ACTION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select value={entityFilter} onChange={(e) => setEntityFilter(e.target.value)} className="input-field sm:w-48">
          <option value="TODAS">Todas as entidades</option>
          {Object.entries(ENTITY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>

      {error && <Alert className="mb-4">{error}</Alert>}

      {loading ? (
        <LoadingState />
      ) : logs.length === 0 ? (
        <EmptyState icon={Shield} title="Nenhum registro encontrado" />
      ) : (
        <div className="card divide-y divide-slate-100 p-0">
          {logs.map((log) => {
            const hasDetails = Boolean(log.oldValues || log.newValues);
            const isOpen = expanded === log.id;
            return (
              <div key={log.id}>
                <button
                  type="button"
                  disabled={!hasDetails}
                  onClick={() => setExpanded(isOpen ? null : log.id)}
                  className={cn('flex w-full items-start gap-3 px-4 py-3 text-left transition sm:items-center sm:px-5', hasDetails && 'hover:bg-slate-50')}
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-600">
                    {log.user ? initials(log.user.name) : 'S'}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', AUDIT_ACTION_COLORS[log.action] || 'bg-slate-100 text-slate-700')}>
                        {AUDIT_ACTION_LABELS[log.action] || log.action}
                      </span>
                      <span className="text-xs font-medium text-slate-500">{ENTITY_LABELS[log.entity] || log.entity}</span>
                    </div>
                    <p className="mt-0.5 truncate text-sm text-slate-700">
                      {log.user ? <>{log.user.name} <span className="text-slate-400">· {log.user.role === 'ADMIN' ? 'Admin' : 'Costureira'}</span></> : 'Sistema / link público'}
                    </p>
                  </div>
                  <div className="shrink-0 text-right text-xs text-slate-400">
                    <p>{formatDateTime(log.createdAt)}</p>
                    {log.ipAddress && <p className="hidden sm:block">IP {log.ipAddress}</p>}
                  </div>
                  {hasDetails && <ChevronDown className={cn('h-4 w-4 shrink-0 text-slate-300 transition', isOpen && 'rotate-180')} />}
                </button>
                {isOpen && (
                  <div className="grid gap-3 bg-slate-50/70 px-4 pb-4 sm:grid-cols-2 sm:px-5">
                    {log.oldValues && (
                      <div>
                        <p className="mb-1 text-[11px] font-semibold uppercase text-slate-400">Antes</p>
                        <pre className="max-h-64 overflow-auto rounded-lg bg-white p-3 text-[11px] text-slate-600 ring-1 ring-slate-200">{prettyJson(log.oldValues)}</pre>
                      </div>
                    )}
                    {log.newValues && (
                      <div>
                        <p className="mb-1 text-[11px] font-semibold uppercase text-slate-400">Depois</p>
                        <pre className="max-h-64 overflow-auto rounded-lg bg-white p-3 text-[11px] text-slate-600 ring-1 ring-slate-200">{prettyJson(log.newValues)}</pre>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
