import { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, Shield, User, UserCog, Link2 } from 'lucide-react';
import api from '../../../lib/api';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../context/ToastContext';
import { PageHeader } from '../../../components/PageHeader';
import { Modal } from '../../../components/Modal';
import { ActiveBadge, Alert, EmptyState, Field, LoadingState } from '../../../components/ui';
import { cn, formatDateTime, getErrorMessage, initials } from '../../../lib/utils';
import type { ThirdParty } from '../../../types';

interface AppUser {
  id: string;
  name: string;
  email: string;
  role: 'ADMIN' | 'COSTUREIRA';
  phone?: string | null;
  whatsapp?: string | null;
  status: string;
  lastLoginAt?: string | null;
  createdAt: string;
  thirdParty?: { id: string; name: string } | null;
}

const emptyForm = {
  name: '', email: '', password: '', role: 'COSTUREIRA' as 'ADMIN' | 'COSTUREIRA',
  phone: '', whatsapp: '', thirdPartyId: '', status: 'ATIVO',
};

function RoleBadge({ role }: { role: string }) {
  const admin = role === 'ADMIN';
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold', admin ? 'bg-violet-100 text-violet-800' : 'bg-blue-100 text-blue-800')}>
      {admin ? <Shield className="h-3 w-3" /> : <User className="h-3 w-3" />}
      {admin ? 'Administrador' : 'Costureira'}
    </span>
  );
}

export function UsersPage() {
  const { user: currentUser } = useAuth();
  const toast = useToast();
  const [users, setUsers] = useState<AppUser[]>([]);
  const [thirdParties, setThirdParties] = useState<ThirdParty[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AppUser | null>(null);
  const [deleting, setDeleting] = useState<AppUser | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = () => {
    setLoading(true);
    Promise.all([api.get('/users'), api.get('/third-parties')])
      .then(([usersRes, tpRes]) => {
        setUsers(usersRes.data);
        setThirdParties(tpRes.data);
      })
      .catch((err) => setLoadError(getErrorMessage(err, 'Erro ao carregar usuários')))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setError('');
    setModalOpen(true);
  };

  const openEdit = (u: AppUser) => {
    setEditing(u);
    setForm({
      name: u.name, email: u.email, password: '', role: u.role,
      phone: u.phone || '', whatsapp: u.whatsapp || '',
      thirdPartyId: u.thirdParty?.id || '', status: u.status,
    });
    setError('');
    setModalOpen(true);
  };

  const set = (patch: Partial<typeof emptyForm>) => setForm((f) => ({ ...f, ...patch }));

  // Costureiras disponíveis: sem login ou já vinculadas a este usuário
  const availableThirdParties = thirdParties.filter((tp) => !tp.hasLogin || tp.id === editing?.thirdParty?.id);
  const isSelf = editing?.id === currentUser?.id;

  const handleSave = async () => {
    setError('');
    if (!form.name.trim() || !form.email.trim()) { setError('Nome e e-mail são obrigatórios'); return; }
    if (!editing && form.password.length < 6) { setError('A senha deve ter no mínimo 6 caracteres'); return; }
    if (editing && form.password && form.password.length < 6) { setError('A nova senha deve ter no mínimo 6 caracteres'); return; }

    const payload: Record<string, unknown> = {
      name: form.name,
      email: form.email,
      role: form.role,
      phone: form.phone || null,
      whatsapp: form.whatsapp || null,
      status: form.status,
      thirdPartyId: form.role === 'COSTUREIRA' && form.thirdPartyId ? form.thirdPartyId : null,
    };
    if (form.password) payload.password = form.password;

    setSaving(true);
    try {
      if (editing) {
        await api.put(`/users/${editing.id}`, payload);
        toast.success('Usuário atualizado');
      } else {
        await api.post('/users', payload);
        toast.success('Usuário criado');
      }
      setModalOpen(false);
      load();
    } catch (err) {
      setError(getErrorMessage(err, 'Erro ao salvar usuário'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setSaving(true);
    try {
      await api.delete(`/users/${deleting.id}`);
      toast.success('Usuário excluído');
      setDeleting(null);
      load();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Erro ao excluir'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page-container">
      <PageHeader
        title="Usuários"
        subtitle="Crie, edite e gerencie perfis de acesso ao sistema"
        action={<button onClick={openCreate} className="btn-primary"><Plus className="h-4 w-4" /> Novo usuário</button>}
      />

      {loadError && <Alert className="mb-4">{loadError}</Alert>}

      {loading ? (
        <LoadingState />
      ) : users.length === 0 ? (
        <EmptyState icon={UserCog} title="Nenhum usuário cadastrado" />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:hidden">
            {users.map((u) => (
              <div key={u.id} className="mobile-card">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">{initials(u.name)}</div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-slate-900">{u.name}{u.id === currentUser?.id && <span className="ml-1 text-xs font-normal text-slate-400">(você)</span>}</p>
                    <p className="truncate text-sm text-slate-500">{u.email}</p>
                  </div>
                  <ActiveBadge active={u.status === 'ATIVO'} />
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <RoleBadge role={u.role} />
                  <div className="flex gap-1">
                    <button onClick={() => openEdit(u)} className="icon-btn" aria-label="Editar"><Pencil className="h-4 w-4" /></button>
                    {u.id !== currentUser?.id && (
                      <button onClick={() => setDeleting(u)} className="icon-btn hover:bg-red-50 hover:text-red-600" aria-label="Excluir"><Trash2 className="h-4 w-4" /></button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="card hidden overflow-hidden p-0 xl:block">
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="text-left">Usuário</th>
                    <th className="text-left">Perfil</th>
                    <th className="text-left">Vínculo</th>
                    <th className="text-left">Status</th>
                    <th className="text-left">Último acesso</th>
                    <th className="text-right">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <div className="flex items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">{initials(u.name)}</div>
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900">{u.name}{u.id === currentUser?.id && <span className="ml-1 text-xs font-normal text-slate-400">(você)</span>}</p>
                            <p className="text-xs text-slate-500">{u.email}</p>
                          </div>
                        </div>
                      </td>
                      <td><RoleBadge role={u.role} /></td>
                      <td className="text-slate-500">
                        {u.thirdParty ? <span className="inline-flex items-center gap-1"><Link2 className="h-3.5 w-3.5" />{u.thirdParty.name}</span> : '—'}
                      </td>
                      <td><ActiveBadge active={u.status === 'ATIVO'} /></td>
                      <td className="text-xs text-slate-400">{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Nunca'}</td>
                      <td className="text-right">
                        <div className="flex justify-end gap-1">
                          <button onClick={() => openEdit(u)} className="icon-btn" aria-label="Editar"><Pencil className="h-4 w-4" /></button>
                          {u.id !== currentUser?.id && (
                            <button onClick={() => setDeleting(u)} className="icon-btn hover:bg-red-50 hover:text-red-600" aria-label="Excluir"><Trash2 className="h-4 w-4" /></button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar usuário' : 'Novo usuário'}
        size="lg"
        footer={
          <>
            <button onClick={() => setModalOpen(false)} className="btn-secondary">Cancelar</button>
            <button onClick={handleSave} disabled={saving} className="btn-primary">{saving ? 'Salvando...' : 'Salvar'}</button>
          </>
        }
      >
        {error && <Alert className="mb-4" onClose={() => setError('')}>{error}</Alert>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Nome" required className="sm:col-span-2">
            <input value={form.name} onChange={(e) => set({ name: e.target.value })} className="input-field" autoFocus />
          </Field>
          <Field label="E-mail" required>
            <input type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} className="input-field" autoComplete="off" />
          </Field>
          <Field label={editing ? 'Nova senha' : 'Senha'} required={!editing} hint={editing ? 'Deixe em branco para manter a atual' : 'Mínimo 6 caracteres'}>
            <input type="password" value={form.password} onChange={(e) => set({ password: e.target.value })} className="input-field" autoComplete="new-password" />
          </Field>
          <Field label="Perfil" required>
            <select value={form.role} onChange={(e) => set({ role: e.target.value as 'ADMIN' | 'COSTUREIRA' })} className="input-field" disabled={isSelf}>
              <option value="ADMIN">Administrador</option>
              <option value="COSTUREIRA">Costureira</option>
            </select>
          </Field>
          <Field label="Status">
            <select value={form.status} onChange={(e) => set({ status: e.target.value })} className="input-field" disabled={isSelf}>
              <option value="ATIVO">Ativo</option>
              <option value="INATIVO">Inativo (bloqueia o acesso)</option>
            </select>
          </Field>
          {form.role === 'COSTUREIRA' && (
            <Field label="Vincular à costureira" className="sm:col-span-2" hint="O usuário verá apenas as OS e pagamentos desta costureira">
              <select value={form.thirdPartyId} onChange={(e) => set({ thirdPartyId: e.target.value })} className="input-field">
                <option value="">Nenhum vínculo</option>
                {availableThirdParties.map((tp) => <option key={tp.id} value={tp.id}>{tp.name}</option>)}
              </select>
            </Field>
          )}
          <Field label="Telefone">
            <input value={form.phone} onChange={(e) => set({ phone: e.target.value })} className="input-field" />
          </Field>
          <Field label="WhatsApp">
            <input value={form.whatsapp} onChange={(e) => set({ whatsapp: e.target.value })} className="input-field" />
          </Field>
        </div>
        {isSelf && <p className="mt-4 text-xs text-slate-400">Você não pode alterar o próprio perfil ou status.</p>}
      </Modal>

      <Modal
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title="Excluir usuário"
        size="sm"
        footer={
          <>
            <button onClick={() => setDeleting(null)} className="btn-secondary">Cancelar</button>
            <button onClick={handleDelete} disabled={saving} className="btn-danger">{saving ? 'Excluindo...' : 'Excluir'}</button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          Excluir <strong>{deleting?.name}</strong> ({deleting?.email})? O acesso será removido permanentemente.
          Se preferir manter o histórico, edite o usuário e marque como <strong>Inativo</strong>.
        </p>
      </Modal>
    </div>
  );
}
