import { useEffect, useId, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Layers, Maximize2, Boxes } from 'lucide-react';
import { MODELS, renderModel } from '@product-art/models';
import type { Product } from '../data/products';

const VB = { w: 270 };

/**
 * Visualizador "parte a parte": o cliente vê o produto montado, abre a vista explodida
 * e percorre cada peça com destaque, zoom e descrição.
 */
export const PartViewer = ({ product }: { product: Product }) => {
    const uid = useId().replace(/:/g, '');
    const model = MODELS[product.art ?? 'conjunto'] ?? MODELS.conjunto;
    const parts = model.parts.filter(p => !product.artParts || product.artParts.includes(p.id));
    const [active, setActive] = useState<number | null>(null);
    const [exploded, setExploded] = useState(false);
    const [e, setE] = useState(0);

    // anima a abertura/fechamento da vista explodida
    const eRef = useRef(0);
    useEffect(() => {
        const target = exploded ? 1 : 0;
        let raf = 0;
        const step = () => {
            let v = eRef.current + (target - eRef.current) * 0.18;
            if (Math.abs(target - v) < 0.004) v = target;
            eRef.current = v;
            setE(v);
            if (v !== target) raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
        return () => cancelAnimationFrame(raf);
    }, [exploded]);

    const part = active !== null ? parts[active] : null;
    const pos = (i: number) => {
        const p = parts[i];
        return [p.anchor[0] + p.ex[0] * e, p.anchor[1] + p.ex[1] * e] as const;
    };

    // câmera: recua enquanto explode e aproxima na peça ativa
    const span = VB.w + 90 * e;
    const bx = 100 - span / 2, by = 96 - span / 2;
    const zoom = part ? 1.7 : 1;
    const [fx, fy] = part ? pos(active!) : [100, 96];
    const vw = span / zoom, vh = span / zoom;
    const vx = Math.min(Math.max(fx - vw / 2, bx), bx + span - vw);
    const vy = Math.min(Math.max(fy - vh / 2, by), by + span - vh);

    const go = (d: number) => setActive(a => (a === null ? (d > 0 ? 0 : parts.length - 1) : (a + d + parts.length) % parts.length));

    return (
        <div className="pview">
            <div className="pview-stage">
                <div className="pview-toolbar">
                    <button className={!exploded && active === null ? 'on' : ''} onClick={() => { setExploded(false); setActive(null); }}><Maximize2 size={15} /> Montado</button>
                    <button className={exploded ? 'on' : ''} onClick={() => setExploded(x => !x)}><Boxes size={15} /> Separar peças</button>
                </div>

                <svg viewBox={`${vx} ${vy} ${vw} ${vh}`} className="pview-svg" role="img" aria-label={`${product.name} — vista ${exploded ? 'explodida' : 'montada'}`}>
                    <defs>
                        <filter id={`${uid}glow`} x="-30%" y="-30%" width="160%" height="160%">
                            <feDropShadow dx="0" dy="0" stdDeviation="3" floodColor="#3A3C60" floodOpacity="0.55" />
                        </filter>
                    </defs>
                    {renderModel(model, product.color ?? '#2347C4', e, { ...product.artOpts, uid }, product.artParts, (p, node) => {
                        const i = parts.indexOf(p);
                        const isOn = active === i;
                        return (
                            <g key={p.id} className="pview-part" style={{ opacity: active === null || isOn ? 1 : 0.18 }}
                                filter={isOn ? `url(#${uid}glow)` : undefined}
                                onClick={() => setActive(isOn ? null : i)}>
                                {node}
                            </g>
                        );
                    })}
                    {parts.map((p, i) => {
                        const [x, y] = pos(i);
                        const isOn = active === i;
                        const r = 7 / zoom;
                        return (
                            <g key={p.id} className="pview-pin" onClick={() => setActive(isOn ? null : i)} style={{ opacity: active === null || isOn ? 1 : 0.35 }}>
                                <circle cx={x} cy={y} r={r * 1.9} fill="#1E2040" opacity="0.12" />
                                <circle cx={x} cy={y} r={r} fill={isOn ? '#FFFFFF' : '#FCEE14'} stroke="#1E2040" strokeWidth={1.6 / zoom} />
                                <text x={x} y={y + r * 0.42} textAnchor="middle" fontSize={r * 1.2} fontWeight="800" fontFamily="Inter, sans-serif" fill="#1E2040">{i + 1}</text>
                            </g>
                        );
                    })}
                </svg>

                <div className="pview-hint">{part ? `Peça ${active! + 1} de ${parts.length}` : 'Clique numa peça ou use as setas'}</div>
            </div>

            <div className="pview-panel">
                <div className="pview-nav">
                    <button onClick={() => go(-1)} aria-label="Peça anterior"><ChevronLeft size={20} /></button>
                    <div>
                        <small><Layers size={13} /> {part ? `Parte ${active! + 1} / ${parts.length}` : `${parts.length} partes`}</small>
                        <b>{part ? part.label : 'Visão geral'}</b>
                    </div>
                    <button onClick={() => go(1)} aria-label="Próxima peça"><ChevronRight size={20} /></button>
                </div>
                <p className="pview-desc" key={part?.id ?? 'all'}>
                    {part ? (product.partNotes?.[part.id] ?? part.desc) : 'Use "Separar peças" para ver as partes do produto e clique em cada número para ler a função de cada uma.'}
                </p>
                <div className="pview-chips">
                    {parts.map((p, i) => (
                        <button key={p.id} className={active === i ? 'on' : ''} onClick={() => setActive(active === i ? null : i)}>
                            <span>{i + 1}</span>{p.label}
                        </button>
                    ))}
                </div>
            </div>
        </div>
    );
};
