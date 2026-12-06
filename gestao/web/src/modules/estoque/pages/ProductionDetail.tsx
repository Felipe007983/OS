import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, ClipboardPlus, PackageMinus, PackagePlus, RefreshCw, Send, ShieldCheck, XCircle } from 'lucide-react';
import { api, fmtDate, fmtDateTime, fmtMoney, fmtQty, MODE_LABEL, newKey, OP_STATUS, type IntegrationStatus, type OpDetail } from '../api';
import { Async, Confirm, Field, Modal, PageHead } from '../ui';
import { useFetch } from '../hooks';
import { useSession } from '../session';

export const ProductionDetail = () => {
    const { id } = useParams();
    const q = useFetch<OpDetail>(`/api/production/orders/${id}`);
    return (
        <>
            <Link to="/estoque/producao" className="back"><ArrowLeft size={15} /> Ordens de produção</Link>
            <Async q={q}>{o => <Detail o={o} reload={q.reload} />}</Async>
        </>
    );
};

const EVENT_ICON: Record<string, string> = { CRIADA: 'info', MATERIAIS_RESERVADOS: 'ok', MATERIAL_INSUFICIENTE: 'bad', ENVIADA: 'info', CONSUMO: 'info', ETAPA: 'info', APONTAMENTO: 'info', ENTRADA_ACABADO: 'ok', REJEITADAS: 'warn', PERDA: 'bad', DEVOLUCAO: 'info', CONCLUIDA: 'ok', CANCELADA: 'bad', ALERTA: 'bad' };

const Detail = ({ o, reload }: { o: OpDetail; reload: () => void }) => {
    const { can, run } = useSession();
    const manage = can('production.manage');
    const [modal, setModal] = useState<'start' | 'progress' | 'loss' | 'return' | 'complete' | 'cancel' | null>(null);
    const [busy, setBusy] = useState(false);
    const shortage = o.materials.some(m => m.reserved < m.required);
    const act = async (fn: () => Promise<unknown>, ok: string) => { setBusy(true); const r = await run(fn, ok); setBusy(false); if (r !== undefined) { setModal(null); reload(); } };
    const events = [...o.events].sort((a, b) => new Date(a.at ?? a.createdAt).getTime() - new Date(b.at ?? b.createdAt).getTime());

    return (
        <>
            <PageHead
                title={`${o.code} · ${o.product.name}`}
                subtitle={<><span className={`pill ${OP_STATUS[o.status].pill}`}>{OP_STATUS[o.status].label}</span> {fmtQty(o.quantityPlanned, o.product.unitCode)} · {MODE_LABEL[o.consumptionMode]}{o.dueDate && ` · prazo ${fmtDate(o.dueDate)}`}</>}
                actions={manage && <>
                    {o.status === 'PLANEJADA' && shortage && <button className="abtn" disabled={busy} onClick={() => act(() => api.post(`/api/production/orders/${o.id}/reserve`), 'Reserva atualizada')}><ShieldCheck size={15} /> Reservar materiais</button>}
                    {o.status === 'PLANEJADA' && <button className="abtn primary" disabled={shortage} title={shortage ? 'Complete a reserva de materiais antes' : undefined} onClick={() => setModal('start')}><Send size={15} /> Enviar para produção</button>}
                    {o.status === 'EM_PRODUCAO' && o.external && <button className="abtn" disabled={busy} onClick={() => act(() => api.post(`/api/production/orders/${o.id}/sync`), 'Andamento atualizado')}><RefreshCw size={15} className={busy ? 'spin' : ''} /> Sincronizar</button>}
                    {o.status === 'EM_PRODUCAO' && !o.external && <button className="abtn primary" onClick={() => setModal('progress')}><ClipboardPlus size={15} /> Lançar produção</button>}
                    {o.status === 'EM_PRODUCAO' && <>
                        <button className="abtn" onClick={() => setModal('loss')}><PackageMinus size={15} /> Perda de material</button>
                        {o.consumptionMode === 'NO_ENVIO' && <button className="abtn" onClick={() => setModal('return')}><PackagePlus size={15} /> Devolução de material</button>}
                        <button className="abtn" onClick={() => setModal('complete')}><CheckCircle2 size={15} /> Concluir</button>
                    </>}
                    {(o.status === 'PLANEJADA' || o.status === 'EM_PRODUCAO') && <button className="abtn danger" onClick={() => setModal('cancel')}><XCircle size={15} /> Cancelar</button>}
                </>}
            />

            <div className="op-stats">
                <Stat label="Planejado" value={o.quantityPlanned} unit={o.product.unitCode} />
                <Stat label="Produzido" value={o.progress.produced} unit={o.product.unitCode} />
                <Stat label="Entregue" value={o.progress.delivered} unit={o.product.unitCode} />
                <Stat label="Aprovado (no estoque)" value={o.progress.approved} unit={o.product.unitCode} tone="ok" />
                <Stat label="Rejeitado" value={o.progress.rejected} unit={o.product.unitCode} tone={o.progress.rejected ? 'warn' : undefined} />
            </div>
            <div className="op-progress"><div className="progress-bar big"><span style={{ width: `${Math.min(100, (o.progress.approved / o.quantityPlanned) * 100)}%` }} /></div><span>{Math.round(Math.min(100, (o.progress.approved / o.quantityPlanned) * 100))}% concluído</span></div>

            <div className="dash-grid">
                <div style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
                    <section className="card">
                        <div className="card-head"><h2>Materiais</h2><span className="muted-sm">retirados de {o.materialLocation.name}</span></div>
                        <div className="tbl-wrap"><table className="tbl">
                            <thead><tr><th>Material</th><th className="num">Por peça</th><th className="num">Necessário</th><th className="num">Reservado</th><th className="num">Consumido</th><th className="num">Perda</th><th className="num">Devolvido</th></tr></thead>
                            <tbody>{o.materials.map(m => (
                                <tr key={m.material.id}>
                                    <td><Link to={`/estoque/produtos/${m.material.id}`} className="name">{m.material.name}</Link><small>{m.material.sku}</small></td>
                                    <td className="num">{fmtQty(m.perUnit)} {m.material.unitCode}</td>
                                    <td className="num"><b>{fmtQty(m.required)}</b></td>
                                    <td className={`num ${o.status === 'PLANEJADA' && m.reserved < m.required ? 'neg' : ''}`}>{fmtQty(m.reserved)}</td>
                                    <td className="num">{fmtQty(m.consumed)}</td>
                                    <td className={`num ${m.lost ? 'neg' : ''}`}>{m.lost ? fmtQty(m.lost) : '—'}</td>
                                    <td className="num">{m.returned ? fmtQty(m.returned) : '—'}</td>
                                </tr>
                            ))}</tbody>
                        </table></div>
                    </section>
                    <section className="card">
                        <div className="card-head"><h2>Linha do tempo</h2></div>
                        <ol className="timeline">{events.map(e => (
                            <li key={e.id} className={EVENT_ICON[e.type] ?? 'info'}>
                                <span className="tl-dot" />
                                <div><p>{e.message}</p><small>{fmtDateTime(e.at ?? e.createdAt)}{e.user && ` · ${e.user}`}</small></div>
                            </li>
                        ))}</ol>
                    </section>
                </div>
                <div style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
                    <section className="card card-pad">
                        <h2>Sistema de produção</h2>
                        {o.external ? (
                            <dl className="kv">
                                <dt>OS</dt><dd>{String(o.external.number).padStart(6, '0')}</dd>
                                <dt>Situação</dt><dd>{o.external.statusLabel}</dd>
                                <dt>Costureira</dt><dd>{o.responsible ?? '—'}</dd>
                                <dt>Sincronizado</dt><dd>{o.external.lastSyncAt ? fmtDateTime(o.external.lastSyncAt) : '—'}</dd>
                            </dl>
                        ) : <p className="muted-sm">{o.status === 'PLANEJADA' ? 'Ainda não enviada para produção.' : 'Acompanhamento manual (sem OS vinculada).'}</p>}
                    </section>
                    <section className="card card-pad">
                        <h2>Custo por peça</h2>
                        <dl className="kv">
                            <dt>Estimado</dt><dd>{fmtMoney(o.costs.estimatedUnit)}</dd>
                            <dt>{o.status === 'CONCLUIDA' ? 'Real' : 'Real (até agora)'}</dt><dd>{o.costs.realUnit === null ? 'após as primeiras peças aprovadas' : fmtMoney(o.costs.realUnit)}</dd>
                            <dt>Materiais consumidos</dt><dd>{fmtMoney(o.costs.materialsTotal)}</dd>
                            <dt>Mão de obra (aprovadas)</dt><dd>{fmtMoney(o.costs.laborTotal)}</dd>
                        </dl>
                    </section>
                    <section className="card card-pad">
                        <h2>Dados</h2>
                        <dl className="kv">
                            <dt>Produto pronto vai para</dt><dd>{o.finishedLocation.name}</dd>
                            <dt>Criada por</dt><dd>{o.createdBy ?? '—'} · {fmtDateTime(o.createdAt)}</dd>
                            <dt>Início</dt><dd>{o.startedAt ? fmtDateTime(o.startedAt) : '—'}</dd>
                            <dt>Conclusão</dt><dd>{o.finishedAt ? fmtDateTime(o.finishedAt) : '—'}</dd>
                            {o.notes && <><dt>Observações</dt><dd style={{ fontWeight: 400 }}>{o.notes}</dd></>}
                        </dl>
                    </section>
                </div>
            </div>

            {modal === 'start' && <StartModal o={o} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
            {modal === 'progress' && <ProgressModal o={o} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
            {(modal === 'loss' || modal === 'return') && <MaterialModal o={o} kind={modal} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
            {modal === 'complete' && <Confirm title="Concluir ordem?" confirmLabel="Concluir" busy={busy} onClose={() => setModal(null)} onConfirm={() => act(() => api.post(`/api/production/orders/${o.id}/complete`), 'Ordem concluída')}
                text={<>A ordem fica encerrada com <b>{fmtQty(o.progress.approved)} {o.product.unitCode}</b> aprovada(s). As reservas de material que sobraram são liberadas.{o.external && ' Peças conferidas depois no sistema de produção ainda entram no estoque pela sincronização.'}</>} />}
            {modal === 'cancel' && <CancelModal o={o} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
        </>
    );
};

const Stat = ({ label, value, unit, tone }: { label: string; value: number; unit: string; tone?: 'ok' | 'warn' }) => (
    <div className={`card kpi${tone ? ` ${tone === 'ok' ? 'good' : 'warn'}` : ''}`}><small>{label}</small><b>{fmtQty(value)}</b><span>{unit}</span></div>
);

const StartModal = ({ o, onClose, onDone }: { o: OpDetail; onClose: () => void; onDone: () => void }) => {
    const { run } = useSession();
    const integ = useFetch<IntegrationStatus>('/api/production/integration');
    const connected = !!integ.data?.configured && !!integ.data.connection.ok;
    const tps = useFetch<{ id: string; name: string; city: string | null }[]>(connected ? '/api/production/integration/third-parties' : null);
    const [mode, setMode] = useState<'create' | 'link' | 'manual'>('create');
    const effective = connected ? mode : 'manual';
    const [tp, setTp] = useState('');
    const [due, setDue] = useState(o.dueDate?.slice(0, 10) ?? '');
    const [price, setPrice] = useState(String(o.laborUnitCost || ''));
    const [acceptance, setAcceptance] = useState(true);
    const [number, setNumber] = useState('');
    const [busy, setBusy] = useState(false);
    const valid = effective === 'manual' || (effective === 'link' ? Number(number) > 0 : !!tp && !!due && price !== '');
    const submit = async (e: FormEvent) => {
        e.preventDefault();
        setBusy(true);
        const body = effective === 'create' ? { mode: 'create', thirdPartyId: tp, dueDate: due, unitPrice: Number(price.replace(',', '.')), requiresAcceptance: acceptance } : effective === 'link' ? { mode: 'link', orderNumber: Number(number) } : { mode: 'manual' };
        const r = await run(() => api.post(`/api/production/orders/${o.id}/start`, body), 'Ordem enviada para produção');
        setBusy(false);
        if (r) onDone();
    };
    return (
        <Modal title="Enviar para produção" subtitle={o.consumptionMode === 'NO_ENVIO' ? 'Os materiais reservados serão baixados do estoque agora.' : 'Os materiais continuam reservados e saem conforme as peças forem aprovadas.'} onClose={onClose} wide
            footer={<><button className="abtn" onClick={onClose}>Cancelar</button><button className="abtn primary" form="start-form" disabled={!valid || busy}>{busy ? 'Enviando...' : 'Enviar'}</button></>}>
            <form id="start-form" onSubmit={submit}>
                {!connected && <p className="note" style={{ marginTop: 0 }}>{integ.loading ? 'Verificando conexão com o sistema de produção...' : 'Sistema de produção não conectado: a ordem será acompanhada com lançamentos manuais.'}</p>}
                {connected && (
                    <div className="seg" role="group" style={{ marginBottom: 14 }}>
                        <button type="button" className={mode === 'create' ? 'on' : ''} onClick={() => setMode('create')}>Criar OS para a costureira</button>
                        <button type="button" className={mode === 'link' ? 'on' : ''} onClick={() => setMode('link')}>Vincular OS existente</button>
                        <button type="button" className={mode === 'manual' ? 'on' : ''} onClick={() => setMode('manual')}>Acompanhar manualmente</button>
                    </div>
                )}
                {effective === 'create' && <>
                    <div className="arow">
                        <Field label="Costureira / facção" htmlFor="tp"><select id="tp" className="aselect" value={tp} onChange={e => setTp(e.target.value)}><option value="">Escolha</option>{tps.data?.map(t => <option key={t.id} value={t.id}>{t.name}{t.city ? ` · ${t.city}` : ''}</option>)}</select></Field>
                        <Field label="Prazo de entrega" htmlFor="due"><input id="due" type="date" className="ainput" value={due} onChange={e => setDue(e.target.value)} /></Field>
                        <Field label="Valor da costura por peça (R$)" htmlFor="pr"><input id="pr" className="ainput" inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} /></Field>
                    </div>
                    <label className="check"><input type="checkbox" checked={acceptance} onChange={e => setAcceptance(e.target.checked)} /> Exigir aceite da costureira (a OS fica em rascunho até ser enviada pelo sistema de produção)</label>
                    <p className="note">Será criada a OS de {fmtQty(o.quantityPlanned)} {o.product.unitCode} de {o.product.name}. Aceite, apontamentos, remessas, conferência e pagamento continuam no sistema de produção; as peças aprovadas entram no estoque daqui automaticamente.</p>
                </>}
                {effective === 'link' && <Field label="Número da OS" hint="já criada no sistema de produção" htmlFor="osn"><input id="osn" className="ainput" inputMode="numeric" value={number} onChange={e => setNumber(e.target.value.replace(/\D/g, ''))} placeholder="Ex.: 154" /></Field>}
                {effective === 'manual' && <p className="note" style={{ marginTop: 0 }}>As peças prontas serão lançadas por aqui, em "Lançar produção".</p>}
            </form>
        </Modal>
    );
};

const ProgressModal = ({ o, onClose, onDone }: { o: OpDetail; onClose: () => void; onDone: () => void }) => {
    const { run } = useSession();
    const [approved, setApproved] = useState('');
    const [rejected, setRejected] = useState('');
    const [note, setNote] = useState('');
    const [k] = useState(newKey);
    const [busy, setBusy] = useState(false);
    const submit = async (e: FormEvent) => {
        e.preventDefault();
        setBusy(true);
        const r = await run(() => api.post(`/api/production/orders/${o.id}/progress`, { approved: approved || 0, rejected: rejected || 0, note, idempotencyKey: k }), 'Produção lançada');
        setBusy(false);
        if (r) onDone();
    };
    return (
        <Modal title="Lançar produção" subtitle={`As peças aprovadas entram no estoque de ${o.finishedLocation.name}`} onClose={onClose}
            footer={<><button className="abtn" onClick={onClose}>Cancelar</button><button className="abtn primary" form="prog-form" disabled={busy || !(Number(approved) > 0 || Number(rejected) > 0)}>{busy ? 'Lançando...' : 'Lançar'}</button></>}>
            <form id="prog-form" onSubmit={submit}>
                <div className="arow">
                    <Field label={`Aprovadas (${o.product.unitCode})`} htmlFor="ap"><input id="ap" className="ainput" inputMode="decimal" value={approved} onChange={e => setApproved(e.target.value)} /></Field>
                    <Field label="Rejeitadas" hint="voltam para refazer" htmlFor="rj"><input id="rj" className="ainput" inputMode="decimal" value={rejected} onChange={e => setRejected(e.target.value)} /></Field>
                </div>
                <Field label="Observação" htmlFor="nt"><input id="nt" className="ainput" value={note} onChange={e => setNote(e.target.value)} placeholder="Ex.: Lote 2, conferido por João" /></Field>
                {o.consumptionMode === 'NA_ENTREGA' && <p className="note">O material correspondente às peças aprovadas será baixado do estoque.</p>}
            </form>
        </Modal>
    );
};

const MaterialModal = ({ o, kind, onClose, onDone }: { o: OpDetail; kind: 'loss' | 'return'; onClose: () => void; onDone: () => void }) => {
    const { run } = useSession();
    const [materialId, setMaterialId] = useState(o.materials[0]?.material.id ?? 0);
    const [qty, setQty] = useState('');
    const [reason, setReason] = useState('');
    const [k] = useState(newKey);
    const [busy, setBusy] = useState(false);
    const m = o.materials.find(x => x.material.id === materialId);
    const submit = async (e: FormEvent) => {
        e.preventDefault();
        setBusy(true);
        const r = await run(() => api.post(`/api/production/orders/${o.id}/${kind === 'loss' ? 'material-loss' : 'material-return'}`, { materialId, quantity: qty, reason, idempotencyKey: k }), kind === 'loss' ? 'Perda registrada' : 'Devolução registrada');
        setBusy(false);
        if (r) onDone();
    };
    return (
        <Modal title={kind === 'loss' ? 'Perda de material' : 'Devolução de material'}
            subtitle={kind === 'loss' ? (o.consumptionMode === 'NO_ENVIO' ? 'O material já saiu do estoque no envio: a perda entra no custo real e no relatório.' : 'O material sai do estoque como perda.') : 'Material que voltou da produção sem uso entra de novo no estoque.'}
            onClose={onClose}
            footer={<><button className="abtn" onClick={onClose}>Cancelar</button><button className="abtn primary" form="mat-form" disabled={busy || !(Number(qty.replace(',', '.')) > 0) || reason.trim().length < 3}>{busy ? 'Registrando...' : 'Registrar'}</button></>}>
            <form id="mat-form" onSubmit={submit}>
                <div className="arow">
                    <Field label="Material" htmlFor="mm"><select id="mm" className="aselect" value={materialId} onChange={e => setMaterialId(Number(e.target.value))}>{o.materials.map(x => <option key={x.material.id} value={x.material.id}>{x.material.name}</option>)}</select></Field>
                    <Field label={`Quantidade${m ? ` (${m.material.unitCode})` : ''}`} hint={kind === 'return' && m ? `até ${fmtQty(m.outstanding)}` : undefined} htmlFor="mq"><input id="mq" className="ainput" inputMode="decimal" value={qty} onChange={e => setQty(e.target.value)} /></Field>
                </div>
                <Field label="Motivo *" htmlFor="mr"><input id="mr" className="ainput" value={reason} onChange={e => setReason(e.target.value)} placeholder={kind === 'loss' ? 'Ex.: Corte errado, defeito no tecido' : 'Ex.: Sobra de corte devolvida pela facção'} /></Field>
            </form>
        </Modal>
    );
};

const CancelModal = ({ o, onClose, onDone }: { o: OpDetail; onClose: () => void; onDone: () => void }) => {
    const { run } = useSession();
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const submit = async (e: FormEvent) => {
        e.preventDefault();
        setBusy(true);
        const r = await run(() => api.post(`/api/production/orders/${o.id}/cancel`, { reason }), 'Ordem cancelada');
        setBusy(false);
        if (r) onDone();
    };
    return (
        <Modal title="Cancelar ordem?" onClose={onClose}
            footer={<><button className="abtn" onClick={onClose}>Voltar</button><button className="abtn danger-solid" form="cancel-form" disabled={busy || reason.trim().length < 3}>{busy ? 'Cancelando...' : 'Cancelar ordem'}</button></>}>
            <form id="cancel-form" onSubmit={submit}>
                <p className="confirm-text">As reservas de material são liberadas.{o.materials.some(m => m.outstanding > 0) && ' Há material já enviado para a produção: depois registre a devolução ou a perda.'}{o.external && ' A OS no sistema de produção não é cancelada automaticamente: cancele-a lá, se for o caso.'}</p>
                <Field label="Motivo *" htmlFor="cr"><input id="cr" className="ainput" value={reason} onChange={e => setReason(e.target.value)} /></Field>
            </form>
        </Modal>
    );
};
