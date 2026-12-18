# Sistema de Gestão no servidor Windows

Estoque + Ordens de Serviço em `https://alliancasafety.ddns.net`, num servidor Windows (10/11 ou Server 2019+).

```
 Internet :80/:443 ──► roteador ──► Caddy (serviço allianca-caddy, HTTPS automático Let's Encrypt)
                                     │ /            → gestao\web\dist (front-end)
                                     │ /api/os/*    → 127.0.0.1:3001  allianca-gestao-os      (Ordens de Serviço)
                                     │ /api/*       → 127.0.0.1:3002  allianca-gestao-api     (login, estoque, …)
                                     │ /uploads/*   → 127.0.0.1:3002  (fotos, também usadas pelo site)
                                     └ allianca-gestao-worker (sincroniza Estoque ↔ OS)
                                       PostgreSQL 16 em localhost:5432 (bancos allianca e oficio_os)
```

Tudo roda como serviço do Windows (WinSW): sobe sozinho quando o servidor reinicia e volta em 5 s se cair.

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

- instala Node.js 22 (instalador oficial, com conferência do SHA-256), PostgreSQL 16, Caddy e WinSW;
- cria os bancos `allianca` e `oficio_os` (PostgreSQL só aceita conexões da própria máquina);
- cria `gestao\api\.env` e `gestao\api-os\.env` com senhas e chaves aleatórias (só administradores leem);
- registra os serviços `allianca-gestao-api`, `allianca-gestao-os`, `allianca-gestao-worker` e `allianca-caddy`;
- libera 80/443 no firewall do Windows e faz a primeira publicação.

No fim aparece a **senha temporária** do administrador (`-AdminEmail`); a troca é obrigatória no primeiro acesso.
Se o PostgreSQL já estiver instalado, informe também `-PgSuperPassword <senha do usuário postgres>`.

## Atualizar

```powershell
powershell -ExecutionPolicy Bypass -File C:\allianca\app\gestao\deploy\windows\deploy.ps1
```

`git pull`, dependências, builds, migrations, seeds (só criam o que falta), reinício e teste dos `health`.
Os serviços Node ficam parados durante o build (no Windows não dá para trocar arquivos em uso).

## Operação

```powershell
Get-Service allianca-*                       # situação dos serviços
Restart-Service allianca-gestao-api          # reinicia um serviço
Get-Content C:\allianca\logs\allianca-gestao-api.out.log -Tail 50 -Wait   # logs
```

| Pasta | Conteúdo |
|---|---|
| `C:\allianca\uploads` | fotos de produtos enviadas pelo painel |
| `C:\allianca\logs` | logs dos serviços (rotação a cada 10 MB) |
| `C:\allianca\caddy` | certificados HTTPS (renovação automática) |
| `C:\allianca\*.txt`, `gestao\api\.env`, `gestao\api-os\.env` | senhas do banco e chaves |

**Backup:** `pg_dump` dos bancos `allianca` e `oficio_os` e a pasta `C:\allianca\uploads`.

## Site institucional

O site roda em outro servidor e acessa daqui só as rotas públicas (`/api/public`, `/uploads`).
Informe o endereço dele em `SITE_ORIGIN` no `gestao\api\.env` (ou `-SiteUrl` na instalação) e reinicie
`allianca-gestao-api`. No build do site, `VITE_API_URL=https://alliancasafety.ddns.net`.

## Verificação

| Teste | Esperado |
|---|---|
| `https://alliancasafety.ddns.net/estoque` | tela de login; depois, painel do estoque |
| `https://alliancasafety.ddns.net/ordens-servico` | mesma sessão, sem novo login |
| `https://alliancasafety.ddns.net/api/os/health` | `{"status":"ok",…}` |
| `https://alliancasafety.ddns.net/api/public/catalog` | catálogo do site em JSON |
