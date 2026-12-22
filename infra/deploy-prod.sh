#!/bin/sh
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"
COMPOSE_FILE="$REPO_ROOT/infra/docker-compose.prod.yml"
ENV_FILE="$REPO_ROOT/.env"
MODE="${1:-deploy}"

if [ ! -f "$ENV_FILE" ]; then
  echo "[ERROR] File .env tidak ditemukan di $ENV_FILE" >&2
  echo "Salin .env.production.example menjadi .env lalu isi seluruh secret produksi." >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a

ERRORS=0

require_var() {
  var_name="$1"
  eval "var_val=\${$var_name:-}"
  if [ -z "$var_val" ]; then
    echo "[FAIL] $var_name wajib diisi." >&2
    ERRORS=$((ERRORS + 1))
  fi
}

forbid_value() {
  var_name="$1"
  forbidden="$2"
  eval "var_val=\${$var_name:-}"
  case "$var_val" in
    *"$forbidden"*)
      echo "[FAIL] $var_name masih menggunakan placeholder/default dev ($forbidden)." >&2
      ERRORS=$((ERRORS + 1))
      ;;
  esac
}

echo "[1/5] Menjalankan preflight validasi environment produksi..."

for v in POSTGRES_ADMIN_PASSWORD CRM_APP_PASSWORD DATABASE_ADMIN_URL DATABASE_URL REDIS_PASSWORD \
         MINIO_ROOT_USER MINIO_ROOT_PASSWORD EVOLUTION_PUBLIC_URL EVOLUTION_API_KEY \
         JWT_SECRET APP_ENCRYPTION_KEY CORS_ALLOWED_ORIGINS NEXT_PUBLIC_API_URL; do
  require_var "$v"
done

for v in POSTGRES_ADMIN_PASSWORD CRM_APP_PASSWORD DATABASE_ADMIN_URL DATABASE_URL REDIS_PASSWORD \
         MINIO_ROOT_USER MINIO_ROOT_PASSWORD EVOLUTION_API_KEY JWT_SECRET APP_ENCRYPTION_KEY \
         CORS_ALLOWED_ORIGINS NEXT_PUBLIC_API_URL EVOLUTION_PUBLIC_URL; do
  forbid_value "$v" "CHANGE_ME"
done

forbid_value DATABASE_ADMIN_URL "postgres_dev_password"
forbid_value DATABASE_URL "crm_app_dev_password"
forbid_value POSTGRES_ADMIN_PASSWORD "postgres_dev_password"
forbid_value CRM_APP_PASSWORD "crm_app_dev_password"
forbid_value MINIO_ROOT_PASSWORD "minioadmin_dev"
forbid_value EVOLUTION_API_KEY "change_me_evolution_api_key"
forbid_value JWT_SECRET "change_me_jwt_secret_dev_only"
forbid_value APP_ENCRYPTION_KEY "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"

JWT_LEN="$(printf '%s' "${JWT_SECRET:-}" | wc -c | tr -d ' ')"
if [ "$JWT_LEN" -lt 32 ]; then
  echo "[FAIL] JWT_SECRET minimal 32 karakter (saat ini $JWT_LEN)." >&2
  ERRORS=$((ERRORS + 1))
fi

if ! printf '%s' "${APP_ENCRYPTION_KEY:-}" | grep -Eq '^[0-9a-fA-F]{64}$'; then
  echo "[FAIL] APP_ENCRYPTION_KEY wajib tepat 64 karakter hex (hasil openssl rand -hex 32)." >&2
  ERRORS=$((ERRORS + 1))
fi

if [ "${CORS_ALLOWED_ORIGINS:-}" = "*" ]; then
  echo "[FAIL] CORS_ALLOWED_ORIGINS tidak boleh '*' di produksi." >&2
  ERRORS=$((ERRORS + 1))
fi

if [ "$ERRORS" -gt 0 ]; then
  echo "[ABORT] Preflight gagal dengan $ERRORS kesalahan. Perbaiki $ENV_FILE terlebih dahulu." >&2
  exit 1
fi

echo "[OK] Seluruh validasi environment produksi lolos."

if [ "$MODE" = "--check" ]; then
  echo "[INFO] Mode --check selesai tanpa menjalankan build/deploy."
  exit 0
fi

cd "$REPO_ROOT"

echo "[2/5] Membangun image produksi (api & web)..."
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" build api web

echo "[3/5] Menyalakan layanan infrastruktur (postgres, redis, minio)..."
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" up -d postgres redis minio minio-init

echo "[INFO] Menunggu postgres siap menerima koneksi..."
ATTEMPTS=0
until docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" exec -T postgres pg_isready -U "${POSTGRES_ADMIN_USER:-postgres}" >/dev/null 2>&1; do
  ATTEMPTS=$((ATTEMPTS + 1))
  if [ "$ATTEMPTS" -ge 30 ]; then
    echo "[ERROR] PostgreSQL belum siap setelah 60 detik." >&2
    exit 1
  fi
  sleep 2
done

echo "[4/5] Menjalankan migrasi database (one-shot dengan DATABASE_ADMIN_URL)..."
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" run --rm --no-deps \
  -e NODE_ENV=production \
  -e DATABASE_ADMIN_URL="$DATABASE_ADMIN_URL" \
  api node apps/api/dist/src/database/migrate.js

echo "[5/5] Menyalakan layanan aplikasi (evolution-api, api, worker, web)..."
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" up -d evolution-api api worker web

echo ""
echo "=== Status Container Produksi ==="
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" ps
echo ""
echo "[OK] Deploy selesai. Cek healthcheck API:"
echo "     curl -fsS http://127.0.0.1:${API_PORT:-3001}/api/v1/health/live"
