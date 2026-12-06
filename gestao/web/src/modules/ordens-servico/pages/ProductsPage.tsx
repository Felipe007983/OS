import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Search, Package, Pencil, ImagePlus, FileUp, FileText, Trash2, Wand2 } from 'lucide-react';
import api from '../../../lib/api';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../context/ToastContext';
import { PageHeader } from '../../../components/PageHeader';
import { Modal } from '../../../components/Modal';
import { ProductThumb, TechSheetLinks, useOpenAttachment } from '../../../components/ProductMedia';
import { ActiveBadge, Alert, EmptyState, Field, LoadingState } from '../../../components/ui';
import { useDebounce } from '../../../lib/hooks';
import { attachmentUrl, compressImage, formatFileSize, invalidateBlob, MAX_UPLOAD_BYTES } from '../../../lib/files';
import { formatCurrency, getErrorMessage } from '../../../lib/utils';
import type { Product, ProductAttachment } from '../../../types';

const emptyForm = { name: '', sku: '', category: '', description: '', defaultUnitPrice: 0, active: true };

export function ProductsPage() {
  const { isAdmin } = useAuth();
  const toast = useToast();
  const openAttachment = useOpenAttachment();
  const [list, setList] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [skuSuggestion, setSkuSuggestion] = useState('');
  const [processingImage, setProcessingImage] = useState(false);

  // Anexos: existentes (edição), novos a enviar e removidos
  const [existing, setExisting] = useState<ProductAttachment[]>([]);
  const [toDelete, setToDelete] = useState<string[]>([]);
  const [newImage, setNewImage] = useState<File | null>(null);
  const [newImagePreview, setNewImagePreview] = useState<string | null>(null);
  const [newPdfs, setNewPdfs] = useState<File[]>([]);
  const imageInput = useRef<HTMLInputElement>(null);
  const pdfInput = useRef<HTMLInputElement>(null);

  const debouncedName = useDebounce(form.name, 400);
  const debouncedCategory = useDebounce(form.category, 400);

  const load = () => {
    setLoading(true);
    api.get('/products')
      .then((res) => setList(res.data))
      .catch((err) => setLoadError(getErrorMessage(err, 'Erro ao carregar produtos')))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  // Sugestão de SKU automático enquanto o usuário digita (somente novo produto)
  useEffect(() => {
    if (!modalOpen || editing || debouncedName.trim().length < 2) { setSkuSuggestion(''); return; }
    api.get('/products/next-sku', { params: { name: debouncedName, category: debouncedCategory } })
      .then((res) => setSkuSuggestion(res.data.sku))
      .catch(() => setSkuSuggestion(''));
  }, [debouncedName, debouncedCategory, modalOpen, editing]);

  useEffect(() => () => { if (newImagePreview) URL.revokeObjectURL(newImagePreview); }, [newImagePreview]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return list.filter((p) =>
      (showInactive || p.active) &&
      (!term || [p.name, p.sku, p.category].some((v) => v?.toLowerCase().includes(term)))
    );
  }, [list, search, showInactive]);

  const resetFiles = (atts: ProductAttachment[] = []) => {
    setExisting(atts);
    setToDelete([]);
    setNewImage(null);
    setNewImagePreview(null);
    setNewPdfs([]);
  };

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setError('');
    resetFiles();
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setForm({
      name: p.name, sku: p.sku || '', category: p.category || '',
      description: p.description || '', defaultUnitPrice: p.defaultUnitPrice, active: p.active,
    });
    setError('');
    resetFiles(p.attachments || []);
    setModalOpen(true);
  };

  const pickImage = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) { setError('Selecione um arquivo de imagem (JPG, PNG ou WEBP)'); return; }
    setProcessingImage(true);
    const compressed = await compressImage(file).finally(() => setProcessingImage(false));
    if (compressed.size > MAX_UPLOAD_BYTES) { setError('Imagem muito grande (máximo 4 MB)'); return; }
    setError('');
    setNewImage(compressed);
    setNewImagePreview(URL.createObjectURL(compressed));
  };

  const pickPdfs = (files?: FileList | null) => {
    if (!files) return;
    const valid: File[] = [];
    for (const f of Array.from(files)) {
      if (f.type !== 'application/pdf') { setError(`"${f.name}" não é um PDF`); continue; }
      if (f.size > MAX_UPLOAD_BYTES) { setError(`"${f.name}" passa de 4 MB`); continue; }
      valid.push(f);
    }
    setNewPdfs((prev) => [...prev, ...valid]);
  };

  const currentImage = existing.find((a) => a.kind === 'IMAGE' && !toDelete.includes(a.id));
  const currentPdfs = existing.filter((a) => a.kind === 'PDF' && !toDelete.includes(a.id));

  const uploadFile = async (productId: string, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    await api.post(`/products/${productId}/attachments`, fd);
  };

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (processingImage) return;
    if (form.name.trim().length < 2) { setError('Informe o nome do produto'); return; }
    setSaving(true);
    setError('');
    try {
      let productId = editing?.id;
      if (editing) {
        await api.put(`/products/${editing.id}`, form);
      } else {
        const res = await api.post('/products', form);
        productId = res.data.id;
        // Se o envio de arquivos falhar, uma nova tentativa edita este produto em vez de duplicá-lo
        setEditing(res.data);
        setForm((f) => ({ ...f, sku: res.data.sku || '' }));
      }

      for (const id of toDelete) {
        await api.delete(`/products/${productId}/attachments/${id}`);
        invalidateBlob(attachmentUrl(productId!, id));
      }
      setToDelete([]);
      if (newImage) {
        await uploadFile(productId!, newImage);
        setNewImage(null);
      }
      for (const pdf of newPdfs) {
        await uploadFile(productId!, pdf);
        setNewPdfs((l) => l.filter((f) => f !== pdf));
      }

      toast.success(editing ? 'Produto atualizado' : 'Produto cadastrado');
      setModalOpen(false);
      load();
    } catch (err) {
      setError(getErrorMessage(err, 'Erro ao salvar'));
      load();
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (p: Product) => {
    try {
      await api.put(`/products/${p.id}`, { active: !p.active });
      toast.success(p.active ? 'Produto desativado' : 'Produto ativado');
      load();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <div className="page-container">
      <PageHeader
        title="Produtos"
        subtitle="Catálogo de peças, preços padrão, fotos e fichas técnicas"
        action={isAdmin ? <button onClick={openCreate} className="btn-primary"><Plus className="h-4 w-4" /> Novo produto</button> : undefined}
      />

      <div className="filter-bar">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nome, SKU ou categoria..." className="input-field pl-9" />
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} className="h-4 w-4 rounded border-slate-300 text-brand-600" />
          Mostrar inativos
        </label>
      </div>

      {loadError && <Alert className="mb-4">{loadError}</Alert>}

      {loading ? (
        <LoadingState />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Package}
          title={list.length === 0 ? 'Nenhum produto cadastrado' : 'Nenhum produto encontrado'}
          description={list.length === 0 ? 'Cadastre produtos para agilizar a criação das OS.' : undefined}
          action={list.length === 0 && isAdmin ? <button onClick={openCreate} className="btn-primary"><Plus className="h-4 w-4" /> Novo produto</button> : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((p) => (
            <div key={p.id} className="card flex flex-col p-0">
              <div className="flex gap-4 p-4">
                <ProductThumb
                  productId={p.id}
                  attachments={p.attachments}
                  className="h-20 w-20"
                  onClick={() => { const img = p.attachments?.find((a) => a.kind === 'IMAGE'); if (img) openAttachment(p.id, img); }}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold leading-tight text-slate-900">{p.name}</p>
                    <ActiveBadge active={p.active} />
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-slate-500">{p.sku || 'Sem SKU'}</p>
                  <p className="text-xs text-slate-400">{p.category || 'Sem categoria'}</p>
                  <TechSheetLinks productId={p.id} attachments={p.attachments} />
                </div>
              </div>
              {p.description && <p className="line-clamp-2 px-4 pb-2 text-xs text-slate-500">{p.description}</p>}
              <div className="mt-auto flex items-center justify-between border-t border-slate-100 px-4 py-3">
                <p className="text-lg font-bold text-brand-700">{formatCurrency(p.defaultUnitPrice)}<span className="text-xs font-normal text-slate-400"> /peça</span></p>
                <div className="flex gap-1">
                  <button onClick={() => toggleActive(p)} className="btn-ghost btn-sm">{p.active ? 'Desativar' : 'Ativar'}</button>
                  {isAdmin && <button onClick={() => openEdit(p)} className="btn-secondary btn-sm"><Pencil className="h-3.5 w-3.5" /> Editar</button>}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar produto' : 'Novo produto'}
        size="lg"
        footer={
          <>
            <button onClick={() => setModalOpen(false)} className="btn-secondary">Cancelar</button>
            <button onClick={() => handleSave()} disabled={saving || processingImage || !form.name.trim()} className="btn-primary">{saving ? 'Salvando...' : processingImage ? 'Processando imagem...' : 'Salvar'}</button>
          </>
        }
      >
        <form onSubmit={handleSave} className="space-y-5">
          {error && <Alert onClose={() => setError('')}>{error}</Alert>}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Nome" required className="sm:col-span-2">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="input-field" autoFocus />
            </Field>
            <Field label="Categoria">
              <input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="input-field" placeholder="Ex.: Camisaria" />
            </Field>
            <Field label="SKU" hint={editing ? 'Apague para gerar um novo automaticamente' : 'Gerado automaticamente se ficar em branco'}>
              <div className="relative">
                <input
                  value={form.sku}
                  onChange={(e) => setForm({ ...form, sku: e.target.value.toUpperCase() })}
                  className="input-field pr-9 font-mono uppercase"
                  placeholder={skuSuggestion || 'Automático'}
                />
                <Wand2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-400" />
              </div>
            </Field>
            <Field label="Preço por peça (R$)" required hint="Valor pago à costureira por peça">
              <input type="number" step="0.01" min="0" value={form.defaultUnitPrice} onChange={(e) => setForm({ ...form, defaultUnitPrice: parseFloat(e.target.value) || 0 })} className="input-field" />
            </Field>
            <Field label="Status">
              <label className="flex h-[42px] items-center gap-2 text-sm">
                <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} className="h-4 w-4 rounded border-slate-300 text-brand-600" />
                Ativo (disponível nas novas OS)
              </label>
            </Field>
            <Field label="Descrição" className="sm:col-span-2">
              <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="input-field" rows={2} />
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <p className="mb-1.5 text-sm font-medium text-slate-700">Imagem do produto</p>
              <div className="flex items-center gap-3 rounded-xl border border-dashed border-slate-300 p-3">
                {newImagePreview ? (
                  <img src={newImagePreview} alt="Pré-visualização" className="h-20 w-20 rounded-lg border border-slate-200 object-cover" />
                ) : currentImage && editing ? (
                  <ProductThumb productId={editing.id} attachments={[currentImage]} className="h-20 w-20" />
                ) : (
                  <div className="flex h-20 w-20 items-center justify-center rounded-lg bg-slate-50 text-slate-300"><ImagePlus className="h-7 w-7" /></div>
                )}
                <div className="flex flex-col items-start gap-1.5">
                  <button type="button" onClick={() => imageInput.current?.click()} className="btn-secondary btn-sm">
                    <ImagePlus className="h-3.5 w-3.5" /> {newImage || currentImage ? 'Trocar imagem' : 'Escolher imagem'}
                  </button>
                  {(newImage || currentImage) && (
                    <button
                      type="button"
                      onClick={() => {
                        if (newImage) { setNewImage(null); setNewImagePreview(null); }
                        else if (currentImage) setToDelete((d) => [...d, currentImage.id]);
                      }}
                      className="text-xs font-medium text-red-600 hover:underline"
                    >
                      Remover
                    </button>
                  )}
                  <span className="text-[11px] text-slate-400">JPG, PNG ou WEBP</span>
                </div>
                <input ref={imageInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { pickImage(e.target.files?.[0]); e.target.value = ''; }} />
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-sm font-medium text-slate-700">Ficha técnica (PDF)</p>
              <div className="space-y-2 rounded-xl border border-dashed border-slate-300 p-3">
                {currentPdfs.map((pdf) => (
                  <div key={pdf.id} className="flex items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs">
                    <FileText className="h-4 w-4 shrink-0 text-red-600" />
                    <button type="button" onClick={() => editing && openAttachment(editing.id, pdf)} className="min-w-0 flex-1 truncate text-left text-slate-700 hover:underline">{pdf.fileName}</button>
                    <span className="text-slate-400">{formatFileSize(pdf.size)}</span>
                    <button type="button" onClick={() => setToDelete((d) => [...d, pdf.id])} className="text-slate-400 hover:text-red-600" aria-label="Remover"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                ))}
                {newPdfs.map((pdf, i) => (
                  <div key={`${pdf.name}-${i}`} className="flex items-center gap-2 rounded-lg bg-brand-50 px-2.5 py-1.5 text-xs">
                    <FileText className="h-4 w-4 shrink-0 text-red-600" />
                    <span className="min-w-0 flex-1 truncate text-slate-700">{pdf.name}</span>
                    <span className="text-brand-500">novo</span>
                    <button type="button" onClick={() => setNewPdfs((l) => l.filter((_, idx) => idx !== i))} className="text-slate-400 hover:text-red-600" aria-label="Remover"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                ))}
                <button type="button" onClick={() => pdfInput.current?.click()} className="btn-secondary btn-sm">
                  <FileUp className="h-3.5 w-3.5" /> Adicionar PDF
                </button>
                <p className="text-[11px] text-slate-400">Até 4 MB por arquivo</p>
                <input ref={pdfInput} type="file" accept="application/pdf" multiple className="hidden" onChange={(e) => { pickPdfs(e.target.files); e.target.value = ''; }} />
              </div>
            </div>
          </div>
          <button type="submit" className="hidden" />
        </form>
      </Modal>
    </div>
  );
}
