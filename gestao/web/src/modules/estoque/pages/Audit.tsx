import { useState } from 'react';
import { ScrollText } from 'lucide-react';
import { fmtDateTime, qs, type AuditRow, type Page } from '../api';
import { Async, Empty, Modal, PageHead, Pager } from '../ui';
import { useFetch } from '../hooks';

const ENTITIES: Record<string, string> = {
    Product: 'Produto', StockMovement: 'Estoque', InventoryCount: 'Inventário', Category: 'Categoria', Unit: 'Unidade', Location: 'Local',
    User: 'Usuário', SiteSettings: 'Site', Quote: 'Orçamento', Upload: 'Foto', ProductionOrder: 'Produção', Bom: 'Ficha técnica', Supplier: 'Fornecedor', Report: 'Relatório', Customer: 'Cliente', SalesOrder: 'Pedido de venda',
};
const ACTIONS: Record<string, string> = {
    CRIOU: 'Criou', ALTEROU: 'Alterou', EXCLUIU: 'Excluiu', LOGIN: 'Entrou', LOGOUT: 'Saiu', LOGIN_FALHOU: 'Login falhou', TROCOU_SENHA: 'Trocou a senha',
    REDEFINIU_SENHA: 'Redefiniu senha', MOVIMENTOU_ESTOQUE: 'Movimentou estoque', TRANSFERIU_ESTOQUE: 'Transferiu', AJUSTOU_ESTOQUE: 'Ajustou saldo',
    ESTORNOU_MOVIMENTACAO: 'Estornou', ABRIU_INVENTARIO: 'Abriu inventário', FECHOU_INVENTARIO: 'Fechou inventário', CANCELOU_INVENTARIO: 'Cancelou inventário',
    ALTEROU_STATUS: 'Mudou situação', ENVIOU_FOTO: 'Enviou foto', INICIOU_PRODUCAO: 'Enviou para produção', CONCLUIU_PRODUCAO: 'Concluiu produção', CANCELOU_PRODUCAO: 'Cancelou produção',
    VINCULOU_PRODUTO: 'Vinculou produto', DESVINCULOU_PRODUTO: 'Desvinculou produto', EXPORTOU_RELATORIO: 'Exportou relatório',
    APROVOU_PEDIDO: 'Aprovou pedido', REABRIU_PEDIDO: 'Reabriu pedido', FATUROU_PEDIDO: 'Faturou pedido', CANCELOU_PEDIDO: 'Cancelou pedido',
};

export const AuditPage = () => {
    const [page, setPage] = useState(1);
    const [entity, setEntity] = useState('');
    const [detail, setDetail] = useState<AuditRow | null>(null);
    const q = useFetch<Page<AuditRow>>(`/api/site/audit${qs({ entity, page, pageSize: 50 })}`);
    return (
        <>
            <PageHead title="Auditoria" subtitle="Registro permanente de quem fez o quê e quando. Não pode ser alterado nem apagado." />
            <div className="card">
                <div className="filters">
                    <select className="aselect" value={entity} onChange={e => { setEntity(e.target.value); setPage(1); }} aria-label="Área">
                        <option value="">Todas as áreas</option>
                        {Object.entries(ENTITIES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                </div>
                <Async q={q} empty={d => d.total === 0 && <Empty icon={<ScrollText size={22} />} title="Nada registrado" />}>{d => (
                    <>
                        <div className="tbl-wrap"><table className="tbl">
                            <thead><tr><th>Data</th><th>Usuário</th><th>Ação</th><th>Área</th><th>Registro</th><th>IP</th><th></th></tr></thead>
                            <tbody>{d.items.map(a => (
                                <tr key={a.id}>
                                    <td className="nowrap">{fmtDateTime(a.createdAt)}</td>
                                    <td>{a.user}</td>
                                    <td>{ACTIONS[a.action] ?? a.action}</td>
                                    <td>{ENTITIES[a.entity] ?? a.entity}</td>
                                    <td className="mono small">{a.entityId ?? '—'}</td>
                                    <td className="mono small">{a.ip ?? '—'}</td>
                                    <td>{(a.before || a.after) ? <button className="abtn sm" onClick={() => setDetail(a)}>Detalhes</button> : null}</td>
                                </tr>
                            ))}</tbody>
                        </table></div>
                        <Pager page={d.page} pageSize={d.pageSize} total={d.total} onPage={setPage} />
                    </>
                )}</Async>
            </div>
            {detail && (
                <Modal title={`${ACTIONS[detail.action] ?? detail.action} · ${ENTITIES[detail.entity] ?? detail.entity}`} subtitle={`${detail.user} · ${fmtDateTime(detail.createdAt)}`} onClose={() => setDetail(null)} wide>
                    <div className="diff">
                        <div><h3>Antes</h3><pre>{detail.before ? JSON.stringify(detail.before, null, 2) : '—'}</pre></div>
                        <div><h3>Depois</h3><pre>{detail.after ? JSON.stringify(detail.after, null, 2) : '—'}</pre></div>
                    </div>
                </Modal>
            )}
        </>
    );
};
