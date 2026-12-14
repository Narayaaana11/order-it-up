$ErrorActionPreference = 'Stop'
$env:Path = "D:\Programs\flutter\bin;D:\Programs\android-sdk\platform-tools;" + $env:Path
$env:PUB_CACHE = "D:\Programs\.pub-cache"
$env:TEMP = "D:\Programs\.temp"
$env:TMP = "D:\Programs\.temp"
New-Item -ItemType Directory -Force -Path $env:TEMP | Out-Null

$existing = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
if ($existing) {
  $existing | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object {
    Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue
  }
  Start-Sleep -Milliseconds 500
}

Set-Location $PSScriptRoot
$argsList = @('run', '-d', 'chrome', '--web-port', '3000')
if (Test-Path (Join-Path $PSScriptRoot '.env')) {
  $argsList += '--dart-define-from-file=.env'
}
& flutter @argsList
