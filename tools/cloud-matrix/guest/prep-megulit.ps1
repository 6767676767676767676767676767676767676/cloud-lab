# SPDX-License-Identifier: GPL-3.0-or-later
# Prepare a MeguLit test copy inside a test machine (C:\MeguLit by default): own root, no network for its programs.
$App = $env:MVM_APP; if (-not $App) { $App = 'C:\MeguLit' }
$data = Join-Path $App 'data'
# The copy must treat its own folder as root.
$rel = Join-Path $data 'megulit-relocation.json'
if (Test-Path $rel) {
    $j = Get-Content $rel -Raw | ConvertFrom-Json
    $j.root = $App
    [IO.File]::WriteAllText($rel, ($j | ConvertTo-Json -Compress), (New-Object Text.UTF8Encoding($false)))
}
# MVM_OWN_TEXT=1: also turn on MeguLit's own text output for web and Unity engine paths (off in released builds).
New-Item -ItemType Directory -Force $data | Out-Null
$pf = Join-Path $data 'preferences.json'
$p = if (Test-Path $pf) { Get-Content $pf -Raw | ConvertFrom-Json } else { [pscustomobject]@{} }
$p | Add-Member -NotePropertyName ownTextOutput -NotePropertyValue ($env:MVM_OWN_TEXT -eq '1') -Force
[IO.File]::WriteAllText($pf, ($p | ConvertTo-Json -Depth 20), (New-Object Text.UTF8Encoding($false)))
# The first-run tour lies over the game and takes the clicks: this copy has seen it.
$ui = Join-Path $data 'ui-state.json'
if (-not (Test-Path $ui)) { [IO.File]::WriteAllText($ui, '{"megulit-onboarding":"{\"stopped\":true,\"seen\":true}"}', (New-Object Text.UTF8Encoding($false))) }
# The service process (runtime\node.exe) may go out, for machine translation: how a translation is laid out is part of the test. The relay stays off
# (mrig.cjs: MEGULIT_RELAY_BASE=off, MEGULIT_OFFLINE=1), so nothing is uploaded. Every other program in the copy is blocked.
Get-NetFirewallRule -DisplayName 'mvm-block-megulit-*' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
$i = 0
Get-ChildItem $App -Recurse -Filter *.exe | Where-Object { $_.FullName -ne (Join-Path $App 'runtime\node.exe') } | ForEach-Object {
    $i++
    New-NetFirewallRule -DisplayName "mvm-block-megulit-$i" -Direction Outbound -Program $_.FullName -Action Block | Out-Null
}
"prepared $App ; outbound blocked for $i programs"
