import type {
  DbColumnMapping,
  DbSourceDraftState,
  DbSourceItem,
  DbSourceType,
} from './types';

export const DEFAULT_BOTS = [
  {
    role: 'bot_sales',
    title: 'Bot Sales',
    desc: 'Menjawab harga & katalog produk dari dokumen atau database, serta mencatat prospek.',
    defaultPrompt:
      'Anda adalah staf Sales yang ramah, bantu jelaskan produk dan arahkan ke pembelian.',
  },
  {
    role: 'bot_marketing',
    title: 'Bot Marketing',
    desc: 'Menangani balasan promo/broadcast, memberi tag pelanggan, dan menaikkan lead score.',
    defaultPrompt: 'Anda adalah staf Marketing yang antusias menjelaskan promo terbaru.',
  },
  {
    role: 'bot_cs',
    title: 'Bot Customer Service',
    desc: 'Menjawab FAQ/SOP dan otomatis menyambungkan ke Admin jika pelanggan butuh bantuan manusia.',
    defaultPrompt: 'Anda adalah Customer Service yang sopan, sabar, dan solutif.',
  },
] as const;

export const DEFAULT_BOT_ROLES = DEFAULT_BOTS.map((b) => b.role) as readonly string[];

export const TITLE_SUGGESTIONS = [
  'Jawab Harga Produk',
  'Jawab Status Pengiriman SO',
  'Nama Karyawan',
  'Jawab Cek Stok Barang',
] as const;

export const PERSONA_PRESETS = [
  {
    label: 'Sales Muslimah Santun',
    prompt:
      'Anda adalah seorang muslimah usia 20-30 tahun yang ramah, taat, bermartabat, dan merupakan Sales profesional. Gunakan sapaan hangat seperti "Assalamualaikum kak" atau "kakak", jelaskan produk dengan jujur, sabar, dan bantu arahkan transaksi dengan elegan.',
  },
  {
    label: 'CS Empatik & Solutif',
    prompt:
      'Anda adalah staf Customer Service yang sangat sabar, empatik, dan solutif. Dengarkan keluhan atau pertanyaan pelanggan dengan baik, berikan kepastian status pesanan dengan jelas, dan jangan pernah berdebat.',
  },
  {
    label: 'Marketing Antusias',
    prompt:
      'Anda adalah staf Marketing yang ceria, komunikatif, dan antusias menjelaskan promo atau penawaran menarik tanpa terkesan memaksa.',
  },
  {
    label: 'HRD Profesional',
    prompt:
      'Anda adalah staf HRD yang ramah, rapi, objektif, dan menjelaskan aturan perusahaan, cuti, lembur, serta data kepegawaian sesuai SOP.',
  },
] as const;

export const DEFAULT_CUSTOM_SQL = `SELECT\n  public.pi_mstr.pi_desc,\n  public.pt_mstr.pt_desc1,\n  public.pidd_det.pidd_price,\n  public.pi_mstr.pi_active\nFROM public.pi_mstr\n  INNER JOIN public.pid_det ON (public.pi_mstr.pi_oid = public.pid_det.pid_pi_oid)\n  INNER JOIN public.pidd_det ON (public.pid_det.pid_oid = public.pidd_det.pidd_pid_oid)\n  INNER JOIN public.pt_mstr ON (public.pid_det.pid_pt_id = public.pt_mstr.pt_id)\nWHERE (public.pi_mstr.pi_desc = 'PL REGULAR')`;

export const DEFAULT_COLUMN_MAPPINGS: DbColumnMapping[] = [
  { column: 'pt_desc1', label: 'Nama Barang', isSearchable: true, format: 'text' },
  { column: 'pidd_price', label: 'Harga', isSearchable: false, format: 'currency' },
  { column: 'pi_active', label: 'Status Aktif', isSearchable: false, format: 'text' },
];

export function createDefaultDbDraft(
  overrides?: Partial<DbSourceDraftState>,
): DbSourceDraftState {
  return {
    taskTitle: 'Jawab Harga Produk',
    dbType: 'postgresql',
    apiUrl: '',
    apiMethod: 'GET',
    apiAuthHeaderName: 'Authorization',
    apiAuthToken: '',
    apiDataPath: '',
    apiSearchParam: '',
    dbHost: 'localhost',
    dbPort: '5432',
    dbUser: 'postgres',
    dbPassword: '',
    dbDatabase: '',
    dbAlias: '',
    queryMode: 'sql',
    customSql: DEFAULT_CUSTOM_SQL,
    dbTable: 'products',
    dbNameCol: 'pt_desc1',
    dbPriceCol: 'pidd_price',
    dbStockCol: 'pi_active',
    dbDescCol: '',
    columnMappings: DEFAULT_COLUMN_MAPPINGS.map((m) => ({ ...m })),
    ...overrides,
  };
}

export function createDbDraftFromSource(src: DbSourceItem): DbSourceDraftState {
  const [titlePart] = src.name.includes(' — ') ? src.name.split(' — ') : [src.name];
  const dbType = (src.dbType as DbSourceType) || 'postgresql';
  const base = createDefaultDbDraft({
    taskTitle: titlePart,
    dbType,
    dbHost: src.connectionMeta?.host || 'localhost',
    dbPort: src.connectionMeta?.port || (dbType === 'postgresql' ? '5432' : '3306'),
    dbUser: src.connectionMeta?.username || (dbType === 'postgresql' ? 'postgres' : 'root'),
    dbDatabase: src.connectionMeta?.database || '',
    apiUrl: src.connectionMeta?.apiUrl || '',
    apiMethod: src.connectionMeta?.apiMethod || 'GET',
    apiAuthHeaderName: src.connectionMeta?.apiAuthHeaderName || 'Authorization',
    apiDataPath: src.connectionMeta?.apiDataPath || '',
    apiSearchParam: src.connectionMeta?.apiSearchParam || '',
    apiAuthToken: '',
    dbPassword: '',
    dbAlias: '',
  });

  if (dbType === 'rest_api') {
    base.queryMode = 'sql';
    if (src.columnMappings && src.columnMappings.length > 0) {
      base.columnMappings = src.columnMappings.map((m) => ({ ...m }));
    }
    return base;
  }

  if (src.customSql) {
    base.queryMode = 'sql';
    base.customSql = src.customSql;
    if (src.columnMappings && src.columnMappings.length > 0) {
      base.columnMappings = src.columnMappings.map((m) => ({ ...m }));
    }
    return base;
  }

  base.queryMode = 'simple';
  base.dbTable = src.tableName || 'products';
  base.dbNameCol = src.nameColumn || 'name';
  base.dbPriceCol = src.priceColumn || 'price';
  base.dbStockCol = src.stockColumn || '';
  base.dbDescCol = src.descriptionColumn || '';
  return base;
}

export function buildDbConnectionUrl(draft: DbSourceDraftState): string {
  if (draft.dbType === 'rest_api') {
    return JSON.stringify({
      url: draft.apiUrl.trim(),
      method: draft.apiMethod,
      authHeaderName: draft.apiAuthHeaderName.trim() || 'Authorization',
      authToken: draft.apiAuthToken.trim(),
      dataPath: draft.apiDataPath.trim(),
      searchParam: draft.apiSearchParam.trim(),
    });
  }
  const user = encodeURIComponent(draft.dbUser.trim());
  const pass = encodeURIComponent(draft.dbPassword);
  const host = draft.dbHost.trim() || 'localhost';
  const port = draft.dbPort.trim() || (draft.dbType === 'postgresql' ? '5432' : '3306');
  const database = encodeURIComponent(draft.dbDatabase.trim());
  const scheme = draft.dbType === 'postgresql' ? 'postgresql' : 'mysql';
  return `${scheme}://${user}:${pass}@${host}:${port}/${database}`;
}
