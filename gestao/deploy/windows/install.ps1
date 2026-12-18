<#
.SYNOPSIS
  Prepara um servidor Windows para o Sistema de Gestão (Estoque + Ordens de Serviço). Rodar uma vez,
  no PowerShell como administrador, a partir da pasta do repositório:

    powershell -ExecutionPolicy Bypass -File gestao\deploy\windows\install.ps1 `
      -Email ti@empresa.com.br -AdminEmail rodrigo@empresa.com.br

  Instala Node.js 22, PostgreSQL 16, Caddy (HTTPS automático) e WinSW (serviços do Windows); cria os
  bancos, os arquivos .env com senhas aleatórias e os serviços que sobem sozinhos com o servidor; libera
  as portas 80 e 443 no firewall e faz a primeira publicação (deploy.ps1).
  Pode ser executado de novo: não sobrescreve .env nem dados.

.PARAMETER Domain
  Endereço público do Sistema de Gestão. O roteador precisa encaminhar as portas 80 e 443 para este servidor.
.PARAMETER Email
  E-mail para os avisos do Let's Encrypt (certificado HTTPS).
.PARAMETER AdminEmail
  E-mail do primeiro administrador. A senha temporária aparece no fim da publicação.
.PARAMETER SiteUrl
  Endereço do site institucional (ex.: https://alliancasafety.com.br): liberado só nas rotas públicas
  (catálogo, fotos e orçamentos). Pode ficar vazio e ser preenchido depois em gestao\api\.env (SITE_ORIGIN).
.PARAMETER PgSuperPassword
  Senha do usuário "postgres", só se o PostgreSQL já estiver instalado neste servidor.
#>
param(
  [string]$Domain = 'alliancasafety.ddns.net',
  [Parameter(Mandatory)][string]$Email,
  [Parameter(Mandatory)][string]$AdminEmail,
  [string]$AdminName = 'Administrador',
  [string]$CompanyName = 'Alliança Safety',
  [string]$SiteUrl = '',
  [string]$PgSuperPassword = '',
  [string]$NodeMajor = '22',
  [string]$PostgresInstallerUrl = 'https://get.enterprisedb.com/postgresql/postgresql-16.6-1-windows-x64.exe',
  [string]$WinswUrl = 'https://github.com/winsw/winsw/releases/download/v2.12.0/WinSW-x64.exe',
  [string]$CaddyUrl = 'https://caddyserver.com/api/download?os=windows&arch=amd64'
)

. "$PSScriptRoot\common.ps1"
Assert-Admin

$Bin  = Join-Path $DataDir 'bin'
$Logs = Join-Path $DataDir 'logs'
$Uploads = Join-Path $DataDir 'uploads'
$Downloads = Join-Path $DataDir 'downloads'
New-Item -ItemType Directory -Force -Path $DataDir, $Bin, $Logs, $Uploads, $Downloads, (Join-Path $DataDir 'caddy') | Out-Null
Protect-File $DataDir

$AppUrl = "https://$Domain"
$SiteOrigin = if ($SiteUrl) { ([Uri]$SiteUrl).GetLeftPart([UriPartial]::Authority) } else { '' }

# ---------------------------------------------------------------- Node.js
Write-Step "Node.js $NodeMajor"
Update-SessionPath
$nodeOk = $false
if (Get-Command node -ErrorAction SilentlyContinue) { $nodeOk = [int]((node -p 'process.versions.node.split(".")[0]')) -ge 20 }
if (-not $nodeOk) {
  $base = "https://nodejs.org/dist/latest-v$NodeMajor.x"
  $sums = (Invoke-WebRequest "$base/SHASUMS256.txt" -UseBasicParsing).Content -split "`n"
  $entry = $sums | Where-Object { $_ -match 'node-v[\d.]+-x64\.msi$' } | Select-Object -First 1
  $hash, $file = $entry -split '\s+'
  $msi = Join-Path $Downloads $file
  Invoke-WebRequest "$base/$file" -OutFile $msi -UseBasicParsing
  if ((Get-FileHash $msi -Algorithm SHA256).Hash -ne $hash.ToUpper()) { throw "Checksum inválido: $file" }
  Invoke-Native msiexec.exe @('/i', $msi, '/qn', '/norestart')
  Update-SessionPath
}
Write-Host "  node $(node -v)"
$NodeExe = (Get-Command node).Source

# ---------------------------------------------------------------- PostgreSQL
Write-Step 'PostgreSQL'
$pgService = Get-Service 'postgresql*' -ErrorAction SilentlyContinue | Select-Object -First 1
$superFile = Join-Path $DataDir 'postgres-superuser.txt'
if (-not $pgService) {
  if (-not $PgSuperPassword) { $PgSuperPassword = New-Secret 18 }
  $exe = Join-Path $Downloads 'postgresql-installer.exe'
  Invoke-WebRequest $PostgresInstallerUrl -OutFile $exe -UseBasicParsing
  Write-Host '  instalando (alguns minutos)...'
  Invoke-Native $exe @('--mode', 'unattended', '--unattendedmodeui', 'none', '--superpassword', $PgSuperPassword,
    '--serverport', '5432', '--disable-components', 'stackbuilder,pgAdmin')
  Set-Content -Path $superFile -Value $PgSuperPassword -Encoding ASCII
  Protect-File $superFile
  $pgService = Get-Service 'postgresql*' | Select-Object -First 1
} elseif (-not $PgSuperPassword) {
  if (Test-Path $superFile) { $PgSuperPassword = (Get-Content $superFile -Raw).Trim() }
  else { throw 'O PostgreSQL já está instalado: informe -PgSuperPassword (senha do usuário postgres).' }
}
Set-Service $pgService.Name -StartupType Automatic
if ($pgService.Status -ne 'Running') { Start-Service $pgService.Name }
$PgServiceName = $pgService.Name
Write-Host "  serviço: $PgServiceName"

$psql = Find-Psql
$env:PGPASSWORD = $PgSuperPassword
function Invoke-Sql([string]$Sql, [string]$Db = 'postgres') {
  $out = & $psql -h 127.0.0.1 -U postgres -d $Db -v ON_ERROR_STOP=1 -tAc $Sql
  if ($LASTEXITCODE -ne 0) { throw "Erro no PostgreSQL: $Sql" }
  $out
}
# Só aceita conexões da própria máquina
Invoke-Sql "ALTER SYSTEM SET listen_addresses = 'localhost'" | Out-Null

$dbPassFile = Join-Path $DataDir 'db-password.txt'
if (-not (Test-Path $dbPassFile)) { Set-Content $dbPassFile (New-Secret 24) -Encoding ASCII; Protect-File $dbPassFile }
$DbPass = (Get-Content $dbPassFile -Raw).Trim()
if (-not (Invoke-Sql "SELECT 1 FROM pg_roles WHERE rolname='allianca'")) {
  Invoke-Sql "CREATE ROLE allianca LOGIN PASSWORD '$DbPass'" | Out-Null
}
foreach ($db in 'allianca', 'oficio_os') {
  if (-not (Invoke-Sql "SELECT 1 FROM pg_database WHERE datname='$db'")) {
    Invoke-Sql "CREATE DATABASE $db OWNER allianca ENCODING 'UTF8' TEMPLATE template0" | Out-Null
    Write-Host "  banco criado: $db"
  }
}
Remove-Item Env:PGPASSWORD
Restart-Service $PgServiceName -Force

# ---------------------------------------------------------------- arquivos .env
Write-Step 'Arquivos de ambiente (.env), só criados se ainda não existirem'
$utf8 = New-Object Text.UTF8Encoding $false
$apiEnv = Join-Path $ApiDir '.env'
$osEnv  = Join-Path $OsDir '.env'
$IntegrationKey = New-Secret 32
$WebhookSecret  = New-Secret 32
$uploadsFwd = $Uploads -replace '\\', '/'

if (-not (Test-Path $apiEnv)) {
  [IO.File]::WriteAllText($apiEnv, @"
# API da plataforma (login, estoque, comercial, administração). Criado por install.ps1
PORT=3002
HOST=127.0.0.1
DATABASE_URL=postgresql://allianca:$DbPass@127.0.0.1:5432/allianca
# Endereço do Sistema de Gestão (CORS, CSRF e cookie de sessão)
APP_ORIGIN=$AppUrl
# Site institucional (outro servidor): liberado só nas rotas públicas /api/public e nas fotos
SITE_ORIGIN=$SiteOrigin
# Caddy na frente
TRUST_PROXY_HOPS=1
UPLOAD_DIR=$uploadsFwd
SESSION_IDLE_MINUTES=120
SESSION_MAX_HOURS=12
LOG_LEVEL=info
# Primeiro administrador (senha temporária gerada pelo seed; troca obrigatória no 1º acesso)
SEED_ADMIN_EMAIL=$AdminEmail
SEED_ADMIN_NAME=$AdminName
SEED_ADMIN_PASSWORD=
# Integração com a API de Ordens de Serviço (rede interna). Ver INTEGRACAO.md
OFICIO_API_URL=http://127.0.0.1:3001/api
OFICIO_API_KEY=$IntegrationKey
OFICIO_WEBHOOK_SECRET=$WebhookSecret
OFICIO_SYNC_INTERVAL_SEC=120
"@, $utf8)
  Protect-File $apiEnv
  Write-Host "  criado: $apiEnv"
} else { Write-Host "  mantido: $apiEnv" }

if (-not (Test-Path $osEnv)) {
  [IO.File]::WriteAllText($osEnv, @"
# API de Ordens de Serviço. Criado por install.ps1
DATABASE_URL="postgresql://allianca:$DbPass@127.0.0.1:5432/oficio_os"
DIRECT_URL="postgresql://allianca:$DbPass@127.0.0.1:5432/oficio_os"
JWT_SECRET="$(New-Secret 32)"
JWT_EXPIRES_IN="7d"
APP_BASE_URL="$AppUrl"
PORT=3001
HOST=127.0.0.1
NODE_ENV=production
TRUST_PROXY=1
# Login único: a equipe entra pela plataforma
PLATFORM_AUTH_URL="http://127.0.0.1:3002/api"
# Preenchidos pelo deploy.ps1 depois do primeiro seed (companies.id)
SSO_COMPANY_ID=
INTEGRATION_COMPANY_ID=
INTEGRATION_API_KEY=$(Get-EnvValue $apiEnv 'OFICIO_API_KEY')
INTEGRATION_USER_EMAIL=$AdminEmail
PLATFORM_WEBHOOK_URL="http://127.0.0.1:3002/api/public/webhooks/oficio"
PLATFORM_WEBHOOK_SECRET=$(Get-EnvValue $apiEnv 'OFICIO_WEBHOOK_SECRET')
CORS_ORIGINS=
# Empresa e administrador técnico das OS (a equipe usa o login da plataforma)
SEED_COMPANY_NAME=$CompanyName
SEED_ADMIN_NAME=$AdminName
SEED_ADMIN_EMAIL=$AdminEmail
SEED_ADMIN_PASSWORD=$(New-Secret 16)
"@, $utf8)
  Protect-File $osEnv
  Write-Host "  criado: $osEnv"
} else { Write-Host "  mantido: $osEnv" }

@{ domain = $Domain; appUrl = $AppUrl; siteUrl = $SiteUrl; email = $Email; pgService = $PgServiceName } |
  ConvertTo-Json | Set-Content $ConfigFile -Encoding UTF8

# ---------------------------------------------------------------- Caddy e WinSW
Write-Step 'Caddy (HTTPS) e WinSW (serviços)'
$caddyExe = Join-Path $Bin 'caddy.exe'
if (-not (Test-Path $caddyExe)) { Invoke-WebRequest $CaddyUrl -OutFile $caddyExe -UseBasicParsing }
Write-Host "  $(& $caddyExe version)"
$winsw = Join-Path $Downloads 'WinSW-x64.exe'
if (-not (Test-Path $winsw)) { Invoke-WebRequest $WinswUrl -OutFile $winsw -UseBasicParsing }

# ---------------------------------------------------------------- serviços
Write-Step 'Serviços do Windows (iniciam com o servidor e reiniciam se caírem)'
$svcDir = Join-Path $DataDir 'services'
New-Item -ItemType Directory -Force -Path $svcDir | Out-Null
$x = [Security.SecurityElement]

function Register-AppService {
  param([string]$Id, [string]$Title, [string]$Exe, [string]$Arguments, [string]$WorkDir, [hashtable]$Env = @{}, [string[]]$Depends = @())
  $envXml = ($Env.GetEnumerator() | ForEach-Object { "  <env name=`"$($_.Key)`" value=`"$($x::Escape($_.Value))`"/>" }) -join "`r`n"
  $depXml = ($Depends | ForEach-Object { "  <depend>$_</depend>" }) -join "`r`n"
  $xml = @"
<service>
  <id>$Id</id>
  <name>$($x::Escape($Title))</name>
  <description>Alliança Safety - Sistema de Gestão</description>
  <executable>$($x::Escape($Exe))</executable>
  <arguments>$($x::Escape($Arguments))</arguments>
  <workingdirectory>$($x::Escape($WorkDir))</workingdirectory>
  <startmode>Automatic</startmode>
  <delayedAutoStart>true</delayedAutoStart>
$depXml
$envXml
  <onfailure action="restart" delay="5 sec"/>
  <resetfailure>1 hour</resetfailure>
  <stoptimeout>15 sec</stoptimeout>
  <logpath>$($x::Escape($Logs))</logpath>
  <log mode="roll-by-size"><sizeThreshold>10240</sizeThreshold><keepFiles>8</keepFiles></log>
</service>
"@
  $wrapper = Join-Path $svcDir "$Id.exe"
  Copy-Item $winsw $wrapper -Force
  [IO.File]::WriteAllText((Join-Path $svcDir "$Id.xml"), $xml, $utf8)
  if (-not (Get-Service $Id -ErrorAction SilentlyContinue)) {
    Invoke-Native $wrapper @('install')
    Write-Host "  instalado: $Id"
  } else { Write-Host "  atualizado: $Id" }
}

$prod = @{ NODE_ENV = 'production' }
Register-AppService 'allianca-gestao-api' 'Alliança - API da plataforma' $NodeExe 'dist/src/server.js' $ApiDir $prod @($PgServiceName)
Register-AppService 'allianca-gestao-os' 'Alliança - API de Ordens de Serviço' $NodeExe 'dist/server.js' $OsDir $prod @($PgServiceName)
Register-AppService 'allianca-gestao-worker' 'Alliança - Sincronização Estoque/OS' $NodeExe 'dist/src/worker.js' $ApiDir $prod @($PgServiceName)
Register-AppService 'allianca-caddy' 'Alliança - Caddy (HTTPS)' $caddyExe "run --config `"$(Join-Path $PSScriptRoot 'Caddyfile')`" --adapter caddyfile" $DataDir @{
  APP_DOMAIN = $Domain
  ACME_EMAIL = $Email
  GESTAO_WEB_DIST = (Join-Path $WebDir 'dist') -replace '\\', '/'
  XDG_DATA_HOME = (Join-Path $DataDir 'caddy')
  XDG_CONFIG_HOME = (Join-Path $DataDir 'caddy')
}

# ---------------------------------------------------------------- firewall
Write-Step 'Firewall: portas 80 e 443'
if (-not (Get-NetFirewallRule -DisplayName 'Allianca Gestao HTTP/HTTPS' -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName 'Allianca Gestao HTTP/HTTPS' -Direction Inbound -Protocol TCP -LocalPort 80, 443 -Action Allow | Out-Null
}
$busy = Get-NetTCPConnection -State Listen -LocalPort 80, 443 -ErrorAction SilentlyContinue |
  Where-Object { (Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue).Name -ne 'caddy' }
if ($busy) {
  Write-Warning ("As portas 80/443 já estão em uso (processo: {0}). Pare o IIS ou o outro programa antes de iniciar o allianca-caddy." -f
    (($busy | ForEach-Object { (Get-Process -Id $_.OwningProcess).Name } | Select-Object -Unique) -join ', '))
}

# ---------------------------------------------------------------- primeira publicação
Write-Step 'Primeira publicação'
& (Join-Path $PSScriptRoot 'deploy.ps1') -NoPull

Write-Host @"

Pronto. Sistema de Gestão em $AppUrl
  - No roteador, encaminhe as portas 80 e 443 (TCP) para este servidor; o certificado HTTPS é emitido sozinho.
  - Entre com $AdminEmail e a senha temporária mostrada acima (troca obrigatória no primeiro acesso).
  - Atualizações: powershell -ExecutionPolicy Bypass -File gestao\deploy\windows\deploy.ps1
  - Logs: $Logs   Senhas e .env: $DataDir, gestao\api\.env, gestao\api-os\.env
"@ -ForegroundColor Green
