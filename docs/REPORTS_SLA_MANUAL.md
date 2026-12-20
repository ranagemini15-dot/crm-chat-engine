# Dokumentasi Teknis & Operasional — Modul Reports, SLA & Agent Scorecard

Dokumen ini mendokumentasikan arsitektur, optimasi performa, kalkulasi **SLA berbasis Jam Operasional (Business Hours Aware)**, **Agent Scorecard**, **Analisa Bisnis Lintas-Modul**, **Export Anti-OOM**, serta **RBAC** pada modul **Reports** di **CRMChatEngineBroadcast**.

> Untuk panduan pengguna non-teknis di dalam aplikasi, buka menu **Buku Panduan** (`/help`) atau tekan **`F1`** pada halaman `/reports`.

---

## 1. Ringkasan Tujuan & Masalah yang Diperbaiki

Sebelum optimasi, `GET /api/v1/reports/overview` menjalankan 11 query agregasi live secara sekuensial tanpa cache dan tanpa composite index analitik, menghitung SLA 24/7 sehingga chat malam hari menjatuhkan skor agen, mencampur balasan AI Bot dengan balasan manusia, tidak memiliki RBAC per peran, serta hanya mengekspor 16 baris CSV di browser.

Hasil optimasi:
1. **Anti-Timeout & Pemisahan Beban Query:** 18 composite/partial indexes, tabel *pre-aggregated summary* harian & per jam, caching Redis (TTL 180 detik), dan pemrosesan latar belakang via BullMQ worker agar pembukaan laporan bulanan tidak memperlambat **Inbox** maupun **Broadcasts**.
2. **Akurasi SLA Jam Kerja:** Mesin `calculateBusinessSeconds()` di `@crm/shared` memperhitungkan zona waktu workspace (`WIB`/`WITA`/`WIT` / IANA), jadwal per hari (`mon`–`sun`), hari libur (`YYYY-MM-DD`), serta memisahkan metrik **AI Bot** dari **Agen Manusia**.
3. **Agent Scorecard & Analisa Bisnis Standar Enterprise:** Status Online/Offline real-time via Redis presence, FRT/ART/Resolution Time jam kerja, SLA Breach Rate, CSAT 1–5, funnel **CTWA Ads → Percakapan → Order Commerce & SYSPRO ERP**, performa delivery **Broadcasts**, perbandingan periode (*Period-over-Period*), dan filter kustom.
4. **Export Anti-OOM & RBAC Ketat:** Streaming CSV (`UTF-8 BOM`) + export latar belakang (`xlsx` multi-sheet, `pdf` 1.4 ringan tanpa Chromium, `csv` besar), serta pembatasan akses `owner`/`admin` vs `supervisor` vs `agent` tanpa *breaking changes* pada API lama.

---

## 2. Arsitektur Database & Migrasi `0035`

File migrasi: `apps/api/src/database/migrations/0035_reports_analytics_sla_scorecard.sql`  
Sinkronisasi Drizzle: `apps/api/src/database/schema.ts`

### A. Penambahan Kolom
| Tabel | Kolom Baru | Fungsi |
| :--- | :--- | :--- |
| `tenants` | `sla_config JSONB` | Konfigurasi mode SLA, zona waktu, target FRT/ART/Resolution, jadwal Senin–Minggu, dan daftar hari libur. |
| `messages` | `sender_user_id UUID` | Atribusi agen manusia pengirim pesan untuk menghitung total balasan & FRT per agen. |
| `conversations` | `first_inbound_at`, `first_bot_reply_at`, `handover_at`, `first_human_reply_at`, `first_human_agent_id`, `resolved_at` | Penanda lifecycle percakapan untuk kalkulasi SLA presisi. |
| `conversations` | `frt_business_seconds`, `bot_frt_seconds`, `art_business_seconds`, `resolution_business_seconds`, `sla_breached`, `sla_computed_at` | Hasil kalkulasi SLA ter-persistensi oleh worker agar tidak dihitung ulang setiap kali dashboard dibuka. |
| `conversations` | `csat_score` (CHECK 1–5), `csat_comment`, `csat_rated_at` | Penyimpanan skor dan ulasan kepuasan pelanggan per tiket. |

### B. 18 Composite & Partial Indexes
* **`messages`:**
  * `idx_messages_tenant_created (tenant_id, created_at DESC)`
  * `idx_messages_tenant_channel_created (tenant_id, channel_id, created_at DESC)`
  * `idx_messages_tenant_dir_sender_created (tenant_id, direction, sender_type, created_at DESC)`
  * `idx_messages_tenant_conv_sla (tenant_id, conversation_id, direction, sender_type, created_at ASC)`
  * `idx_messages_tenant_sender_user (tenant_id, sender_user_id, created_at DESC) WHERE sender_user_id IS NOT NULL`
* **`conversations`:**
  * `idx_conversations_tenant_created (tenant_id, created_at DESC)`
  * `idx_conversations_tenant_agent_status_created (tenant_id, assigned_agent_id, ticket_status, created_at DESC)`
  * `idx_conversations_tenant_channel_created (tenant_id, channel_id, created_at DESC)`
  * `idx_conversations_tenant_resolved (tenant_id, resolved_at DESC) WHERE resolved_at IS NOT NULL`
  * `idx_conversations_tenant_sla_pending (tenant_id, updated_at DESC) WHERE sla_computed_at IS NULL`
* **`broadcast_logs` & `broadcast_campaigns`:**
  * `idx_broadcast_logs_tenant_status_created (tenant_id, status, created_at DESC)`
  * `idx_broadcast_logs_tenant_channel_created (tenant_id, channel_id, created_at DESC)`
  * `idx_broadcast_campaigns_tenant_created (tenant_id, created_at DESC)`
* **`sales_deals`, `commerce_orders`, `ctwa_events`, `wa_flow_submissions`:**
  * `idx_sales_deals_tenant_stage_created (tenant_id, stage, created_at DESC)`
  * `idx_commerce_orders_tenant_payment_created (tenant_id, payment_status, created_at DESC)`
  * `idx_commerce_orders_tenant_erp_so (tenant_id, created_at DESC) WHERE erp_so_number IS NOT NULL`
  * `idx_ctwa_events_tenant_type_created (tenant_id, event_type, created_at DESC)`
  * `idx_wa_flow_submissions_tenant_created (tenant_id, created_at DESC)`

### C. 3 Tabel Baru (Multi-Tenant + PostgreSQL RLS)
Seluruh tabel di bawah memiliki kolom `tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE`, mengaktifkan `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` dengan kebijakan `tenant_isolation_policy`, dan diberi hak akses ke role `crm_app`:
1. **`analytics_daily_summary`:** Agregasi harian (`inbound_count`, `outbound_count`, `ai_reply_count`, `human_reply_count`, tiket dibuka/selesai, handover, AI deflection, akumulasi detik FRT/Bot FRT/ART/Resolution, SLA met/breach, CSAT). Kunci unik: `(tenant_id, summary_date, channel_key, agent_key)`.
2. **`analytics_hourly_summary`:** Agregasi pesan per jam untuk grafik jam sibuk. Kunci unik: `(tenant_id, bucket_hour, channel_key)`.
3. **`report_export_jobs`:** Pelacakan tugas export latar belakang (`csv`/`xlsx`/`pdf`), status (`queued`/`processing`/`completed`/`failed`), jumlah baris, `role_scope`, path file, dan waktu kedaluwarsa (`expires_at = NOW() + 24 jam`).

---

## 3. Strategi Performa: Hybrid Query, Redis Cache & Docker Worker

* **Antrean BullMQ:** `QUEUE_REPORTS_ANALYTICS = 'reports-analytics'` (`packages/shared/src/queue.constants.ts`).
* **Worker (`apps/api/src/modules/crm/reports.worker.ts`):**
  * Job `rollup-tenant`: menghitung kolom SLA percakapan yang `sla_computed_at IS NULL` (batch 200) dan melakukan `UPSERT` ke `analytics_hourly_summary` serta `analytics_daily_summary`.
  * Job `recompute-conversation-sla`: komputasi ulang SLA untuk 1 percakapan secara asinkron.
  * Job `export-report`: menulis file `csv` streaming, `xlsx` multi-sheet (Ringkasan & SLA, Agent Scorecard, Tren Harian, Funnel & Broadcast, Performa Channel), atau `pdf` ringkas ke `uploads/report-exports/`.
* **Jadwal Cron (aman multi-replica via Redis distributed lock):**
  * `@Cron(CronExpression.EVERY_HOUR)` — lock `reports:cron:hourly:lock` (`EX 3000`): roll-up kemarin & hari berjalan.
  * `@Cron('15 1 * * *')` — lock `reports:cron:nightly:lock` (`EX 3600`): rekonsiliasi harian + hapus file export yang melewati `expires_at`.
* **Redis Cache (`reports.service.ts`):**
  * Key: `reports:overview:v2:{tenantId}:{scopeHash}`, TTL `180 detik`.
  * Tombol **Segarkan** (`?refresh=1`) mem-bypass cache dengan rate-limit `15 detik` per user.
  * Untuk query tenant tanpa filter channel/supervisor, hari-hari lampau dibaca langsung dari `analytics_daily_summary` dan hanya hari berjalan yang diagregasi live (`dataSource: 'hybrid_summary'`).
  * Saat konfigurasi SLA diperbarui, cache tenant otomatis diinvalidasi dan job backfill `rollup-tenant` langsung dimasukkan ke antrean.

---

## 4. Mesin SLA Berbasis Jam Operasional (Business Hours Aware)

Utilitas inti: `packages/shared/src/business-hours.util.ts`

### A. Standar Default Enterprise (`DEFAULT_TENANT_SLA_CONFIG`)
* **Mode:** `'business_hours'` *(opsi lain: `'24_7'`)*
* **Timezone:** fallback ke `tenants.timezone` (`'Asia/Jakarta'`)
* **Target FRT (Human First Response Time):** `15 menit`
* **Target ART (Average Response Time per giliran):** `10 menit`
* **Target Resolution Time:** `240 menit` (`4 jam kerja`)
* **Jadwal Standar:** `Sen–Jum 08:00–17:00`, `Sab 08:00–13:00`, `Min tutup` *(otomatis menyesuaikan `tenants.business_hours` lama bila sudah diatur)*
* **Hari Libur (`holidays`):** array tanggal `YYYY-MM-DD` *(UI menyediakan preset Libur Nasional 2026)*

### B. Pemisahan AI Bot vs Agen Manusia
| Metrik | Definisi | Satuan |
| :--- | :--- | :--- |
| **Bot FRT** | `first_inbound_at` → `first_bot_reply_at` (`sender_type LIKE 'bot_%'`, wall-clock) | Detik |
| **Human FRT** | `COALESCE(handover_at, first_inbound_at)` → `first_human_reply_at` (`sender_type = 'human'`, jam kerja) | Menit kerja |
| **Human ART** | Rata-rata waktu respons agen manusia pada tiap giliran pesan pelanggan → balasan manusia (jam kerja) | Menit kerja |
| **Resolution Time** | Waktu efektif dari `handover_at` / `first_inbound_at` hingga `resolved_at` (jam kerja) | Menit kerja |
| **SLA Breach Rate** | Persentase tiket terukur dengan `frt_business_seconds > frtTargetMinutes * 60` | `%` |
| **AI Deflection Rate** | Persentase tiket `resolved` yang ditangani penuh bot tanpa balasan manusia | `%` |

### C. Contoh Kasus Nyata
Pelanggan mengirim pesan pukul **23:00 WIB** (Senin), jadwal kerja **08:00–17:00 WIB**, dan agen membalas pukul **08:05 WIB** (Selasa):
* **Perhitungan lama (24/7):** `545 menit` (9 jam 5 menit) → tercatat melanggar SLA.
* **Perhitungan baru (`business_hours`):** **`300 detik` (5 menit)** → **Patuh SLA**.

---

## 5. Agent Scorecard, Presence Real-Time & CSAT

* **Inbox Hooks Minimal:**
  * `apps/api/src/modules/inbox/inbox.gateway.ts` — mencatat status `online`/`offline` dan `lastSeenAt` ke Redis hash `presence:tenant:{tenantId}:agents` (TTL 6 jam) + event socket `agent:heartbeat`.
  * `apps/api/src/modules/inbox/inbox.controller.ts` — menyimpan `sender_user_id`, `first_human_reply_at`, `first_human_agent_id`, `handover_at`, `resolved_at`, mereset `sla_computed_at = NULL`, dan menambah endpoint `POST /api/v1/inbox/conversations/:id/csat` (rating `1–5` + komentar opsional).
* **Metrik Agent Scorecard:**
  * Status online real-time, nama supervisor, `Assigned / Resolved / Open`, `Resolution Rate (%)`, `Human FRT`, `ART`, `Resolution Time`, `SLA Compliance (%)`, `SLA Breach Count & Rate (%)`, `CSAT Avg & Count`, serta total balasan agen (`messages.sender_user_id`).
* **Drill-Down Detail Agen (`GET /api/v1/reports/agents/:agentId`):**
  * Menampilkan `DetailDrawer` berisi ringkasan metrik agen, daftar hingga 25 tiket yang melanggar SLA lengkap dengan tautan langsung ke `/inbox?conversationId=...`, serta daftar ulasan CSAT terbaru.

---

## 6. Analisa Bisnis Lintas-Modul & Export Anti-OOM

* **Perbandingan Periode (*Period-over-Period*):** Menghitung delta % dan absolut terhadap periode sebelumnya dengan durasi hari identik.
* **Funnel End-to-End:** `ctwa_events` (klik & lead) → percakapan ter-atribusi CTWA → `commerce_orders` (order lunas, omzet, AOV) + porsi order tersinkron **SYSPRO ERP** (`erp_so_number IS NOT NULL`) + `sales_deals` (terfilter periode) & `wa_flow_submissions`.
* **Performa Broadcast:** Kampanye, target, terkirim, gagal, **Delivery Rate (%)**, **CTA CTR (%)**, **Reply Rate (%)**, dan tabel kampanye terbaru.
* **Performa Per Nomor WA:** Engine (`Cloud API` / `Baileys`), status koneksi, volume masuk/keluar, Human FRT, dan kepatuhan SLA per channel.
* **Export Anti-OOM:**
  * **Streaming CSV (`GET /api/v1/reports/export/stream`):** Mengalirkan baris dengan cursor pagination (batch 500) dan UTF-8 BOM langsung ke HTTP response tanpa menumpuk seluruh dataset di RAM.
  * **Background Worker (`POST /api/v1/reports/exports`):** Mendukung format `xlsx` (multi-sheet), `pdf` (PDF 1.4 murni ringan tanpa headless browser), dan `csv` besar. File disimpan 24 jam lalu dibersihkan otomatis oleh cron malam.

---

## 7. RBAC Scoping & Referensi Endpoint API

| Peran | Scope | Akses Data | Ubah Jam Kerja & SLA |
| :--- | :--- | :--- | :--- |
| `super_admin`, `owner`, `admin` | `tenant` | Semua tim, semua nomor WA, funnel bisnis, revenue Commerce/SYSPRO | Ya |
| `supervisor` | `team` | Dirinya + anggota dengan `users.spv_user_id = user.sub` | Tidak (read-only) |
| `agent` | `self` | Scorecard & SLA pribadinya saja (data bisnis & agen lain tidak dikirim backend) | Tidak |

| Method & Endpoint | Fungsi | Catatan |
| :--- | :--- | :--- |
| `GET /api/v1/reports/overview` | Data lengkap dashboard Reports | 100% *backward-compatible* (`?days=7/30/90` tetap didukung) + `?from&to&channelId&supervisorId&refresh` |
| `GET /api/v1/reports/filters` | Opsi filter nomor WA & daftar tim supervisor | Ter-scope sesuai RBAC |
| `GET /api/v1/reports/agent-scorecard` | Data Agent Scorecard terfilter | Ter-scope sesuai RBAC |
| `GET /api/v1/reports/agents/:agentId` | Drill-down detail agen, tiket breach & CSAT | Agent hanya boleh membuka ID sendiri; SPV hanya timnya |
| `GET /api/v1/reports/sla-config` | Baca konfigurasi jam kerja & target SLA | Semua user terautentikasi |
| `PATCH /api/v1/reports/sla-config` | Perbarui jadwal jam kerja, libur & target SLA | Khusus `owner` / `admin` (+ audit log & recompute) |
| `GET /api/v1/reports/export/stream` | Streaming CSV instan (UTF-8 BOM) | Mendukung `summary`, `agent_scorecard`, `sla_tickets`, `daily_trend`, `business_funnel` |
| `POST /api/v1/reports/exports` | Antrekan job export async (`csv`/`xlsx`/`pdf`) | Diproses `ReportsWorker` |
| `GET /api/v1/reports/exports` | Daftar riwayat job export | Tenant admin lihat semua; SPV/agent lihat miliknya |
| `GET /api/v1/reports/exports/:jobId/download` | Unduh file hasil export worker | Validasi kepemilikan & path safety |
| `POST /api/v1/inbox/conversations/:id/csat` | Simpan penilaian CSAT 1–5 & komentar | Terhubung ke Inbox & Agent Scorecard |

---

## 8. Deploy & Verifikasi

```powershell
# 1. Jalankan migrasi 0035 (wajib saat deploy)
pnpm --filter @crm/api db:migrate

# 2. Verifikasi build & unit test
pnpm --filter @crm/shared build
pnpm --filter @crm/api exec tsx --test test/unit/reports-sla.unit.spec.ts
pnpm --filter @crm/api typecheck
pnpm --filter @crm/api build
pnpm --filter @crm/web typecheck
pnpm --filter @crm/web build
```
*Catatan hasil verifikasi:* Seluruh **8/8 unit test SLA jam kerja** (`23:00 → 08:05 = 300 dtk`, dalam jam kerja, lintas tutup kantor, akhir pekan, hari libur nasional, mode `24_7`, `WITA`/`WIT`, kompatibilitas legacy), typecheck, serta build API dan Web lulus **0 error**.
