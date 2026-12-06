import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BellRing } from 'lucide-react';
import { fmtQty, type Alert } from '../api';
import { Async, Empty, PageHead } from '../ui';
import { useFetch } from '../hooks';

const TYPES: Record<Alert['type'], string> = { SEM_ESTOQUE: 'Sem estoque', BAIXO: 'Estoque baixo', EXCESSO: 'Excesso', DIVERGENCIA: 'Divergência de inventário', MATERIAL_INSUFICIENTE: 'Material insuficiente' };

export const AlertsPage = () => {
    const q = useFetch<Alert[]>('/api/dashboard/alerts');
    const [type, setType] = useState<Alert['type'] | ''>('');
    return (
        <>
            <PageHead title="Alertas" subtitle="Calculados a partir do saldo, dos limites de cada produto e dos últimos inventários" />
            <div className="card">
                <div className="filters">
                    <div className="seg" role="group" aria-label="Tipo de alerta">
                        <button className={!type ? 'on' : ''} onClick={() => setType('')}>Todos {q.data ? `(${q.data.length})` : ''}</button>
                        {(Object.keys(TYPES) as Alert['type'][]).map(t => {
                            const n = q.data?.filter(a => a.type === t).length ?? 0;
                            return <button key={t} className={type === t ? 'on' : ''} onClick={() => setType(t)} disabled={!n}>{TYPES[t]} ({n})</button>;
                        })}
                    </div>
                </div>
                <Async q={q} empty={d => d.length === 0 && <Empty icon={<BellRing size={22} />} title="Nenhum alerta" text="Tudo dentro dos limites. Defina estoque mínimo e máximo nos produtos para acompanhar reposição e excesso." />}>{list => (
                    <div className="tbl-wrap"><table className="tbl">
                        <thead><tr><th></th><th>Produto</th><th>Alerta</th><th className="num">Atual</th><th className="num">Referência</th></tr></thead>
                        <tbody>{list.filter(a => !type || a.type === type).map((a, i) => (
                            <tr key={i}>
                                <td style={{ width: 24 }}><span className={`dot ${a.severity}`} /></td>
                                <td><Link to={`/estoque/produtos/${a.productId}`} className="name">{a.name}</Link><small>{a.sku}</small></td>
                                <td><b>{TYPES[a.type]}</b><small>{a.message}</small></td>
                                <td className="num">{fmtQty(a.quantity)}</td>
                                <td className="num">{fmtQty(a.reference)}</td>
                            </tr>
                        ))}</tbody>
                    </table></div>
                )}</Async>
            </div>
        </>
    );
};
