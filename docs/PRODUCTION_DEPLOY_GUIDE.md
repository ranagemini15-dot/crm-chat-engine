# Panduan Deploy Produksi — CRMChatEngineBroadcast (VPS Linux)

Panduan ini menjelaskan langkah deploy produksi menggunakan [docker-compose.prod.yml](file:///d:/AntiGravity/crm-chat-engine/infra/docker-compose.prod.yml) dengan pemisahan proses **`api`** (`APP_ROLE=api`), **`worker`** (`APP_ROLE=worker`), dan **`web`** (Next.js).

---

## 1. Spesifikasi Minimum VPS & Firewall

- **OS:** Ubuntu 22.04 / 24.04 LTS (64-bit)
- **Resource Minimum:** 4 vCPU, **6 GB RAM** (rekomendasi **8 GB RAM**), 50 GB SSD
  - Estimasi batas memori default: `postgres` 1024m + `redis` 384m + `minio` 512m + `evolution-api` 768m + `api` 768m + `worker` 1024m + `web` 512m ≈ **5 GB**.
- **Software:** Docker Engine + Docker Compose v2, Nginx, Certbot (`python3-certbot-nginx`)
- **Firewall (UFW):** hanya buka port SSH (`22`), HTTP (`80`), dan HTTPS (`443`). Port `3000`, `3001`, `8085`, `5432`, `6379`, `9000` hanya terikat ke `127.0.0.1` atau jaringan internal Docker `crm_net`.

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
```

---

## 2. Clone Repo & Siapkan `.env` Produksi

```bash
git clone <URL_REPO_ANDA> /opt/crm-chat-engine
cd /opt/crm-chat-engine
cp .env.production.example .env
```

Generate secret kuat lalu isi ke `.env`:

```bash
openssl rand -hex 32      # APP_ENCRYPTION_KEY (wajib 64 karakter hex)
openssl rand -base64 36   # JWT_SECRET, password DB/Redis/MinIO/Evolution
```

Pastikan variabel berikut sesuai domain produksi:
- `CORS_ALLOWED_ORIGINS=https://crm.domainanda.com`
- `NEXT_PUBLIC_API_URL=https://crm.domainanda.com/api/v1`
- `SHORTLINK_BASE_URL=https://crm.domainanda.com`
- `EVOLUTION_PUBLIC_URL=https://wa.domainanda.com`
- `DATABASE_ADMIN_URL` memakai password `POSTGRES_ADMIN_PASSWORD` (dipakai **hanya** saat migrasi one-shot)
- `DATABASE_URL` memakai user non-superuser `crm_app` dengan `CRM_APP_PASSWORD` (PostgreSQL RLS tetap ketat)

---

## 3. Preflight Check & Deploy

Berikan izin eksekusi pada skrip Linux:

```bash
chmod +x infra/deploy-prod.sh infra/init-db.prod.sh
```

Jalankan validasi environment terlebih dahulu:

```bash
./infra/deploy-prod.sh --check
```

Jika seluruh pemeriksaan `[OK]`, jalankan deploy penuh (build image → start infra → migrasi DB → start `evolution-api`, `api`, `worker`, `web`):

```bash
./infra/deploy-prod.sh
```

> **Catatan:** Pada VPS dengan RAM terbatas, aktifkan swap 2–4 GB sebelum `docker compose build` agar build Next.js tidak kehabisan memori.

---

## 3B. Migrasi Database & Bootstrap Super Admin Awal

Skrip `migrate.js` berjalan secara idempoten dengan PostgreSQL advisory lock (`pg_advisory_lock`) dan transaksi per file migrasi. Seluruh migrasi `0001`–`0042` telah dilengkapi rekonsiliasi skema (`0024_prereq_bot_media_and_columns.sql` & `0042_prod_deploy_schema_reconcile.sql`) sehingga aman untuk **install baru di server kosong** maupun **upgrade server yang sudah berjalan**.

**Backup wajib sebelum migrasi pada server yang sudah memiliki data:**
```bash
docker compose --env-file /opt/crm-chat-engine/.env -f /opt/crm-chat-engine/infra/docker-compose.prod.yml \
  exec -T postgres pg_dump -U postgres -d crm_saas_db | gzip > /var/backups/crm_saas_pre_migrate_$(date +%F_%H%M).sql.gz
```

**Cek daftar migrasi yang belum dijalankan (`--status`):**
```bash
./infra/deploy-prod.sh --migrate-status
```

**Jalankan migrasi database saja (tanpa restart/rebuild penuh):**
```bash
./infra/deploy-prod.sh --migrate-only
```

**Bootstrap akun Super Admin awal (sekali saja saat server baru kosong):**
```bash
set -a; . ./.env; set +a
docker compose --env-file .env -f infra/docker-compose.prod.yml run --rm --no-deps \
  -e NODE_ENV=production \
  -e DATABASE_ADMIN_URL="$DATABASE_ADMIN_URL" \
  -e SEED_ADMIN_EMAIL="owner@domainanda.com" \
  -e SEED_ADMIN_PASSWORD="GantiPasswordKuatMin12Karakter!" \
  -e SEED_ADMIN_ROLE="super_admin" \
  api node apps/api/dist/src/database/seed.js
```

> **Keamanan:** Di mode `NODE_ENV=production`, `seed.js` menolak password default (`Admin12345!`), placeholder `CHANGE_ME`, atau panjang `< 12` karakter, dan tidak pernah mencetak password maupun API key penuh ke log.

---

## 4. Konfigurasi Nginx & SSL (HTTPS)

1. Salin template [nginx.prod.conf.example](file:///d:/AntiGravity/crm-chat-engine/infra/nginx.prod.conf.example):
   ```bash
   sudo cp infra/nginx.prod.conf.example /etc/nginx/sites-available/crm.domainanda.com
   sudo sed -i 's/crm.domainanda.com/DOMAIN_ANDA/g' /etc/nginx/sites-available/crm.domainanda.com
   sudo ln -s /etc/nginx/sites-available/crm.domainanda.com /etc/nginx/sites-enabled/
   ```
2. Terbitkan sertifikat TLS dengan Certbot, lalu reload Nginx:
   ```bash
   sudo certbot --nginx -d DOMAIN_ANDA
   sudo nginx -t && sudo systemctl reload nginx
   ```
3. Pastikan `location /socket.io/` meneruskan header `Upgrade` dan `Connection` agar Live Chat & presence WebSocket `/inbox` stabil.

---

## 5. Verifikasi Pasca-Deploy

```bash
# Status & healthcheck seluruh container
docker compose --env-file .env -f infra/docker-compose.prod.yml ps

# Liveness API (Postgres + Redis + role=api)
curl -fsS http://127.0.0.1:3001/api/v1/health/live

# Full healthcheck (termasuk Evolution API)
curl -fsS http://127.0.0.1:3001/api/v1/health

# Cek log worker (memastikan APP_ROLE=worker tanpa port HTTP)
docker logs --tail 50 crm-worker-prod
```

---

## 6. Update Rutin, Backup & Rollback

**Update versi aplikasi:**
```bash
git pull origin main
./infra/deploy-prod.sh
```

**Backup PostgreSQL harian (cron):**
```bash
docker compose --env-file /opt/crm-chat-engine/.env -f /opt/crm-chat-engine/infra/docker-compose.prod.yml \
  exec -T postgres pg_dump -U postgres -d crm_saas_db | gzip > /var/backups/crm_saas_$(date +%F).sql.gz
```

**Rollback cepat:**
```bash
git log --oneline -n 5
git checkout <COMMIT_STABIL>
./infra/deploy-prod.sh
```
