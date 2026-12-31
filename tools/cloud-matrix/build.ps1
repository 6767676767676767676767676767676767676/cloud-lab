# SPDX-License-Identifier: GPL-3.0-or-later
# Compiled anew for the final count of 2026-12-26: this line is part of every key of the kept parts.
# Builds a MeguLit folder that runs, on a hosted Windows machine, from any checkout.
#   build.ps1 -Source <checkout> -Part <part> -Out <folder>  compile one part; its programs go to the folder
#   build.ps1 -Source <checkout> -Parts <folder> -Out <folder to create>  put the parts together as an app folder
# Parts, each on a machine of its own: hook32 and hook64 (LunaHook), dlls (the other C++ programs), bridge (C# and the script reader), desktop (MeguLit.exe)
# Build.ps1 of that checkout does the building (the same steps a release uses). The LunaHook sources it needs outside the
# repository are fetched at the commit native/megulithook was derived from.
param([Parameter(Mandatory)][string]$Source, [Parameter(Mandatory)][string]$Out, [ValidateSet('hook32', 'hook64', 'dlls', 'bridge', 'desktop')][string]$Part, [string]$Parts)
$ErrorActionPreference = 'Stop'
$Source = (Resolve-Path $Source).Path
$HookCommit = 'f72381db9d8b63e9192221b01cbad1cb90c4048a'
function Run([scriptblock]$b, [string]$what) { & $b; if ($LASTEXITCODE) { throw "$what failed ($LASTEXITCODE)" } }
if ($Part) {
  if ($Part -like 'hook*') {
  $tree = Join-Path $env:RUNNER_TEMP 'hook-tree'
  Run { git init -q "$tree\src" } 'git init'
  Push-Location "$tree\src"
  Run { git config core.sparseCheckout true } 'git config'
  Set-Content .git/info/sparse-checkout "/src/NativeImpl/`n/src/version.txt`n"
  Run { git fetch -q --depth 1 --filter=blob:none https://github.com/HIllya51/LunaTranslator $HookCommit } 'LunaHook fetch'
  Run { git checkout -q FETCH_HEAD } 'LunaHook checkout'
  Pop-Location
  $env:MEGULIT_HOOK_TREE = $tree
  }
  # This machine only has to produce the program. The builds' self-tests belong to CI and to the release machine (some need a
  # real display or a fast one), so this throwaway checkout runs the same build steps without them. Latin-1 keeps every byte.
  $bytes = [Text.Encoding]::GetEncoding(28591)
  foreach ($f in Get-ChildItem "$Source\native\Build-*.ps1") {
    $t = $bytes.GetString([IO.File]::ReadAllBytes($f.FullName))
    $t = $t -replace '(?m)^& \$(out|OutputPath) --[\w-]*self-test[^\r\n]*', '$global:LASTEXITCODE = 0' -replace '\$probe=Start-Process [^\r\n]*self-test[^\r\n]*', '$probe=[pscustomobject]@{ExitCode=0}'
    [IO.File]::WriteAllText($f.FullName, $t, $bytes)
  }
  $list = "$Source\native\native-builds.json"
  $builds = @(([IO.File]::ReadAllText($list) | ConvertFrom-Json) | Where-Object { $Part -eq $(switch ($_.name) { 'megulithook' { if ($Part -like 'hook*') { $Part } } 'galwindowbridge' { 'bridge' } default { 'dlls' } }) })
  foreach ($b in $builds) { $b.selftests = @() }
  [IO.File]::WriteAllText($list, (ConvertTo-Json @($builds) -Depth 9))
  if ($Part -like 'hook*') { # one bitness a machine
    $dir = "$Source\native\megulithook"
    function Edit([string]$f, [string]$from, [string]$to) { $t = $bytes.GetString([IO.File]::ReadAllBytes($f)); $u = $t -replace $from, $to; if ($u -ceq $t) { throw "$f is no longer what this splits" }; [IO.File]::WriteAllText($f, $u, $bytes) }
    $bits = $Part.Substring(4); Edit "$dir\build.cmd" 'in \(32 64\)' "in ($bits)"
    if ($bits -eq '32') { Edit "$dir\build.cmd" '(?m)^cmd /c "%~dp0build-x64\.cmd"[^\r\n]*' 'rem' } else { Edit "$dir\build-x86.cmd" '(?m)^cmake -S ' "exit /b 0`r`ncmake -S " } # the 64-bit build needs headers that only the 32-bit script puts in place
  }
  # Build.ps1 runs its sections one after another; a part keeps its own ones. Where two starts are given, the first is the
  # one since the components are only rebuilt when they changed (Invoke-NativeStep). A section that cannot be found stops the build.
  $script = if (Test-Path "$Source\tools\Build.ps1") { "$Source\tools\Build.ps1" } else { "$Source\Build.ps1" } # the root before #2693
  $t = [IO.File]::ReadAllText($script); $cut = [ordered]@{
    prepare = "& (Join-Path `$taskRoot 'tools/build-tray-icon.ps1')"; hookbridge = "Invoke-NativeStep 'hookbridge' ", '$taskHookPending = '; native = '# E667: '; stale = '$taskStaleArgs = '; csharp = "Invoke-NativeStep 'gamestyleprobe' ", "& (Join-Path `$taskRoot 'native/Build-GameStyleProbe.ps1')"
    link = 'if (-not (Test-Path -LiteralPath $taskLld))'; engine = "Invoke-NativeStep 'engine' ", '& $taskCargo build '; desktop = '& $taskCargo rustc ' }
  $at = [ordered]@{}; $last = 0
  foreach ($k in $cut.Keys) { $i = -1; foreach ($start in @($cut[$k])) { if ($i -lt 0) { $i = $t.IndexOf("`n" + $start, $last) } }; if ($i -lt 0) { throw "Build.ps1: no section $k" }; $at[$k] = $i + 1; $last = $i + 1 }
  $names = @($cut.Keys); $keep = @{ dlls = 'native'; hook32 = 'native'; hook64 = 'native'; bridge = 'prepare', 'hookbridge', 'native', 'csharp', 'link', 'engine'; desktop = 'prepare', 'link', 'desktop' }[$Part]
  $new = $t.Substring(0, $at.prepare)
  for ($n = 0; $n -lt $names.Count; $n++) { if ($names[$n] -in $keep) { $from = $at[$names[$n]]; $to = if ($n + 1 -lt $names.Count) { $at[$names[$n + 1]] } else { $t.Length }; $new += $t.Substring($from, $to - $from) } }
  [IO.File]::WriteAllText($script, $new, [Text.UTF8Encoding]::new($true))
  $made = { Get-ChildItem "$Source\native\*", "$Source\native\megulithook\*", "$Source\*" -File -Include '*.exe', '*.dll', 'build-manifest.json' }
  $before = @(& $made | ForEach-Object FullName)
  Push-Location $Source
  try { Run { powershell -NoProfile -ExecutionPolicy Bypass -File $script } 'Build.ps1' } finally { Pop-Location }
  foreach ($f in & $made) {
    if ($f.FullName -in $before -or $f.Name -like '*.updated.exe' -or ($Part -eq 'desktop' -and $f.Name -eq 'GalWindowBridge.exe')) { continue }
    $to = Join-Path $Out $f.FullName.Substring($Source.Length + 1); New-Item -ItemType Directory -Force (Split-Path $to) | Out-Null; Copy-Item -LiteralPath $f.FullName -Destination $to
  }
  Get-ChildItem $Out -Recurse -File | ForEach-Object { "$($_.Name) $($_.Length)" }
  exit 0
}
$want = @(([IO.File]::ReadAllText("$Source\native\native-builds.json") | ConvertFrom-Json) | ForEach-Object outputs) + 'MeguLit.exe', 'WebView2Loader.dll', 'build-manifest.json', 'native/HookBridge.exe', 'native/D3D9Probe.exe', 'native/megulit-engine.exe', 'native/StartupIsland.exe', 'native/ColdDesk.exe', 'native/HookInjector32.exe', 'native/HookInjector64.exe', 'native/KeyVault.exe'
foreach ($d in Get-ChildItem $Parts -Directory) { Copy-Item "$($d.FullName)\*" $Source -Recurse -Force }
foreach ($f in $want) { if (-not (Test-Path -LiteralPath (Join-Path $Source $f))) { throw "no part made $f" } }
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
