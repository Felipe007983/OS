# Integração Estoque ↔ Ordens de Serviço

A API de Ordens de Serviço (`gestao/api-os`, antigo Ofício OS) continua dona da **produção terceirizada**: costureiras, OS, aceite, apontamento, remessas, conferência e pagamento. A API da plataforma (`gestao/api`) é dona do **estoque**: matéria-prima, ficha técnica, ordens de produção e produto acabado.

Os dois módulos do Sistema de Gestão conversam só por API, pela rede interna do servidor. Nenhum lê o banco do outro. Para o usuário é uma aplicação só: mesmo login, mesmo layout (`gestao/web`).

```
Plataforma                                              Ofício OS
  Ordem de produção (OP-12) ── POST /api/integration/service-orders ──► OS criada (idempotente por "OP-12")
                                                                      costureira aceita, aponta, entrega
                                                                      admin confere a remessa
  sincroniza ◄── aviso assinado (webhook, sem dados) ──────────────── qualquer alteração em OS/aceite/
  GET /api/integration/changes?since=… + /service-orders/:id          apontamento/remessa
  peças aprovadas → estoque (uma vez por item de remessa)
```

## Configuração (`/etc/allianca/gestao-os.env`; em desenvolvimento, `gestao/api-os/.env`)

| Variável | O que é |
|---|---|
| `INTEGRATION_API_KEY` | chave de serviço, com 32 ou mais caracteres aleatórios. A mesma vai em `OFICIO_API_KEY` na plataforma. Sem ela a integração fica desligada. |
| `INTEGRATION_COMPANY_ID` | `companies.id` da Alliança |
| `INTEGRATION_USER_EMAIL` | administrador ativo em nome de quem as OS vindas da plataforma ficam registradas |
| `PLATFORM_WEBHOOK_URL` | `http://127.0.0.1:3002/api/public/webhooks/oficio` (rede interna) |
| `PLATFORM_WEBHOOK_SECRET` | segredo do HMAC, com 32 ou mais caracteres. O mesmo vai em `OFICIO_WEBHOOK_SECRET` na plataforma. |

Na API da plataforma (`/etc/allianca/gestao-api.env`): `OFICIO_API_URL=http://127.0.0.1:3001/api`, `OFICIO_API_KEY` e `OFICIO_WEBHOOK_SECRET`. O `install.sh` gera a chave e o segredo e grava o mesmo valor nos dois arquivos.

## Login único

| Variável (API de OS) | O que é |
|---|---|
| `PLATFORM_AUTH_URL` | `http://127.0.0.1:3002/api`. A API de OS valida o cookie de sessão em `/auth/me` da plataforma. |
| `SSO_COMPANY_ID` | empresa em que a equipe opera as OS (padrão: `INTEGRATION_COMPANY_ID`) |

Permissões da plataforma: `production.manage` → administrador das OS; `production.view` → consulta (só leitura). O usuário local é criado no primeiro acesso, pelo e-mail. Costureiras mantêm o login próprio (token), sem acesso ao estoque.

## Rotas (`/api/integration`, cabeçalho `X-Api-Key`)

| Método | Rota | Uso |
|---|---|---|
| GET | `/ping` | testa a chave |
| GET | `/third-parties` | costureiras ativas, só id, nome e cidade (sem CPF, PIX ou endereço) |
| GET | `/products` | catálogo, para vincular por SKU |
| GET | `/changes?since=ISO` | OS alteradas desde a data |
| GET | `/service-orders/:id` | OS completa: itens, apontamentos, remessas e histórico |
| GET | `/service-orders?number=154` | busca a OS pelo número |
| POST | `/service-orders` | cria a OS a partir de uma ordem de produção (idempotente por `externalRef`) |

**Aviso (webhook):** o corpo é `{ event, eventId, occurredAt }`. O cabeçalho `X-Oficio-Signature` traz `sha256=HMAC(segredo, "<X-Oficio-Timestamp>.<corpo>")`. O aviso não carrega dados: a plataforma busca as mudanças pela API. Se um aviso se perder, a sincronização periódica da plataforma (a cada 2 minutos) recupera tudo.
