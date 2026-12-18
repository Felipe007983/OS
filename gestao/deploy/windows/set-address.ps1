<#
.SYNOPSIS
  Troca o endereço do Sistema de Gestão. PowerShell como administrador:
    powershell -ExecutionPolicy Bypass -File C:\allianca\app\gestao\deploy\windows\set-address.ps1
.DESCRIPTION
  Sem parâmetros, usa o IP deste servidor na rede interna (ex.: https://192.168.0.10): acesso só de dentro,
  com certificado HTTPS emitido pelo próprio Caddy (não precisa de portas abertas no roteador).
  Com -Address alliancasafety.ddns.net, volta ao acesso pela internet (Let's Encrypt).
  Atualiza C:\allianca\config.json, APP_ORIGIN (api) e APP_BASE_URL (api-os) e reinicia os processos.
.PARAMETER Address
  IP ou nome pelo qual o sistema será acessado. Vazio = IP da rede interna deste servidor.
#>
param([string]$Address = '')

. (Join-Path $PSScriptRoot 'common.ps1')
Assert-Admin

if (-not $Address) {
  $net = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1
  if (-not $net) { throw 'Não encontrei o IP da rede interna. Informe com -Address 192.168.x.x' }
  $Address = @($net.IPv4Address)[0].IPAddress
}
$AppUrl = "https://$Address"

Write-Step "Endereço: $AppUrl"
$cfg = Get-InstallConfig
$cfg.domain = $Address
$cfg.appUrl = $AppUrl
$cfg | ConvertTo-Json | Set-Content $ConfigFile -Encoding UTF8

Set-EnvValue (Join-Path $ApiDir '.env') 'APP_ORIGIN' $AppUrl
Set-EnvValue (Join-Path $OsDir '.env') 'APP_BASE_URL' "`"$AppUrl`""

Write-Step 'Reiniciando os processos (PM2)'
Invoke-Pm2 @('startOrRestart', $Ecosystem, '--update-env')
Invoke-Pm2 @('save')

# IP ou localhost: o Caddy usa a autoridade certificadora própria. Confiar nela neste servidor
# e deixar uma cópia para instalar nos outros computadores da rede.
$isInternal = ($Address -eq 'localhost') -or ($Address -as [Net.IPAddress])
if ($isInternal) {
  Write-Step 'Certificado interno'
  $root = Join-Path $DataDir 'caddy\caddy\pki\authorities\local\root.crt'
  try { Invoke-WebRequest -Uri $AppUrl -UseBasicParsing -TimeoutSec 15 | Out-Null } catch { }   # faz o Caddy emitir
  for ($i = 0; $i -lt 15 -and -not (Test-Path $root); $i++) { Start-Sleep -Seconds 2 }
  if (Test-Path $root) {
    Import-Certificate -FilePath $root -CertStoreLocation Cert:\LocalMachine\Root | Out-Null
    $copy = Join-Path $DataDir 'certificado-gestao.crt'
    Copy-Item $root $copy -Force
    Write-Host "  confiável neste servidor. Para os outros computadores: $copy"
  } else {
    Write-Warning "O Caddy ainda não gerou o certificado. Veja C:\allianca\logs\caddy.err.log"
  }
}

Write-Step 'Verificação'
Test-Health "$AppUrl/api/health" | Out-Null
Write-Host "`nAcesse: $AppUrl" -ForegroundColor Green
