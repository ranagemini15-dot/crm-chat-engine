import type { CatalogCategory, CatalogItem } from './types';

export const CATEGORIES: readonly CatalogCategory[] = [
  'Semua',
  'Messaging',
  'Chat Widget',
  'Social Media',
  'Commerce',
  'Ads',
];

export const CATALOG: CatalogItem[] = [
  {
    type: 'whatsapp',
    title: 'WhatsApp API & Scan QR',
    category: 'Messaging',
    description:
      'Hubungkan nomor WhatsApp Cloud API resmi atau Personal (Scan QR) dalam satu panel terpusat.',
    availability: 'redirect',
    badge: 'Terintegrasi',
    href: '/channels',
    ctaLabel: 'Kelola Nomor WA',
  },
  {
    type: 'web_chat',
    title: 'Live Chat Website',
    category: 'Chat Widget',
    description:
      'Pasang widget chat 24/7 di website Anda dengan 1 baris kode, langsung terhubung ke Inbox & AI Bot.',
    availability: 'native',
    badge: 'Siap Pakai',
    ctaLabel: 'Kelola Widget',
  },
  {
    type: 'telegram',
    title: 'Telegram Bot',
    category: 'Messaging',
    description:
      'Sambungkan bot dari @BotFather agar pesan pelanggan Telegram masuk ke Inbox & dijawab otomatis oleh AI.',
    availability: 'native',
    badge: 'Siap Pakai',
    ctaLabel: 'Kelola Bot',
  },
  {
    type: 'meta_capi',
    title: 'Meta Conversion API (CAPI)',
    category: 'Ads',
    description:
      'Kirim sinyal konversi iklan (Lead & Purchase) dari chat WhatsApp langsung ke Meta Ads.',
    availability: 'redirect',
    badge: 'Via Iklan WA',
    href: '/ctwa',
    ctaLabel: 'Buka Iklan WA',
  },
  {
    type: 'ticket_api',
    title: 'Integrasi Tiket & POS/ERP',
    category: 'Chat Widget',
    description:
      'Buat tiket pelanggan atau kirim nota/invoice otomatis dari aplikasi kasir, POS, atau ERP Anda.',
    availability: 'redirect',
    badge: 'Via ERP/POS',
    href: '/integrations',
    ctaLabel: 'Buka Integrasi',
  },
  {
    type: 'instagram',
    title: 'Instagram DM',
    category: 'Social Media',
    description:
      'Kelola dan balas DM Instagram pelanggan secara terpadu langsung dari ruang Live Chat.',
    availability: 'roadmap',
    badge: 'Segera Hadir',
    ctaLabel: 'Lihat Info',
    roadmapNote:
      'Integrasi Instagram DM melalui Meta Graph API sedang dalam tahap pengembangan dan akan segera hadir pada pembaruan berikutnya.',
  },
  {
    type: 'messenger',
    title: 'Facebook Messenger',
    category: 'Social Media',
    description:
      'Terima dan balas pesan masuk dari halaman Facebook bisnis Anda dalam satu Inbox.',
    availability: 'roadmap',
    badge: 'Segera Hadir',
    ctaLabel: 'Lihat Info',
    roadmapNote:
      'Integrasi Facebook Messenger sedang dalam tahap pengembangan agar terhubung mulus ke Inbox & AI Bot tanpa setup rumit.',
  },
  {
    type: 'tokopedia',
    title: 'Tokopedia Chat',
    category: 'Commerce',
    description:
      'Sinkronisasi chat pembeli dari toko Tokopedia Seller langsung ke tim CS Anda.',
    availability: 'roadmap',
    badge: 'Segera Hadir',
    ctaLabel: 'Lihat Info',
    roadmapNote:
      'Integrasi Tokopedia Chat sedang dalam tahap pengembangan menggunakan API resmi Seller Partner.',
  },
  {
    type: 'shopee',
    title: 'Shopee Chat',
    category: 'Commerce',
    description:
      'Pantau dan balas pertanyaan pembeli Shopee dari satu dashboard omnichannel.',
    availability: 'roadmap',
    badge: 'Segera Hadir',
    ctaLabel: 'Lihat Info',
    roadmapNote:
      'Integrasi Shopee Chat sedang dalam tahap pengembangan melalui Shopee Open Platform.',
  },
  {
    type: 'email',
    title: 'Email Support Inbox',
    category: 'Messaging',
    description:
      'Terima dan balas email layanan pelanggan sebagai tiket rapi di dalam Inbox omnichannel.',
    availability: 'roadmap',
    badge: 'Segera Hadir',
    ctaLabel: 'Lihat Info',
    roadmapNote:
      'Integrasi Email Inbox (IMAP/SMTP & Gmail API) sedang dalam tahap pengembangan dan akan segera tersedia.',
  },
];
