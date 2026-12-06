import type { ReactNode } from 'react';
import { shade } from './shade';

/**
 * Cada produto é desenhado como um conjunto de PEÇAS nomeadas.
 * O visualizador "parte a parte" usa isso para destacar, aproximar e "explodir" cada peça.
 *
 * - anchor: ponto (no viewBox 200x200) onde fica o marcador numerado da peça
 * - ex: deslocamento da peça quando a vista explodida está 100% aberta
 * - render(c, e, o): desenha a peça. c = cor principal, e = 0..1 (quanto está explodido), o = opções do produto
 */
export interface ArtOpts { uid?: string; accent?: string; valve?: boolean; slot?: boolean; mesh?: boolean; light?: boolean }
export interface ArtPart {
    id: string;
    label: string;
    desc: string;
    anchor: [number, number];
    ex: [number, number];
    render: (c: string, e: number, o: ArtOpts) => ReactNode;
}
export interface ArtModel { base?: (c: string, e: number, o: ArtOpts) => ReactNode; parts: ArtPart[] }

const shadow = (y = 192, rx = 64) => <ellipse cx="100" cy={y} rx={rx} ry="6" fill="#1E2040" opacity="0.16" />;
const hi = (d: string, o = 0.35) => <path d={d} stroke="#fff" strokeWidth="3" strokeLinecap="round" fill="none" opacity={o} />;
const stitch = (d: string, c: string) => <path d={d} stroke={shade(c, -0.35)} strokeWidth="1" strokeDasharray="3 2.5" fill="none" opacity="0.7" />;

/* ---------- Conjunto agrícola (pulverização) ---------- */
const conjunto: ArtModel = {
    base: () => <>
        {shadow(194, 50)}
        <path d="M68 186 L96 186 L97 194 L64 194 Q62 190 68 186Z M104 186 L132 186 L136 190 Q138 194 134 194 L103 194Z" fill="#1E2040" />
    </>,
    parts: [
        {
            id: 'bone', label: 'Boné árabe', anchor: [100, 18], ex: [0, -26],
            desc: 'Protege cabeça, nuca e pescoço da névoa do produto químico e do sol. Aba frontal para sombra no rosto.',
            render: c => <>
                <path d="M74 30 Q72 4 100 4 Q128 4 126 30 L130 62 Q100 70 70 62Z" fill={c} />
                <ellipse cx="100" cy="38" rx="13" ry="15" fill={shade(c, -0.6)} />
                <path d="M76 24 Q100 16 124 24 Q130 28 124 32 Q100 26 76 32 Q70 28 76 24Z" fill={shade(c, -0.18)} />
                {stitch('M74 30 Q100 22 126 30', c)}
                {hi('M84 10 Q92 6 100 6', 0.5)}
            </>,
        },
        {
            id: 'blusa', label: 'Blusa manga longa', anchor: [62, 86], ex: [0, 0],
            desc: 'Tecido hidrorrepelente que impede a penetração do defensivo. Mangas longas com punho para vedar o pulso.',
            render: (c, e) => <>
                <path d={`M70 60 Q100 56 130 60 L138 68 L134 114 L66 114 L62 68Z`} fill={c} />
                <g transform={`translate(${-16 * e} 0)`}><path d="M62 66 L46 108 L56 112 L72 80Z" fill={shade(c, -0.08)} /><path d="M46 108 L56 112 L54 118 L44 114Z" fill={shade(c, -0.3)} /></g>
                <g transform={`translate(${16 * e} 0)`}><path d="M138 66 L154 108 L144 112 L128 80Z" fill={shade(c, -0.12)} /><path d="M154 108 L144 112 L146 118 L156 114Z" fill={shade(c, -0.3)} /></g>
                {stitch('M68 72 L68 112 M132 72 L132 112', c)}
            </>,
        },
        {
            id: 'avental', label: 'Avental frontal', anchor: [100, 96], ex: [62, 4],
            desc: 'Camada extra na frente do corpo, onde o pulverizador costal mais respinga. Amarração regulável na cintura.',
            render: (c, _e, o) => <>
                <path d="M84 64 L116 64 L120 132 L80 132Z" fill={o.light ? '#FFFFFF' : shade(c, 0.22)} stroke={shade(c, -0.25)} strokeWidth="1" />
                <circle cx="100" cy="92" r="10" fill="none" stroke="#E41E26" strokeWidth="1.5" opacity="0.55" />
                <path d="M94 92 L106 92 M100 86 L100 98" stroke="#E41E26" strokeWidth="1.5" opacity="0.55" />
                <path d="M80 112 L66 110 M120 112 L134 110" stroke={shade(c, -0.3)} strokeWidth="2" />
            </>,
        },
        {
            id: 'calca', label: 'Calça', anchor: [86, 134], ex: [0, 16],
            desc: 'Calça em tecido hidrorrepelente com cintura em elástico e cordão para ajuste firme.',
            render: c => <>
                <path d="M68 114 L132 114 L133 152 L104 152 L100 126 L96 152 L67 152Z" fill={shade(c, -0.06)} />
                <rect x="67" y="112" width="66" height="7" rx="2" fill={shade(c, -0.25)} />
            </>,
        },
        {
            id: 'imper', label: 'Proteção impermeável', anchor: [118, 170], ex: [0, 36],
            desc: 'Perneiras impermeáveis costuradas na calça: a parte que mais encosta na lavoura molhada de produto.',
            render: (_c, _e, o) => <>
                <defs><linearGradient id={`${o.uid}imp`} x1="0" x2="1"><stop offset="0" stopColor="#FFE14D" /><stop offset="1" stopColor="#C99A00" /></linearGradient></defs>
                <path d="M67 152 L96 152 L96 186 L68 186Z M104 152 L133 152 L132 186 L104 186Z" fill={`url(#${o.uid}imp)`} />
                <path d="M67 152 L96 152 M104 152 L133 152" stroke="#9C7A00" strokeWidth="2" />
                {hi('M72 158 L72 182 M109 158 L109 182', 0.45)}
            </>,
        },
    ],
};

/* ---------- Macacão ---------- */
const macacao: ArtModel = {
    base: () => <>{shadow(194, 46)}<path d="M72 184 L96 184 L96 192 L66 192Q64 188 72 184Z M104 184 L128 184 L134 188Q136 192 132 192 L104 192Z" fill="#1E2040" /></>,
    parts: [
        {
            id: 'capuz', label: 'Capuz / chapéu', anchor: [100, 14], ex: [0, -12],
            desc: 'Proteção para cabeça e pescoço. No modelo apicultor vem com chapéu de aba e tela de proteção facial.',
            render: (c, _e, o) => o.mesh ? <>
                <path d="M84 10 L78 40 L122 40 L116 10Z" fill="#1E2040" opacity="0.55" />
                {[84, 90, 96, 102, 108, 114].map(x => <line key={x} x1={x} y1="12" x2={x - 2} y2="40" stroke="#fff" strokeWidth="0.6" opacity="0.6" />)}
                <ellipse cx="100" cy="11" rx="26" ry="6" fill="#F5F5F5" stroke="#C9C9C9" />
                <path d="M88 10 Q88 0 100 0 Q112 0 112 10Z" fill="#FAFAFA" stroke="#C9C9C9" />
            </> : <>
                <path d="M80 34 Q78 6 100 6 Q122 6 120 34Z" fill={c} />
                <ellipse cx="100" cy="26" rx="11" ry="13" fill={shade(c, -0.55)} />
            </>,
        },
        {
            id: 'corpo', label: 'Corpo inteiriço', anchor: [84, 140], ex: [0, 0],
            desc: 'Peça única do pescoço ao tornozelo: sem frestas entre blusa e calça. Costuras reforçadas.',
            render: c => <>
                <path d="M78 36 Q100 32 122 36 L130 44 L128 104 L132 184 L106 184 L100 114 L94 184 L68 184 L72 104 L70 44Z" fill={c} />
                <path d="M72 104 L128 104" stroke={shade(c, -0.25)} strokeWidth="3" />
                {stitch('M74 46 L74 102 M126 46 L126 102', c)}
            </>,
        },
        {
            id: 'mangas', label: 'Mangas com punho', anchor: [52, 98], ex: [0, 0],
            desc: 'Mangas longas com punho em elástico, que veda o pulso e evita a entrada de poeira ou insetos.',
            render: (c, e) => <>
                <g transform={`translate(${-10 * e} 0)`}><path d="M70 44 L50 96 L60 100 L76 64Z" fill={shade(c, -0.08)} /><path d="M50 96 L60 100 L58 106 L48 102Z" fill={shade(c, -0.35)} /></g>
                <g transform={`translate(${10 * e} 0)`}><path d="M130 44 L150 96 L140 100 L124 64Z" fill={shade(c, -0.12)} /><path d="M150 96 L140 100 L142 106 L152 102Z" fill={shade(c, -0.35)} /></g>
            </>,
        },
        {
            id: 'ziper', label: 'Fechamento frontal', anchor: [100, 70], ex: [0, 0],
            desc: 'Zíper frontal coberto por pestana, para vestir e tirar rápido sem deixar abertura.',
            render: c => <>
                <path d="M100 38 L100 112" stroke={shade(c, -0.3)} strokeWidth="3" />
                <path d="M100 38 L100 112" stroke="#E5E7EB" strokeWidth="1" strokeDasharray="2 2" />
                <rect x="97" y="44" width="6" height="9" rx="1.5" fill="#9CA3AF" />
            </>,
        },
        {
            id: 'bolsos', label: 'Bolsos', anchor: [116, 58], ex: [24, 0],
            desc: 'Bolso no peito e nas pernas para ferramentas pequenas e celular.',
            render: c => <>
                <rect x="106" y="50" width="14" height="12" rx="2" fill={shade(c, -0.1)} stroke={shade(c, -0.35)} />
                <rect x="76" y="122" width="13" height="16" rx="2" fill={shade(c, -0.1)} stroke={shade(c, -0.35)} />
                <rect x="111" y="122" width="13" height="16" rx="2" fill={shade(c, -0.1)} stroke={shade(c, -0.35)} />
            </>,
        },
    ],
};

/* ---------- Calça ---------- */
const calca: ArtModel = {
    base: () => shadow(192, 56),
    parts: [
        {
            id: 'cos', label: 'Cós com elástico e cordão', anchor: [100, 26], ex: [0, -14],
            desc: 'Cintura com elástico e cordão de ajuste: veste bem sem cinto.',
            render: c => <>
                <rect x="54" y="18" width="92" height="16" rx="3" fill={shade(c, -0.22)} />
                {[62, 72, 82, 118, 128, 138].map(x => <line key={x} x1={x} y1="20" x2={x} y2="32" stroke="#000" opacity="0.15" />)}
                <path d="M96 34 Q94 46 92 50 M104 34 Q106 46 108 50" stroke="#F5F5F5" strokeWidth="2" fill="none" />
            </>,
        },
        {
            id: 'pernas', label: 'Pernas', anchor: [68, 110], ex: [0, 0],
            desc: 'Corte reto e tecido resistente para o dia todo em campo.',
            render: c => <>
                <path d="M54 34 L146 34 L150 184 L108 184 L100 72 L92 184 L50 184Z" fill={c} />
                {stitch('M58 38 L54 182 M142 38 L146 182', c)}
                {hi('M62 50 L58 170', 0.18)}
            </>,
        },
        {
            id: 'bolsos', label: 'Bolsos', anchor: [134, 66], ex: [22, 0],
            desc: 'Bolsos frontais e laterais para guardar o que precisa à mão.',
            render: c => <>
                <path d="M58 36 Q74 50 84 36" stroke={shade(c, -0.4)} strokeWidth="2" fill="none" />
                <path d="M116 36 Q126 50 142 36" stroke={shade(c, -0.4)} strokeWidth="2" fill="none" />
                <rect x="126" y="58" width="16" height="20" rx="2" fill={shade(c, -0.08)} stroke={shade(c, -0.35)} />
            </>,
        },
        {
            id: 'faixa', label: 'Faixa refletiva', anchor: [124, 146], ex: [20, 0],
            desc: 'Faixa refletiva de 5 cm abaixo do joelho: o trabalhador aparece para máquinas e veículos, de dia e de noite.',
            render: (_c, _e, o) => <>
                {[[53, 140, 42], [105, 140, 43]].map(([x, y, w]) => <g key={x}>
                    <rect x={x} y={y} width={w} height="12" fill={o.accent ?? '#9AE62E'} />
                    <rect x={x} y={y + 4} width={w} height="4" fill="#E5E7EB" />
                </g>)}
            </>,
        },
    ],
};

/* ---------- Blusa ---------- */
const blusa: ArtModel = {
    base: () => shadow(190, 54),
    parts: [
        {
            id: 'gola', label: 'Gola redonda', anchor: [100, 30], ex: [0, -12],
            desc: 'Gola redonda com acabamento reforçado que não deforma com as lavagens.',
            render: c => <path d="M82 24 Q100 42 118 24" stroke={shade(c, -0.3)} strokeWidth="6" fill="none" strokeLinecap="round" />,
        },
        {
            id: 'corpo', label: 'Corpo', anchor: [80, 150], ex: [0, 0],
            desc: 'Malha leve que deixa o corpo respirar sob o sol.',
            render: c => <>
                <path d="M74 24 Q100 30 126 24 L148 38 L134 58 L134 180 L66 180 L66 58 L52 38Z" fill={c} />
                {hi('M74 70 L74 168', 0.15)}
            </>,
        },
        {
            id: 'mangas', label: 'Mangas longas', anchor: [40, 118], ex: [0, 0],
            desc: 'Manga longa: protege os braços do sol e de arranhões na lavoura.',
            render: (c, e) => <>
                <g transform={`translate(${-10 * e} 0)`}><path d="M52 38 L68 54 L48 150 L34 146Z" fill={shade(c, -0.08)} /><path d="M34 146 L48 150 L46 162 L32 158Z" fill={shade(c, -0.3)} /></g>
                <g transform={`translate(${10 * e} 0)`}><path d="M148 38 L132 54 L152 150 L166 146Z" fill={shade(c, -0.12)} /><path d="M166 146 L152 150 L154 162 L168 158Z" fill={shade(c, -0.3)} /></g>
            </>,
        },
        {
            id: 'faixa', label: 'Faixas refletivas', anchor: [120, 116], ex: [22, 0],
            desc: 'Faixas refletivas no tórax e nos braços para alta visibilidade.',
            render: (_c, e, o) => <>
                <rect x="66" y="110" width="68" height="12" fill={o.accent ?? '#9AE62E'} /><rect x="66" y="114" width="68" height="4" fill="#E5E7EB" />
                <g transform={`translate(${-10 * e} 0)`}><path d="M43 102 L58 104 L56 115 L41 113Z" fill={o.accent ?? '#9AE62E'} /></g>
                <g transform={`translate(${10 * e} 0)`}><path d="M157 102 L142 104 L144 115 L159 113Z" fill={o.accent ?? '#9AE62E'} /></g>
            </>,
        },
    ],
};

/* ---------- Boné árabe / touca / balaclava ---------- */
const bone: ArtModel = {
    base: () => shadow(186, 56),
    parts: [
        {
            id: 'copa', label: 'Copa', anchor: [100, 40], ex: [0, -16],
            desc: 'Parte de cima, ajustada à cabeça. Tecido leve e respirável.',
            render: c => <>
                <path d="M60 76 Q56 24 100 22 Q144 24 140 76Z" fill={c} />
                {stitch('M100 24 L100 74', c)}
                {hi('M72 44 Q80 30 96 27', 0.4)}
            </>,
        },
        {
            id: 'aba', label: 'Aba frontal', anchor: [140, 80], ex: [0, -6],
            desc: 'Aba que faz sombra no rosto e nos olhos durante o trabalho no sol.',
            render: c => <>
                <path d="M54 72 Q100 62 146 72 Q154 80 144 88 Q100 78 56 88 Q46 80 54 72Z" fill={shade(c, -0.18)} />
                {stitch('M58 80 Q100 72 142 80', c)}
            </>,
        },
        {
            id: 'protetor', label: 'Protetor de nuca e pescoço', anchor: [66, 150], ex: [0, 16],
            desc: 'A capa que desce até os ombros: protege nuca, orelhas e pescoço do sol e da névoa de defensivos.',
            render: (c, _e, o) => <>
                <path d="M60 78 L54 166 Q100 180 146 166 L140 78Z" fill={shade(c, -0.06)} />
                {o.slot
                    ? <rect x="78" y="100" width="44" height="18" rx="9" fill={shade(c, -0.6)} />
                    : <ellipse cx="100" cy="116" rx="24" ry="28" fill={shade(c, -0.6)} />}
                {stitch('M56 160 Q100 172 144 160', c)}
            </>,
        },
        {
            id: 'tela', label: 'Visor em tela', anchor: [122, 120], ex: [26, 0],
            desc: 'Tela na frente do rosto: deixa ver e respirar, barrando fagulhas e partículas.',
            render: () => <>
                <ellipse cx="100" cy="116" rx="24" ry="28" fill="#1E2040" opacity="0.85" />
                {[-16, -8, 0, 8, 16].map(d => <line key={`v${d}`} x1={100 + d} y1="90" x2={100 + d} y2="142" stroke="#9CA3AF" strokeWidth="0.8" />)}
                {[-16, -8, 0, 8, 16].map(d => <line key={`h${d}`} x1="77" y1={116 + d} x2="123" y2={116 + d} stroke="#9CA3AF" strokeWidth="0.8" />)}
            </>,
        },
    ],
};

/* ---------- Luva ---------- */
const luva: ArtModel = {
    base: () => shadow(188, 50),
    parts: [
        {
            id: 'dedos', label: 'Dedos', anchor: [90, 24], ex: [0, -12],
            desc: 'Dedos anatômicos que mantêm a sensibilidade para pegar ferramentas.',
            render: c => <g fill={c} stroke={shade(c, -0.2)}>
                <rect x="62" y="30" width="17" height="60" rx="8.5" />
                <rect x="81" y="20" width="17" height="70" rx="8.5" />
                <rect x="100" y="24" width="17" height="66" rx="8.5" />
                <rect x="119" y="38" width="16" height="54" rx="8" />
                <rect x="34" y="88" width="17" height="52" rx="8.5" transform="rotate(-38 42 115)" />
            </g>,
        },
        {
            id: 'palma', label: 'Palma em vaqueta', anchor: [100, 112], ex: [0, 0],
            desc: 'Couro de vaqueta macio e resistente à abrasão: firmeza na pegada e proteção contra cortes leves.',
            render: c => <>
                <rect x="60" y="80" width="76" height="66" rx="20" fill={c} stroke={shade(c, -0.2)} />
                <path d="M70 112 Q98 122 128 110" stroke={shade(c, -0.3)} strokeWidth="1.5" fill="none" />
                {hi('M70 36 L70 74 M89 28 L89 70', 0.5)}
            </>,
        },
        {
            id: 'punho', label: 'Punho com elástico', anchor: [138, 160], ex: [0, 14],
            desc: 'Elástico no dorso e punho com vivo, que mantém a luva firme na mão.',
            render: (c, _e, o) => <>
                <rect x="58" y="142" width="82" height="34" rx="5" fill={shade(c, -0.06)} stroke={o.accent ?? '#2B4FA8'} strokeWidth="3" />
                <path d="M64 150 Q100 156 134 150" stroke={shade(c, -0.35)} strokeWidth="1.5" strokeDasharray="3 2" fill="none" />
            </>,
        },
    ],
};

/* ---------- Perneira ---------- */
const perneira: ArtModel = {
    base: () => shadow(192, 46),
    parts: [
        {
            id: 'corpo', label: 'Caneleira', anchor: [80, 60], ex: [0, 0],
            desc: 'Corpo rígido que cobre a canela: protege contra picadas de cobra, galhos e ferramentas de corte.',
            render: (c, _e, o) => <>
                <defs><linearGradient id={`${o.uid}pn`} x1="0" x2="1"><stop offset="0" stopColor={shade(c, 0.25)} /><stop offset="0.5" stopColor={c} /><stop offset="1" stopColor={shade(c, -0.4)} /></linearGradient></defs>
                <path d="M70 16 Q100 6 130 16 L126 150 Q100 158 74 150Z" fill={`url(#${o.uid}pn)`} />
                {[84, 100, 116].map(x => <path key={x} d={`M${x} 20 L${x} 148`} stroke="#000" opacity="0.18" strokeWidth="2" />)}
                {hi('M80 24 L78 140', 0.25)}
            </>,
        },
        {
            id: 'peito', label: 'Proteção do peito do pé', anchor: [100, 172], ex: [0, 16],
            desc: 'Prolongamento que cobre o peito do pé e se encaixa sobre a bota.',
            render: c => <path d="M74 150 Q100 158 126 150 L136 184 Q100 194 64 184Z" fill={shade(c, 0.12)} stroke={shade(c, -0.4)} />,
        },
        {
            id: 'velcro', label: 'Fechos em velcro', anchor: [140, 96], ex: [26, 0],
            desc: 'Tiras com velcro: coloca e tira em segundos, com ajuste para qualquer bota.',
            render: () => <>
                {[44, 92, 134].map(y => <g key={y}>
                    <rect x="62" y={y} width="76" height="11" rx="3" fill="#4B5563" />
                    <rect x="120" y={y + 2} width="16" height="7" rx="2" fill="#9CA3AF" />
                </g>)}
            </>,
        },
    ],
};

/* ---------- Porta-lima ---------- */
const portaLima: ArtModel = {
    base: () => shadow(194, 30),
    parts: [
        {
            id: 'lima', label: 'Lima (cabo)', anchor: [100, 20], ex: [0, -16],
            desc: 'A lima fica com o cabo para fora, pronta para afiar o facão sem tirar o suporte da cintura.',
            render: () => <>
                <rect x="96" y="30" width="8" height="30" fill="#9CA3AF" />
                <rect x="92" y="6" width="16" height="30" rx="6" fill="#111827" />
                {hi('M96 10 L96 30', 0.3)}
            </>,
        },
        {
            id: 'presilha', label: 'Presilha de cinto', anchor: [126, 58], ex: [24, 0],
            desc: 'Presilha com movimento retrátil que facilita a afiação e prende firme no cinto.',
            render: () => <><rect x="78" y="48" width="44" height="18" rx="4" fill="#374151" /><rect x="84" y="52" width="32" height="10" rx="2" fill="#1F2937" /></>,
        },
        {
            id: 'corpo', label: 'Corpo em plástico injetado', anchor: [84, 120], ex: [0, 0],
            desc: 'Plástico injetado resistente e impermeável: protege a lima e o trabalhador.',
            render: () => <>
                <path d="M86 40 L114 40 L110 170 L90 170Z" fill="#1F2937" />
                {[70, 95, 120, 145].map(y => <line key={y} x1="88" y1={y} x2="112" y2={y} stroke="#4B5563" strokeWidth="2" />)}
                {hi('M92 46 L94 164', 0.15)}
            </>,
        },
        {
            id: 'ponteira', label: 'Ponteira', anchor: [100, 182], ex: [0, 10],
            desc: 'Ponteira fechada que mantém a lima no lugar mesmo agachado.',
            render: () => <path d="M90 170 L110 170 L100 190Z" fill="#111827" />,
        },
    ],
};

/* ---------- Capacete ---------- */
const capacete: ArtModel = {
    base: () => shadow(186, 66),
    parts: [
        {
            id: 'casco', label: 'Casco', anchor: [70, 66], ex: [0, -18],
            desc: 'Casco em polietileno de alta densidade, classe B: resiste a impacto e isola contra choque elétrico.',
            render: (c, _e, o) => <>
                <defs><radialGradient id={`${o.uid}cs`} cx="0.36" cy="0.28" r="0.85"><stop offset="0" stopColor={shade(c, 0.6)} /><stop offset="0.4" stopColor={c} /><stop offset="1" stopColor={shade(c, -0.35)} /></radialGradient></defs>
                <path d="M32 116 C32 60 62 30 100 30 C138 30 168 60 168 116 Q100 132 32 116Z" fill={`url(#${o.uid}cs)`} />
                <path d="M93 31 Q100 29 107 31 L113 119 Q100 122 87 119Z" fill={shade(c, 0.35)} opacity="0.5" />
                <ellipse cx="68" cy="56" rx="17" ry="8" transform="rotate(-38 68 56)" fill="#fff" opacity="0.5" />
            </>,
        },
        {
            id: 'aba', label: 'Aba frontal', anchor: [150, 124], ex: [0, 0],
            desc: 'Aba frontal que desvia respingos e sombreia o rosto.',
            render: c => <>
                <ellipse cx="100" cy="120" rx="80" ry="17" fill={shade(c, -0.25)} />
                <path d="M46 124 Q100 152 154 124 Q100 140 46 124Z" fill={shade(c, -0.5)} />
            </>,
        },
        {
            id: 'suspensao', label: 'Suspensão com catraca', anchor: [100, 146], ex: [0, 16],
            desc: 'Carneira com ajuste por catraca: o capacete fica firme e afastado da cabeça, absorvendo o impacto.',
            render: (_c, e) => <g opacity={0.25 + 0.75 * e}>
                <ellipse cx="100" cy="140" rx="48" ry="9" fill="none" stroke="#6B7280" strokeWidth="4" />
                <path d="M56 140 Q100 108 144 140 M72 146 Q100 118 128 146" stroke="#9CA3AF" strokeWidth="3" fill="none" />
                <rect x="94" y="146" width="12" height="7" rx="2" fill="#374151" />
            </g>,
        },
        {
            id: 'jugular', label: 'Jugular', anchor: [100, 178], ex: [0, 22],
            desc: 'Tira de queixo que impede o capacete de cair ao abaixar ou em quedas.',
            render: () => <path d="M58 140 Q100 196 142 140" stroke="#1F2937" strokeWidth="3" fill="none" />,
        },
    ],
};

/* ---------- Respirador PFF2 ---------- */
const respirador: ArtModel = {
    base: () => shadow(184, 56),
    parts: [
        {
            id: 'elasticos', label: 'Elásticos', anchor: [168, 82], ex: [0, -14],
            desc: 'Dois elásticos (nuca e cabeça) que garantem vedação em todo o rosto.',
            render: c => <><path d="M30 80 Q100 30 170 80" stroke={c} strokeWidth="4" fill="none" /><path d="M24 126 Q100 174 176 126" stroke={c} strokeWidth="4" fill="none" /></>,
        },
        {
            id: 'concha', label: 'Concha filtrante', anchor: [60, 116], ex: [0, 0],
            desc: 'Camadas de manta filtrante classe PFF2: retém poeiras, névoas e fumos.',
            render: (c, _e, o) => <>
                <defs><radialGradient id={`${o.uid}rp`} cx="0.4" cy="0.3" r="0.8"><stop offset="0" stopColor={shade(c, 0.35)} /><stop offset="1" stopColor={shade(c, -0.3)} /></radialGradient></defs>
                <path d="M38 96 Q100 38 162 96 Q168 142 100 162 Q32 142 38 96Z" fill={`url(#${o.uid}rp)`} />
                <path d="M42 108 Q100 94 158 108" stroke={shade(c, -0.25)} strokeWidth="2" fill="none" />
            </>,
        },
        {
            id: 'clipe', label: 'Clipe nasal', anchor: [100, 56], ex: [0, -8],
            desc: 'Clipe metálico moldável no nariz para não embaçar e não vazar.',
            render: () => <path d="M80 62 Q100 54 120 62" stroke="#CBD5E1" strokeWidth="5" fill="none" strokeLinecap="round" />,
        },
        {
            id: 'valvula', label: 'Válvula de exalação', anchor: [100, 124], ex: [30, 8],
            desc: 'Válvula que solta o ar quente na expiração: respira com menos esforço e menos calor.',
            render: () => <>
                <circle cx="100" cy="124" r="20" fill="#1E2040" />
                <circle cx="100" cy="124" r="13" fill="none" stroke="#6B7280" strokeWidth="2" />
                {[-6, 0, 6].map(d => <rect key={d} x={98 + d} y="117" width="2.5" height="14" rx="1" fill="#6B7280" />)}
            </>,
        },
    ],
};

/* ---------- Barraca sanitária ---------- */
const barraca: ArtModel = {
    base: () => shadow(188, 74),
    parts: [
        {
            id: 'vaso', label: 'Vaso sanitário portátil', anchor: [100, 166], ex: [0, 0],
            desc: 'Assento sanitário portátil para as frentes de trabalho no campo.',
            render: () => <><path d="M86 156 L114 156 L110 182 L90 182Z" fill="#1F2937" /><ellipse cx="100" cy="156" rx="16" ry="5" fill="#111827" /></>,
        },
        {
            id: 'lona', label: 'Estrutura e lona', anchor: [56, 120], ex: [0, 0],
            desc: 'Lona resistente sobre estrutura leve: monta em minutos e garante privacidade no campo.',
            render: (c, _e, o) => <>
                <defs><linearGradient id={`${o.uid}bl`} x1="0" x2="1"><stop offset="0" stopColor={shade(c, 0.2)} /><stop offset="1" stopColor={shade(c, -0.3)} /></linearGradient></defs>
                <path d="M40 184 L62 24 L138 24 L160 184Z" fill={`url(#${o.uid}bl)`} />
                <path d="M62 24 L138 24" stroke={shade(c, -0.4)} strokeWidth="3" />
                <path d="M86 184 L92 54 L108 54 L114 184Z" fill="#0F172A" opacity="0.85" />
            </>,
        },
        {
            id: 'porta', label: 'Porta com zíper', anchor: [126, 118], ex: [52, 0],
            desc: 'Porta de abertura total com zíper. Na vista explodida ela abre para mostrar o interior.',
            render: c => <>
                <path d="M84 184 L90 52 L110 52 L116 184Z" fill={shade(c, -0.1)} stroke={shade(c, -0.4)} />
                <path d="M100 54 L100 182" stroke="#E5E7EB" strokeWidth="1.5" strokeDasharray="3 2" />
            </>,
        },
        {
            id: 'janela', label: 'Janela de ventilação', anchor: [100, 38], ex: [0, -12],
            desc: 'Janela telada no alto para ventilação.',
            render: () => <><rect x="86" y="32" width="28" height="12" rx="2" fill="#1E2040" />{[90, 96, 102, 108].map(x => <line key={x} x1={x} y1="32" x2={x} y2="44" stroke="#9CA3AF" strokeWidth="0.8" />)}</>,
        },
        {
            id: 'lavatorio', label: 'Lavatório com reservatório', anchor: [22, 110], ex: [-6, 0],
            desc: 'Pia com reservatório de água e suporte dobrável para lavar as mãos (modelo Fast).',
            render: () => <>
                <path d="M14 184 L30 120 M30 184 L14 120" stroke="#9CA3AF" strokeWidth="2.5" />
                <rect x="8" y="112" width="30" height="10" rx="3" fill="#F3F4F6" stroke="#9CA3AF" />
                <rect x="12" y="86" width="22" height="22" rx="4" fill="#F9FAFB" stroke="#9CA3AF" />
            </>,
        },
    ],
};

export const MODELS: Record<string, ArtModel> = { conjunto, macacao, calca, blusa, bone, luva, perneira, portaLima, capacete, respirador, barraca };

/** Monta o SVG de um modelo. */
export const renderModel = (model: ArtModel, color: string, e: number, opts: ArtOpts, include?: string[], wrap?: (p: ArtPart, node: ReactNode) => ReactNode) => {
    const parts = model.parts.filter(p => !include || include.includes(p.id));
    return <>
        {model.base?.(color, e, opts)}
        {parts.map(p => {
            const node = <g key={p.id} transform={`translate(${p.ex[0] * e} ${p.ex[1] * e})`}>{p.render(color, e, opts)}</g>;
            return wrap ? wrap(p, node) : node;
        })}
    </>;
};

