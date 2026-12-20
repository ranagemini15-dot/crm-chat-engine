# Buku Panduan Pengguna (Manual Book) — CRMChatEngineBroadcast

Dokumen ini adalah panduan resmi penggunaan aplikasi **CRMChatEngineBroadcast** untuk Admin, Staf Sales, Customer Service, serta Tim Integrasi IT/ERP.

> **Tips Cepat:** Di dalam aplikasi web (`http://localhost:3000`), Anda dapat menekan tombol **`F1`** di keyboard kapan saja untuk membuka **Pusat Bantuan Kontekstual** sesuai halaman yang sedang Anda buka, atau membuka menu **Buku Panduan** (`/help`).

---

## Daftar Isi
1. [Persiapan & Menjalankan Sistem (Tim Teknis)](#1-persiapan--menjalankan-sistem-tim-teknis)
2. [Login & Dashboard Utama](#2-login--dashboard-utama)
3. [Menghubungkan Nomor WhatsApp (Hybrid Engine)](#3-menghubungkan-nomor-whatsapp-hybrid-engine)
4. [Live Chat & AI (Inbox 3 Kolom)](#4-live-chat--ai-inbox-3-kolom)
5. [Broadcast / Blast Massal Anti-Ban](#5-broadcast--blast-massal-anti-ban)
6. [Iklan WhatsApp (Click-to-WhatsApp Ads / CTWA)](#6-iklan-whatsapp-click-to-whatsapp-ads--ctwa)
7. [WhatsApp Flows (Formulir Otomatis)](#7-whatsapp-flows-formulir-otomatis)
8. [Buku Kontak & Sales Pipeline](#8-buku-kontak--sales-pipeline)
9. [Otak AI (Bot Studio, RAG PDF, DB/API Live & Galeri)](#9-otak-ai-bot-studio-rag-pdf-dbapi-live--galeri)
10. [Integrasi ERP / POS (Nota & Invoice Otomatis)](#10-integrasi-erp--pos-nota--invoice-otomatis)
11. [Pengaturan & Manajemen User](#11-pengaturan--manajemen-user)
12. [Saluran & Integrasi Omnichannel](#12-saluran--integrasi-omnichannel-omnichannel)
13. [Laporan, SLA, Agent Scorecard & Automasi Workflow](#13-laporan-sla-agent-scorecard--automasi-workflow)
14. [Commerce & Loyalty](#14-commerce--loyalty-commerce--loyalty)

---

## 1. Persiapan & Menjalankan Sistem (Tim Teknis)

1. Salin `.env.example` menjadi `.env` dan sesuaikan kredensial PostgreSQL, Redis, MinIO, Evolution API, dan JWT Secret.
2. Jalankan stack Docker (PostgreSQL `pgvector`, Redis, MinIO, Evolution API):
   ```bash
   docker compose -f infra/docker-compose.yml up -d
   ```
3. Install dependencies, jalankan migrasi database, dan seed Tenant #1:
   ```bash
   pnpm install
   pnpm db:migrate
   pnpm db:seed
   ```
4. Jalankan backend API (`:3001`) dan frontend Web (`:3000`):
   ```bash
   pnpm dev:api
   pnpm dev:web
   ```

---

## 2. Login & Dashboard Utama

* **URL Dashboard:** `http://localhost:3000`
* **Pintasan Keyboard:**
  * `F1` — Membuka **Pusat Bantuan Pengguna** sesuai halaman aktif.
  * `Ctrl + K` (atau `Cmd + K`) — Membuka pencarian cepat menu dan kontak.
* **Fitur Dashboard:**
  * **Hero Banner:** Menampilkan sapaan akun, tombol salin **API Key** 1-klik, dan indikator **Zona Waktu** (`GMT+07:00`).
  * **4 KPI Cards:** Total Nomor WA (serta jumlah yang *Terhubung*), Total Kontak, Campaign Blast, dan Pesan Terkirim.
  * **Status Nomor WA & Riwayat Broadcast:** Memantau nomor yang *Offline* dan progres kampanye beserta tombol **Kirim Ulang Gagal**.

---

## 3. Menghubungkan Nomor WhatsApp (Hybrid Engine)

Buka menu **Nomor WhatsApp** (`/channels`):
1. Klik **`+ Tambah Nomor Baru`**.
2. Pilih tipe engine:
   * **Personal (Scan QR / Baileys):** Cocok untuk CS, Sales follow-up, dan operasional harian. Setelah dibuat, klik **`Scan QR`** lalu pindai lewat *WhatsApp HP → Perangkat Tertaut*.
   * **Resmi (Cloud API):** Cocok untuk Broadcast skala besar, OTP, dan tombol interaktif resmi Meta.
3. **Number Key (`nk_...`):** Salin kode ini pada kartu perangkat untuk dipakai di integrasi ERP/POS.
4. **Atur Jeda:** Pilih preset jeda pengiriman aman (Aman / Normal / Cepat) agar nomor Personal tidak mudah diblokir WhatsApp.
5. **Sinkronkan Status:** Klik tombol di header atas untuk menyinkronkan status koneksi aktual dari Evolution API.

---

## 4. Live Chat & AI (Inbox 3 Kolom)

Buka menu **Live Chat & AI** (`/inbox`):
* **Kolom Kiri:** Daftar percakapan dengan filter **Semua**, **Butuh Admin (Handover)**, **Ditangani AI**, dan **Selesai**.
* **Kolom Tengah:** Riwayat chat real-time.
  * Klik **`Ambil Alih Chat (Matikan AI)`** saat Admin ingin menangani langsung pelanggan.
  * Gunakan tab **`Balas WA`** untuk mengirim teks, lampiran gambar/dokumen, atau *Quick Reply*.
  * Gunakan tab **`Catatan Internal`** (latar kuning lembut) untuk mencatat koordinasi tim internal tanpa terkirim ke WhatsApp pelanggan.
  * Klik **`Resolve Tiket`** jika masalah selesai, atau **`Kembalikan ke AI Bot`**.
* **Kolom Kanan:** Info pelanggan, tag, skor ketertarikan AI, dan status tiket.

---

## 5. Broadcast / Blast Massal Anti-Ban

Buka menu **Broadcast / Blast** (`/broadcasts`):
1. Klik **`+ Buat Broadcast`**.
2. **Langkah 1 — Target Penerima:** Pilih tag/grup kontak (hanya kontak dengan izin *opt-in* yang akan dikirimi pesan).
3. **Langkah 2 — Tulis Pesan & Tombol CTA:**
   * Gunakan variabel `{{name}}` untuk menyebut nama pelanggan.
   * Gunakan format *Spintax* `{Halo|Hai|Selamat pagi}` agar variasi kalimat berbeda di tiap penerima.
   * Tambahkan tombol **CTA** (*URL Link*, *Balasan Cepat*, *Salin Kode*, *Telepon*) sambil melihat **Live Preview WhatsApp** di sisi kanan.
4. **Langkah 3 — Jadwal & Kirim:** Pilih nomor pengirim dan jalankan kampanye. Jika ada yang gagal, klik **`Kirim Ulang yang Gagal`**.

---

## 6. Iklan WhatsApp (Click-to-WhatsApp Ads / CTWA)

Buka menu **Iklan WA (CTWA)** (`/ctwa`):
1. Klik **`+ Buat Tautan Iklan`**.
2. Isi **Nama Kampanye**, pilih **Platform** (*Facebook Ads, Instagram Ads, TikTok Ads, Google Ads*), isi **Tag Kontak Otomatis** (misal `CTWA-Ramadan`), dan pilih **Nomor WA Penerima**.
3. Opsional: Hubungkan dengan **WhatsApp Flow** agar calon pembeli dari iklan langsung masuk ke alur formulir order otomatis.
4. Salin **Tautan Pelacakan** (`/ad/<kode>`) dan pasang pada URL iklan Anda.
5. Sistem otomatis menghitung **Total Klik**, **Lead Chat Masuk**, dan **Rasio Klik → Chat**, serta menandai sumber iklan pada kontak.

---

## 7. WhatsApp Flows (Formulir Otomatis Dual-Mode)

Buka menu **WhatsApp Flows** (`/flows`):
* **Mode 1 — Formulir Chat (`conversational`, Default untuk Evolution API / Baileys):**
  1. Bekerja langsung di **semua nomor WA** (termasuk Scan QR) tanpa perlu WABA ID maupun kunci RSA.
  2. Susun langkah pertanyaan (*Teks, Angka, Pilihan Ganda, Buttons, List, Email, No. HP, Tanggal*) dan aksi otomatis (*Perbarui Kontak, Panggil Webhook ber-secret AES-256-GCM, Alihkan ke Agen/Tim*).
  3. Tombol interaktif otomatis dikonversi ke fallback aman di perangkat Baileys.
* **Mode 2 — Native Meta Flow (Cloud API Terenkripsi):**
  1. Buka tombol **`Enkripsi & Meta API`** untuk menyalin **URL Endpoint Data Exchange**, membuat pasangan kunci **RSA-2048** di server, mengunggah **Public Key** ke Meta, menyimpan **WABA ID / Phone Number ID / Access Token / App Secret** terenkripsi, dan menjalankan **`Uji Ping Enkripsi`**.
  2. Pada builder, buka tab **`Skema JSON Meta Flow`** → klik **`Generate dari Langkah`** → klik **`Validasi Skema Meta`**.
  3. Gunakan tombol **`Sync Meta`**, **`Publish`**, dan **`Deprecate`** langsung dari kartu Flow.
* **Anti-Duplikasi, Workflows & Data Masuk:**
  * Seluruh respons formulir (`nfm_reply` Cloud API maupun Evolution/Baileys) menerapkan **idempotency `wa_message_id`** agar tidak menciptakan duplikasi Deal atau Order.
  * Selesai mengisi flow otomatis memicu event `flow_completed` ke **Automasi Workflow** (`/workflows`) lengkap dengan seluruh jawaban pelanggan.
  * Panel **`Data Masuk`** mendukung pencarian server-side, filter sumber (*Meta Native / Chat*), **Muat Lebih Banyak** (*cursor pagination*), dan unduh **CSV (UTF-8 BOM)**.
  * Dokumentasi teknis lengkap: [WA_FLOWS_AND_POS_MEDIA_MANUAL.md](WA_FLOWS_AND_POS_MEDIA_MANUAL.md).

---

## 8. Buku Kontak & Sales Pipeline

Buka menu **Kontak & Sales** (`/contacts`):
* **Tab Kontak & Grup:** Cari kontak, kelola grup/tag, import CSV/Excel, atau klik **`Tarik Kontak dari WA`** untuk sinkronisasi kontak dari nomor WA terhubung.
* **Tab Pipeline Sales:** Papan Kanban interaktif (*Baru*, *Kualifikasi*, *Penawaran*, *Menang*, *Kalah*) beserta total nilai transaksi per tahap.

---

## 9. Otak AI (Bot Studio, RAG PDF, DB/API Live & Galeri)

Buka menu **Otak AI (Bot Studio)** (`/bots`):
1. **Buat / Edit Bot:** Klik **`+ Buat Bot Baru`** atau **`Edit`** pada kartu bot untuk mengatur Nama Bot, Persona/Karakter (misal aturan sapaan, batasan harga), dan Nomor WA yang terhubung.
2. **Isi Otak Dokumen (PDF / TXT):** Unggah katalog produk atau SOP. Pastikan status berubah menjadi **Siap Digunakan**. Anda juga dapat mengklik dokumen untuk meninjau isinya.
3. **Koneksi Database & REST API Live:** Hubungkan bot ke database PostgreSQL/MySQL/MariaDB atau endpoint REST API eksternal (misal cek harga, stok, status pengiriman SO) dengan pemetaan kolom bahasa manusia dan tombol tes **Play**.
4. **Galeri Media Universal:** Unggah brosur/gambar/PDF katalog yang bisa dikirim otomatis oleh bot ketika pelanggan meminta gambar produk.
5. **Simulasi Tes Bot:** Uji percakapan bot langsung di dalam panel studio sebelum digunakan ke pelanggan.

---

## 10. Integrasi ERP / POS (Nota PDF, Gambar & Invoice Otomatis)

Buka menu **Integrasi ERP / POS** (`/integrations`):
* Gunakan header **`X-API-Key`** atau **`X-Number-Key` (`nk_...`)** untuk mengirim pesan transaksional, **gambar**, maupun **nota PDF POS** (baik lewat **Evolution API / Baileys** maupun **Cloud API**) melalui endpoint:
  * `POST /api/v1/external/send-message` (`message`, `mediaUrl` / `mediaBase64`, `mimeType`, `fileName`)
  * `POST /api/v1/external/send-invoice` (`invoiceNumber`, `pdfUrl` / `pdfBase64`, `fileName`, mendukung `idempotency_key` agar nota tidak terkirim ganda saat kasir *retry*).
* **Dukungan Payload & Anti-Corrupt Base64:** Batas JSON API dinaikkan ke **`15 MB`** (~10 MB file asli). Prefix `data:application/pdf;base64,` / `data:image/...;base64,` dibersihkan otomatis dan `mimeType` dideteksi otomatis dari ekstensi file/URL.
* **Alat Uji Kirim Evolution API (`/integrations?tab=tester`):**
  * Tersedia 3 mode cepat: **`Nota PDF (POS)`**, **`Gambar`**, dan **`Pesan / File`**.
  * Mendukung **Upload File Lokal (Base64, maks 8 MB)** dengan preview gambar/PDF maupun **URL Publik**.
  * Klik **`Pakai Contoh Nota PDF`** pada mode *Nota PDF (POS)* untuk langsung membuat contoh struk PDF valid di browser dan menguji kirim ke WhatsApp.
  * Status akhir (**`Terkirim`** + `WA Message ID` atau **`Gagal`** + alasan error) dipantau otomatis secara live.
* Pesan transaksional diproses di antrean prioritas tinggi (`external-transactional`) agar tidak terhambat di belakang kampanye broadcast massal.
* Dokumentasi teknis lengkap: [WA_FLOWS_AND_POS_MEDIA_MANUAL.md](WA_FLOWS_AND_POS_MEDIA_MANUAL.md).

---

## 11. Pengaturan & Manajemen User

* **Pengaturan (`/settings`):** Atur Zona Waktu, Jam Kerja & Jam Istirahat follow-up otomatis bot, serta kelola **Gemini API Key** secara dinamis.
* **Manajemen User (`/users`):** Tambah akun Admin/Agen baru, atur peran, dan aktif/nonaktifkan akses tim.


---

## 12. Saluran & Integrasi Omnichannel (`/omnichannel`)

* **Embedded Live Chat (Web Chat):** Salin 1 baris `<script>` dari kartu *Web Chat* untuk memasang live chat 24/7 di website Anda.
* **Telegram Bot:** Masukkan Bot Token dari `@BotFather` lalu klik **Tes Koneksi & Set Webhook**.
* **Ticket Creation API:** Endpoint `POST /api/v1/external/tickets` untuk membuat tiket layanan pelanggan otomatis dari sistem eksternal.

---

## 13. Laporan, SLA, Agent Scorecard & Automasi Workflow

* **Analisa Bisnis, SLA & Agent Scorecard (`/reports`):**
  * **Filter Fleksibel & Cache Cepat:** Pilih preset **`7 / 30 / 90 Hari`** atau **Rentang Tanggal Kustom**, saring berdasarkan **Nomor WhatsApp** dan **Tim Supervisor**, lalu klik **Segarkan** bila ingin menarik data terbaru di luar cache.
  * **SLA Berbasis Jam Kerja (Business Hours Aware):** Klik **`Jam Kerja & SLA`** (khusus Pemilik/Admin) untuk mengatur mode (`Jam Operasional` atau `24/7`), zona waktu (`WIB`/`WITA`/`WIT`), jadwal buka-tutup Senin–Minggu (dengan preset cepat *Kantor*, *Toko/Retail*, *7 Hari*), daftar **Hari Libur** (+ preset *Libur Nasional 2026*), serta target **FRT** (default `≤ 15 mnt`), **ART** (default `≤ 10 mnt`), dan **Resolution Time** (default `≤ 240 mnt`). Pesan yang masuk di luar jam kerja (misal pukul `23:00` WIB dan dibalas `08:05` WIB) hanya terhitung **5 menit**.
  * **Pemisahan AI Bot vs Agen Manusia:** Pantau **Bot FRT**, **Human FRT**, **ART**, **Waktu Penyelesaian**, **AI Deflection Rate** (tiket selesai penuh oleh AI tanpa eskalasi), **SLA Breach Rate**, dan **CSAT** (rating `1–5`).
  * **Agent Scorecard Real-Time:** Pantau status **Online/Offline** agen, beban tiket (*Ditangani / Selesai / Aktif*), rasio resolusi, FRT/ART jam kerja, pelanggaran SLA, dan CSAT. Klik **`Detail`** untuk membuka panel samping berisi daftar tiket *SLA breach* (dengan tautan langsung ke Inbox) dan ulasan CSAT pelanggan.
  * **Analisa Bisnis & Funnel Lintas-Modul:** Lacak funnel **Iklan CTWA → Percakapan → Order & Omzet Commerce + SYSPRO ERP**, **Performa Broadcast** (*Delivery Rate*, *CTA CTR*, *Reply Rate*), **Performa Per Nomor WA**, serta perbandingan tren **vs periode sebelumnya**.
  * **Pusat Export Laporan Anti-OOM:** Klik **`Export Laporan`** untuk **Unduh Cepat (CSV Streaming UTF-8 BOM)** atau proses latar belakang via worker untuk **Excel (`.xlsx` multi-sheet)**, **PDF Ringkas**, maupun **CSV Besar** (tersedia selama 24 jam di riwayat export).
  * **Hak Akses (RBAC):** **Pemilik / Admin** melihat seluruh tim & analisa bisnis, **Supervisor** melihat timnya sendiri, dan **Agen CS** hanya melihat Scorecard & SLA pribadinya.
  * Dokumentasi teknis & API lengkap tersedia di [REPORTS_SLA_MANUAL.md](REPORTS_SLA_MANUAL.md).
* **Automasi Workflow & Follow-Up Otomatis (`/workflows`):**
  * **Trigger Lengkap:** Mendukung **No-Reply Timeout** (follow-up otomatis saat pelanggan diam), **WhatsApp Flow Submitted (`nfm_reply`)** dengan filter flow spesifik & variabel jawaban (`{{flow_name}}`, `{{answer.nama}}`), **Keranjang / Order Ditinggalkan (`abandoned_cart`)**, **Lead Iklan CTWA**, **Pesan Masuk / Kata Kunci / Regex**, **Kontak & Tag**, **Order Dibuat/Lunas**, **Loyalty**, **Terjadwal**, dan **Webhook Eksternal**.
  * **Jeda Persisten Docker-Ready:** Seluruh langkah jeda (`Delay`) dan antrean kirim disimpan persisten di database + BullMQ (bukan `setTimeout` di memori) sehingga jadwal tidak hilang saat server/container restart dan bebas pengiriman ganda (*idempotency* + *atomic claiming*).
  * **Quiet Hours (Jam Pengiriman Aman):** Menahan pesan otomatis yang jatuh tempo di luar jam operasional atau hari libur toko dan mengirimkannya otomatis saat jam kerja buka (mengikuti jam toko atau khusus per workflow).
  * **Auto-Stop Real-Time (Goal / Exit Conditions):** Menghentikan sisa follow-up seketika saat pelanggan membalas chat di Inbox, melunasi pembayaran Commerce/SYSPRO, diambil alih Admin, menerima tag tertentu, atau meminta berhenti (**Opt-Out / `STOP`** aktif otomatis & wajib).
  * **Anti-Ban Terpusat Bersama Broadcast:** Seluruh pesan follow-up melewati antrean *rate-limit* & batas harian aman yang sama dengan modul Broadcasts agar nomor WhatsApp terhindar dari risiko blokir.
  * **Validasi Graf & Anti-Loop Sebelum Publish:** Klik **`Cek Loop & Validasi Graf`** di modal editor untuk mencegah cabang kosong, pesan kosong, maupun loop berputar antar-workflow.
  * **Audit & Analitik Konversi:** Buka **`Audit & Analitik`** pada kartu workflow untuk memantau **Conversion Rate (%)**, **Funnel per Langkah**, pencarian kontak, status granular (*Terjadwal*, *Ditahan Quiet Hours*, *Antre Jeda Aman*, *Terkirim*, *Berhenti Otomatis*, *Dilewati*, *Gagal*), dan tombol batalkan jadwal per kontak.
  * Dokumentasi teknis & API lengkap tersedia di [WORKFLOWS_FOLLOWUP_MANUAL.md](WORKFLOWS_FOLLOWUP_MANUAL.md).


---

## 14. Commerce & Loyalty (`/commerce` & `/loyalty`)

* **Commerce (`/commerce`):** Kelola **Katalog Produk** (SKU, harga, stok) dan **Pesanan (Orders)**. Saat pesanan ditandai **Lunas**, poin loyalty pelanggan bertambah otomatis (1 poin per Rp 10.000).
* **Loyalty (`/loyalty`):** Kelola **Poin Pelanggan**, **Tier Member Otomatis** (`Silver`, `Gold`, `Platinum`), dan **Katalog Hadiah/Voucher**. Pelanggan dapat mengetik `cek poin` di WhatsApp untuk melihat saldo poin dan daftar hadiahnya secara instan.
