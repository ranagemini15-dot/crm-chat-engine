param(
  [string]$Target = 'tearans@192.168.1.6',
  [string]$RemoteDir = '/home/tearans/apps/crm',
  [string]$SshKey = "$env:USERPROFILE\.ssh\id_ed25519_syspro",
  [switch]$SkipBuild,
  [switch]$RunMigrate
)

$ErrorActionPreference = 'Stop'

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if (-not (Test-Path (Join-Path $repoRoot 'package.json'))) {
  throw "Repo root tidak valid: $repoRoot"
}

$sshArgs = @('-o', 'ConnectTimeout=10', '-o', 'BatchMode=yes')
$scpArgs = @('-o', 'ConnectTimeout=10', '-o', 'BatchMode=yes')
if ($SshKey -and (Test-Path $SshKey)) {
  $sshArgs += @('-i', $SshKey)
  $scpArgs += @('-i', $SshKey)
}

$stamp = Get-Date -Format 'yyyyMMddHHmmss'
$localArchive = Join-Path $env:TEMP "crm-deploy-$stamp.tar.gz"
$remoteArchive = "/tmp/crm-deploy-$stamp.tar.gz"

try {
  Write-Host "[1/4] Mengarsipkan kode bersih dari $repoRoot..." -ForegroundColor Cyan
  Push-Location $repoRoot
  try {
    & tar.exe `
      --exclude='.git' `
      --exclude='node_modules' `
      --exclude='.next' `
      --exclude='dist' `
      --exclude='.env' `
      --exclude='infra/.env.vm' `
      --exclude='infra/.crm_app_pass' `
      --exclude='infra/volumes' `
      --exclude='crm_backup.sql' `
      --exclude='apps/api/uploads' `
      --exclude='*.tsbuildinfo' `
      --exclude='*.log' `
      -czf $localArchive .
    if ($LASTEXITCODE -ne 0) {
      throw "tar gagal membuat arsip (exit $LASTEXITCODE)"
    }
  } finally {
    Pop-Location
  }

  $sizeMb = [Math]::Round((Get-Item $localArchive).Length / 1MB, 2)
  Write-Host "      Arsip siap: $sizeMb MB" -ForegroundColor DarkGray

  Write-Host "[2/4] Mengirim kode ke ${Target}:${RemoteDir}..." -ForegroundColor Cyan
  & scp @scpArgs $localArchive "${Target}:${remoteArchive}"
  if ($LASTEXITCODE -ne 0) {
    throw "scp gagal mengirim arsip ke VM (exit $LASTEXITCODE)"
  }

  $extractScript = @"
set -eu
mkdir -p "$RemoteDir"
tar -xzf "$remoteArchive" -C "$RemoteDir"
rm -f "$remoteArchive"
rm -f "$RemoteDir/apps/web/next.config.ts"
chmod +x "$RemoteDir/infra/deploy-prod.sh" "$RemoteDir/infra/init-db.prod.sh" 2>/dev/null || true
"@ -replace "`r`n", "`n"
  $extractB64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($extractScript))
  & ssh @sshArgs $Target "echo $extractB64 | base64 -d | bash"
  if ($LASTEXITCODE -ne 0) {
    throw "Ekstraksi kode di VM gagal (exit $LASTEXITCODE)"
  }

  $buildFlag = if ($SkipBuild) { '' } else { '--build' }
  $runMigFlag = if ($RunMigrate) { '1' } else { '0' }

  Write-Host "[3/4] Menjalankan docker compose di VM (SkipBuild=$SkipBuild, RunMigrate=$RunMigrate)..." -ForegroundColor Cyan
  $deployScript = @"
set -eu
cd "$RemoteDir"
if [ ! -f infra/.env.vm ]; then
  echo "[ERROR] infra/.env.vm tidak ditemukan di $RemoteDir" >&2
  exit 1
fi
if [ "$runMigFlag" = "1" ]; then
  echo "[INFO] Menjalankan migrasi database one-shot..."
  set -a
  . infra/.env.vm
  set +a
  docker compose --env-file infra/.env.vm -f infra/docker-compose.vm.yml build api
  docker compose --env-file infra/.env.vm -f infra/docker-compose.vm.yml run --rm --no-deps -T \
    -w /app/apps/api \
    -e NODE_ENV=production \
    -e DATABASE_ADMIN_URL="`$DATABASE_ADMIN_URL" \
    api node dist/src/database/migrate.js < /dev/null
fi
docker compose --env-file infra/.env.vm -f infra/docker-compose.vm.yml up -d $buildFlag
echo ""
echo "=== [4/4] Status Container CRM ==="
docker compose --env-file infra/.env.vm -f infra/docker-compose.vm.yml ps
"@ -replace "`r`n", "`n"
  $deployB64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($deployScript))
  & ssh @sshArgs $Target "echo $deployB64 | base64 -d | bash"
  if ($LASTEXITCODE -ne 0) {
    throw "Deploy docker compose di VM gagal (exit $LASTEXITCODE)"
  }

  Write-Host "`n[OK] Deploy ke ${Target} selesai." -ForegroundColor Green
} finally {
  if (Test-Path -LiteralPath $localArchive) {
    Remove-Item -LiteralPath $localArchive -Force -ErrorAction SilentlyContinue
  }
}
