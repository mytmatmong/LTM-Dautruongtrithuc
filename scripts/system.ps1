[CmdletBinding()]
param(
    [Parameter(Mandatory, Position=0)]
    [ValidateSet('start','stop','health','start-backend','stop-backend','start-gateway','start-frontend')]
    [string]$Action,
    [ValidatePattern('^($|/[A-Za-z0-9_./-]+)$')]
    [string]$RemoteRoot = '',
    [string]$SshTarget = '',
    [string]$Bind = '',
    [string]$TcpHost = '',
    [ValidateRange(0,65535)][int]$TcpPort = 0,
    [ValidateRange(0,65535)][int]$GatewayPort = 0,
    [ValidateRange(0,65535)][int]$WebPort = 0,
    [switch]$Development
)
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
. (Join-Path $PSScriptRoot 'load-env.ps1')

if ([string]::IsNullOrWhiteSpace($RemoteRoot)) {
    $RemoteRoot = if ($env:ARENA_REMOTE_ROOT) { $env:ARENA_REMOTE_ROOT } else { '/home/van/LTM-Arena100' }
}
if ([string]::IsNullOrWhiteSpace($SshTarget)) {
    $SshTarget = if ($env:ARENA_SSH_TARGET) { $env:ARENA_SSH_TARGET } else { 'van@192.168.56.102' }
}
if ([string]::IsNullOrWhiteSpace($Bind)) {
    $Bind = if ($env:ARENA_BIND_IP) { $env:ARENA_BIND_IP } else { '192.168.56.102' }
}
if ([string]::IsNullOrWhiteSpace($TcpHost)) {
    $TcpHost = if ($env:ARENA_TCP_HOST) { $env:ARENA_TCP_HOST } else { '192.168.56.102' }
}
if ($TcpPort -eq 0) {
    $TcpPort = if ($env:ARENA_TCP_PORT) { [int]$env:ARENA_TCP_PORT } else { 8080 }
}
if ($GatewayPort -eq 0) {
    $GatewayPort = if ($env:ARENA_GATEWAY_PORT) { [int]$env:ARENA_GATEWAY_PORT } else { 3001 }
}
if ($WebPort -eq 0) {
    $WebPort = if ($env:ARENA_WEB_PORT) { [int]$env:ARENA_WEB_PORT } else { 5173 }
}

$project = (Split-Path -Parent $PSScriptRoot).TrimEnd('\', '/')
$origin = "http://127.0.0.1:$WebPort"
$url = "ws://127.0.0.1:$GatewayPort/ws"
$runtime = Join-Path $project "build/managed/$GatewayPort-$WebPort"
New-Item -ItemType Directory -Force -Path $runtime | Out-Null
$node = (Get-Command node.exe).Source
$gatewayRoot = Join-Path $project 'gateway'
$frontendRoot = Join-Path $project 'frontend'
$sshFlags = @('-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=8')

function Backend([string]$command) {
    ssh @sshFlags $SshTarget "bash '$RemoteRoot/deploy/backend.sh' '$command' '$RemoteRoot' '$Bind' '$TcpPort'"
    if ($LASTEXITCODE -ne 0) { throw "Backend $command failed, exit $LASTEXITCODE" }
}

function Probe([string]$mode, [string]$name, [int]$portNumber) {
    Push-Location $project
    try {
        & $node 'scripts/probe-upstream.mjs' $mode $name $portNumber $origin
        if ($LASTEXITCODE -ne 0) { throw "$mode business probe failed at ${name}:$portNumber" }
    } finally {
        Pop-Location
    }
}

function Request-Http([string]$address) {
    Invoke-WebRequest -UseBasicParsing -Uri $address -TimeoutSec 2
}

function Wait-Http([string]$address, [Diagnostics.Process]$process) {
    for ($attempt=0; $attempt -lt 50; $attempt++) {
        if ($process.HasExited) { throw "Managed process exited, see $runtime" }
        try { if ((Request-Http $address).StatusCode -eq 200) { return } } catch {}
        Start-Sleep -Milliseconds 150
    }
    throw "HTTP not ready at $address"
}

function Get-Owned([string]$service) {
    $record = Join-Path $runtime "$service.json"
    if (!(Test-Path -LiteralPath $record)) { return }
    $saved = Get-Content -LiteralPath $record -Raw | ConvertFrom-Json
    $process = Get-Process -Id $saved.id -ErrorAction SilentlyContinue
    if ($process -and $process.Path -eq $node -and $process.StartTime.ToUniversalTime().Ticks.ToString() -eq $saved.ticks) {
        return $process
    }
}

function Start-Managed([string]$service, [string]$directory, [string]$checkUrl, [string]$mode) {
    if ($running = Get-Owned $service) {
        $settings = Get-Content -LiteralPath (Join-Path $runtime "$service.json") -Raw | ConvertFrom-Json
        if ($settings.mode -ne $mode -or $settings.tcp -ne "${TcpHost}:$TcpPort") { throw "$service already runs with different settings" }
        Wait-Http $checkUrl $running
        Write-Output "$service already running, PID $($running.Id)"
        return
    }
    try { $existing = Request-Http $checkUrl } catch { $existing = $_.Exception.Response }
    if ($existing) { throw "$service HTTP port belongs to an unmanaged process" }
    $stop = Join-Path $runtime "$service.stop"
    if (Test-Path -LiteralPath $stop) { Remove-Item -LiteralPath $stop }
    $entryRel = '../scripts/managed-node.mjs'
    $stopRel = "../build/managed/$GatewayPort-$WebPort/$service.stop"
    $parameters = @{
        WindowStyle='Hidden'; PassThru=$true; FilePath=$node; WorkingDirectory=$directory
        ArgumentList=@('--env-file-if-exists=.env', $entryRel, $mode, $stopRel)
        RedirectStandardOutput=(Join-Path $runtime "$service.log")
        RedirectStandardError=(Join-Path $runtime "$service.err.log")
    }
    $process = Start-Process @parameters
    @{ id=$process.Id; ticks=$process.StartTime.ToUniversalTime().Ticks.ToString(); mode=$mode; tcp="${TcpHost}:$TcpPort" } |
        ConvertTo-Json | Set-Content -LiteralPath (Join-Path $runtime "$service.json") -Encoding Ascii
    Wait-Http $checkUrl $process
    Write-Output "$service started, PID $($process.Id)"
}

function Stop-Managed([string]$service) {
    if ($process = Get-Owned $service) {
        New-Item -ItemType File -Path (Join-Path $runtime "$service.stop") -Force | Out-Null
        if (!$process.WaitForExit(12000)) { throw "$service shutdown timed out, see $runtime" }
        if ($null -ne $process.ExitCode -and $process.ExitCode -ne 0) {
            throw "$service exited with code $($process.ExitCode)"
        }
        $final = Get-Content -LiteralPath (Join-Path $runtime "$service.log") -Tail 1 | ConvertFrom-Json
        if ($final.event -ne 'stopped') { throw "$service did not confirm graceful shutdown, see $runtime" }
        Write-Output "$service stopped"
    }
}

function Start-Gateway {
    if (!(Test-Path "$gatewayRoot/dist/index.js") -or !(Test-Path "$gatewayRoot/node_modules/ws/package.json") -or
        !(Test-Path "$gatewayRoot/package-lock.json")) { throw 'Gateway needs npm ci and npm run build' }
    Probe tcp $TcpHost $TcpPort
    $env:GATEWAY_HOST='127.0.0.1'
    $env:GATEWAY_PORT="$GatewayPort"
    $env:TCP_HOST=$TcpHost
    $env:TCP_PORT="$TcpPort"
    $env:ALLOWED_ORIGINS="http://localhost:$WebPort,$origin"
    $env:MAX_CONNECTIONS='100'
    $env:WS_MAX_PAYLOAD='65535'
    $env:TCP_CONNECT_TIMEOUT_MS='3000'
    $env:QUEUE_BYTES='262144'
    $env:WS_HEARTBEAT_MS='15000'
    $env:REQUESTS_PER_SECOND='30'
    Start-Managed 'gateway' $gatewayRoot "http://127.0.0.1:$GatewayPort/health" 'gateway'
    Probe ws '127.0.0.1' $GatewayPort
}

function Start-Frontend {
    if (!(Test-Path "$frontendRoot/node_modules/vite/package.json") -or
        !(Test-Path "$frontendRoot/package-lock.json")) { throw 'Frontend needs npm ci' }
    if (!$Development) {
        $bundle = Get-ChildItem -Path "$frontendRoot/dist/assets" -Filter '*.js' -File -ErrorAction SilentlyContinue
        if (!$bundle -or !($bundle | Select-String -SimpleMatch $url -Quiet)) {
            throw "Build frontend first with VITE_WS_URL=$url"
        }
    }
    Probe ws '127.0.0.1' $GatewayPort
    $env:VITE_WS_URL=$url
    $env:ARENA_FRONTEND_PORT="$WebPort"
    $mode = if ($Development) { 'development' } else { 'frontend' }
    Start-Managed 'frontend' $frontendRoot "$origin/login" $mode
    Write-Output $origin
}

$lock = [IO.File]::Open((Join-Path $runtime 'manager.lock'), 'OpenOrCreate', 'Write', 'None')
try {
    switch ($Action) {
        'start' { Backend start; Start-Gateway; Start-Frontend }
        'stop' { Backend can-stop; Stop-Managed frontend; Stop-Managed gateway; Backend stop }
        'start-backend' { Backend start }
        'stop-backend' { Backend stop }
        'start-gateway' { Start-Gateway }
        'start-frontend' { Start-Frontend }
        'health' {
            ssh @sshFlags $SshTarget "uptime; free -m; df -h '$RemoteRoot'"
            if ($LASTEXITCODE -ne 0) { throw 'SSH health failed' }
            Backend status
            Probe tcp $TcpHost $TcpPort
            $health = Request-Http "http://127.0.0.1:$GatewayPort/health"
            Write-Output "Gateway HTTP $($health.StatusCode)"
            Probe ws '127.0.0.1' $GatewayPort
            $web = Request-Http "$origin/login"
            Write-Output "Frontend HTTP $($web.StatusCode) at $origin"
        }
    }
} finally {
    $lock.Dispose()
}
