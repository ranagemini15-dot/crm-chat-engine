export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string };

export interface ContactMetadata {
  customerType?: 'institution' | 'person';
  address?: string | null;
  region?: string | null;
  customFields?: Record<string, string | number | boolean | null>;
  waCheck?: {
    validFormat?: boolean;
    exists?: boolean | null;
    jid?: string | null;
    checkedAt?: string;
  };
  syspro?: Record<string, unknown>;
}

export interface ContactItem {
  id: string;
  phone: string;
  name: string | null;
  email: string | null;
  tags: string[];
  leadScore: number;
  optInBroadcast: boolean;
  optOutAt?: string | null;
  optOutReason?: string | null;
  optOutSource?: string | null;
  lastActivityAt?: string | null;
  isActive?: boolean;
  inactiveReason?: string | null;
  consecutiveFailCount?: number;
  erpPartnerCode?: string | null;
  metadata?: ContactMetadata;
  createdAt?: string;
  updatedAt?: string;
}

export interface ContactsStats {
  totalAll: number;
  totalActive: number;
  totalInactive: number;
  totalOptOut: number;
  unassignedCount: number;
}

export interface PaginatedContactsResponse {
  items: ContactItem[];
  nextCursor: string | null;
  hasMore: boolean;
  totalCount: number;
  stats: ContactsStats;
}

export interface ContactGroupItem {
  id: string;
  name: string;
  parentId: string | null;
  description: string | null;
  memberCount: number;
}

export type CustomFieldType = 'text' | 'number' | 'date' | 'dropdown' | 'boolean';

export interface ContactCustomField {
  id: string;
  fieldKey: string;
  label: string;
  fieldType: CustomFieldType;
  options: string[];
  isRequired: boolean;
  defaultValue: string | null;
  sortOrder: number;
}

export type SegmentOperator =
  | 'eq'
  | 'neq'
  | 'contains'
  | 'not_contains'
  | 'gte'
  | 'lte'
  | 'is_empty'
  | 'not_empty';

export interface SegmentRule {
  field: string;
  operator: SegmentOperator;
  value?: string | number | boolean;
}

export interface ContactSegment {
  id: string;
  name: string;
  description: string | null;
  matchMode: 'all' | 'any';
  rules: SegmentRule[];
  estimatedCount?: number;
}

export interface ContactTimelineItem {
  id: string;
  noteId?: string;
  type: 'chat' | 'broadcast' | 'note' | 'audit';
  timestamp: string;
  title: string;
  description: string;
  meta?: Record<string, unknown>;
}

export interface DuplicateGroup {
  key: string;
  matchType: 'phone' | 'email';
  contacts: Array<{
    id: string;
    phone: string;
    name: string | null;
    email: string | null;
    tags: string[];
    leadScore: number;
    optInBroadcast: boolean;
    updatedAt: string;
  }>;
}

export interface ImportJobErrorSample {
  rowNumber: number;
  rawPhone?: string;
  reason: string;
}

export interface ContactImportJob {
  id: string;
  jobType: 'import' | 'export';
  status: 'queued' | 'processing' | 'completed' | 'failed';
  fileName: string | null;
  duplicateStrategy: 'skip' | 'update';
  targetGroup: string | null;
  totalRows: number;
  processedRows: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  failedCount: number;
  errorSamples: ImportJobErrorSample[];
  hasDownloadFile?: boolean;
  resultFilePath?: string | null;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface ImportPreviewResult {
  uploadedFileId: string;
  fileName: string;
  headers: string[];
  sampleRows: Record<string, string>[];
  suggestedMapping: Record<string, string>;
  estimatedTotalRows: number;
}

export interface DealItem {
  id: string;
  contactId: string;
  contactName: string | null;
  contactPhone: string | null;
  title: string;
  stage: string;
  valueAmount: number;
}

export interface PartnerOfferItem {
  id: string;
  contactId: string | null;
  contactName: string | null;
  contactPhone: string | null;
  erpPartnerCode: string;
  erpSalesPersonCode: string | null;
  rfmSegment: string | null;
  avgReorderCycleDays: number | null;
  daysSinceLastOrder: number | null;
  agingStatus: string;
  offerType: string;
  priorityScore: number;
  recommendedSkus: Array<{
    productCode: string;
    productName: string;
    qtyAvailable: number;
    basePrice: number;
    reason?: string;
  }>;
  reasoningSummary: string | null;
  suggestedMessage: string | null;
  status: string;
}

export interface PartnerOfferKpis {
  restock: number;
  crossSell: number;
  winBack: number;
  holdAging: number;
}

export interface SyncWebhookConfig {
  webhookUrl: string;
  webhookSecret: string;
  hasWebhookSecret: boolean;
  maskedWebhookSecret: string;
  autoSync: boolean;
}

export const KANBAN_STAGES = [
  { id: 'new', label: 'Prospek Baru' },
  { id: 'qualified', label: 'Kualifikasi' },
  { id: 'proposal', label: 'Penawaran' },
  { id: 'won', label: 'Menang' },
  { id: 'lost', label: 'Kalah' },
] as const;

export function detectCustomerTypeClient(name?: string | null): 'institution' | 'person' {
  if (!name) return 'person';
  const instRegex =
    /\b(cv|pt|ud|fa|tb|pd|koperasi|yayasan|toko|agen|reseller|distributor|firma|klinik|sekolah|pondok|pesantren|masjid|lembaga|perkumpulan|grup|group|corp|inc|ltd)\b/i;
  return instRegex.test(name) ? 'institution' : 'person';
}

export const EXCLUDED_BLACKLIST_TAGS = new Set([
  'blacklist',
  'unsubscribed',
  'opt-out',
  'opt_out',
  'dnd',
]);

export function hasBlacklistTag(tags?: string[] | null): boolean {
  if (!tags) return false;
  return tags.some((t) => EXCLUDED_BLACKLIST_TAGS.has(t.trim().toLowerCase()));
}
