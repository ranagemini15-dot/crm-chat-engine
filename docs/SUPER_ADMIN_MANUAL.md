# Buku Panduan Khusus Super Admin — CRMChatEngineBroadcast

**Dokumen:** `docs/SUPER_ADMIN_MANUAL.md`
**Audiens:** Platform Owner, Tim Ops/SRE, Support L2/L3, dan Administrator Platform
**Rute Antarmuka:** `http://localhost:3000/super-admin` (sesuaikan domain pada produksi)
**Prefix API Backend:** `/api/v1/super-admin/*` (wajib role `super_admin`)
**Pembaruan Terakhir:** 20 Desember 2026

> **Catatan:** Panduan ini terpisah dari `docs/USER_MANUAL.md` (untuk Admin Tenant, Sales, CS, dan tim ERP). Hanya peran platform `super_admin` yang diizinkan mengakses halaman dan endpoint di bawah ini.

---

## 1. Peran, Tanggung Jawab & Prinsip Keamanan

Konsol **Super Admin** adalah **Control Plane** lintas tenant untuk mengelola stabilitas platform **CRMChatEngineBroadcast**, terpisah dari pengaturan workspace milik masing-masing **Tenant Admin** (`owner` / `admin`).

### 1.1 Perbedaan Super Admin vs Tenant Admin

| Aspek | Super Admin (`super_admin`) | Tenant Admin (`owner` / `admin`) |
| --- | --- | --- |
| Cakupan Data | Lintas seluruh tenant (metadata operasional) | Terisolasi satu tenant melalui PostgreSQL RLS |
| Manajemen Workspace | Provisioning tenant, suspend/aktifkan, override kuota & paket, feature flags | Kelola profil perusahaan sendiri, jam kerja, dan tim |
| Keamanan & Sesi | Force Logout user/tenant, Support Impersonation beraudit | Mengelola user & role di dalam tenant sendiri |
| Operasional Infra | Monitor PostgreSQL/Redis/Evolution, kontrol 7 antrean BullMQ, sync status channel | Kelola koneksi WhatsApp milik tenant sendiri |
| ERP & AI Governance | Pantau kesehatan integrasi ERP, error rate External API, token AI, kill-switch AI Advisor | Konfigurasi kredensial ERP/POS, BYOK Gemini, Bot Studio |
| Batasan Privasi | Tidak menampilkan isi chat pelanggan, raw `number_key`, password, API key mentah, atau payload nota | Mengakses data percakapan dan transaksi tenant sendiri |

### 1.2 Prinsip Wajib (*Guardrails*)

1. **Mutasi Lintas Tenant via `SECURITY DEFINER`:** Seluruh fungsi lintas tenant di `SuperAdminController` dijalankan melalui PostgreSQL `SECURITY DEFINER` (`SET search_path = public`), dengan `REVOKE ALL FROM PUBLIC` dan `GRANT EXECUTE` terbatas ke `crm_app`.
2. **Privacy by Design:** `number_key` disamarkan (`left(6) || '••••' || right(4)`), payload *failed jobs* disaring memakai *allowlist* ID teknis, `base_url` ERP dipotong hingga `origin`, serta `request_payload`/`response_payload` tidak dikembalikan dari `external_api_logs`.
3. **Audit Trail Append-Only:** Setiap aksi mutasi dicatat pada `super_admin_audit_logs` melalui `super_admin_write_audit(...)`.
4. **Zero-Trust Support:** Jangan meminta password tenant. Gunakan **Support Impersonation** (10–30 menit), wajib mengisi alasan atau nomor tiket, dan terblokir dari seluruh endpoint `/super-admin/*`.

---

## 2. Arsitektur & Peta File

### 2.1 Frontend Modular (`apps/web/src/app/super-admin/`)
- `page.tsx` — Shell utama, fetch overview, KPI global, navigasi 8 tab, dan modal CRUD / Force Logout / Impersonation.
- `types.ts` — Interface bersama (`TenantItem`, `ChannelMonitorItem`, `GlobalUserItem`, `PlatformPlanItem`, `SuperAdminOverview`).
- `TenantsTab.tsx` — Workspace, status, kuota, tombol Edit, Force Logout Tenant, Suspend/Aktifkan.
- `UsersTab.tsx` — User global, ubah role, edit/reset password, soft-delete, Force Logout User, Support Impersonation.
- `PlansTab.tsx` — Master paket SaaS (`platform_plans`).
- `ChannelsTab.tsx` — Monitor koneksi WhatsApp lintas tenant (`number_key` ter-masking).
- `FeatureFlagsTab.tsx` — Rollout modul per tenant + tambah custom flag (`snake_case`).
- `AuditLogsTab.tsx` — Riwayat audit append-only (hingga 500 entri terbaru).
- `QueueHealthTab.tsx` — Status infra, kontrol 7 antrean BullMQ (`Pause`/`Resume`), `Failed Jobs` (`Retry`/Hapus), dan `Sync Status` channel.
- `ErpAiHubTab.tsx` — 2 sub-modul: **ERP & External API** dan **AI Governance & Kuota**.

Pendukung sesi impersonasi:
- `apps/web/src/lib/api.ts` — Helper `startImpersonationSession`, `endImpersonationSession`, `getImpersonationMeta`, auto-restore saat `401`.
- `apps/web/src/components/ImpersonationBanner.tsx` — Banner kuning peringatan + hitung mundur + tombol **Kembali ke Super Admin**.

### 2.2 Backend & Migrasi (`apps/api/src/`)
- `modules/crm/super-admin.controller.ts` — 24 endpoint terproteksi `JwtAuthGuard` + `RolesGuard` + `@Roles('super_admin')`.
- `modules/auth/jwt-auth.guard.ts` — Validasi `tv` (`auth:tv:<userId>` di Redis TTL 300s + fallback `auth_get_user_session_state`) dan blok token `imp: true` di `/super-admin`.
- `modules/auth/auth.service.ts` — Menyertakan `tv` pada `registerTenant`, `login`, dan memvalidasi `tv` (menolak `imp: true`) di `refresh()`.
- `modules/inbox/inbox.gateway.ts` — Validasi `tv` saat handshake WebSocket `/inbox`.
- `database/migrate.ts` — Pelacakan `schema_migrations` agar file yang sudah terpasang tidak dijalankan ulang.

| Migrasi | Perubahan Utama |
| --- | --- |
| `0018_super_admin.sql` | Fungsi awal `list_tenants`, `list_all_channels`, `update_tenant`. |
| `0019_super_admin_masters.sql` | Tabel `platform_plans` & fungsi CRUD user lintas tenant. |
| `0020_super_admin_hardening.sql` | `tenants.plan_code`, `feature_flags`, `logo_url`; `super_admin_audit_logs`; masking `number_key`; `REVOKE PUBLIC`. |
| `0021_super_admin_definer_ops.sql` | Helper `SECURITY DEFINER` metadata tenant, merge flags, profil/soft-delete user, proteksi hapus paket. |
| `0022_super_admin_overview_meta.sql` | Rekreasi `super_admin_list_tenants()` dengan `plan_code`, `feature_flags`, `logo_url`. |
| `0023_super_admin_channel_sync.sql` | `super_admin_update_channel_status()` untuk sync Evolution API. |
| `0024_super_admin_erp_ai_hub.sql` | Fungsi read-only ERP, External API stats/errors, AI Governance, dan kill-switch advisor. |
| `0026_user_token_version_impersonation.sql` | Kolom `users.token_version` & helper Force Logout / Impersonation / session state. |

> **Penomoran:** Migrasi baru berikutnya wajib dimulai dari **`0027_...`**. Jangan mengubah atau menghapus `0018_super_admin.sql`.

---

## 3. Referensi 24 Endpoint `/api/v1/super-admin/*`

| Kelompok | Method & Path | Deskripsi | Event Audit |
| --- | --- | --- | --- |
| Overview | `GET /overview` | KPI global, infra, tenants, channels, users, plans | - |
| Audit | `GET /audit-logs?limit=100` | Log audit terbaru (1–500) | - |
| Tenants | `POST /tenants` | Buat workspace & owner baru + kuota & `plan_code` | `tenant.create` |
| Tenants | `PATCH /tenants/:id` | Ubah nama, `logo_url`, `plan_code`, `isActive`, `quotas` | `tenant.update` |
| Tenants | `PATCH /tenants/:id/flags` | Merge `feature_flags` per tenant | `tenant.flags.update` |
| Tenants | `PATCH /tenants/:id/ai-advisor` | Kill-switch `advisorEnabled` & `monthlyAdvisorTokenCap` | `tenant.ai_advisor.update` |
| Tenants | `POST /tenants/:id/force-logout` | Naikkan `token_version` semua user non-`super_admin` | `tenant.force_logout` |
| Users | `POST /users` | Tambah user ke tenant | `user.create` |
| Users | `PATCH /users/:id` | Ubah role, status, profil, email, tenant, sales ERP, reset password | `user.update` |
| Users | `DELETE /users/:id` | Soft-delete user & invalidasi cache `auth:tv` | `user.delete` |
| Users | `POST /users/:id/force-logout` | Cabut semua sesi aktif 1 user | `user.force_logout` |
| Users | `POST /users/:id/impersonate` | JWT impersonasi 5–30 menit (alasan wajib) | `user.impersonate` |
| Plans | `POST /plans` | Tambah master paket | `plan.create` |
| Plans | `PATCH /plans/:id` | Edit paket & kuota default | `plan.update` |
| Plans | `DELETE /plans/:id` | Hapus paket (ditolak jika masih dipakai tenant) | `plan.delete` |
| Queues | `GET /queues` | Status 7 antrean BullMQ, infra & `failedJobs` | - |
| Queues | `POST /queues/:name/pause` | Jeda antrean | `queue.pause` |
| Queues | `POST /queues/:name/resume` | Lanjutkan antrean | `queue.resume` |
| Queues | `POST /queues/:name/jobs/:jobId/retry` | Retry failed job (reset hitungan percobaan) | `queue.job.retry` |
| Queues | `DELETE /queues/:name/jobs/:jobId` | Hapus failed job | `queue.job.remove` |
| Channels | `POST /channels/sync-status` | Sync semua instance Evolution (batch 5 paralel) | `channel.sync_all` |
| Channels | `POST /channels/:id/sync-status` | Sync 1 channel (Cloud API dilewati) | `channel.sync` |
| ERP Hub | `GET /erp-hub` | Integrasi ERP (origin saja), traffic & error API 24j/7h | - |
| AI Gov | `GET /ai-governance` | Metering Redis bulanan, status BYOK, aktivitas advisor 7h | - |

---

## 4. Panduan Penggunaan Per Tab (8 Tab Utama / 9 Modul)

1. **Tenants:** Provisioning workspace, edit kuota/nama/logo, suspend/aktifkan, dan Force Logout 1 tenant.
2. **Users:** Kelola user lintas tenant, ubah role, edit/reset password, soft-delete, Force Logout user, dan Support Impersonation (khusus akun aktif non-`super_admin`).
3. **Plans:** Kelola paket SaaS; penghapusan ditolak bila masih digunakan tenant.
4. **Channels:** Monitor status seluruh channel (`number_key` disamarkan). Sinkronisasi aktif dilakukan dari tab **Queue & Health**.
5. **Feature Flags:** Preset `partner_offer`, `ai_strategist`, `erp_syspro`, `wa_flows`, `external_api`, `human_handover`, serta tambah custom flag (`snake_case`).
6. **Audit Log:** Jejak seluruh aksi mutasi Super Admin beserta actor, target, IP, dan metadata.
7. **Queue & Health:** Monitor `PostgreSQL`, `Redis`, `Evolution API`, serta 7 antrean BullMQ (`inbound-realtime`, `external-transactional`, `outbound-broadcast`, `ai-advisor`, `ai-advisor-nightly`, `ai-briefing-dispatcher`, `partner-offer-sync`). Tersedia `Pause/Resume`, `Retry/Hapus Failed Job`, dan `Sync Status` channel.
8. **ERP & AI Hub:**
   - *ERP & External API:* Status `tenant_erp_integrations`, error rate 24j/7h, dan log error tanpa payload transaksi.
   - *AI Governance & Kuota:* Token bulan berjalan (`ai_tokens:<tenantId>:<YYYY-MM>` & `ai_advisor_tokens:<tenantId>:<YYYY-MM>`), badge BYOK vs Platform, aktivitas 7 hari, kill-switch `advisor_enabled`, dan batas `monthly_advisor_token_cap`.

---

## 5. SOP Operasional & Tanggap Insiden

### Support Impersonation
1. Pastikan ada nomor tiket/permintaan resmi.
2. **Users → ikon Masuk sebagai User**, isi alasan (min. 5 karakter) dan pilih durasi (**15 menit** disarankan).
3. Pastikan banner kuning tampil di dashboard tenant. Token ditolak bila mengakses `/super-admin/*`.
4. Klik **Kembali ke Super Admin** setelah selesai (atau otomatis kembali saat `401`).

### Force Logout
- Per user (**Users**) atau seluruh user non-`super_admin` (**Tenants**). Menaikkan `users.token_version` di DB dan meng-update cache Redis `auth:tv:<userId>` (TTL 86400 detik).

### Gangguan Antrean / Channel Offline
1. Buka **Queue & Health**, klik **Pause** pada antrean bermasalah (mis. `outbound-broadcast`).
2. Klik **Sinkronkan Semua** pada Kesehatan Channel WhatsApp.
3. Periksa alasan gagal di tabel **Failed Jobs**, lalu klik **Retry** setelah penyebabnya selesai dan **Resume** antrean.

---

## 6. Strategi Kuota AI & Checklist Produksi

- **Model Direkomendasikan:** *Hybrid* — kuota bulanan terbundel untuk paket Starter/Business, dan **BYOK** untuk Enterprise/volume tinggi. Hindari menjadi reseller token API mentah sebelum memiliki metering per input/output/thinking/model, ledger kredit atomik, serta verifikasi ketentuan terbaru penyedia API (terutama untuk fitur *Grounding with Google Search* / `enable_external_market_context`).
- **Checklist P0:** Ganti seluruh secret dev placeholder (`JWT_SECRET`, `APP_ENCRYPTION_KEY`, password DB/MinIO/Evolution); dukung `REDIS_PASSWORD` di `RedisService` & BullMQ; batasi CORS `inbox.gateway.ts`; tambah timeout `fetch(evoUrl)` di `checkInfrastructure()`.
- **Checklist P1:** Ubah `TenantsTab.tsx` ke `t.logoUrl ?? t.quotas?.logoUrl`; tambah monitor MinIO & backup DB; tambah `planCode` selector, soft-disable `platform_plans`, sync channel di `ChannelsTab`, paginasi/filter/Export CSV; disconnect WebSocket aktif saat Force Logout.
- **Checklist P2:** Sub-role internal platform, global app config terenkripsi di DB, SSO/SCIM, IP allowlist, ekspor audit ke SIEM.

---

## 7. Troubleshooting Cepat

| Gejala | Solusi |
| --- | --- |
| `404` pada `/api/v1/super-admin/...` | Jalankan `.\start-dev.ps1` lalu verifikasi dengan `curl.exe` (`HTTP 401` tanpa JWT = route aktif) |
| `cannot change return type of existing function` saat `db:migrate` | Pastikan `migrate.ts` memakai `schema_migrations` dan baseline `0018_super_admin.sql` tercatat |
| Error `TS2345` pada `toast(..., 'warning')` | Gunakan `'info'`, `'success'`, atau `'error'` sesuai tipe `ToastType` |
| Logo tenant tidak tampil di `TenantsTab` | Ganti pembacaan `t.quotas?.logoUrl` ke `t.logoUrl ?? t.quotas?.logoUrl` |
| `skipped_non_evolution` saat Sync Status | Normal untuk channel Cloud API (`cloud_api` / `meta_cloud`) |
| Error `500` di web dev setelah `next build` | Jangan jalankan `next build` saat server dev aktif; gunakan `typecheck` |
