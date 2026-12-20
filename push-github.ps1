<#
.SYNOPSIS
    Helper aman untuk commit dan push perubahan ke GitHub.

.EXAMPLE
    .\push-github.ps1
    .\push-github.ps1 -Message "feat(settings): update appearance card"
    .\push-github.ps1 -Message "fix: typo" -Yes
    .\push-github.ps1 -DryRun
#>

[CmdletBinding()]
param(
    [string]$Message = '',
    [string]$Remote = 'origin',
    [string]$Branch = '',
    [switch]$Yes,
    [switch]$DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Write-Info([string]$Text) {
    Write-Host "[INFO] $Text" -ForegroundColor Cyan
}

function Write-Success([string]$Text) {
    Write-Host "[OK]   $Text" -ForegroundColor Green
}

function Write-Warn([string]$Text) {
    Write-Host "[WARN] $Text" -ForegroundColor Yellow
}

function Write-Err([string]$Text) {
    Write-Host "[ERR]  $Text" -ForegroundColor Red
}

function Exit-WithPause([int]$Code = 0) {
    exit $Code
}

$repoRoot = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
Push-Location $repoRoot

try {
    # 1. Pastikan Git tersedia & berada di dalam repository Git
    if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
        Write-Err 'Git tidak ditemukan di PATH. Pastikan Git sudah terpasang.'
        Exit-WithPause 1
    }

    $insideRepo = git rev-parse --is-inside-work-tree 2>$null
    if ($LASTEXITCODE -ne 0 -or $insideRepo -ne 'true') {
        Write-Err "Folder '$repoRoot' bukan repository Git."
        Exit-WithPause 1
    }

    # 2. Deteksi branch aktif & remote URL
    $currentBranch = (git branch --show-current).Trim()
    if ([string]::IsNullOrWhiteSpace($Branch)) {
        $Branch = $currentBranch
    }
    if ([string]::IsNullOrWhiteSpace($Branch)) {
        Write-Err 'Tidak dapat menentukan branch aktif (kemungkinan detached HEAD). Gunakan parameter -Branch.'
        Exit-WithPause 1
    }

    $remoteUrl = (git remote get-url $Remote 2>$null)
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($remoteUrl)) {
        Write-Err "Remote '$Remote' tidak ditemukan."
        Exit-WithPause 1
    }

    Write-Info "Repository : $repoRoot"
    Write-Info "Remote     : $Remote ($remoteUrl)"
    Write-Info "Branch     : $Branch"
    Write-Host ''

    # 3. Cek perubahan lokal
    $statusLines = @(git status -s)
    if ($LASTEXITCODE -ne 0) {
        Write-Err 'Gagal membaca git status.'
        Exit-WithPause 1
    }

    if ($statusLines.Count -eq 0) {
        Write-Info 'Tidak ada perubahan file yang belum di-commit.'

        # Cek apakah branch lokal ahead dari remote
        $aheadRaw = git rev-list --count "$Remote/$Branch..HEAD" 2>$null
        $aheadCount = 0
        if ($LASTEXITCODE -eq 0 -and ($aheadRaw -match '^\d+$')) {
            $aheadCount = [int]$aheadRaw
        }

        if ($aheadCount -gt 0) {
            Write-Info "Ditemukan $aheadCount commit lokal yang belum di-push ke $Remote/$Branch."
            if ($DryRun) {
                Write-Warn "[DryRun] Akan menjalankan: git push $Remote $Branch"
                Exit-WithPause 0
            }
            if (-not $Yes) {
                $confirmPush = Read-Host "Push $aheadCount commit ke $Remote/$Branch sekarang? (y/N)"
                if ($confirmPush -notmatch '^(y|yes)$') {
                    Write-Warn 'Push dibatalkan oleh pengguna.'
                    Exit-WithPause 0
                }
            }
            git push $Remote $Branch
            if ($LASTEXITCODE -ne 0) {
                Write-Err "Push gagal ke $Remote/$Branch."
                Exit-WithPause 1
            }
            Write-Success "Berhasil push $aheadCount commit ke $Remote/$Branch."
            Exit-WithPause 0
        }

        Write-Success 'Repository lokal sudah sinkron dengan remote.'
        Exit-WithPause 0
    }

    Write-Info "Daftar perubahan ($($statusLines.Count) item):"
    foreach ($line in $statusLines) {
        Write-Host "  $line"
    }
    Write-Host ''

    if ($DryRun) {
        $previewMsg = if ([string]::IsNullOrWhiteSpace($Message)) { '<pesan commit interaktif>' } else { $Message }
        Write-Warn '[DryRun] Mode simulasi aktif. Tidak ada perubahan yang di-commit atau di-push.'
        Write-Info "[DryRun] Langkah yang akan dijalankan:"
        Write-Host "  1. git add -A"
        Write-Host "  2. Cek file sensitif (.env, *.pem, *.key)"
        Write-Host "  3. git commit -m `"$previewMsg`""
        Write-Host "  4. git push $Remote $Branch"
        Exit-WithPause 0
    }

    # 4. Konfirmasi sebelum staging semua file
    if (-not $Yes) {
        $confirmStage = Read-Host 'Lanjut stage semua perubahan di atas (git add -A)? (y/N)'
        if ($confirmStage -notmatch '^(y|yes)$') {
            Write-Warn 'Proses dibatalkan. Tidak ada file yang di-stage.'
            Exit-WithPause 0
        }
    }

    # 5. Stage perubahan
    git add -A
    if ($LASTEXITCODE -ne 0) {
        Write-Err 'Gagal menjalankan git add -A.'
        Exit-WithPause 1
    }

    # 6. Pemeriksaan file sensitif yang tidak boleh ter-commit
    $stagedFiles = @(git diff --cached --name-only)
    if ($LASTEXITCODE -ne 0) {
        Write-Err 'Gagal memeriksa file yang di-stage.'
        Exit-WithPause 1
    }

    $sensitivePatterns = @(
        '(^|/)\.env$',
        '(^|/)\.env\..+$',
        '\.pem$',
        '\.key$',
        '\.p12$',
        '\.pfx$',
        '(^|/)id_rsa(\.pub)?$'
    )
    $blockedFiles = @()
    foreach ($file in $stagedFiles) {
        # Izinkan template contoh .env.example / .env.sample
        if ($file -match '\.env\.(example|sample|template)$') {
            continue
        }
        foreach ($pattern in $sensitivePatterns) {
            if ($file -match $pattern) {
                $blockedFiles += $file
                break
            }
        }
    }

    if ($blockedFiles.Count -gt 0) {
        Write-Err 'Terdeteksi file sensitif ikut ter-stage! Proses dihentikan otomatis demi keamanan:'
        foreach ($bf in $blockedFiles) {
            Write-Host "  - $bf" -ForegroundColor Red
        }
        git reset | Out-Null
        Write-Warn 'Staging telah dikembalikan (git reset). Tambahkan file tersebut ke .gitignore terlebih dahulu.'
        Exit-WithPause 1
    }

    # 7. Pesan commit
    if ([string]::IsNullOrWhiteSpace($Message)) {
        $defaultMsg = "chore: update $(Get-Date -Format 'yyyy-MM-dd HH:mm')"
        $inputMsg = Read-Host "Masukkan pesan commit (kosongkan untuk '$defaultMsg')"
        $Message = if ([string]::IsNullOrWhiteSpace($inputMsg)) { $defaultMsg } else { $inputMsg.Trim() }
    }

    # 8. Commit
    Write-Info "Membuat commit: $Message"
    git commit -m $Message
    if ($LASTEXITCODE -ne 0) {
        Write-Err 'Gagal membuat commit.'
        Exit-WithPause 1
    }

    # 9. Konfirmasi push jika tidak -Yes
    if (-not $Yes) {
        $confirmPush = Read-Host "Push commit ke $Remote/$Branch sekarang? (y/N)"
        if ($confirmPush -notmatch '^(y|yes)$') {
            Write-Warn "Commit lokal sudah dibuat, tetapi push dibatalkan. Jalankan 'git push $Remote $Branch' kapan saja."
            Exit-WithPause 0
        }
    }

    # 10. Push ke GitHub
    Write-Info "Mengirim commit ke $Remote/$Branch ..."
    git push $Remote $Branch
    if ($LASTEXITCODE -ne 0) {
        Write-Err "Push gagal ke $Remote/$Branch. Periksa koneksi, autentikasi GitHub, atau pull perubahan terbaru terlebih dahulu."
        Exit-WithPause 1
    }

    $lastHash = (git rev-parse --short HEAD).Trim()
    Write-Success "Berhasil commit ($lastHash) dan push ke $Remote/$Branch!"
    Exit-WithPause 0
}
finally {
    Pop-Location
}
