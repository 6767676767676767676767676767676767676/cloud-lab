# SPDX-License-Identifier: GPL-3.0-or-later
# MeguLitDump32/64.dll from the checkout's own sources, in place of the published pack: that one can be older than its sources.
#   build-dump.ps1 -Source <checkout> -Out <folder>   compile both
#   build-dump.ps1 -Source <checkout> -App <MeguLit folder>   put the compiled ones where MeguLit looks for the pack
param([Parameter(Mandatory)][string]$Source, [string]$Out, [string]$App)
$ErrorActionPreference = 'Stop'
$Source = (Resolve-Path $Source).Path
if ($Out) {
  $env:MEGULIT_VS = Join-Path (& "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -property installationPath) 'Common7\Tools\VsDevCmd.bat'
  $env:MEGULIT_VS_X86 = 'none' # the same compiler for both
  cmd /c "`"$Source\native\runtimedump\build.cmd`""; if ($LASTEXITCODE) { throw "build.cmd failed ($LASTEXITCODE)" }
  New-Item -ItemType Directory -Force "$Out\native" | Out-Null
  foreach ($bit in '32', '64') { Copy-Item "$Source\native\MeguLitDump$bit.dll" "$Out\native" }
  Get-ChildItem "$Out\native" | ForEach-Object { "$($_.Name) $($_.Length)" }
  exit 0
}
$to = (New-Item -ItemType Directory -Force "$App\runtime\runtime-dump").FullName
foreach ($bit in '32', '64') { Move-Item "$App\native\MeguLitDump$bit.dll" $to -Force }
$m = [regex]::Match([IO.File]::ReadAllText("$Source\native\HookBridge.cs"), 'MinDumpContract\s*=\s*(\d+)'); if (-not $m.Success) { throw 'MinDumpContract is not in HookBridge.cs' }
[IO.File]::WriteAllText("$to\pack.json", (@{ pack = 'runtime-dump'; version = 'source'; contract = [int]$m.Groups[1].Value; commit = "$(git -C $Source rev-parse --short HEAD)" } | ConvertTo-Json -Compress))
Get-ChildItem $to | ForEach-Object { "$($_.Name) $($_.Length)" }
