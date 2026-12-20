import { Pool } from 'pg';

interface DemoContactDef {
  phone: string;
  name: string;
  email: string;
  tags: string[];
  leadScore: number;
  adSource: string;
}

interface DemoBroadcastDef {
  name: string;
  status: 'completed' | 'completed_with_errors' | 'scheduled';
  templateContent: string;
  ctaPayload: Record<string, unknown>;
  throttleConfig: Record<string, unknown>;
  totalTargets: number;
  sentCount: number;
  failedCount: number;
  createdOffsetMs: number;
  completedOffsetMs: number | null;
  scheduledOffsetMs: number | null;
  logStatuses: Array<{
    status: 'delivered' | 'read' | 'replied' | 'cta_clicked' | 'failed';
    errorReason?: string;
    ctaActionId?: string;
  }>;
}

interface DemoCtwaDef {
  name: string;
  platform: 'meta_ads' | 'instagram_ads' | 'tiktok_ads' | 'google_ads';
  adCodeSuffix: string;
  metaAdId: string;
  triggerKeyword: string;
  autoTag: string;
  defaultGreeting: string;
  clicksCount: number;
  leadsCount: number;
  dealsCount: number;
  revenueAmount: number;
  events: Array<{
    idx: string;
    contactIdx: number;
    eventType: 'click' | 'lead';
    daysAgo: number;
    hoursOffset: number;
    valueAmount?: number;
    mediaType: string;
  }>;
}

const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;

const DEMO_CONTACTS: DemoContactDef[] = [
  {
    phone: '628110000101',
    name: 'Budi Santoso',
    email: 'budi.santoso@demo.local',
    tags: ['VIP', 'Promo-Akhir-Tahun'],
    leadScore: 92,
    adSource: 'Meta Ads — Flash Sale Akhir Tahun',
  },
  {
    phone: '628110000102',
    name: 'Siti Rahmawati',
    email: 'siti.rahma@demo.local',
    tags: ['VIP', 'CTWA-Meta'],
    leadScore: 88,
    adSource: 'Meta Ads — Flash Sale Akhir Tahun',
  },
  {
    phone: '628110000103',
    name: 'Andi Pratama',
    email: 'andi.pratama@demo.local',
    tags: ['Promo-Akhir-Tahun', 'CTWA-IG'],
    leadScore: 76,
    adSource: 'Instagram Ads — Katalog Q4',
  },
  {
    phone: '628110000104',
    name: 'Dewi Lestari',
    email: 'dewi.lestari@demo.local',
    tags: ['VIP', 'Loyalty-Gold'],
    leadScore: 95,
    adSource: 'Organic Broadcast',
  },
  {
    phone: '628110000105',
    name: 'Rizky Hidayat',
    email: 'rizky.h@demo.local',
    tags: ['CTWA-TikTok', 'Promo-Akhir-Tahun'],
    leadScore: 71,
    adSource: 'TikTok Ads — Bundling Hemat',
  },
  {
    phone: '628110000106',
    name: 'Nadia Kusuma',
    email: 'nadia.k@demo.local',
    tags: ['CTWA-Meta', 'VIP'],
    leadScore: 84,
    adSource: 'Meta Ads — Flash Sale Akhir Tahun',
  },
  {
    phone: '628110000107',
    name: 'Fajar Nugroho',
    email: 'fajar.n@demo.local',
    tags: ['CTWA-IG', 'Keranjang-Tertunda'],
    leadScore: 68,
    adSource: 'Instagram Ads — Katalog Q4',
  },
  {
    phone: '628110000108',
    name: 'Putri Amanda',
    email: 'putri.amanda@demo.local',
    tags: ['Promo-Akhir-Tahun', 'CTWA-Meta'],
    leadScore: 79,
    adSource: 'Meta Ads — Flash Sale Akhir Tahun',
  },
  {
    phone: '628110000109',
    name: 'Hendra Wijaya',
    email: 'hendra.w@demo.local',
    tags: ['VIP', 'CTWA-Google'],
    leadScore: 86,
    adSource: 'Google Ads — Penawaran Grosir',
  },
  {
    phone: '628110000110',
    name: 'Laras Sari',
    email: 'laras.sari@demo.local',
    tags: ['CTWA-TikTok', 'Loyalty-Silver'],
    leadScore: 63,
    adSource: 'TikTok Ads — Bundling Hemat',
  },
  {
    phone: '628110000111',
    name: 'Dimas Saputra',
    email: 'dimas.s@demo.local',
    tags: ['Promo-Akhir-Tahun'],
    leadScore: 54,
    adSource: 'Organic Broadcast',
  },
  {
    phone: '628110000112',
    name: 'Rina Marlina',
    email: 'rina.m@demo.local',
    tags: ['CTWA-IG', 'Keranjang-Tertunda'],
    leadScore: 74,
    adSource: 'Instagram Ads — Katalog Q4',
  },
];

const DEFAULT_THROTTLE = {
  minDelayMs: 15000,
  maxDelayMs: 45000,
  batchPauseEvery: 50,
  batchPauseMs: 120000,
};

const DEMO_BROADCASTS: DemoBroadcastDef[] = [
  {
    name: '[Demo] Flash Sale Akhir Tahun — VIP',
    status: 'completed',
    templateContent:
      '{Halo|Hai|Selamat pagi} {{name}}! Khusus member VIP, nikmati *Diskon hingga 30%* Flash Sale Akhir Tahun hanya sampai malam ini. Cek promo sekarang sebelum kehabisan!',
    ctaPayload: {
      mode: 'NUMBERED_TEXT',
      ctas: [
        { id: 'lihat_promo', type: 'cta_url', label: 'Lihat Katalog Promo', value: 'https://example.com/promo-vip' },
        { id: 'tanya_cs', type: 'quick_reply', label: 'Tanya CS Sekarang', value: 'ASK_CS' },
      ],
      targetFilter: { mode: 'tags', tags: ['VIP'] },
    },
    throttleConfig: DEFAULT_THROTTLE,
    totalTargets: 12,
    sentCount: 12,
    failedCount: 0,
    createdOffsetMs: -2 * HOUR_MS,
    completedOffsetMs: -1 * HOUR_MS,
    scheduledOffsetMs: null,
    logStatuses: [
      { status: 'cta_clicked', ctaActionId: 'lihat_promo' },
      { status: 'replied', ctaActionId: 'tanya_cs' },
      { status: 'cta_clicked', ctaActionId: 'lihat_promo' },
      { status: 'read' },
      { status: 'read' },
      { status: 'replied', ctaActionId: 'tanya_cs' },
      { status: 'delivered' },
      { status: 'cta_clicked', ctaActionId: 'lihat_promo' },
      { status: 'read' },
      { status: 'delivered' },
      { status: 'read' },
      { status: 'delivered' },
    ],
  },
  {
    name: '[Demo] Promo Bundling Hemat 25%',
    status: 'completed_with_errors',
    templateContent:
      '{Halo|Hai} {{name}}, paket *Bundling Hemat 25%* kini tersedia kembali! Dapatkan gratis ongkir untuk pemesanan hari ini.',
    ctaPayload: {
      mode: 'NUMBERED_TEXT',
      ctas: [
        { id: 'ambil_paket', type: 'cta_url', label: 'Pesan Paket Hemat', value: 'https://example.com/bundling' },
        { id: 'kode_promo', type: 'cta_copy', label: 'Kode Voucher', value: 'HEMAT25' },
      ],
      targetFilter: { mode: 'tags', tags: ['Promo-Akhir-Tahun'] },
    },
    throttleConfig: DEFAULT_THROTTLE,
    totalTargets: 12,
    sentCount: 10,
    failedCount: 2,
    createdOffsetMs: -1 * DAY_MS - 3 * HOUR_MS,
    completedOffsetMs: -1 * DAY_MS - 2 * HOUR_MS,
    scheduledOffsetMs: null,
    logStatuses: [
      { status: 'cta_clicked', ctaActionId: 'ambil_paket' },
      { status: 'read' },
      { status: 'delivered' },
      { status: 'replied' },
      { status: 'read' },
      { status: 'cta_clicked', ctaActionId: 'ambil_paket' },
      { status: 'delivered' },
      { status: 'read' },
      { status: 'delivered' },
      { status: 'read' },
      { status: 'failed', errorReason: 'Nomor WhatsApp tidak aktif / tidak terdaftar' },
      { status: 'failed', errorReason: 'Nomor WhatsApp tidak aktif / tidak terdaftar' },
    ],
  },
  {
    name: '[Demo] Reminder Poin Loyalty & Voucher',
    status: 'completed',
    templateContent:
      'Hai {{name}}, poin loyalty Anda sudah bisa ditukar dengan voucher belanja hingga Rp 100.000! Jangan sampai hangus di akhir bulan ya.',
    ctaPayload: {
      mode: 'NUMBERED_TEXT',
      ctas: [
        { id: 'tukar_poin', type: 'cta_url', label: 'Tukar Poin Sekarang', value: 'https://example.com/loyalty' },
      ],
      targetFilter: { mode: 'tags', tags: ['Loyalty-Gold', 'Loyalty-Silver'] },
    },
    throttleConfig: DEFAULT_THROTTLE,
    totalTargets: 12,
    sentCount: 12,
    failedCount: 0,
    createdOffsetMs: -3 * DAY_MS - 4 * HOUR_MS,
    completedOffsetMs: -3 * DAY_MS - 3 * HOUR_MS,
    scheduledOffsetMs: null,
    logStatuses: [
      { status: 'cta_clicked', ctaActionId: 'tukar_poin' },
      { status: 'cta_clicked', ctaActionId: 'tukar_poin' },
      { status: 'read' },
      { status: 'replied' },
      { status: 'read' },
      { status: 'delivered' },
      { status: 'cta_clicked', ctaActionId: 'tukar_poin' },
      { status: 'read' },
      { status: 'delivered' },
      { status: 'read' },
      { status: 'delivered' },
      { status: 'read' },
    ],
  },
  {
    name: '[Demo] Katalog Produk Terbaru Q4',
    status: 'completed',
    templateContent:
      'Selamat siang {{name}}! Katalog produk terbaru edisi Q4 sudah rilis. Balas pesan ini untuk mendapatkan daftar harga grosir & promo reseller.',
    ctaPayload: {
      mode: 'NUMBERED_TEXT',
      ctas: [
        { id: 'unduh_katalog', type: 'cta_url', label: 'Buka Katalog PDF', value: 'https://example.com/katalog-q4' },
      ],
      targetFilter: { mode: 'tags', tags: ['CTWA-IG', 'CTWA-Meta'] },
    },
    throttleConfig: DEFAULT_THROTTLE,
    totalTargets: 10,
    sentCount: 10,
    failedCount: 0,
    createdOffsetMs: -5 * DAY_MS - 2 * HOUR_MS,
    completedOffsetMs: -5 * DAY_MS - 1 * HOUR_MS,
    scheduledOffsetMs: null,
    logStatuses: [
      { status: 'cta_clicked', ctaActionId: 'unduh_katalog' },
      { status: 'read' },
      { status: 'delivered' },
      { status: 'read' },
      { status: 'replied' },
      { status: 'delivered' },
      { status: 'read' },
      { status: 'cta_clicked', ctaActionId: 'unduh_katalog' },
      { status: 'delivered' },
      { status: 'read' },
    ],
  },
  {
    name: '[Demo] Follow-Up Keranjang Tertunda',
    status: 'scheduled',
    templateContent:
      'Halo {{name}}, kami melihat pesanan Anda masih tersimpan di keranjang. Ada kendala saat checkout? Tim kami siap membantu!',
    ctaPayload: {
      mode: 'NUMBERED_TEXT',
      ctas: [
        { id: 'lanjut_order', type: 'quick_reply', label: 'Lanjutkan Pesanan', value: 'CONTINUE_ORDER' },
      ],
      targetFilter: { mode: 'tags', tags: ['Keranjang-Tertunda'] },
    },
    throttleConfig: DEFAULT_THROTTLE,
    totalTargets: 8,
    sentCount: 0,
    failedCount: 0,
    createdOffsetMs: -4 * HOUR_MS,
    completedOffsetMs: null,
    scheduledOffsetMs: 1 * DAY_MS,
    logStatuses: [],
  },
  {
    name: '[Demo] Blast Promo Awal Bulan',
    status: 'completed',
    templateContent:
      '{Hai|Halo} {{name}}, sambut awal bulan dengan cashback 15% untuk seluruh produk unggulan. Gunakan kode AWALBULAN saat checkout!',
    ctaPayload: {
      mode: 'NUMBERED_TEXT',
      ctas: [
        { id: 'klaim_cashback', type: 'cta_url', label: 'Klaim Cashback', value: 'https://example.com/awal-bulan' },
      ],
      targetFilter: { mode: 'all' },
    },
    throttleConfig: DEFAULT_THROTTLE,
    totalTargets: 10,
    sentCount: 9,
    failedCount: 1,
    createdOffsetMs: -10 * DAY_MS - 3 * HOUR_MS,
    completedOffsetMs: -10 * DAY_MS - 2 * HOUR_MS,
    scheduledOffsetMs: null,
    logStatuses: [
      { status: 'read' },
      { status: 'cta_clicked', ctaActionId: 'klaim_cashback' },
      { status: 'delivered' },
      { status: 'read' },
      { status: 'replied' },
      { status: 'delivered' },
      { status: 'read' },
      { status: 'delivered' },
      { status: 'read' },
      { status: 'failed', errorReason: 'Timeout jaringan sementara' },
    ],
  },
];

const DEMO_CTWA_CAMPAIGNS: DemoCtwaDef[] = [
  {
    name: '[Demo] Meta Ads — Flash Sale Akhir Tahun',
    platform: 'meta_ads',
    adCodeSuffix: 'META25',
    metaAdId: 'meta_ad_2026_flashsale_01',
    triggerKeyword: 'PROMO FLASH',
    autoTag: 'CTWA-Meta',
    defaultGreeting:
      'Halo kak! Terima kasih sudah klik iklan Flash Sale Akhir Tahun. Mau dibantu cek stok & promo spesial hari ini?',
    clicksCount: 148,
    leadsCount: 42,
    dealsCount: 11,
    revenueAmount: 18500000,
    events: [
      { idx: 'm1', contactIdx: 0, eventType: 'click', daysAgo: 0, hoursOffset: 3, mediaType: 'video' },
      { idx: 'm2', contactIdx: 0, eventType: 'lead', daysAgo: 0, hoursOffset: 2, mediaType: 'video', valueAmount: 1500000 },
      { idx: 'm3', contactIdx: 1, eventType: 'click', daysAgo: 0, hoursOffset: 5, mediaType: 'video' },
      { idx: 'm4', contactIdx: 1, eventType: 'lead', daysAgo: 0, hoursOffset: 4, mediaType: 'video', valueAmount: 2200000 },
      { idx: 'm5', contactIdx: 5, eventType: 'click', daysAgo: 2, hoursOffset: 6, mediaType: 'image' },
      { idx: 'm6', contactIdx: 5, eventType: 'lead', daysAgo: 2, hoursOffset: 5, mediaType: 'image', valueAmount: 1750000 },
      { idx: 'm7', contactIdx: 7, eventType: 'click', daysAgo: 4, hoursOffset: 3, mediaType: 'video' },
      { idx: 'm8', contactIdx: 7, eventType: 'lead', daysAgo: 4, hoursOffset: 2, mediaType: 'video', valueAmount: 980000 },
      { idx: 'm9', contactIdx: 3, eventType: 'click', daysAgo: 6, hoursOffset: 4, mediaType: 'video' },
      { idx: 'm10', contactIdx: 3, eventType: 'lead', daysAgo: 6, hoursOffset: 3, mediaType: 'video', valueAmount: 3100000 },
      { idx: 'm11', contactIdx: 0, eventType: 'click', daysAgo: 9, hoursOffset: 5, mediaType: 'image' },
      { idx: 'm12', contactIdx: 0, eventType: 'lead', daysAgo: 9, hoursOffset: 4, mediaType: 'image', valueAmount: 1200000 },
      { idx: 'm13', contactIdx: 1, eventType: 'lead', daysAgo: 12, hoursOffset: 2, mediaType: 'image', valueAmount: 850000 },
    ],
  },
  {
    name: '[Demo] Instagram Ads — Katalog Q4',
    platform: 'instagram_ads',
    adCodeSuffix: 'IGKAT',
    metaAdId: 'ig_ad_2026_katalog_02',
    triggerKeyword: 'KATALOG Q4',
    autoTag: 'CTWA-IG',
    defaultGreeting:
      'Hai kak! Katalog terbaru Q4 sudah kami siapkan. Boleh info produk atau kategori yang sedang dicari?',
    clicksCount: 96,
    leadsCount: 28,
    dealsCount: 7,
    revenueAmount: 9450000,
    events: [
      { idx: 'ig1', contactIdx: 2, eventType: 'click', daysAgo: 0, hoursOffset: 4, mediaType: 'carousel' },
      { idx: 'ig2', contactIdx: 2, eventType: 'lead', daysAgo: 0, hoursOffset: 3, mediaType: 'carousel', valueAmount: 1350000 },
      { idx: 'ig3', contactIdx: 6, eventType: 'click', daysAgo: 3, hoursOffset: 2, mediaType: 'image' },
      { idx: 'ig4', contactIdx: 6, eventType: 'lead', daysAgo: 3, hoursOffset: 1, mediaType: 'image', valueAmount: 900000 },
      { idx: 'ig5', contactIdx: 11, eventType: 'click', daysAgo: 5, hoursOffset: 5, mediaType: 'carousel' },
      { idx: 'ig6', contactIdx: 11, eventType: 'lead', daysAgo: 5, hoursOffset: 4, mediaType: 'carousel', valueAmount: 1650000 },
      { idx: 'ig7', contactIdx: 2, eventType: 'click', daysAgo: 10, hoursOffset: 3, mediaType: 'image' },
      { idx: 'ig8', contactIdx: 2, eventType: 'lead', daysAgo: 10, hoursOffset: 2, mediaType: 'image', valueAmount: 750000 },
    ],
  },
  {
    name: '[Demo] TikTok Ads — Bundling Hemat',
    platform: 'tiktok_ads',
    adCodeSuffix: 'TTBND',
    metaAdId: 'tt_ad_2026_bundling_03',
    triggerKeyword: 'BUNDLING',
    autoTag: 'CTWA-TikTok',
    defaultGreeting:
      'Halo kak dari TikTok! Promo Bundling Hemat 25% masih berlaku. Mau kirim ke kota mana nih?',
    clicksCount: 112,
    leadsCount: 31,
    dealsCount: 6,
    revenueAmount: 7200000,
    events: [
      { idx: 'tt1', contactIdx: 4, eventType: 'click', daysAgo: 1, hoursOffset: 3, mediaType: 'video' },
      { idx: 'tt2', contactIdx: 4, eventType: 'lead', daysAgo: 1, hoursOffset: 2, mediaType: 'video', valueAmount: 1200000 },
      { idx: 'tt3', contactIdx: 9, eventType: 'click', daysAgo: 3, hoursOffset: 6, mediaType: 'video' },
      { idx: 'tt4', contactIdx: 9, eventType: 'lead', daysAgo: 3, hoursOffset: 5, mediaType: 'video', valueAmount: 880000 },
      { idx: 'tt5', contactIdx: 4, eventType: 'click', daysAgo: 5, hoursOffset: 4, mediaType: 'video' },
      { idx: 'tt6', contactIdx: 9, eventType: 'lead', daysAgo: 11, hoursOffset: 3, mediaType: 'video', valueAmount: 650000 },
      { idx: 'tt7', contactIdx: 4, eventType: 'click', daysAgo: 11, hoursOffset: 4, mediaType: 'video' },
    ],
  },
  {
    name: '[Demo] Google Ads — Penawaran Grosir',
    platform: 'google_ads',
    adCodeSuffix: 'GADS',
    metaAdId: 'gads_2026_grosir_04',
    triggerKeyword: 'GROSIR',
    autoTag: 'CTWA-Google',
    defaultGreeting:
      'Selamat datang! Kami melayani harga grosir & kemitraan reseller resmi. Boleh info jumlah kebutuhan Anda?',
    clicksCount: 64,
    leadsCount: 19,
    dealsCount: 5,
    revenueAmount: 14200000,
    events: [
      { idx: 'g1', contactIdx: 8, eventType: 'click', daysAgo: 2, hoursOffset: 4, mediaType: 'search' },
      { idx: 'g2', contactIdx: 8, eventType: 'lead', daysAgo: 2, hoursOffset: 3, mediaType: 'search', valueAmount: 3500000 },
      { idx: 'g3', contactIdx: 10, eventType: 'click', daysAgo: 4, hoursOffset: 5, mediaType: 'search' },
      { idx: 'g4', contactIdx: 10, eventType: 'lead', daysAgo: 4, hoursOffset: 4, mediaType: 'search', valueAmount: 2800000 },
      { idx: 'g5', contactIdx: 8, eventType: 'click', daysAgo: 12, hoursOffset: 6, mediaType: 'search' },
      { idx: 'g6', contactIdx: 8, eventType: 'lead', daysAgo: 12, hoursOffset: 5, mediaType: 'search', valueAmount: 2100000 },
      { idx: 'g7', contactIdx: 10, eventType: 'lead', daysAgo: 0, hoursOffset: 1, mediaType: 'search', valueAmount: 1950000 },
      { idx: 'g8', contactIdx: 10, eventType: 'click', daysAgo: 0, hoursOffset: 2, mediaType: 'search' },
    ],
  },
];

async function seedDemoBroadcastAndCtwa(): Promise<void> {
  const connectionString =
    process.env.DATABASE_ADMIN_URL ||
    process.env.DATABASE_URL ||
    'postgresql://postgres:postgres_dev_password@localhost:5433/crm_saas_db';

  const pool = new Pool({ connectionString });
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 1. Resolve target tenant
    const envTenantId = process.env.SEED_TENANT_ID?.trim();
    const envTenantSlug = process.env.SEED_TENANT_SLUG?.trim();
    const tenantQuery = envTenantId
      ? await client.query<{ id: string; short_id: string; slug: string; name: string }>(
          `SELECT id, short_id, slug, name FROM tenants WHERE id = $1::uuid LIMIT 1`,
          [envTenantId],
        )
      : envTenantSlug
        ? await client.query<{ id: string; short_id: string; slug: string; name: string }>(
            `SELECT id, short_id, slug, name FROM tenants WHERE slug = $1 LIMIT 1`,
            [envTenantSlug],
          )
        : await client.query<{ id: string; short_id: string; slug: string; name: string }>(
            `SELECT id, short_id, slug, name
             FROM tenants
             WHERE is_active = true
             ORDER BY CASE WHEN slug = 'internal' THEN 0 ELSE 1 END, created_at ASC
             LIMIT 1`,
          );

    if (tenantQuery.rows.length === 0) {
      throw new Error(
        'Tenant target tidak ditemukan. Jalankan pnpm --filter @crm/api db:seed terlebih dahulu atau set SEED_TENANT_ID / SEED_TENANT_SLUG.',
      );
    }

    const tenant = tenantQuery.rows[0];
    const tenantId = tenant.id;
    const shortId = tenant.short_id || 't001';

    // Strict RLS isolation
    await client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenantId]);

    // 2. Resolve or create default demo WA channel
    const existingChannel = await client.query<{ id: string; name: string }>(
      `SELECT id, name
       FROM wa_channels
       WHERE deleted_at IS NULL
       ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END, created_at ASC
       LIMIT 1`,
    );

    let channelId: string;
    let channelCreated = false;
    if (existingChannel.rows.length > 0) {
      channelId = existingChannel.rows[0].id;
    } else {
      const instanceName = `t_${shortId}_demo01`;
      const numberKey = `nk_demo_${shortId}_01`;
      const insertedCh = await client.query<{ id: string }>(
        `INSERT INTO wa_channels (
           tenant_id, name, phone_number, instance_name, engine_type, number_key, pool_group, warmup_daily_limit, status
         )
         VALUES ($1, $2, $3, $4, 'WHATSAPP_CLOUD', $5, 'default', 500, 'open')
         ON CONFLICT (instance_name) DO UPDATE SET updated_at = NOW()
         RETURNING id`,
        [tenantId, 'WA Demo Utama', '628110000999', instanceName, numberKey],
      );
      channelId = insertedCh.rows[0].id;
      channelCreated = true;
    }

    // 3. Seed idempotent demo contacts
    const contactIds: string[] = [];
    let contactsInserted = 0;
    for (const c of DEMO_CONTACTS) {
      const existing = await client.query<{ id: string }>(
        `SELECT id FROM contacts WHERE tenant_id = $1 AND phone = $2 AND deleted_at IS NULL LIMIT 1`,
        [tenantId, c.phone],
      );
      if (existing.rows.length > 0) {
        contactIds.push(existing.rows[0].id);
        continue;
      }
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO contacts (
           tenant_id, phone, name, email, tags, lead_score, opt_in_broadcast, ad_source, last_activity_at
         )
         VALUES ($1, $2, $3, $4, $5::text[], $6, true, $7, NOW())
         RETURNING id`,
        [tenantId, c.phone, c.name, c.email, c.tags, c.leadScore, c.adSource],
      );
      contactIds.push(inserted.rows[0].id);
      contactsInserted += 1;
    }

    // 4. Seed idempotent demo Broadcast Campaigns & Broadcast Logs
    const now = Date.now();
    let broadcastsInserted = 0;
    let broadcastLogsInserted = 0;

    for (const camp of DEMO_BROADCASTS) {
      const existing = await client.query<{ id: string }>(
        `SELECT id FROM broadcast_campaigns WHERE tenant_id = $1 AND name = $2 LIMIT 1`,
        [tenantId, camp.name],
      );
      if (existing.rows.length > 0) {
        continue;
      }

      const createdAt = new Date(now + camp.createdOffsetMs);
      const completedAt =
        camp.completedOffsetMs !== null ? new Date(now + camp.completedOffsetMs) : null;
      const scheduledAt =
        camp.scheduledOffsetMs !== null ? new Date(now + camp.scheduledOffsetMs) : null;

      const insertedCamp = await client.query<{ id: string }>(
        `INSERT INTO broadcast_campaigns (
           tenant_id, channel_id, name, status, template_content, cta_payload, throttle_config,
           total_targets, sent_count, failed_count, scheduled_at, completed_at, created_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10, $11, $12, $13, $13)
         RETURNING id`,
        [
          tenantId,
          channelId,
          camp.name,
          camp.status,
          camp.templateContent,
          JSON.stringify(camp.ctaPayload),
          JSON.stringify(camp.throttleConfig),
          camp.totalTargets,
          camp.sentCount,
          camp.failedCount,
          scheduledAt,
          completedAt,
          createdAt,
        ],
      );
      const campaignId = insertedCamp.rows[0].id;
      broadcastsInserted += 1;

      for (let i = 0; i < camp.logStatuses.length; i++) {
        const logDef = camp.logStatuses[i];
        const contactIdx = i % DEMO_CONTACTS.length;
        const contact = DEMO_CONTACTS[contactIdx];
        const contactId = contactIds[contactIdx];
        const logCreatedAt = new Date(createdAt.getTime() + (i + 1) * 60 * 1000);
        const sentAt = logDef.status === 'failed' ? null : logCreatedAt;
        const ctaClickedAt =
          logDef.status === 'cta_clicked' ? new Date(logCreatedAt.getTime() + 5 * 60 * 1000) : null;
        const repliedAt =
          logDef.status === 'replied' ? new Date(logCreatedAt.getTime() + 8 * 60 * 1000) : null;

        await client.query(
          `INSERT INTO broadcast_logs (
             tenant_id, campaign_id, contact_id, channel_id, phone, status, error_reason,
             cta_action_id, cta_clicked_at, replied_at, sent_at, created_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
          [
            tenantId,
            campaignId,
            contactId,
            channelId,
            contact.phone,
            logDef.status,
            logDef.errorReason ?? null,
            logDef.ctaActionId ?? null,
            ctaClickedAt,
            repliedAt,
            sentAt,
            logCreatedAt,
          ],
        );
        broadcastLogsInserted += 1;
      }
    }

    // 5. Seed idempotent demo CTWA Campaigns & CTWA Events
    let ctwaCampaignsInserted = 0;
    let ctwaEventsInserted = 0;

    for (const ctwa of DEMO_CTWA_CAMPAIGNS) {
      const adCode = `DEMO-${shortId.toUpperCase()}-${ctwa.adCodeSuffix}`;
      const existing = await client.query<{ id: string }>(
        `SELECT id FROM ctwa_campaigns WHERE ad_code = $1 LIMIT 1`,
        [adCode],
      );

      let ctwaCampaignId: string;
      if (existing.rows.length > 0) {
        ctwaCampaignId = existing.rows[0].id;
      } else {
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO ctwa_campaigns (
             tenant_id, name, platform, ad_code, meta_ad_id, trigger_keyword, auto_tag,
             channel_id, default_greeting, assign_mode, handover_to_human,
             capi_auto_lead, capi_auto_purchase, capi_lead_event_name,
             clicks_count, leads_count, deals_count, revenue_amount, is_active
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'none', false, true, true, 'LeadSubmitted', $10, $11, $12, $13, true)
           RETURNING id`,
          [
            tenantId,
            ctwa.name,
            ctwa.platform,
            adCode,
            ctwa.metaAdId,
            ctwa.triggerKeyword,
            ctwa.autoTag,
            channelId,
            ctwa.defaultGreeting,
            ctwa.clicksCount,
            ctwa.leadsCount,
            ctwa.dealsCount,
            ctwa.revenueAmount,
          ],
        );
        ctwaCampaignId = inserted.rows[0].id;
        ctwaCampaignsInserted += 1;
      }

      for (const ev of ctwa.events) {
        const contactId = contactIds[ev.contactIdx % contactIds.length];
        const ctwaClid = `demo_clid_${shortId}_${ev.idx}`;
        const createdAt = new Date(now - ev.daysAgo * DAY_MS - ev.hoursOffset * HOUR_MS);
        const referralData = {
          source: ctwa.platform,
          adCode,
          headline: ctwa.name.replace(/^\[Demo\]\s*/, ''),
          mediaType: ev.mediaType,
          demo: true,
        };

        const res = await client.query(
          `INSERT INTO ctwa_events (
             tenant_id, ctwa_campaign_id, contact_id, channel_id, event_type, ctwa_clid,
             source_id, media_type, value_amount, currency, referral_data, created_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'IDR', $10::jsonb, $11)
           ON CONFLICT (tenant_id, ctwa_clid, event_type) WHERE ctwa_clid IS NOT NULL DO NOTHING`,
          [
            tenantId,
            ctwaCampaignId,
            contactId,
            channelId,
            ev.eventType,
            ctwaClid,
            ctwa.metaAdId,
            ev.mediaType,
            ev.valueAmount ?? null,
            JSON.stringify(referralData),
            createdAt,
          ],
        );
        ctwaEventsInserted += res.rowCount ?? 0;
      }
    }

    await client.query('COMMIT');

    console.log(
      JSON.stringify({
        level: 'info',
        msg: 'Demo Broadcast & CTWA seed completed',
        tenantId,
        tenantSlug: tenant.slug,
        tenantName: tenant.name,
        channelId,
        channelCreated,
        contactsInserted,
        broadcastsInserted,
        broadcastLogsInserted,
        ctwaCampaignsInserted,
        ctwaEventsInserted,
      }),
    );
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

seedDemoBroadcastAndCtwa().catch((err) => {
  console.error(
    JSON.stringify({
      level: 'error',
      msg: 'Demo Broadcast & CTWA seed failed',
      error: err instanceof Error ? err.message : String(err),
    }),
  );
  process.exit(1);
});
