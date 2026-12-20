'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import type {
  ActionResult,
  ContactCustomField,
  ContactGroupItem,
  ContactImportJob,
  ContactItem,
  ContactSegment,
  ContactTimelineItem,
  CustomFieldType,
  DealItem,
  DuplicateGroup,
  PaginatedContactsResponse,
  PartnerOfferItem,
  PartnerOfferKpis,
  SegmentRule,
  SyncWebhookConfig,
} from './types';

function getServerApiBaseUrl(): string {
  return (
    process.env.INTERNAL_API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:3001/api/v1'
  ).replace(/\/$/, '');
}

async function getServerSessionHeaders(): Promise<{
  headers: Record<string, string>;
  hasAuth: boolean;
}> {
  const cookieStore = await cookies();
  const token = cookieStore.get('crm_access_token')?.value ?? '';
  const tenantId = cookieStore.get('crm_tenant_id')?.value ?? '';

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (tenantId) headers['x-tenant-id'] = tenantId;

  return { headers, hasAuth: Boolean(token && tenantId) };
}

function normalizeErrorMessage(status: number, rawMessage?: string | string[]): string {
  const msg = Array.isArray(rawMessage) ? rawMessage.join(', ') : rawMessage ?? '';
  if (status === 401) {
    return 'Sesi Anda telah berakhir. Silakan muat ulang halaman atau masuk kembali.';
  }
  if (status === 403) {
    return msg || 'Peran akun Anda tidak memiliki izin untuk melakukan tindakan ini.';
  }
  if (status >= 500 && (!msg || /^internal server error$/i.test(msg.trim()))) {
    return 'Server sedang mengalami kendala saat memuat data kontak. Periksa log API atau pastikan migrasi database terbaru sudah dijalankan.';
  }
  if (msg) return msg;
  return 'Terjadi kendala saat memproses permintaan. Silakan coba lagi.';
}

async function serverApiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<ActionResult<T>> {
  const { headers: sessionHeaders, hasAuth } = await getServerSessionHeaders();
  if (!hasAuth) {
    return {
      ok: false,
      code: 'SESSION_MISSING',
      error: 'Sesi login server belum tersinkronisasi.',
    };
  }

  try {
    const response = await fetch(`${getServerApiBaseUrl()}${path}`, {
      ...options,
      headers: {
        ...sessionHeaders,
        ...(options.headers as Record<string, string> | undefined),
      },
      cache: 'no-store',
    });

    const text = await response.text();
    let parsed: unknown = {};
    if (text) {
      try {
        parsed = JSON.parse(text) as unknown;
      } catch {
        parsed = {};
      }
    }

    if (!response.ok) {
      const errObj = parsed as { message?: string | string[]; code?: string };
      if (response.status >= 500) {
        console.error('[contacts/actions] API error', {
          path,
          status: response.status,
          body: text.slice(0, 500),
        });
      }
      return {
        ok: false,
        code: errObj.code ?? `HTTP_${response.status}`,
        error: normalizeErrorMessage(response.status, errObj.message),
      };
    }

    return { ok: true, data: parsed as T };
  } catch {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: 'Tidak dapat terhubung ke server. Periksa koneksi jaringan Anda lalu coba lagi.',
    };
  }
}

export async function fetchContactsPageAction(params: {
  search?: string;
  tag?: string;
  active?: 'all' | 'true' | 'false';
  optIn?: 'all' | 'opt_in' | 'opt_out' | 'blacklisted';
  segmentId?: string;
  cursor?: string | null;
  limit?: number;
}): Promise<ActionResult<PaginatedContactsResponse>> {
  const qs = new URLSearchParams({ paginated: 'true', limit: String(params.limit ?? 50) });
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.tag && params.tag !== 'ALL') qs.set('tag', params.tag);
  if (params.active && params.active !== 'all') qs.set('active', params.active);
  if (params.optIn && params.optIn !== 'all') qs.set('optIn', params.optIn);
  if (params.segmentId) qs.set('segmentId', params.segmentId);
  if (params.cursor) qs.set('cursor', params.cursor);
  return serverApiFetch<PaginatedContactsResponse>(`/contacts?${qs.toString()}`);
}

export async function fetchContactsByGroupAction(
  tag?: string,
  limit = 200,
): Promise<ActionResult<PaginatedContactsResponse>> {
  return fetchContactsPageAction({ tag, limit });
}

export async function fetchContactGroupsAction(): Promise<ActionResult<ContactGroupItem[]>> {
  return serverApiFetch<ContactGroupItem[]>('/contacts/groups');
}

export async function createContactAction(payload: {
  phone: string;
  name?: string;
  email?: string;
  tags?: string[];
  customerType?: 'institution' | 'person';
  address?: string;
  region?: string;
  customFields?: Record<string, string | number | boolean | null>;
}): Promise<ActionResult<ContactItem>> {
  const res = await serverApiFetch<ContactItem>('/contacts', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.ok) revalidatePath('/contacts');
  return res;
}

export async function updateContactAction(
  id: string,
  payload: {
    phone?: string;
    name?: string;
    email?: string;
    tags?: string[];
    optInBroadcast?: boolean;
    optOutReason?: string | null;
    customerType?: 'institution' | 'person';
    address?: string;
    region?: string;
    customFields?: Record<string, string | number | boolean | null>;
    isActive?: boolean;
    inactiveReason?: string | null;
  },
): Promise<ActionResult<ContactItem>> {
  const res = await serverApiFetch<ContactItem>(`/contacts/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  if (res.ok) revalidatePath('/contacts');
  return res;
}

export async function deleteContactAction(
  id: string,
): Promise<ActionResult<{ deleted: boolean; id: string }>> {
  const res = await serverApiFetch<{ deleted: boolean; id: string }>(`/contacts/${id}`, {
    method: 'DELETE',
  });
  if (res.ok) revalidatePath('/contacts');
  return res;
}

export async function toggleContactOptInAction(id: string): Promise<ActionResult<ContactItem>> {
  const res = await serverApiFetch<ContactItem>(`/contacts/${id}/toggle-opt-in`, {
    method: 'POST',
  });
  if (res.ok) revalidatePath('/contacts');
  return res;
}

export async function bulkOptOutAction(payload: {
  contactIds: string[];
  optInBroadcast: boolean;
  reason?: string;
  addBlacklistTag?: boolean;
}): Promise<ActionResult<{ updated: number }>> {
  const res = await serverApiFetch<{ updated: number }>('/contacts/bulk-opt-out', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.ok) revalidatePath('/contacts');
  return res;
}

export async function bulkAssignGroupAction(payload: {
  contactIds: string[];
  groupName: string;
  mode?: 'add' | 'replace';
}): Promise<ActionResult<{ updated: number }>> {
  const res = await serverApiFetch<{ updated: number }>('/contacts/bulk-group', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.ok) revalidatePath('/contacts');
  return res;
}

export async function createGroupAction(payload: {
  name: string;
  parentId?: string | null;
  description?: string | null;
}): Promise<ActionResult<ContactGroupItem>> {
  const res = await serverApiFetch<ContactGroupItem>('/contacts/groups', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.ok) revalidatePath('/contacts');
  return res;
}

export async function updateGroupAction(
  id: string,
  payload: { name?: string; parentId?: string | null; description?: string | null },
): Promise<ActionResult<ContactGroupItem & { contactsUpdated?: number }>> {
  const res = await serverApiFetch<ContactGroupItem & { contactsUpdated?: number }>(
    `/contacts/groups/${id}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
  if (res.ok) revalidatePath('/contacts');
  return res;
}

export async function deleteGroupAction(
  id: string,
): Promise<ActionResult<{ deleted: boolean; releasedContacts: number }>> {
  const res = await serverApiFetch<{ deleted: boolean; releasedContacts: number }>(
    `/contacts/groups/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
  if (res.ok) revalidatePath('/contacts');
  return res;
}

export async function updateGroupMembersAction(
  groupId: string,
  payload: { action: 'move' | 'copy' | 'remove'; contactIds: string[] },
): Promise<ActionResult<{ updated: number }>> {
  const res = await serverApiFetch<{ updated: number }>(
    `/contacts/groups/${encodeURIComponent(groupId)}/members`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
  if (res.ok) revalidatePath('/contacts');
  return res;
}

// Custom Fields
export async function fetchCustomFieldsAction(): Promise<ActionResult<ContactCustomField[]>> {
  return serverApiFetch<ContactCustomField[]>('/contacts/custom-fields');
}

export async function createCustomFieldAction(payload: {
  fieldKey: string;
  label: string;
  fieldType: CustomFieldType;
  options?: string[];
  isRequired?: boolean;
  defaultValue?: string;
}): Promise<ActionResult<ContactCustomField>> {
  const res = await serverApiFetch<ContactCustomField>('/contacts/custom-fields', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.ok) revalidatePath('/contacts');
  return res;
}

export async function deleteCustomFieldAction(
  id: string,
): Promise<ActionResult<{ deleted: boolean }>> {
  const res = await serverApiFetch<{ deleted: boolean }>(`/contacts/custom-fields/${id}`, {
    method: 'DELETE',
  });
  if (res.ok) revalidatePath('/contacts');
  return res;
}

// Dynamic Segments
export async function fetchSegmentsAction(): Promise<ActionResult<ContactSegment[]>> {
  return serverApiFetch<ContactSegment[]>('/contacts/segments');
}

export async function previewSegmentAction(payload: {
  matchMode: 'all' | 'any';
  rules: SegmentRule[];
}): Promise<ActionResult<{ count: number; sample: Array<{ id: string; name: string | null; phone: string }> }>> {
  return serverApiFetch('/contacts/segments/preview', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function createSegmentAction(payload: {
  name: string;
  description?: string | null;
  matchMode: 'all' | 'any';
  rules: SegmentRule[];
}): Promise<ActionResult<ContactSegment>> {
  const res = await serverApiFetch<ContactSegment>('/contacts/segments', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.ok) revalidatePath('/contacts');
  return res;
}

export async function updateSegmentAction(
  id: string,
  payload: {
    name: string;
    description?: string | null;
    matchMode: 'all' | 'any';
    rules: SegmentRule[];
  },
): Promise<ActionResult<ContactSegment>> {
  const res = await serverApiFetch<ContactSegment>(`/contacts/segments/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  if (res.ok) revalidatePath('/contacts');
  return res;
}

export async function deleteSegmentAction(
  id: string,
): Promise<ActionResult<{ deleted: boolean }>> {
  const res = await serverApiFetch<{ deleted: boolean }>(`/contacts/segments/${id}`, {
    method: 'DELETE',
  });
  if (res.ok) revalidatePath('/contacts');
  return res;
}

// Duplicates & Merge
export async function fetchDuplicatesAction(): Promise<
  ActionResult<{ totalGroups: number; groups: DuplicateGroup[] }>
> {
  return serverApiFetch('/contacts/duplicates');
}

export async function mergeDuplicatesAction(payload: {
  primaryContactId: string;
  duplicateContactIds: string[];
}): Promise<ActionResult<{ mergedCount: number; contact: ContactItem }>> {
  const res = await serverApiFetch<{ mergedCount: number; contact: ContactItem }>(
    '/contacts/merge',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
  if (res.ok) revalidatePath('/contacts');
  return res;
}

// Timeline & Notes
export async function fetchContactTimelineAction(
  contactId: string,
  limit = 40,
): Promise<ActionResult<{ items: ContactTimelineItem[] }>> {
  return serverApiFetch(`/contacts/${contactId}/timeline?limit=${limit}`);
}

export async function addContactNoteAction(
  contactId: string,
  content: string,
): Promise<ActionResult<{ id: string; content: string; authorName: string; createdAt: string }>> {
  return serverApiFetch(`/contacts/${contactId}/notes`, {
    method: 'POST',
    body: JSON.stringify({ content }),
  });
}

export async function deleteContactNoteAction(
  contactId: string,
  noteId: string,
): Promise<ActionResult<{ deleted: boolean }>> {
  return serverApiFetch(`/contacts/${contactId}/notes/${noteId}`, {
    method: 'DELETE',
  });
}

// Import / Export Jobs
export async function enqueueImportJobAction(payload: {
  uploadedFileId: string;
  fileName: string;
  duplicateStrategy: 'skip' | 'update';
  targetGroup?: string;
  columnMapping: Record<string, string>;
}): Promise<ActionResult<ContactImportJob>> {
  return serverApiFetch<ContactImportJob>('/contacts/import-jobs', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchImportJobsAction(): Promise<ActionResult<ContactImportJob[]>> {
  return serverApiFetch<ContactImportJob[]>('/contacts/import-jobs');
}

export async function fetchImportJobDetailAction(
  jobId: string,
): Promise<ActionResult<ContactImportJob>> {
  return serverApiFetch<ContactImportJob>(`/contacts/import-jobs/${jobId}`);
}

export async function importCsvTextAction(payload: {
  csvContent: string;
  targetGroup?: string;
  duplicateStrategy: 'skip' | 'update';
}): Promise<
  ActionResult<{
    imported: number;
    created: number;
    updated: number;
    skipped: number;
    failed: number;
    errors: Array<{ rowNumber: number; rawPhone: string; reason: string }>;
  }>
> {
  const res = await serverApiFetch('/contacts/import-csv', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.ok) revalidatePath('/contacts');
  return res as ActionResult<{
    imported: number;
    created: number;
    updated: number;
    skipped: number;
    failed: number;
    errors: Array<{ rowNumber: number; rawPhone: string; reason: string }>;
  }>;
}

export async function triggerExportExcelJobAction(payload: {
  search?: string;
  tag?: string;
  active?: string;
  optIn?: string;
  segmentId?: string;
}): Promise<ActionResult<ContactImportJob>> {
  return serverApiFetch<ContactImportJob>('/contacts/export-jobs', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// Sync & Verify
export async function syncWaContactsAction(): Promise<
  ActionResult<{ syncedCount: number; instancesChecked: number }>
> {
  const res = await serverApiFetch<{ syncedCount: number; instancesChecked: number }>(
    '/contacts/sync-wa',
    { method: 'POST' },
  );
  if (res.ok) revalidatePath('/contacts');
  return res;
}

export async function verifyWaContactsAction(contactIds?: string[]): Promise<
  ActionResult<{
    ok: boolean;
    checkedCount: number;
    activeCount: number;
    invalidCount: number;
    message?: string;
  }>
> {
  const res = await serverApiFetch<{
    ok: boolean;
    checkedCount: number;
    activeCount: number;
    invalidCount: number;
    message?: string;
  }>('/contacts/verify-whatsapp', {
    method: 'POST',
    body: JSON.stringify(contactIds && contactIds.length > 0 ? { contactIds } : {}),
  });
  if (res.ok) revalidatePath('/contacts');
  return res;
}

export async function syncSysproContactsAction(): Promise<
  ActionResult<{
    ok: boolean;
    syncedCount: number;
    createdCount: number;
    updatedCount: number;
    skippedNoPhone: number;
    totalFetched?: number;
    message?: string;
  }>
> {
  const res = await serverApiFetch<{
    ok: boolean;
    syncedCount: number;
    createdCount: number;
    updatedCount: number;
    skippedNoPhone: number;
    totalFetched?: number;
    message?: string;
  }>('/contacts/sync-syspro', { method: 'POST' });
  if (res.ok) revalidatePath('/contacts');
  return res;
}

export async function fetchSyncWebhookAction(): Promise<ActionResult<SyncWebhookConfig>> {
  return serverApiFetch<SyncWebhookConfig>('/contacts/sync-webhook');
}

export async function updateSyncWebhookAction(payload: {
  webhookUrl?: string;
  webhookSecret?: string;
  autoSync?: boolean;
}): Promise<ActionResult<{ ok: boolean }>> {
  return serverApiFetch('/contacts/sync-webhook', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function pushSyncWebhookAction(payload: {
  group?: string;
  contactIds?: string[];
}): Promise<ActionResult<{ ok: boolean; pushedCount: number; message: string }>> {
  return serverApiFetch('/contacts/sync-webhook/push', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// Deals & Partner Offers
export async function fetchDealsAction(): Promise<ActionResult<DealItem[]>> {
  return serverApiFetch<DealItem[]>('/deals');
}

export async function moveDealStageAction(
  dealId: string,
  stage: string,
): Promise<ActionResult<DealItem>> {
  return serverApiFetch<DealItem>(`/deals/${dealId}`, {
    method: 'PATCH',
    body: JSON.stringify({ stage }),
  });
}

export async function fetchPartnerOffersAction(params: {
  offerType?: string;
  search?: string;
}): Promise<ActionResult<{ items: PartnerOfferItem[]; kpis: PartnerOfferKpis }>> {
  const qs = new URLSearchParams();
  if (params.offerType) qs.set('offer_type', params.offerType);
  if (params.search?.trim()) qs.set('search', params.search.trim());
  return serverApiFetch(`/partner-offers?${qs.toString()}`);
}

export async function recalculatePartnerOffersAction(): Promise<
  ActionResult<{ skipped?: boolean; reason?: string; processed?: number }>
> {
  return serverApiFetch('/partner-offers/recalculate', { method: 'POST' });
}
