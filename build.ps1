# Builds the Chrome Web Store package: dist\youtube-live-checker-<version>.zip
# Only the files the extension needs are packed, and the development "key" is removed from
# manifest.json (the store assigns its own ID). Run: pwsh -File build.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem

$root = $PSScriptRoot
$include = @(
    'manifest.json', 'background.js', 'yt.js', 'i18n.js',
    'popup.html', 'popup.js', 'style.css',
    'chat-frame.js', 'danmaku.js', 'danmaku.css',
    'images', '_locales'
)

$manifestText = [IO.File]::ReadAllText((Join-Path $root 'manifest.json'))
$version = ($manifestText | ConvertFrom-Json).version

# Stage a clean copy
$stage = Join-Path ([IO.Path]::GetTempPath()) "ylc-build-$version"
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory $stage | Out-Null
foreach ($item in $include) { Copy-Item (Join-Path $root $item) $stage -Recurse }

# Drop the "key" line, keep the rest of manifest.json exactly as written
$storeManifest = $manifestText -replace '(?m)^\s*"key"\s*:\s*"[^"]*",\r?\n', ''
$parsed = $storeManifest | ConvertFrom-Json
if ($parsed.PSObject.Properties.Name -contains 'key') { throw 'Could not remove "key" from manifest.json' }
[IO.File]::WriteAllText((Join-Path $stage 'manifest.json'), $storeManifest, [Text.UTF8Encoding]::new($false))

# Zip with forward-slash entry names (what the store expects)
$dist = Join-Path $root 'dist'
New-Item -ItemType Directory $dist -Force | Out-Null
$zipPath = Join-Path $dist "youtube-live-checker-$version.zip"
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
$zip = [IO.Compression.ZipFile]::Open($zipPath, 'Create')
try {
    Get-ChildItem $stage -Recurse -File | ForEach-Object {
        $name = $_.FullName.Substring($stage.Length).TrimStart('\', '/').Replace('\', '/')
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $name, 'Optimal') | Out-Null
    }
}
finally { $zip.Dispose() }
Remove-Item $stage -Recurse -Force

$size = [math]::Round((Get-Item $zipPath).Length / 1KB, 1)
Write-Host "Built $zipPath ($size KB, version $version)"
