# Renders the Chrome Web Store screenshots (1280×800) into this folder: screenshot-1..4.png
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
}
finally {
    Stop-Process -Id $server.Id -ErrorAction SilentlyContinue
}
