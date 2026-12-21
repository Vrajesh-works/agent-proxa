# Installs the Proxa Connector for the current Windows user (no admin needed).
# Registers a Chrome native messaging host so the Proxa extension can use the model tools you are signed in to:
# Claude Code, Codex CLI or Gemini CLI.
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$name = 'com.proxa.connector'
$extId = (Get-Content (Join-Path $here 'extension-id.json') -Raw | ConvertFrom-Json).id

$node = @("$env:ProgramFiles\nodejs\node.exe", "C:\nvm4w\nodejs\node.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $node) { $node = (Get-Command node.exe -All -ErrorAction SilentlyContinue | Where-Object { $_.Source -notmatch '\\.aside\\' } | Select-Object -First 1).Source }
if (-not $node) { Write-Error 'Node.js is required (https://nodejs.org). Install it and run this again.' }

$bat = Join-Path $here 'host.bat'
"@echo off`r`n`"$node`" `"$(Join-Path $here 'host.js')`" %*" | Set-Content -Encoding ASCII $bat

$manifest = [ordered]@{
  name = $name
  description = 'Proxa Connector: lets the Proxa extension use your own Claude Code, Codex CLI or Gemini CLI sign-in'
  path = $bat
  type = 'stdio'
  allowed_origins = @("chrome-extension://$extId/")
}
$mf = Join-Path $here "$name.json"
$manifest | ConvertTo-Json | Set-Content -Encoding UTF8 $mf

$roots = @('HKCU:\Software\Google\Chrome\NativeMessagingHosts',
           'HKCU:\Software\Microsoft\Edge\NativeMessagingHosts',
           'HKCU:\Software\Chromium\NativeMessagingHosts',
           'HKCU:\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts')
foreach ($r in $roots) {
  $k = Join-Path $r $name
  New-Item -Path $k -Force | Out-Null
  Set-Item -Path $k -Value $mf
}
Write-Host "Proxa Connector installed for extension $extId"
$found = @('claude', 'codex', 'gemini') | Where-Object { Get-Command $_ -ErrorAction SilentlyContinue }
if (-not $found) { Write-Host 'No model tool found. Install Claude Code, Codex CLI or Gemini CLI and sign in, then connect it in Proxa, Profile, Models.' }
else { Write-Host "Found: $($found -join ', '). Restart Chrome if it was open." }

