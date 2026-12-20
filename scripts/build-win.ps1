# Build the Windows artifacts: portable zip + Squirrel installer (file associations).
# Run from anywhere:  powershell -ExecutionPolicy Bypass -File scripts\build-win.ps1
# Messages are ASCII on purpose: Windows PowerShell 5.1 garbles UTF-8 console output.

$ErrorActionPreference = 'Stop'
Set-Location (Resolve-Path (Join-Path $PSScriptRoot '..'))

$env:ELECTRON_MIRROR = 'https://npmmirror.com/mirrors/electron/'

Write-Host '[1/4] Installing dependencies (npm ci)...'
npm ci
if ($LASTEXITCODE) { exit $LASTEXITCODE }

Write-Host '[2/4] Type checking...'
npm run lint
if ($LASTEXITCODE) { exit $LASTEXITCODE }

Write-Host '[3/4] Packaging win32-x64 (zip + squirrel setup)...'
npx electron-forge make --platform=win32 --arch=x64
if ($LASTEXITCODE) { exit $LASTEXITCODE }

Write-Host '[4/4] Copying artifacts to release...'
$zip = Get-ChildItem 'out\make\zip\win32\x64\*.zip' |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 1
if (-not $zip) { throw 'No zip artifact found under out\make\zip\win32\x64' }

$setup = Get-ChildItem 'out\make\squirrel.windows\x64\ElitorSetup.exe' -ErrorAction SilentlyContinue |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 1
if (-not $setup) { throw 'No ElitorSetup.exe found under out\make\squirrel.windows\x64' }

New-Item -ItemType Directory -Force 'release' | Out-Null
$zipTarget = Join-Path 'release' 'Elitor-win32-x64.zip'
$setupTarget = Join-Path 'release' 'ElitorSetup.exe'
Copy-Item $zip.FullName $zipTarget -Force
Copy-Item $setup.FullName $setupTarget -Force

foreach ($target in @($zipTarget, $setupTarget)) {
  Get-FileHash $target -Algorithm SHA256 | Format-List Path, Hash
}
Write-Host "Done: $((Resolve-Path $zipTarget).Path)"
Write-Host "Done: $((Resolve-Path $setupTarget).Path)"
