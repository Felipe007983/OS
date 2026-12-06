import { Minus, Plus } from 'lucide-react';

/** Quantidade com botões e digitação (mínimo 1). */
export const QtyInput = ({ value, onChange, label = 'Quantidade', size = 'md' }: { value: number; onChange: (n: number) => void; label?: string; size?: 'sm' | 'md' }) => (
    <div className={`qty qty-${size}`}>
        <button type="button" onClick={() => onChange(Math.max(1, value - 1))} aria-label="Diminuir quantidade" disabled={value <= 1}><Minus size={15} /></button>
        <input
            value={value}
            onChange={e => onChange(Math.max(1, Number(e.target.value.replace(/\D/g, '')) || 1))}
            aria-label={label}
            inputMode="numeric"
        />
        <button type="button" onClick={() => onChange(value + 1)} aria-label="Aumentar quantidade"><Plus size={15} /></button>
    </div>
);
