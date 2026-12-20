export type HelpCategory =
  | 'Memulai'
  | 'Saluran & Broadcast'
  | 'AI & Otomatisasi'
  | 'CRM & Integrasi'
  | 'Super Admin';

export interface HelpTableBlock {
  headers: string[];
  rows: string[][];
}

export interface HelpSection {
  title: string;
  badge?: string;
  description?: string;
  items?: string[];
  table?: HelpTableBlock;
}

export interface HelpTopic {
  id: string;
  route: string;
  title: string;
  category: HelpCategory;
  summary: string;
  steps: string[];
  tips?: string[];
  roleScope?: 'super_admin';
  highlights?: Array<{ label: string; value: string; note?: string }>;
  sections?: HelpSection[];
  dos?: string[];
  donts?: string[];
  securityNotes?: string[];
  troubleshooting?: Array<{ issue: string; cause: string; fix: string }>;
  actionLink?: { label: string; href: string };
}

export const HELP_TOPICS: HelpTopic[] = [
  {
    id: 'dashboard',
    route: '/',
    title: 'Dashboard (Beranda)',
    category: 'Memulai',
    summary:
      'Ringkasan performa CRM WhatsApp Anda: status nomor aktif, total kontak, progres broadcast, rasio klik CTA, dan performa AI Bot.',
    steps: [
      'Lihat Hero Banner di bagian atas untuk menyalin API Key dengan 1 klik atau melihat Zona Waktu aktif (default GMT+07:00 WIB).',
      'Pantau 4 kartu KPI utama: Total Nomor WA (berapa yang Terhubung), Total Kontak, Campaign Blast, dan Pesan Terkirim.',
      'Periksa panel Status Nomor WA di kiri bawah untuk memastikan tidak ada nomor yang Offline.',
      'Pantau Riwayat Broadcast Terbaru di kanan bawah; klik Detail atau Kirim Ulang Gagal jika ada pesan yang tertunda.',
    ],
    tips: [
      'Tekan Ctrl+K (atau Cmd+K) untuk membuka Pencarian Cepat menu kapan saja.',
      'Tekan F1 kapan saja untuk membuka panduan kontekstual halaman yang sedang Anda buka.',
    ],
  },
  {
    id: 'help',
    route: '/help',
    title: 'Buku Panduan & Pintasan Keyboard (F1)',
    category: 'Memulai',
    summary:
      'Pusat dokumentasi pengguna di dalam aplikasi beserta pintasan keyboard untuk navigasi cepat.',
    steps: [
      'Tekan tombol F1 di halaman mana saja untuk membuka panduan kontekstual halaman yang sedang dibuka.',
      'Tekan Ctrl+K (Windows) atau Cmd+K (Mac) untuk mencari menu atau langsung mencari kontak.',
      'Gunakan kotak pencarian dan filter kategori di halaman /help untuk menemukan panduan fitur tertentu.',
    ],
  },
  {
    id: 'channels',
    route: '/channels',
    title: 'Nomor WhatsApp (Perangkat)',
    category: 'Saluran & Broadcast',
    summary:
      'Kelola koneksi nomor WhatsApp Resmi (Cloud API) maupun Personal (Scan QR / Baileys), Number Key, dan jeda pengiriman aman.',
    steps: [
      'Klik + Tambah Nomor Baru di kanan atas untuk mendaftarkan nomor WA baru.',
      'Pilih tipe mesin: Personal (Scan QR) untuk nomor WA biasa/HP, atau Resmi (Cloud API) untuk nomor Meta Business API.',
      'Untuk tipe Personal, klik tombol Scan QR pada kartu perangkat lalu pindai menggunakan aplikasi WhatsApp di HP Anda (Perangkat Tertaut).',
      'Salin Number Key (nk_...) jika ingin menghubungkan nomor tersebut ke aplikasi POS/ERP eksternal.',
      'Klik Atur Jeda untuk memilih preset jeda aman agar nomor tidak mudah terkena blokir saat broadcast.',
    ],
    tips: [
      'Jika status nomor berubah menjadi Terputus (Offline), klik Sinkronkan Status atau Scan QR ulang.',
      'Gunakan fitur Webhook Forward jika Anda ingin meneruskan salinan pesan masuk ke sistem lain.',
    ],
  },
  {
    id: 'omnichannel',
    route: '/omnichannel',
    title: 'Saluran & Integrasi Omnichannel',
    category: 'Saluran & Broadcast',
    summary:
      'Hubungkan Embedded Live Chat (Web Chat), Telegram Bot, Meta CAPI, Ticket API, serta saluran sosial media/marketplace ke satu Inbox terpadu.',
    steps: [
      'Pilih kategori saluran atau cari nama saluran yang ingin disambungkan.',
      'Untuk Embedded Live Chat: klik Kelola pada kartu Web Chat, isi sapaan & warna, lalu salin kode <script> untuk dipasang di website Anda.',
      'Untuk Telegram Bot: masukkan Bot Token dari @BotFather, simpan, lalu klik Tes Koneksi & Set Webhook Telegram.',
      'Untuk Ticket Creation API: gunakan endpoint POST /api/v1/external/tickets agar aplikasi eksternal bisa membuat tiket otomatis ke Inbox.',
    ],
  },
  {
    id: 'inbox',
    route: '/inbox',
    title: 'Live Chat & AI (Inbox 3 Kolom)',
    category: 'Saluran & Broadcast',
    summary:
      'Ruang balas pesan pelanggan secara real-time, melihat chat yang ditangani AI Bot, mengambil alih chat ke Admin, serta menulis catatan internal tim.',
    steps: [
      'Pilih filter di kolom kiri: Semua, Butuh Admin (Handover), Ditangani AI, atau Selesai.',
      'Klik salah satu percakapan untuk melihat riwayat chat di kolom tengah dan profil pelanggan di kolom kanan.',
      'Jika Anda ingin membalas manual dan mematikan AI sementara untuk pelanggan tersebut, klik tombol Ambil Alih Chat (Matikan AI).',
      'Gunakan tab Balas WA untuk mengirim pesan ke pelanggan (mendukung lampiran gambar/PDF dan Quick Reply), atau tab Catatan Internal untuk berdiskusi sesama tim tanpa terlihat pelanggan.',
      'Klik Resolve Tiket setelah kendala pelanggan selesai ditangani, atau klik Kembalikan ke AI Bot.',
    ],
    tips: [
      'Waktu balasan agen manusia dan penyelesaian tiket otomatis dicatat untuk perhitungan SLA berbasis jam kerja serta Agent Scorecard.',
      'Penilaian kepuasan pelanggan (CSAT 1–5) yang masuk pada percakapan otomatis tampil di laporan Agen terkait.',
    ],
  },
  {
    id: 'broadcasts',
    route: '/broadcasts',
    title: 'Broadcast / Blast Massal',
    category: 'Saluran & Broadcast',
    summary:
      'Kirim pesan promo atau pengumuman ke ratusan/ribuan kontak secara aman dengan variasi kalimat (Spintax), tombol CTA, dan Live Preview.',
    steps: [
      'Klik + Buat Broadcast untuk membuka Wizard 3 langkah.',
      'Langkah 1 (Pilih Penerima): Pilih grup/tag kontak target. Hanya kontak dengan izin opt-in aktif yang akan dikirimi pesan.',
      'Langkah 2 (Tulis Pesan & Tombol): Tulis pesan dengan personalisasi {{name}} dan variasi {Halo|Hai|Selamat pagi}. Tambahkan tombol CTA (Link URL, Balasan Cepat, Salin Kode, atau Telepon) sambil melihat Live Preview di kanan.',
      'Langkah 3 (Atur Jadwal & Kirim): Pilih nomor pengirim, atur jadwal kirim, dan jalankan kampanye.',
      'Jika ada pesan gagal karena nomor terputus, gunakan tombol Kirim Ulang yang Gagal tanpa mengirim ulang ke yang sudah sukses.',
    ],
    tips: [
      'Untuk pengiriman di atas 200 kontak menggunakan nomor Personal (QR), pastikan jeda pengiriman aman diaktifkan.',
    ],
  },
  {
    id: 'ctwa',
    route: '/ctwa',
    title: 'Iklan WA (Click-to-WhatsApp Ads)',
    category: 'Saluran & Broadcast',
    summary:
      'Lacak klik, jumlah lead chat masuk, dan konversi dari iklan Facebook, Instagram, TikTok, atau Google Ads secara otomatis.',
    steps: [
      'Klik + Buat Tautan Iklan di kanan atas.',
      'Isi Nama Kampanye, pilih Platform Iklan, tentukan Tag Kontak Otomatis (misal: CTWA-Ramadan), dan pilih Nomor WA penerima.',
      'Opsional: Hubungkan dengan WhatsApp Flow agar pelanggan dari iklan langsung disambut formulir order otomatis.',
      'Salin Tautan Pelacakan (/ad/kode-iklan) dan pasang sebagai URL tujuan di iklan Meta/IG/TikTok Anda.',
      'Pantau metrik Total Klik Iklan, Lead Chat Masuk, dan Rasio Klik → Chat langsung di tabel.',
    ],
  },
  {
    id: 'flows',
    route: '/flows',
    title: 'WhatsApp Flows (Evolution/Baileys & Native Meta Flows)',
    category: 'AI & Otomatisasi',
    summary:
      'Buat formulir pemesanan, pendaftaran, atau survei otomatis di WhatsApp. Mendukung penuh Formulir Chat untuk semua nomor WA (Evolution API / Scan QR) serta Native Meta Flow terenkripsi RSA-2048 untuk WhatsApp Cloud API resmi.',
    highlights: [
      { label: 'Evolution / Baileys', value: 'Didukung Penuh', note: 'Tanpa WABA ID & tanpa kunci RSA' },
      { label: 'Enkripsi Meta', value: 'RSA-2048 + GCM', note: 'Cek signature HMAC-SHA256' },
      { label: 'Anti-Duplikasi', value: 'Idempotent', note: 'Aman dari retry webhook' },
      { label: 'Riwayat Data', value: 'Pagination + CSV', note: 'Cari & filter per sumber' },
    ],
    steps: [
      'Klik + Buat Flow Baru untuk membuka Flow Builder.',
      'Isi Nama Formulir dan Kata Kunci Pemicu (misal: pesan, order, daftar).',
      'Pilih Mode Pengiriman: Formulir Chat (default — berjalan di semua nomor Evolution API/Scan QR & Cloud API tanpa setup Meta) atau Native Meta Flow (khusus Cloud API resmi).',
      'Susun langkah pertanyaan (Teks, Angka, Pilihan Ganda, Buttons, List, Email, No. HP, Tanggal) serta aksi otomatis (Perbarui Kontak, Panggil Webhook ber-secret aman, atau Alihkan ke Agen/Tim).',
      'Khusus Native Meta Flow: buka menu Enkripsi & Meta API di kanan atas untuk menyalin URL Endpoint Data Exchange, membuat kunci RSA-2048 di server, mengunggah Public Key ke Meta, menyimpan kredensial Meta terenkripsi, dan menjalankan Uji Ping Enkripsi.',
      'Pada tab Skema JSON Meta Flow di builder, klik Generate dari Langkah lalu Validasi Skema Meta sebelum menekan Sync Meta, Publish, atau Deprecate pada kartu Flow.',
      'Klik Data Masuk pada kartu Flow untuk mencari jawaban pelanggan, memfilter sumber (Meta Native vs Chat), memuat halaman berikutnya (Muat Lebih Banyak), atau mengunduh CSV.',
    ],
    sections: [
      {
        title: 'Perbandingan Mode Formulir Chat vs Native Meta Flow',
        table: {
          headers: ['Fitur', 'Formulir Chat (Default)', 'Native Meta Flow (Cloud API)'],
          rows: [
            ['Nomor WA yang Didukung', 'Semua nomor (Scan QR / Evolution API & Cloud API)', 'Khusus nomor WhatsApp Cloud API resmi'],
            ['Perlu Konfigurasi Meta / RSA?', 'Tidak perlu — langsung aktif', 'Ya (di panel Enkripsi & Meta API)'],
            ['Validasi Input & Aksi Otomatis', 'Ya (angka, email, HP, tanggal, webhook, assign agen)', 'Skema layar JSON resmi Meta v6.0'],
            ['Auto Buat Deal & Order', 'Ya (otomatis ter-deduplikasi)', 'Ya (otomatis ter-deduplikasi via flow_token)'],
            ['Follow-up Workflow Otomatis', 'Memicu event flow_completed lengkap dengan jawaban', 'Memicu event flow_completed lengkap dengan jawaban'],
          ],
        },
      },
      {
        title: 'Siklus Hidup & Keamanan Native Meta Flow',
        table: {
          headers: ['Tahap / Status', 'Keterangan'],
          rows: [
            ['DRAFT', 'Flow baru tersimpan lokal atau sudah di-Sync ke Meta sebagai draft untuk pengujian'],
            ['PUBLISHED', 'Skema JSON lolos validasi Meta dan siap dikirim ke pelanggan Cloud API'],
            ['DEPRECATED', 'Flow dihentikan di Meta dan otomatis dinonaktifkan dari pengiriman baru'],
            ['Enkripsi Server-Only', 'Private key RSA-2048, Access Token, dan App Secret disimpan terenkripsi AES-256-GCM di server (tidak pernah dikirim ke browser)'],
          ],
        },
      },
    ],
    dos: [
      'Gunakan mode Formulir Chat jika Anda memakai nomor WhatsApp Personal (Scan QR / Evolution API) — semua fitur CRM, Deal, dan Workflows tetap berjalan penuh.',
      'Selalu jalankan Validasi Skema Meta dan Uji Ping Enkripsi sebelum mem-publish Native Meta Flow.',
    ],
    donts: [
      'Jangan membagikan URL Endpoint Data Exchange atau App Secret Meta secara publik.',
      'Jangan mengedit kunci RSA tanpa mengunggah ulang Public Key ke Meta agar pengiriman tidak ditolak.',
    ],
    troubleshooting: [
      {
        issue: 'Apakah saya wajib mengatur Enkripsi & Meta API untuk memakai Flows?',
        cause: 'Banyak pengguna mengira fitur baru hanya untuk Meta Cloud API.',
        fix: 'Tidak wajib. Mode Formulir Chat tetap berjalan penuh pada Evolution API / Baileys tanpa konfigurasi Meta apa pun.',
      },
      {
        issue: 'Publish ke Meta ditolak karena error validasi JSON',
        cause: 'ID layar huruf kecil/duplikat, belum ada layar terminal: true, atau data_api_version bukan 3.0.',
        fix: 'Buka tab Skema JSON Meta Flow lalu klik Generate dari Langkah dan Validasi Skema Meta untuk melihat daftar perbaikan.',
      },
      {
        issue: 'Meta menampilkan error dekripsi / HTTP 421',
        cause: 'Public Key yang terpasang di Meta tidak cocok dengan Private Key di server.',
        fix: 'Buka Enkripsi & Meta API, klik Upload Public Key ke Meta, lalu jalankan Uji Ping Enkripsi.',
      },
    ],
    tips: [
      'Pengisian formulir yang sama tidak akan tercatat ganda karena sistem melindungi dengan idempotency ID pesan WhatsApp.',
      'Dokumentasi teknis lengkap tersedia di docs/WA_FLOWS_AND_POS_MEDIA_MANUAL.md.',
    ],
    actionLink: { label: 'Buka WhatsApp Flows', href: '/flows' },
  },
  {
    id: 'workflows',
    route: '/workflows',
    title: 'Automasi Workflow & Follow-Up Otomatis',
    category: 'AI & Otomatisasi',
    summary:
      'Bangun alur follow-up otomatis dengan jeda waktu persisten (aman saat Docker restart), jam pengiriman aman (Quiet Hours), auto-stop real-time saat pelanggan membalas/bayar/Opt-Out, antrean anti-ban terpusat bersama Broadcast, validasi graf anti-loop, serta analitik konversi per workflow.',
    highlights: [
      { label: 'Jeda Persisten', value: 'DB + BullMQ', note: 'Jadwal tidak hilang saat restart' },
      { label: 'Anti-Ban Terpusat', value: '1 Antrean WA', note: 'Berbagi kuota & jeda dengan Broadcast' },
      { label: 'Opt-Out / STOP', value: 'Wajib Otomatis', note: 'Berhenti seketika tanpa perlu dicentang' },
      { label: 'Validasi Graf', value: 'Anti-Loop DFS', note: 'Cegah cabang kosong & siklus loop' },
    ],
    steps: [
      'Klik + Buat Workflow Baru di kanan atas halaman /workflows.',
      'Pilih Pemicu (Trigger) sesuai kebutuhan: No-Reply Timeout, WhatsApp Flow Dikirim (nfm_reply), Keranjang Ditinggalkan (abandoned_cart), Lead Iklan CTWA, Kata Kunci/Regex, Kontak & Tag, Pesanan Dibuat/Lunas, Terjadwal, atau Webhook Eksternal.',
      'Atur Aturan Berhenti Otomatis (Goal / Exit Conditions): centang berhenti saat pelanggan membalas chat di Inbox, pesanan sudah dibayar lunas, diambil alih Admin/CS, atau menerima tag tertentu. Perlindungan Opt-Out / STOP otomatis selalu aktif.',
      'Susun Langkah Alur Kerja (maksimal 25 langkah utama): kombinasikan Jeda Waktu (Delay persisten), Percabangan (Jika/Maka), Kirim Pesan/Template WA, Tag, Update Field Kontak, Buat Deal, Poin Loyalty, Assign Agen, atau Webhook ERP terenkripsi.',
      'Aktifkan Jam Pengiriman Aman (Quiet Hours) agar pesan yang jatuh tempo di malam hari atau hari libur otomatis ditahan dan dikirim saat jam operasional buka.',
      'Klik Cek Loop & Validasi Graf sebelum menyimpan untuk memastikan tidak ada cabang kosong, pesan kosong, atau siklus loop antar-workflow.',
      'Gunakan tombol Audit & Analitik pada kartu workflow untuk meninjau Conversion Rate (%), Funnel per Langkah, status tiap langkah per kontak (termasuk pencarian nama/nomor HP), serta membatalkan sisa jadwal follow-up bila diperlukan.',
    ],
    sections: [
      {
        title: 'Pemicu Utama & Variabel Pesan Otomatis',
        table: {
          headers: ['Pemicu (Trigger)', 'Kapan Berjalan', 'Contoh Variabel Pesan'],
          rows: [
            ['No-Reply Timeout', 'Pelanggan belum membalas pesan terakhir selama durasi tertentu (0,5–168 jam)', '{{name}}, {{phone}}'],
            ['WhatsApp Flow Dikirim (nfm_reply)', 'Pelanggan selesai mengisi formulir Flow (bisa difilter per Flow tertentu)', '{{flow_name}}, {{answer.nama}}, {{name}}'],
            ['Keranjang / Order Ditinggalkan', 'Pesanan belum dibayar melewati waktu pengingat Commerce (bisa filter nominal min.)', '{{order_code}}, {{total}}, {{payment_url}}'],
            ['Lead Iklan CTWA', 'Calon pembeli masuk dari tautan iklan Click-to-WhatsApp', '{{campaign_name}}, {{name}}'],
            ['Kata Kunci / Regex / Tag / Order Lunas', 'Terjadi secara real-time saat event chat, tag, atau pelunasan Commerce/SYSPRO masuk', '{{name}}, {{order_code}}, {{tier}}'],
            ['Webhook Eksternal', 'Dipicu aplikasi ERP/POS lewat POST /api/v1/workflows/hooks/:id dengan header X-Webhook-Token', '{{name}}, {{phone}}'],
          ],
        },
      },
      {
        title: 'Memahami Status Jadwal & Langkah di Audit Log',
        table: {
          headers: ['Badge Status', 'Arti Bahasa Mudah', 'Tindakan yang Diperlukan'],
          rows: [
            ['Jeda Follow-Up', 'Sedang menunggu timer jeda langkah Delay (tersimpan persisten di DB)', 'Tidak perlu tindakan; lanjut otomatis saat waktunya'],
            ['Ditahan Quiet Hours', 'Pesan jatuh tempo di luar jam kerja/hari libur sehingga ditunda sampai buka', 'Tidak perlu tindakan; dikirim otomatis saat toko buka'],
            ['Antre Jeda Aman', 'Sedang berbagi slot pacing anti-ban bersama kampanye Broadcast di nomor WA yang sama', 'Tidak perlu tindakan; nomor WA tetap aman dari blokir'],
            ['Kuota Harian Penuh', 'Batas harian aman nomor pengirim tercapai; otomatis ditunda ke jam buka besok', 'Opsional: tambah/gunakan nomor WA lain bila trafik tinggi'],
            ['Berhenti Otomatis', 'Goal tercapai (balas chat / bayar lunas / handover) atau kontak Opt-Out/STOP', 'Bagus — sistem mencegah spam lanjutan'],
            ['Gagal', 'Pengiriman WA atau Webhook ERP gagal (alasan error ditampilkan di detail langkah)', 'Periksa koneksi nomor WA atau URL webhook tujuan'],
          ],
        },
      },
    ],
    dos: [
      'Selalu aktifkan aturan Berhenti Otomatis (balas chat / bayar lunas) dan Quiet Hours pada sequence follow-up berjeda.',
      'Gunakan tombol Cek Loop & Validasi Graf sebelum mengaktifkan workflow kompleks yang saling memodifikasi tag.',
      'Gunakan header X-Webhook-Token (bukan query string URL) saat memanggil webhook trigger dari ERP/POS.',
    ],
    donts: [
      'Jangan membuat workflow tag_added yang langsung menambahkan tag yang sama karena akan memicu loop tak terbatas (otomatis ditolak validator).',
      'Jangan menonaktifkan Quiet Hours untuk promo malam hari agar kenyamanan pelanggan dan reputasi nomor WA tetap terjaga.',
      'Jangan memasukkan URL IP lokal/internal Docker pada aksi Webhook ERP (otomatis diblokir oleh SSRF Guard).',
    ],
    troubleshooting: [
      {
        issue: 'Pesan follow-up tidak langsung terkirim padahal waktu Delay sudah lewat',
        cause: 'Pesan sedang ditahan oleh Quiet Hours (di luar jam operasional/hari libur) atau mengantre slot Jeda Pengiriman Aman bersama Broadcast.',
        fix: 'Buka Audit & Analitik → tab Eksekusi per Kontak → Lihat Langkah untuk melihat badge alasan tunggu dan jadwal kirim otomatis berikutnya.',
      },
      {
        issue: 'Simpan workflow ditolak dengan pesan siklus loop / cabang kosong',
        cause: 'Ada node percabangan Jika/Maka tanpa aksi di kedua cabang, isi pesan WA kosong, atau rantai antar-workflow berputar tanpa henti.',
        fix: 'Baca daftar error berwarna merah di bagian atas form editor, lengkapi cabang/pesan yang kosong, atau ubah tag pemicu agar tidak saling memanggil.',
      },
      {
        issue: 'Pelanggan sudah bayar atau membalas tapi saya khawatir follow-up masih berjalan',
        cause: 'Pastikan checkbox Berhenti Otomatis (on_contact_reply / on_order_paid) diaktifkan pada workflow tersebut.',
        fix: 'Edit workflow dan aktifkan aturan Berhenti Otomatis terkait. Untuk menghentikan jadwal tertentu secara manual, klik Batalkan pada tab Eksekusi per Kontak.',
      },
    ],
    tips: [
      'Saat workflow Keranjang Ditinggalkan (abandoned_cart) aktif, sistem otomatis menonaktifkan pengingat bawaan Commerce agar pelanggan tidak menerima pesan ganda.',
      'Panduan teknis lengkap (migrasi 0037, OutboundThrottleService, SSRF Guard, dan referensi API) tersedia di docs/WORKFLOWS_FOLLOWUP_MANUAL.md.',
    ],
    actionLink: { label: 'Buka Automasi Workflow', href: '/workflows' },
  },
  {
    id: 'reports',
    route: '/reports',
    title: 'Analisa Bisnis, SLA (Jam Kerja) & Agent Scorecard',
    category: 'CRM & Integrasi',
    summary:
      'Pantau kepatuhan SLA berbasis jam operasional dan hari libur, pisahkan kecepatan respon AI Bot dari agen manusia, evaluasi Agent Scorecard real-time, analisa funnel CTWA ke order Commerce/SYSPRO, serta ekspor laporan besar dengan aman (CSV, Excel multi-sheet, PDF).',
    highlights: [
      { label: 'Default Target FRT', value: '≤ 15 Menit', note: 'ART ≤ 10 mnt • Selesai ≤ 4 jam' },
      { label: 'Mode Jam Kerja', value: 'Otomatis Jeda', note: 'Malam & hari libur tidak dihitung' },
      { label: 'Export Anti-OOM', value: 'CSV / XLSX / PDF', note: 'Streaming & worker latar belakang' },
      { label: 'Hak Akses (RBAC)', value: 'Admin / SPV / Agen', note: 'Otomatis sesuai peran login' },
    ],
    steps: [
      'Gunakan bar filter di atas untuk memilih rentang tanggal (7, 30, 90 hari terakhir, atau Kustom), saring Nomor WhatsApp, dan pilih Tim Supervisor (khusus Pemilik/Admin).',
      'Pada tab Ringkasan & SLA, periksa 4 KPI utama beserta panah perbandingan vs periode sebelumnya: Respon Pertama Agen (FRT), Kepatuhan SLA, Volume Pesan, dan Omzet/Deal Menang (atau CSAT pribadi untuk akun Agen).',
      'Klik tombol Jam Kerja & SLA (khusus Pemilik/Admin) untuk mengatur mode perhitungan (Ikuti Jam Kerja atau 24/7), zona waktu (WIB/WITA/WIT), jadwal Senin–Minggu (tersedia preset Kantor, Toko/Retail, dan 7 Hari), target FRT/ART/Resolution, serta daftar Hari Libur (+ preset Libur Nasional 2026).',
      'Buka tab Agent Scorecard untuk melihat status Online/Offline real-time, tiket Ditangani / Selesai / Aktif, Rasio Resolusi, FRT & ART jam kerja, Waktu Selesai, Pelanggaran SLA, dan skor CSAT. Gunakan pencarian nama atau filter Online/Offline.',
      'Klik tombol Detail pada baris agen untuk membuka panel samping berisi daftar tiket yang melanggar SLA (lengkap dengan tombol Buka Chat langsung ke Inbox) serta ulasan komentar CSAT pelanggan.',
      'Buka tab Analisa Bisnis & Funnel (khusus Pemilik/Admin & Supervisor) untuk memantau funnel Iklan CTWA → Percakapan → Order Commerce & SYSPRO ERP, Performa Broadcast (Delivery Rate, CTA CTR, Reply Rate), dan Performa Per Nomor WA.',
      'Klik Export Laporan untuk membuka Pusat Export: pilih Unduh Cepat (CSV Streaming) atau proses latar belakang untuk Excel (.xlsx multi-sheet), PDF Ringkas, maupun CSV besar, lalu unduh hasilnya dari daftar Riwayat Export (tersedia 24 jam).',
    ],
    sections: [
      {
        title: 'Mengenal Metrik SLA & Pemisahan Bot vs Agen Manusia',
        description:
          'Sistem memisahkan kecepatan respon otomatis AI Bot dari waktu respon agen manusia agar performa tim CS tercatat adil dan akurat.',
        table: {
          headers: ['Metrik', 'Arti Bahasa Mudah', 'Aturan Hitung'],
          rows: [
            ['Human FRT', 'Kecepatan balasan pertama agen manusia setelah chat masuk atau dialihkan dari bot', 'Jam kerja efektif (menit)'],
            ['Bot FRT', 'Kecepatan balasan pertama AI Bot menyambut pelanggan', 'Waktu nyata 24/7 (detik)'],
            ['ART (Respon Lanjutan)', 'Rata-rata waktu agen membalas pesan lanjutan pelanggan selama chat berlangsung', 'Jam kerja efektif (menit)'],
            ['Waktu Penyelesaian', 'Durasi sejak chat dibuka/dialihkan hingga tiket ditandai Resolve (Selesai)', 'Jam kerja efektif (menit/jam)'],
            ['AI Deflection Rate', 'Persentase tiket selesai yang dituntaskan AI Bot tanpa perlu campur tangan admin', 'Tiket bot selesai / total selesai'],
            ['SLA Breach Rate', 'Persentase percakapan yang respon pertamanya melebihi target FRT', 'Target default ≤ 15 menit kerja'],
            ['CSAT Score', 'Nilai kepuasan pelanggan terhadap penanganan tiket (skala bintang 1–5)', 'Rata-rata rating & jumlah ulasan'],
          ],
        },
      },
      {
        title: 'Hak Akses Laporan Berdasarkan Peran (RBAC)',
        table: {
          headers: ['Peran Akun', 'Data yang Ditampilkan', 'Ubah Jam Kerja & SLA'],
          rows: [
            ['Pemilik / Admin', 'Seluruh tim, semua nomor WA, Agent Scorecard lengkap, dan Analisa Bisnis (CTWA, Commerce, SYSPRO, Broadcast)', 'Ya (tersedia tombol Jam Kerja & SLA)'],
            ['Supervisor', 'Laporan & Agent Scorecard timnya sendiri (beserta dirinya), plus ringkasan funnel & channel', 'Tidak (hanya lihat)'],
            ['Agen CS', 'Hanya Scorecard, SLA, CSAT, dan tiket breach pribadinya. Data omzet & agen lain disembunyikan', 'Tidak'],
          ],
        },
      },
      {
        title: 'Memilih Metode Export Laporan',
        table: {
          headers: ['Metode Export', 'Format', 'Kapan Sebaiknya Dipakai'],
          rows: [
            ['Unduh Cepat (Streaming)', 'CSV (UTF-8 BOM)', 'Unduh instan langsung ke Excel tanpa menunggu antrean'],
            ['Export Latar Belakang', 'Excel (.xlsx) Multi-Sheet', 'Laporan lengkap berisi sheet Ringkasan & SLA, Agent Scorecard, Tren Harian, Funnel & Broadcast, serta Performa Channel'],
            ['Export Latar Belakang', 'PDF Ringkas Eksekutif', 'Dokumen siap cetak/presentasi untuk rapat manajemen (ringan & cepat)'],
            ['Export Latar Belakang', 'CSV Besar', 'Ekspor daftar Detail Tiket SLA dalam jumlah sangat banyak agar aplikasi tetap ringan'],
          ],
        },
      },
    ],
    dos: [
      'Gunakan mode Ikuti Jam Kerja (default) dan tambahkan tanggal hari libur nasional agar agen tidak dinilai terlambat akibat chat malam atau libur.',
      'Manfaatkan tombol Detail pada Agent Scorecard saat evaluasi mingguan untuk langsung meninjau tiket yang melewati batas SLA.',
      'Gunakan Export Latar Belakang (Excel/PDF) ketika menarik data 90 hari atau laporan bulanan berskala besar.',
    ],
    donts: [
      'Jangan menilai kinerja agen hanya dari jumlah tiket tanpa melihat FRT jam kerja, rasio resolusi, pelanggaran SLA, dan skor CSAT.',
      'Jangan mengaktifkan mode 24/7 jika tim CS Anda hanya bertugas pada jam kantor reguler.',
    ],
    troubleshooting: [
      {
        issue: 'Chat masuk pukul 23:00 WIB dan dibalas 08:05 WIB, mengapa tercatat 5 menit?',
        cause: 'Mode Jam Kerja aktif (misal buka pukul 08:00 WIB) sehingga jeda malam hari otomatis tidak dihitung.',
        fix: 'Ini adalah perilaku yang benar agar SLA tim CS adil. Jika operasional Anda memang 24 jam, ubah mode ke 24/7 di tombol Jam Kerja & SLA.',
      },
      {
        issue: 'Tab Analisa Bisnis & Funnel tidak muncul di layar saya',
        cause: 'Akun Anda menggunakan peran Agen CS yang dibatasi hanya pada scorecard pribadi.',
        fix: 'Hubungi Admin atau Pemilik workspace jika peran Anda seharusnya Supervisor atau Admin.',
      },
      {
        issue: 'Data terbaru dari Inbox belum langsung terlihat saat membuka /reports',
        cause: 'Laporan disimpan sementara di cache cepat (maksimal 3 menit) agar dashboard terbuka instan tanpa membebani Inbox.',
        fix: 'Klik tombol Segarkan di kanan bar filter untuk memuat data terbaru (dibatasi jeda 15 detik antar penyegaran).',
      },
      {
        issue: 'File hasil export latar belakang tidak bisa diunduh lagi',
        cause: 'File export sementara dibersihkan otomatis setelah 24 jam untuk menjaga ruang penyimpanan server.',
        fix: 'Klik kembali tombol Buat File di Pusat Export Laporan untuk membuat file unduhan baru.',
      },
    ],
    tips: [
      'Setelah Admin mengubah jadwal jam kerja atau hari libur, sistem otomatis menghitung ulang metrik SLA percakapan 90 hari terakhir di latar belakang.',
      'Panduan teknis lengkap (migrasi 0035, composite index, BullMQ worker, dan referensi API) tersedia di docs/REPORTS_SLA_MANUAL.md.',
    ],
    actionLink: { label: 'Buka Analisa Bisnis & SLA', href: '/reports' },
  },
  {
    id: 'commerce',
    route: '/commerce',
    title: 'Commerce (Katalog & Pesanan)',
    category: 'CRM & Integrasi',
    summary:
      'Kelola katalog produk, stok barang, dan catatan pesanan pelanggan yang otomatis terhubung ke Poin Loyalty.',
    steps: [
      'Klik + Tambah Produk pada tab Katalog Produk untuk mendaftarkan barang beserta harga dan stok.',
      'Klik + Buat Pesanan untuk mencatat transaksi pelanggan; stok produk akan otomatis berkurang.',
      'Saat pesanan ditandai Lunas, pelanggan otomatis mendapatkan Poin Loyalty (1 poin per Rp 10.000).',
    ],
  },
  {
    id: 'loyalty',
    route: '/loyalty',
    title: 'Loyalty (Poin, Tier & Reward)',
    category: 'CRM & Integrasi',
    summary:
      'Kelola poin pelanggan, tier member otomatis (Silver, Gold, Platinum), dan katalog hadiah/voucher.',
    steps: [
      'Klik + Tambah Hadiah / Voucher untuk membuat reward yang bisa ditukar pelanggan.',
      'Tier member otomatis naik sesuai jumlah poin: Silver (< 500), Gold (500–1.999), Platinum (>= 2.000).',
      'Pelanggan bisa mengetik "cek poin" di WhatsApp untuk melihat saldo poin & daftar hadiah secara otomatis.',
    ],
  },
  {
    id: 'contacts',
    route: '/contacts',
    title: 'Buku Kontak & Sales Pipeline',
    category: 'CRM & Integrasi',
    summary:
      'Kelola database pelanggan, sinkronisasi kontak dari WA, import Excel/CSV, segmentasi tag, serta papan Kanban Sales Pipeline.',
    steps: [
      'Gunakan tab Kontak & Grup untuk mencari pelanggan, membuat grup/tag, atau Import Excel/CSV.',
      'Klik Tarik Kontak dari WA untuk menyinkronkan kontak dari perangkat WhatsApp yang terhubung.',
      'Pindah ke tab Pipeline Sales untuk memantau prospek dari tahap Baru, Kualifikasi, Penawaran, hingga Menang/Kalah.',
    ],
  },
  {
    id: 'bots',
    route: '/bots',
    title: 'Otak AI (Bot Studio)',
    category: 'AI & Otomatisasi',
    summary:
      'Buat dan atur asisten AI (Sales, Marketing, CS, atau kustom), unggah katalog PDF/TXT, hubungkan Database/API produk live, dan atur Galeri media.',
    steps: [
      'Klik + Buat Bot Baru untuk membuka wizard pembuatan bot (atur Nama, Persona/Gaya Bahasa, Nomor WA terhubung, dan Status Aktif).',
      'Klik Isi Otak / Edit pada kartu bot untuk mengunggah dokumen PDF/TXT (katalog harga, SOP) — tunggu hingga status Siap Digunakan.',
      'Pada tab Koneksi Data Live, hubungkan bot ke database PostgreSQL/MySQL/MariaDB atau REST API eksternal agar bot bisa mengecek stok, harga, atau status pengiriman secara real-time.',
      'Gunakan tab Galeri Media untuk mengunggah brosur/gambar produk yang bisa dikirim bot secara otomatis saat pelanggan meminta gambar.',
      'Gunakan kotak Simulasi Tes Bot untuk mencoba jawaban bot sebelum aktif ke pelanggan.',
    ],
  },
  {
    id: 'integrations',
    route: '/integrations',
    title: 'Integrasi ERP / POS & Alat Uji Nota PDF / Gambar',
    category: 'CRM & Integrasi',
    summary:
      'Hubungkan aplikasi kasir (POS), ERP, atau website Anda untuk mengirim nota PDF, gambar struk/produk, invoice, dan OTP secara instan melalui Evolution API / Baileys maupun Cloud API di antrean prioritas tinggi.',
    highlights: [
      { label: 'Nota PDF POS', value: 'Didukung Penuh', note: 'Via pdfBase64 atau pdfUrl' },
      { label: 'Batas Payload', value: 'Hingga 15 MB', note: 'Aman untuk file PDF/gambar ~10 MB' },
      { label: 'Anti-Corrupt', value: 'Auto Strip Prefix', note: 'Base64 murni untuk Evolution API' },
      { label: 'Alat Uji Kirim', value: '3 Mode + Live', note: 'Nota PDF, Gambar, Pesan/File' },
    ],
    steps: [
      'Pilih nomor WhatsApp pengirim pada bar Kunci Koneksi POS / ERP (perhatikan status Terhubung dan tipe engine Evolution / Baileys atau Cloud API).',
      'Salin X-Number-Key atau klik Salin Header untuk dipasang pada aplikasi kasir POS/ERP Anda.',
      'Buka tab Simulator Uji Kirim untuk menguji pengiriman langsung via Evolution API tanpa menulis kode.',
      'Pilih salah satu dari 3 mode: Nota PDF (POS) untuk menguji kirim invoice PDF, Gambar untuk menguji foto PNG/JPG/WebP, atau Pesan / File untuk teks bebas dan dokumen.',
      'Pilih sumber lampiran: Upload File (maks 8 MB, otomatis dikonversi ke Base64 murni) atau URL Publik. Pada mode Nota PDF (POS), Anda juga bisa klik Pakai Contoh Nota PDF untuk membuat struk uji coba otomatis dalam 1 klik.',
      'Klik tombol Uji Kirim, lalu pantau panel Hasil Uji Kirim Terakhir — status diperbarui otomatis dari Dalam Antrean menjadi Terkirim (+ WA Message ID) atau Gagal beserta alasannya.',
      'Lihat riwayat lengkap atau gunakan tombol Kirim Ulang pada tab Log Pengiriman API.',
    ],
    sections: [
      {
        title: 'Endpoint & Mode Pengiriman Nota POS / Media',
        table: {
          headers: ['Endpoint / Mode', 'Format Lampiran', 'Keterangan'],
          rows: [
            ['POST /api/v1/external/send-invoice', 'pdfBase64 atau pdfUrl', 'Khusus pengiriman Nota/Invoice PDF POS (otomatis mimeType application/pdf)'],
            ['POST /api/v1/external/send-message', 'mediaBase64 atau mediaUrl', 'Kirim teks, gambar (PNG/JPG/WebP), video, audio, atau dokumen PDF'],
            ['Header Idempotency-Key', 'Contoh: INV-2026-001', 'Wajib dikirim dari POS agar nota tidak terkirim ganda saat kasir retry'],
          ],
        },
      },
      {
        title: 'Upload Base64 vs URL Publik',
        table: {
          headers: ['Metode', 'Kelebihan', 'Catatan'],
          rows: [
            ['Base64 (pdfBase64 / mediaBase64)', 'Tidak perlu hosting file publik; aman untuk nota internal kasir', 'Prefix data:...;base64, otomatis dibersihkan; file log tidak menyimpan isi Base64 mentah (hemat DB)'],
            ['URL Publik (pdfUrl / mediaUrl)', 'Payload API sangat ringan dan mendukung fitur Kirim Ulang otomatis dari Log', 'Pastikan URL bisa diakses publik tanpa halaman login'],
          ],
        },
      },
    ],
    dos: [
      'Selalu sertakan header Idempotency-Key unik (misal nomor nota/transaksi POS) untuk mencegah pengiriman ganda.',
      'Gunakan tombol Pakai Contoh Nota PDF di Simulator Uji Kirim setiap kali mengganti atau menyambungkan ulang nomor WhatsApp kasir.',
    ],
    donts: [
      'Jangan mengirim file lebih dari 10 MB melalui Base64 karena akan memperlambat waktu kirim WhatsApp.',
      'Jangan memakai URL PDF yang berada di balik halaman login/intranet lokal yang tidak dapat dijangkau server Evolution API.',
    ],
    troubleshooting: [
      {
        issue: 'File PDF yang diterima di WhatsApp tidak bisa dibuka / korup',
        cause: 'Biasanya karena aplikasi pengirim menyertakan prefix data URI mentah atau salah mimeType.',
        fix: 'Sistem kini otomatis membersihkan prefix data:...;base64, dan mendeteksi mimeType dari ekstensi .pdf. Pastikan aplikasi POS mengirim konten PDF asli yang valid.',
      },
      {
        issue: 'Gagal kirim dengan pesan payload terlalu besar (HTTP 413)',
        cause: 'Ukuran JSON Base64 melebihi batas server.',
        fix: 'Batas server kini sudah dinaikkan ke 15 MB (~10 MB file asli). Jika file lebih besar, kompres PDF atau gunakan metode pdfUrl.',
      },
      {
        issue: 'Status uji kirim tertahan di Dalam Antrean atau menjadi Gagal',
        cause: 'Nomor WhatsApp pengirim sedang Terputus (Offline) atau worker belum aktif.',
        fix: 'Periksa status nomor pada menu Nomor WhatsApp (/channels), lakukan Scan QR ulang bila perlu, lalu uji kembali.',
      },
    ],
    tips: [
      'Semua pengiriman POS/ERP melewati antrean prioritas tinggi (external-transactional) sehingga tidak ikut mengantre di belakang Broadcast massal.',
      'Dokumentasi teknis lengkap tersedia di docs/WA_FLOWS_AND_POS_MEDIA_MANUAL.md.',
    ],
    actionLink: { label: 'Buka Alat Uji & Integrasi', href: '/integrations?tab=tester' },
  },
  {
    id: 'settings',
    route: '/settings',
    title: 'Pengaturan & API Key AI',
    category: 'CRM & Integrasi',
    summary:
      'Atur Zona Waktu perusahaan, Jam Kerja & Jam Istirahat follow-up AI, serta kelola kunci Gemini API secara dinamis.',
    steps: [
      'Pilih Zona Waktu utama (misal WIB GMT+07:00) dan atur Jam Kerja Aktif Bot (misal 08:00 - 20:00) agar bot tidak mengirim follow-up di jam istirahat malam.',
      'Kelola kredensial Gemini API Key di bagian Konfigurasi AI (bisa diganti, diuji, atau dinonaktifkan tanpa mengubah file server).',
    ],
  },
  {
    id: 'users',
    route: '/users',
    title: 'Manajemen User & Tim',
    category: 'CRM & Integrasi',
    summary:
      'Tambah anggota tim Admin atau Agen CS untuk mengelola Live Chat dan kampanye.',
    steps: [
      'Klik + Tambah User untuk membuat akun login baru bagi staf admin atau customer service.',
      'Atur peran (Admin atau Agen) dan status aktif akun.',
    ],
  },
  {
    id: 'super-admin',
    route: '/super-admin',
    title: '1. Ringkasan, Peran & Orientasi Super Admin',
    category: 'Super Admin',
    roleScope: 'super_admin',
    summary:
      'Control Plane lintas tenant untuk mengelola seluruh workspace, paket SaaS, koneksi WhatsApp, 7 antrean BullMQ, integrasi ERP, kuota AI, serta keamanan sesi tanpa melanggar privasi data pelanggan tenant.',
    highlights: [
      { label: 'Struktur Konsol', value: '8 Tab / 9 Modul', note: 'ERP & AI Hub memuat 2 sub-view' },
      { label: 'API Control Plane', value: '24 Endpoint', note: 'Prefix /api/v1/super-admin/*' },
      { label: 'Antrean BullMQ', value: '7 Queue Aktif', note: 'Isolasi anti-noisy neighbor' },
      { label: 'Cek Infrastruktur', value: '4 Layanan', note: 'PostgreSQL, Redis, Evolution, MinIO' },
    ],
    steps: [
      'Buka menu Super Admin (/super-admin). Pastikan Anda masuk dengan akun ber-role super_admin; token hasil Support Impersonation otomatis diblokir di rute ini.',
      'Periksa kartu ringkasan atas: Total Perusahaan (aktif/total), Koneksi WA (online/total), Total User Global, Total Kontak, serta status UP/DOWN infrastruktur inti.',
      'Lakukan pengecekan pagi pada tab Queue & Health untuk memastikan PostgreSQL, Redis, Evolution API, dan MinIO berstatus UP serta tidak ada penumpukan Failed Jobs.',
      'Buka tab ERP & AI Hub untuk memantau kesehatan konektor ERP, Error Rate External API 24 jam terakhir, dan tenant yang kuota token AI-nya hampir habis (>= 80%).',
      'Gunakan tab Audit Log setiap kali selesai melakukan perubahan kuota, suspend tenant, toggle feature flag, force logout, atau impersonasi untuk memastikan jejaknya tercatat.',
    ],
    sections: [
      {
        title: 'Perbedaan Super Admin vs Tenant Admin',
        description:
          'Super Admin hanya mengelola metadata operasional lintas workspace, bukan isi percakapan pelanggan atau transaksi bisnis tenant.',
        table: {
          headers: ['Aspek', 'Super Admin (super_admin)', 'Tenant Admin (owner / admin)'],
          rows: [
            ['Cakupan Data', 'Lintas seluruh tenant (metadata operasional)', 'Terisolasi 1 tenant via PostgreSQL RLS'],
            ['Workspace & Paket', 'Buat tenant, suspend/aktifkan, ubah kuota, paket & feature flags', 'Atur profil perusahaan sendiri, jam kerja & tim'],
            ['Keamanan & Sesi', 'Force Logout user/tenant & Support Impersonation beraudit', 'Kelola user & role di dalam tenant sendiri'],
            ['Operasional Infra', 'Monitor DB/Redis/Evolution/MinIO, 7 antrean BullMQ & sync WA', 'Kelola nomor WA milik tenant sendiri'],
            ['ERP & AI Governance', 'Pantau health ERP, error rate API, token AI & kill-switch Advisor', 'Isi kredensial ERP/POS, BYOK Gemini & Bot Studio'],
            ['Batasan Privasi', 'Tanpa isi chat, raw number_key, password, API key & payload nota', 'Akses penuh data percakapan & transaksi tenant sendiri'],
          ],
        },
      },
      {
        title: 'Peta Cepat 8 Tab Utama (9 Modul)',
        table: {
          headers: ['Tab', 'Komponen', 'Kegunaan Utama'],
          rows: [
            ['Tenants', 'TenantsTab', 'Buat workspace & owner baru, edit nama/logo/kuota, Suspend/Aktifkan & Force Logout tenant'],
            ['Users', 'UsersTab', 'Kelola user lintas tenant, ubah role, edit/reset password, hapus, Force Logout & Impersonation'],
            ['Plans', 'PlansTab', 'Kelola master paket SaaS (starter, business, enterprise) & kuota default'],
            ['Channels', 'ChannelsTab', 'Monitor semua nomor WA lintas tenant dengan number_key disamarkan'],
            ['Feature Flags', 'FeatureFlagsTab', 'Nyalakan/matikan modul per tenant tanpa deploy ulang + tambah custom flag snake_case'],
            ['Audit Log', 'AuditLogsTab', 'Riwayat append-only hingga 500 aksi mutasi terbaru beserta actor, IP & metadata'],
            ['Queue & Health', 'QueueHealthTab', 'Status 4 infra, 7 antrean BullMQ (Pause/Resume), Failed Jobs (Retry/Hapus) & Sync WA'],
            ['ERP & AI Hub', 'ErpAiHubTab', '2 sub-view: ERP & External API + AI Governance & Kuota (token Redis, BYOK & kill-switch)'],
          ],
        },
      },
    ],
    tips: [
      'Gunakan tombol F1 di halaman /super-admin kapan saja untuk membuka ringkasan bantuan cepat.',
      'Panduan lengkap versi dokumen tersedia di repositori pada file docs/SUPER_ADMIN_MANUAL.md.',
      'Pastikan selalu mengecek perubahan di Light Mode maupun Dark Mode saat melakukan pembaruan UI.',
    ],
    actionLink: { label: 'Buka Konsol Super Admin', href: '/super-admin' },
  },
  {
    id: 'super-admin-tabs',
    route: '/super-admin',
    title: '2. Panduan Lengkap 8 Tab & Cara Penggunaan',
    category: 'Super Admin',
    roleScope: 'super_admin',
    summary:
      'Langkah operasional detail untuk setiap tab di konsol Super Admin: Tenants, Users, Plans, Channels, Feature Flags, Audit Log, Queue & Health, serta ERP & AI Hub.',
    steps: [
      'Tenants: Klik + Tambah Perusahaan untuk provisioning workspace + owner + paket awal. Klik Edit untuk mengubah nama, logo (kolom tenants.logo_url), dan batas kuota (maxChannels, dailyBroadcastLimit, monthlyAiTokens, monthlyExternalApiCalls). Gunakan Suspend/Aktifkan untuk membekukan sementara, atau ikon Force Logout untuk mengeluarkan semua user non-super_admin.',
      'Users: Tambah user ke tenant tertentu lewat + Tambah User ke Tenant, ubah role langsung lewat dropdown (super_admin, owner, admin, supervisor, agent), atau klik ikon Pensil untuk edit profil, pindah tenant, isi kode sales ERP/briefing role & reset password. Ikon UserCheck membuka Support Impersonation (khusus akun aktif non-super_admin), ikon LogOut menjalankan Force Logout user, dan ikon Trash melakukan soft-delete.',
      'Plans: Tambah/edit katalog paket SaaS dan kuota bawaan. Paket yang masih dipakai minimal 1 tenant (tenants.plan_code) otomatis ditolak saat dihapus—pindahkan tenant terkait ke paket lain terlebih dahulu.',
      'Channels: Tinjau seluruh nomor WhatsApp & Omnichannel lintas tenant (status open/offline, engine type, instance name, dan number_key yang disamarkan). Untuk memicu sinkronisasi status aktif ke Evolution API, buka tab Queue & Health.',
      'Feature Flags: Aktifkan atau matikan fitur per workspace secara instan tanpa deploy ulang. Gunakan input flag_baru_snake_case (huruf kecil, angka, underscore, 2–49 karakter) bila ada modul eksperimental baru. Setiap perubahan langsung tersimpan ke tenants.feature_flags dan tercatat di Audit Log.',
      'Audit Log: Tinjau riwayat perubahan penting (aktor, waktu, jenis aksi, target tenant/ID, alamat IP, dan metadata ringkas) hingga 500 entri terbaru. Klik Muat Ulang setelah menjalankan operasi sensitif.',
      'Queue & Health: Pantau PostgreSQL, Redis, Evolution API, MinIO, dan 7 antrean BullMQ. Gunakan Pause/Resume untuk menahan antrean bermasalah, klik alasan error pada Failed Jobs untuk membaca metadata teknis, lalu pilih Retry (reset percobaan) atau Hapus (konfirmasi 2 klik). Gunakan tombol Sync Status / Sinkronkan Semua pada tabel channel di bawahnya.',
      'ERP & AI Hub: Pilih sub-view ERP & External API untuk memantau konektor ERP (origin saja, tanpa kredensial DB/API key), traffic & Error Rate 24 jam/7 hari, serta log error tanpa payload transaksi. Pindah ke AI Governance & Kuota untuk melihat token Redis bulanan, status BYOK vs Platform, aktivitas 7 hari, kill-switch AI Advisor, dan tombol Atur Cap.',
    ],
    sections: [
      {
        title: 'Preset Feature Flags Bawaan',
        table: {
          headers: ['Key Flag', 'Modul', 'Fungsi'],
          rows: [
            ['partner_offer', 'Partner Offer Intelligence', 'Rekomendasi restock, cross-sell, win-back & hold aging berbasis aturan'],
            ['ai_strategist', 'AI Strategist & Briefing', 'Analisa malam hari, morning WA briefing & arahan taktis bot'],
            ['erp_syspro', 'Integrasi SYSPRO ERP', 'Sinkronisasi inkremental partner, stok/pricelist, SO & aging piutang'],
            ['wa_flows', 'Cloud API CTA & Flows', 'Pesan interaktif tombol CTA, list & carousel via WhatsApp resmi'],
            ['external_api', 'External ERP/POS API', 'Pengiriman nota/invoice keluar menggunakan Number Key (nk_...)'],
            ['human_handover', 'Human Handover Live Chat', 'Eskalasi otomatis percakapan AI ke agen manusia secara real-time'],
          ],
        },
      },
      {
        title: 'Daftar 7 Antrean BullMQ & Perannya',
        description:
          'Seluruh antrean menggunakan Redis DB REDIS_BULLMQ_DB. Konstanta QUEUE_OUTBOUND_TRANSACTIONAL merupakan alias dari external-transactional sehingga tidak didaftarkan dua kali.',
        table: {
          headers: ['Nama Antrean', 'Kelompok', 'Fungsi & Catatan Operasional'],
          rows: [
            ['inbound-realtime', 'Real-time', 'Webhook pesan masuk & respons bot AI (prioritas tertinggi — hindari pause lama)'],
            ['external-transactional', 'Outbound', 'Nota/invoice ERP & POS (prioritas tinggi agar tidak tertahan broadcast)'],
            ['outbound-broadcast', 'Outbound', 'Kampanye blast massal (paling aman di-Pause pertama kali saat terjadi lonjakan error)'],
            ['ai-advisor', 'AI Advisor', 'Analisis AI Strategist on-demand'],
            ['ai-advisor-nightly', 'AI Advisor', 'Analisis terjadwal malam hari'],
            ['ai-briefing-dispatcher', 'AI Advisor', 'Pengiriman morning WA briefing harian'],
            ['partner-offer-sync', 'Sync', 'Sinkronisasi rekomendasi penawaran partner'],
          ],
        },
      },
      {
        title: 'Sumber Data AI Governance & Kuota',
        items: [
          'Kunci Redis token bulanan: ai_tokens:<tenantId>:<YYYY-MM> (total kuota) dan ai_advisor_tokens:<tenantId>:<YYYY-MM> (khusus AI Advisor).',
          'Badge BYOK Tenant / BYOK Bot menandakan tenant memakai API key sendiri (terenkripsi); badge Platform menandakan memakai kuota platform (default 500.000 token/bulan bila tidak diubah di quotas.monthlyAiTokens).',
          'Aktivitas 7 hari merangkum rekomendasi AI (total & pending), briefing WA (terkirim vs gagal), directive pending, dan partner offer.',
          'Kosongkan input pada modal Atur Cap bila ingin batas AI Advisor kembali mengikuti kuota bulanan tenant.',
        ],
      },
    ],
    tips: [
      'Tombol Sync Status pada Queue & Health otomatis melewati channel bertipe cloud_api / meta_cloud (ditandai skipped_non_evolution).',
      'Avatar logo pada TenantsTab membaca tenants.logo_url lebih dulu, lalu mundur otomatis ke quotas.logoUrl bagi tenant lama.',
    ],
    actionLink: { label: 'Buka Konsol Super Admin', href: '/super-admin' },
  },
  {
    id: 'super-admin-security',
    route: '/super-admin',
    title: '3. Fitur Keamanan, Privasi, Force Logout & Impersonation',
    category: 'Super Admin',
    roleScope: 'super_admin',
    summary:
      'Ringkasan lapisan perlindungan yang terpasang pada backoffice Super Admin: SECURITY DEFINER, Privacy by Design, audit append-only, token versioning untuk Force Logout, dan Support Impersonation berbasis tiket.',
    steps: [
      'Seluruh endpoint /api/v1/super-admin/* dilindungi oleh JwtAuthGuard + RolesGuard + @Roles("super_admin"). Role owner/admin tenant otomatis ditolak.',
      'Semua operasi database lintas tenant wajib melalui fungsi PostgreSQL SECURITY DEFINER (SET search_path = public), dengan izin EXECUTE dicabut dari PUBLIC dan diberikan hanya ke role crm_app.',
      'Untuk mencabut sesi yang dicurigai bocor, jalankan Force Logout (per user di tab Users atau massal non-super_admin di tab Tenants). Sistem menaikkan users.token_version dan memperbarui cache Redis auth:tv:<userId>.',
      'Untuk membantu troubleshooting klien tanpa meminta password, gunakan Support Impersonation dari tab Users. Wajib isi alasan/nomor tiket (min. 5 karakter) dan pilih durasi 10–30 menit (disarankan 15 menit).',
      'Selama mode impersonasi, banner amber wajib tampil di atas layar bersama sisa waktu. Token impersonasi ditolak di /super-admin/* maupun endpoint refresh token.',
      'Klik Kembali ke Super Admin di banner (atau tunggu hingga token habis dan menerima HTTP 401) agar sesi Super Admin asli yang disimpan di sessionStorage tab tersebut dipulihkan otomatis.',
    ],
    securityNotes: [
      'Masking Kredensial & Rahasia: number_key selalu disamarkan (left(6) + •••• + right(4)); encrypted_api_key ERP dan password_hash tidak pernah dikirim ke UI.',
      'Sanitasi Payload Operasional: URL ERP dipotong hanya sampai origin (tanpa path/query/credential). Log error External API tidak menyertakan request_payload atau response_payload. Payload Failed Jobs disaring lewat allowlist metadata teknis (ID tenant/channel/kampanye, tanggal, purpose).',
      'Audit Log Append-Only: Role crm_app hanya diberi izin SELECT dan INSERT pada tabel super_admin_audit_logs (tanpa UPDATE/DELETE).',
      'Invalidasi Sesi Multi-Jalur: Klaim tv (token_version) diverifikasi di JwtAuthGuard (REST API), auth.service.ts refresh() (mencegah cetak access token baru dari refresh token lama), dan handshake ulang WebSocket namespace /inbox.',
      'Proteksi Anti-Impersonation Berantai: Tidak diizinkan melakukan impersonasi ke sesama super_admin, akun nonaktif/terhapus, atau tenant yang sedang disuspend.',
      'Proteksi Hapus Paket: DELETE /plans/:id ditolak otomatis oleh super_admin_count_tenants_by_plan() apabila masih ada tenant aktif yang memakai paket tersebut.',
    ],
    sections: [
      {
        title: 'Event Audit Log yang Dicatat Otomatis',
        table: {
          headers: ['Kelompok', 'Nama Action di super_admin_audit_logs'],
          rows: [
            ['Tenants', 'tenant.create, tenant.update, tenant.flags.update, tenant.ai_advisor.update, tenant.force_logout'],
            ['Users', 'user.create, user.update, user.delete, user.force_logout, user.impersonate'],
            ['Plans', 'plan.create, plan.update, plan.delete'],
            ['Queues', 'queue.pause, queue.resume, queue.job.retry, queue.job.remove'],
            ['Channels', 'channel.sync, channel.sync_all'],
          ],
        },
      },
      {
        title: 'Checklist Hardening Produksi (Wajib Sebelum Go-Live Publik)',
        items: [
          'Ganti seluruh secret placeholder dev (JWT_SECRET, APP_ENCRYPTION_KEY, password PostgreSQL, MinIO & Evolution API) — hapus fallback secret hardcoded di produksi.',
          'Aktifkan requirepass pada Redis produksi, sesuaikan CACHE_REDIS_URI milik evolution-api, dan isi env REDIS_PASSWORD (dukungan di RedisService & koneksi BullMQ sudah tersedia).',
          'Batasi cors: { origin: "*" } pada inbox.gateway.ts ke domain frontend resmi.',
          'Catat bahwa pemutusan koneksi WebSocket aktif saat Force Logout saat ini terjadi ketika klien reconnect/memuat ulang; untuk pemutusan instan di tengah sesi aktif, tambahkan room user:<id> atau sinyal pub/sub Redis.',
        ],
      },
    ],
    tips: [
      'Pastikan migrasi 0026_user_token_version_impersonation.sql, patch auth.service.ts (refresh), dan inbox.gateway.ts sudah diuji end-to-end dan di-commit sebelum dipakai di lingkungan produksi.',
      'Sesi asli Super Admin selama impersonasi hanya disimpan di sessionStorage tab aktif—tutup tab tersebut bila selesai memakai perangkat bersama.',
    ],
  },
  {
    id: 'super-admin-sop',
    route: '/super-admin',
    title: '4. SOP Insiden, Do & Don\'t, API & Strategi AI',
    category: 'Super Admin',
    roleScope: 'super_admin',
    summary:
      'Prosedur standar untuk Super Admin baru saat menghadapi insiden, daftar tegas Do & Don\'t, strategi kuota token AI (Hybrid vs Reseller), referensi 24 endpoint API, riwayat migrasi 0018–0026, dan panduan troubleshooting.',
    steps: [
      'SOP Support Impersonation: (1) Pastikan ada nomor tiket/permintaan resmi dari owner/admin tenant. (2) Buka Users -> klik ikon UserCheck -> isi alasan/tiket (min. 5 karakter) -> pilih 15 menit. (3) Periksa banner kuning aktif. (4) Klik Kembali ke Super Admin setelah selesai & verifikasi event user.impersonate di Audit Log.',
      'SOP Force Logout: (1) Untuk 1 akun bocor, klik ikon LogOut di tab Users. (2) Untuk dugaan kebocoran 1 perusahaan, klik ikon LogOut di tab Tenants (akun super_admin dilewati). (3) Konfirmasi "Ya, Cabut Sesi", lalu minta pengguna terkait login ulang dan mengganti password.',
      'SOP Broadcast Macet / Channel Offline: (1) Buka Queue & Health -> klik Pause pada outbound-broadcast agar chat real-time & nota ERP tidak terganggu. (2) Klik Sinkronkan Semua pada Kesehatan Channel WhatsApp. (3) Buka detail alasan error di tabel Failed Jobs. (4) Setelah masalah teratasi (mis. QR di-scan ulang), klik Retry pada job yang layak lalu Resume antrean.',
      'SOP Lonjakan Token AI: (1) Buka ERP & AI Hub -> AI Governance & Kuota. (2) Cari tenant berstatus Low/Habis Kuota atau error briefing tinggi. (3) Matikan toggle AI Advisor sementara (kill-switch) atau turunkan Atur Cap bila ada aktivitas tidak wajar. (4) Verifikasi pencatatan tenant.ai_advisor.update di Audit Log.',
    ],
    dos: [
      'Selalu isi nomor tiket atau alasan jelas saat memakai Support Impersonation dan pilih durasi sesingkat mungkin (15 menit disarankan).',
      'Selalu periksa tab Audit Log setelah melakukan perubahan kuota, toggle flag, force logout, suspend tenant, atau retry massal.',
      'Gunakan Pause hanya pada antrean yang bermasalah (mis. outbound-broadcast) agar antrean prioritas inbound-realtime dan external-transactional tetap jalan.',
      'Jalankan Force Logout segera ketika ada laporan laptop hilang, kebocoran kredensial, atau staf tenant mengundurkan diri.',
      'Prioritaskan model Hybrid (kuota bulanan terbundel untuk Starter/Business + BYOK untuk Enterprise/volume tinggi) dibanding menjual token API mentah.',
      'Gunakan prefix migrasi mulai dari 0027_... untuk setiap perubahan skema database baru dan jalankan typecheck API + Web sebelum commit.',
      'Pantau kesehatan 4 infrastruktur (PostgreSQL, Redis, Evolution API, MinIO) secara berkala di Queue & Health.',
    ],
    donts: [
      'Jangan pernah meminta atau mencatat password asli milik Owner/Admin/Agen tenant untuk keperluan troubleshooting.',
      'Jangan mencoba impersonasi sesama super_admin atau membagikan raw number_key, JWT, maupun API key tenant lewat chat/tiket.',
      'Jangan menghapus atau mengubah file migrasi lama 0018_super_admin.sql karena tetap dibutuhkan saat membangun database kosong baru.',
      'Jangan menjalankan next build ketika server dev (pnpm dev:web) masih menyala agar cache .next tidak memicu error HTTP 500.',
      'Jangan mem-bypass RLS PostgreSQL melalui query langsung dari endpoint bisnis biasa—gunakan fungsi SECURITY DEFINER yang sudah di-REVOKE dari PUBLIC.',
      'Jangan langsung melakukan Pause pada antrean inbound-realtime atau external-transactional tanpa koordinasi darurat karena menghentikan chat pelanggan & nota ERP.',
      'Jangan mengklaim atau menjual fitur reseller token API mentah sebelum memiliki metering input/output/thinking/model, ledger kredit atomik, dan verifikasi ToS penyedia API.',
      'Jangan memakai window.alert(), window.confirm(), atau window.prompt() saat menambah UI baru; selalu gunakan useUiFeedback().',
    ],
    sections: [
      {
        title: 'Strategi Kuota Token AI: BYOK vs Managed Credits',
        items: [
          'Rekomendasi saat ini: gunakan model Hybrid (kuota bulanan terbundel di dalam paket Starter/Business, dan BYOK untuk Enterprise/pemakaian tinggi) agar margin tidak tergerus fluktuasi tarif model & kurs USD.',
          'Prasyarat sebelum menjual paket Top-Up / Add-On Kuota AI: (1) pisahkan pencatatan input token, output token, thinking token, cached input & nama model di Redis/DB, (2) buat tabel ledger kredit atomik (ai_credit_wallets & ai_credit_ledger) dengan idempotency key, (3) verifikasi ketentuan terbaru penyedia API terutama bila fitur Grounding with Google Search (enable_external_market_context) diaktifkan.',
        ],
      },
      {
        title: 'Referensi 24 Endpoint /api/v1/super-admin/*',
        table: {
          headers: ['Kelompok', 'Method & Path', 'Fungsi / Audit'],
          rows: [
            ['Overview', 'GET /overview', 'KPI global, infra, tenants, channels, users, plans'],
            ['Audit', 'GET /audit-logs?limit=100', 'Log audit terbaru (batas 1–500)'],
            ['Tenants', 'POST /tenants', 'Buat workspace & owner baru (tenant.create)'],
            ['Tenants', 'PATCH /tenants/:id', 'Edit nama, logo_url, plan_code, status & kuota (tenant.update)'],
            ['Tenants', 'PATCH /tenants/:id/flags', 'Merge JSONB feature_flags (tenant.flags.update)'],
            ['Tenants', 'PATCH /tenants/:id/ai-advisor', 'Kill-switch & cap AI Advisor (tenant.ai_advisor.update)'],
            ['Tenants', 'POST /tenants/:id/force-logout', 'Cabut sesi non-super_admin 1 tenant (tenant.force_logout)'],
            ['Users', 'POST /users', 'Tambah user lintas tenant (user.create)'],
            ['Users', 'PATCH /users/:id', 'Ubah role, status, profil, sales ERP & reset password (user.update)'],
            ['Users', 'DELETE /users/:id', 'Soft-delete user & invalidasi cache auth:tv (user.delete)'],
            ['Users', 'POST /users/:id/force-logout', 'Cabut seluruh sesi 1 user (user.force_logout)'],
            ['Users', 'POST /users/:id/impersonate', 'Terbitkan JWT impersonasi 5–30 menit (user.impersonate)'],
            ['Plans', 'POST /plans', 'Tambah master paket SaaS (plan.create)'],
            ['Plans', 'PATCH /plans/:id', 'Ubah paket & kuota default (plan.update)'],
            ['Plans', 'DELETE /plans/:id', 'Hapus paket jika tidak dipakai tenant (plan.delete)'],
            ['Queues', 'GET /queues', 'Status 7 antrean BullMQ, infra & failedJobs tersanitasi'],
            ['Queues', 'POST /queues/:name/pause', 'Jeda antrean (queue.pause)'],
            ['Queues', 'POST /queues/:name/resume', 'Lanjutkan antrean (queue.resume)'],
            ['Queues', 'POST /queues/:name/jobs/:jobId/retry', 'Retry failed job dengan reset percobaan (queue.job.retry)'],
            ['Queues', 'DELETE /queues/:name/jobs/:jobId', 'Hapus permanen failed job (queue.job.remove)'],
            ['Channels', 'POST /channels/sync-status', 'Sync semua instance Evolution batch 5 paralel (channel.sync_all)'],
            ['Channels', 'POST /channels/:id/sync-status', 'Sync 1 channel Evolution (channel.sync)'],
            ['ERP Hub', 'GET /erp-hub', 'Integrasi ERP (origin saja), traffic & error API 24j/7h'],
            ['AI Gov', 'GET /ai-governance', 'Metering Redis bulanan, status BYOK & aktivitas advisor 7h'],
          ],
        },
      },
      {
        title: 'Riwayat Migrasi Database Super Admin (Aturan Baru: mulai 0027_...)',
        table: {
          headers: ['File Migrasi', 'Ringkasan'],
          rows: [
            ['0018_super_admin.sql', 'Fungsi awal list_tenants, list_all_channels & update_tenant (jangan diubah/dihapus)'],
            ['0019_super_admin_masters.sql', 'Tabel platform_plans & fungsi CRUD user lintas tenant'],
            ['0020_super_admin_hardening.sql', 'Kolom plan_code/feature_flags/logo_url, super_admin_audit_logs, masking number_key & REVOKE PUBLIC'],
            ['0021_super_admin_definer_ops.sql', 'SECURITY DEFINER metadata tenant, merge flags, profil/soft-delete user & cek hapus paket'],
            ['0022_super_admin_overview_meta.sql', 'Drop & buat ulang super_admin_list_tenants() dengan plan_code, feature_flags & logo_url'],
            ['0023_super_admin_channel_sync.sql', 'super_admin_update_channel_status() untuk sinkronisasi Evolution API'],
            ['0024_super_admin_erp_ai_hub.sql', 'Fungsi read-only ERP, External API, AI Governance & kill-switch advisor'],
            ['0026_user_token_version_impersonation.sql', 'Kolom users.token_version + helper Force Logout, Impersonation & session state'],
          ],
        },
      },
    ],
    troubleshooting: [
      {
        issue: 'Cannot GET/POST /api/v1/super-admin/... (HTTP 404)',
        cause: 'Backend API port 3001 belum di-restart atau masih memuat build dist/ lama.',
        fix: 'Jalankan .\\start-dev.ps1 lalu uji ulang dengan curl.exe (respons HTTP 401 tanpa JWT berarti route sudah aktif).',
      },
      {
        issue: 'db:migrate gagal: cannot change return type of existing function',
        cause: 'Runner migrasi belum memakai tabel schema_migrations atau baseline 0018_super_admin.sql belum tercatat.',
        fix: 'Pastikan apps/api/src/database/migrate.ts sudah memakai schema_migrations dan 0018 tercatat di sana (jangan ubah isi file 0018).',
      },
      {
        issue: 'Error TS2345 saat memakai toast(..., "warning")',
        cause: 'Tipe ToastType di UiFeedback.tsx hanya menerima "info", "success", atau "error".',
        fix: 'Ganti varian toast menjadi "info", "success", atau "error" sesuai tingkat keparahan pesan.',
      },
      {
        issue: 'Tab ERP & AI Hub menampilkan angka token 0',
        cause: 'Tenant belum memanggil AI di bulan berjalan atau REDIS_BULLMQ_DB berbeda dengan worker.',
        fix: 'Pastikan REDIS_BULLMQ_DB sama di seluruh service dan cek kunci Redis ai_tokens:<tenantId>:<YYYY-MM>.',
      },
      {
        issue: 'Sync Status mengembalikan skipped_non_evolution',
        cause: 'Channel bertipe cloud_api atau meta_cloud (bukan instance Evolution/Baileys).',
        fix: 'Perilaku normal—sinkronisasi state Evolution hanya berlaku untuk perangkat Baileys/Evolution API.',
      },
      {
        issue: 'Halaman web error HTTP 500 di mode dev',
        cause: 'Cache .next tertimpa karena next build dijalankan saat pnpm dev:web masih aktif.',
        fix: 'Hentikan dev server sebelum build, atau gunakan typecheck selama development, lalu restart .\\start-dev.ps1.',
      },
    ],
    actionLink: { label: 'Buka Konsol Super Admin', href: '/super-admin' },
  },
];

export function findHelpTopicByRoute(pathname: string): HelpTopic {
  const exact = HELP_TOPICS.find((t) => t.route === pathname);
  if (exact) return exact;
  const prefix = HELP_TOPICS.find((t) => t.route !== '/' && pathname.startsWith(t.route));
  return prefix ?? HELP_TOPICS[0];
}
