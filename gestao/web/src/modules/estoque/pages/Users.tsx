import { Fragment, useState, type FormEvent } from 'react';
import { Copy, KeyRound, Pencil, Plus, Users } from 'lucide-react';
import { api, fmtDateTime, ROLE_OPTIONS, type Role, type UserRow } from '../api';
import { Async, Confirm, Empty, Field, Modal, PageHead } from '../ui';
import { useFetch } from '../hooks';
import { useSession } from '../session';
import { useToast } from '../../../context/ToastContext';

export const UsersPage = () => {
    const { me, run } = useSession();
    const q = useFetch<UserRow[]>('/api/users');
    const [editing, setEditing] = useState<Partial<UserRow> | null>(null);
    const [resetting, setResetting] = useState<UserRow | null>(null);
    const [temp, setTemp] = useState<{ email: string; password: string } | null>(null);

    const reset = async () => {
        const r = await run(() => api.post<{ temporaryPassword: string }>(`/api/users/${resetting!.id}/reset-password`));
        if (r) setTemp({ email: resetting!.email, password: r.temporaryPassword });
        setResetting(null);
    };

    return (
        <>
            <PageHead title="Usuários" subtitle="Quem acessa a gestão e o que cada um pode fazer" actions={<button className="abtn primary" onClick={() => setEditing({ role: 'ESTOQUISTA', status: 'ATIVO' })}><Plus size={16} /> Novo usuário</button>} />
            <div className="card">
                <Async q={q} empty={d => d.length === 0 && <Empty icon={<Users size={22} />} title="Nenhum usuário" />}>{list => (
                    <div className="tbl-wrap"><table className="tbl">
                        <thead><tr><th>Nome</th><th>Perfil</th><th>Situação</th><th>Último acesso</th><th></th></tr></thead>
                        <tbody>{list.map(u => (
                            <tr key={u.id} className={u.status === 'ATIVO' ? '' : 'inactive'}>
                                <td><b>{u.name}</b>{u.id === me.id && <span className="pill info" style={{ marginLeft: 6 }}>você</span>}<small>{u.email}</small></td>
                                <td>{u.roleLabel}</td>
                                <td>
                                    <span className={`pill ${u.status === 'ATIVO' ? 'ok' : ''}`}>{u.status === 'ATIVO' ? 'Ativo' : 'Inativo'}</span>
                                    {u.locked && <span className="pill bad" style={{ marginLeft: 4 }}>Bloqueado</span>}
                                    {u.mustChangePassword && <small>aguardando troca de senha</small>}
                                </td>
                                <td className="nowrap">{u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : 'Nunca'}</td>
                                <td><div className="row-actions">
                                    <button className="abtn icon sm" title="Editar" aria-label={`Editar ${u.name}`} onClick={() => setEditing(u)}><Pencil size={14} /></button>
                                    <button className="abtn icon sm" title="Redefinir senha" aria-label={`Redefinir senha de ${u.name}`} onClick={() => setResetting(u)}><KeyRound size={14} /></button>
                                </div></td>
                            </tr>
                        ))}</tbody>
                    </table></div>
                )}</Async>
            </div>
            <div className="card card-pad roles-help">
                <h2>Perfis</h2>
                <dl className="kv">{ROLE_OPTIONS.map(r => <Fragment key={r.value}><dt>{r.label}</dt><dd>{r.hint}</dd></Fragment>)}</dl>
            </div>

            {editing && <UserModal value={editing} isSelf={editing.id === me.id} onClose={() => setEditing(null)} onDone={(t) => { setEditing(null); q.reload(); if (t) setTemp(t); }} />}
            {resetting && <Confirm title="Redefinir senha?" confirmLabel="Gerar senha temporária" onConfirm={reset} onClose={() => setResetting(null)}
                text={<>Uma senha temporária será gerada para <b>{resetting.name}</b>. As sessões abertas dessa pessoa serão encerradas e ela terá de criar uma nova senha no próximo acesso.</>} />}
            {temp && <TempPassword {...temp} onClose={() => setTemp(null)} />}
        </>
    );
};

const UserModal = ({ value, isSelf, onClose, onDone }: { value: Partial<UserRow>; isSelf: boolean; onClose: () => void; onDone: (t?: { email: string; password: string }) => void }) => {
    const { run } = useSession();
    const [f, setF] = useState({ name: value.name ?? '', email: value.email ?? '', role: (value.role ?? 'ESTOQUISTA') as Role, status: value.status ?? 'ATIVO' });
    const submit = async (e: FormEvent) => {
        e.preventDefault();
        if (value.id) {
            const r = await run(() => api.put(`/api/users/${value.id}`, f), 'Usuário atualizado');
            if (r) onDone();
        } else {
            const r = await run(() => api.post<{ temporaryPassword: string }>('/api/users', { name: f.name, email: f.email, role: f.role }), 'Usuário criado');
            if (r) onDone({ email: f.email, password: r.temporaryPassword });
        }
    };
    return (
        <Modal title={value.id ? 'Editar usuário' : 'Novo usuário'} onClose={onClose} footer={<><button className="abtn" onClick={onClose}>Cancelar</button><button className="abtn primary" form="user-form" disabled={f.name.trim().length < 2 || !f.email.includes('@')}>Salvar</button></>}>
            <form id="user-form" onSubmit={submit}>
                <Field label="Nome *" htmlFor="uname"><input id="uname" className="ainput" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></Field>
                <Field label="E-mail *" hint="usado para entrar" htmlFor="uemail"><input id="uemail" type="email" className="ainput" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></Field>
                <Field label="Perfil">
                    <div className="role-grid">{ROLE_OPTIONS.map(r => (
                        <label key={r.value} className={`role-opt${f.role === r.value ? ' on' : ''}${isSelf && r.value !== 'ADMIN' ? ' disabled' : ''}`}>
                            <input type="radio" name="role" value={r.value} checked={f.role === r.value} disabled={isSelf && r.value !== 'ADMIN'} onChange={() => setF({ ...f, role: r.value })} />
                            <b>{r.label}</b><small>{r.hint}</small>
                        </label>
                    ))}</div>
                </Field>
                {value.id && !isSelf && <label className="check"><input type="checkbox" checked={f.status === 'ATIVO'} onChange={e => setF({ ...f, status: e.target.checked ? 'ATIVO' : 'INATIVO' })} /> Usuário ativo (desmarque para bloquear o acesso)</label>}
                {!value.id && <p className="note">Uma senha temporária será gerada. A pessoa cria a própria senha no primeiro acesso.</p>}
            </form>
        </Modal>
    );
};

const TempPassword = ({ email, password, onClose }: { email: string; password: string; onClose: () => void }) => {
    const { addToast } = useToast();
    return (
        <Modal title="Senha temporária" subtitle="Ela aparece só agora. Entregue à pessoa por um canal seguro." onClose={onClose} footer={<button className="abtn primary" onClick={onClose}>Pronto</button>}>
            <dl className="kv"><dt>Usuário</dt><dd>{email}</dd><dt>Senha</dt><dd><code className="temp-pw">{password}</code></dd></dl>
            <button className="abtn" style={{ marginTop: 12 }} onClick={() => navigator.clipboard?.writeText(password).then(() => addToast('Senha copiada', 'success'))}><Copy size={15} /> Copiar senha</button>
        </Modal>
    );
};
