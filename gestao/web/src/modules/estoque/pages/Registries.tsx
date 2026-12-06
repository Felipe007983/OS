import { useState, type FormEvent } from 'react';
import { Pencil, Plus, Ruler, Tags, Trash2, Warehouse } from 'lucide-react';
import { api, type Category, type Location, type Unit } from '../api';
import { Async, Confirm, Empty, Field, Modal, PageHead } from '../ui';
import { useFetch } from '../hooks';
import { useSession } from '../session';

// ---------------------------------------------------------------- Categorias

export const CategoriesPage = () => {
    const { run } = useSession();
    const q = useFetch<Category[]>('/api/catalog/categories');
    const [editing, setEditing] = useState<Partial<Category> | null>(null);
    const [deleting, setDeleting] = useState<Category | null>(null);
    const remove = async () => { const r = await run(() => api.del(`/api/catalog/categories/${deleting!.id}`), 'Categoria excluída'); setDeleting(null); if (r) q.reload(); };
    return (
        <>
            <PageHead title="Categorias" subtitle="Agrupam os produtos no painel e no site" actions={<button className="abtn primary" onClick={() => setEditing({ sortOrder: (q.data?.length ?? 0), active: true })}><Plus size={16} /> Nova categoria</button>} />
            <div className="card">
                <Async q={q} empty={d => d.length === 0 && <Empty icon={<Tags size={22} />} title="Nenhuma categoria" />}>{list => (
                    <div className="tbl-wrap"><table className="tbl">
                        <thead><tr><th className="num" style={{ width: 60 }}>Ordem</th><th>Nome</th><th>Nome curto</th><th>Descrição</th><th className="num">Produtos</th><th>Situação</th><th></th></tr></thead>
                        <tbody>{list.map(c => (
                            <tr key={c.id} className={c.active ? '' : 'inactive'}>
                                <td className="num">{c.sortOrder}</td><td><b>{c.label}</b></td><td>{c.short}</td><td className="reason">{c.description || '—'}</td><td className="num">{c.productCount}</td>
                                <td><span className={`pill ${c.active ? 'ok' : ''}`}>{c.active ? 'Ativa' : 'Inativa'}</span></td>
                                <td><div className="row-actions">
                                    <button className="abtn icon sm" title="Editar" aria-label={`Editar ${c.label}`} onClick={() => setEditing(c)}><Pencil size={14} /></button>
                                    <button className="abtn icon sm danger" title={c.productCount ? 'Categoria com produtos' : 'Excluir'} aria-label={`Excluir ${c.label}`} disabled={c.productCount > 0} onClick={() => setDeleting(c)}><Trash2 size={14} /></button>
                                </div></td>
                            </tr>
                        ))}</tbody>
                    </table></div>
                )}</Async>
            </div>
            {editing && <CategoryModal value={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); q.reload(); }} />}
            {deleting && <Confirm title="Excluir categoria?" danger confirmLabel="Excluir" text={<>A categoria <b>{deleting.label}</b> será removida.</>} onConfirm={remove} onClose={() => setDeleting(null)} />}
        </>
    );
};

const CategoryModal = ({ value, onClose, onDone }: { value: Partial<Category>; onClose: () => void; onDone: () => void }) => {
    const { run } = useSession();
    const [f, setF] = useState({ label: value.label ?? '', short: value.short ?? '', description: value.description ?? '', sortOrder: value.sortOrder ?? 0, active: value.active ?? true });
    const submit = async (e: FormEvent) => {
        e.preventDefault();
        const r = await run(() => value.id ? api.put(`/api/catalog/categories/${value.id}`, f) : api.post('/api/catalog/categories', f), 'Categoria salva');
        if (r) onDone();
    };
    return (
        <Modal title={value.id ? 'Editar categoria' : 'Nova categoria'} onClose={onClose} footer={<><button className="abtn" onClick={onClose}>Cancelar</button><button className="abtn primary" form="cat-form" disabled={f.label.trim().length < 2}>Salvar</button></>}>
            <form id="cat-form" onSubmit={submit}>
                <Field label="Nome *" htmlFor="cl"><input id="cl" className="ainput" value={f.label} onChange={e => setF({ ...f, label: e.target.value })} placeholder="Ex.: Proteção Auditiva" /></Field>
                <div className="arow">
                    <Field label="Nome curto" hint="usado em filtros do site" htmlFor="cs"><input id="cs" className="ainput" value={f.short} onChange={e => setF({ ...f, short: e.target.value })} /></Field>
                    <Field label="Ordem" htmlFor="co"><input id="co" type="number" min={0} className="ainput" value={f.sortOrder} onChange={e => setF({ ...f, sortOrder: Number(e.target.value) })} /></Field>
                </div>
                <Field label="Descrição" htmlFor="cd"><textarea id="cd" className="atext" rows={3} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></Field>
                <label className="check"><input type="checkbox" checked={f.active} onChange={e => setF({ ...f, active: e.target.checked })} /> Categoria ativa (aparece no site)</label>
            </form>
        </Modal>
    );
};

// ---------------------------------------------------------------- Unidades

export const UnitsPage = () => {
    const q = useFetch<Unit[]>('/api/catalog/units');
    const [editing, setEditing] = useState<Partial<Unit> | null>(null);
    return (
        <>
            <PageHead title="Unidades de medida" subtitle="Como cada produto é contado (unidade, par, metro, quilo...)" actions={<button className="abtn primary" onClick={() => setEditing({})}><Plus size={16} /> Nova unidade</button>} />
            <div className="card">
                <Async q={q} empty={d => d.length === 0 && <Empty icon={<Ruler size={22} />} title="Nenhuma unidade" />}>{list => (
                    <div className="tbl-wrap"><table className="tbl">
                        <thead><tr><th>Código</th><th>Nome</th><th>Aceita fração</th><th className="num">Produtos</th><th></th></tr></thead>
                        <tbody>{list.map(u => (
                            <tr key={u.code}>
                                <td><b className="mono">{u.code}</b></td><td>{u.name}</td><td>{u.fractional ? 'Sim (ex.: 1,5)' : 'Não, só inteiros'}</td><td className="num">{u.productCount}</td>
                                <td><div className="row-actions"><button className="abtn icon sm" aria-label={`Editar ${u.code}`} onClick={() => setEditing(u)}><Pencil size={14} /></button></div></td>
                            </tr>
                        ))}</tbody>
                    </table></div>
                )}</Async>
            </div>
            {editing && <UnitModal value={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); q.reload(); }} />}
        </>
    );
};

const UnitModal = ({ value, onClose, onDone }: { value: Partial<Unit>; onClose: () => void; onDone: () => void }) => {
    const { run } = useSession();
    const [f, setF] = useState({ code: value.code ?? '', name: value.name ?? '', fractional: value.fractional ?? false });
    const submit = async (e: FormEvent) => {
        e.preventDefault();
        const r = await run(() => value.code ? api.put(`/api/catalog/units/${value.code}`, { name: f.name, fractional: f.fractional }) : api.post('/api/catalog/units', f), 'Unidade salva');
        if (r) onDone();
    };
    return (
        <Modal title={value.code ? `Unidade ${value.code}` : 'Nova unidade'} onClose={onClose} footer={<><button className="abtn" onClick={onClose}>Cancelar</button><button className="abtn primary" form="un-form" disabled={!f.code || f.name.trim().length < 2}>Salvar</button></>}>
            <form id="un-form" onSubmit={submit}>
                <div className="arow">
                    <Field label="Código *" htmlFor="uc"><input id="uc" className="ainput mono" value={f.code} disabled={!!value.code} maxLength={10} onChange={e => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder="Ex.: DZ" /></Field>
                    <Field label="Nome *" htmlFor="un"><input id="un" className="ainput" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="Ex.: Dúzia" /></Field>
                </div>
                <label className="check"><input type="checkbox" checked={f.fractional} onChange={e => setF({ ...f, fractional: e.target.checked })} /> Aceita quantidade fracionada (ex.: metros de tecido)</label>
            </form>
        </Modal>
    );
};

// ---------------------------------------------------------------- Locais

export const LocationsPage = () => {
    const q = useFetch<Location[]>('/api/catalog/locations');
    const [editing, setEditing] = useState<Partial<Location> | null>(null);
    return (
        <>
            <PageHead title="Locais de estoque" subtitle="Depósitos, prateleiras ou setores onde os produtos ficam" actions={<button className="abtn primary" onClick={() => setEditing({ active: true })}><Plus size={16} /> Novo local</button>} />
            <div className="card">
                <Async q={q} empty={d => d.length === 0 && <Empty icon={<Warehouse size={22} />} title="Nenhum local" />}>{list => (
                    <div className="tbl-wrap"><table className="tbl">
                        <thead><tr><th>Código</th><th>Nome</th><th>Situação</th><th></th></tr></thead>
                        <tbody>{list.map(l => (
                            <tr key={l.id} className={l.active ? '' : 'inactive'}>
                                <td><b className="mono">{l.code}</b></td><td>{l.name}</td><td><span className={`pill ${l.active ? 'ok' : ''}`}>{l.active ? 'Ativo' : 'Inativo'}</span></td>
                                <td><div className="row-actions"><button className="abtn icon sm" aria-label={`Editar ${l.name}`} onClick={() => setEditing(l)}><Pencil size={14} /></button></div></td>
                            </tr>
                        ))}</tbody>
                    </table></div>
                )}</Async>
            </div>
            {editing && <LocationModal value={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); q.reload(); }} />}
        </>
    );
};

const LocationModal = ({ value, onClose, onDone }: { value: Partial<Location>; onClose: () => void; onDone: () => void }) => {
    const { run } = useSession();
    const [f, setF] = useState({ code: value.code ?? '', name: value.name ?? '', active: value.active ?? true });
    const submit = async (e: FormEvent) => {
        e.preventDefault();
        const r = await run(() => value.id ? api.put(`/api/catalog/locations/${value.id}`, f) : api.post('/api/catalog/locations', f), 'Local salvo');
        if (r) onDone();
    };
    return (
        <Modal title={value.id ? 'Editar local' : 'Novo local'} onClose={onClose} footer={<><button className="abtn" onClick={onClose}>Cancelar</button><button className="abtn primary" form="loc-form" disabled={!f.code || f.name.trim().length < 2}>Salvar</button></>}>
            <form id="loc-form" onSubmit={submit}>
                <div className="arow">
                    <Field label="Código *" htmlFor="lc"><input id="lc" className="ainput mono" value={f.code} maxLength={20} onChange={e => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder="Ex.: LOJA" /></Field>
                    <Field label="Nome *" htmlFor="ln"><input id="ln" className="ainput" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="Ex.: Loja Uberlândia" /></Field>
                </div>
                <label className="check"><input type="checkbox" checked={f.active} onChange={e => setF({ ...f, active: e.target.checked })} /> Local ativo</label>
                {value.id && value.active && <p className="note">Só é possível inativar um local sem estoque. Transfira os itens antes.</p>}
            </form>
        </Modal>
    );
};
