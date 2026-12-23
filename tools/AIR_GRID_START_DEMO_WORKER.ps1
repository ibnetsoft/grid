# AIR GRID Worker - interactive single-instance launcher, Demo only
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$mutex = [Threading.Mutex]::new($false, 'Local\AIR_GRID_OKX_DEMO_BRIDGE')
$acquired = $false
try {
    try { $acquired = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $acquired = $true }
    if (-not $acquired) { throw 'AIR GRID Demo Worker is already running via this launcher.' }
    foreach ($name in @('AIR_GRID_OKX_DEMO_BRIDGE.py','AIR_GRID_OKX_DEMO_NATIVE.py','AIR_GRID_OKX_DEMO_WORKER.py','demoapi.txt','AIR_GRID_DEMO_WORKER_CLOUD.local.json','AIR_GRID_DEMO_WORKER_PAIRING.local')) {
        if (-not (Test-Path -LiteralPath $name -PathType Leaf)) { throw "Missing required local file: $name" }
    }
    Write-Host 'Demo only. Keep this console open. Do not run another bridge directly.'
    & python AIR_GRID_OKX_DEMO_BRIDGE.py --watch --native
    exit $LASTEXITCODE
} finally {
    if ($acquired) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
