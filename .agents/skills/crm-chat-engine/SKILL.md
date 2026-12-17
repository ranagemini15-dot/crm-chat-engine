---
name: crm-chat-engine
description: SOP teknis CRMChatEngineBroadcast mencakup arsitektur SaaS Multi-Tenant PostgreSQL RLS, Evolution API Hybrid (Cloud API dan Baileys), CTA Fallback, Broadcast BullMQ anti-ban, External ERP/POS API, dan 3 AI Bot. Gunakan saat membangun infrastruktur Docker, skema database, backend NestJS, worker, webhook, atau dashboard UI/UX.
---

# SKILL.md — Standar Operasional & Modul Teknis AI Agent

Dokumen ini berisi Standar Operasional Prosedur (SOP) teknis bagi AI Agent (di chat maupun di Antigravity) saat menulis, memodifikasi, atau melakukan *debugging* modul pada **CRMChatEngineBroadcast**.

---

## SOP 1: Multi-Tenant Isolation & PostgreSQL RLS

Setiap modul Backend (NestJS) dan Worker (BullMQ) wajib mematuhi isolasi tenant ketat:

1. **Resolusi `tenant_id`:**
   * **HTTP Request (Dashboard):** Ekstrak `tenant_id` dari payload JWT terverifikasi (`req.user.tenantId`). Jangan pernah mempercayai `tenant_id` dari body/query parameter.
   * **External API (ERP / POS):** Ekstrak `tenant_id` (dan `channel_id` opsional) dari header `X-API-Key` (`wb_...`) atau `X-Number-Key` (`nk_...`) yang di-lookup melalui cache Redis/DB.
   * **Webhook Evolution API:** Ekstrak dari nama instance (`t_{tenant_short_id}_{channel_id}`) lalu resolve ke UUID `tenant_id` melalui cache Redis/DB.
2. **Eksekusi Query Database:**
   * Bungkus setiap transaksi database dengan:

     ```sql
     SET LOCAL app.current_tenant_id = '<tenant_uuid>';
     ```

   * Pastikan setiap tabel baru memiliki kolom `tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE` dan mengaktifkan `ENABLE ROW LEVEL SECURITY`.
3. **QuotaGuard:**
   * Sebelum membuat instance WA baru, menjalankan kampanye broadcast, mengirim pesan via External API, atau memanggil LLM, validasi batas kuota pada `tenants.quotas`.

---

## SOP 2: Hybrid Channel Router & CTA Fallback (Evolution API v2)

Semua modul bisnis (Bot Sales, Marketing, CS, Broadcast Worker, External ERP/POS API) **dilarang** memanggil Evolution API secara langsung. Semua pengiriman wajib melalui `ChannelRouterService` menggunakan kontrak `UnifiedMessagePayload`.

### A. Aturan Pemilihan Engine (`selectChannel`)

| Tujuan (`RoutingPurpose`) | Prioritas Utama | Fallback | Catatan Wajib |
| :--- | :--- | :--- | :--- |
| **`MARKETING_BROADCAST`** | `WHATSAPP_CLOUD` | `WHATSAPP_BAILEYS` *(hanya jika `ALLOW_BAILEYS_BROADCAST_FALLBACK=true` untuk fase internal)* | Cloud API wajib untuk stabilitas CTA di iOS/Android & risiko banned minimal. |
| **`TRANSACTIONAL_OTP`** | `WHATSAPP_CLOUD` | Tidak ada (Throw Error) | Wajib menggunakan approved template Meta. |
| **`EXTERNAL_TRANSACTIONAL`** *(Nota POS, Invoice ERP, Resi)* | `preferredChannelId` (dari `Number Key`) $\rightarrow$ `WHATSAPP_CLOUD` | `WHATSAPP_BAILEYS` | Diproses di antrean prioritas tinggi `queue:outbound-transactional` agar nota terkirim instan. |
| **`SALES_CONVERSATION`** / **`CS_SUPPORT`** | `preferredChannelId` (nomor asal chat) $\rightarrow$ `WHATSAPP_BAILEYS` (Round-Robin Pool) | `WHATSAPP_CLOUD` | Hemat biaya untuk percakapan 2 arah. |

### B. Aturan Jendela 24 Jam (Khusus `WHATSAPP_CLOUD`)

* Cek key Redis `wa_window_24h:{tenantId}:{contactId}` sebelum mengirim.
* **Di luar 24 jam:** Wajib kirim via endpoint `/message/sendTemplate/{instanceName}` menggunakan *approved template* Meta.
* **Di dalam 24 jam:** Boleh mengirim pesan bebas atau native interactive CTA via `/message/sendButtons/{instanceName}`.

### C. Matriks Transformasi CTA Fallback (Khusus `WHATSAPP_BAILEYS`)

Karena tombol `nativeFlow` Baileys tidak stabil di iOS/Android, `CtaFallbackTransformer` wajib mengonversi CTA secara otomatis:

| Tipe CTA | Output Fallback Baileys | Mekanisme Tracking |
| :--- | :--- | :--- |
| **`cta_url`** | Teks/Caption berisi *tracked short-link* (`https://go.domainanda.com/c/{logId}?a={actionId}`) dengan `linkPreview: true` | Endpoint `/c/:logId` mencatat `cta_clicked` di `broadcast_logs` lalu redirect 302. |
| **`quick_reply`** | **Mode `POLL`** (`/message/sendPoll`) atau **Mode `NUMBERED_TEXT`** (*"Balas 1 untuk..."*) | Simpan mapping pilihan $\rightarrow$ `actionId` di Redis `cta_fallback_map:{tenantId}:{phone}` (TTL 24 jam). |
| **`cta_copy`** | Format monospace: `` 🏷️ *Label:* `KODEPROMO` `` | Dilacak saat kode digunakan di checkout/balasan bot. |
| **`cta_call`** | Tautan langsung `https://wa.me/{phone}` | Dapat dibungkus short-link untuk tracking klik. |

---

## SOP 3: Webhook Inbound, CTA Resolver & Webhook Forward

Endpoint `POST /api/v1/webhooks/evolution` harus selalu merespons `200 OK` dalam `< 100ms`:

1. Validasi `apikey` / signature header dari Evolution API.
2. Dorong payload mentah ke antrean BullMQ `queue:inbound-bot` (Prioritas Tinggi).
3. Di dalam `WebhookInboundProcessor`:
   * Set/refresh jendela 24 jam: `SET wa_window_24h:{tenantId}:{phone} 1 EX 86400`.
   * **Webhook Forward (Opsional per Nomor):** Jika `wa_channels.webhook_forward_url` aktif, teruskan payload secara *asynchronous* (fire-and-forget dengan timeout 5 detik & retry 3x) ke URL aplikasi eksternal (ERP/POS/n8n) milik tenant.
   * **CTA Fallback Resolver:** Cek apakah pesan masuk (teks angka `"1"` atau event `POLL_UPDATE`) cocok dengan key `cta_fallback_map:{tenantId}:{phone}` di Redis. Jika cocok: hapus key Redis, update status `broadcast_logs` (`replied` / `cta_clicked`), dan teruskan `actionId` ke Bot Router.

---

## SOP 4: Broadcast Engine, Anti-Ban & Status Granular (BullMQ)

Semua kampanye broadcast diproses di antrean terpisah `queue:outbound-broadcast` agar tidak memblokir respons Bot CS/Sales maupun Nota POS/ERP:

1. **Spintax & Personalisasi:** Render variasi kalimat `{Halo|Hai|Selamat pagi} {{name}}` sebelum dikirim ke `ChannelRouterService`.
2. **Smart Throttling Per Nomor (`Atur Jeda`):**
   * Gunakan konfigurasi jeda spesifik milik `wa_channels.custom_delay_config` jika ada; jika kosong, gunakan default tenant/sistem (15–45 detik acak + istirahat setiap 50 pesan).
   * Patuhi `warmup_daily_limit` pada tabel `wa_channels`; jika tercapai, rotasi ke nomor lain di `pool_group` yang sama menggunakan *Round-Robin* Redis (`pool_rr:{tenantId}`).
3. **Status Akhir Kampanye Granular (Wajib):**
   * Jangan pernah menandai kampanye `0/34` sebagai `Selesai`. Gunakan aturan ketat:
     * `completed`: 100% pesan berhasil terkirim.
     * `completed_with_errors`: Sebagian berhasil, sebagian gagal (tampilkan rasio & alasan gagal).
     * `failed`: 0 pesan berhasil terkirim (misal nomor terputus atau seluruh target tidak valid).
   * Sediakan endpoint `POST /api/v1/broadcasts/:id/retry-failed` untuk mengirim ulang hanya ke daftar kontak yang berstatus `failed`.
4. **Opt-Out Compliance:** Jangan pernah mengirim broadcast ke kontak dengan `opt_in_broadcast = false`.

---

## SOP 5: AI Multi-Agent Orchestrator & Human Handover

1. **Cek Status Handover:** Sebelum memanggil LLM, periksa `conversations.active_handler`. Jika bernilai `'human'`, bot **wajib diam** dan hanya meneruskan pesan ke Live Chat via Socket.io.
2. **Intent Router:** Klasifikasikan pesan masuk ke `bot_marketing`, `bot_sales`, atau `bot_cs` berdasarkan `actionId` CTA atau konteks percakapan.
3. **RAG Isolation (`pgvector`):** Setiap pencarian vektor wajib menyertakan filter `WHERE tenant_id = $1 AND bot_role = $2`.
4. **Trigger Handover Otomatis:** Ubah `active_handler = 'human'` dan kirim notifikasi real-time ke dashboard agen jika user meminta bicara dengan admin, sentimen terdeteksi marah, atau tool `handover_to_human` dipanggil.

---

## SOP 6: External Integration API (ERP / POS / Transactional) & Health Monitor

Agar aplikasi eksternal (POS kasir, ERP, sistem tagihan, atau website) mudah mengirim **nota PDF, gambar struk, info pengiriman, atau berita**:

1. **Autentikasi Ganda yang Praktis:**
   * **Tenant API Key (`wb_...`):** Mengirim via nomor default atau *Number Pool* tenant.
   * **Per-Device Number Key (`nk_...`):** Langsung menargetkan 1 nomor spesifik (misal khusus nomor `wa-notif` atau `kasir-cabang-1`) tanpa perlu mengirim parameter `channelId`.
2. **Endpoint Transaksional Standar:**
   * `POST /api/v1/external/send-message`: Mendukung `phone`, `message`, `mediaUrl` / `mediaBase64` (PDF Nota/Invoice/Gambar), `fileName` (misal `Nota-INV001.pdf`), dan opsional `ctas` (misal tombol *Download Invoice* atau *Hubungi CS*).
   * Wajib mendukung `Idempotency-Key` (misal nomor transaksi POS `INV-2026-001`) agar nota tidak terkirim ganda jika aplikasi POS melakukan *retry* jaringan.
   * Diproses melalui antrean prioritas tinggi `queue:outbound-transactional` dan dicatat di tabel `external_api_logs` agar mudah dipantau di menu **API & Integrasi**.
3. **Device Health Monitor & Sinkronisasi:**
   * Sediakan endpoint `POST /api/v1/channels/sync-status` untuk mencocokkan status koneksi langsung ke Evolution API (tombol **Sinkronkan Status** di UI).
   * Jalankan *Cron Health Check* setiap 5 menit: jika status channel berubah dari `open` menjadi `close` (*Offline*), kirim notifikasi otomatis ke dashboard (dan opsional ke Telegram/Email Admin) agar nomor segera di-scan ulang sebelum jadwal broadcast atau pengiriman nota POS terganggu.

---

## Checklist Verifikasi Sebelum Commit / Merge

* [ ] Tidak ada *hardcode* prompt, nomor WA, atau kredensial bisnis di dalam kode.
* [ ] Semua query database berjalan dengan konteks `tenant_id` (RLS).
* [ ] Semua pengiriman pesan WA (termasuk dari External ERP/POS API) melewati `ChannelRouterService`.
* [ ] Payload CTA memiliki jalur *fallback* aman untuk Baileys.
* [ ] Label UI dan pesan error ditulis dalam Bahasa Indonesia yang ramah bagi pengguna non-teknis.
* [ ] Log menggunakan format JSON terstruktur dengan `tenantId`, `channelId`, dan `traceId`.
