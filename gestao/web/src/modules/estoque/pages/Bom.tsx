import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { api, fmtMoney, type Bom, type Product } from '../api';
import { Async, Empty, Field, ProductPicker } from '../ui';
import { useFetch } from '../hooks';
import { useSession } from '../session';

/** Ficha técnica: materiais e quantidades para fabricar UMA unidade do produto. */
export const BomEditor = ({ product }: { product: Product }) => {
    const q = useFetch<Bom>(`/api/production/boms/${product.id}`);
    return <Async q={q}>{b => <Editor key={JSON.stringify(b)} product={product} bom={b} onSaved={q.reload} />}</Async>;
};

interface Row { material: { id: number; sku: string; name: string; unitCode: string; cost: number } | null; quantity: string; lossPercent: string }

const Editor = ({ product, bom, onSaved }: { product: Product; bom: Bom; onSaved: () => void }) => {
    const { can, run } = useSession();
    const editable = can('production.manage');
    const [rows, setRows] = useState<Row[]>(bom.items.map(i => ({ material: i.material, quantity: String(i.quantity), lossPercent: String(i.lossPercent) })));
    const [labor, setLabor] = useState(String(bom.laborCost ?? 0));
    const [notes, setNotes] = useState(bom.notes ?? '');
    const [adding, setAdding] = useState<Product | null>(null);
    const [busy, setBusy] = useState(false);
    const n = (s: string) => Number(String(s).replace(',', '.')) || 0;
    const rowCost = (r: Row) => r.material ? n(r.quantity) * (1 + n(r.lossPercent) / 100) * r.material.cost : 0;
    const materialsCost = rows.reduce((a, r) => a + rowCost(r), 0);

    const add = (p: Product | null) => {
        setAdding(null);
        if (!p) return;
        if (p.id === product.id || rows.some(r => r.material?.id === p.id)) return;
        setRows(rs => [...rs, { material: { id: p.id, sku: p.sku, name: p.name, unitCode: p.unitCode, cost: p.cost }, quantity: '1', lossPercent: '0' }]);
    };
    const save = async () => {
        setBusy(true);
        const r = await run(() => api.put(`/api/production/boms/${product.id}`, {
            laborCost: labor || 0, notes,
            items: rows.filter(x => x.material).map(x => ({ materialId: x.material!.id, quantity: x.quantity, lossPercent: x.lossPercent || 0 })),
        }), 'Ficha técnica salva');
        setBusy(false);
        if (r) onSaved();
    };

    return (
        <div className="edit-grid">
            <section className="card">
                <div className="card-head"><h2>Materiais por {product.unitCode === 'UN' ? 'unidade' : product.unitCode} produzida</h2>{editable && <button type="button" className="abtn primary sm" onClick={save} disabled={busy}>{busy ? 'Salvando...' : 'Salvar ficha técnica'}</button>}</div>
                {rows.length === 0 && <Empty title="Sem materiais" text="Adicione os materiais e insumos usados para fabricar uma peça. Eles precisam estar cadastrados como produtos (tipo matéria-prima ou insumo)." />}
                {rows.length > 0 && (
                    <div className="tbl-wrap"><table className="tbl">
                        <thead><tr><th>Material</th><th className="num" style={{ width: 130 }}>Quantidade</th><th className="num" style={{ width: 110 }}>Perda prevista %</th><th className="num">Custo</th><th></th></tr></thead>
                        <tbody>{rows.map((r, i) => (
                            <tr key={r.material?.id ?? i}>
                                <td><b>{r.material?.name}</b><small>{r.material?.sku} · {fmtMoney(r.material?.cost ?? 0)}/{r.material?.unitCode}</small></td>
                                <td className="num"><div className="qty-unit"><input className="ainput num-in" inputMode="decimal" value={r.quantity} disabled={!editable} onChange={e => setRows(rs => rs.map((x, j) => j === i ? { ...x, quantity: e.target.value } : x))} aria-label={`Quantidade de ${r.material?.name}`} /><span className="unit">{r.material?.unitCode}</span></div></td>
                                <td className="num"><input className="ainput num-in" inputMode="decimal" value={r.lossPercent} disabled={!editable} onChange={e => setRows(rs => rs.map((x, j) => j === i ? { ...x, lossPercent: e.target.value } : x))} aria-label={`Perda prevista de ${r.material?.name}`} /></td>
                                <td className="num">{fmtMoney(rowCost(r))}</td>
                                <td>{editable && <button type="button" className="abtn icon sm danger" aria-label={`Remover ${r.material?.name}`} onClick={() => setRows(rs => rs.filter((_, j) => j !== i))}><Trash2 size={14} /></button>}</td>
                            </tr>
                        ))}</tbody>
                    </table></div>
                )}
                {editable && <div className="card-pad"><Field label="Adicionar material"><ProductPicker value={adding} onChange={add} /></Field></div>}
            </section>
            <aside className="edit-side">
                <div className="card card-pad">
                    <h2>Custo estimado por peça</h2>
                    <dl className="kv">
                        <dt>Materiais</dt><dd>{fmtMoney(materialsCost)}</dd>
                        <dt>Mão de obra</dt><dd>{fmtMoney(n(labor))}</dd>
                        <dt>Total</dt><dd>{fmtMoney(materialsCost + n(labor))}</dd>
                    </dl>
                    <Field label="Mão de obra por peça (R$)" hint="ex.: valor da costura" htmlFor="labor"><input id="labor" className="ainput" inputMode="decimal" value={labor} disabled={!editable} onChange={e => setLabor(e.target.value)} /></Field>
                    <Field label="Observações" htmlFor="bnotes"><textarea id="bnotes" className="atext" rows={3} value={notes} disabled={!editable} onChange={e => setNotes(e.target.value)} /></Field>
                    {!editable && <p className="note">Somente leitura para o seu perfil.</p>}
                    {editable && <p className="note"><Plus size={12} /> O custo usa o custo cadastrado de cada material. A perda prevista aumenta a quantidade reservada nas ordens de produção.</p>}
                </div>
            </aside>
        </div>
    );
};
