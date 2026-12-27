[CmdletBinding()]
param([string]$VaultPath)
$ErrorActionPreference = 'Stop'
if (-not $VaultPath) { $VaultPath = Read-Host 'Enter the absolute path to your Obsidian PersonalKnowledgeHub Vault root' }
$Resolved = Resolve-Path -LiteralPath $VaultPath -ErrorAction Stop
$Vault = $Resolved.Path
if (-not (Test-Path (Join-Path $Vault '.obsidian'))) {
    throw "This folder does not contain .obsidian and may not be the Vault root: $Vault"
}
$ConfigDir = Join-Path $env:LOCALAPPDATA 'ThoughtHub\P4'
New-Item -ItemType Directory -Force -Path $ConfigDir | Out-Null
$Config = [ordered]@{ vault_path = $Vault; configured_at = (Get-Date).ToString('o') }
$Config | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $ConfigDir 'settings.json') -Encoding UTF8
Write-Host "Vault path saved to $ConfigDir\settings.json" -ForegroundColor Green
Write-Host 'No API keys, tokens, or browser credentials were stored.' -ForegroundColor Cyan
