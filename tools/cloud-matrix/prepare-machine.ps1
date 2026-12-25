# SPDX-License-Identifier: GPL-3.0-or-later
# Turns a fresh hosted Windows machine into a player's PC with MeguLit installed: runtimes old games need, Japanese fonts,
# 1920x1080, MeguLit's runtime packs, no network for MeguLit.  prepare-machine.ps1 -App <MeguLit folder> [-OwnText] [-Fonts]
param([Parameter(Mandatory)][string]$App, [switch]$OwnText, [switch]$Fonts, [switch]$PublishedDump)
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
$App = (Resolve-Path $App).Path
$tmp = New-Item -ItemType Directory -Force (Join-Path $env:RUNNER_TEMP 'prep')
function Step($m) { Write-Host ('[{0:HH:mm:ss}] {1}' -f (Get-Date), $m) }
function Get-Checked($url, $sha, $name) {
  $f = Join-Path $tmp $name
  foreach ($try in 1..3) { curl.exe -sSfL --retry 3 -o $f $url; if (-not $LASTEXITCODE -and (Get-FileHash $f -Algorithm SHA256).Hash -eq $sha) { return $f } }
  throw "$name was not downloaded with its pinned SHA-256"
}
Step 'desktop'
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$desk = Join-Path $PSScriptRoot 'guest\desk.exe'
& $csc /nologo /optimize+ /reference:System.Drawing.dll /reference:System.Web.Extensions.dll "/out:$desk" (Join-Path $PSScriptRoot 'guest\desk.cs'); if ($LASTEXITCODE) { throw 'desk.cs' }
& (Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe') /nologo /platform:x86 "/out:$(Join-Path (Split-Path $desk) 'hang.exe')" (Join-Path $PSScriptRoot 'guest\hang.cs'); if ($LASTEXITCODE) { throw 'hang.cs' }
"minimize`nres`t1920`t1080" | & $desk

Step 'runtimes from Microsoft'
$ms = 'https://download.microsoft.com/download'
$redist = @(
  @("$ms/8/B/4/8B42259F-5D70-43F4-AC2E-4B208FD8D66A/vcredist_x86.EXE", '8648c5fc29c44b9112fe52f9a33f80e7fc42d10f3b5b42b2121542a13e44adfd', '2005x86.exe', '/q'),
  @("$ms/5/D/8/5D8C65CB-C849-4025-8E95-C3966CAFD8AE/vcredist_x86.exe", '8742bcbf24ef328a72d2a27b693cc7071e38d3bb4b9b44dec42aa3d2c8d61d92', '2008x86.exe', '/q'),
  @("$ms/1/6/5/165255E7-1014-4D0A-B094-B6A430A6BFFC/vcredist_x86.exe", '99dce3c841cc6028560830f7866c9ce2928c98cf3256892ef8e6cf755147b0d8', '2010x86.exe', '/q /norestart'),
  @("$ms/1/6/5/165255E7-1014-4D0A-B094-B6A430A6BFFC/vcredist_x64.exe", 'f3b7a76d84d23f91957aa18456a14b4e90609e4ce8194c5653384ed38dada6f3', '2010x64.exe', '/q /norestart'),
  @("$ms/1/6/B/16B06F60-3B20-4FF2-B699-5E9B7962F9AE/VSU_4/vcredist_x86.exe", 'b924ad8062eaf4e70437c8be50fa612162795ff0839479546ce907ffa8d6e386', '2012x86.exe', '/install /quiet /norestart'),
  @('https://aka.ms/highdpimfc2013x86enu', '53b605d1100ab0a88b867447bbf9274b5938125024ba01f5105a9e178a3dcdbd', '2013x86.exe', '/install /quiet /norestart'))
foreach ($r in $redist) { $p = Start-Process (Get-Checked $r[0] $r[1] $r[2]) $r[3] -Wait -PassThru; Step "$($r[2]) $($p.ExitCode)" }
$dx = Join-Path $tmp 'dx'
Start-Process (Get-Checked "$ms/8/4/A/84A35BF1-DAFE-4AE8-82AF-AD2AE20B6B14/directx_Jun2010_redist.exe" '053f76dcbb28802e23341b6a787e3b0791c0fa5c8d4d011b1044172dbf89c73b' 'dx.exe') "/Q /T:$dx" -Wait
$p = Start-Process "$dx\DXSETUP.exe" '/silent' -Wait -PassThru; Step "DirectX $($p.ExitCode)"

Step 'a sound device (the machine has none, and some games do not start without one)'
$vb = Join-Path $tmp 'sound'; New-Item -ItemType Directory -Force $vb | Out-Null
$zip = Get-Checked 'https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack45.zip' 'b950e39f01af1d04ea623c8f6d8eb9b6ea5c477c637295fabf20631c85116bfb' 'sound.zip'
& "$env:SystemRoot\System32\tar.exe" -xf $zip -C $vb
$cer = Join-Path $tmp 'sound.cer'
[IO.File]::WriteAllBytes($cer, (Get-AuthenticodeSignature "$vb\vbaudio_cable64_win10.cat").SignerCertificate.Export('Cert'))
Import-Certificate $cer -CertStoreLocation Cert:\LocalMachine\TrustedPublisher | Out-Null
$p = Start-Process "$vb\VBCABLE_Setup_x64.exe" '-i -h' -PassThru -WorkingDirectory $vb
if (-not $p.WaitForExit(90000)) { $p.Kill() }
Set-Service Audiosrv -StartupType Automatic; Start-Service Audiosrv
Step "sound devices: $(@(Get-CimInstance Win32_SoundDevice).Count)"

Step 'MeguLit runtime packs'
$packs = (Get-Content (Join-Path $App 'setup\runtime.json') -Raw -Encoding UTF8 | ConvertFrom-Json).packs
if ($PublishedDump) { Remove-Item "$App\runtime\runtime-dump" -Recurse -Force } elseif (-not (Test-Path "$App\runtime\runtime-dump\pack.json")) { throw 'runtime-dump was not built with this app' } # from its own sources, not the published pack
foreach ($id in @('base', 'reading', 'archives') + $(if ($PublishedDump) { 'runtime-dump' })) {
  $k = $packs.$id; $zip = Get-Checked $k.urls[0] $k.sha256 "$id.zip"
  $to = if ($k.dest) { Join-Path $App $k.dest } else { $App }
  New-Item -ItemType Directory -Force $to | Out-Null
  & "$env:SystemRoot\System32\tar.exe" -xf $zip -C $to; if ($LASTEXITCODE) { throw "$id was not unpacked" }
  Remove-Item $zip
}
New-Item -ItemType Directory -Force "$App\cache" | Out-Null # MeguLit unpacks the Japanese locale helper itself, from this file
Copy-Item (Get-Checked 'https://github.com/xupefei/Locale-Emulator/releases/download/v2.5.0.1/Locale.Emulator.2.5.0.1.zip' '808ff584426d52cc775ad6406da00622f454be95bd4c8fbca42eef4b7235ad5c' 'le.zip') "$App\cache\Locale.Emulator.2.5.0.1.zip"
if ($Fonts) { # MS Mincho, Meiryo and the rest: Windows takes nine minutes to add them, MS Gothic and Yu Gothic are there already
  Step 'Japanese fonts'
  $cap = 'Language.Fonts.Jpan~~~und-JPAN~0.0.1.0'
  if ((Get-WindowsCapability -Online -Name $cap).State -ne 'Installed') { Add-WindowsCapability -Online -Name $cap | Out-Null }
  Step "fonts: $((Get-WindowsCapability -Online -Name $cap).State)"
}
# The hosted account is the built-in Administrator, so MeguLit runs elevated (as an installed one does). WebView2 then takes
# its test arguments from this machine policy only, never from the environment.
$policy = 'HKLM:\SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments'
New-Item -Force $policy | Out-Null
New-ItemProperty -Force $policy -Name 'MeguLit.exe' -Value '--mute-audio --remote-debugging-port=9341 --autoplay-policy=no-user-gesture-required --disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection' | Out-Null
Step 'offline copy'
$env:MVM_APP = $App; $env:MVM_OWN_TEXT = if ($OwnText) { '1' } else { '0' }
& (Join-Path $PSScriptRoot 'guest\prep-megulit.ps1')
"minimize" | & $desk
