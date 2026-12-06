/** Configurações do site institucional editadas em Administração → Site (mesmas chaves da API /api/site/settings). */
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
