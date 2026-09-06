param (
    [switch]$SkipValidation
)

$ErrorActionPreference = "Stop"
$ProjectRoot = $PSScriptRoot
if (-not $ProjectRoot) { $ProjectRoot = Get-Location }

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host " [*] HHV Digger and Discogs Companion - Release Packager" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

# 1. Read and Validate Manifest
$ManifestPath = Join-Path $ProjectRoot "manifest.json"
if (-not (Test-Path $ManifestPath)) {
    Write-Error "manifest.json not found at $ManifestPath"
}

try {
    $ManifestContent = Get-Content $ManifestPath -Raw | ConvertFrom-Json
} catch {
    Write-Error "Invalid JSON format in manifest.json: $_"
}

$Version = $ManifestContent.version
$Name = $ManifestContent.name
Write-Host "-> Extension: $Name (v$Version)" -ForegroundColor Green

# 2. Validate referenced files
if (-not $SkipValidation) {
    Write-Host "-> Validating manifest references..." -ForegroundColor Yellow
    $RequiredFiles = @(
        $ManifestContent.background.service_worker,
        $ManifestContent.action.default_popup,
        $ManifestContent.icons."16",
        $ManifestContent.icons."48",
        $ManifestContent.icons."128"
    )

    foreach ($cs in $ManifestContent.content_scripts) {
        $RequiredFiles += $cs.js
        $RequiredFiles += $cs.css
    }

    foreach ($relPath in $RequiredFiles) {
        if ($relPath) {
            $fullPath = Join-Path $ProjectRoot $relPath
            if (-not (Test-Path $fullPath)) {
                Write-Error "Missing required file declared in manifest: $relPath ($fullPath)"
            }
        }
    }
    Write-Host "   [+] All declared files exist on disk." -ForegroundColor Green
}

# 3. Prepare dist directory and staging folder
$DistDir = Join-Path $ProjectRoot "dist"
$StagingDir = Join-Path $DistDir "staging"
$ZipFileName = "hhv-discogs-companion-v$Version.zip"
$ZipPath = Join-Path $DistDir $ZipFileName
$LatestZipPath = Join-Path $DistDir "hhv-discogs-companion-latest.zip"

if (Test-Path $StagingDir) { Remove-Item $StagingDir -Recurse -Force }
if (Test-Path $ZipPath) { Remove-Item $ZipPath -Force }
if (Test-Path $LatestZipPath) { Remove-Item $LatestZipPath -Force }

New-Item -ItemType Directory -Path $StagingDir -Force | Out-Null

Write-Host "-> Copying production files to staging..." -ForegroundColor Yellow

# Copy runtime assets only (exclude source control, docs, dist, scripts)
$ProductionFolders = @("background", "content", "icons", "popup")
foreach ($folder in $ProductionFolders) {
    $src = Join-Path $ProjectRoot $folder
    $dest = Join-Path $StagingDir $folder
    if (Test-Path $src) {
        Copy-Item -Path $src -Destination $dest -Recurse -Force
    }
}

Copy-Item -Path $ManifestPath -Destination (Join-Path $StagingDir "manifest.json") -Force

# 4. Create ZIP archive
Write-Host "-> Compressing release archive ($ZipFileName)..." -ForegroundColor Yellow
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($StagingDir, $ZipPath, [System.IO.Compression.CompressionLevel]::Optimal, $false)
Copy-Item -Path $ZipPath -Destination $LatestZipPath -Force

# Cleanup staging
Remove-Item $StagingDir -Recurse -Force

# 5. Compute SHA256 Checksum
$Hash = (Get-FileHash -Path $ZipPath -Algorithm SHA256).Hash
$ZipSizeKB = [Math]::Round((Get-Item $ZipPath).Length / 1024, 2)

Write-Host "==========================================================" -ForegroundColor Green
Write-Host " [SUCCESS] Release Build Complete!" -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Green
Write-Host " Archive:      $ZipPath" -ForegroundColor White
Write-Host " Size:         $ZipSizeKB KB" -ForegroundColor White
Write-Host " SHA256:       $Hash" -ForegroundColor White
Write-Host ""
Write-Host " Ready for upload to:" -ForegroundColor Cyan
Write-Host " 1. Chrome Web Store Developer Dashboard: https://chrome.google.com/webstore/devconsole" -ForegroundColor White
Write-Host " 2. GitHub Release: Attach dist/$ZipFileName" -ForegroundColor White
Write-Host "==========================================================" -ForegroundColor Green
