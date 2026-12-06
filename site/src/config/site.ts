/** Configurações editáveis no painel (/admin → Configurações). Estes são os valores padrão. */
export interface SiteSettings {
    companyName: string;
    phoneDisplay: string;
    /** Só números, com DDI e DDD. Ex.: 5534992406890 */
    whatsapp: string;
    contactName: string;
    city: string;
    instagram: string;
    heroLabel: string;
    heroTitle: string;
    heroHighlight: string;
    heroSubtitle: string;
    heroProductId: number;
    featuredIds: number[];
    showStock: boolean;
}

export const DEFAULT_SETTINGS: SiteSettings = {
    companyName: 'Alliança Safety',
    phoneDisplay: '(34) 99240-6890',
    whatsapp: '5534992406890',
    contactName: 'Rodrigo',
    city: 'Uberlândia – MG',
    instagram: '',
    heroLabel: 'EPI agrícola e uniformes',
    heroTitle: 'Equipamentos de proteção para quem trabalha',
    heroHighlight: 'no campo',
    heroSubtitle: 'Conjuntos para aplicação de defensivos, bonés árabes, uniformes, perneiras, luvas e respiradores. Vendemos para fazendas, usinas e empresas, com orçamento pelo WhatsApp.',
    heroProductId: 1,
    featuredIds: [1, 11, 19, 18],
    showStock: false,
};

export const DEFAULT_WA_TEXT = 'Olá! Vim pelo site da Alliança Safety e gostaria de um orçamento.';

export const buildWaLink = (phone: string, text = DEFAULT_WA_TEXT) =>
    `https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;

export interface CategoryInfo {
    key: string;          // valor de product.category
    label: string;
    short: string;
    description: string;
}

export const DEFAULT_CATEGORIES: CategoryInfo[] = [
    { key: 'Agrícola', label: 'Vestimentas Agrícolas', short: 'EPI agrícola', description: 'Conjuntos e macacões para aplicação de defensivos, com proteção impermeável nas pernas e tecido que aguenta de 30 a 60 lavagens.' },
    { key: 'Cabeça', label: 'Cabeça e Rosto', short: 'Bonés árabes', description: 'Bonés árabes, toucas, balaclavas e capacetes que protegem cabeça, nuca e pescoço do sol e da névoa de produtos.' },
    { key: 'Uniformes', label: 'Uniformes', short: 'Uniformes', description: 'Macacões, calças e blusas em brim, malha fria e helanca, com ou sem faixa refletiva. Direto da fábrica.' },
    { key: 'Respiratória', label: 'Proteção Respiratória', short: 'Respiradores', description: 'Respiradores PFF2 com e sem válvula para poeiras, névoas e fumos.' },
    { key: 'Mãos', label: 'Proteção das Mãos', short: 'Luvas', description: 'Luvas de vaqueta macias e resistentes para o trabalho pesado.' },
    { key: 'Pernas', label: 'Proteção das Pernas', short: 'Perneiras', description: 'Perneiras com velcro contra picadas de animais peçonhentos, galhos e ferramentas de corte.' },
    { key: 'Acessórios', label: 'Acessórios', short: 'Acessórios', description: 'Porta-lima e outros itens que deixam o dia no campo mais seguro.' },
    { key: 'Campo', label: 'Apoio ao Campo', short: 'Barracas sanitárias', description: 'Barracas sanitárias com vaso portátil e lavatório para as frentes de trabalho (NR-31).' },
];
