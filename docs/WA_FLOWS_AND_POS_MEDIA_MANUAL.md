# Dokumentasi Teknis & Operasional — WhatsApp Flows & Pengiriman Media POS (Evolution API)

Dokumen ini mendokumentasikan arsitektur **WhatsApp Flows Dual-Mode** (Formulir Chat Evolution API/Baileys & Native Meta Flows Cloud API terenkripsi) serta penguatan pengiriman **Nota PDF & Gambar POS** melalui **Evolution API**.

> Untuk panduan pengguna non-teknis di dalam aplikasi, buka menu **Buku Panduan** (`/help`) atau tekan **`F1`** pada halaman `/flows` dan `/integrations`.

---

## 1. Arsitektur WhatsApp Flows Dual-Mode

Modul `/flows` mendukung penuh **dua mode** secara berdampingan:

| Aspek | Formulir Chat (`conversational`) — Default | Native Meta Flow (`native_cloud_flow`) |
| :--- | :--- | :--- |
| **Mesin WhatsApp** | **Semua Nomor WA** (Evolution API / Baileys Scan QR & Cloud API) | Khusus **WhatsApp Cloud API** resmi |
| **Kebutuhan WABA / RSA** | **Tidak perlu** (langsung pakai) | Perlu WABA ID, Phone Number ID, Access Token, App Secret & RSA-2048 |
| **Tipe Langkah** | `text`, `number`, `phone`, `email`, `date`, `select`, `buttons`, `list`, `update_contact`, `call_webhook`, `assign_agent` | Skema layar **Meta Flow JSON v6.0** (`SingleColumnLayout`, `data_api_version: "3.0"`) |
| **Fallback Tombol Baileys** | Otomatis dikonversi ke `NUMBERED_TEXT` oleh `ChannelRouterService` | Native interactive flow screen |
| **Idempotency `wa_message_id`** | Aktif penuh | Aktif penuh |
| **Trigger Automation Workflows** | Mengirim `flow_completed` dengan payload lengkap | Mengirim `flow_completed` dengan payload lengkap |

---

## 2. Keamanan Data Exchange Meta Flows & Migrasi `0036`

File migrasi: `apps/api/src/database/migrations/0036_wa_flows_meta_exchange_idempotency.sql`  
Sinkronisasi Drizzle: `apps/api/src/database/schema.ts`

### A. Perubahan Skema & RLS
* **`wa_flows`:** penambahan `flow_json JSONB`, `meta_status VARCHAR(24)` (`DRAFT`, `PUBLISHED`, `DEPRECATED`, `THROTTLED`, `BLOCKED`), `meta_categories TEXT[]`, `data_api_version VARCHAR(16)`, `meta_validation_errors JSONB`, `meta_preview_url TEXT`, `meta_synced_at TIMESTAMPTZ`.
* **`wa_flow_submissions`:** penambahan `wa_message_id VARCHAR(160)`, `flow_token VARCHAR(200)`, `source VARCHAR(24)` (`conversational` | `native_nfm`), plus:
  * `idx_wa_flow_submissions_idempotent_msg` — partial unique index `(tenant_id, wa_message_id) WHERE wa_message_id IS NOT NULL`
  * `idx_wa_flow_submissions_cursor` — `(tenant_id, flow_id, created_at DESC, id DESC)`
  * `idx_wa_flow_submissions_contact` — `(tenant_id, contact_id, created_at DESC)`
* **`wa_flow_meta_configs` (ber-RLS ketat):** menyimpan `waba_id`, `phone_number_id`, `graph_api_version`, `endpoint_token`, `public_key_pem`, `public_key_uploaded_at`, `last_ping_at`, serta rahasia terenkripsi AES-256-GCM (`encrypted_access_token`, `encrypted_app_secret`, `encrypted_private_key`, `encrypted_private_key_passphrase`).
* **Fungsi `SECURITY DEFINER`:** `resolve_wa_flow_meta_endpoint(p_endpoint_token)` (`REVOKE FROM PUBLIC`, `GRANT EXECUTE TO crm_app`).

### B. Alur Kriptografi & Proxy Server-Only
1. **Next.js Route Handler Proxy:** `apps/web/src/app/api/webhooks/meta-flows/[endpointToken]/route.ts` (`runtime: 'nodejs'`, `dynamic: 'force-dynamic'`, timeout `8s`) meneruskan `rawBody` mentah dan header `X-Hub-Signature-256` utuh ke backend API di jaringan Docker — **0 private key/token di browser**.
2. **Capture `rawBody`:** diaktifkan pada `apps/api/src/main.ts` lewat callback `verify` pada body parser JSON.
3. **Engine Kriptografi (`apps/api/src/modules/ai-bots/meta-flow-crypto.util.ts`):**
   * Verifikasi **HMAC-SHA256 (`X-Hub-Signature-256`)** menggunakan `crypto.timingSafeEqual` **sebelum** dekripsi → menolak signature invalid dengan **HTTP `432`** (kode resmi Meta).
   * Dekripsi `encrypted_aes_key` (**RSA-OAEP SHA-256**) & `encrypted_flow_data` (**AES-128-GCM** dengan authTag 16 byte) → menolak key mismatch/payload rusak dengan **HTTP `421`** (kode resmi Meta).
   * Enkripsi ulang respons dengan **AES-128-GCM** + **flipped IV** (`~byte & 0xff`), dikembalikan sebagai `text/plain` Base64.
4. **Timeout & Health Check (`meta-flow-exchange.controller.ts`):**
   * Batas pemrosesan ketat **`4.5 detik`** (`Promise.race`).
   * Aksi wajib `ping` mengembalikan `{ version, data: { status: "active" } }` terenkripsi dan memperbarui `last_ping_at`.
   * Menangani aksi `INIT`, `data_exchange` (berdasarkan `routing_model`), dan `BACK`.

---

## 3. Pemrosesan `nfm_reply` Dual-Format, Idempotency & Event Workflows

* **Shared Util (`packages/shared/src/wa-flow.util.ts`):**
  * `extractNfmReplyFromWebhook(data)` mendukung format resmi **Meta Cloud API** (`interactive.nfm_reply.response_json`) **dan** **Evolution API / Baileys** (`interactiveResponseMessage.nativeFlowResponseMessage.paramsJson`), lengkap dengan ekstraksi `flow_token` dan proteksi saat JSON rusak.
  * `buildFlowToken(flowId, conversationId, nonce)` & `parseFlowToken(token)` — mengikat pengiriman Native Meta Flow secara deterministik (TTL Redis 7 hari `wa_flow_token:{tenantId}:{token}`).
  * `validateMetaFlowJson(raw)` — memeriksa `version`, `data_api_version: "3.0"`, keunikan & format uppercase `screens[].id`, `SingleColumnLayout`, keberadaan minimal 1 screen `terminal: true` + `Footer`, dan konsistensi `routing_model`.
  * `generateMetaFlowJsonFromSteps()` — mengonversi langkah visual formulir menjadi skema Meta Flow JSON v6.0 siap upload.
* **Idempotency (`apps/api/src/modules/ai-bots/flow-runner.service.ts`):**
  * Memeriksa `wa_flow_submissions.wa_message_id` sebelum membuat submission, kartu Deal, atau `commerce_orders` (`idempotencyKey = flow_ord_<waMessageId>`).
  * Jika duplikat terdeteksi, bot tidak mengirim balasan ganda dan tidak memicu workflow ulang.
* **Event Automation Workflows (`apps/api/src/modules/ai-bots/bot-orchestrator.service.ts`):**
  * Event `flow_completed` kini membawa `triggerPayload` lengkap: `event: 'whatsapp_flow_submitted'`, `flowId`, `flowName`, `submissionId`, `dealId`, `source`, `answers`, dan `waMessageId`.

---

## 4. Referensi Endpoint WhatsApp Flows

| Method & Path | Role | Fungsi |
| :--- | :--- | :--- |
| `POST /api/v1/webhooks/meta-flows/:endpointToken` | Publik (HMAC-SHA256) | Endpoint Data Exchange Meta Flows (`ping`, `INIT`, `data_exchange`, `BACK`) |
| `GET /api/v1/flows/meta-config` | Owner/Admin/SPV | Baca konfigurasi tersanitasi (tanpa private key/token mentah) |
| `PATCH /api/v1/flows/meta-config` | Owner/Admin | Simpan WABA ID, Phone Number ID, Access Token, App Secret (AES-256-GCM) |
| `POST /api/v1/flows/meta-config/generate-keys` | Owner/Admin | Generate pasangan kunci RSA-2048 di server |
| `POST /api/v1/flows/meta-config/upload-public-key` | Owner/Admin | Upload Public Key ke Meta Cloud API (`whatsapp_business_encryption`) |
| `POST /api/v1/flows/meta-config/test-ping` | Owner/Admin/SPV | Uji round-trip enkripsi `ping` lokal dengan kunci tersimpan |
| `POST /api/v1/flows/validate-json` | Owner/Admin/SPV | Validasi/generate skema Meta Flow JSON |
| `POST /api/v1/flows/:id/meta/sync` | Owner/Admin | Create/upload `flow.json` ke Meta Graph API & tarik status |
| `POST /api/v1/flows/:id/meta/publish` | Owner/Admin | Publish flow di Meta (wajib lolos validator JSON) |
| `POST /api/v1/flows/:id/meta/deprecate` | Owner/Admin | Deprecate flow di Meta & nonaktifkan lokal |
| `POST /api/v1/flows/:id/meta/refresh-status` | Owner/Admin/SPV | Sinkron ulang `meta_status` & `meta_validation_errors` |
| `GET /api/v1/flows/:id/submissions` | Owner/Admin/SPV | Array lama (default) atau cursor pagination (`?paginated=1&cursor=&q=&source=&contactId=&limit=`) |

---

## 5. Pengiriman Nota PDF POS & Gambar via Evolution API

Pengiriman dokumen **Nota PDF** dan **Gambar** untuk aplikasi kasir POS/ERP **100% didukung** lewat `POST /api/v1/external/send-invoice` dan `POST /api/v1/external/send-message` (antrean prioritas tinggi `external-transactional`).

### Peningkatan Teknis yang Diterapkan
1. **Batas Body Parser `15mb`** (`apps/api/src/main.ts`): selaras dengan batas DTO `14_000_000` karakter Base64 (~10 MB file PDF/gambar asli) agar tidak terkena HTTP `413 Payload Too Large`.
2. **Normalisasi Base64 & Inferensi MIME Otomatis** (`external-api.service.ts` & `channel-router.service.ts`):
   * Otomatis membersihkan prefix `data:application/pdf;base64,` / `data:image/...;base64,` sehingga Evolution API v2 selalu menerima Base64 murni (anti-corrupt).
   * Otomatis menebak `mimeType` dari ekstensi file/URL (`.pdf`, `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`).
3. **Alat Uji Kirim Evolution API** (`/integrations?tab=tester` — `IntegrationTesterCard.tsx`):
   * **3 Mode Cepat:** **`Nota PDF (POS)`**, **`Gambar`**, dan **`Pesan / File`**.
   * **Upload File Lokal (Base64, maks 8 MB)** dengan preview gambar / info PDF, atau **URL Publik**.
   * **Tombol 1-Klik `Pakai Contoh Nota PDF`:** menghasilkan file PDF 1.4 nota kasir valid di browser memakai `invoiceNumber` yang diketik.
   * **Badge Engine & Status Koneksi** (`Evolution / Baileys` vs `Cloud API`, `Terhubung` / `Terputus`).
   * **Live Status Polling:** otomatis memantau log setiap 2 detik hingga status akhir **`Terkirim`** (+ `WA Message ID`) atau **`Gagal`** (+ pesan error).

---

## 6. Deploy & Verifikasi

```powershell
# 1. Jalankan migrasi 0036 (wajib saat deploy)
pnpm --filter @crm/api db:migrate

# 2. Verifikasi unit test & build
pnpm --filter @crm/shared build
pnpm --filter @crm/api exec tsx --test test/unit/wa-flows-meta.unit.spec.ts
pnpm --filter @crm/api typecheck
pnpm --filter @crm/api build
pnpm --filter @crm/web typecheck
pnpm --filter @crm/web build
```
*Catatan hasil verifikasi:* Seluruh **8/8 unit test `wa-flows-meta.unit.spec.ts`** (HMAC-SHA256, RSA-OAEP + AES-128-GCM + flipped IV, HTTP 421 error, generator/validator JSON, parser `nfm_reply` Cloud API & Baileys, `flow_token`), typecheck, serta build API dan Web lulus **0 error**.
