# Renders the Chrome Web Store screenshots (1280×800) into this folder: screenshot-1..4.png, promo-small.png (440×280),
# the store icon (store-icon.png) and the extension icons (..\images\icon16/32/48/128.png) from src/icon.html.
# The real popup runs with sample data (src/mock.js); all channels, names and the video scene are invented.
# Run: pwsh -File store\render.ps1   (needs Node.js and Google Chrome)
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$chrome = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $chrome) { throw 'Google Chrome not found' }

$server = Start-Process node -ArgumentList "`"$here\src\server.js`"" -PassThru -WindowStyle Hidden
$profileDir = Join-Path ([IO.Path]::GetTempPath()) 'ylc-shots-profile'
try {
    Start-Sleep -Seconds 1
    foreach ($n in 1..4) {
        $png = Join-Path $here "screenshot-$n.png"
        & $chrome --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 `
            --user-data-dir=$profileDir --no-first-run --window-size=1280,800 --virtual-time-budget=4000 `
            "--screenshot=$png" "http://127.0.0.1:8765/shot$n.html" 2>&1 | Out-Null
        Write-Host "screenshot-$n.png"
    }
    # Small promo tile (440×280, opaque)
    & $chrome --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 `
        --user-data-dir=$profileDir --no-first-run "--window-size=440,280" --virtual-time-budget=2000 `
        "--screenshot=$(Join-Path $here 'promo-small.png')" "http://127.0.0.1:8765/promo-small.html" 2>&1 | Out-Null
    Write-Host 'promo-small.png'
    # Icons: transparent background. 128 keeps the 16px store padding; 16–48 are cropped to fill the toolbar slot.
    $icons = @(
        @{ size = 128; crop = 0; file = Join-Path $here 'store-icon.png' },
        @{ size = 128; crop = 0; file = Join-Path $here '..\images\icon128.png' },
        @{ size = 48; crop = 1; file = Join-Path $here '..\images\icon48.png' },
        @{ size = 32; crop = 1; file = Join-Path $here '..\images\icon32.png' },
        @{ size = 16; crop = 1; file = Join-Path $here '..\images\icon16.png' }
    )
    foreach ($icon in $icons) {
        $s = $icon.size
        & $chrome --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 --default-background-color=00000000 `
            --user-data-dir=$profileDir --no-first-run "--window-size=$s,$s" --virtual-time-budget=2000 `
            "--screenshot=$($icon.file)" "http://127.0.0.1:8765/icon.html?s=$s&crop=$($icon.crop)" 2>&1 | Out-Null
        Write-Host (Split-Path $icon.file -Leaf)
    }
}
finally {
    Stop-Process -Id $server.Id -ErrorAction SilentlyContinue
}
