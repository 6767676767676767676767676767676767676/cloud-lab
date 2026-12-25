# SPDX-License-Identifier: GPL-3.0-or-later
# Builds a MeguLit folder that runs, on a hosted Windows machine, from any checkout.
#   build.ps1 -Source <checkout>                          compile
#   build.ps1 -Source <checkout> -Out <folder to create>  put the compiled checkout together as an app folder
# Build.ps1 of that checkout does the building (the same steps a release uses). The LunaHook sources it needs outside the
# repository are fetched at the commit native/megulithook was derived from.
param([Parameter(Mandatory)][string]$Source, [string]$Out)
$ErrorActionPreference = 'Stop'
$Source = (Resolve-Path $Source).Path
$HookCommit = 'f72381db9d8b63e9192221b01cbad1cb90c4048a'
function Run([scriptblock]$b, [string]$what) { & $b; if ($LASTEXITCODE) { throw "$what failed ($LASTEXITCODE)" } }
if (-not $Out) {
  $tree = Join-Path $env:RUNNER_TEMP 'hook-tree'
  Run { git init -q "$tree\src" } 'git init'
  Push-Location "$tree\src"
  Run { git config core.sparseCheckout true } 'git config'
  Set-Content .git/info/sparse-checkout "/src/NativeImpl/`n/src/version.txt`n"
  Run { git fetch -q --depth 1 --filter=blob:none https://github.com/HIllya51/LunaTranslator $HookCommit } 'LunaHook fetch'
  Run { git checkout -q FETCH_HEAD } 'LunaHook checkout'
  Pop-Location
  $env:MEGULIT_HOOK_TREE = $tree
  # This machine only has to produce the program. The builds' self-tests belong to CI and to the release machine (some need a
  # real display or a fast one), so this throwaway checkout runs the same build steps without them. Latin-1 keeps every byte.
  $bytes = [Text.Encoding]::GetEncoding(28591)
  foreach ($f in Get-ChildItem "$Source\native\Build-*.ps1") {
    $t = $bytes.GetString([IO.File]::ReadAllBytes($f.FullName))
    $t = $t -replace '(?m)^& \$(out|OutputPath) --[\w-]*self-test[^\r\n]*', '$global:LASTEXITCODE = 0' -replace '\$probe=Start-Process [^\r\n]*self-test[^\r\n]*', '$probe=[pscustomobject]@{ExitCode=0}'
    [IO.File]::WriteAllText($f.FullName, $t, $bytes)
  }
  $list = "$Source\native\native-builds.json"
  [IO.File]::WriteAllText($list, ($bytes.GetString([IO.File]::ReadAllBytes($list)) -replace '"selftests":\s*\[[^\]]*\]', '"selftests":[]'), $bytes)
  Push-Location $Source
  $script = if (Test-Path tools\Build.ps1) { '.\tools\Build.ps1' } else { '.\Build.ps1' } # the root before #2693
  try { Run { powershell -NoProfile -ExecutionPolicy Bypass -File $script } 'Build.ps1' } finally { Pop-Location }
  exit 0
}
$app = (New-Item -ItemType Directory -Force (Join-Path $Out 'MeguLit')).FullName
Push-Location $Source
try {
  Run { node tools/prepare-reader.cjs } 'prepare-reader'
  Run { node tools/seed-index.cjs } 'seed-index'
  $env:GIT_LITERAL_PATHSPECS = '1'
  $files = @(git -c core.quotepath=off ls-files core services web setup 'The Seed' native/text-detect native/text-erase LICENSE THIRD-PARTY.md)
  $files += 'web/reader/modules/local-font.js', 'The Seed/index.json', 'MeguLit.exe', 'WebView2Loader.dll', 'build-manifest.json'
  $files += @(git -c core.quotepath=off ls-files native) | Where-Object { $_ -match '^native/[^/]+\.(py|rpy|png|json)$' }
  $files += @(Get-ChildItem native -File | Where-Object { $_.Extension -in '.exe', '.dll' } | ForEach-Object { "native/$($_.Name)" })
  $files += 'native/megulithook/MeguLitHook32.dll', 'native/megulithook/MeguLitHook64.dll'
  foreach ($f in $files) {
    $to = Join-Path $app $f; $dir = Split-Path $to
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force $dir | Out-Null }
    Copy-Item -LiteralPath $f -Destination $to
  }
  foreach ($model in 'detect', 'erase') {
    . "./tools/package-text-$model.ps1"
    $tmp = New-Item -ItemType Directory -Force (Join-Path $env:RUNNER_TEMP "model-$model")
    $got = if ($model -eq 'detect') { New-TextDetectReleaseFiles $tmp.FullName } else { New-TextEraseReleaseFiles $tmp.FullName }
    foreach ($n in $got.Keys) { Copy-Item -LiteralPath $got[$n] -Destination (Join-Path $app $n) -Force }
  }
} finally { Pop-Location }
"built $((Get-ChildItem $app -Recurse -File | Measure-Object Length -Sum).Sum / 1MB -as [int]) MB, $((Get-ChildItem "$app\native" -File).Count) native files"
