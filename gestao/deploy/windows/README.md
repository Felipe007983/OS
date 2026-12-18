# Sistema de Gestão no servidor Windows

Estoque + Ordens de Serviço em `https://alliancasafety.ddns.net`, num servidor Windows (10/11 ou Server 2019+).

```
 Internet :80/:443 ──► roteador ──► Caddy (PM2 "caddy", HTTPS automático Let's Encrypt)
                                     │ /            → gestao\web\dist (front-end)
                                     │ /api/os/*    → 127.0.0.1:3001  PM2 "gestao-os"     (Ordens de Serviço)
                                     │ /api/*       → 127.0.0.1:3002  PM2 "gestao-api"    (login, estoque, …)
                                     │ /uploads/*   → 127.0.0.1:3002  (fotos, também usadas pelo site)
                                     └ PM2 "gestao-worker" (sincroniza Estoque ↔ OS)
                                       PostgreSQL 16 em localhost:5432 (bancos allianca e oficio_os)
```

As APIs e o Caddy rodam no **PM2** ([ecosystem.config.cjs](./ecosystem.config.cjs)): voltam em 5 s se caírem
e reiniciam se passarem de 300 MB de memória. A tarefa agendada "Allianca PM2" restaura tudo quando o
servidor liga. O PostgreSQL é instalado só como servidor (sem pgAdmin nem Stack Builder) e configurado
para pouca memória (64 MB de cache, até 40 conexões, 5 por API).

## Antes de começar

1. **Roteador:** encaminhe as portas **80** e **443** (TCP) para o IP local deste servidor. Sem isso o
   certificado HTTPS não é emitido e o login não funciona (o cookie de sessão exige HTTPS).
   A porta 9995 (Área de Trabalho Remota) não muda.
2. **Portas livres:** se o IIS ou outro programa usa as portas 80/443 neste servidor, pare-o antes.
3. **Código no servidor:** clone o repositório (precisa do Git) ou copie a pasta pela Área de Trabalho Remota,
   por exemplo para `C:\allianca\app`:

   ```powershell
   git clone https://github.com/Felipe007983/OS.git C:\allianca\app
   ```

## Instalação (uma vez)

PowerShell **como administrador**, na pasta do repositório:

```powershell
cd C:\allianca\app
powershell -ExecutionPolicy Bypass -File gestao\deploy\windows\install.ps1 -Email ti@empresa.com.br -AdminEmail rodrigo@empresa.com.br -SiteUrl https://endereco-do-site.com.br
```

O script:

- instala Node.js 22 (instalador oficial, com conferência do SHA-256), PostgreSQL 16, Caddy e PM2;
- cria os bancos `allianca` e `oficio_os` (PostgreSQL só aceita conexões da própria máquina);
- cria `gestao\api\.env` e `gestao\api-os\.env` com senhas e chaves aleatórias (só administradores leem);
- coloca as APIs e o Caddy no PM2 (com rotação de logs) e cria a tarefa que os sobe quando o servidor liga;
- libera 80/443 no firewall do Windows e faz a primeira publicação.

No fim aparece a **senha temporária** do administrador (`-AdminEmail`); a troca é obrigatória no primeiro acesso.
Se o PostgreSQL já estiver instalado, informe também `-PgSuperPassword <senha do usuário postgres>`.

## Acesso só pela rede interna

```powershell
powershell -ExecutionPolicy Bypass -File C:\allianca\app\gestao\deploy\windows\set-address.ps1
```

Troca o endereço para o IP do servidor na rede (ex.: `https://192.168.0.10`), com certificado HTTPS do
próprio Caddy: não precisa abrir portas no roteador. Nos outros computadores, instale
`C:\allianca\certificado-gestao.crt` em "Autoridades de Certificação Raiz Confiáveis" para o navegador não
avisar. Para voltar ao acesso pela internet: `set-address.ps1 -Address alliancasafety.ddns.net`.

## Atualizar

```powershell
powershell -ExecutionPolicy Bypass -File C:\allianca\app\gestao\deploy\windows\deploy.ps1
```

`git pull`, dependências, builds, migrations, seeds (só criam o que falta), reinício e teste dos `health`.
As APIs ficam paradas durante o build (no Windows não dá para trocar arquivos em uso).

## Operação

```powershell
pm2 list                     # situação dos processos, memória e CPU
pm2 logs gestao-api          # logs ao vivo (gestao-os, gestao-worker, caddy)
pm2 restart gestao-api       # reinicia um processo
pm2 monit                    # painel no terminal
```

| Pasta | Conteúdo |
|---|---|
| `C:\allianca\uploads` | fotos de produtos enviadas pelo painel |
| `C:\allianca\logs` | logs dos processos (rotação a cada 10 MB, 7 arquivos) |
| `C:\allianca\pm2` | estado do PM2 (`pm2 save` grava a lista de processos aqui) |
| `C:\allianca\caddy` | certificados HTTPS (renovação automática) |
| `C:\allianca\*.txt`, `gestao\api\.env`, `gestao\api-os\.env` | senhas do banco e chaves |

**Backup:** `pg_dump` dos bancos `allianca` e `oficio_os` e a pasta `C:\allianca\uploads`.

## Site institucional

O site roda em outro servidor e acessa daqui só as rotas públicas (`/api/public`, `/uploads`).
Informe o endereço dele em `SITE_ORIGIN` no `gestao\api\.env` (ou `-SiteUrl` na instalação) e rode
`pm2 restart gestao-api`. No build do site, `VITE_API_URL=https://alliancasafety.ddns.net`.

## Verificação

| Teste | Esperado |
|---|---|
| `https://alliancasafety.ddns.net/estoque` | tela de login; depois, painel do estoque |
| `https://alliancasafety.ddns.net/ordens-servico` | mesma sessão, sem novo login |
| `https://alliancasafety.ddns.net/api/os/health` | `{"status":"ok",…}` |
| `https://alliancasafety.ddns.net/api/public/catalog` | catálogo do site em JSON |
