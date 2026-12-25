[CmdletBinding()]
param(
    [ValidatePattern('^($|/[A-Za-z0-9_./-]+)$')]
    [string]$RemoteRoot = '',
    [string]$SshTarget = '',
    [switch]$InstallBank,
    [switch]$DryRun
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

$project = (Split-Path -Parent $PSScriptRoot).TrimEnd('\', '/')
$machine = $SshTarget
$flags = @('-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=8')
function Assert-Exit([string]$action) {
    if ($LASTEXITCODE -ne 0) { throw "$action failed with exit $LASTEXITCODE" }
}

Push-Location $project
try {
    if ((git branch --show-current) -ne 'develop/arena100-v1.3') { throw 'Expected develop/arena100-v1.3' }
    git -c core.safecrlf=false diff --check
    Assert-Exit 'git diff --check'
    $managed = @('scripts/backend.sh','scripts/database.py','scripts/install-release.sh')
    $sources = @('vb/include','vb/src','vb/tests','vb/scripts')
    $source = @(Get-ChildItem -LiteralPath $sources -File -Recurse |
        Where-Object { $_.Extension -in '.h','.c','.py','.sql' -and $_.FullName -notmatch '__pycache__' } |
        ForEach-Object { $_.FullName.Substring($project.Length + 1).Replace('\','/') })
    $files = @($source + @('vb/Makefile','vb/run_e2e.sh','vb/run_lobby_e2e.py') + $managed | Sort-Object)
    if (!$files -or !($files -contains 'vb/src/server/main.c')) { throw 'Incomplete backend source' }
    $bank = 'vb/data/questions.json'
    $bankSha = '67f31461d803ccd77ce119096880ea5494bf324febb35fc25b1c3829d07d3667'
    if ($InstallBank -and (Get-FileHash -Algorithm SHA256 -LiteralPath $bank).Hash.ToLowerInvariant() -ne $bankSha) {
        throw 'Official bank SHA-256 differs from the approved Prompt 18B handover'
    }
    if ($DryRun) {
        Write-Output "Remote root $RemoteRoot, $($files.Count) release inputs, install bank=$InstallBank"
        $files
        return
    }
    $transferRel = 'build/deploy-' + [guid]::NewGuid().ToString('N')
    $transfer = Join-Path $project $transferRel
    New-Item -Path $transfer -ItemType Directory -Force | Out-Null
    $manifestRel = "$transferRel/backend.sha256"
    $manifest = Join-Path $project $manifestRel
    $lines = $files | ForEach-Object { (Get-FileHash -Algorithm SHA256 -LiteralPath $_).Hash.ToLowerInvariant() + '  ' + $_ }
    [IO.File]::WriteAllText($manifest, ($lines -join "`n") + "`n", [Text.Encoding]::ASCII)
    $listRel = "$transferRel/files.txt"
    $list = Join-Path $project $listRel
    [IO.File]::WriteAllText($list, ($files -join "`n") + "`n", [Text.Encoding]::ASCII)
    $archiveRel = "$transferRel/backend.tar"
    tar.exe -cf $archiveRel -T $listRel
    Assert-Exit 'Create source bundle'
    $staging = ssh @flags $machine "set -eu; umask 077; mkdir -p -- '$RemoteRoot'; mktemp -d '$RemoteRoot/.incoming.XXXXXXXX'"
    Assert-Exit 'SSH preflight'
    if ($staging -notmatch ('^' + [regex]::Escape($RemoteRoot) + '/\.incoming\.[A-Za-z0-9]+$')) { throw 'Invalid staging path' }
    scp -q @flags $archiveRel $manifestRel "${machine}:${staging}/"
    Assert-Exit 'Transfer source'
    if ($InstallBank) {
        $checksumRel = "$transferRel/questions.sha256"
        $checksum = Join-Path $project $checksumRel
        [IO.File]::WriteAllText($checksum, "$bankSha  questions.json`n", [Text.Encoding]::ASCII)
        scp -q @flags $bank $checksumRel "${machine}:${staging}/"
        Assert-Exit 'Transfer private question bank'
    }
    ssh @flags $machine "set -eu; umask 077; cd '$staging'; tar -xf backend.tar; bash scripts/install-release.sh '$RemoteRoot'"
    Assert-Exit 'Verify and build backend release'
} finally {
    Pop-Location
}
