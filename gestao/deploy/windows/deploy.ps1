<#
.SYNOPSIS
  Publica (ou atualiza) o Sistema de Gestão no servidor Windows. PowerShell como administrador:

    powershell -ExecutionPolicy Bypass -File gestao\deploy\windows\deploy.ps1

  Atualiza o código (git pull, se a pasta for um clone), instala dependências, gera os builds, aplica as
  migrations e os seeds (só criam o que falta), reinicia os serviços e testa os health internos.
  As APIs ficam paradas durante o build: no Windows os arquivos em uso não podem ser trocados.
  Os processos rodam no PM2 (ecosystem.config.cjs) e são salvos para voltar quando o servidor reiniciar.
#>
param([switch]$NoPull)

. "$PSScriptRoot\common.ps1"
Assert-Admin
Update-SessionPath
$cfg = Get-InstallConfig
$env:NODE_ENV = 'production'
$npmCi = @('ci', '--include=dev', '--no-audit', '--no-fund')

if (-not $NoPull -and (Test-Path (Join-Path $Repo '.git')) -and (Get-Command git -ErrorAction SilentlyContinue)) {
  Write-Step 'Atualizando o código'
  Invoke-Native git @('-C', $Repo, 'pull', '--ff-only')
}

Write-Step 'Parando as APIs (PM2)'
Invoke-Pm2 (@('stop') + $NodeApps) -IgnoreErrors

Push-Location
try {
  Write-Step 'API da plataforma (estoque): dependências, build, migrations e seed'
  Set-Location $ApiDir
  Invoke-Native npm $npmCi
  Invoke-Native npm @('run', 'build')
  Invoke-Native npx @('prisma', 'migrate', 'deploy')
  Invoke-Native npm @('run', 'seed')

  Write-Step 'API de Ordens de Serviço: dependências, build, schema e seed'
  Set-Location $OsDir
  Invoke-Native npm $npmCi
  Invoke-Native npm @('run', 'build')
  Invoke-Native npx @('prisma', 'db', 'push', '--skip-generate')
  Invoke-Native npx @('tsx', 'prisma/seed.ts')

  # Login único e integração: a empresa criada pelo seed das OS
  $osEnv = Join-Path $OsDir '.env'
  if (-not (Get-EnvValue $osEnv 'SSO_COMPANY_ID')) {
    $url = (Get-EnvValue $osEnv 'DATABASE_URL') -replace '\?.*$', ''   # o psql não aceita connection_limit
    # No Windows o psql não aceita opções depois do banco: tudo como opção, e -w para nunca pedir senha
    $companyId = (& (Find-Psql) -w -X -tA -d $url -c 'SELECT id FROM companies ORDER BY name LIMIT 1' | Out-String).Trim()
    if ($companyId) {
      Set-EnvValue $osEnv 'SSO_COMPANY_ID' $companyId
      Set-EnvValue $osEnv 'INTEGRATION_COMPANY_ID' $companyId
      Write-Host "  empresa das OS: $companyId (SSO_COMPANY_ID e INTEGRATION_COMPANY_ID)"
    } else { Write-Warning 'Nenhuma empresa no banco das OS: confira SEED_COMPANY_NAME em gestao\api-os\.env' }
  }

  Write-Step 'Front-end do Sistema de Gestão'
  Set-Location $WebDir
  $env:VITE_SITE_URL = $cfg.siteUrl
  Invoke-Native npm $npmCi
  Invoke-Native npm @('run', 'build')
} finally {
  Pop-Location
}

Write-Step 'Iniciando os processos (PM2)'
if (-not (Test-Path $Pm2Cmd)) { throw 'PM2 não encontrado: rode o install.ps1' }
# cria os que faltam e reinicia os demais com código e variáveis novos; save guarda para o próximo boot
Invoke-Pm2 @('startOrRestart', $Ecosystem, '--update-env')
Invoke-Pm2 @('save')

Write-Step 'Verificação'
Start-Sleep -Seconds 5
$ok = (Test-Health 'http://127.0.0.1:3002/api/health') -and (Test-Health 'http://127.0.0.1:3001/api/health')
& $Pm2Cmd list
if (-not $ok) { Write-Warning "Alguma API não respondeu. Veja: pm2 logs  (ou os arquivos em $(Join-Path $DataDir 'logs'))"; exit 1 }
Write-Host "Publicado: $($cfg.appUrl)" -ForegroundColor Green
