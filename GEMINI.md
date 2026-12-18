# GEMINI.md — Panduan Konteks, Arsitektur & Standar UI/UX

Dokumen ini adalah **Single Source of Truth** bagi AI Agent (di chat maupun di Antigravity) agar setiap kode, skema database, dan antarmuka UI/UX yang dihasilkan selalu konsisten untuk proyek **CRMChatEngineBroadcast**.

---

## 1. Prinsip Arsitektur Wajib (Non-Negotiable Invariants)

1. **Multi-Tenant First (Strict Isolation):**
   * Setiap tabel bisnis **wajib** memiliki kolom `tenant_id UUID NOT NULL REFERENCES tenants(id)`.
   * Semua query database dari aplikasi **wajib** berjalan dalam konteks PostgreSQL Row-Level Security (`SET LOCAL app.current_tenant_id = '<uuid>'`).
   * **Dilarang keras** melakukan *hardcode* prompt bot, kredensial payment gateway, atau konfigurasi bisnis internal di dalam kode atau `.env`. Simpan di tabel `tenants` atau `bot_configs` (enkripsi AES-256-GCM untuk secret).
2. **Konvensi Penamaan Evolution API:**
   * Nama instance wajib mengikuti format: `t_{tenant_short_id}_{channel_id}`.
   * Webhook global mengarah ke `POST /api/v1/webhooks/evolution` dan langsung melempar payload ke Redis Queue agar respons HTTP selalu `< 100ms` (200 OK).
3. **Pemisahan 3 Antrean (Anti Noisy-Neighbor):**
   * `queue:inbound-bot` (Prioritas Tertinggi — real-time untuk Bot CS/Sales & Live Chat).
   * `queue:outbound-transactional` (Prioritas Tinggi — untuk kirim **Nota POS, Invoice ERP, OTP** agar tidak antre di belakang broadcast massal).
   * `queue:outbound-broadcast` (Prioritas Terjadwal — menerapkan *rate-limiter* & jeda per `channel_id`).
4. **Enforce QuotaGuard:**
   * Setiap aksi pembuatan channel WA, pengiriman broadcast, pemanggilan API eksternal, dan pemanggilan AI LLM harus melewati `QuotaGuard` berdasarkan kolom `tenants.quotas`.

---

## 2. Standar Coding & Bahasa

* **Bahasa Kode:** TypeScript (strict mode) untuk Backend (NestJS), Worker (BullMQ), dan Frontend (Next.js).
* **Validasi:** Gunakan `zod` atau `class-validator` di seluruh boundary API dan payload webhook.
* **Error Handling:** Gunakan structured JSON logging (Pino) dengan menyertakan `tenantId`, `channelId`, dan `traceId` di setiap log.
* **Bahasa UI (Krusial untuk Low-Level User):** Gunakan Bahasa Indonesia yang sangat sederhana, ramah, dan berorientasi aksi. Hindari istilah teknis mentah di layar pengguna (contoh: gunakan *"Jeda Pengiriman Aman"* bukan *"Throttling Config"*; gunakan *"Terhubung / Terputus"* bukan *"Instance Open/Close"*; gunakan *"Kunci Koneksi POS/ERP"* bukan *"Device Bearer Token"*).

---

## 3. Skema UI/UX & Design System (Mekari Qontak Workspace)

Antarmuka mengadopsi **Gaya Khas "Mekari Qontak Workspace"**: bersih, lega (*generous whitespace*), sidebar terang profesional, kontras jelas, dan dirancang agar staf admin/kasir/CS non-teknis bisa langsung paham dalam 5 detik pertama tanpa pelatihan rumit.

### A. Visual & Token Desain
* **Framework:** Next.js App Router + Tailwind CSS + `shadcn/ui` + Lucide Icons.
* **Tema:** Default Light Canvas (`#F8FAFC`) + **Light Clean Sidebar (`#FFFFFF`)** dengan garis pemisah tipis (`border-slate-200`) ala Mekari Qontak.
* **Palet Warna Khas:**
  * **Primary Action & Active Menu:** Royal Blue (`#2563EB`) dengan sorotan menu aktif biru lembut (`bg-blue-50 text-blue-700`).
  * **Hero Welcome Banner:** Gradient Royal Blue-Indigo (`from-blue-600 to-indigo-700`) di bagian atas Dashboard.
  * **WhatsApp & Connected Indicator:** Emerald Green (`#059669`) tetap digunakan khusus untuk indikator WhatsApp *Terhubung (Online)* dan tombol *Scan QR*.
  * **Canvas Background:** Soft Slate (`#F8FAFC`) dengan kartu putih (`#FFFFFF`), sudut membulat lembut (`rounded-2xl`), dan border tipis (`border-slate-200/80`).
  * **Status Pill (Indikator Warna Universal):**
    * `Terhubung (Online)`: Hijau (`bg-emerald-50 text-emerald-700` + dot hijau berdenyut)
    * `Menghubungkan`: Kuning (`bg-amber-50 text-amber-700`)
    * `Terputus (Offline)`: Merah lembut (`bg-rose-50 text-rose-700`)
    * **Badge Engine:** `Resmi (Cloud API)` = Biru | `Personal (Scan QR)` = Ungu lembut
    * **Badge Penangan Chat:** `Bot Sales` (Indigo) | `Bot Marketing` (Amber) | `Bot CS` (Sky) | `Admin` (Emerald)

### B. Prinsip Ramah Pengguna Non-Teknis (*Low-Level UX Rules*)
1. **Satu Layar, Satu Fokus Aksi:** Tombol aksi utama di kanan atas selalu berwarna Royal Blue solid (`bg-blue-600`) dengan ikon `+` (misal: `+ Tambah Nomor`, `+ Buat Broadcast`, `+ Tambah Kontak`).
2. **Panduan Langkah-demi-Langkah (*Step Wizard*):** Pembuatan Broadcast dan penyambungan Nomor WA menggunakan langkah bernomor (`1. Pilih Penerima` $\rightarrow$ `2. Tulis Pesan & Tombol` $\rightarrow$ `3. Atur Jadwal & Kirim`), bukan satu form panjang yang menakutkan.
3. **Copy-Paste 1 Klik + Tooltip Penjelasan:** Semua `API Key`, `Number Key`, dan contoh integrasi POS/ERP memiliki tombol salin 1 klik dengan notifikasi *"Berhasil disalin!"*.
4. **Live Preview Real-Time:** Saat mengetik pesan broadcast atau tombol CTA, pengguna langsung melihat tampilan gelembung chat WhatsApp asli di sisi kanan layar.
5. **Status Error yang Manusiawi:** Jangan tampilkan kode error HTTP/JSON mentah ke user. Ubah menjadi pesan solusi (misal: *"Nomor WA pengirim terputus. Silakan klik 'Scan QR' lalu klik 'Kirim Ulang yang Gagal'"*).

### C. Struktur Navigasi Utama (Light Clean Sidebar + Topbar)
Topbar menampilkan: Judul Halaman, **Indikator Zona Waktu (`GMT+07:00 WIB` + tombol Ubah)**, Notifikasi Alert (jika ada nomor *Offline* atau chat butuh bantuan Admin), dan Profil User + tombol Keluar.

Menu Sidebar dikelompokkan secara intuitif:

1. **Dashboard (Beranda):**
   * **Hero Banner:** Sapaan ramah (*"Halo, [Nama]!"*), akses cepat `API Key` (1-klik salin), info `Zona Waktu`, serta tombol cepat `Panduan API` & `+ Tambah Nomor`.
   * **4 KPI Cards Besar:** Total Nomor WA (dengan pill `X Terhubung`), Total Kontak, Total Kampanye Broadcast, dan Total Pesan Terkirim (Broadcast + Nota ERP/POS).
   * **2 Panel Bawah:** *Status Nomor WA* (daftar ringkas status Online/Offline) dan *Riwayat Broadcast Terbaru* (dengan progress bar persentase + status akurat `Selesai`, `Sebagian Gagal`, `Gagal` + tombol `Detail`).
2. **Nomor WhatsApp (Perangkat):**
   * Header dengan tombol operasional praktis: **`Sinkronkan Status`**, **`Update Webhook URL`**, dan **`+ Tambah Nomor Baru`**.
   * **Grid Kartu Perangkat (3 Kolom):** Setiap kartu menampilkan Nama Nomor, Status Pill (`Terhubung/Offline`), Badge Engine (`Resmi Cloud API` / `Personal QR`), **`Number Key` (`nk_...`) + tombol salin**, tombol cepat **`Atur Jeda`**, status **`Webhook Forward` (Aktif/Nonaktif + tombol atur)**, nama Pemilik/Tim, dan tombol besar **`Scan QR`** (untuk Baileys) atau **`Pengaturan Cloud`** (untuk Cloud API).
3. **Live Chat / Inbox:**
   * Layout **3 Kolom** ala Mekari Qontak: Daftar Chat dengan avatar inisial & status tiket (Kiri) + Ruang Chat dengan tombol **`Resolve Tiket`**, saklar **"Ambil Alih Chat (Matikan Bot)"**, serta composer dengan 2 tab: **`Balas WA`** vs **`Catatan Internal`** berlatar kuning lembut (Tengah) + Info Singkat Pelanggan, Analisa AI & Properti Tiket (Kanan).
4. **Broadcast / Blast:**
   * Daftar kampanye dengan filter status, tombol **Kirim Ulang yang Gagal**, dan laporan klik tombol CTA.
   * *Campaign Wizard (2 Kolom):* Kiri untuk form bertahap + *Interactive CTA Builder*, Kanan untuk **Live WhatsApp Preview**.
5. **Buku Kontak & Pipeline:**
   * Tab **Kontak & Grup** (Import Excel/CSV mudah, label/tag warna-warni, status izin broadcast).
   * Tab **Pipeline Sales** (Papan Kanban sederhana untuk memantau calon pembeli dari *Baru* hingga *Deal*).
6. **Asisten AI (Bot Studio):**
   * Antarmuka simpel untuk mengatur **Bot Sales, Bot Marketing, dan Bot CS**: cukup isi instruksi bahasa manusia, upload PDF/daftar harga produk, dan coba chat langsung di kotak **Simulasi Tes Bot**.
7. **API & Integrasi (ERP / POS):**
   * Halaman khusus yang ramah developer maupun pemilik bisnis: daftar `API Key` & `Number Key`, **Tester Kirim Nota/Pesan Langsung** (form uji coba kirim pesan/PDF), dokumentasi contoh siap pakai (cURL, PHP/Laravel, Node.js, n8n), dan **Log Pengiriman API** (melihat status nota POS yang sukses/gagal terkirim).
8. **Pengaturan & Tim (Admin Panel):**
   * Manajemen User/Tim, Pengaturan Zona Waktu & Alert Nomor Offline, serta Info Paket/Kuota SaaS.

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
   * **Struktur Visual Modal:** Backdrop `bg-slate-900/50 backdrop-blur-xs`, kontainer `max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl`, ikon badge `h-10 w-10 rounded-xl`, judul tegas, pesan Bahasa Indonesia yang manusiawi & solutif, tombol tutup/mengerti di kanan bawah, serta mendukung tombol `Escape`.
2. **`confirmDialog({ title, message, confirmLabel?, cancelLabel?, danger? })` — Modal Konfirmasi Tindakan:**
   * Wajib dipakai sebelum tindakan destruktif (hapus data, putus koneksi `Disconnect`, suspend tenant) atau perubahan krusial.
   * `danger: true` (default) memakai aksen merah (`bg-rose-600`), sedangkan konfirmasi non-destruktif (`danger: false`) memakai Royal Blue (`bg-blue-600`).
3. **`toast(message, type)` — Notifikasi Ringan Non-Blocking:**
   * Hanya digunakan untuk umpan balik singkat yang tidak menghambat alur kerja (misal *"Berhasil disalin!"*).
