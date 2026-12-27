[CmdletBinding(SupportsShouldProcess=$true, ConfirmImpact='Medium')]
param(
    [Parameter(Mandatory=$true)][string]$OutputDir,
    [Parameter(Mandatory=$true)][ValidatePattern('^task_[A-Za-z0-9_-]+$')][string]$TaskId,
    [string]$VaultPath
)
$ErrorActionPreference = 'Stop'
$Output = (Resolve-Path -LiteralPath $OutputDir -ErrorAction Stop).Path
if (-not $VaultPath) {
    $ConfigPath = Join-Path $env:LOCALAPPDATA 'ThoughtHub\P4\settings.json'
    if (-not (Test-Path $ConfigPath)) { throw 'Vault not configured. Run scripts\configure_vault.ps1 first or pass -VaultPath.' }
    $Config = Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json
    $VaultPath = [string]$Config.vault_path
}
$Vault = (Resolve-Path -LiteralPath $VaultPath -ErrorAction Stop).Path
if (-not (Test-Path (Join-Path $Vault '.obsidian'))) { throw "Not an Obsidian Vault root: $Vault" }
$Target = Join-Path $Vault (Join-Path '90_Artifacts\ContentAssets' $TaskId)
if (Test-Path $Target) { throw "Target already exists; refusing to overwrite: $Target" }
New-Item -ItemType Directory -Force -Path $Target | Out-Null
foreach ($Name in @('slides','source')) {
    $Source = Join-Path $Output $Name
    if (Test-Path $Source) { Copy-Item -LiteralPath $Source -Destination $Target -Recurse }
}
foreach ($Name in @('deck.json','preview.html','render_report.json')) {
    $Source = Join-Path $Output $Name
    if (Test-Path $Source) { Copy-Item -LiteralPath $Source -Destination $Target }
}
$Relative = "90_Artifacts/ContentAssets/$TaskId"
$Files = Get-ChildItem -LiteralPath $Target -Recurse -File
Write-Host "Synced $($Files.Count) files to Vault: $Relative" -ForegroundColor Green
Write-Host 'Use this path in the final content_package Artifact:' -ForegroundColor Cyan
Write-Host "![[${Relative}/slides/slide_01.png]]"
