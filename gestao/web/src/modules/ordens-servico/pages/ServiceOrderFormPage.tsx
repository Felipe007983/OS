import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Plus, Trash2, ArrowLeft, Save, Info, Lock, Hash, ShieldCheck } from 'lucide-react';
import api from '../../../lib/api';
import { PageHeader } from '../../../components/PageHeader';
import { Alert, Field, LoadingState } from '../../../components/ui';
import { useToast } from '../../../context/ToastContext';
import { formatCurrency, formatOrderNumber, getErrorMessage, toApiDate, toInputDate } from '../../../lib/utils';
import type { Product, ServiceOrderDetail, ThirdParty } from '../../../types';

interface OrderItem {
  productId: string;
  productName: string;
  description: string;
  quantityRequested: number;
  unitPrice: number;
}

const emptyItem = (): OrderItem => ({ productId: '', productName: '', description: '', quantityRequested: 1, unitPrice: 0 });

export function ServiceOrderFormPage() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const toast = useToast();

  const [thirdParties, setThirdParties] = useState<ThirdParty[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [thirdPartyId, setThirdPartyId] = useState('');
  const [pricingModel, setPricingModel] = useState<'UNIT_PRICE' | 'FIXED_PRICE'>('UNIT_PRICE');
  const [fixedPriceAmount, setFixedPriceAmount] = useState(0);
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [orderNumber, setOrderNumber] = useState<number | ''>('');
  const [requiresAcceptance, setRequiresAcceptance] = useState(false);
  const [items, setItems] = useState<OrderItem[]>([emptyItem()]);
  const [existing, setExisting] = useState<ServiceOrderDetail | null>(null);
  const [loading, setLoading] = useState(isEdit);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get('/third-parties').then((res) => setThirdParties(res.data)).catch(() => {});
    api.get('/products').then((res) => setProducts(res.data.filter((p: Product) => p.active))).catch(() => {});

    if (!isEdit) {
      const d = new Date();
      d.setDate(d.getDate() + 15);
      setDueDate(toInputDate(d));
      api.get('/service-orders/next-number').then((res) => setOrderNumber(res.data.orderNumber)).catch(() => {});
      return;
    }

    api.get(`/service-orders/${id}`)
      .then((res) => {
        const os: ServiceOrderDetail = res.data;
        setExisting(os);
        setThirdPartyId(os.thirdParty.id);
        setPricingModel(os.pricingModel as 'UNIT_PRICE' | 'FIXED_PRICE');
        setFixedPriceAmount(os.fixedPriceAmount || 0);
        setDueDate(toInputDate(os.dueDate));
        setNotes(os.notes || '');
        setOrderNumber(os.orderNumber);
        setRequiresAcceptance(os.requiresAcceptance);
        setItems(os.items.map((it) => ({
          productId: it.productId || '',
          productName: it.productName,
          description: it.description || '',
          quantityRequested: it.quantityRequested,
          unitPrice: it.unitPrice,
        })));
      })
      .catch((err) => setError(getErrorMessage(err, 'Erro ao carregar OS')))
      .finally(() => setLoading(false));
  }, [id, isEdit]);

  const itemsLocked = Boolean(existing && (existing.deliveries.length > 0 || existing.items.some((it) => it.quantityProduced > 0)));
  const wasAccepted = Boolean(existing && existing.requiresAcceptance && ['ACEITA', 'EM_PRODUCAO', 'PARCIALMENTE_ENTREGUE', 'CONFERENCIA'].includes(existing.status));
  const blocked = Boolean(existing && ['FINALIZADA', 'CANCELADA'].includes(existing.status));

  const updateItem = (idx: number, field: keyof OrderItem, value: string | number) => {
    setItems((prev) => {
      const updated = [...prev];
      updated[idx] = { ...updated[idx], [field]: value };
      if (field === 'productId') {
        const product = products.find((p) => p.id === value);
        if (product) {
          updated[idx].productName = product.name;
          updated[idx].unitPrice = product.defaultUnitPrice;
          updated[idx].description = updated[idx].description || product.description || '';
        }
      }
      return updated;
    });
  };

  const totalPieces = items.reduce((s, it) => s + (it.quantityRequested || 0), 0);
  const computedAmount = items.reduce((s, it) => s + (it.quantityRequested || 0) * (it.unitPrice || 0), 0);
  const totalAmount = pricingModel === 'FIXED_PRICE' ? fixedPriceAmount : computedAmount;
  const activeThirdParties = thirdParties.filter((tp) => tp.status === 'ATIVO' || tp.id === thirdPartyId);

  const validate = () => {
    if (!thirdPartyId) return 'Selecione a costureira';
    if (!isEdit && orderNumber !== '' && orderNumber < 1) return 'Número da OS inválido';
    if (!dueDate) return 'Informe o prazo de entrega';
    if (items.some((it) => !it.productName.trim())) return 'Todos os itens precisam de nome';
    if (items.some((it) => !it.quantityRequested || it.quantityRequested < 1)) return 'Quantidade mínima por item é 1';
    if (pricingModel === 'FIXED_PRICE' && fixedPriceAmount <= 0) return 'Informe o valor fechado da OS';
    return '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = validate();
    if (v) { setError(v); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    setError('');
    setSaving(true);

    const payloadItems = items.map((it) => ({
      productId: it.productId || null,
      productName: it.productName.trim(),
      description: it.description || null,
      quantityRequested: it.quantityRequested,
      unitPrice: it.unitPrice,
    }));

    try {
      if (isEdit && existing) {
        await api.put(`/service-orders/${existing.id}`, {
          pricingModel,
          fixedPriceAmount: pricingModel === 'FIXED_PRICE' ? fixedPriceAmount : null,
          dueDate: toApiDate(dueDate),
          notes,
          ...(itemsLocked ? {} : { items: payloadItems }),
        });
        toast.success(wasAccepted ? 'OS atualizada — será necessário novo aceite da costureira' : 'OS atualizada');
        navigate(`/ordens-servico/ordens/${existing.id}`);
      } else {
        const res = await api.post('/service-orders', {
          thirdPartyId,
          orderNumber: orderNumber === '' ? undefined : orderNumber,
          requiresAcceptance,
          pricingModel,
          fixedPriceAmount: pricingModel === 'FIXED_PRICE' ? fixedPriceAmount : null,
          dueDate: toApiDate(dueDate),
          notes,
          items: payloadItems,
        });
        toast.success(requiresAcceptance
          ? `OS ${formatOrderNumber(res.data.orderNumber)} criada! Envie o link de aceite para a costureira.`
          : `OS ${formatOrderNumber(res.data.orderNumber)} criada e liberada para produção!`);
        navigate(`/ordens-servico/ordens/${res.data.id}`);
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Erro ao salvar OS'));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingState />;

  const backTo = isEdit ? `/ordens-servico/ordens/${id}` : '/ordens-servico/ordens';

  return (
    <div className="page-container max-w-5xl">
      <Link to={backTo} className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
        <ArrowLeft className="h-4 w-4" /> Voltar
      </Link>

      <PageHeader
        title={isEdit && existing ? `Editar OS ${formatOrderNumber(existing.orderNumber)}` : 'Nova Ordem de Serviço'}
        subtitle={isEdit ? 'Altere prazo, valores ou itens da OS' : 'Preencha os dados do prestador, itens e prazo'}
      />

      {error && <Alert className="mb-4" onClose={() => setError('')}>{error}</Alert>}
      {blocked && <Alert type="warning" className="mb-4">Esta OS está finalizada ou cancelada e não pode ser alterada.</Alert>}
      {wasAccepted && !blocked && (
        <Alert type="warning" className="mb-4">
          Esta OS já foi aceita. Ao salvar, será criada a <strong>versão {(existing?.version || 1) + 1}</strong> e a costureira precisará aceitar novamente.
        </Alert>
      )}

      <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          <div className="card">
            <h3 className="mb-4 font-semibold text-slate-900">Dados gerais</h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Número da OS" hint={isEdit ? 'O número não pode ser alterado' : 'Sequencial automático — pode ser alterado'}>
                <div className="relative">
                  <Hash className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="number"
                    min="1"
                    value={orderNumber}
                    onChange={(e) => setOrderNumber(e.target.value === '' ? '' : parseInt(e.target.value) || 0)}
                    className="input-field pl-9 font-semibold"
                    disabled={isEdit}
                  />
                </div>
              </Field>
              <div className="hidden sm:block" />
              <Field label="Costureira / prestador" required className="sm:col-span-2">
                <select value={thirdPartyId} onChange={(e) => setThirdPartyId(e.target.value)} className="input-field" required disabled={isEdit}>
                  <option value="">Selecione...</option>
                  {activeThirdParties.map((tp) => <option key={tp.id} value={tp.id}>{tp.name}{tp.city ? ` — ${tp.city}` : ''}</option>)}
                </select>
              </Field>
              <Field label="Prazo de entrega" required>
                <input type="date" value={dueDate} min={isEdit ? undefined : toInputDate(new Date())} onChange={(e) => setDueDate(e.target.value)} className="input-field" required />
              </Field>
              <Field label="Modelo de precificação">
                <select value={pricingModel} onChange={(e) => setPricingModel(e.target.value as 'UNIT_PRICE' | 'FIXED_PRICE')} className="input-field">
                  <option value="UNIT_PRICE">Preço por peça</option>
                  <option value="FIXED_PRICE">Preço fechado</option>
                </select>
              </Field>
              {pricingModel === 'FIXED_PRICE' && (
                <Field label="Valor fechado (R$)" required hint="Valor total combinado, independente do preço por peça">
                  <input type="number" step="0.01" min="0" value={fixedPriceAmount} onChange={(e) => setFixedPriceAmount(parseFloat(e.target.value) || 0)} className="input-field" />
                </Field>
              )}
              <div className="sm:col-span-2">
                <label className={`flex items-start gap-3 rounded-xl border p-4 transition ${requiresAcceptance ? 'border-brand-300 bg-brand-50/60' : 'border-slate-200'} ${isEdit ? 'opacity-70' : 'cursor-pointer'}`}>
                  <input
                    type="checkbox"
                    checked={requiresAcceptance}
                    onChange={(e) => setRequiresAcceptance(e.target.checked)}
                    disabled={isEdit}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600"
                  />
                  <span>
                    <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-800"><ShieldCheck className="h-4 w-4 text-brand-500" /> Exigir aceite da costureira</span>
                    <span className="mt-0.5 block text-xs text-slate-500">
                      {requiresAcceptance
                        ? 'A OS fica em rascunho até você enviar o link e a costureira aceitar.'
                        : 'Sem aceite: a OS já é criada liberada para produção.'}
                    </span>
                  </span>
                </label>
              </div>
              <Field label="Observações" className="sm:col-span-2">
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="input-field" rows={2} placeholder="Instruções de acabamento, cuidados, etc." />
              </Field>
            </div>
          </div>

          <div className="card">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h3 className="font-semibold text-slate-900">Itens da OS</h3>
              {!itemsLocked && (
                <button type="button" onClick={() => setItems([...items, emptyItem()])} className="btn-secondary btn-sm"><Plus className="h-3.5 w-3.5" /> Adicionar item</button>
              )}
            </div>

            {itemsLocked && (
              <Alert type="info" className="mb-4"><Lock className="mr-1 inline h-3.5 w-3.5" />A OS já possui produção ou entregas; os itens não podem mais ser alterados.</Alert>
            )}

            <div className="space-y-3">
              {items.map((item, idx) => (
                <fieldset key={idx} disabled={itemsLocked} className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wide text-slate-400">Item {idx + 1}</span>
                    {items.length > 1 && !itemsLocked && (
                      <button type="button" onClick={() => setItems(items.filter((_, i) => i !== idx))} className="icon-btn h-8 w-8 hover:bg-red-50 hover:text-red-600" aria-label="Remover item">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                    <Field label="Produto do catálogo" className="sm:col-span-6">
                      <select value={item.productId} onChange={(e) => updateItem(idx, 'productId', e.target.value)} className="input-field">
                        <option value="">Item manual</option>
                        {products.map((p) => <option key={p.id} value={p.id}>{p.name} — {formatCurrency(p.defaultUnitPrice)}</option>)}
                      </select>
                    </Field>
                    <Field label="Nome" required className="sm:col-span-6">
                      <input value={item.productName} onChange={(e) => updateItem(idx, 'productName', e.target.value)} className="input-field" required placeholder="Ex.: Camiseta gola V" />
                    </Field>
                    <Field label="Descrição" className="sm:col-span-6">
                      <input value={item.description} onChange={(e) => updateItem(idx, 'description', e.target.value)} className="input-field" placeholder="Tamanhos, cores..." />
                    </Field>
                    <Field label="Quantidade" required className="sm:col-span-3">
                      <input type="number" min="1" value={item.quantityRequested || ''} onChange={(e) => updateItem(idx, 'quantityRequested', parseInt(e.target.value) || 0)} className="input-field" required />
                    </Field>
                    <Field label="R$/peça" className="sm:col-span-3">
                      <input type="number" step="0.01" min="0" value={item.unitPrice} onChange={(e) => updateItem(idx, 'unitPrice', parseFloat(e.target.value) || 0)} className="input-field" />
                    </Field>
                  </div>
                  <p className="mt-3 text-right text-xs text-slate-500">
                    Subtotal: <strong className="text-slate-800">{formatCurrency((item.quantityRequested || 0) * item.unitPrice)}</strong>
                  </p>
                </fieldset>
              ))}
            </div>
          </div>
        </div>

        <div className="lg:col-span-1">
          <div className="card space-y-4 lg:sticky lg:top-24">
            <h3 className="font-semibold text-slate-900">Resumo</h3>
            <dl className="space-y-2 text-sm">
              {orderNumber !== '' && <div className="flex justify-between"><dt className="text-slate-500">Número</dt><dd className="font-semibold">{formatOrderNumber(Number(orderNumber))}</dd></div>}
              <div className="flex justify-between"><dt className="text-slate-500">Itens</dt><dd className="font-semibold">{items.length}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Total de peças</dt><dd className="font-semibold">{totalPieces}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Soma dos itens</dt><dd className="font-semibold">{formatCurrency(computedAmount)}</dd></div>
            </dl>
            <div className="rounded-xl bg-brand-50 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">Valor da OS</p>
              <p className="mt-1 text-2xl font-bold text-brand-800">{formatCurrency(totalAmount)}</p>
              {pricingModel === 'FIXED_PRICE' && <p className="mt-0.5 text-xs text-brand-500">Preço fechado</p>}
            </div>
            {!isEdit && (
              <p className="flex gap-2 text-xs text-slate-400">
                <Info className="h-4 w-4 shrink-0" />
                {requiresAcceptance
                  ? 'A OS será criada como rascunho. Depois envie o link de aceite pela tela da OS.'
                  : 'A OS será criada já liberada para produção.'}
              </p>
            )}
            <button type="submit" disabled={saving || blocked} className="btn-primary w-full">
              <Save className="h-4 w-4" />
              {saving ? 'Salvando...' : isEdit ? 'Salvar alterações' : 'Criar ordem de serviço'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
