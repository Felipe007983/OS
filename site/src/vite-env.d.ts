/// <reference types="vite/client" />

interface ImportMetaEnv {
    /** Endereço do Sistema de Gestão (link "Área da equipe" no rodapé) */
    readonly VITE_APP_URL?: string;
    /** Endereço público da API do Sistema de Gestão (catálogo, fotos e orçamentos). Vazio = mesmo endereço do site */
    readonly VITE_API_URL?: string;
}
