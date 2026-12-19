param(
    [switch]$CleanNext,
    [switch]$NoBrowser,
    [switch]$SkipInfraCheck
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$root = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
$envPath = Join-Path $root ".env"
$webDir = Join-Path $root "apps\web"
$nextDir = Join-Path $webDir ".next"

function Read-EnvValue([string]$Path, [string]$Key, [string]$DefaultValue) {
    if (-not (Test-Path $Path)) { return $DefaultValue }
    $pattern = "^\s*" + [regex]::Escape($Key) + "\s*=\s*(.+?)\s*$"
    $lines = Get-Content -LiteralPath $Path -Encoding UTF8 -ErrorAction SilentlyContinue
    foreach ($line in $lines) {
        if ($line -match '^\s*#') { continue }
        if ($line -match $pattern) {
            return $Matches[1].Trim('"', "'")
        }
    }
    return $DefaultValue
}

function Test-TcpPort([string]$HostName, [int]$Port, [int]$TimeoutMs = 500) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $client.BeginConnect($HostName, $Port, $null, $null)
        $connected = $iar.AsyncWaitHandle.WaitOne($TimeoutMs, $false)
        if (-not $connected) { return $false }
        $client.EndConnect($iar)
        return $true
    } catch {
        return $false
    } finally {
        $client.Close()
    }
}

function Get-PortListeners([int]$Port) {
    $conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    if (-not $conns) { return @() }
    $procIds = $conns | Select-Object -ExpandProperty OwningProcess -Unique
    $items = @()
    foreach ($procId in $procIds) {
        if ($procId -le 0) { continue }
        $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
        $cim = Get-CimInstance Win32_Process -Filter "ProcessId = $procId" -ErrorAction SilentlyContinue
        $items += [PSCustomObject]@{
            Port        = $Port
            ProcessId   = $procId
            ProcessName = if ($proc) { $proc.ProcessName } else { "unknown" }
            CommandLine = if ($cim) { [string]$cim.CommandLine } else { "" }
        }
    }
    return $items
}

function Get-WorkspaceRunCmd([string]$PnpmPrefix, [string]$RootPath, [string]$RootScript, [string]$AppRelDir) {
    $rootPkgPath = Join-Path $RootPath "package.json"
    if (Test-Path $rootPkgPath) {
        try {
            $rootPkg = Get-Content -LiteralPath $rootPkgPath -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($rootPkg.scripts -and ($rootPkg.scripts.PSObject.Properties.Name -contains $RootScript)) {
                return "$PnpmPrefix $RootScript"
            }
        } catch {}
    }
    $appPkgPath = Join-Path $RootPath (Join-Path $AppRelDir "package.json")
    if (Test-Path $appPkgPath) {
        try {
            $appPkg = Get-Content -LiteralPath $appPkgPath -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($appPkg.name) {
                $safeName = ([string]$appPkg.name).Replace("'", "''")
                return "$PnpmPrefix --filter '$safeName' dev"
            }
        } catch {}
    }
    return $null
}

function Get-HttpCode([string]$Url) {
    if (Get-Command curl.exe -ErrorAction SilentlyContinue) {
        $out = & curl.exe -s -o NUL -w "%{http_code}" --max-time 2 $Url 2>$null
        $code = 0
        if ([int]::TryParse(([string]$out).Trim(), [ref]$code)) {
            return $code
        }
        return 0
    }
    try {
        $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2 -MaximumRedirection 0 -ErrorAction Stop
        return [int]$resp.StatusCode
    } catch {
        if ($_.Exception.Response -and $_.Exception.Response.StatusCode) {
            return [int]$_.Exception.Response.StatusCode
        }
        return 0
    }
}

$apiPort = [int](Read-EnvValue -Path $envPath -Key "API_PORT" -DefaultValue "3001")
$webPort = 3000
$pgPort = [int](Read-EnvValue -Path $envPath -Key "POSTGRES_PORT" -DefaultValue "5433")
$redisPort = [int](Read-EnvValue -Path $envPath -Key "REDIS_PORT" -DefaultValue "6379")

Write-Host "=====================================================" -ForegroundColor Cyan
Write-Host " CRMChatEngineBroadcast - Clean Dev Launcher" -ForegroundColor Cyan
Write-Host " Root    : $root" -ForegroundColor DarkCyan
Write-Host " Backend : http://localhost:$apiPort/api/v1/health" -ForegroundColor DarkCyan
Write-Host " Frontend: http://localhost:$webPort" -ForegroundColor DarkCyan
Write-Host "=====================================================" -ForegroundColor Cyan

# 1. Cek ringan infrastruktur PostgreSQL & Redis (non-blocking)
if (-not $SkipInfraCheck) {
    Write-Host "`n[1/5] Mengecek koneksi lokal database & Redis..." -ForegroundColor Cyan
    $pgOk = Test-TcpPort -HostName "127.0.0.1" -Port $pgPort
    $redisOk = Test-TcpPort -HostName "127.0.0.1" -Port $redisPort
    if ($pgOk) {
        Write-Host "  [OK] PostgreSQL aktif di port $pgPort" -ForegroundColor Green
    } else {
        Write-Host "  [WARN] PostgreSQL belum terdeteksi di port $pgPort. Pastikan Docker stack sudah menyala." -ForegroundColor Yellow
    }
    if ($redisOk) {
        Write-Host "  [OK] Redis aktif di port $redisPort" -ForegroundColor Green
    } else {
        Write-Host "  [WARN] Redis belum terdeteksi di port $redisPort. Pastikan Docker stack sudah menyala." -ForegroundColor Yellow
    }
}

# 2. Cek & bersihkan port backend/frontend yang sedang terpakai
Write-Host "`n[2/5] Mengecek port $webPort dan $apiPort..." -ForegroundColor Cyan
foreach ($port in @($apiPort, $webPort)) {
    $listeners = Get-PortListeners -Port $port
    if ($listeners.Count -eq 0) {
        Write-Host "  [OK] Port $port kosong." -ForegroundColor Green
        continue
    }

    foreach ($item in $listeners) {
        $isNode = $item.ProcessName -in @("node", "node.exe")
        $isProjectProc = $isNode -and (
            $item.CommandLine -match [regex]::Escape($root) -or
            $item.CommandLine -match 'next(\.js|\s+dev|\s+start)|nest(\.js|\s+start)|apps[\\/](api|web)|dist[\\/]main'
        )

        if ($isProjectProc) {
            Write-Host "  [STOP] Menghentikan proses proyek lama di port $port (PID $($item.ProcessId))..." -ForegroundColor Yellow
            Stop-Process -Id $item.ProcessId -Force -ErrorAction SilentlyContinue
        } else {
            Write-Host "  [WARN] Port $port dipakai proses lain: $($item.ProcessName) (PID $($item.ProcessId))" -ForegroundColor Yellow
            if ($item.CommandLine) {
                Write-Host "         Cmd: $($item.CommandLine)" -ForegroundColor DarkGray
            }
            $answer = Read-Host "  Hentikan PID $($item.ProcessId) agar port $port bebas? (y/N)"
            if ($answer -match '^(y|yes)$') {
                Stop-Process -Id $item.ProcessId -Force -ErrorAction SilentlyContinue
            } else {
                Write-Host "  [ABORT] Launcher dihentikan karena port $port masih terpakai." -ForegroundColor Red
                exit 1
            }
        }
    }

    # Tunggu sampai port benar-benar lepas (maks 5 detik)
    $released = $false
    for ($w = 0; $w -lt 10; $w++) {
        Start-Sleep -Milliseconds 500
        if ((Get-PortListeners -Port $port).Count -eq 0) {
            $released = $true
            break
        }
    }
    if ($released) {
        Write-Host "  [OK] Port $port sudah bebas." -ForegroundColor Green
    } else {
        Write-Host "  [ABORT] Port $port masih dipakai setelah percobaan stop." -ForegroundColor Red
        exit 1
    }
}

# 3. Bersihkan cache apps\web\.next bila perlu
Write-Host "`n[3/5] Mengecek cache apps\web\.next..." -ForegroundColor Cyan
$shouldClean = $false
$cleanReason = ""

if ($CleanNext) {
    $shouldClean = $true
    $cleanReason = "Flag -CleanNext diaktifkan"
} elseif (Test-Path (Join-Path $nextDir "BUILD_ID")) {
    $shouldClean = $true
    $cleanReason = "Terdeteksi sisa production build (BUILD_ID) yang rawan bentrok dengan next dev"
} elseif (Test-Path $nextDir) {
    $manifestPath = Join-Path $nextDir "build-manifest.json"
    if (Test-Path $manifestPath) {
        try {
            Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json | Out-Null
        } catch {
            $shouldClean = $true
            $cleanReason = "File cache build-manifest.json tampak rusak"
        }
    }
}

if ($shouldClean) {
    if (Test-Path $nextDir) {
        Write-Host "  [CLEAN] Menghapus apps\web\.next ($cleanReason)..." -ForegroundColor Yellow
        Remove-Item -LiteralPath $nextDir -Recurse -Force
        Write-Host "  [OK] Cache .next berhasil dibersihkan." -ForegroundColor Green
    } else {
        Write-Host "  [OK] Folder .next belum ada (sudah bersih)." -ForegroundColor Green
    }
} else {
    Write-Host "  [OK] Cache .next aman, tidak perlu dihapus (pakai -CleanNext untuk paksa hapus)." -ForegroundColor Green
}

# 4. Tentukan perintah pnpm & nyalakan Backend + Frontend di jendela terpisah
Write-Host "`n[4/5] Menyalakan Backend NestJS & Frontend Next.js..." -ForegroundColor Cyan
$pnpmPrefix = if (Get-Command pnpm -ErrorAction SilentlyContinue) { "pnpm" } else { "npx pnpm@9.15.0" }
$apiRunCmd = Get-WorkspaceRunCmd -PnpmPrefix $pnpmPrefix -RootPath $root -RootScript "dev:api" -AppRelDir "apps\api"
$webRunCmd = Get-WorkspaceRunCmd -PnpmPrefix $pnpmPrefix -RootPath $root -RootScript "dev:web" -AppRelDir "apps\web"

if (-not $apiRunCmd) {
    Write-Host "  [ABORT] Script dev backend tidak ditemukan di package.json root maupun apps\api." -ForegroundColor Red
    exit 1
}
if (-not $webRunCmd) {
    Write-Host "  [ABORT] Script dev frontend tidak ditemukan di package.json root maupun apps\web." -ForegroundColor Red
    exit 1
}

$shellExe = if (Get-Command pwsh -ErrorAction SilentlyContinue) { "pwsh" } else { "powershell.exe" }
$safeRoot = $root.Replace("'", "''")

$apiScript = @"
`$ProgressPreference = 'SilentlyContinue'
`$Host.UI.RawUI.WindowTitle = 'CRM API (Port $apiPort)'
Set-Location -LiteralPath '$safeRoot'
Write-Host '=== Backend NestJS ($apiRunCmd) ===' -ForegroundColor Cyan
$apiRunCmd
"@

$webScript = @"
`$ProgressPreference = 'SilentlyContinue'
`$Host.UI.RawUI.WindowTitle = 'CRM Web (Port $webPort)'
Set-Location -LiteralPath '$safeRoot'
Write-Host '=== Frontend Next.js ($webRunCmd) ===' -ForegroundColor Green
$webRunCmd
"@

$apiEncoded = [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($apiScript))
$webEncoded = [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($webScript))

Write-Host "  -> Menjalankan API : $apiRunCmd" -ForegroundColor DarkGray
Start-Process -FilePath $shellExe -ArgumentList "-NoExit", "-ExecutionPolicy", "Bypass", "-EncodedCommand", $apiEncoded | Out-Null

Write-Host "  -> Menjalankan Web : $webRunCmd" -ForegroundColor DarkGray
Start-Process -FilePath $shellExe -ArgumentList "-NoExit", "-ExecutionPolicy", "Bypass", "-EncodedCommand", $webEncoded | Out-Null

# 5. Tunggu hingga kedua server merespons
Write-Host "`n[5/5] Menunggu server siap (maks 90 detik)..." -ForegroundColor Cyan
$apiHealthUrl = "http://localhost:$apiPort/api/v1/health"
$webUrl = "http://localhost:$webPort/"
$apiCode = 0
$webCode = 0

for ($i = 1; $i -le 45; $i++) {
    if ($apiCode -eq 0) { $apiCode = Get-HttpCode -Url $apiHealthUrl }
    if ($webCode -eq 0) { $webCode = Get-HttpCode -Url $webUrl }

    if ($apiCode -gt 0 -and $webCode -gt 0) { break }

    if ($i % 3 -eq 0) {
        Write-Host ("  ... menunggu ({0}s) | API={1} | Web={2}" -f ($i * 2), $apiCode, $webCode) -ForegroundColor DarkGray
    }
    Start-Sleep -Seconds 2
}

Write-Host "`n==================== HASIL AKHIR ====================" -ForegroundColor Cyan
if ($apiCode -eq 200) {
    Write-Host "  [OK]   Backend API  : HTTP $apiCode ($apiHealthUrl)" -ForegroundColor Green
} elseif ($apiCode -gt 0) {
    Write-Host "  [WARN] Backend API  : HTTP $apiCode ($apiHealthUrl) - cek jendela CRM API" -ForegroundColor Yellow
} else {
    Write-Host "  [FAIL] Backend API  : belum merespons ($apiHealthUrl) - cek jendela CRM API" -ForegroundColor Red
}

if ($webCode -in @(200, 301, 302, 307, 308)) {
    Write-Host "  [OK]   Frontend Web : HTTP $webCode ($webUrl)" -ForegroundColor Green
} elseif ($webCode -gt 0) {
    Write-Host "  [WARN] Frontend Web : HTTP $webCode ($webUrl) - cek jendela CRM Web" -ForegroundColor Yellow
} else {
    Write-Host "  [FAIL] Frontend Web : belum merespons ($webUrl) - cek jendela CRM Web" -ForegroundColor Red
}
Write-Host "=====================================================" -ForegroundColor Cyan

if (-not $NoBrowser -and ($webCode -in @(200, 301, 302, 307, 308))) {
    Write-Host "Membuka browser ke http://localhost:$webPort ..." -ForegroundColor Green
    Start-Process "http://localhost:$webPort" | Out-Null
}