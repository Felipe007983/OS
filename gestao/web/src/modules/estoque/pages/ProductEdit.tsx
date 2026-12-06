import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowUp, Plus, Trash2, X, Upload, ExternalLink, ArrowLeftRight } from 'lucide-react';
import { api, ApiError, fmtDate, fmtMoney, fmtQty, KIND_LABELS, STATUS_LABEL, STATUS_PILL, type ArtConfig, type Category, type Location, type Product, type ProductKind, type Unit } from '../api';
import { Async, Confirm, Field, PageHead } from '../ui';
import { useFetch } from '../hooks';
import { useSession } from '../session';
import { ProductArt } from '@product-art/ProductArt';
import { MODELS } from '@product-art/models';
import { MovementModal } from './Movements';
import { BomEditor } from './Bom';

const MODEL_LABELS: Record<string, string> = {
    conjunto: 'Conjunto agrícola', macacao: 'Macacão', calca: 'Calça', blusa: 'Blusa', bone: 'Boné árabe / touca / balaclava',
    luva: 'Luva', perneira: 'Perneira', portaLima: 'Porta-lima', capacete: 'Capacete', respirador: 'Respirador', barraca: 'Barraca sanitária',
};

interface Form {
    sku: string; refCode: string; name: string; description: string; kind: ProductKind; categoryId: number | null; unitCode: string;
    cost: string; price: string; previousPrice: string; minStock: string; maxStock: string; defaultLocationId: number | null;
    barcode: string; active: boolean; siteVisible: boolean; badge: string; ca: string;
    photos: string[]; specs: { label: string; value: string }[]; art: ArtConfig | null;
    ncm: string; cest: string; origin: string;
}

const fromProduct = (p: Product): Form => ({
    sku: p.sku, refCode: p.refCode ?? '', name: p.name, description: p.description, kind: p.kind, categoryId: p.categoryId, unitCode: p.unitCode,
    cost: String(p.cost ?? 0), price: String(p.price ?? 0), previousPrice: p.previousPrice ? String(p.previousPrice) : '',
    minStock: String(p.minStock ?? 0), maxStock: p.maxStock === null ? '' : String(p.maxStock), defaultLocationId: p.defaultLocationId,
    barcode: p.barcode ?? '', active: p.active, siteVisible: p.siteVisible, badge: p.badge ?? '', ca: p.ca ?? '',
    photos: p.photos ?? [], specs: p.specs ?? [], art: p.art, ncm: p.ncm ?? '', cest: p.cest ?? '', origin: p.origin ?? '',
});

const EMPTY: Form = {
    sku: '', refCode: '', name: '', description: '', kind: 'ACABADO', categoryId: null, unitCode: 'UN', cost: '0', price: '0', previousPrice: '',
    minStock: '0', maxStock: '', defaultLocationId: null, barcode: '', active: true, siteVisible: false, badge: '', ca: '',
    photos: [], specs: [], art: null, ncm: '', cest: '', origin: '',
};

const toNum = (s: string) => Number(String(s).replace(',', '.'));

export const ProductEdit = () => {
    const { id } = useParams();
    const isNew = !id;
    const q = useFetch<Product>(isNew ? null : `/api/products/${id}`);
    if (isNew) return <Editor />;
    return <Async q={q}>{p => <Editor key={p.id} product={p} onReload={q.reload} />}</Async>;
};

type Tab = 'dados' | 'estoque' | 'ficha' | 'site' | 'fiscal';

const Editor = ({ product, onReload }: { product?: Product; onReload?: () => void }) => {
    const { can, run } = useSession();
    const nav = useNavigate();
    const editable = can('products.manage');
    const [f, setF] = useState<Form>(() => product ? fromProduct(product) : EMPTY);
    const [tab, setTab] = useState<Tab>('dados');
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [photoUrl, setPhotoUrl] = useState('');
    const [moving, setMoving] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const cats = useFetch<Category[]>('/api/catalog/categories');
    const units = useFetch<Unit[]>('/api/catalog/units');
    const locs = useFetch<Location[]>('/api/catalog/locations');

    const set = <K extends keyof Form>(k: K, v: Form[K]) => { setF(s => ({ ...s, [k]: v })); setErrors(e => ({ ...e, [k]: '' })); };
    const model = f.art?.art ? MODELS[f.art.art] : undefined;
    const activeParts = f.art?.artParts ?? model?.parts.map(x => x.id) ?? [];
    const setArt = (patch: Partial<ArtConfig>) => setF(s => ({ ...s, art: s.art ? { ...s.art, ...patch } : null }));

    const upload = async (e: ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files ?? []);
        e.target.value = '';
        setUploading(true);
        const urls: string[] = [];
        for (const file of files) { const r = await run(() => api.upload(file)); if (r) urls.push(r.url); }
        setUploading(false);
        if (urls.length) set('photos', [...f.photos, ...urls]);
    };

    const togglePart = (pid: string) => {
        if (!model) return;
        const next = activeParts.includes(pid) ? activeParts.filter(x => x !== pid) : [...activeParts, pid];
        const ordered = model.parts.map(x => x.id).filter(x => next.includes(x));
        setArt({ artParts: ordered.length === model.parts.length ? undefined : ordered });
    };

    const save = async (e?: FormEvent) => {
        e?.preventDefault();
        const body = {
            sku: f.sku, refCode: f.refCode || null, name: f.name, description: f.description, kind: f.kind, categoryId: f.categoryId, unitCode: f.unitCode,
            cost: toNum(f.cost), price: toNum(f.price), previousPrice: f.previousPrice ? toNum(f.previousPrice) : null,
            minStock: toNum(f.minStock), maxStock: f.maxStock === '' ? null : toNum(f.maxStock), defaultLocationId: f.defaultLocationId,
            barcode: f.barcode || null, active: f.active, siteVisible: f.siteVisible, badge: f.badge || null, ca: f.ca || null,
            photos: f.photos, specs: f.specs.filter(s => s.label.trim() && s.value.trim()), art: f.art,
            ncm: f.ncm || null, cest: f.cest || null, origin: f.origin || null,
        };
        setBusy(true);
        try {
            const r = isNewSave(product) ? await api.post<Product>('/api/products', body) : await api.put<Product>(`/api/products/${product!.id}`, body);
            await run(async () => r, product ? 'Alterações salvas' : 'Produto cadastrado');
            if (!product) nav(`/estoque/produtos/${r.id}`, { replace: true }); else onReload?.();
        } catch (x) {
            if (x instanceof ApiError && x.details && typeof x.details === 'object') {
                const d = x.details as Record<string, string[] | undefined>;
                setErrors(Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v?.[0] ?? ''])));
                const first = Object.keys(d)[0];
                setTab(['ncm', 'cest', 'origin'].includes(first) ? 'fiscal' : ['minStock', 'maxStock', 'defaultLocationId'].includes(first) ? 'estoque' : ['photos', 'specs', 'badge', 'ca', 'art'].includes(first) ? 'site' : 'dados');
            }
            await run(() => Promise.reject(x));
        } finally { setBusy(false); }
    };

    const remove = async () => {
        const r = await run(() => api.del(`/api/products/${product!.id}`), 'Produto excluído');
        setDeleting(false);
        if (r) nav('/estoque/produtos');
    };

    const unit = units.data?.find(u => u.code === f.unitCode);

    return (
        <form onSubmit={save}>
            <Link to="/estoque/produtos" className="back"><ArrowLeft size={15} /> Produtos</Link>
            <PageHead
                title={product ? product.name : 'Novo produto'}
                subtitle={product ? <>{product.sku} · <span className={`pill ${STATUS_PILL[product.stock.status]}`}>{STATUS_LABEL[product.stock.status]}</span> · saldo {fmtQty(product.stock.quantity, product.unitCode)}</> : 'Preencha os dados principais. O saldo entra depois, por movimentação.'}
                actions={<>
                    {product?.siteVisible && <a href={`/produtos/${product.id}`} target="_blank" rel="noreferrer" className="abtn"><ExternalLink size={15} /> Ver no site</a>}
                    {product && can('stock.move') && <button type="button" className="abtn" onClick={() => setMoving(true)}><ArrowLeftRight size={15} /> Movimentar</button>}
                    {editable && <button className="abtn primary" disabled={busy}>{busy ? 'Salvando...' : 'Salvar'}</button>}
                </>}
            />

            <div className="tabs" role="tablist">
                {([['dados', 'Dados'], ['estoque', 'Estoque'], ...(product && can('production.view') ? [['ficha', 'Ficha técnica']] : []), ['site', 'Site'], ['fiscal', 'Fiscal']] as [Tab, string][]).map(([k, l]) => (
                    <button type="button" key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
                ))}
            </div>

            {tab === 'ficha' && product && <BomEditor product={product} />}

            <fieldset disabled={!editable} className="plain">
                {tab === 'dados' && (
                    <div className="edit-grid">
                        <section className="card card-pad">
                            <div className="arow">
                                <Field label="SKU (código interno) *" htmlFor="sku" error={errors.sku}><input id="sku" className="ainput mono" value={f.sku} onChange={e => set('sku', e.target.value.toUpperCase())} placeholder="Ex.: ALS-0026" required /></Field>
                                <Field label="Código de referência" hint="aparece no site" htmlFor="ref"><input id="ref" className="ainput" value={f.refCode} onChange={e => set('refCode', e.target.value)} /></Field>
                                <Field label="Código de barras" htmlFor="ean" error={errors.barcode}><input id="ean" className="ainput mono" value={f.barcode} onChange={e => set('barcode', e.target.value)} inputMode="numeric" /></Field>
                            </div>
                            <Field label="Nome *" htmlFor="nm" error={errors.name}><input id="nm" className="ainput" value={f.name} onChange={e => set('name', e.target.value)} required /></Field>
                            <div className="arow">
                                <Field label="Tipo" htmlFor="kind"><select id="kind" className="aselect" value={f.kind} onChange={e => set('kind', e.target.value as ProductKind)}>{Object.entries(KIND_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
                                <Field label="Categoria" htmlFor="cat"><select id="cat" className="aselect" value={f.categoryId ?? ''} onChange={e => set('categoryId', e.target.value ? Number(e.target.value) : null)}><option value="">Sem categoria</option>{cats.data?.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field>
                                <Field label="Unidade de medida" htmlFor="un" error={errors.unitCode}><select id="un" className="aselect" value={f.unitCode} onChange={e => set('unitCode', e.target.value)}>{units.data?.map(u => <option key={u.code} value={u.code}>{u.code} · {u.name}</option>)}</select></Field>
                            </div>
                            <Field label="Descrição" htmlFor="desc"><textarea id="desc" className="atext" rows={4} value={f.description} onChange={e => set('description', e.target.value)} /></Field>
                            <div className="arow">
                                <Field label="Custo (R$)" hint="aquisição ou fabricação" htmlFor="cost" error={errors.cost}><input id="cost" className="ainput" inputMode="decimal" value={f.cost} onChange={e => set('cost', e.target.value)} /></Field>
                                <Field label="Preço de venda (R$)" hint="0 = sob consulta" htmlFor="price" error={errors.price}><input id="price" className="ainput" inputMode="decimal" value={f.price} onChange={e => set('price', e.target.value)} /></Field>
                                <Field label="Preço anterior" hint="riscado no site" htmlFor="pp"><input id="pp" className="ainput" inputMode="decimal" value={f.previousPrice} onChange={e => set('previousPrice', e.target.value)} /></Field>
                            </div>
                            <label className="check"><input type="checkbox" checked={f.active} onChange={e => set('active', e.target.checked)} /> Produto ativo</label>
                        </section>
                        <aside className="edit-side">
                            <div className="card card-pad">
                                <h2>Resumo</h2>
                                <dl className="kv">
                                    <dt>Saldo total</dt><dd>{fmtQty(product?.stock.quantity ?? 0, f.unitCode)}</dd>
                                    <dt>Reservado</dt><dd>{fmtQty(product?.stock.reserved ?? 0)}</dd>
                                    <dt>Valor em estoque</dt><dd>{fmtMoney((product?.stock.quantity ?? 0) * toNum(f.cost))}</dd>
                                    <dt>Margem</dt><dd>{toNum(f.price) > 0 && toNum(f.cost) > 0 ? `${(((toNum(f.price) - toNum(f.cost)) / toNum(f.price)) * 100).toFixed(1)}%` : '—'}</dd>
                                </dl>
                            </div>
                        </aside>
                    </div>
                )}

                {tab === 'estoque' && (
                    <div className="edit-grid">
                        <section className="card card-pad">
                            <div className="arow">
                                <Field label={`Estoque mínimo (${f.unitCode})`} hint="gera alerta de reposição" htmlFor="min" error={errors.minStock}><input id="min" className="ainput" inputMode="decimal" value={f.minStock} onChange={e => set('minStock', e.target.value)} /></Field>
                                <Field label={`Estoque máximo (${f.unitCode})`} hint="opcional; alerta de excesso" htmlFor="max" error={errors.maxStock}><input id="max" className="ainput" inputMode="decimal" value={f.maxStock} onChange={e => set('maxStock', e.target.value)} /></Field>
                                <Field label="Local padrão" hint="localização física" htmlFor="loc"><select id="loc" className="aselect" value={f.defaultLocationId ?? ''} onChange={e => set('defaultLocationId', e.target.value ? Number(e.target.value) : null)}><option value="">Nenhum</option>{locs.data?.filter(l => l.active).map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
                            </div>
                            <p className="note">O saldo não é editado aqui. Toda mudança de quantidade é feita por movimentação (entrada, saída, perda, transferência, inventário) e fica registrada com usuário, data e motivo.{unit && !unit.fractional && ` A unidade ${unit.code} só aceita quantidades inteiras.`}</p>
                        </section>
                        <aside className="edit-side">
                            <div className="card">
                                <div className="card-head"><h2>Saldo por local</h2>{product && <Link to={`/estoque/movimentacoes?produto=${product.id}`} className="abtn sm">Histórico</Link>}</div>
                                {!product?.balances?.length ? <div className="empty-row">Sem saldo registrado.</div> : (
                                    <table className="tbl"><tbody>{product.balances.map(b => (
                                        <tr key={b.location.id}><td>{b.location.name}</td><td className="num"><b>{fmtQty(b.quantity)}</b>{b.reserved > 0 && <small>{fmtQty(b.reserved)} reservado</small>}</td></tr>
                                    ))}</tbody></table>
                                )}
                            </div>
                            {product && can('suppliers.view') && <ProductSuppliers productId={product.id} unit={f.unitCode} />}
                        </aside>
                    </div>
                )}

                {tab === 'site' && (
                    <div className="edit-grid">
                        <div style={{ display: 'grid', gap: 16 }}>
                            <section className="card card-pad">
                                <label className="check" style={{ marginBottom: 14 }}><input type="checkbox" checked={f.siteVisible} onChange={e => set('siteVisible', e.target.checked)} /> Mostrar este produto no site</label>
                                <div className="arow">
                                    <Field label="Nº do CA" htmlFor="ca"><input id="ca" className="ainput" value={f.ca} onChange={e => set('ca', e.target.value)} placeholder="Ex.: 34.289" /></Field>
                                    <Field label="Selo" hint="opcional" htmlFor="badge"><input id="badge" className="ainput" value={f.badge} onChange={e => set('badge', e.target.value)} placeholder="Ex.: Pronta entrega" /></Field>
                                </div>
                            </section>
                            <section className="card card-pad">
                                <h2>Fotos</h2>
                                <div className="photos">
                                    {f.photos.map((url, i) => (
                                        <div key={url + i} className="photo">
                                            <img src={url} alt="" />
                                            {i === 0 && <span className="first">Principal</span>}
                                            <div className="bar">
                                                <button type="button" title="Mover para a frente" disabled={i === 0} onClick={() => { const a = [...f.photos];[a[i - 1], a[i]] = [a[i], a[i - 1]]; set('photos', a); }}><ArrowUp size={13} /></button>
                                                <button type="button" title="Remover" onClick={() => set('photos', f.photos.filter((_, j) => j !== i))}><X size={13} /></button>
                                            </div>
                                        </div>
                                    ))}
                                    <label className="upload-tile">
                                        <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={upload} />
                                        <span><Upload size={18} /><br />{uploading ? 'Enviando...' : 'Enviar fotos'}</span>
                                    </label>
                                </div>
                                <div className="toolbar" style={{ marginTop: 12 }}>
                                    <input className="ainput" style={{ flex: 1 }} placeholder="Ou cole o endereço de uma imagem (https://...)" value={photoUrl} onChange={e => setPhotoUrl(e.target.value)} />
                                    <button type="button" className="abtn" disabled={!/^https:\/\//.test(photoUrl.trim())} onClick={() => { set('photos', [...f.photos, photoUrl.trim()]); setPhotoUrl(''); }}><Plus size={15} /> Adicionar</button>
                                </div>
                            </section>
                            <section className="card card-pad">
                                <h2>Especificações</h2>
                                {f.specs.map((s, i) => (
                                    <div key={i} className="spec-row">
                                        <input className="ainput" placeholder="Ex.: Tamanhos" value={s.label} onChange={e => set('specs', f.specs.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                                        <input className="ainput" placeholder="Ex.: P, M, G, GG" value={s.value} onChange={e => set('specs', f.specs.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                                        <button type="button" className="abtn icon danger" title="Remover" onClick={() => set('specs', f.specs.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
                                    </div>
                                ))}
                                <button type="button" className="abtn sm" onClick={() => set('specs', [...f.specs, { label: '', value: '' }])}><Plus size={14} /> Adicionar linha</button>
                            </section>
                            <section className="card card-pad">
                                <h2>Ilustração e visualização por peças</h2>
                                <div className="arow">
                                    <Field label="Modelo" htmlFor="art">
                                        <select id="art" className="aselect" value={f.art?.art ?? ''} onChange={e => set('art', e.target.value ? { art: e.target.value, color: f.art?.color ?? '#2347C4' } : null)}>
                                            <option value="">Sem ilustração (usar a primeira foto)</option>
                                            {Object.keys(MODELS).map(k => <option key={k} value={k}>{MODEL_LABELS[k] ?? k}</option>)}
                                        </select>
                                    </Field>
                                    {model && <Field label="Cor principal" htmlFor="color"><input id="color" type="color" className="ainput color" value={f.art?.color ?? '#2347C4'} onChange={e => setArt({ color: e.target.value })} /></Field>}
                                    {model && f.art?.art === 'luva' && <Field label="Cor do punho" htmlFor="acc"><input id="acc" type="color" className="ainput color" value={f.art?.artOpts?.accent ?? '#2B4FA8'} onChange={e => setArt({ artOpts: { ...f.art?.artOpts, accent: e.target.value } })} /></Field>}
                                </div>
                                {model && <>
                                    <Field label="Peças que este produto tem">
                                        <div className="parts-list">{model.parts.map(x => <label key={x.id} className="check"><input type="checkbox" checked={activeParts.includes(x.id)} onChange={() => togglePart(x.id)} /> {x.label}</label>)}</div>
                                    </Field>
                                    {f.art?.art === 'conjunto' && <label className="check"><input type="checkbox" checked={!!f.art.artOpts?.light} onChange={e => setArt({ artOpts: { ...f.art?.artOpts, light: e.target.checked } })} /> Avental branco</label>}
                                    {f.art?.art === 'macacao' && <label className="check"><input type="checkbox" checked={!!f.art.artOpts?.mesh} onChange={e => setArt({ artOpts: { ...f.art?.artOpts, mesh: e.target.checked } })} /> Chapéu com tela (apicultor)</label>}
                                    {f.art?.art === 'bone' && <label className="check"><input type="checkbox" checked={!!f.art.artOpts?.slot} onChange={e => setArt({ artOpts: { ...f.art?.artOpts, slot: e.target.checked } })} /> Abertura só para os olhos (balaclava)</label>}
                                    <details className="adv">
                                        <summary>Textos das peças (opcional)</summary>
                                        {model.parts.filter(x => activeParts.includes(x.id)).map(x => (
                                            <Field key={x.id} label={x.label}><textarea className="atext" style={{ minHeight: 60 }} placeholder={x.desc} value={f.art?.partNotes?.[x.id] ?? ''} onChange={e => setArt({ partNotes: { ...f.art?.partNotes, [x.id]: e.target.value } })} /></Field>
                                        ))}
                                    </details>
                                </>}
                            </section>
                        </div>
                        <aside className="edit-side">
                            <div className="card card-pad">
                                <h2>Prévia no site</h2>
                                <div className="preview-art">
                                    {model ? <ProductArt product={{ art: f.art!.art, color: f.art!.color, artOpts: f.art!.artOpts, artParts: f.art!.artParts, name: f.name }} /> : f.photos[0] ? <img src={f.photos[0]} alt="" /> : <span className="muted-sm">Sem imagem</span>}
                                </div>
                                <p style={{ marginTop: 12, fontWeight: 600 }}>{f.name || 'Nome do produto'}</p>
                                <p className="muted-sm">{[f.ca && `CA ${f.ca}`, toNum(f.price) > 0 ? fmtMoney(toNum(f.price)) : 'Sob consulta'].filter(Boolean).join(' · ')}</p>
                            </div>
                        </aside>
                    </div>
                )}

                {tab === 'fiscal' && (
                    <section className="card card-pad" style={{ maxWidth: 760 }}>
                        <p className="note" style={{ marginTop: 0 }}>Dados usados futuramente na emissão de notas fiscais. Confirme os códigos com a contabilidade antes de preencher.</p>
                        <div className="arow">
                            <Field label="NCM" hint="8 dígitos" htmlFor="ncm" error={errors.ncm}><input id="ncm" className="ainput mono" inputMode="numeric" maxLength={8} value={f.ncm} onChange={e => set('ncm', e.target.value.replace(/\D/g, ''))} /></Field>
                            <Field label="CEST" hint="7 dígitos, se houver" htmlFor="cest" error={errors.cest}><input id="cest" className="ainput mono" inputMode="numeric" maxLength={7} value={f.cest} onChange={e => set('cest', e.target.value.replace(/\D/g, ''))} /></Field>
                            <Field label="Origem da mercadoria" htmlFor="orig" error={errors.origin}>
                                <select id="orig" className="aselect" value={f.origin} onChange={e => set('origin', e.target.value)}>
                                    <option value="">Não informada</option>
                                    <option value="0">0 · Nacional</option>
                                    <option value="1">1 · Estrangeira, importação direta</option>
                                    <option value="2">2 · Estrangeira, adquirida no mercado interno</option>
                                    <option value="3">3 · Nacional, conteúdo de importação &gt; 40% e ≤ 70%</option>
                                    <option value="4">4 · Nacional, processos produtivos básicos</option>
                                    <option value="5">5 · Nacional, conteúdo de importação ≤ 40%</option>
                                    <option value="6">6 · Estrangeira, importação direta, sem similar nacional</option>
                                    <option value="7">7 · Estrangeira, mercado interno, sem similar nacional</option>
                                    <option value="8">8 · Nacional, conteúdo de importação &gt; 70%</option>
                                </select>
                            </Field>
                        </div>
                    </section>
                )}
            </fieldset>

            {product && editable && (
                <div className="danger-zone">
                    <div><b>Excluir produto</b><span>Só é possível para produtos sem nenhuma movimentação. Para os demais, desmarque "Produto ativo".</span></div>
                    <button type="button" className="abtn danger" onClick={() => setDeleting(true)}><Trash2 size={15} /> Excluir</button>
                </div>
            )}

            {moving && product && <MovementModal initialProduct={product} onClose={() => setMoving(false)} onDone={() => { setMoving(false); onReload?.(); }} />}
            {deleting && <Confirm title="Excluir produto?" danger confirmLabel="Excluir" text={<>O produto <b>{product?.name}</b> será removido. Esta ação não pode ser desfeita.</>} onConfirm={remove} onClose={() => setDeleting(false)} />}
        </form>
    );
};

const isNewSave = (p?: Product) => !p;

interface ProductSupplierLink { supplier: { id: number; legalName: string; tradeName: string; active: boolean; phone: string }; supplierSku: string; lastPrice: number | null; lastPurchaseAt: string | null; leadTimeDays: number | null; preferred: boolean }

/** Fornecedores do produto, com último preço e prazo (alimentado pelas entradas com fornecedor). */
const ProductSuppliers = ({ productId, unit }: { productId: number; unit: string }) => {
    const q = useFetch<ProductSupplierLink[]>(`/api/suppliers/by-product/${productId}`);
    return (
        <div className="card">
            <div className="card-head"><h2>Fornecedores</h2></div>
            {!q.data?.length ? <div className="empty-row">{q.loading ? 'Carregando...' : 'Nenhum fornecedor vinculado.'}</div> : (
                <table className="tbl"><tbody>{q.data.map(l => (
                    <tr key={l.supplier.id} className={l.supplier.active ? '' : 'inactive'}>
                        <td><Link to={`/estoque/fornecedores/${l.supplier.id}`} className="name">{l.supplier.tradeName || l.supplier.legalName}</Link>
                            <small>{[l.preferred && 'preferencial', l.leadTimeDays !== null && `prazo ${l.leadTimeDays} dia(s)`, l.lastPurchaseAt && `última compra ${fmtDate(l.lastPurchaseAt)}`].filter(Boolean).join(' · ') || '—'}</small></td>
                        <td className="num nowrap">{l.lastPrice !== null ? `${fmtMoney(l.lastPrice)}/${unit}` : '—'}</td>
                    </tr>
                ))}</tbody></table>
            )}
        </div>
    );
};
