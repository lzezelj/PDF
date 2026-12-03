$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$buildDirectory = Join-Path $projectRoot 'dist'
$releaseDirectory = Join-Path $projectRoot 'release'
if (-not (Test-Path -LiteralPath (Join-Path $releaseDirectory 'manifest.json'))) {
  throw 'Run node scripts/check-release.mjs before packaging.'
}
New-Item -ItemType Directory -Force -Path $releaseDirectory | Out-Null
$archivePath = Join-Path $releaseDirectory 'pdf-lzezelj-public.zip'
$releaseInputs = Get-ChildItem -LiteralPath $buildDirectory -Force | ForEach-Object { $_.FullName }
Compress-Archive -LiteralPath $releaseInputs -DestinationPath $archivePath -Force
$digest = (Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash.ToLowerInvariant()
Set-Content -LiteralPath (Join-Path $releaseDirectory 'pdf-lzezelj-public.zip.sha256') -Value "$digest  pdf-lzezelj-public.zip" -Encoding ascii
Write-Output 'Release ZIP and SHA-256 checksum created in release/.'
