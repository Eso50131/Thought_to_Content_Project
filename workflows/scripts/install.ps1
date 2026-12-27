[CmdletBinding(SupportsShouldProcess=$true)]
param(
    [ValidateSet('all','knowledge','content')][string]$Group = 'all',
    [string]$TargetRoot = (Join-Path $HOME '.agents\skills'),
    [switch]$Force,
    [switch]$Uninstall
)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$SourceRoot = Join-Path $Root 'skills'
$Groups = (Get-Content -Raw -LiteralPath (Join-Path $Root 'manifest.json') | ConvertFrom-Json).groups
$Names = if ($Group -eq 'all') { $Groups.knowledge + $Groups.content } else { $Groups.$Group }
$TargetRoot = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($TargetRoot)
$TargetRoot = [IO.Path]::GetFullPath($TargetRoot).TrimEnd('\','/')
if (!$TargetRoot -or $TargetRoot -eq $SourceRoot -or $TargetRoot.StartsWith("$SourceRoot\",[StringComparison]::OrdinalIgnoreCase)) {
    throw 'Select an installation directory outside the source skills.'
}
$BackupRoot = Join-Path (Split-Path -Parent $TargetRoot) ('ttc-backup\' + [guid]::NewGuid().ToString('N'))
foreach ($Name in $Names) {
    if ($Name -notmatch '^[a-z0-9-]+$') { throw "Invalid skill name: $Name" }
    $Source = Join-Path $SourceRoot $Name
    $Target = Join-Path $TargetRoot $Name
    if (!(Test-Path -LiteralPath (Join-Path $Source 'SKILL.md'))) { throw "Missing source: $Name" }
    if (Test-Path -LiteralPath $Target) {
        if (!$Uninstall -and !$Force) { throw "Already installed: $Name. Review changes before using -Force." }
        if ((Get-Item -LiteralPath $Target).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Refusing link: $Target" }
        $Definition = Join-Path $Target 'SKILL.md'
        if (!(Test-Path -LiteralPath $Definition) -or !(Select-String -LiteralPath $Definition -Pattern "^name:\s*$Name\s*$" -Quiet)) {
            throw "Unexpected files at $Target"
        }
    }
}
$Action = if ($Uninstall) { 'Uninstall and back up' } else { 'Install' }
if (!$PSCmdlet.ShouldProcess($TargetRoot, "$Action $($Names.Count) skills")) { return }
if (!$Uninstall) { New-Item -ItemType Directory -Force -Path $TargetRoot | Out-Null }
foreach ($Name in $Names) {
    $Target = Join-Path $TargetRoot $Name
    if (Test-Path -LiteralPath $Target) {
        New-Item -ItemType Directory -Force -Path $BackupRoot | Out-Null
        Move-Item -LiteralPath $Target -Destination (Join-Path $BackupRoot $Name)
        Write-Host "Archived $Name in $BackupRoot"
    }
    if (!$Uninstall) {
        Copy-Item -LiteralPath (Join-Path $SourceRoot $Name) -Destination $Target -Recurse -Force
        Write-Host "Installed $Name"
    }
}
