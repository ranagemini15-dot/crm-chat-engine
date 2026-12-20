# Dokumentasi Teknis & Operasional — Modul Automasi Workflow & Follow-Up Otomatis

Dokumen ini mendokumentasikan arsitektur penjadwalan persisten, **Centralized Anti-Ban Throttling**, **Smart Exit real-time**, **Quiet Hours / Business Hours Window**, **Validasi Graf & Anti-Loop**, **Analitik Konversi & Step Funnel**, serta **hardening keamanan SSRF** pada modul **Automasi Workflow & Follow-Up Otomatis** (`/workflows`) di **CRMChatEngineBroadcast**.

> Untuk panduan pengguna non-teknis di dalam aplikasi, buka menu **Buku Panduan** (`/help`) atau tekan **`F1`** pada halaman `/workflows`.

---

## 1. Ringkasan Optimasi & Ketahanan Docker (Resilience)

Seluruh penjadwalan jeda waktu (*Delay / Wait*), *No-Reply Timeout*, dan antrean *rate-limit* disimpan secara persisten di **PostgreSQL** dan dipicu lewat **BullMQ (`workflow-executions`)** tanpa bergantung pada `setTimeout` di memori Node.js:

1. **Penjadwalan Persisten & Recovery Pasca-Restart:**
   * Langkah `delay`, penahanan `quiet_hours`, dan antrean `rate_limit` / `daily_quota` mem-parkir status eksekusi ke `workflow_executions` (`status = 'waiting'`, `scheduled_at`, `current_step_path`) dan menjadwalkan job BullMQ tertunda (`resume-execution`).
   * `WorkflowExecutionWorker` menjalankan *cron sweeper* setiap menit (non-blocking: men-dispatch baris jatuh tempo ke worker pool BullMQ dengan `concurrency: 4`) sekaligus memulihkan eksekusi yang macet (`running` lebih dari 5 menit) akibat *container crash/restart* hingga maksimal 5 percobaan recovery.
2. **Atomic Claiming & Anti-Double-Enrollment:**
   * **Enrollment Workflow:** dilindungi `pg_advisory_xact_lock(hashtext(tenantId:workflowId:contactId))` agar event paralel tidak mendaftarkan kontak yang sama dua kali, sekaligus menegakkan `settings.maxExecutionsPerContact` dan `reEntryCooldownMinutes`.
   * **Follow-Up 4-Jam (`FollowUpSchedulerService`):** memakai **atomic claim `FOR UPDATE SKIP LOCKED`** (`pending` → `processing`) dalam transaksi singkat di luar pemanggilan LLM/WhatsApp, dengan pemulihan otomatis baris `processing` yang macet > 5 menit.
   * **No Fake Inbox Messages:** Pesan follow-up hanya disimpan ke tabel `messages` dan ditandai `sent` apabila pengiriman WhatsApp berhasil; bila gagal, ditandai `failed` dan dicatat ke log terstruktur.
3. **Idempotency End-to-End:**
   * Setiap langkah dicatat dengan `UNIQUE (tenant_id, idempotency_key)` (`wf:{executionId}:{stepId}`) di `workflow_execution_steps`.
   * `ChannelRouterService.sendMessage()` menegakkan kunci Redis `wa:idem:{tenantId}:{key}` (TTL 24 jam) sehingga crash tepat setelah pesan WA terkirim tidak pernah menyebabkan pengiriman ganda saat retry.
4. **Graceful Shutdown (`SIGTERM`/`SIGINT`):**
   * `WorkflowExecutionWorker` dan `FollowUpSchedulerService` mengimplementasikan `OnModuleDestroy`: menyetel flag `shuttingDown`, menunggu siklus *sweep* aktif selesai (timeout aman 10 detik), lalu menutup BullMQ worker secara bersih.

---

## 2. Arsitektur Database & Migrasi (`0034` & `0037`)

File migrasi:
* `apps/api/src/database/migrations/0034_workflow_executions_drip_engine.sql`
* `apps/api/src/database/migrations/0037_workflow_smart_followup_analytics.sql` *(additive & idempotent — tidak mengubah eksekusi `waiting` yang sedang aktif)*

Sinkronisasi Drizzle: `apps/api/src/database/schema.ts`

### A. Penambahan Kolom (`0037`) & Tabel Inti
| Tabel | Kolom Utama / Tambahan | Fungsi |
| :--- | :--- | :--- |
| `automation_workflows` | `exit_conditions`, `settings` (termasuk `quietHours`, `maxExecutionsPerContact`), `encrypted_secrets`, `webhook_token_hash` | Konfigurasi pemicu, aturan keluar otomatis, jam pengiriman aman, dan kredensial terenkripsi AES-256-GCM. |
| `workflow_executions` | `status`, `exit_reason`, `current_step_path`, `context_data`, `scheduled_at`, `locked_at`, `locked_by`, `attempt_count`, `execution_depth`, `visited_workflow_ids` | State persisten per kontak agar tahan restart Docker & terlindung dari siklus antar-workflow. |
| `workflow_execution_steps` | `idempotency_key`, `status`, **`wait_reason` (`0037`)**, **`provider_message_id` (`0037`)**, `duration_ms`, `input_summary`, `output_summary`, `error_message` | Audit granular per langkah (`delay`, `quiet_hours`, `rate_limit`, `daily_quota`, `executed`, `skipped`, `exited`, `failed`). |

### B. Indexes Analitik & Trigger (`0037`)
* `idx_wf_exec_analytics (tenant_id, workflow_id, status, created_at DESC)` — agregasi KPI konversi per workflow.
* `idx_wf_exec_steps_funnel (tenant_id, workflow_id, step_id, status)` — kalkulasi Step Funnel per langkah.
* `idx_conversations_noreply (tenant_id, last_message_at) WHERE ticket_status <> 'resolved'` — query cepat trigger `no_reply_timeout`.

Seluruh tabel menggunakan **PostgreSQL Row-Level Security (RLS)** dengan konteks `SET LOCAL app.current_tenant_id = '<uuid>'`.

---

## 3. Centralized Anti-Ban Throttling (`OutboundThrottleService`)

Lokasi: `apps/api/src/modules/messaging/outbound-throttle.service.ts` (didaftarkan & diekspor oleh `MessagingModule`).

Digunakan bersama oleh **`BroadcastWorker`**, **`WorkflowEngineService`** (`send_whatsapp`), dan **`FollowUpSchedulerService`** agar seluruh pengiriman otomatis pada nomor WhatsApp yang sama berbagi satu antrean aman:

1. **Atomic Pacing Slot (Redis Lua `wa:pace:{channelId}`):**
   * **Baileys (Personal):** Jeda acak minimal `10–45` detik (mengikuti `wa_channels.delay_config`, default `15–45` detik) + jeda istirahat per batch.
   * **Cloud API (Resmi):** Jeda minimal `300–1000` ms.
   * Pada `WorkflowEngineService`, apabila slot sedang padat (`waitMs > 1500 ms`), worker **tidak melakukan `sleep()` yang memblokir thread** melainkan mem-parkir eksekusi ke PostgreSQL (`wait_reason = 'rate_limit'`) dan menjadwalkan job BullMQ ulang pada `nextSlotAt`.
2. **Shared Daily Warmup Quota:** Membaca nilai maksimum di `wa_daily_out:{tenantId}:{channelId}:{ymd}`, `bc:daily:{...}`, dan `wa_warmup:{...}` terhadap `wa_channels.warmup_daily_limit`. Jika penuh, workflow diparkir hingga jam buka keesokan hari (`wait_reason = 'daily_quota'`).
3. **Compliance Guard Terpusat (`isContactBlockedForOutbound`):** Otomatis memblokir kontak `deletedAt`, `isActive = false`, `optInBroadcast = false`, `optOutAt !== null`, atau bertag blacklist (`blacklist`, `unsubscribed`, `opt-out`, `opt_out`, `dnd`).
4. **Per-Contact Frequency Cap:** Mencegah spam lintas workflow ke kontak yang sama (default maksimal `5` pesan / 5 menit di workflow, `3` pesan / 5 menit di follow-up 4 jam).

---

## 4. Triggers, Smart Exit & Quiet Hours

### A. Daftar Pemicu (`WorkflowTriggerType`)
| Grup | Trigger | Keterangan & Variabel Template |
| :--- | :--- | :--- |
| **Chat, Flow & Follow-Up** | `no_reply_timeout` | Dipicu sweeper persisten jika pesan terakhir adalah *outbound* dan pelanggan diam selama `timeoutMinutes` (15 mnt – 7 hari). Deduplikasi per pesan outbound terakhir (`wf_noreply:*`). |
| | `flow_completed` | Dipicu setiap **WhatsApp Flow Submitted** (`nfm_reply` maupun percakapan bertahap), termasuk flow tanpa `replyText` atau disertai handover. Mendukung filter opsional `flowId` dan variabel `{{flow_name}}`, `{{answer.<field>}}`. |
| | `ctwa_lead` | Dievaluasi independen dari `keyword_match`; menyertakan `campaignName`, `flowId`, `adSource`, `sourceId`. |
| | `message_received`, `keyword_match`, `first_greeting`, `out_of_office`, `ticket_escalated` | Pemicu chat real-time (`contains`, `exact`, `regex` aman maks 120 karakter). |
| **Kontak & Tag** | `contact_created`, `tag_added`, `tag_removed` | Filter nama tag opsional. |
| **Pesanan, Keranjang & Loyalty** | `abandoned_cart` | Terhubung ke `CommerceWorker` dengan filter opsional `minOrderAmount`. Bila tenant memiliki workflow `abandoned_cart` aktif, pengingat hardcoded bawaan Commerce otomatis dilewati agar tidak terkirim ganda. |
| | `order_created`, `order_paid`, `loyalty_tier_upgraded` | Mendukung `{{order_code}}`, `{{total}}`, `{{payment_url}}`, `{{tier}}`. |
| **Jadwal & Eksternal** | `scheduled`, `webhook_trigger` | Jadwal WIB harian/mingguan atau webhook API publik (`/api/v1/workflows/hooks/:workflowId`). |

### B. Smart Exit Real-Time & Global Mandatory Opt-Out
* **`on_contact_reply`:** Dipanggil di awal alur inbound `BotOrchestratorService` (sebelum early-return mode `HUMAN`, `OPT_OUT`, `first_greeting`, `out_of_office`, maupun `CTWA`) sehingga setiap balasan pelanggan di Inbox langsung menghentikan sequence follow-up aktif.
* **`on_order_paid`:** Dipicu real-time saat pelunasan order di Commerce/SYSPRO (mencocokkan `orderId` bila eksekusi terikat ke order tertentu).
* **`on_handover` / `on_tag_added`:** Menghentikan sequence saat tiket dialihkan ke Admin atau kontak menerima tag tujuan.
* **Global Mandatory `opt_out` Exit:** Berjalan otomatis **tanpa harus dicentang** saat pelanggan mengirim keyword `STOP`/`UNSUB`/`BERHENTI` atau Admin menonaktifkan Opt-In (`PATCH /contacts/:id`, `POST /contacts/:id/toggle-opt-in`, `bulkOptOut`). Seluruh eksekusi `queued`/`waiting` langsung diubah ke `exited`, job BullMQ dihapus, dan `conversations.follow_up_status` dibatalkan.

### C. Quiet Hours / Business Hours Window
* `adjustToBusinessHours()` dan `isWithinBusinessHours()` pada `business-hours.util.ts` kini mendukung **`workDays`** (`0=Min..6=Sab`) dan fallback aman ke `Asia/Jakarta` jika timezone tidak valid.
* Setiap workflow dapat memakai **jam operasional utama toko** atau mengatur **jam buka/tutup & hari kerja khusus** (`settings.quietHours`).
* Langkah `send_whatsapp` yang jatuh di luar jam operasional otomatis ditahan persisten (`wait_reason = 'quiet_hours'`) dan dikirim otomatis saat jam operasional buka kembali.

---

## 5. Validasi Graf, Anti-Loop & Analitik Konversi

### A. Pre-Publish Graph Validator (`workflow-validator.util.ts`)
Dijalankan otomatis saat `POST /api/v1/workflows`, `PATCH /api/v1/workflows/:id` (jika `isActive = true`), dan dapat dipanggil langsung via `POST /api/v1/workflows/validate`:
* Menolak node percabangan `condition` yang kedua cabangnya kosong, kedalaman nested > 3, atau total langkah > 35.
* Menolak `send_whatsapp` tanpa isi pesan/template, `add_tag`/`remove_tag` tanpa nama tag, `delay` <= 0, `no_reply_timeout` di luar `15..10080` menit, atau `call_webhook` tanpa URL `http://`/`https://`.
* Mendeteksi **Self-Loop** (misal `tag_added("X")` → `add_tag("X")`) dan **Siklus Antar-Workflow** menggunakan **Graph DFS** (misal Workflow A memicu Workflow B yang memicu balik Workflow A tanpa jeda).
* Proteksi runtime berlapis: `MAX_EXECUTION_DEPTH = 3`, pelacakan `visitedWorkflowIds`, dan pencatatan log `skipped` saat rantai eksekusi dihentikan.

### B. Analitik Konversi & Step Funnel
Endpoint `GET /api/v1/workflows/:id/analytics` (dan ringkasan `stats` di `GET /api/v1/workflows`) menghitung:
* `totalEnrolled`, `activeWaiting`, `completed`, `goalExited`, `optOutExited`, `failed`, `cancelled`
* `conversionRatePct`, `optOutRatePct`, `failureRatePct`
* `messagesSent`, `messagesSkipped`, `messagesDeferredQuietHours`, `messagesDeferredThrottle`
* `stepFunnel`: jumlah kontak yang mencapai tiap langkah beserta rincian `executed`, `waiting`, `skipped`, `failed`, dan `exited`.

---

## 6. Keamanan SSRF & Webhook

* **`ssrf-guard.util.ts`:**
  * Memblokir host internal Docker eksplisit dan **hostname single-label tanpa domain** (misal `http://my-internal-svc/`), kecuali ada di `SSRF_ALLOWED_HOSTS`.
  * Memblokir port infrastruktur sensitif (`22, 23, 25, 110, 143, 445, 2375, 2376, 3306, 5432, 6379, 9000, 9200, 11211, 27017`), kredensial dalam URL (`user:pass@host`), IPv4-mapped IPv6 hex (`::ffff:7f00:1`), serta IPv6 NAT64 (`64:ff9b::/96`).
  * Mempersempit celah **DNS rebinding** dengan verifikasi ulang resolusi DNS sesaat sebelum `fetch()`, menghapus header sensitif pada cross-origin redirect, dan membatasi ukuran pembacaan body via `readBoundedResponseText()`.
* **Webhook Keluar (`call_webhook`):** Header kredensial dienkripsi **AES-256-GCM** di database dan menyertakan tanda tangan HMAC **`X-CRM-Signature-256`** saat secret dikonfigurasi.
* **Webhook Masuk (`POST /api/v1/workflows/hooks/:workflowId`):** Prioritaskan header `X-Webhook-Token` atau `Authorization: Bearer`. Query string `?token=` mencatat peringatan depresiasi dan dapat dinonaktifkan sepenuhnya dengan env `ALLOW_WEBHOOK_QUERY_TOKEN=false`.
* **Arsitektur Next.js:** Seluruh logika eksekusi workflow berjalan di backend NestJS; folder `apps/web/src/app/workflows/` menggunakan `'use server'` actions (`actions.ts`) dan komponen UI modular (`_components/`).

---

## 7. Referensi Endpoint API (`/api/v1/workflows`)

| Method & Path | Fungsi |
| :--- | :--- |
| `GET /api/v1/workflows` | Daftar workflow beserta `activeWaitingCount` dan ringkasan `stats` konversi. |
| `POST /api/v1/workflows/validate` | Validasi graf, deteksi self-loop & siklus antar-workflow sebelum publish. |
| `POST /api/v1/workflows` | Buat workflow baru (validasi graf & SSRF otomatis bila aktif). |
| `PATCH /api/v1/workflows/:id` | Perbarui workflow / toggle aktif (validasi graf & SSRF otomatis bila aktif). |
| `POST /api/v1/workflows/:id/duplicate` | Duplikat workflow dalam kondisi nonaktif. |
| `POST /api/v1/workflows/:id/rotate-webhook-token` | Reset token pemicu webhook eksternal. |
| `DELETE /api/v1/workflows/:id` | Soft-delete workflow & batalkan seluruh eksekusi `waiting`/`queued`. |
| `GET /api/v1/workflows/:id/analytics` | Metrik konversi, rate opt-out/gagal, penahanan Quiet Hours/throttle, dan `stepFunnel`. |
| `GET /api/v1/workflows/:id/executions` | Daftar eksekusi per kontak (filter `status` & `search` nama/nomor HP). |
| `GET /api/v1/workflows/:id/executions/:executionId/steps` | Audit detail tiap langkah (status, `waitReason`, `providerMessageId`, durasi, error). |
| `POST /api/v1/workflows/:id/executions/:executionId/cancel` | Batalkan sisa jadwal follow-up kontak tertentu. |
| `GET /api/v1/workflows/:id/logs` | Ringkasan log klasik (backward compatibility). |
| `POST /api/v1/workflows/hooks/:workflowId` | Trigger webhook eksternal publik (HTTP 202, rate-limit 60 req/menit). |

---

## 8. Panduan Deploy & Kompatibilitas

1. Terapkan migrasi database additive:
   ```bash
   pnpm --filter @crm/api db:migrate
   ```
   *(Kode juga tetap aman bila dijalankan sementara sebelum migrasi `0037` diterapkan karena query kolom baru memiliki fallback kompatibilitas).*
2. Workflow lama yang sedang aktif maupun eksekusi berstatus `waiting` tetap berjalan normal tanpa *breaking changes*.
3. Untuk lingkungan produksi, disarankan menyetel `ALLOW_WEBHOOK_QUERY_TOKEN=false` agar token webhook hanya diterima lewat header HTTP.
