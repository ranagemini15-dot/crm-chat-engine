<#
.SYNOPSIS
    Skrip PowerShell untuk melakukan Git Commit (dan opsional Push) dengan aman di repositori CRM Chat Engine.

.EXAMPLE
    .\git-commit.ps1
    .\git-commit.ps1 -Message "feat(ui): update branding dan kalender promo"
    .\git-commit.ps1 -Message "chore: update config" -Push
    .\git-commit.ps1 -Message "docs: update README" -SkipTypecheck -Push
#>

param(
    [string]$Message = "",
    [switch]$Push,
    [switch]$SkipTypecheck,
    [switch]$DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

# Gunakan folder lokasi skrip jika ada .git, jika tidak pakai direktori aktif saat ini
$repoRoot = if ($PSScriptRoot -and (Test-Path (Join-Path $PSScriptRoot ".git"))) {
    $PSScriptRoot
} else {
    (Get-Location).Path
}

Set-Location $repoRoot

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "   GIT COMMIT HELPER (PowerShell)" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "Repo   : $repoRoot" -ForegroundColor Gray

# 1. Pastikan git tersedia & direktori adalah repo git
if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Write-Host "[ERROR] Git tidak ditemukan di PATH." -ForegroundColor Red
    exit 1
}

git rev-parse --is-inside-work-tree *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "[ERROR] Direktori '$repoRoot' bukan repositori Git." -ForegroundColor Red
    exit 1
}

$branch = (git rev-parse --abbrev-ref HEAD).Trim()
Write-Host "Branch : $branch" -ForegroundColor Gray

# 2. Tampilkan status perubahan
$statusOutput = git status --short
if (-not $statusOutput) {
    Write-Host "`n[INFO] Tidak ada perubahan file untuk di-commit. Working tree bersih." -ForegroundColor Green
    exit 0
}

Write-Host "`n=== Daftar Perubahan (git status -s) ===" -ForegroundColor Yellow
$statusOutput | ForEach-Object { Write-Host "  $_" }

# Peringatkan jika ada file backup .bak / sementara
$bakFiles = $statusOutput | Where-Object { $_ -match '\.(bak|tmp)$' }
if ($bakFiles) {
    Write-Host "`n[PERINGATAN] Terdeteksi file sementara/backup (.bak/.tmp) di atas." -ForegroundColor Yellow
    $confirmBak = Read-Host "Tetap lanjutkan commit tanpa menghapusnya? (y/N)"
    if ($confirmBak -notin @("y", "Y")) {
        Write-Host "[BATAL] Silakan bersihkan file .bak/.tmp terlebih dahulu." -ForegroundColor Cyan
        exit 0
    }
}

# 3. Opsional: Typecheck sebelum commit
if (-not $SkipTypecheck -and (Test-Path (Join-Path $repoRoot "package.json"))) {
    $runCheck = Read-Host "`nJalankan typecheck (@crm/api & @crm/web) sebelum commit? (y/N)"
    if ($runCheck -in @("y", "Y")) {
        Write-Host "`n[1/2] Menjalankan typecheck @crm/api..." -ForegroundColor Cyan
        npx pnpm@9.15.0 --filter @crm/api typecheck
        if ($LASTEXITCODE -ne 0) {
            Write-Host "[ERROR] Typecheck @crm/api gagal. Commit dibatalkan." -ForegroundColor Red
            exit 1
        }

        Write-Host "`n[2/2] Menjalankan typecheck @crm/web..." -ForegroundColor Cyan
        npx pnpm@9.15.0 --filter @crm/web typecheck
        if ($LASTEXITCODE -ne 0) {
            Write-Host "[ERROR] Typecheck @crm/web gagal. Commit dibatalkan." -ForegroundColor Red
            exit 1
        }
        Write-Host "[OK] Seluruh typecheck lulus." -ForegroundColor Green
    }
}

# 4. Minta pesan commit jika belum diberikan lewat parameter
if ([string]::IsNullOrWhiteSpace($Message)) {
    Write-Host ""
    $Message = Read-Host "Masukkan pesan commit (contoh: feat(ui): update kalender promo)"
}

if ([string]::IsNullOrWhiteSpace($Message)) {
    Write-Host "[BATAL] Pesan commit tidak boleh kosong." -ForegroundColor Red
    exit 1
}

# 5. Konfirmasi staging & commit
if ($DryRun) {
    Write-Host "`n[DRY RUN] Akan menjalankan:" -ForegroundColor Magenta
    Write-Host "  git add -A"
    Write-Host "  git commit -m `"$Message`""
    if ($Push) { Write-Host "  git push origin $branch" }
    exit 0
}

Write-Host "`nMenambahkan semua perubahan (git add -A)..." -ForegroundColor Cyan
git add -A
if ($LASTEXITCODE -ne 0) {
    Write-Host "[ERROR] git add gagal." -ForegroundColor Red
    exit 1
}

Write-Host "Melakukan commit..." -ForegroundColor Cyan
git commit -m $Message
if ($LASTEXITCODE -ne 0) {
    Write-Host "[ERROR] git commit gagal." -ForegroundColor Red
    exit 1
}

$lastCommit = (git log -1 --oneline).Trim()
Write-Host "[OK] Commit berhasil: $lastCommit" -ForegroundColor Green

# 6. Push ke remote jika diminta
if ($Push) {
    Write-Host "`nMengirim ke origin/$branch..." -ForegroundColor Cyan
    git push origin $branch
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[ERROR] git push gagal." -ForegroundColor Red
        exit 1
    }
    Write-Host "[OK] Push ke origin/$branch berhasil." -ForegroundColor Green
} else {
    Write-Host "`n(Tips: tambahkan -Push jika ingin langsung push ke origin/$branch)" -ForegroundColor Gray
}
