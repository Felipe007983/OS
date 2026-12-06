# Alliança Safety — site institucional e Sistema de Gestão

Um servidor, dois sistemas independentes:

| Sistema | Endereço | O que é |
|---|---|---|
| **1. Site institucional** | `https://dominio.com.br` | Catálogo de EPIs, ficha de cada produto, montagem de orçamento (registrado na gestão e enviado pelo WhatsApp), empresa e contato. |
| **2. Sistema de Gestão** | `https://app.dominio.com.br` | Uma única aplicação, com um login, um layout e uma navegação, e módulos integrados: **Estoque** (`/estoque`), **Ordens de Serviço** (`/ordens-servico`), **Comercial** (`/comercial`), **Cadastros** e **Administração**. |

## Estrutura

```
site/                  Sistema 1 — React + Vite; em produção, server.mjs (Node, porta 4000)
gestao/
  web/                 Sistema 2 — front-end único (React, Tailwind), módulos em src/modules/
    src/modules/estoque/          produtos, materiais, entradas e saídas, movimentações,
                                  saldos, inventário, ordens de produção, fichas técnicas
    src/modules/ordens-servico/   OS, costureiras, produtos de costura, pagamentos, painel
  api/                 API da plataforma (porta 3002): login e sessões, permissões, estoque,
                       comercial, administração, rotas públicas do site; worker de sincronização
  api-os/              API de Ordens de Serviço (porta 3001): OS, aceite, apontamento,
                       remessas, pagamentos; integração com o estoque
shared/product-art/    ilustrações vetoriais dos produtos, usadas pelo site e pela gestão
deploy/                Nginx, systemd, arquivos de ambiente e scripts de instalação/publicação
```

### Como os módulos se integram

- **Login único.** A equipe entra uma vez (sessão da API da plataforma, cookie HttpOnly). A API de OS valida esse cookie em `/api/auth/me` da plataforma e aplica as permissões: `production.manage` opera as OS, `production.view` só consulta. Costureiras continuam com o login próprio e veem apenas o que é delas.
- **Estoque ↔ Ordens de Serviço.** Uma ordem de produção do estoque cria a OS correspondente; peças aprovadas na conferência da remessa entram no estoque de produto acabado. Detalhes em [INTEGRACAO.md](./INTEGRACAO.md).
- **Site ↔ Gestão.** O site lê produtos, fotos e configurações em `/api/public/catalog` e registra os pedidos de orçamento em `/api/public/quotes` (Comercial → Orçamentos do site). Sem a API, o site usa o catálogo embutido.
- **Novos módulos** entram em `gestao/web/src/modules/<nome>/` com um `routes.tsx` e uma seção em `src/app/navigation.ts`.

## Desenvolvimento local

Requisitos: Node 20+.

```bash
# 1. Banco (PostgreSQL embutido, porta 5544, bancos "allianca" e "oficio_dev")
cd gestao/api && npm install && npm run devdb          # deixe rodando

# 2. API da plataforma (3002)
cd gestao/api && npx prisma migrate deploy && npm run seed && npm run dev

# 3. API de Ordens de Serviço (3001), já configurada para o login único
cd gestao/api-os && npm install
node gestao/api/scripts/run-oficio-dev.mjs              # a partir da raiz do repositório

# 4. Sistema de Gestão (http://localhost:5173)
cd gestao/web && npm install && npm run dev

# 5. Site institucional (http://localhost:5180)
cd site && npm install && npm run dev
```

Os servidores de desenvolvimento do Vite repassam `/api/os` → 3001 e `/api`, `/uploads` → 3002, exatamente como o Nginx faz em produção. Prefere Docker para o banco? `docker compose up -d` sobe um PostgreSQL em `127.0.0.1:5432` com os bancos `allianca` e `oficio_os`.

Verificação: `npm run typecheck` em `site` e `gestao/web`; `npm test` em `gestao/api`.

## Produção

Guia completo em **[DEPLOY.md](./DEPLOY.md)**: Nginx com HTTPS (Let's Encrypt), serviços systemd que voltam sozinhos após reiniciar o servidor e publicação independente de cada sistema.
