# Funções usadas por install.ps1 e deploy.ps1 (Sistema de Gestão no Windows).
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # Invoke-WebRequest fica muito mais rápido sem a barra
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Repo    = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path
$Gestao  = Join-Path $Repo 'gestao'
$ApiDir  = Join-Path $Gestao 'api'
$OsDir   = Join-Path $Gestao 'api-os'
$WebDir  = Join-Path $Gestao 'web'

# Processos no PM2 (ver ecosystem.config.cjs)
$Ecosystem  = Join-Path $PSScriptRoot 'ecosystem.config.cjs'
$NodeApps   = @('gestao-api', 'gestao-os', 'gestao-worker')

function Write-Step([string]$Text) { Write-Host "`n==> $Text" -ForegroundColor Cyan }

function Assert-Admin {
  $id = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
  if (-not $id.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Abra o PowerShell como administrador (botão direito > Executar como administrador).'
  }
}

function Update-SessionPath {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
  $nodeDir = Join-Path $env:ProgramFiles 'nodejs'
  if ((Test-Path $nodeDir) -and ($env:Path -notlike "*$nodeDir*")) { $env:Path += ";$nodeDir" }
}
# Um PowerShell aberto antes da instalação do Node não o enxerga: sempre recarrega o PATH
Update-SessionPath

# Executa um programa de linha de comando e para tudo se ele falhar
function Invoke-Native {
  param([Parameter(Mandatory)][string]$File, [string[]]$Arguments = @())
  # avisos no stderr (npm, prisma) não são erro: vale só o código de saída
  $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { & $File @Arguments } finally { $ErrorActionPreference = $prev }
  if ($LASTEXITCODE -ne 0) { throw "Falhou ($LASTEXITCODE): $File $($Arguments -join ' ')" }
}

# Instaladores com janela (MSI, PostgreSQL) não bloqueiam o PowerShell com "&": espera o fim de verdade
function Test-RdsHost {
  try {
    $ts = Get-CimInstance -Namespace root\cimv2\TerminalServices -ClassName Win32_TerminalServiceSetting -ErrorAction Stop
    return ($ts.TerminalServerMode -eq 1)
  } catch { return $false }
}

function Invoke-Installer {
  param([Parameter(Mandatory)][string]$File, [string[]]$Arguments = @())
  # Outra instalação em andamento segura o Windows Installer e o nosso instalador fica esperando para sempre
  if (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Installer\InProgress') {
    $busy = Get-Process msiexec -ErrorAction SilentlyContinue | Select-Object Id, StartTime | Out-String
    throw "Há outra instalação do Windows Installer em andamento. Termine ou cancele essa instalação e rode de novo.`n$busy"
  }
  $quoted = $Arguments | ForEach-Object { if ($_ -match '\s') { "`"$_`"" } else { $_ } }
  # Servidor com Área de Trabalho Remota (RDS): instalar só no modo de instalação, senão o Windows Installer trava
  $rds = Test-RdsHost
  if ($rds) { & change.exe user /install | Out-Null }
  try {
    $p = Start-Process -FilePath $File -ArgumentList $quoted -Wait -PassThru
  } finally {
    if ($rds) { & change.exe user /execute | Out-Null }
  }
  # 3010 = instalado, reinício recomendado
  if ($p.ExitCode -notin 0, 3010) { throw "Instalador falhou (código $($p.ExitCode)): $File" }
}

function New-Secret([int]$Bytes = 32) {
  $buf = New-Object byte[] $Bytes
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($buf)
  -join ($buf | ForEach-Object { $_.ToString('x2') })
}

# Arquivo de configuração da instalação (domínio, e-mails, caminhos)
$DataDir    = if ($env:ALLIANCA_DATA) { $env:ALLIANCA_DATA } else { 'C:\allianca' }
$ConfigFile = Join-Path $DataDir 'config.json'

# PM2 instalado numa pasta fixa (não no perfil do usuário), para a tarefa de inicialização achá-lo
$Pm2Prefix = Join-Path $DataDir 'pm2-bin'
$Pm2Cmd    = Join-Path $Pm2Prefix 'pm2.cmd'
$env:PM2_HOME = Join-Path $DataDir 'pm2'
$StartupTask = 'Allianca PM2'

function Invoke-Pm2 {
  param([string[]]$Arguments, [switch]$IgnoreErrors)
  if ($IgnoreErrors) {
    $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    try { & $Pm2Cmd @Arguments 2>&1 | Out-Null } finally { $ErrorActionPreference = $prev }
  } else { Invoke-Native $Pm2Cmd $Arguments }
}

function Get-InstallConfig {
  if (-not (Test-Path $ConfigFile)) { throw "Não encontrei $ConfigFile. Rode o install.ps1 primeiro." }
  Get-Content $ConfigFile -Raw -Encoding UTF8 | ConvertFrom-Json
}

# Só administradores e o sistema leem arquivos com senhas
function Protect-File([string]$Path) {
  $perm = if (Test-Path $Path -PathType Container) { '(OI)(CI)F' } else { 'F' }
  & icacls $Path /inheritance:r /grant:r "*S-1-5-32-544:$perm" "*S-1-5-18:$perm" | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "icacls falhou em $Path" }
}

# Lê e altera variáveis de um arquivo .env (formato CHAVE=valor)
function Get-EnvValue([string]$Path, [string]$Key) {
  $line = Get-Content $Path -Encoding UTF8 | Where-Object { $_ -match "^\s*$Key\s*=" } | Select-Object -First 1
  if (-not $line) { return '' }
  ($line -replace "^\s*$Key\s*=\s*", '').Trim().Trim('"').Trim("'")
}

function Set-EnvValue([string]$Path, [string]$Key, [string]$Value) {
  $lines = @(Get-Content $Path -Encoding UTF8)
  $found = $false
  $lines = @($lines | ForEach-Object {
    if ($_ -match "^\s*$Key\s*=") { $found = $true; "$Key=$Value" } else { $_ }
  })
  if (-not $found) { $lines += "$Key=$Value" }
  [IO.File]::WriteAllLines($Path, [string[]]$lines, (New-Object Text.UTF8Encoding $false))
}

function Find-Psql {
  $psql = Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\psql.exe' -ErrorAction SilentlyContinue |
    Sort-Object { [int]($_.Directory.Parent.Name -replace '\D', '') } -Descending | Select-Object -First 1
  if (-not $psql) { throw 'psql.exe não encontrado em C:\Program Files\PostgreSQL' }
  $psql.FullName
}

function Test-Health([string]$Url) {
  try {
    $r = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 10
    Write-Host ("  {0}  {1}" -f $r.StatusCode, $Url) -ForegroundColor Green
    return $true
  } catch {
    Write-Host "  FALHOU  $Url  ($($_.Exception.Message))" -ForegroundColor Red
    return $false
  }
}
