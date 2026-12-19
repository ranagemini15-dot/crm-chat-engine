# GEMINI.md — Panduan Konteks, Arsitektur & Standar UI/UX

Dokumen ini adalah **Single Source of Truth** bagi AI Agent (di chat maupun di Antigravity) agar setiap kode, skema database, dan antarmuka UI/UX yang dihasilkan selalu konsisten untuk proyek **CRMChatEngineBroadcast**.

---

## 1. Prinsip Arsitektur Wajib (Non-Negotiable Invariants)

1. **Multi-Tenant First (Strict Isolation):**
   * Setiap tabel bisnis **wajib** memiliki kolom `tenant_id UUID NOT NULL REFERENCES tenants(id)`.
   * Semua query database dari aplikasi **wajib** berjalan dalam konteks PostgreSQL Row-Level Security (`SET LOCAL app.current_tenant_id = '<uuid>'`).
   * **Dilarang keras** melakukan *hardcode* prompt bot, kredensial payment gateway, kredensial ERP, atau konfigurasi bisnis internal di dalam kode atau `.env`. Simpan di tabel `tenants`, `bot_configs`, atau `tenant_erp_integrations` (enkripsi AES-256-GCM untuk secret).
2. **Konvensi Penamaan Evolution API:**
   * Nama instance wajib mengikuti format: `t_{tenant_short_id}_{channel_id}`.
   * Webhook global mengarah ke `POST /api/v1/webhooks/evolution` dan langsung melempar payload ke Redis Queue agar respons HTTP selalu `< 100ms` (200 OK).
3. **Pemisahan Antrean (Anti Noisy-Neighbor):**
   * `queue:inbound-bot` (Prioritas Tertinggi — real-time untuk Bot CS/Sales & Live Chat).
   * `queue:outbound-transactional` (Prioritas Tinggi — untuk kirim **Nota POS, Invoice ERP, OTP** agar tidak antre di belakang broadcast massal).
   * `queue:outbound-broadcast` (Prioritas Terjadwal — menerapkan *rate-limiter* & jeda per `channel_id`).
   * `queue:erp-sync` (Latar Belakang Terjadwal — sinkronisasi data ERP seperti Partner, Produk/Pricelist, SO, AR, dan Aging).
4. **Enforce QuotaGuard:**
   * Setiap aksi pembuatan channel WA, pengiriman broadcast, pemanggilan API eksternal, dan pemanggilan AI LLM harus melewati `QuotaGuard` berdasarkan kolom `tenants.quotas`.

---

## 2. Standar Coding & Bahasa

* **Bahasa Kode:** TypeScript (strict mode) untuk Backend (NestJS), Worker (BullMQ), dan Frontend (Next.js).
* **Validasi:** Gunakan `zod` atau `class-validator` di seluruh boundary API dan payload webhook.
* **Error Handling:** Gunakan structured JSON logging (Pino) dengan menyertakan `tenantId`, `channelId`, dan `traceId` di setiap log.
* **Bahasa UI (Krusial untuk Low-Level User):** Gunakan Bahasa Indonesia yang sangat sederhana, ramah, dan berorientasi aksi. Hindari istilah teknis mentah di layar pengguna (contoh: gunakan *"Jeda Pengiriman Aman"* bukan *"Throttling Config"*; gunakan *"Terhubung / Terputus"* bukan *"Instance Open/Close"*; gunakan *"Kunci Koneksi POS/ERP"* bukan *"Device Bearer Token"*).

---

## 3. Skema UI/UX & Design System (Modern SaaS Workspace)

Antarmuka mengadopsi **Standar Desain SaaS Modern & Profesional** setara Linear, Attio, dan Intercom — bersih, lapang (*breathable*), presisi tinggi, dan dirancang agar staf admin/kasir/CS non-teknis bisa langsung paham dalam 5 detik pertama tanpa pelatihan rumit.

### A. Visual & Token Desain (Strict 60-30-10)
* **Framework:** Next.js App Router + Tailwind CSS v3 + `shadcn/ui` + Lucide Icons (`strokeWidth={1.75}`).
* **Palet Warna (60-30-10):**
  * **Canvas Background (60%):** Soft Slate (`#F8FAFC` / `bg-slate-50`).
  * **Surface Kartu (30%):** Putih bersih (`#FFFFFF`) dengan border tipis `1px solid #E2E8F0` (`border-slate-200/80`), sudut membulat `rounded-xl`, dan shadow sangat halus (`shadow-[0_1px_2px_rgba(15,23,42,0.04)]`).
  * **Sidebar Navigasi:** Dark Slate (`#0F172A` / `bg-slate-950`) dengan border kanan halus (`border-slate-800/90`). Item aktif memakai aksen emerald lembut (`bg-emerald-500/15 text-emerald-400`) dengan indikator garis vertikal kiri `3px` warna emerald (`bg-emerald-400`).
  * **Primary Accent (10%):** WhatsApp Emerald (`#059669` / `bg-emerald-600`, hover `bg-emerald-700`) untuk seluruh tombol aksi utama dan elemen aktif.
  * **Semantic Badges (*Soft Pill* + dot `6px`):**
    * `Sukses / Terhubung / Current`: `emerald` (`bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15` + dot hijau)
    * `Peringatan / Menghubungkan / Sebagian Gagal / Aging 31–60`: `amber` (`bg-amber-50 text-amber-700 ring-1 ring-amber-600/15`)
    * `Error / Offline / Gagal / Aging >90 / Butuh Admin`: `rose` (`bg-rose-50 text-rose-700 ring-1 ring-rose-600/15`)
    * `AI Bot Aktif / Info`: `sky` (`CS AI`) atau `indigo` (`Sales AI`)

### B. Prinsip Ramah Pengguna Non-Teknis (*Low-Level UX Rules*)
1. **Satu Layar, Satu Fokus Aksi:** Tombol aksi utama di kanan atas selalu berwarna Emerald solid (`bg-emerald-600`) dengan ikon `+` (misal: `+ Tambah Nomor`, `+ Buat Broadcast`, `+ Tambah Kontak`).
2. **Panduan Langkah-demi-Langkah (*Step Wizard*):** Pembuatan Broadcast dan penyambungan Nomor WA menggunakan langkah bernomor (`1. Pilih Penerima` $\rightarrow$ `2. Tulis Pesan & Tombol` $\rightarrow$ `3. Atur Jadwal & Kirim`), bukan satu form panjang yang menakutkan.
3. **Copy-Paste 1 Klik + Tooltip Penjelasan:** Semua `API Key`, `Number Key`, dan contoh integrasi POS/ERP memiliki tombol salin 1 klik dengan notifikasi *"Berhasil disalin!"*.
4. **Live Preview Real-Time:** Saat mengetik pesan broadcast atau tombol CTA, pengguna langsung melihat tampilan gelembung chat WhatsApp asli di sisi kanan layar.
5. **Status Error yang Manusiawi:** Jangan tampilkan kode error HTTP/JSON mentah ke user. Ubah menjadi pesan solusi (misal: *"Nomor WA pengirim terputus. Silakan klik 'Scan QR' lalu klik 'Kirim Ulang yang Gagal'"*).

### C. Struktur Navigasi Utama (Dark Slate Sidebar + Minimalist Sticky Topbar)
* **Collapsible Dark Sidebar:** `248px` terbuka, `72px` ikon-only, dikelompokkan menjadi: *Utama* (Dashboard, Live Chat & AI), *Kampanye & Kontak* (Broadcast/Blast, Kontak & Sales, Iklan WA, Commerce, Loyalty), *Kecerdasan & Data* (Otak AI 3 Bot, WhatsApp Flows, Automasi Workflow, Analisa Bisnis & SLA), dan *Sistem* (Nomor WhatsApp, Omnichannel, Integrasi ERP/POS, Pengaturan, Manajemen User, Buku Panduan, Super Admin).
* **Sticky Topbar (`h-14 bg-white/80 backdrop-blur-md border-b`):** Breadcrumb halaman, shortcut pencarian cepat (`Ctrl+K`), badge Zona Waktu (`WIB • GMT+07:00`), tombol Bantuan `F1`, serta lonceng notifikasi khusus *Handover* / Nomor Offline.

### D. Komponen Dasar Reusable & Standar Layout Per Halaman
* **Komponen Dasar (`apps/web/src/components/`):** `PageHeader`, `StatCard`, `StatusBadge` (dan `StatusPill`), `EmptyState`, `TableSkeleton` (`CardGridSkeleton`), serta `AppShell`.
* **Dashboard:** Bento Grid rapi — Header ringkas (`PageHeader`), 4 `StatCard` dengan tren persentase, diikuti grid 2 kolom (Status Nomor WA & Riwayat Broadcast dengan progress bar tipis `h-1.5` + tombol cepat *Kirim Ulang Gagal*).
* **Live Chat & AI:** Layout 3 kolom *full-viewport height* tanpa double-scrollbar, sticky header tombol **Ambil Alih Chat** / **Kembalikan ke AI**, composer 3 tab (`Balas WhatsApp`, `Catatan Internal`, `Jawab via Bot`), dan panel kanan *Customer 360°* yang dapat di-toggle buka/tutup.
* **Broadcast Wizard:** Split-screen 2 kolom — Stepper di kiri + **Live WhatsApp Phone Preview** sticky di kanan (termasuk simulasi tampilan fallback Baileys).
* **Tabel Data & Pengaturan:** Baris tabel lega (`py-3.5 hover:bg-slate-50/80`), **Slide-over Sheet/Drawer** dari kanan untuk detail/edit, serta *Progressive Disclosure* (Accordion **"Pengaturan Lanjutan"**) untuk parameter teknis.

### E. Tipografi, Presisi Angka & Anti-Pattern
1. **Tipografi & Presisi Angka:**
   * Gunakan **Plus Jakarta Sans** (`--font-heading`) untuk heading/KPI dan **Inter** (`--font-sans`) untuk teks UI/tabel.
   * Wajib terapkan kelas `tabular-nums` pada seluruh angka KPI, rasio progres broadcast (`19/20`), harga/nominal Rupiah, stok, dan tabel Aging.
   * Gunakan **Lucide Icons** secara seragam dengan `strokeWidth={1.75}` (`16px` pada tombol/menu, `20px` pada header kartu).
2. **Ritme Spasi & States Lengkap:**
   * Jaga kepadatan lega (*breathable*): jarak antar seksi `gap-6`, padding kartu `p-5` atau `p-6`, kartu utama `rounded-xl`, tombol/input `rounded-lg`.
   * Wajib sediakan **Skeleton Loading** (`TableSkeleton` / `CardGridSkeleton`) dan **Empty State** informatif (`EmptyState`).
3. **Anti-Pattern yang Dilarang:**
   * Dilarang menggunakan gradasi warna mencolok (neon/purple/rainbow gradient) atau shadow kotak tebal.
   * Dilarang menampilkan input JSON mentah, UUID, atau jargon teknis (`tenant_id`, `payload`, `RLS`, `webhook`) pada layar pengguna akhir.
   * Dilarang memakai layout berdesakan (*cramped*) atau `window.alert()` / `window.confirm()` / `window.prompt()` — seluruh feedback wajib melalui `useUiFeedback()`.

---

## 4. Standar Modal Peringatan, Konfirmasi & Notifikasi (`UiFeedback`)

Seluruh halaman dan komponen frontend **wajib** menggunakan sistem dialog standar dari [UiFeedback.tsx](file:///d:/AntiGravity/crm-chat-engine/apps/web/src/components/UiFeedback.tsx) melalui hook `useUiFeedback()`. **Dilarang keras** menggunakan `window.alert()`, `window.confirm()`, atau `window.prompt()` bawaan browser.

1. **`alertDialog({ title, message, detail?, variant, confirmLabel? })` — Modal Peringatan & Informasi Standar:**
   * Digunakan untuk seluruh **peringatan (`warning`)**, **error sistem/validasi (`error`)**, **informasi penting (`info`)**, dan **hasil aksi penting (`success`)** yang perlu dibaca dan dikonfirmasi pengguna.
   * **Varian Ikon & Warna Standar:**
     * `info`: Royal Blue (`bg-blue-50 text-blue-600`, tombol `bg-blue-600`)
     * `success`: Emerald (`bg-emerald-50 text-emerald-600`, tombol `bg-emerald-600`)
     * `warning`: Amber (`bg-amber-50 text-amber-600`, tombol `bg-amber-600`)
     * `error`: Soft Rose (`bg-rose-50 text-rose-600`, tombol `bg-rose-600`)
   * **Struktur Visual Modal:** Backdrop `bg-slate-900/50 backdrop-blur-[2px]`, kontainer `max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl`, ikon badge `h-10 w-10 rounded-xl`, judul tegas, pesan Bahasa Indonesia yang manusiawi & solutif, tombol tutup/mengerti di kanan bawah, serta mendukung tombol `Escape`.
2. **`confirmDialog({ title, message, confirmLabel?, cancelLabel?, danger? })` — Modal Konfirmasi Tindakan:**
   * Wajib dipakai sebelum tindakan destruktif (hapus data, putus koneksi `Disconnect`, suspend tenant) atau perubahan krusial.
   * `danger: true` (default) memakai aksen merah (`bg-rose-600`), sedangkan konfirmasi non-destruktif (`danger: false`) memakai Royal Blue (`bg-blue-600`).
3. **`toast(message, type)` — Notifikasi Ringan Non-Blocking:**
   * Hanya digunakan untuk umpan balik singkat yang tidak menghambat alur kerja (misal *"Berhasil disalin!"*).