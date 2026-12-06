import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Search, Phone, MapPin, Users, KeyRound, Pencil, MessageCircle, ClipboardList } from 'lucide-react';
import api from '../../../lib/api';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../context/ToastContext';
import { PageHeader } from '../../../components/PageHeader';
import { Modal } from '../../../components/Modal';
import { ActiveBadge, Alert, EmptyState, Field, LoadingState } from '../../../components/ui';
import { useDebounce } from '../../../lib/hooks';
import { cn, formatCurrency, getErrorMessage, initials } from '../../../lib/utils';
import { PIX_TYPES } from '../../../lib/constants';
import type { ThirdParty } from '../../../types';

const emptyForm = {
  name: '', cpfCnpj: '', phone: '', whatsapp: '', email: '',
  city: '', state: '', address: '', pixKey: '', pixType: 'CPF',
  bankInfo: '', notes: '', createLogin: false, loginPassword: '',
};

const waLink = (phone: string) => {
  const digits = phone.replace(/\D/g, '');
  return `https://wa.me/${digits.startsWith('55') && digits.length > 11 ? digits : `55${digits}`}`;
};

export function ThirdPartiesPage() {
  const { isAdmin } = useAuth();
  const toast = useToast();
  const [list, setList] = useState<ThirdParty[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ATIVO');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ThirdParty | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const debouncedSearch = useDebounce(search);

  const load = useCallback(() => {
    setLoading(true);
    setLoadError('');
    return api.get('/third-parties', { params: { search: debouncedSearch, status: statusFilter } })
      .then((res) => setList(res.data))
      .catch((err) => setLoadError(getErrorMessage(err, 'Erro ao carregar costureiras')))
      .finally(() => setLoading(false));
  }, [debouncedSearch, statusFilter]);

  useEffect(() => { load(); }, [load]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setError('');
    setModalOpen(true);
  };

  const openEdit = (tp: ThirdParty) => {
    setEditing(tp);
    setForm({
      name: tp.name, cpfCnpj: tp.cpfCnpj || '', phone: tp.phone || '',
      whatsapp: tp.whatsapp, email: tp.email || '', city: tp.city || '',
      state: tp.state || '', address: tp.address || '', pixKey: tp.pixKey || '',
      pixType: tp.pixType || 'CPF', bankInfo: tp.bankInfo || '', notes: tp.notes || '',
      createLogin: false, loginPassword: '',
    });
    setError('');
    setModalOpen(true);
  };

  const set = (patch: Partial<typeof emptyForm>) => setForm((f) => ({ ...f, ...patch }));

  const handleSave = async () => {
    setError('');
    if (form.name.trim().length < 2) { setError('Informe o nome'); return; }
    if (form.whatsapp.replace(/\D/g, '').length < 8) { setError('Informe um WhatsApp válido com DDD'); return; }
    if (!editing && form.createLogin) {
      if (!form.email) { setError('Informe o e-mail para criar o login de acesso'); return; }
      if (form.loginPassword.length < 6) { setError('A senha deve ter no mínimo 6 caracteres'); return; }
    }

    const { createLogin, loginPassword, ...data } = form;
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/third-parties/${editing.id}`, data);
        toast.success('Costureira atualizada');
      } else {
        await api.post('/third-parties', createLogin ? { ...data, createLogin: true, loginPassword } : data);
        toast.success(createLogin ? 'Costureira cadastrada com acesso ao sistema' : 'Costureira cadastrada');
      }
      setModalOpen(false);
      load();
    } catch (err) {
      setError(getErrorMessage(err, 'Erro ao salvar'));
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (tp: ThirdParty) => {
    const newStatus = tp.status === 'ATIVO' ? 'INATIVO' : 'ATIVO';
    try {
      await api.put(`/third-parties/${tp.id}`, { status: newStatus });
      toast.success(newStatus === 'ATIVO' ? `${tp.name} reativada` : `${tp.name} desativada`);
      load();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <div className="page-container">
      <PageHeader
        title="Costureiras"
        subtitle="Gerencie terceiros e facções, contatos e dados de pagamento"
        action={isAdmin ? <button onClick={openCreate} className="btn-primary"><Plus className="h-4 w-4" /> Nova costureira</button> : undefined}
      />

      <div className="filter-bar">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nome, WhatsApp, cidade, e-mail..." className="input-field pl-9" />
        </div>
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1 text-sm">
          {[['ATIVO', 'Ativas'], ['INATIVO', 'Inativas'], ['TODOS', 'Todas']].map(([v, l]) => (
            <button
              key={v}
              onClick={() => setStatusFilter(v)}
              className={cn('rounded-md px-3 py-1.5 font-medium transition', statusFilter === v ? 'bg-white text-brand-700 shadow-soft' : 'text-slate-500 hover:text-slate-700')}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      {loadError && <Alert className="mb-4">{loadError}</Alert>}

      {loading ? (
        <LoadingState />
      ) : list.length === 0 ? (
        <EmptyState
          icon={Users}
          title={search ? 'Nenhuma costureira encontrada' : 'Nenhuma costureira cadastrada'}
          description={search ? 'Tente outro termo de busca.' : 'Cadastre as costureiras e facções para enviar ordens de serviço.'}
          action={!search && isAdmin ? <button onClick={openCreate} className="btn-primary"><Plus className="h-4 w-4" /> Nova costureira</button> : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((tp) => (
            <div key={tp.id} className={cn('card flex flex-col transition hover:shadow-lift', tp.status !== 'ATIVO' && 'opacity-75')}>
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-bold text-brand-700">
                  {initials(tp.name)}
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="truncate font-semibold text-slate-900">{tp.name}</h3>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                    {tp.city && <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" />{tp.city}{tp.state ? `/${tp.state}` : ''}</span>}
                    {tp.hasLogin && <span className="inline-flex items-center gap-1 text-brand-600" title={tp.userEmail || ''}><KeyRound className="h-3 w-3" />Com acesso</span>}
                  </div>
                </div>
                <ActiveBadge active={tp.status === 'ATIVO'} labels={['Ativa', 'Inativa']} />
              </div>

              <div className="mt-3 flex items-center gap-2 text-sm text-slate-600">
                <Phone className="h-3.5 w-3.5 text-slate-400" />
                <span>{tp.whatsapp}</span>
                <a href={waLink(tp.whatsapp)} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-green-600 hover:underline">
                  <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                </a>
              </div>

              {tp.metrics && (
                <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl bg-slate-50 p-2.5">
                    <p className="text-slate-500">Em produção</p>
                    <p className="text-base font-bold text-slate-900">{tp.metrics.inProductionOrders}</p>
                  </div>
                  <div className={cn('rounded-xl p-2.5', tp.metrics.delayedOrders > 0 ? 'bg-red-50' : 'bg-slate-50')}>
                    <p className="text-slate-500">Atrasadas</p>
                    <p className={cn('text-base font-bold', tp.metrics.delayedOrders > 0 ? 'text-red-600' : 'text-slate-900')}>{tp.metrics.delayedOrders}</p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-2.5">
                    <p className="text-slate-500">Peças produzidas</p>
                    <p className="text-base font-bold text-slate-900">{tp.metrics.totalPiecesProduced.toLocaleString('pt-BR')}</p>
                  </div>
                  <div className="rounded-xl bg-amber-50 p-2.5">
                    <p className="text-slate-500">A pagar</p>
                    <p className="text-base font-bold text-amber-700">{formatCurrency(tp.metrics.totalToPay)}</p>
                  </div>
                </div>
              )}

              <div className="mt-4 flex gap-2 border-t border-slate-100 pt-4">
                {isAdmin && <button onClick={() => openEdit(tp)} className="btn-secondary btn-sm flex-1"><Pencil className="h-3.5 w-3.5" /> Editar</button>}
                <Link to={`/ordens-servico/ordens?costureira=${tp.id}`} className="btn-ghost btn-sm" title="Ver OS">
                  <ClipboardList className="h-3.5 w-3.5" />
                </Link>
                <button onClick={() => toggleStatus(tp)} className={cn('btn-ghost btn-sm', tp.status === 'ATIVO' ? 'text-slate-500' : 'text-green-600')}>
                  {tp.status === 'ATIVO' ? 'Desativar' : 'Reativar'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar costureira' : 'Nova costureira'}
        size="lg"
        footer={
          <>
            <button onClick={() => setModalOpen(false)} className="btn-secondary">Cancelar</button>
            <button onClick={handleSave} disabled={saving} className="btn-primary">{saving ? 'Salvando...' : 'Salvar'}</button>
          </>
        }
      >
        {error && <Alert className="mb-4" onClose={() => setError('')}>{error}</Alert>}
        <div className="space-y-6">
          <section>
            <p className="section-title mb-3 text-xs">Identificação e contato</p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Nome" required className="sm:col-span-2">
                <input value={form.name} onChange={(e) => set({ name: e.target.value })} className="input-field" autoFocus />
              </Field>
              <Field label="WhatsApp" required hint="Com DDD, ex.: (11) 98888-7777">
                <input value={form.whatsapp} onChange={(e) => set({ whatsapp: e.target.value })} className="input-field" inputMode="tel" />
              </Field>
              <Field label="Telefone">
                <input value={form.phone} onChange={(e) => set({ phone: e.target.value })} className="input-field" inputMode="tel" />
              </Field>
              <Field label="CPF/CNPJ">
                <input value={form.cpfCnpj} onChange={(e) => set({ cpfCnpj: e.target.value })} className="input-field" />
              </Field>
              <Field label="E-mail">
                <input type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} className="input-field" />
              </Field>
            </div>
          </section>

          <section>
            <p className="section-title mb-3 text-xs">Endereço</p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-6">
              <Field label="Cidade" className="sm:col-span-4">
                <input value={form.city} onChange={(e) => set({ city: e.target.value })} className="input-field" />
              </Field>
              <Field label="UF" className="sm:col-span-2">
                <input value={form.state} onChange={(e) => set({ state: e.target.value.toUpperCase() })} className="input-field uppercase" maxLength={2} />
              </Field>
              <Field label="Endereço" className="sm:col-span-6">
                <input value={form.address} onChange={(e) => set({ address: e.target.value })} className="input-field" />
              </Field>
            </div>
          </section>

          <section>
            <p className="section-title mb-3 text-xs">Pagamento</p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field label="Tipo PIX">
                <select value={form.pixType} onChange={(e) => set({ pixType: e.target.value })} className="input-field">
                  {PIX_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </Field>
              <Field label="Chave PIX" className="sm:col-span-2">
                <input value={form.pixKey} onChange={(e) => set({ pixKey: e.target.value })} className="input-field" />
              </Field>
              <Field label="Dados bancários" className="sm:col-span-3">
                <input value={form.bankInfo} onChange={(e) => set({ bankInfo: e.target.value })} className="input-field" placeholder="Banco, agência, conta" />
              </Field>
              <Field label="Observações" className="sm:col-span-3">
                <textarea value={form.notes} onChange={(e) => set({ notes: e.target.value })} className="input-field" rows={2} />
              </Field>
            </div>
          </section>

          {!editing && (
            <section className="rounded-xl border border-brand-100 bg-brand-50/50 p-4">
              <label className="flex items-start gap-3">
                <input type="checkbox" checked={form.createLogin} onChange={(e) => set({ createLogin: e.target.checked })} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600" />
                <span>
                  <span className="block text-sm font-semibold text-slate-800">Criar login de acesso</span>
                  <span className="block text-xs text-slate-500">A costureira poderá aceitar OS, apontar produção e ver pagamentos pelo sistema.</span>
                </span>
              </label>
              {form.createLogin && (
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <Field label="E-mail de acesso" required hint="Usa o e-mail informado acima">
                    <input value={form.email} onChange={(e) => set({ email: e.target.value })} className="input-field" type="email" />
                  </Field>
                  <Field label="Senha" required hint="Mínimo 6 caracteres">
                    <input type="password" value={form.loginPassword} onChange={(e) => set({ loginPassword: e.target.value })} className="input-field" autoComplete="new-password" />
                  </Field>
                </div>
              )}
            </section>
          )}
          {editing?.hasLogin && (
            <p className="text-xs text-slate-500">
              <KeyRound className="mr-1 inline h-3.5 w-3.5" />
              Possui acesso com <strong>{editing.userEmail}</strong>. Para alterar senha, use a tela de Usuários.
            </p>
          )}
        </div>
      </Modal>
    </div>
  );
}
