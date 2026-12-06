import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useDebounced } from './hooks';
import { ChevronLeft, ChevronRight, Loader2, Search, X } from 'lucide-react';
import { api, qs, type Product } from './api';

export const PageHead = ({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) => (
    <div className="adm-head">
        <div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>
        {actions && <div className="adm-actions">{actions}</div>}
    </div>
);

export const Loading = ({ label = 'Carregando...' }: { label?: string }) => (
    <div className="state"><Loader2 size={20} className="spin" /> {label}</div>
);

export const ErrorState = ({ message, onRetry }: { message: string; onRetry?: () => void }) => (
    <div className="state error">
        <b>Não foi possível carregar</b>
        <span>{message}</span>
        {onRetry && <button className="abtn sm" onClick={onRetry}>Tentar de novo</button>}
    </div>
);

export const Empty = ({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: string; action?: ReactNode }) => (
    <div className="state empty">
        {icon && <div className="state-icon">{icon}</div>}
        <b>{title}</b>
        {text && <span>{text}</span>}
        {action}
    </div>
);

/** Carrega/erro/vazio padronizados para qualquer lista. */
export const Async = <T,>({ q, empty, children }: { q: { data: T | null; error: string; loading: boolean; reload: () => void }; empty?: (d: T) => ReactNode | false; children: (d: T) => ReactNode }) => {
    if (q.loading && !q.data) return <Loading />;
    if (q.error && !q.data) return <ErrorState message={q.error} onRetry={q.reload} />;
    if (!q.data) return null;
    const e = empty?.(q.data);
    return <>{e || children(q.data)}</>;
};

export const Modal = ({ title, subtitle, onClose, children, footer, wide }: { title: string; subtitle?: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) => {
    const id = useId();
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', onKey);
        const prev = document.activeElement as HTMLElement | null;
        ref.current?.querySelector<HTMLElement>('input, select, textarea, button')?.focus();
        document.body.style.overflow = 'hidden';
        return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; prev?.focus(); };
    }, [onClose]);
    return (
        <div className="modal-bg" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
            <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={id} ref={ref}>
                <div className="modal-head">
                    <div><h2 id={id}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
                    <button className="abtn icon ghost" onClick={onClose} aria-label="Fechar"><X size={18} /></button>
                </div>
                <div className="modal-body">{children}</div>
                {footer && <div className="modal-foot">{footer}</div>}
            </div>
        </div>
    );
};

export const Field = ({ label, hint, error, children, htmlFor }: { label: string; hint?: string; error?: string; children: ReactNode; htmlFor?: string }) => (
    <div className={`afield${error ? ' has-error' : ''}`}>
        <label htmlFor={htmlFor}>{label}{hint && <span className="hint"> {hint}</span>}</label>
        {children}
        {error && <span className="field-error">{error}</span>}
    </div>
);

export const Pager = ({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) => {
    const pages = Math.max(1, Math.ceil(total / pageSize));
    if (total <= pageSize) return <div className="pager"><span>{total} registro{total === 1 ? '' : 's'}</span></div>;
    return (
        <div className="pager">
            <span>{(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} de {total}</span>
            <div>
                <button className="abtn icon sm" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Página anterior"><ChevronLeft size={15} /></button>
                <button className="abtn icon sm" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Próxima página"><ChevronRight size={15} /></button>
            </div>
        </div>
    );
};

export const SearchInput = ({ value, onChange, placeholder, width }: { value: string; onChange: (v: string) => void; placeholder: string; width?: number }) => (
    <div className="search-in" style={{ width }}>
        <Search size={15} />
        <input className="ainput" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
    </div>
);

/** Seletor de produto com busca por nome, SKU, código de barras ou CA. */
export const ProductPicker = ({ value, onChange }: { value: Product | null; onChange: (p: Product | null) => void }) => {
    const [term, setTerm] = useState('');
    const [open, setOpen] = useState(false);
    const [items, setItems] = useState<Product[]>([]);
    const [active, setActive] = useState(0);
    const t = useDebounced(term, 200);
    useEffect(() => {
        if (!open) return;
        let alive = true;
        api.get<Product[]>(`/api/products${qs({ search: t })}`).then(r => { if (alive) { setItems(r.slice(0, 30)); setActive(0); } }).catch(() => { });
        return () => { alive = false; };
    }, [t, open]);

    if (value) return (
        <div className="picked">
            <div><b>{value.name}</b><small>{value.sku} · saldo {value.stock.quantity.toLocaleString('pt-BR')} {value.unitCode}</small></div>
            <button type="button" className="abtn sm" onClick={() => { onChange(null); setTerm(''); setOpen(true); }}>Trocar</button>
        </div>
    );
    return (
        <div className="combo" onFocus={() => setOpen(true)} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false); }}>
            <SearchInput value={term} onChange={v => { setTerm(v); setOpen(true); }} placeholder="Buscar produto por nome, SKU ou código de barras" />
            {open && (
                <div className="combo-list" role="listbox">
                    {items.length === 0 && <div className="combo-empty">Nenhum produto encontrado</div>}
                    {items.map((p, i) => (
                        <button type="button" key={p.id} role="option" aria-selected={i === active} className={i === active ? 'on' : ''} onMouseEnter={() => setActive(i)} onClick={() => { onChange(p); setOpen(false); }}>
                            <b>{p.name}</b><small>{p.sku} · {p.stock.quantity.toLocaleString('pt-BR')} {p.unitCode}</small>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
};

export const Confirm = ({ title, text, confirmLabel = 'Confirmar', danger, onConfirm, onClose, busy }: { title: string; text: ReactNode; confirmLabel?: string; danger?: boolean; onConfirm: () => void; onClose: () => void; busy?: boolean }) => (
    <Modal title={title} onClose={onClose} footer={<>
        <button className="abtn" onClick={onClose}>Cancelar</button>
        <button className={`abtn ${danger ? 'danger-solid' : 'primary'}`} onClick={onConfirm} disabled={busy}>{busy ? 'Aguarde...' : confirmLabel}</button>
    </>}>
        <div className="confirm-text">{text}</div>
    </Modal>
);
