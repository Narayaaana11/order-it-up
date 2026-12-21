# Build and validate the React/Capacitor Android release APK.
param(
  [string]$OutputDir = "$PSScriptRoot/../release/mobile",
  [string]$ApkName = "order-it-up.apk"
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$AndroidProjectDir = (Resolve-Path (Join-Path $PSScriptRoot "../order-it-up-react-apk")).Path

$RequiredEnvVars = @(
  "OIU_ANDROID_KEYSTORE_PATH",
  "OIU_ANDROID_KEYSTORE_PASSWORD",
  "OIU_ANDROID_KEY_ALIAS",
  "OIU_ANDROID_KEY_PASSWORD"
)
$MissingVars = $RequiredEnvVars | Where-Object { -not [Environment]::GetEnvironmentVariable($_) }
if ($MissingVars.Count -gt 0) {
  throw "Release signing environment variables missing: $($MissingVars -join ', '). Debug signing is not accepted for release builds."
}
if (-not (Test-Path -LiteralPath $env:OIU_ANDROID_KEYSTORE_PATH)) {
  throw "Keystore file not found at OIU_ANDROID_KEYSTORE_PATH: $env:OIU_ANDROID_KEYSTORE_PATH"
}

Push-Location $RepoRoot
try {
  npm run sync:android:react-apk
  if ($LASTEXITCODE -ne 0) { throw "sync:android:react-apk failed with exit code $LASTEXITCODE" }

  node "$AndroidProjectDir/scripts/build-android.cjs" --release --skip-sync
  if ($LASTEXITCODE -ne 0) { throw "Android release build failed with exit code $LASTEXITCODE" }
} finally {
  Pop-Location
}

$BuiltApk = Join-Path $AndroidProjectDir "android/app/build/outputs/apk/release/app-release.apk"
if (-not (Test-Path -LiteralPath $BuiltApk)) {
  throw "Android build completed without producing the expected APK: $BuiltApk"
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
$Archive = [System.IO.Compression.ZipFile]::OpenRead($BuiltApk)
try {
  $EntryNames = @($Archive.Entries | ForEach-Object FullName)
  if ($EntryNames -notcontains "classes.dex" -or
      $EntryNames -notcontains "assets/public/index.html") {
    throw "The generated APK is missing compiled Android classes.dex or Capacitor web assets."
  }
} finally {
  $Archive.Dispose()
}

$AndroidSdk = $env:ANDROID_SDK_ROOT
if (-not $AndroidSdk) { $AndroidSdk = $env:ANDROID_HOME }
if (-not $AndroidSdk) { throw "ANDROID_SDK_ROOT or ANDROID_HOME is required to verify the APK signature." }
$BuildToolsDir = Join-Path $AndroidSdk "build-tools"
$ApkSigner = Get-ChildItem -LiteralPath $BuildToolsDir -Filter "apksigner.bat" -Recurse -File -ErrorAction SilentlyContinue |
  Sort-Object { try { [version]$_.Directory.Name } catch { [version]"0.0" } } -Descending |
  Select-Object -First 1
if (-not $ApkSigner) { throw "Android build-tools apksigner.bat was not found under $BuildToolsDir" }
& $ApkSigner.FullName verify --verbose $BuiltApk
if ($LASTEXITCODE -ne 0) { throw "APK signature verification failed with exit code $LASTEXITCODE" }

$ResolvedOutputDir = [System.IO.Path]::GetFullPath($OutputDir)
New-Item -ItemType Directory -Force -Path $ResolvedOutputDir | Out-Null
$DestinationApk = Join-Path $ResolvedOutputDir $ApkName
Copy-Item -LiteralPath $BuiltApk -Destination $DestinationApk -Force
Write-Host "Verified signed React/Capacitor release APK: $DestinationApk"
Write-Host "Size: $([math]::Round((Get-Item -LiteralPath $DestinationApk).Length / 1MB, 2)) MB"
