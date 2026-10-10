# Builds a standalone release APK (JS bundle embedded, no Metro needed) and,
# if a phone is connected over USB, installs it.
#
# The NDK/CMake native build breaks when any path it touches contains spaces
# ("C:\Users\LENOVO - PC\..."): project, Android SDK and Gradle cache alike.
# So the project is mirrored to a short path, the SDK is reached through a
# junction, and Gradle gets its own cache directory. Only changed files are
# copied and build outputs in the mirror are kept, so rebuilds are incremental.
#
# Usage: npm run apk              (build + install if a device is attached)
#        npm run apk -- -NoInstall

param(
  [string]$BuildRoot = 'C:\b\gunluk',
  [switch]$NoInstall
)

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$base = Split-Path -Parent $BuildRoot

$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
$sdkLink = Join-Path $base 'android-sdk'
New-Item -ItemType Directory -Force $base | Out-Null
if (-not (Test-Path $sdkLink)) {
  New-Item -ItemType Junction -Path $sdkLink -Target (Resolve-Path $sdk) | Out-Null
}
$env:ANDROID_HOME = $sdkLink
$env:ANDROID_SDK_ROOT = $sdkLink
$env:GRADLE_USER_HOME = Join-Path $base 'gradle-home'

if (-not (Test-Path (Join-Path $project 'android'))) {
  Push-Location $project
  npx expo prebuild --platform android
  if ($LASTEXITCODE -ne 0) { throw 'expo prebuild failed' }
  Pop-Location
}

Write-Host "Mirroring project to $BuildRoot ..."
# /MIR neither copies nor purges excluded directories, so build caches survive.
robocopy $project $BuildRoot /MIR /NFL /NDL /NJH /NJS /NP /R:2 /W:2 `
  /XD (Join-Path $project 'node_modules') (Join-Path $project '.git') `
      (Join-Path $project 'dist') (Join-Path $project '.expo') `
      (Join-Path $project 'android\build') (Join-Path $project 'android\app\build') `
      (Join-Path $project 'android\.gradle') .cxx | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy failed ($LASTEXITCODE)" }
# Libraries build into node_modules/<pkg>/android/build, so never purge here.
# .gradle holds lock files a running daemon keeps open. The mirror does not need them.
robocopy (Join-Path $project 'node_modules') (Join-Path $BuildRoot 'node_modules') /E `
  /NFL /NDL /NJH /NJS /NP /R:2 /W:2 /XD .cxx .gradle | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy failed ($LASTEXITCODE)" }

Set-Content (Join-Path $BuildRoot 'android\local.properties') `
  "sdk.dir=$($sdkLink -replace '\\', '\\' -replace ':', '\:')" -Encoding ascii

Push-Location (Join-Path $BuildRoot 'android')
try {
  .\gradlew.bat assembleRelease `
    -PreactNativeArchitectures=arm64-v8a `
    -PrnllamaVariants=rnllama `
    --init-script ..\scripts\gradle-mirror.gradle `
    '-Dorg.gradle.internal.repository.max.retries=8' `
    '-Dorg.gradle.internal.repository.initial.backoff=2000'
  if ($LASTEXITCODE -ne 0) { throw 'gradle build failed' }
} finally {
  Pop-Location
}

$apk = Join-Path $BuildRoot 'android\app\build\outputs\apk\release\app-release.apk'
$out = Join-Path $project 'dist'
New-Item -ItemType Directory -Force $out | Out-Null
Copy-Item $apk (Join-Path $out 'gunluk.apk') -Force
Write-Host "APK: $(Join-Path $out 'gunluk.apk')"

if (-not $NoInstall) {
  $devices = adb devices | Select-String "`tdevice$"
  if ($devices) {
    # adb splits paths that contain spaces, so install from the short mirror path.
    $installApk = Join-Path $base 'gunluk.apk'
    Copy-Item $apk $installApk -Force
    adb install -r $installApk
  } else {
    Write-Host 'No phone connected over USB; copy the APK to the phone and open it to install.'
  }
}
