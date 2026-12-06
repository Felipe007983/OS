import type { ArtOpts } from '@product-art/models';

export interface Product {
    id: number;
    name: string;
    category: string;
    /** 0 = preço sob consulta (orçamento pelo WhatsApp). */
    price: number;
    /** Foto principal (opcional). Vazia = usa a ilustração do produto. */
    image: string;
    rating: number;
    description: string;
    badge?: string;
    stock: number;
    isVisible: boolean;
    previousPrice?: number;
    isPromotion?: boolean;
    /** Ilustração em peças (ver components/art/models.tsx) */
    art?: string;
    color?: string;
    artOpts?: ArtOpts;
    /** Quais peças do modelo este produto tem (padrão: todas) */
    artParts?: string[];
    /** Texto específico do produto para uma peça (sobrepõe o padrão) */
    partNotes?: Record<string, string>;
    ca?: string;
    code?: string;
    /** Fotos reais (anúncios publicados pela Alliança Safety) */
    photos?: string[];
    specs?: { label: string; value: string }[];
}

export interface StockMovement {
    id: number;
    productId: number;
    type: 'ENTRY' | 'EXIT';
    quantity: number;
    reason: 'SALE' | 'MANUAL_ADJUSTMENT' | 'CORRECTION' | 'INITIAL';
    timestamp: Date;
    description?: string;
}

// Fotos copiadas dos anúncios de alliancasafety.com.br para public/products/
const U = '/products/';
const ph = (...f: string[]) => f.map(x => U + x);
const SIZES = { label: 'Tamanhos', value: 'P, M, G, GG, XG, XXG, XXGG' };
const base = { price: 0, image: '', rating: 5, stock: 100, isVisible: true };

// Catálogo real, levantado dos anúncios publicados em alliancasafety.com.br (página Produtos).
// Os preços não são públicos: price 0 = "sob consulta".
export const products: Product[] = [
    {
        ...base, id: 1, name: 'Conjunto de Pulverização Modelo Costal S/SOB', category: 'Agrícola',
        ca: '34.289', art: 'conjunto', color: '#F2F2EE', artOpts: { light: true },
        description: 'Kit completo para aplicação de defensivos com pulverizador costal. Tecido que aguenta 60 lavagens.',
        photos: ph('1000373997-768x1024.jpg', '1000369061-576x1024.jpg'),
        specs: [{ label: 'Composição', value: 'Boné, blusa, calça com proteção impermeável, avental e manual' }, { label: 'Durabilidade', value: '60 lavagens' }, SIZES],
    },
    {
        ...base, id: 2, name: 'Macacão Aplitox Cretone 40 Lavadas', category: 'Agrícola',
        ca: '34.289', art: 'conjunto', color: '#C8B88A', artParts: ['bone', 'blusa', 'calca', 'imper'],
        partNotes: { bone: 'Capuz integrado que protege cabeça e pescoço durante a aplicação.' },
        description: 'Macacão para aplicação de defensivos com proteção impermeável nas pernas. Aguenta 40 lavagens.',
        photos: ph('1000371346-768x1024.jpg'),
        specs: [{ label: 'Tecido', value: 'Cretone' }, { label: 'Durabilidade', value: '40 lavagens' }, SIZES],
    },
    {
        ...base, id: 3, name: 'EPI Agrícola Nat Clean Cód. ECO33SS', category: 'Agrícola',
        badge: '100% nacional', code: 'ECO33SS', art: 'conjunto', color: '#BFB28A', artParts: ['bone', 'blusa', 'calca', 'imper'],
        description: 'Conjunto agrícola completo, de fabricação nacional, para 30 a 40 lavagens.',
        photos: ph('1000354553-709x1024.jpg'),
        specs: [{ label: 'Composição', value: 'Boné árabe, camisa manga longa, calça com proteção impermeável e manual' }, { label: 'Durabilidade', value: '30 a 40 lavagens' }, SIZES],
    },
    {
        ...base, id: 4, name: 'EPI Agrícola Sarja 60 Lavadas', category: 'Agrícola',
        art: 'conjunto', color: '#2E4FA3', artParts: ['bone', 'blusa', 'calca', 'imper'],
        description: 'Conjunto agrícola em sarja, mais encorpado, que aguenta 60 lavagens. Disponível em branco, cáqui e azul.',
        photos: ph('1000373998-1.jpg', '1000354554-709x1024.jpg'),
        specs: [{ label: 'Tecido', value: 'Sarja' }, { label: 'Cores', value: 'Branco, cáqui e azul' }, { label: 'Durabilidade', value: '60 lavagens' }],
    },
    {
        ...base, id: 5, name: 'Macacão Brim Manga Longa', category: 'Uniformes',
        badge: 'Direto da fábrica', art: 'macacao', color: '#2E5DB8', artParts: ['corpo', 'mangas', 'ziper', 'bolsos'],
        description: 'Uniforme inteiriço em brim para serviços gerais. Linha PRO, indústria brasileira.',
        photos: ph('IMG-20250502-WA00691-768x1024.jpg'),
        specs: [{ label: 'Tecido', value: 'Brim' }, { label: 'Uso', value: 'Serviços gerais' }],
    },
    {
        ...base, id: 6, name: 'Macacão Brim Apicultor', category: 'Uniformes',
        badge: 'Direto da fábrica', art: 'macacao', color: '#F2F2F2', artOpts: { mesh: true },
        description: 'Macacão de brim para apicultura, com chapéu de aba e tela de proteção facial.',
        photos: ph('1000381733-920x1024.jpg'),
        specs: [{ label: 'Tecido', value: 'Brim' }, { label: 'Uso', value: 'Apicultura' }],
    },
    {
        ...base, id: 7, name: 'Calça Brim com Faixa Refletiva', category: 'Uniformes',
        art: 'calca', color: '#7B8794',
        description: 'Calça de brim com faixa refletiva de 5 cm abaixo do joelho, ajuste com cordão elástico e 4 bolsos.',
        photos: ph('1000371344-768x1024.jpg'),
        specs: [{ label: 'Faixa', value: '5 cm, verde ou cinza' }, { label: 'Bolsos', value: '4' }, { label: 'Cores', value: 'Cinza, azul e laranja' }, SIZES],
    },
    {
        ...base, id: 8, name: 'Blusa Malha Fria Manga Longa com Faixa Refletiva', category: 'Uniformes',
        art: 'blusa', color: '#2E5DB8',
        description: 'Blusa de malha fria, gola redonda e manga longa, com faixa refletiva nos braços e no tórax.',
        photos: ph('1000371340-768x1024.jpg'),
        specs: [{ label: 'Faixa', value: '5 cm, verde ou cinza' }, { label: 'Cores', value: 'Cinza, laranja e azul' }, SIZES],
    },
    {
        ...base, id: 9, name: 'Blusa Malha Helanca', category: 'Uniformes',
        ca: '31.577', badge: 'Direto da fábrica', art: 'blusa', color: '#2347C4', artParts: ['gola', 'corpo', 'mangas'],
        description: 'Blusa manga longa em malha helanca, leve e com proteção contra o sol.',
        photos: ph('1000381739.jpg'),
    },
    {
        ...base, id: 10, name: 'Calça Malha Helanca', category: 'Uniformes',
        ca: '31.576', badge: 'Direto da fábrica', art: 'calca', color: '#2347C4', artParts: ['cos', 'pernas'],
        description: 'Calça em malha helanca com cintura em elástico, confortável para o campo.',
        photos: ph('1000381738.jpg'),
    },
    {
        ...base, id: 11, name: 'Boné Árabe Helanca com Aba Azul Royal', category: 'Cabeça',
        ca: '46.206', badge: 'Linha PRO', art: 'bone', color: '#2347C4', artParts: ['copa', 'aba', 'protetor'],
        description: 'Boné árabe em helanca com aba frontal e protetor de nuca. Indústria brasileira.',
        photos: ph('1000362797-768x1024.jpg', 'IMG_20250417_010643_326-576x1024.webp'),
    },
    {
        ...base, id: 12, name: 'Boné Árabe Helanca com Aba Laranja', category: 'Cabeça',
        ca: '46.206', badge: 'Linha PRO', art: 'bone', color: '#F26A1B', artParts: ['copa', 'aba', 'protetor'],
        description: 'Boné árabe em helanca laranja, de alta visibilidade, com aba e protetor de nuca.',
        photos: ph('1000349938-768x1024.jpg'),
    },
    {
        ...base, id: 13, name: 'Boné Árabe Brim Branco', category: 'Cabeça',
        ca: '31.442', badge: 'Pronta entrega', art: 'bone', color: '#EDEDE8', artParts: ['copa', 'aba', 'protetor'],
        description: 'Boné árabe em brim branco, mais fresco sob o sol forte.',
        photos: ph('1000381734.jpg'),
    },
    {
        ...base, id: 14, name: 'Boné Árabe Brim Verde', category: 'Cabeça',
        badge: 'Pronta entrega', art: 'bone', color: '#1F7A4D', artParts: ['copa', 'aba', 'protetor'],
        description: 'Boné árabe em brim verde com aba e protetor de nuca.',
        photos: ph('1000381740-1.jpg'),
    },
    {
        ...base, id: 15, name: 'Touca Helanca sem Aba', category: 'Cabeça',
        ca: '46.206', badge: 'Linha PRO', art: 'bone', color: '#2347C4', artParts: ['copa', 'protetor'],
        description: 'Touca em helanca sem aba, que cobre cabeça, orelhas e pescoço. Combina com óculos e capacete.',
        photos: ph('1000321381-768x1024.jpg'),
    },
    {
        ...base, id: 16, name: 'Balaclava Helanca Light', category: 'Cabeça',
        ca: '46.206', art: 'bone', color: '#4B5563', artOpts: { slot: true }, artParts: ['copa', 'protetor'],
        partNotes: { protetor: 'Cobre rosto, pescoço e nuca, deixando só a abertura dos olhos.' },
        description: 'Balaclava de helanca, tamanho único, produto nacional.',
        photos: ph('1000371342-768x1024.jpg'),
        specs: [{ label: 'Tamanho', value: 'Único' }, { label: 'Cores', value: 'Azul, cinza, cáqui, verde e preta' }],
    },
    {
        ...base, id: 17, name: 'Touca Brim Soldador', category: 'Cabeça',
        badge: 'Pronta entrega', art: 'bone', color: '#6E8F86', artParts: ['copa', 'protetor', 'tela'],
        description: 'Touca de brim com visor em tela, para soldagem e serviços com fagulhas.',
        photos: ph('1000381743.jpg', '1000381741.jpg'),
        specs: [{ label: 'Cores', value: 'Verde e bege' }],
    },
    {
        ...base, id: 18, name: 'Luva de Vaqueta', category: 'Mãos',
        badge: 'Pronta entrega', art: 'luva', color: '#F3EEE6', artOpts: { accent: '#2B4FA8' },
        description: 'Luva de couro vaqueta, macia e resistente, para manusear ferramentas e materiais.',
        photos: ph('1000381742.jpg'),
    },
    {
        ...base, id: 19, name: 'Perneira de Proteção Modelo Velcro', category: 'Pernas',
        badge: '100% nacional', art: 'perneira', color: '#3A3F47',
        description: 'Perneira com fechamento em velcro que protege a canela contra picadas de animais peçonhentos e cortes.',
        photos: ph('1000381722-709x1024.jpg', 'IMG-20230920-WA0181.jpg'),
    },
    {
        ...base, id: 20, name: 'Porta-Lima', category: 'Acessórios',
        badge: 'Pronta entrega', code: '515', art: 'portaLima', color: '#1F2937',
        description: 'Suporte impermeável para lima, em plástico injetado com presilha retrátil para usar na cintura.',
        photos: ph('1000381716.jpg'),
        specs: [{ label: 'Código', value: '515' }, { label: 'Material', value: 'Plástico injetado' }],
    },
    {
        ...base, id: 21, name: 'Capacete de Segurança Classe B com Jugular', category: 'Cabeça',
        art: 'capacete', color: '#FCEE14',
        description: 'Capacete classe B com suspensão e jugular. Disponível em 9 cores para identificar funções na equipe.',
        photos: ph('1000381732.jpg'),
        specs: [{ label: 'Cores', value: 'Amarelo, vermelho, preto, laranja, marrom, branco, azul, verde e cinza' }, { label: 'Classe', value: 'B' }],
    },
    {
        ...base, id: 22, name: 'Respirador PFF2 com Válvula', category: 'Respiratória',
        art: 'respirador', color: '#2B4FA8',
        description: 'Respirador PFF2 com válvula de exalação, para poeiras, névoas e fumos.',
        photos: ph('1000381731.jpg'),
    },
    {
        ...base, id: 23, name: 'Respirador PFF2 sem Válvula', category: 'Respiratória',
        art: 'respirador', color: '#2B4FA8', artParts: ['elasticos', 'concha', 'clipe'],
        description: 'Respirador PFF2 sem válvula, leve e econômico.',
        photos: ph('1000381731.jpg'),
    },
    {
        ...base, id: 24, name: 'Barraca Sanitária Modelo Fast', category: 'Campo', stock: 20,
        badge: 'Pronta entrega', art: 'barraca', color: '#2B7BE0',
        description: 'Banheiro de campo completo: barraca, vaso portátil e lavatório com reservatório. Monta em minutos.',
        photos: ph('1000352598-909x1024.jpg'),
    },
    {
        ...base, id: 25, name: 'Barraca Sanitária Modelo Apache', category: 'Campo', stock: 20,
        badge: 'Pronta entrega', art: 'barraca', color: '#2B7BE0', artParts: ['vaso', 'lona', 'porta', 'janela'],
        description: 'Barraca sanitária modelo Apache para frentes de trabalho no campo.',
        photos: ph('1000352596.jpg'),
    },
];
