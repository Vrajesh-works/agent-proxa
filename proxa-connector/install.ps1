# Installs the Proxa Connector for the current Windows user (no admin needed).
# Registers a Chrome native messaging host so the Proxa extension can use your own Claude Code sign-in.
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
  description = 'Proxa Connector: lets the Proxa extension use your own Claude Code sign-in'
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
$claude = Get-Command claude -ErrorAction SilentlyContinue
if (-not $claude) { Write-Host 'Claude Code not found. Install it (https://claude.com/claude-code), then sign in from Proxa.' }
else { Write-Host 'Claude Code found. Restart Chrome if it was open.' }

