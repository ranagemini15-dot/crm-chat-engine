export interface HelpTopic {
  id: string;
  route: string;
  title: string;
  category: 'Memulai' | 'Saluran & Broadcast' | 'AI & Otomatisasi' | 'CRM & Integrasi';
  summary: string;
  steps: string[];
  tips?: string[];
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
    title: 'WhatsApp Flows (Formulir Otomatis)',
    category: 'AI & Otomatisasi',
    summary:
      'Buat formulir pemesanan, pendaftaran, atau survei otomatis di WhatsApp yang bekerja di semua nomor WA dan otomatis membuat Deal di Sales Pipeline.',
    steps: [
      'Klik + Buat Flow Baru.',
      'Isi Nama Formulir dan Kata Kunci Pemicu (misal: pesan, order, daftar).',
      'Pilih Mode: Formulir Chat Bertahap (bekerja di semua nomor Scan QR & Cloud API) atau Native Meta Flow (khusus Cloud API resmi).',
      'Susun langkah pertanyaan (Teks, Angka, Pilihan Ganda, Email, Tanggal) beserta teks pertanyaan bot.',
      'Centang Otomatis buat kartu Deal baru di Sales Pipeline agar setiap pengisian form langsung masuk ke papan Kanban Sales.',
      'Klik Lihat Data Masuk pada kartu Flow untuk melihat seluruh jawaban pelanggan.',
    ],
  },
  {
    id: 'workflows',
    route: '/workflows',
    title: 'Automasi Workflow (Trigger → Action)',
    category: 'AI & Otomatisasi',
    summary:
      'Buat aturan otomatisasi lintas tim & sistem berdasarkan pemicu pesan masuk, kata kunci, lead CTWA, atau pengisian Flow.',
    steps: [
      'Klik + Buat Workflow Baru.',
      'Pilih Pemicu (Trigger): Pesan Masuk, Kata Kunci Tertentu, Lead CTWA, atau Selesai Mengisi Flow.',
      'Tambahkan Aksi Otomatis: Tambah Tag Kontak, Ubah Prioritas Tiket, Buat Deal Pipeline, Kirim Pesan WA, atau Panggil Webhook Eksternal.',
      'Aktifkan sakelar workflow dan pantau riwayatnya di tombol Lihat Log Eksekusi.',
    ],
  },
  {
    id: 'reports',
    route: '/reports',
    title: 'Laporan, SLA & Agent Scorecard',
    category: 'CRM & Integrasi',
    summary:
      'Pantau kecepatan respon pertama (SLA), grafik volume pesan harian, Agent Scorecard, serta corong penjualan & marketing.',
    steps: [
      'Pilih rentang waktu laporan (7, 30, atau 90 hari terakhir) di kanan atas.',
      'Periksa Rata-rata Respon Pertama dan persentase Kepatuhan SLA (target <= 15 menit).',
      'Evaluasi kinerja masing-masing Admin/Agen pada tabel Agent Scorecard.',
      'Klik Export CSV untuk mengunduh ringkasan laporan ke Excel.',
    ],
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
    title: 'Integrasi ERP / POS (API)',
    category: 'CRM & Integrasi',
    summary:
      'Hubungkan sistem kasir (POS), ERP, atau website Anda untuk mengirim nota PDF, invoice, dan OTP secara instan melalui antrean prioritas tinggi.',
    steps: [
      'Salin API Key Tenant dan Number Key perangkat WA pengirim.',
      'Gunakan form Kirim Nota Percobaan langsung dari halaman ini untuk mengetes pengiriman pesan atau lampiran.',
      'Salin contoh kode siap pakai (cURL, Node.js, PHP/Laravel) untuk ditempel ke aplikasi ERP/POS Anda.',
      'Pantau status pengiriman nota secara real-time pada tabel Log Pengiriman API di bagian bawah.',
    ],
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
    title: 'Super Admin Platform (Kelola Tenant)',
    category: 'CRM & Integrasi',
    summary:
      'Konsol khusus Super Admin untuk memantau semua perusahaan yang terdaftar, mengecek status koneksi global, kesehatan PostgreSQL/Redis/Evolution API, dan mengatur kuota tenant.',
    steps: [
      'Lihat ringkasan Total Perusahaan Terdaftar, Total Koneksi, dan status UP/DOWN infrastruktur inti.',
      'Pada tab Daftar Perusahaan, klik Kuota untuk mengubah batas nomor WA/broadcast/token AI tiap tenant, atau Suspend/Aktifkan workspace.',
      'Buka tab Monitor Semua Koneksi untuk mengecek seluruh perangkat WhatsApp & Omnichannel lintas tenant.',
    ],
  },
];

export function findHelpTopicByRoute(pathname: string): HelpTopic {
  const exact = HELP_TOPICS.find((t) => t.route === pathname);
  if (exact) return exact;
  const prefix = HELP_TOPICS.find((t) => t.route !== '/' && pathname.startsWith(t.route));
  return prefix ?? HELP_TOPICS[0];
}
