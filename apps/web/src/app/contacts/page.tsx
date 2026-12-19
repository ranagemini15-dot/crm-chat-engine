'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { useUiFeedback } from '@/components/UiFeedback';
import {
  ArrowLeft,
  Briefcase,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  Folder,
  FolderPlus,
  Megaphone,
  MessageSquare,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  User,
  UserMinus,
  Users,
  Webhook,
  X,
  XCircle,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { EmptyState } from '@/components/EmptyState';
import { PasswordInput } from '@/components/PasswordInput';
import { TableSkeleton } from '@/components/TableSkeleton';
import { API_BASE_URL, apiFetch } from '@/lib/api';

interface ContactItem {
  id: string;
  phone: string;
  name: string | null;
  email: string | null;
  tags: string[];
  leadScore: number;
  optInBroadcast: boolean;
  isActive?: boolean;
  inactiveReason?: string | null;
  consecutiveFailCount?: number;
  metadata?: {
    customerType?: 'institution' | 'person';
    address?: string | null;
    region?: string | null;
    waCheck?: {
      validFormat?: boolean;
      exists?: boolean | null;
      checkedAt?: string;
    };
  };
}

interface ContactGroupItem {
  id: string;
  name: string;
  parentId: string | null;
  description: string | null;
  memberCount: number;
}

function normalizePhoneDigits(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, '');
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  return digits;
}

function detectCustomerType(name?: string | null): 'institution' | 'person' {
  if (!name) return 'person';
  const instRegex =
    /\b(cv|pt|ud|fa|tb|pd|koperasi|yayasan|toko|agen|reseller|distributor|firma|klinik|sekolah|pondok|pesantren|masjid|lembaga|perkumpulan|grup|group|corp|inc|ltd)\b/i;
  return instRegex.test(name) ? 'institution' : 'person';
}

interface DealItem {
  id: string;
  contactId: string;
  contactName: string | null;
  contactPhone: string | null;
  title: string;
  stage: string;
  valueAmount: number;
}

const KANBAN_STAGES = [
  { id: 'new', label: 'Prospek Baru' },
  { id: 'qualified', label: 'Kualifikasi' },
  { id: 'proposal', label: 'Penawaran' },
  { id: 'won', label: 'Menang' },
  { id: 'lost', label: 'Kalah' },
];

export default function ContactsAndSalesPage() {
  const { alertDialog, confirmDialog, toast } = useUiFeedback();
  const [tab, setTab] = useState<'contacts' | 'pipeline' | 'offers'>('contacts');
  const [offersList, setOffersList] = useState<
    Array<{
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
    }>
  >([]);
  const [offerKpis, setOfferKpis] = useState({ restock: 0, crossSell: 0, winBack: 0, holdAging: 0 });
  const [offerTypeFilter, setOfferTypeFilter] = useState('');
  const [offerSearch, setOfferSearch] = useState('');
  const [offersLoading, setOffersLoading] = useState(false);
  const [offerRecalculating, setOfferRecalculating] = useState(false);
  const [selectedOffer, setSelectedOffer] = useState<(typeof offersList)[number] | null>(null);
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [groupsList, setGroupsList] = useState<ContactGroupItem[]>([]);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [groupSidebarCollapsed, setGroupSidebarCollapsed] = useState(false);
  const [activeFilter, setActiveFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [deals, setDeals] = useState<DealItem[]>([]);
  const [search, setSearch] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<string>('ALL');
  const [syncingWa, setSyncingWa] = useState(false);
  const [verifyingWa, setVerifyingWa] = useState(false);
  const [notice, setNotice] = useState('');
  const [selectedContact, setSelectedContact] = useState<ContactItem | null>(null);
  const [detailTab, setDetailTab] = useState<'overview' | 'deals'>('overview');

  // Edit Grup dual-pane state
  const [editingGroup, setEditingGroup] = useState<ContactGroupItem | null>(null);
  const [editGroupName, setEditGroupName] = useState('');
  const [editGroupParentId, setEditGroupParentId] = useState('');
  const [editGroupDesc, setEditGroupDesc] = useState('');
  const [savingGroup, setSavingGroup] = useState(false);
  const [leftSearch, setLeftSearch] = useState('');
  const [rightSearch, setRightSearch] = useState('');
  const [leftSelected, setLeftSelected] = useState<string[]>([]);
  const [rightSelected, setRightSelected] = useState<string[]>([]);
  const [groupMembersBusy, setGroupMembersBusy] = useState(false);

  // Bulk selection & group management
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkGroupTarget, setBulkGroupTarget] = useState('');
  const [bulkGroupMode, setBulkGroupMode] = useState<'select' | 'new'>('select');
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [newGroupModalName, setNewGroupModalName] = useState('');
  const [newGroupParentId, setNewGroupParentId] = useState('');

  // Excel / CSV Import
  const [showCsv, setShowCsv] = useState(false);
  const [importMode, setImportMode] = useState<'file' | 'csv'>('file');
  const [importFileName, setImportFileName] = useState('');
  const [importTargetGroup, setImportTargetGroup] = useState('');
  const [importRows, setImportRows] = useState<
    Array<{ phone: string; name?: string; email?: string; tags?: string[] }>
  >([]);
  const [importing, setImporting] = useState(false);
  const [csvText, setCsvText] = useState(
    'phone,name,email,tags\n6281234567890,Budi Santoso,budi@toko.id,vip;promo',
  );

  // Syspro / External Webhook Contact Sync
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [autoSync, setAutoSync] = useState(false);
  const [syncSaving, setSyncSaving] = useState(false);
  const [pushingSync, setPushingSync] = useState(false);
  const [syncingSyspro, setSyncingSyspro] = useState(false);
  const [copiedId, setCopiedId] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  const [newName, setNewName] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newRegion, setNewRegion] = useState('');
  const [newGroups, setNewGroups] = useState<string[]>([]);
  const [newGroup, setNewGroup] = useState('');
  const [newGroupMode, setNewGroupMode] = useState<'select' | 'new'>('select');
  const [newCustomerType, setNewCustomerType] = useState<'institution' | 'person'>('person');
  const [newCustomerTypeManual, setNewCustomerTypeManual] = useState(false);

  // Edit Contact inside Detail Drawer
  const [editPhone, setEditPhone] = useState('');
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editRegion, setEditRegion] = useState('');
  const [editGroups, setEditGroups] = useState<string[]>([]);
  const [editGroupInput, setEditGroupInput] = useState('');
  const [editCustomerType, setEditCustomerType] = useState<'institution' | 'person'>('person');
  const [savingContact, setSavingContact] = useState(false);

  useEffect(() => {
    if (selectedContact) {
      setEditPhone(selectedContact.phone ? `+${selectedContact.phone}` : '');
      setEditName(selectedContact.name || '');
      setEditEmail(selectedContact.email || '');
      setEditAddress(selectedContact.metadata?.address || '');
      setEditRegion(selectedContact.metadata?.region || '');
      setEditGroups(
        (selectedContact.tags ?? []).filter((t) => t && !t.startsWith('offer:')),
      );
      setEditGroupInput('');
      setEditCustomerType(
        selectedContact.metadata?.customerType ?? detectCustomerType(selectedContact.name),
      );
    }
  }, [selectedContact?.id]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const q = new URLSearchParams(window.location.search).get('search');
      if (q) setSearch(q);
    }
  }, []);

  const loadAll = async () => {
    const [cRes, dRes, gRes] = await Promise.all([
      apiFetch<ContactItem[]>(`/contacts${search ? `?search=${encodeURIComponent(search)}` : ''}`),
      apiFetch<DealItem[]>('/deals'),
      apiFetch<ContactGroupItem[]>('/contacts/groups').catch(() => [] as ContactGroupItem[]),
    ]);
    setContacts(cRes);
    setDeals(dRes);
    setGroupsList(gRes);
  };

  useEffect(() => {
    void loadAll();
  }, [search]);

  const loadOffers = async () => {
    setOffersLoading(true);
    try {
      const qs = new URLSearchParams();
      if (offerTypeFilter) qs.set('offer_type', offerTypeFilter);
      if (offerSearch.trim()) qs.set('search', offerSearch.trim());
      const res = await apiFetch<{
        items: typeof offersList;
        kpis: typeof offerKpis;
      }>(`/partner-offers?${qs.toString()}`);
      setOffersList(res.items ?? []);
      setOfferKpis(res.kpis ?? { restock: 0, crossSell: 0, winBack: 0, holdAging: 0 });
    } catch {
      setOffersList([]);
    } finally {
      setOffersLoading(false);
    }
  };

  useEffect(() => {
    if (tab === 'offers') {
      void loadOffers();
    }
  }, [tab, offerTypeFilter, offerSearch]);

  const handleSyncFromSyspro = async () => {
    setSyncingSyspro(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        syncedCount: number;
        createdCount: number;
        updatedCount: number;
        skippedNoPhone: number;
        totalFetched?: number;
        message?: string;
      }>('/contacts/sync-syspro', { method: 'POST' });

      if (!res.ok) {
        await alertDialog({
          variant: 'warning',
          title: 'Gagal Tarik Customer SYSPRO',
          message:
            res.message ||
            'Pastikan Konektor SYSPRO Web ERP sudah dikonfigurasi & aktif di menu Pengaturan.',
        });
        return;
      }

      await loadAll();
      await alertDialog({
        variant: 'success',
        title: 'Sinkronisasi Customer SYSPRO Selesai',
        message: `${res.createdCount} customer baru ditambahkan, ${res.updatedCount} kontak diperbarui (total ${res.totalFetched ?? res.syncedCount} partner dari SYSPRO).${res.skippedNoPhone > 0 ? ` ${res.skippedNoPhone} partner dilewati karena belum memiliki nomor HP/WA.` : ''}`,
      });
    } catch (err) {
      await alertDialog({
        variant: 'error',
        title: 'Gagal Tarik Customer SYSPRO',
        message: err instanceof Error ? err.message : 'Terjadi kesalahan saat sinkronisasi.',
      });
    } finally {
      setSyncingSyspro(false);
    }
  };

  const handleToggleOptIn = async (id: string) => {
    await apiFetch(`/contacts/${id}/toggle-opt-in`, { method: 'POST' });
    await loadAll();
  };

  const handleImportCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    setImporting(true);
    try {
      const payload =
        importMode === 'file'
          ? { rows: importRows, targetGroup: importTargetGroup.trim() || undefined }
          : { csvContent: csvText, targetGroup: importTargetGroup.trim() || undefined };
      const res = await apiFetch<{ imported: number }>('/contacts/import-csv', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setShowCsv(false);
      setImportRows([]);
      setImportFileName('');
      await loadAll();
      await alertDialog({
        variant: 'success',
        title: 'Import Kontak Berhasil',
        message: `${res.imported} kontak berhasil diimpor${importTargetGroup.trim() ? ` ke grup "${importTargetGroup.trim()}"` : ''}.`,
      });
    } catch (err) {
      await alertDialog({
        variant: 'error',
        title: 'Gagal Import Kontak',
        message: err instanceof Error ? err.message : 'Pastikan format Excel/CSV valid.',
      });
    } finally {
      setImporting(false);
    }
  };

  const handleExcelFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFileName(file.name);
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const firstSheet = workbook.SheetNames[0];
    if (!firstSheet) return;
    const sheet = workbook.Sheets[firstSheet];
    const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

    const normalized = jsonRows
      .map((row) => {
        const lowerMap: Record<string, string> = {};
        for (const [k, v] of Object.entries(row)) {
          lowerMap[k.trim().toLowerCase()] = String(v ?? '').trim();
        }
        const rawPhone =
          lowerMap.phone ||
          lowerMap.telepon ||
          lowerMap.no_hp ||
          lowerMap.nomor ||
          lowerMap.hp ||
          lowerMap.wa ||
          lowerMap.whatsapp ||
          Object.values(lowerMap)[0] ||
          '';
        const phone = rawPhone.replace(/[^0-9]/g, '');
        const name = lowerMap.name || lowerMap.nama || lowerMap.pelanggan || '';
        const email = lowerMap.email || '';
        const rawTags = lowerMap.tags || lowerMap.grup || lowerMap.group || '';
        const tags = rawTags
          ? rawTags
              .split(/[;|,]/)
              .map((t) => t.trim())
              .filter(Boolean)
          : [];
        return { phone, name: name || undefined, email: email || undefined, tags };
      })
      .filter((r) => r.phone.length >= 7);

    setImportRows(normalized);
  };

  const handleDownloadTemplate = () => {
    const ws = XLSX.utils.json_to_sheet([
      { phone: '6281234567890', name: 'Budi Santoso', email: 'budi@toko.id', grup: 'Reseller;VIP' },
      { phone: '6289876543210', name: 'Siti Aminah', email: 'siti@toko.id', grup: 'Pelanggan Baru' },
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template_Kontak');
    XLSX.writeFile(wb, 'template-import-kontak-crm.xlsx');
  };

  const handleExportExcel = () => {
    const source =
      selectedIds.length > 0
        ? visibleContacts.filter((c) => selectedIds.includes(c.id))
        : visibleContacts;
    const rows = source.map((c) => ({
      phone: c.phone,
      name: c.name ?? '',
      email: c.email ?? '',
      grup: c.tags.join(';'),
      lead_score: c.leadScore,
      izin_broadcast: c.optInBroadcast ? 'YA' : 'TIDAK',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Kontak_CRM');
    XLSX.writeFile(wb, `kontak-crm-${selectedGroup.toLowerCase()}.xlsx`);
    toast(`${rows.length} kontak diekspor ke Excel.`, 'success');
  };

  const handleBulkAssignGroup = async () => {
    if (!bulkGroupTarget.trim() || selectedIds.length === 0) return;
    const res = await apiFetch<{ updated: number }>('/contacts/bulk-group', {
      method: 'POST',
      body: JSON.stringify({
        contactIds: selectedIds,
        groupName: bulkGroupTarget.trim(),
        mode: 'add',
      }),
    });
    setSelectedIds([]);
    setBulkGroupTarget('');
    await loadAll();
    toast(`${res.updated} kontak ditambahkan ke grup.`, 'success');
  };

  const openSyncModal = async () => {
    setShowSyncModal(true);
    try {
      const cfg = await apiFetch<{
        webhookUrl: string;
        webhookSecret: string;
        autoSync: boolean;
      }>('/contacts/sync-webhook');
      setWebhookUrl(cfg.webhookUrl || '');
      setWebhookSecret(cfg.webhookSecret || '');
      setAutoSync(cfg.autoSync);
    } catch {
      // ignore
    }
  };

  const handleSaveSyncWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    setSyncSaving(true);
    try {
      await apiFetch('/contacts/sync-webhook', {
        method: 'PATCH',
        body: JSON.stringify({ webhookUrl, webhookSecret, autoSync }),
      });
      toast('Pengaturan Webhook Sinkronisasi Kontak disimpan.', 'success');
    } finally {
      setSyncSaving(false);
    }
  };

  const handlePushSyncNow = async () => {
    setPushingSync(true);
    try {
      const res = await apiFetch<{ ok: boolean; pushedCount: number; message: string }>(
        '/contacts/sync-webhook/push',
        {
          method: 'POST',
          body: JSON.stringify({
            group: selectedGroup,
            contactIds: selectedIds.length > 0 ? selectedIds : undefined,
          }),
        },
      );
      await alertDialog({
        variant: res.ok ? 'success' : 'warning',
        title: res.ok ? 'Sinkronisasi ke Aplikasi Utama Berhasil' : 'Sinkronisasi Belum Berhasil',
        message: res.message,
      });
    } finally {
      setPushingSync(false);
    }
  };

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanDigits = normalizePhoneDigits(newPhone);
    if (cleanDigits.length < 9) {
      toast('Nomor telepon minimal 9 digit (contoh: 0856... atau +62856...).', 'error');
      return;
    }
    const extraGroups = newGroup
      .split(';')
      .map((g) => g.trim())
      .filter(Boolean);
    const combinedGroups = Array.from(new Set([...newGroups, ...extraGroups]));
    await apiFetch('/contacts', {
      method: 'POST',
      body: JSON.stringify({
        phone: cleanDigits,
        name: newName.trim(),
        tags: combinedGroups,
        customerType: newCustomerType,
        address: newAddress.trim() || undefined,
        region: newRegion.trim() || undefined,
      }),
    });
    setShowAdd(false);
    setNewPhone('');
    setNewName('');
    setNewAddress('');
    setNewRegion('');
    setNewGroups([]);
    setNewGroup('');
    setNewGroupMode('select');
    setNewCustomerType('person');
    setNewCustomerTypeManual(false);
    toast('Kontak baru berhasil ditambahkan.', 'success');
    await loadAll();
  };

  const handleSaveContactEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedContact) return;
    const cleanDigits = normalizePhoneDigits(editPhone);
    if (cleanDigits.length < 9) {
      toast('Nomor telepon minimal 9 digit (contoh: 0856... atau +62856...).', 'error');
      return;
    }
    setSavingContact(true);
    try {
      const systemTags = (selectedContact.tags ?? []).filter((t) => t.startsWith('offer:'));
      const nextTags = Array.from(new Set([...systemTags, ...editGroups]));
      const updated = await apiFetch<ContactItem>(`/contacts/${selectedContact.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          phone: cleanDigits,
          name: editName.trim() || undefined,
          email: editEmail.trim() || undefined,
          address: editAddress.trim(),
          region: editRegion.trim(),
          tags: nextTags,
          customerType: editCustomerType,
        }),
      });
      setSelectedContact(updated);
      toast('Data kontak berhasil diperbarui.', 'success');
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memperbarui kontak.', 'error');
    } finally {
      setSavingContact(false);
    }
  };

  const handleSyncFromWa = async () => {
    setSyncingWa(true);
    setNotice('');
    try {
      const res = await apiFetch<{ syncedCount: number; instancesChecked: number }>(
        '/contacts/sync-wa',
        { method: 'POST' },
      );
      setNotice(
        `Berhasil menarik ${res.syncedCount} kontak dari ${res.instancesChecked} perangkat WhatsApp.`,
      );
      await loadAll();
    } finally {
      setSyncingWa(false);
    }
  };

  const handleVerifyWhatsApp = async (contactIds?: string[]) => {
    setVerifyingWa(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        checkedCount: number;
        activeCount: number;
        invalidCount: number;
        message?: string;
      }>('/contacts/verify-whatsapp', {
        method: 'POST',
        body: JSON.stringify(contactIds && contactIds.length > 0 ? { contactIds } : {}),
      });
      if (!res.ok) {
        await alertDialog({
          variant: 'warning',
          title: 'Verifikasi Nomor WA Gagal',
          message:
            res.message || 'Pastikan minimal 1 perangkat WhatsApp sedang Terhubung (Online).',
        });
        return;
      }
      await loadAll();
      await alertDialog({
        variant: 'success',
        title: 'Verifikasi Nomor WhatsApp Selesai',
        message: `${res.checkedCount} kontak diperiksa: ${res.activeCount} terdaftar aktif di WhatsApp, ${res.invalidCount} tidak terdaftar / format salah.`,
      });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memverifikasi nomor WA.', 'error');
    } finally {
      setVerifyingWa(false);
    }
  };

  const openEditGroup = (group: ContactGroupItem) => {
    setEditingGroup(group);
    setEditGroupName(group.name);
    setEditGroupParentId(group.parentId ?? '');
    setEditGroupDesc(group.description ?? '');
    setLeftSearch('');
    setRightSearch('');
    setLeftSelected([]);
    setRightSelected([]);
  };

  const handleSaveGroupInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGroup || !editGroupName.trim()) return;
    setSavingGroup(true);
    try {
      const updated = await apiFetch<ContactGroupItem & { contactsUpdated?: number }>(
        `/contacts/groups/${editingGroup.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            name: editGroupName.trim(),
            parentId: editGroupParentId || null,
            description: editGroupDesc.trim() || null,
          }),
        },
      );
      if (selectedGroup === editingGroup.name) setSelectedGroup(updated.name);
      setEditingGroup({
        ...editingGroup,
        name: updated.name,
        parentId: updated.parentId,
        description: updated.description,
      });
      toast('Informasi grup berhasil disimpan.', 'success');
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyimpan grup.', 'error');
    } finally {
      setSavingGroup(false);
    }
  };

  const handleGroupMembersAction = async (
    action: 'move' | 'copy' | 'remove',
    targetIds: string[],
  ) => {
    if (!editingGroup || targetIds.length === 0) return;
    setGroupMembersBusy(true);
    try {
      const res = await apiFetch<{ updated: number }>(
        `/contacts/groups/${editingGroup.id}/members`,
        {
          method: 'POST',
          body: JSON.stringify({ action, contactIds: targetIds }),
        },
      );
      if (action === 'remove') setLeftSelected([]);
      else setRightSelected([]);
      toast(
        action === 'remove'
          ? `${res.updated} anggota dikeluarkan dari grup (kontak tetap ada di buku kontak).`
          : action === 'move'
            ? `${res.updated} kontak dipindahkan ke grup ${editingGroup.name}.`
            : `${res.updated} kontak disalin ke grup ${editingGroup.name}.`,
        'success',
      );
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memperbarui anggota grup.', 'error');
    } finally {
      setGroupMembersBusy(false);
    }
  };

  const handleCreateGroupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupModalName.trim()) return;
    try {
      await apiFetch('/contacts/groups', {
        method: 'POST',
        body: JSON.stringify({
          name: newGroupModalName.trim(),
          parentId: newGroupParentId || null,
        }),
      });
      setShowCreateGroup(false);
      setNewGroupModalName('');
      setNewGroupParentId('');
      toast('Grup baru berhasil dibuat.', 'success');
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal membuat grup.', 'error');
    }
  };

  const handleDeleteGroup = async (group: ContactGroupItem) => {
    const ok = await confirmDialog({
      title: 'Hapus Grup Kontak',
      message: `Hapus grup "${group.name}"? Kontak di dalam grup ini TIDAK akan dihapus dan akan dirilis menjadi tanpa grup (-).`,
      confirmLabel: 'Hapus Grup',
    });
    if (!ok) return;
    await apiFetch(`/contacts/groups/${encodeURIComponent(group.id)}`, { method: 'DELETE' });
    if (selectedGroup === group.name) setSelectedGroup('ALL');
    if (editingGroup?.id === group.id) setEditingGroup(null);
    toast(`Grup "${group.name}" dihapus dan anggotanya dirilis tanpa grup (-).`, 'success');
    await loadAll();
  };

  const handleToggleContactActive = async (c: ContactItem, nextActive: boolean) => {
    try {
      const updated = await apiFetch<ContactItem>(`/contacts/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          isActive: nextActive,
          inactiveReason: nextActive ? null : 'Dinonaktifkan manual (nomor salah / gagal kirim)',
        }),
      });
      if (selectedContact?.id === c.id) setSelectedContact(updated);
      toast(
        nextActive ? `${c.name || c.phone} diaktifkan kembali.` : `${c.name || c.phone} dinonaktifkan.`,
        'success',
      );
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengubah status kontak.', 'error');
    }
  };

  const handleDeleteContact = async (c: ContactItem) => {
    const ok = await confirmDialog({
      title: 'Hapus Kontak',
      message: `Hapus kontak "${c.name || '+' + c.phone}"? Data dihapus secara soft delete dan tercatat di audit trail.`,
      confirmLabel: 'Hapus Kontak',
    });
    if (!ok) return;
    try {
      await apiFetch(`/contacts/${c.id}`, { method: 'DELETE' });
      if (selectedContact?.id === c.id) setSelectedContact(null);
      toast('Kontak berhasil dihapus.', 'success');
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus kontak.', 'error');
    }
  };

  const groupMap = new Map<string, number>();
  for (const c of contacts) {
    for (const tag of c.tags) {
      if (tag && !tag.startsWith('offer:')) {
        groupMap.set(tag, (groupMap.get(tag) ?? 0) + 1);
      }
    }
  }
  const mergedGroups: ContactGroupItem[] =
    groupsList.length > 0
      ? groupsList.map((g) => ({ ...g, memberCount: groupMap.get(g.name) ?? g.memberCount ?? 0 }))
      : Array.from(groupMap.entries()).map(([name, count]) => ({
          id: name,
          name,
          parentId: null,
          description: null,
          memberCount: count,
        }));

  const groupEntries: Array<[string, number]> = mergedGroups
    .map((g): [string, number] => [g.name, g.memberCount])
    .sort((a, b) => a[0].localeCompare(b[0]));

  const childrenByParent = new Map<string, ContactGroupItem[]>();
  const rootGroups: ContactGroupItem[] = [];
  const validGroupIds = new Set(mergedGroups.map((g) => g.id));
  for (const g of mergedGroups) {
    if (g.parentId && validGroupIds.has(g.parentId)) {
      const list = childrenByParent.get(g.parentId) ?? [];
      list.push(g);
      childrenByParent.set(g.parentId, list);
    } else {
      rootGroups.push(g);
    }
  }

  const groupById = new Map(mergedGroups.map((g) => [g.id, g]));
  const groupByName = new Map(mergedGroups.map((g) => [g.name, g]));

  const getSubtreeGroupNames = (groupId: string): Set<string> => {
    const names = new Set<string>();
    const stack = [groupId];
    const visited = new Set<string>();
    while (stack.length > 0) {
      const currId = stack.pop()!;
      if (visited.has(currId)) continue;
      visited.add(currId);
      const grp = groupById.get(currId);
      if (grp) names.add(grp.name);
      for (const child of childrenByParent.get(currId) ?? []) {
        stack.push(child.id);
      }
    }
    return names;
  };

  const getGroupTotalCount = (groupId: string): number => {
    const subtreeNames = getSubtreeGroupNames(groupId);
    if (subtreeNames.size === 0) return 0;
    let count = 0;
    for (const c of contacts) {
      if (c.tags.some((t) => subtreeNames.has(t))) count++;
    }
    return count;
  };

  const searchTerms = search
    .split(';')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  const selectedGroupObj =
    selectedGroup !== 'ALL' && selectedGroup !== '__NONE__'
      ? groupByName.get(selectedGroup)
      : undefined;
  const selectedSubtreeNames = selectedGroupObj
    ? getSubtreeGroupNames(selectedGroupObj.id)
    : null;

  const visibleContacts = contacts.filter((c) => {
    if (selectedGroup === '__NONE__') {
      if (c.tags.filter((t) => !t.startsWith('offer:')).length > 0) return false;
    } else if (selectedGroup !== 'ALL') {
      if (selectedSubtreeNames) {
        if (!c.tags.some((t) => selectedSubtreeNames.has(t))) return false;
      } else if (!c.tags.includes(selectedGroup)) {
        return false;
      }
    }

    if (activeFilter === 'active' && c.isActive === false) return false;
    if (activeFilter === 'inactive' && c.isActive !== false) return false;

    if (searchTerms.length > 0) {
      const haystack = [c.name ?? '', c.phone, c.email ?? '', ...c.tags].join(' ').toLowerCase();
      if (!searchTerms.some((term) => haystack.includes(term))) return false;
    }
    return true;
  });

  const handleMoveStage = async (dealId: string, stage: string) => {
    await apiFetch(`/deals/${dealId}`, {
      method: 'PATCH',
      body: JSON.stringify({ stage }),
    });
    await loadAll();
  };

  const contactDeals = selectedContact
    ? deals.filter((d) => d.contactId === selectedContact.id)
    : [];

  return (
    <AppShell
      title="Kontak & Sales"
      action={
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleSyncFromWa}
            disabled={syncingWa}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncingWa ? 'animate-spin' : ''}`} />
            {syncingWa ? 'Menarik Kontak...' : 'Tarik Kontak dari WA'}
          </button>
          <button
            type="button"
            onClick={() => void handleVerifyWhatsApp(selectedIds.length > 0 ? selectedIds : undefined)}
            disabled={verifyingWa}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
          >
            <ShieldCheck className={`h-3.5 w-3.5 ${verifyingWa ? 'animate-pulse' : ''}`} />
            {verifyingWa
              ? 'Memeriksa WA...'
              : selectedIds.length > 0
                ? `Cek WA (${selectedIds.length})`
                : 'Cek Nomor WA'}
          </button>
          <button
            type="button"
            onClick={() => {
              setImportTargetGroup(selectedGroup !== 'ALL' ? selectedGroup : '');
              setShowCsv(true);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
          >
            <Upload className="h-3.5 w-3.5" />
            Import Excel / CSV
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
          >
            <Download className="h-3.5 w-3.5" />
            Export Excel
          </button>
          <button
            type="button"
            onClick={() => setShowCreateGroup(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            Buat Grup
          </button>
          <button
            type="button"
            onClick={() => void openSyncModal()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-700 hover:bg-blue-100"
          >
            <Webhook className="h-3.5 w-3.5" />
            Sync Syspro / Webhook
          </button>
          <button
            onClick={() => {
              setNewGroup(selectedGroup !== 'ALL' ? selectedGroup : '');
              setShowAdd(true);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-white hover:bg-primary-hover"
          >
            <Plus className="h-4 w-4" />
            Tambah Kontak
          </button>
        </div>
      }
    >
      {notice && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          {notice}
        </div>
      )}
      <div className="mb-5 flex gap-2">
        <button
          onClick={() => setTab('contacts')}
          className={`rounded-lg px-4 py-2 text-xs font-semibold ${
            tab === 'contacts'
              ? 'bg-primary text-primary-foreground'
              : 'border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
          }`}
        >
          Buku Kontak ({contacts.length})
        </button>
        <button
          onClick={() => setTab('pipeline')}
          className={`rounded-lg px-4 py-2 text-xs font-semibold ${
            tab === 'pipeline'
              ? 'bg-primary text-primary-foreground'
              : 'border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
          }`}
        >
          Pipeline Sales ({deals.length})
        </button>
        <button
          onClick={() => setTab('offers')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold ${
            tab === 'offers'
              ? 'bg-primary text-primary-foreground'
              : 'border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
          Peluang Penawaran
        </button>
      </div>

      {tab === 'contacts' ? (
        editingGroup ? (
          /* Dual-Pane Edit Grup View */
          <div className="space-y-5">
            <div>
              <button
                type="button"
                onClick={() => setEditingGroup(null)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
                Kembali ke Buku Kontak
              </button>
              <div className="mt-2 flex items-center gap-2.5">
                <FolderPlus className="h-5 w-5 text-emerald-600" strokeWidth={1.75} />
                <h2 className="font-heading text-lg font-bold text-slate-900">
                  Edit Grup: {editingGroup.name}
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Ubah informasi grup, atur induk grup (parent), serta tambah, pindahkan, atau keluarkan anggota grup.
              </p>
            </div>

            <form
              onSubmit={handleSaveGroupInfo}
              className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
            >
              <div className="mb-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Informasi Grup
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
                <div className="md:col-span-4">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Nama Grup
                  </label>
                  <input
                    required
                    value={editGroupName}
                    onChange={(e) => setEditGroupName(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="md:col-span-3">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Induk Grup (Parent)
                  </label>
                  <select
                    value={editGroupParentId}
                    onChange={(e) => setEditGroupParentId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-500"
                  >
                    <option value="">-- Tidak Ada (Root) --</option>
                    {mergedGroups
                      .filter((g) => g.id !== editingGroup.id)
                      .map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="md:col-span-3">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Deskripsi (Opsional)
                  </label>
                  <input
                    value={editGroupDesc}
                    onChange={(e) => setEditGroupDesc(e.target.value)}
                    placeholder="Catatan atau keterangan grup..."
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="md:col-span-2">
                  <button
                    type="submit"
                    disabled={savingGroup}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {savingGroup ? 'Menyimpan...' : 'Simpan'}
                  </button>
                </div>
              </div>
            </form>

            {(() => {
              const currentMembers = contacts.filter((c) => c.tags.includes(editingGroup.name));
              const availableContacts = contacts.filter((c) => !c.tags.includes(editingGroup.name));
              const filteredLeft = currentMembers.filter((c) => {
                if (!leftSearch.trim()) return true;
                const q = leftSearch.toLowerCase();
                return (c.name ?? '').toLowerCase().includes(q) || c.phone.includes(q);
              });
              const filteredRight = availableContacts.filter((c) => {
                if (!rightSearch.trim()) return true;
                const q = rightSearch.toLowerCase();
                return (
                  (c.name ?? '').toLowerCase().includes(q) ||
                  c.phone.includes(q) ||
                  c.tags.join(' ').toLowerCase().includes(q)
                );
              });

              return (
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                  {/* Left Pane: Anggota Grup Saat Ini */}
                  <div className="flex flex-col rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                          <Users className="h-4 w-4 text-emerald-600" strokeWidth={1.75} />
                          Anggota Grup Saat Ini
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Mengeluarkan anggota tidak menghapus kontak dari buku kontak.
                        </p>
                      </div>
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-emerald-700">
                        {currentMembers.length} Anggota
                      </span>
                    </div>

                    <div className="relative mt-3">
                      <Search className="pointer-events-none absolute start-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                      <input
                        value={leftSearch}
                        onChange={(e) => setLeftSearch(e.target.value)}
                        placeholder="Cari anggota di grup ini..."
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pe-3 ps-8 text-xs outline-none focus:border-emerald-500 focus:bg-white"
                      />
                    </div>

                    <div className="mt-3 flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs">
                      <label className="flex items-center gap-2 font-medium text-slate-700">
                        <input
                          type="checkbox"
                          checked={
                            filteredLeft.length > 0 &&
                            filteredLeft.every((c) => leftSelected.includes(c.id))
                          }
                          onChange={(e) =>
                            setLeftSelected(
                              e.target.checked ? filteredLeft.map((c) => c.id) : [],
                            )
                          }
                          className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600"
                        />
                        Pilih Semua yang Tampil
                      </label>
                      <button
                        type="button"
                        disabled={groupMembersBusy || leftSelected.length === 0}
                        onClick={() => void handleGroupMembersAction('remove', leftSelected)}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-500 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-600 disabled:opacity-40"
                      >
                        <UserMinus className="h-3.5 w-3.5" strokeWidth={1.75} />
                        Keluarkan ( {leftSelected.length} )
                      </button>
                    </div>

                    <div className="mt-3 max-h-[420px] divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200/80">
                      {filteredLeft.length === 0 ? (
                        <div className="p-6 text-center text-xs text-slate-400">
                          Belum ada anggota di grup ini.
                        </div>
                      ) : (
                        filteredLeft.map((c) => (
                          <div
                            key={c.id}
                            className="flex items-center justify-between px-3 py-2.5 hover:bg-slate-50/80"
                          >
                            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                              <input
                                type="checkbox"
                                checked={leftSelected.includes(c.id)}
                                onChange={(e) =>
                                  setLeftSelected((prev) =>
                                    e.target.checked
                                      ? [...prev, c.id]
                                      : prev.filter((id) => id !== c.id),
                                  )
                                }
                                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600"
                              />
                              <div className="min-w-0">
                                <div className="truncate text-xs font-semibold text-slate-900">
                                  {c.name || 'Tanpa Nama'}
                                </div>
                                <div className="font-mono text-[11px] tabular-nums text-emerald-600">
                                  {c.phone}
                                </div>
                              </div>
                            </label>
                            <button
                              type="button"
                              title="Keluarkan dari grup"
                              disabled={groupMembersBusy}
                              onClick={() => void handleGroupMembersAction('remove', [c.id])}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  {/* Right Pane: Tambah Anggota dari Buku Kontak */}
                  <div className="flex flex-col rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                          <FolderPlus className="h-4 w-4 text-emerald-600" strokeWidth={1.75} />
                          Tambah Anggota dari Buku Kontak
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Pilih kontak lain untuk dipindahkan atau disalin ke grup ini.
                        </p>
                      </div>
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600">
                        {availableContacts.length} Tersedia
                      </span>
                    </div>

                    <div className="relative mt-3">
                      <Search className="pointer-events-none absolute start-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                      <input
                        value={rightSearch}
                        onChange={(e) => setRightSearch(e.target.value)}
                        placeholder="Cari nama, nomor, atau grup asal..."
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pe-3 ps-8 text-xs outline-none focus:border-emerald-500 focus:bg-white"
                      />
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs">
                      <label className="flex items-center gap-2 font-medium text-slate-700">
                        <input
                          type="checkbox"
                          checked={
                            filteredRight.length > 0 &&
                            filteredRight.every((c) => rightSelected.includes(c.id))
                          }
                          onChange={(e) =>
                            setRightSelected(
                              e.target.checked ? filteredRight.map((c) => c.id) : [],
                            )
                          }
                          className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600"
                        />
                        Pilih Semua ( {rightSelected.length} )
                      </label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={groupMembersBusy || rightSelected.length === 0}
                          onClick={() => void handleGroupMembersAction('move', rightSelected)}
                          className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-40"
                        >
                          Pindahkan ke Grup
                        </button>
                        <button
                          type="button"
                          disabled={groupMembersBusy || rightSelected.length === 0}
                          onClick={() => void handleGroupMembersAction('copy', rightSelected)}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-40"
                        >
                          <Copy className="h-3 w-3" strokeWidth={1.75} />
                          Salin ke Grup
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 max-h-[420px] divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200/80">
                      {filteredRight.length === 0 ? (
                        <div className="p-6 text-center text-xs text-slate-400">
                          Tidak ada kontak tersedia.
                        </div>
                      ) : (
                        filteredRight.map((c) => {
                          const originGroups = c.tags.filter((t) => !t.startsWith('offer:'));
                          return (
                            <label
                              key={c.id}
                              className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2.5 hover:bg-slate-50/80"
                            >
                              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                <input
                                  type="checkbox"
                                  checked={rightSelected.includes(c.id)}
                                  onChange={(e) =>
                                    setRightSelected((prev) =>
                                      e.target.checked
                                        ? [...prev, c.id]
                                        : prev.filter((id) => id !== c.id),
                                    )
                                  }
                                  className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600"
                                />
                                <div className="min-w-0">
                                  <div className="truncate text-xs font-semibold text-slate-900">
                                    {c.name || 'Tanpa Nama'}
                                  </div>
                                  <div className="font-mono text-[11px] tabular-nums text-emerald-600">
                                    {c.phone}
                                  </div>
                                </div>
                              </div>
                              <span className="max-w-[140px] truncate rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                                {originGroups[0] || 'Tanpa Grup (-)'}
                              </span>
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        ) : (
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
          {/* Left Panel: Grup Hierarki (Parent-Child & Collapsible) */}
          {groupSidebarCollapsed ? (
            <div className="flex shrink-0 flex-row items-center justify-between rounded-xl border border-gray-200 bg-white p-2 shadow-sm dark:border-neutral-800 dark:bg-neutral-800 lg:w-12 lg:flex-col lg:gap-3 lg:py-3">
              <button
                type="button"
                title="Buka Panel Grup"
                onClick={() => setGroupSidebarCollapsed(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
              >
                <ChevronRight className="h-4 w-4" strokeWidth={2} />
              </button>
              <button
                type="button"
                title={`Lihat Grup (${mergedGroups.length})`}
                onClick={() => setGroupSidebarCollapsed(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <Folder className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>
          ) : (
          <div className="w-full shrink-0 rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-800 lg:w-72">
            <div className="mb-3 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-gray-500">
              <span>Grup ({mergedGroups.length})</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setNewGroupModalName('');
                    setNewGroupParentId('');
                    setShowCreateGroup(true);
                  }}
                  title="Buat Grup Baru"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
                <button
                  type="button"
                  onClick={() => setGroupSidebarCollapsed(true)}
                  title="Ciutkan Panel Grup (<)"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <ChevronLeft className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              </div>
            </div>
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setSelectedGroup('ALL')}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  selectedGroup === 'ALL'
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'text-gray-700 hover:bg-gray-50 dark:text-neutral-200'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Users className="h-3.5 w-3.5" />
                  Semua Kontak
                </span>
                <span className="tabular-nums">{contacts.length}</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedGroup('__NONE__')}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium transition ${
                  selectedGroup === '__NONE__'
                    ? 'bg-emerald-50 font-semibold text-emerald-700'
                    : 'text-gray-600 hover:bg-gray-50 dark:text-neutral-300'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Folder className="h-3.5 w-3.5 text-slate-400" />
                  Tanpa Grup (-)
                </span>
                <span className="tabular-nums">
                  {contacts.filter((c) => c.tags.filter((t) => !t.startsWith('offer:')).length === 0).length}
                </span>
              </button>

              {(() => {
                const renderGroupNode = (g: ContactGroupItem, depth: number): React.ReactNode => {
                  const children = childrenByParent.get(g.id) ?? [];
                  const hasChildren = children.length > 0;
                  const isExpanded = expandedGroups[g.id] ?? true;

                  return (
                    <div key={g.id}>
                      <div
                        style={{ paddingLeft: `${8 + depth * 16}px` }}
                        className={`group flex items-center justify-between rounded-lg py-1.5 pe-2 text-xs transition ${
                          selectedGroup === g.name
                            ? 'bg-emerald-50 font-semibold text-emerald-700'
                            : 'text-gray-700 hover:bg-gray-50 dark:text-neutral-300'
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-1">
                          {hasChildren ? (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedGroups((prev) => ({
                                  ...prev,
                                  [g.id]: !(prev[g.id] ?? true),
                                }))
                              }
                              className="rounded p-0.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
                            >
                              {isExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )}
                            </button>
                          ) : (
                            <span className="w-4 shrink-0" />
                          )}
                          <button
                            type="button"
                            onClick={() => setSelectedGroup(g.name)}
                            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                          >
                            <Folder className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                            <span className="truncate">{g.name}</span>
                          </button>
                        </div>
                        <div className="flex items-center gap-1">
                          <span className="text-[11px] tabular-nums text-gray-400">
                            {getGroupTotalCount(g.id)}
                          </span>
                          <button
                            type="button"
                            title="Lihat Anggota Grup"
                            onClick={() => setSelectedGroup(g.name)}
                            className="hidden rounded p-0.5 text-gray-400 hover:text-blue-600 group-hover:inline-flex"
                          >
                            <Eye className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            title="Edit Grup & Anggota"
                            onClick={() => openEditGroup(g)}
                            className="hidden rounded p-0.5 text-gray-400 hover:text-amber-600 group-hover:inline-flex"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            title="Hapus Grup (Kontak Dirilis Tanpa Grup)"
                            onClick={() => void handleDeleteGroup(g)}
                            className="hidden rounded p-0.5 text-gray-400 hover:text-rose-600 group-hover:inline-flex"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                      {hasChildren && isExpanded && (
                        <div className="space-y-0.5">
                          {children.map((child) => renderGroupNode(child, depth + 1))}
                        </div>
                      )}
                    </div>
                  );
                };

                return rootGroups.map((rg) => renderGroupNode(rg, 0));
              })()}
            </div>
          </div>
          )}

          {/* Right Panel: Tabel Kontak */}
          <div className="min-w-0 flex-1 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-800">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 p-4 dark:border-neutral-700">
              <div className="relative flex-1 min-w-[240px]">
                <Search className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 text-gray-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama, nomor WA, atau multi-kata (misal: rana; agung; jajang)..."
                  className="w-full rounded-lg border border-gray-200 bg-gray-50 py-2 pe-3 ps-9 text-xs outline-none focus:border-emerald-500 focus:bg-white dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
                />
              </div>
              <div className="flex items-center gap-1.5">
                {(['all', 'active', 'inactive'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setActiveFilter(st)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                      activeFilter === st
                        ? 'bg-primary text-primary-foreground'
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {st === 'all' ? 'Semua' : st === 'active' ? 'Aktif' : 'Nonaktif'}
                  </button>
                ))}
              </div>
              <span className="rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold tabular-nums text-emerald-700">
                Total: {visibleContacts.length} Kontak
              </span>
            </div>

            {selectedIds.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-100 bg-blue-50/70 px-4 py-2.5 text-xs">
                <span className="font-semibold text-blue-800">
                  {selectedIds.length} kontak dipilih
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={bulkGroupMode === 'new' ? '__NEW__' : bulkGroupTarget}
                    onChange={(e) => {
                      if (e.target.value === '__NEW__') {
                        setBulkGroupMode('new');
                        setBulkGroupTarget('');
                      } else {
                        setBulkGroupMode('select');
                        setBulkGroupTarget(e.target.value);
                      }
                    }}
                    className="rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
                  >
                    <option value="">-- Pilih Grup Tujuan --</option>
                    {groupEntries.map(([gName, count]) => (
                      <option key={gName} value={gName}>
                        {gName} ({count})
                      </option>
                    ))}
                    <option value="__NEW__">+ Buat Grup Baru...</option>
                  </select>
                  {bulkGroupMode === 'new' && (
                    <input
                      value={bulkGroupTarget}
                      onChange={(e) => setBulkGroupTarget(e.target.value)}
                      placeholder="Ketik nama grup baru..."
                      className="rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs"
                    />
                  )}
                  <button
                    type="button"
                    disabled={!bulkGroupTarget.trim()}
                    onClick={() => void handleBulkAssignGroup()}
                    className="rounded-lg bg-primary px-3 py-1 font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
                  >
                    Masukkan ke Grup
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedIds([]);
                      setBulkGroupMode('select');
                      setBulkGroupTarget('');
                    }}
                    className="rounded-lg px-2 py-1 text-slate-600 hover:bg-white"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}

            {visibleContacts.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={Users}
                  title="Belum Ada Kontak"
                  description="Tarik kontak dari WhatsApp, impor CSV, atau tambahkan kontak secara manual."
                  actionLabel="+ Tambah Kontak"
                  onAction={() => setShowAdd(true)}
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 dark:divide-neutral-700">
                  <thead className="bg-gray-50 dark:bg-neutral-700/50">
                    <tr>
                      <th className="w-10 px-4 py-3">
                        <input
                          type="checkbox"
                          checked={
                            visibleContacts.length > 0 &&
                            visibleContacts.every((c) => selectedIds.includes(c.id))
                          }
                          onChange={(e) =>
                            setSelectedIds(
                              e.target.checked ? visibleContacts.map((c) => c.id) : [],
                            )
                          }
                          className="h-3.5 w-3.5 rounded border-gray-300 text-emerald-600"
                        />
                      </th>
                      <th className="px-4 py-3 text-start text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-neutral-400">
                        Pelanggan
                      </th>
                      <th className="px-4 py-3 text-start text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-neutral-400">
                        Nomor WA
                      </th>
                      <th className="px-4 py-3 text-start text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-neutral-400">
                        Grup
                      </th>
                      <th className="px-4 py-3 text-start text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-neutral-400">
                        Izin Broadcast
                      </th>
                      <th className="px-4 py-3 text-end text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-neutral-400">
                        Aksi
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 dark:divide-neutral-700">
                    {visibleContacts.map((c) => (
                      <tr
                        key={c.id}
                        onClick={() => {
                          setSelectedContact(c);
                          setDetailTab('overview');
                        }}
                        className="cursor-pointer hover:bg-gray-50/80 dark:hover:bg-neutral-700/40"
                      >
                        <td
                          className="px-4 py-4"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(c.id)}
                            onChange={(e) =>
                              setSelectedIds((prev) =>
                                e.target.checked
                                  ? [...prev, c.id]
                                  : prev.filter((id) => id !== c.id),
                              )
                            }
                            className="h-3.5 w-3.5 rounded border-gray-300 text-emerald-600"
                          />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-sm font-medium text-gray-900 dark:text-neutral-100">
                          <div className="flex items-center gap-2">
                            <span className={c.isActive === false ? 'text-slate-400 line-through' : ''}>
                              {c.name || 'Tanpa Nama'}
                            </span>
                            {(() => {
                              const cType = c.metadata?.customerType ?? detectCustomerType(c.name);
                              return cType === 'institution' ? (
                                <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                                  <Building2 className="h-2.5 w-2.5" strokeWidth={1.75} />
                                  Institusi
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                  <User className="h-2.5 w-2.5" strokeWidth={1.75} />
                                  Person
                                </span>
                              );
                            })()}
                            {c.isActive === false && (
                              <span
                                title={c.inactiveReason || 'Kontak dinonaktifkan'}
                                className="inline-flex items-center rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-rose-600/15"
                              >
                                Nonaktif
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-6 py-4">
                          <div className="inline-flex items-center gap-1.5">
                            <span className="font-mono text-xs text-emerald-700 tabular-nums dark:text-emerald-400">
                              +{c.phone}
                            </span>
                            {(() => {
                              const cleanDigits = c.phone.replace(/[^0-9]/g, '');
                              const formatOk = /^[1-9]\d{8,14}$/.test(cleanDigits);
                              const waExists = c.metadata?.waCheck?.exists;
                              if (!formatOk || waExists === false) {
                                return (
                                  <span
                                    title={
                                      !formatOk
                                        ? 'Format nomor tidak valid'
                                        : 'Nomor tidak terdaftar di WhatsApp'
                                    }
                                    className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-rose-50 text-rose-500"
                                  >
                                    <XCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
                                  </span>
                                );
                              }
                              return (
                                <span
                                  title={
                                    waExists === true
                                      ? 'Terverifikasi aktif di WhatsApp'
                                      : 'Format nomor benar (klik Cek Nomor WA untuk verifikasi)'
                                  }
                                  className={`inline-flex h-5 w-5 items-center justify-center rounded-full ${
                                    waExists === true
                                      ? 'bg-emerald-50 text-emerald-600'
                                      : 'bg-slate-100 text-slate-400'
                                  }`}
                                >
                                  <svg
                                    viewBox="0 0 24 24"
                                    fill="currentColor"
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  >
                                    <path d="M12.031 2c-5.516 0-9.969 4.453-9.969 9.969 0 1.766.469 3.484 1.344 5l-1.406 5.156 5.281-1.375c1.469.797 3.109 1.219 4.75 1.219 5.516 0 9.969-4.453 9.969-9.969S17.547 2 12.031 2zm5.813 14.125c-.25.703-1.438 1.344-2 1.422-.516.078-1.188.109-1.922-.125-.453-.141-1.031-.344-1.766-.656-3.094-1.344-5.109-4.469-5.266-4.672-.156-.203-1.266-1.688-1.266-3.219s.797-2.281 1.078-2.594c.281-.313.609-.391.813-.391.203 0 .406.016.578.016.188 0 .438-.078.688.516.25.609.859 2.094.938 2.25.078.156.125.344.031.547-.094.203-.141.328-.281.5-.141.172-.297.391-.422.516-.141.141-.297.297-.125.594.172.297.766 1.266 1.641 2.047 1.125 1 2.078 1.313 2.375 1.453.297.141.469.125.641-.078.172-.203.75-.875.953-1.172.203-.297.406-.25.672-.156.266.094 1.703.813 2 .953.297.141.484.219.563.344.078.125.078.734-.172 1.438z" />
                                  </svg>
                                </span>
                              );
                            })()}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-6 py-4">
                          {c.tags.length === 0 ? (
                            <span className="rounded-md bg-gray-100 px-2 py-0.5 text-[11px] text-gray-500">
                              Tanpa Grup
                            </span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {c.tags.map((t) => (
                                <span
                                  key={t}
                                  className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700"
                                >
                                  {t}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td
                          className="whitespace-nowrap px-6 py-4"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            onClick={() => handleToggleOptIn(c.id)}
                            className={`rounded-full px-3 py-1 text-xs font-medium ${
                              c.optInBroadcast
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400'
                                : 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400'
                            }`}
                          >
                            {c.optInBroadcast ? 'Aktif (Opt-In)' : 'Berhenti (Opt-Out)'}
                          </button>
                        </td>
                        <td
                          className="whitespace-nowrap px-6 py-4 text-end"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              title="Lihat Detail Kontak"
                              onClick={() => {
                                setSelectedContact(c);
                                setDetailTab('overview');
                              }}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-blue-50 hover:text-blue-600"
                            >
                              <Eye className="h-4 w-4" strokeWidth={1.75} />
                            </button>
                            <button
                              type="button"
                              title="Edit Kontak"
                              onClick={() => {
                                setSelectedContact(c);
                                setDetailTab('overview');
                              }}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-amber-50 hover:text-amber-600"
                            >
                              <Pencil className="h-4 w-4" strokeWidth={1.75} />
                            </button>
                            <button
                              type="button"
                              title="Hapus Kontak"
                              onClick={() => void handleDeleteContact(c)}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
        )
      ) : tab === 'pipeline' ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3 xl:grid-cols-5">
          {KANBAN_STAGES.map((stage) => {
            const stageDeals = deals.filter((d) => d.stage === stage.id);
            const stageTotal = stageDeals.reduce((sum, d) => sum + (d.valueAmount || 0), 0);
            return (
              <div
                key={stage.id}
                className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-800"
              >
                <div className="mb-1 flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-700 dark:text-neutral-200">
                    {stage.label}
                  </h3>
                  <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                    {stageDeals.length}
                  </span>
                </div>
                <div className="mb-3 text-[11px] font-semibold tabular-nums text-slate-500">
                  Rp {stageTotal.toLocaleString('id-ID')}
                </div>
                <div className="space-y-3">
                  {stageDeals.map((d) => (
                    <div
                      key={d.id}
                      className="rounded-lg border border-gray-100 bg-gray-50 p-3 dark:border-neutral-700 dark:bg-neutral-900"
                    >
                      <div className="text-sm font-semibold text-gray-900 dark:text-neutral-100">
                        {d.title}
                      </div>
                      <div className="text-xs text-gray-500 dark:text-neutral-400">
                        {d.contactName || d.contactPhone}
                      </div>
                      <div className="mt-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                        Rp {d.valueAmount.toLocaleString('id-ID')}
                      </div>
                      <select
                        value={d.stage}
                        onChange={(e) => handleMoveStage(d.id, e.target.value)}
                        className="mt-2 w-full rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
                      >
                        {KANBAN_STAGES.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: 'Siap Restock', value: offerKpis.restock, tone: 'text-blue-600 bg-blue-50' },
              { label: 'Peluang Cross-Sell', value: offerKpis.crossSell, tone: 'text-emerald-700 bg-emerald-50' },
              { label: 'Perlu Win-Back', value: offerKpis.winBack, tone: 'text-amber-700 bg-amber-50' },
              { label: 'Tahan Kredit / Aging', value: offerKpis.holdAging, tone: 'text-rose-700 bg-rose-50' },
            ].map((k) => (
              <div
                key={k.label}
                className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
              >
                <div className="text-xs font-medium text-slate-500">{k.label}</div>
                <div className="mt-2 flex items-center justify-between">
                  <span className="font-heading text-2xl font-bold text-slate-900 tabular-nums">
                    {k.value.toLocaleString('id-ID')}
                  </span>
                  <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${k.tone}`}>
                    Partner
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex flex-col gap-3 border-b border-slate-200/80 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: '', label: 'Semua' },
                  { id: 'RESTOCK', label: 'Waktunya Restock' },
                  { id: 'CROSS_SELL', label: 'Cross-Sell' },
                  { id: 'WIN_BACK', label: 'Win-Back' },
                  { id: 'SUBSTITUTION', label: 'Substitusi' },
                  { id: 'HOLD_AGING', label: 'Tahan Kredit' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setOfferTypeFilter(f.id)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                      offerTypeFilter === f.id
                        ? 'bg-primary text-primary-foreground'
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="absolute start-2.5 top-2 h-3.5 w-3.5 text-slate-400" strokeWidth={1.75} />
                  <input
                    value={offerSearch}
                    onChange={(e) => setOfferSearch(e.target.value)}
                    placeholder="Cari partner..."
                    className="rounded-lg border border-slate-200 bg-slate-50 py-1.5 pe-3 ps-8 text-xs outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>
                <button
                  type="button"
                  disabled={offerRecalculating}
                  onClick={async () => {
                    setOfferRecalculating(true);
                    try {
                      const res = await apiFetch<{
                        skipped?: boolean;
                        reason?: string;
                        processed?: number;
                      }>('/partner-offers/recalculate', { method: 'POST' });
                      if (res.skipped) {
                        await alertDialog({
                          variant: 'info',
                          title: 'Analisa Penawaran Dilewati',
                          message:
                            res.reason === 'syspro_not_configured'
                              ? 'Konektor SYSPRO Web ERP belum aktif di Pengaturan.'
                              : res.reason === 'cooldown_10m'
                                ? 'Analisa baru saja dijalankan. Tunggu beberapa menit sebelum menjalankan ulang.'
                                : 'Belum ada data partner SYSPRO yang dapat dianalisa.',
                        });
                      } else {
                        toast(`${res.processed ?? 0} partner berhasil dianalisa.`, 'success');
                      }
                      await loadOffers();
                    } catch (err) {
                      toast(err instanceof Error ? err.message : 'Gagal memperbarui analisa.', 'error');
                    } finally {
                      setOfferRecalculating(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${offerRecalculating ? 'animate-spin' : ''}`} strokeWidth={1.75} />
                  {offerRecalculating ? 'Menganalisa...' : 'Perbarui Analisa'}
                </button>
              </div>
            </div>

            {offersLoading ? (
              <div className="p-5">
                <TableSkeleton rows={5} />
              </div>
            ) : offersList.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={Sparkles}
                  title="Belum Ada Peluang Penawaran Partner"
                  description="Hubungkan SYSPRO Web ERP di Pengaturan lalu klik Perbarui Analisa untuk menghasilkan rekomendasi produk berbasis histori transaksi & stok."
                  actionLabel="Buka Pengaturan SYSPRO"
                  actionHref="/settings"
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Partner</th>
                      <th className="px-4 py-3">Peluang</th>
                      <th className="px-4 py-3">Siklus Order</th>
                      <th className="px-4 py-3">Produk Disarankan</th>
                      <th className="px-4 py-3">Status Piutang</th>
                      <th className="px-5 py-3 text-right">Skor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {offersList.map((o) => (
                      <tr
                        key={o.id}
                        onClick={() => setSelectedOffer(o)}
                        className="cursor-pointer transition hover:bg-slate-50/80"
                      >
                        <td className="px-5 py-3.5">
                          <div className="font-semibold text-slate-900">
                            {o.contactName || o.erpPartnerCode}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {o.erpPartnerCode}
                            {o.erpSalesPersonCode ? ` • ${o.erpSalesPersonCode}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              o.offerType === 'HOLD_AGING'
                                ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15'
                                : o.offerType === 'RESTOCK'
                                  ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-600/15'
                                  : o.offerType === 'WIN_BACK'
                                    ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/15'
                                    : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15'
                            }`}
                          >
                            {o.offerType}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 tabular-nums text-slate-600">
                          {o.daysSinceLastOrder ?? '-'}h / {o.avgReorderCycleDays ?? '-'}h
                        </td>
                        <td className="px-4 py-3.5 text-slate-700">
                          {o.recommendedSkus?.[0]
                            ? `${o.recommendedSkus[0].productName} (Stok: ${o.recommendedSkus[0].qtyAvailable})`
                            : 'Tahan Promo Kredit'}
                        </td>
                        <td className="px-4 py-3.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              o.agingStatus.startsWith('OVERDUE_61') || o.agingStatus.startsWith('OVERDUE_90')
                                ? 'bg-rose-50 text-rose-700'
                                : o.agingStatus === 'CLEAR'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-amber-50 text-amber-700'
                            }`}
                          >
                            {o.agingStatus}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right font-semibold tabular-nums text-slate-900">
                          {o.priorityScore}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Slide-over Drawer Detail Peluang Penawaran */}
      {selectedOffer && (
        <div
          onClick={() => setSelectedOffer(null)}
          className="fixed inset-0 z-[100] flex justify-end bg-slate-900/50 backdrop-blur-[2px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h3 className="font-heading text-base font-bold text-slate-900">
                  {selectedOffer.contactName || selectedOffer.erpPartnerCode}
                </h3>
                <p className="text-xs text-slate-500">
                  {selectedOffer.erpPartnerCode} &bull; Segmen: {selectedOffer.rfmSegment || '-'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOffer(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto p-6 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-slate-500">Siklus Rata-rata</div>
                  <div className="mt-1 text-sm font-bold tabular-nums text-slate-900">
                    {selectedOffer.avgReorderCycleDays ?? '-'} hari
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-slate-500">Sejak Order Terakhir</div>
                  <div className="mt-1 text-sm font-bold tabular-nums text-slate-900">
                    {selectedOffer.daysSinceLastOrder ?? '-'} hari
                  </div>
                </div>
              </div>
              {selectedOffer.reasoningSummary && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-slate-700">
                  {selectedOffer.reasoningSummary}
                </div>
              )}
              {selectedOffer.recommendedSkus?.length > 0 && (
                <div className="space-y-2">
                  <div className="font-semibold text-slate-700">SKU Direkomendasikan</div>
                  {selectedOffer.recommendedSkus.map((s) => (
                    <div
                      key={s.productCode}
                      className="flex items-center justify-between rounded-xl border border-slate-200 p-3"
                    >
                      <div>
                        <div className="font-semibold text-slate-900">{s.productName}</div>
                        <div className="text-[11px] text-slate-500">{s.reason || s.productCode}</div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="font-semibold text-slate-900">
                          Rp {s.basePrice.toLocaleString('id-ID')}
                        </div>
                        <div className="text-[11px] text-emerald-700">Stok: {s.qtyAvailable}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {selectedOffer.suggestedMessage && (
                <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-3.5">
                  <div className="mb-1 font-semibold text-blue-900">Draf Pesan WhatsApp</div>
                  <p className="whitespace-pre-wrap text-slate-700">{selectedOffer.suggestedMessage}</p>
                </div>
              )}
            </div>
            <div className="flex flex-wrap gap-2 border-t border-slate-200 bg-slate-50/60 px-6 py-4">
              {selectedOffer.contactId && (
                <button
                  type="button"
                  onClick={() => {
                    sessionStorage.setItem(
                      'crm_advisor_inbox_draft',
                      JSON.stringify({
                        contactId: selectedOffer.contactId,
                        draftMessage: selectedOffer.suggestedMessage || '',
                      }),
                    );
                    window.location.href = `/inbox?contactId=${encodeURIComponent(selectedOffer.contactId || '')}`;
                  }}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
                >
                  <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Follow-up di Live Chat
                </button>
              )}
              {selectedOffer.offerType !== 'HOLD_AGING' && (
                <button
                  type="button"
                  onClick={() => {
                    sessionStorage.setItem(
                      'crm_advisor_broadcast_draft',
                      JSON.stringify({
                        name: `Promo ${selectedOffer.offerType}`,
                        segmentMode: 'tags',
                        segmentTags: [`offer:${selectedOffer.offerType.toLowerCase()}`],
                        draftMessage: selectedOffer.suggestedMessage || '',
                      }),
                    );
                    window.location.href = '/broadcasts?fromAdvisor=1';
                  }}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Megaphone className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Buat Draft Broadcast
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Preline Customer Details Slide-Over Drawer */}
      {selectedContact && (
        <div
          onClick={() => setSelectedContact(null)}
          className="fixed inset-0 z-[100] flex justify-end bg-slate-900/50 backdrop-blur-[2px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl dark:bg-neutral-900"
          >
            <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4 dark:border-neutral-800">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10">
                  <User className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-gray-900 dark:text-neutral-100">
                    {selectedContact.name || 'Pelanggan'}
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-neutral-400">
                    {selectedContact.phone}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedContact(null)}
                className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 dark:hover:bg-neutral-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex gap-2 border-b border-gray-200 px-6 py-2.5 text-xs font-medium dark:border-neutral-800">
              <button
                onClick={() => setDetailTab('overview')}
                className={`rounded-lg px-3 py-1.5 ${
                  detailTab === 'overview'
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400'
                    : 'text-gray-600 dark:text-neutral-400'
                }`}
              >
                Ringkasan
              </button>
              <button
                onClick={() => setDetailTab('deals')}
                className={`rounded-lg px-3 py-1.5 ${
                  detailTab === 'deals'
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400'
                    : 'text-gray-600 dark:text-neutral-400'
                }`}
              >
                Sales Deals ({contactDeals.length})
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              {detailTab === 'overview' ? (
                <form onSubmit={handleSaveContactEdit} className="space-y-4 text-sm">
                  <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
                    <div>
                      <div className="text-xs font-semibold text-slate-800">
                        Status Kontak: {selectedContact.isActive === false ? 'Nonaktif' : 'Aktif'}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {selectedContact.isActive === false
                          ? selectedContact.inactiveReason || 'Kontak tidak akan menerima broadcast.'
                          : 'Kontak dapat menerima pesan & broadcast.'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void handleToggleContactActive(
                          selectedContact,
                          selectedContact.isActive === false,
                        )
                      }
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                        selectedContact.isActive === false
                          ? 'bg-primary text-white hover:bg-primary-hover'
                          : 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                      }`}
                    >
                      <Power className="h-3.5 w-3.5" strokeWidth={1.75} />
                      {selectedContact.isActive === false ? 'Aktifkan' : 'Nonaktifkan'}
                    </button>
                  </div>
                  <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Nomor WhatsApp / Telepon
                      </label>
                      <input
                        required
                        value={editPhone}
                        onChange={(e) => setEditPhone(e.target.value)}
                        onBlur={() => {
                          const d = normalizePhoneDigits(editPhone);
                          if (d) setEditPhone(`+${d}`);
                        }}
                        placeholder="0856... atau +62856..."
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs tabular-nums"
                      />
                      {editPhone.trim().startsWith('0') && (
                        <div className="mt-1 text-[11px] font-medium text-emerald-700">
                          Dikonversi ke: +{normalizePhoneDigits(editPhone)}
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Nama Pelanggan / Institusi
                      </label>
                      <input
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Kategori Kontak
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setEditCustomerType('institution')}
                          className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                            editCustomerType === 'institution'
                              ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                              : 'border-slate-200 bg-white text-slate-600'
                          }`}
                        >
                          <Building2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          Institusi (CV/PT/Agen)
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditCustomerType('person')}
                          className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                            editCustomerType === 'person'
                              ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                              : 'border-slate-200 bg-white text-slate-600'
                          }`}
                        >
                          <User className="h-3.5 w-3.5" strokeWidth={1.75} />
                          Person (Perorangan)
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Email
                      </label>
                      <input
                        type="email"
                        value={editEmail}
                        onChange={(e) => setEditEmail(e.target.value)}
                        placeholder="email@perusahaan.com"
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700">
                          Region / Wilayah
                        </label>
                        <input
                          value={editRegion}
                          onChange={(e) => setEditRegion(e.target.value)}
                          placeholder="Misal: Jawa Barat, Jabodetabek"
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700">
                          Grup Kontak (Bisa &gt; 1)
                        </label>
                        <select
                          value=""
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === '__NEW__') {
                              setEditGroupInput(' ');
                            } else if (val && !editGroups.includes(val)) {
                              setEditGroups((prev) => [...prev, val]);
                            }
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700"
                        >
                          <option value="">+ Tambah dari Daftar Grup...</option>
                          {groupEntries.map(([gName]) => (
                            <option key={gName} value={gName}>
                              {gName}
                            </option>
                          ))}
                          <option value="__NEW__">+ Ketik Grup Baru (pisah ;)</option>
                        </select>
                      </div>
                    </div>
                    {editGroupInput !== '' && (
                      <div className="flex gap-1.5">
                        <input
                          value={editGroupInput.trimStart()}
                          onChange={(e) => setEditGroupInput(e.target.value)}
                          placeholder="Misal: Agen Besar; VIP"
                          className="flex-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const parsed = editGroupInput
                              .split(';')
                              .map((s) => s.trim())
                              .filter(Boolean);
                            if (parsed.length > 0) {
                              setEditGroups((prev) => Array.from(new Set([...prev, ...parsed])));
                            }
                            setEditGroupInput('');
                          }}
                          className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover"
                        >
                          Tambah
                        </button>
                      </div>
                    )}
                    {editGroups.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {editGroups.map((g) => (
                          <span
                            key={g}
                            className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700"
                          >
                            {g}
                            <button
                              type="button"
                              onClick={() => setEditGroups((prev) => prev.filter((x) => x !== g))}
                              className="text-emerald-600 hover:text-rose-600"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Alamat Lengkap
                      </label>
                      <textarea
                        rows={2}
                        value={editAddress}
                        onChange={(e) => setEditAddress(e.target.value)}
                        placeholder="Jl. Soekarno Hatta No. 123, Bandung..."
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={savingContact}
                      className="w-full rounded-lg bg-primary py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
                    >
                      {savingContact ? 'Menyimpan...' : 'Simpan Perubahan Kontak'}
                    </button>
                  </div>
                  <div className="rounded-xl border border-gray-200 p-4 dark:border-neutral-800">
                    <div className="text-xs text-gray-500">Lead Score</div>
                    <div className="mt-0.5 text-lg font-bold text-indigo-600 tabular-nums">
                      {selectedContact.leadScore}
                    </div>
                  </div>
                  <div className="rounded-xl border border-gray-200 p-4 dark:border-neutral-800">
                    <div className="mb-2 text-xs text-gray-500">Grup</div>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedContact.tags.length === 0 ? (
                        <span className="text-xs text-gray-400">Tanpa Grup (-)</span>
                      ) : (
                        selectedContact.tags.map((t) => (
                          <span
                            key={t}
                            className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700"
                          >
                            {t}
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                  <Link
                    href="/inbox"
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-2.5 text-xs font-semibold text-white hover:bg-primary-hover"
                  >
                    <MessageSquare className="h-4 w-4" />
                    Buka di Live Chat
                  </Link>
                </form>
              ) : (
                <div className="space-y-3">
                  {contactDeals.length === 0 ? (
                    <EmptyState
                      icon={Briefcase}
                      title="Belum Ada Deal"
                      description="Pelanggan ini belum memiliki prospek di Sales Pipeline."
                    />
                  ) : (
                    contactDeals.map((d) => (
                      <div
                        key={d.id}
                        className="rounded-xl border border-gray-200 p-4 dark:border-neutral-800"
                      >
                        <div className="font-semibold text-gray-900 dark:text-neutral-100">
                          {d.title}
                        </div>
                        <div className="mt-1 text-xs text-emerald-700">
                          Rp {d.valueAmount.toLocaleString('id-ID')} &bull; Tahap: {d.stage}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {showAdd && (
        <div
          onClick={() => setShowAdd(false)}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleAddContact}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl dark:bg-neutral-900"
          >
            <h3 className="text-lg font-semibold dark:text-white">Tambah Kontak Baru</h3>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nomor WhatsApp
                </label>
                <input
                  required
                  placeholder="Misal: 08561234567 atau +628561234567"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  onBlur={() => {
                    const digits = normalizePhoneDigits(newPhone);
                    if (digits) setNewPhone(`+${digits}`);
                  }}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm tabular-nums dark:border-neutral-700 dark:bg-neutral-800"
                />
                {newPhone.trim() && (
                  <div className="mt-1 flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
                    <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>
                      Konfirmasi format WhatsApp: <strong>+{normalizePhoneDigits(newPhone)}</strong>
                    </span>
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nama Lengkap / Nama Usaha
                </label>
                <input
                  required
                  placeholder="Misal: CV Berkah / PT Syaamil / Rana"
                  value={newName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNewName(val);
                    if (!newCustomerTypeManual) {
                      setNewCustomerType(detectCustomerType(val));
                    }
                  }}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-800"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Tipe Kontak
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setNewCustomerType('institution');
                      setNewCustomerTypeManual(true);
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                      newCustomerType === 'institution'
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    <Building2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Institusi (CV/PT/Agen)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewCustomerType('person');
                      setNewCustomerTypeManual(true);
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                      newCustomerType === 'person'
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    <User className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Person (Perorangan)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Region / Wilayah (Opsional)
                  </label>
                  <input
                    placeholder="Misal: Jawa Barat, Jabodetabek"
                    value={newRegion}
                    onChange={(e) => setNewRegion(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Grup Kontak (Bisa &gt; 1)
                  </label>
                  <select
                    value={newGroupMode === 'new' ? '__NEW__' : ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__NEW__') {
                        setNewGroupMode('new');
                        setNewGroup('');
                      } else if (val) {
                        setNewGroupMode('select');
                        if (!newGroups.includes(val)) {
                          setNewGroups((prev) => [...prev, val]);
                        }
                      }
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 dark:border-neutral-700 dark:bg-neutral-800"
                  >
                    <option value="">+ Pilih Grup (Bisa &gt; 1)...</option>
                    {groupEntries.map(([gName, count]) => (
                      <option key={gName} value={gName}>
                        {gName} ({count})
                      </option>
                    ))}
                    <option value="__NEW__">+ Buat Grup Baru (pisah ;)...</option>
                  </select>
                </div>
              </div>
              {newGroupMode === 'new' && (
                <div className="flex gap-2">
                  <input
                    placeholder="Ketik grup baru (pisah ; misal: Agen Besar; VIP)"
                    value={newGroup}
                    onChange={(e) => setNewGroup(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-800"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const parsed = newGroup
                        .split(';')
                        .map((s) => s.trim())
                        .filter(Boolean);
                      if (parsed.length > 0) {
                        setNewGroups((prev) => Array.from(new Set([...prev, ...parsed])));
                      }
                      setNewGroup('');
                      setNewGroupMode('select');
                    }}
                    className="rounded-xl bg-primary px-3 py-2 text-xs font-semibold text-white"
                  >
                    Tambah
                  </button>
                </div>
              )}
              {newGroups.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {newGroups.map((g) => (
                    <span
                      key={g}
                      className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700"
                    >
                      {g}
                      <button
                        type="button"
                        onClick={() => setNewGroups((prev) => prev.filter((x) => x !== g))}
                        className="text-emerald-600 hover:text-rose-600"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Alamat Lengkap (Opsional)
                </label>
                <textarea
                  rows={2}
                  placeholder="Jl. Soekarno Hatta No. 123, Bandung..."
                  value={newAddress}
                  onChange={(e) => setNewAddress(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-800"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm dark:border-neutral-700"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover"
              >
                Simpan
              </button>
            </div>
          </form>
        </div>
      )}

      {showCsv && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleImportCsv}
            className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-xl dark:bg-neutral-900"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-neutral-800">
              <div>
                <h3 className="text-lg font-semibold dark:text-white">
                  Import Kontak Excel / CSV
                </h3>
                <p className="text-xs text-slate-500">
                  Mendukung file `.xlsx`, `.xls`, `.csv`, atau tempel teks CSV langsung.
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
              >
                <Download className="h-3.5 w-3.5" /> Template Excel
              </button>
            </div>

            <div className="mt-4 flex gap-2 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setImportMode('file')}
                className={`rounded-lg px-3 py-1.5 ${
                  importMode === 'file'
                    ? 'bg-primary text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                Upload File Excel / CSV
              </button>
              <button
                type="button"
                onClick={() => setImportMode('csv')}
                className={`rounded-lg px-3 py-1.5 ${
                  importMode === 'csv'
                    ? 'bg-primary text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                Tempel Teks CSV
              </button>
            </div>

            <div className="mt-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-neutral-300">
                Masukkan ke Grup Otomatis (Opsional)
              </label>
              <input
                value={importTargetGroup}
                onChange={(e) => setImportTargetGroup(e.target.value)}
                placeholder="Misal: Reseller Jatim / Customer Syspro"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-800"
              />
            </div>

            {importMode === 'file' ? (
              <div className="mt-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-4 text-center dark:border-neutral-700 dark:bg-neutral-800/50">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-sm ring-1 ring-slate-200 hover:bg-slate-50">
                  <Upload className="h-4 w-4 text-emerald-600" />
                  Pilih File .xlsx / .xls / .csv
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={(e) => void handleExcelFileUpload(e)}
                    className="hidden"
                  />
                </label>
                {importFileName && (
                  <p className="mt-2 text-xs font-medium text-emerald-700">
                    File: {importFileName} &bull; <strong>{importRows.length}</strong> baris nomor valid siap diimpor
                  </p>
                )}
              </div>
            ) : (
              <textarea
                rows={6}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                className="mt-3 w-full rounded-xl border border-slate-200 p-3 font-mono text-xs dark:border-neutral-700 dark:bg-neutral-800"
              />
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCsv(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm dark:border-neutral-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={importing || (importMode === 'file' && importRows.length === 0)}
                className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {importing ? 'Mengimpor...' : 'Import Sekarang'}
              </button>
            </div>
          </form>
        </div>
      )}

      {showCreateGroup && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleCreateGroupSubmit}
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl dark:bg-neutral-900"
          >
            <h3 className="text-lg font-semibold dark:text-white">Buat Grup Kontak Baru</h3>
            <p className="mt-1 text-xs text-slate-500">
              Kelompokkan kontak pelanggan untuk broadcast tertarget &amp; sinkronisasi aplikasi utama.
            </p>
            <input
              required
              value={newGroupModalName}
              onChange={(e) => setNewGroupModalName(e.target.value)}
              placeholder="Misal: Agen Besar, Reseller VIP, Event 2026"
              className="mt-4 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-800"
            />
            <div className="mt-3">
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Induk Grup / Parent (Opsional)
              </label>
              <select
                value={newGroupParentId}
                onChange={(e) => setNewGroupParentId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-800"
              >
                <option value="">-- Tidak Ada (Grup Utama) --</option>
                {mergedGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateGroup(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white"
              >
                Simpan Grup
              </button>
            </div>
          </form>
        </div>
      )}

      {showSyncModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-xl dark:bg-neutral-900">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-neutral-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Integrasi &amp; Sinkronisasi Kontak (Syspro POS / ERP / Webhook)
                </h3>
                <p className="text-xs text-slate-500">
                  Sinkronkan kontak dua arah antara CRM ini dan aplikasi utama Anda.
                </p>
              </div>
              <button onClick={() => setShowSyncModal(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>

            <div className="mt-4 rounded-xl border border-blue-200/80 bg-blue-50/50 p-3.5 text-xs">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="font-semibold text-slate-900">
                    Tarik Customer / Partner dari SYSPRO Web ERP
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    Sinkronkan daftar Partner aktif dari database SYSPRO yang terhubung di Pengaturan ke daftar kontak CRM ini.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={syncingSyspro}
                  onClick={() => void handleSyncFromSyspro()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncingSyspro ? 'animate-spin' : ''}`} />
                  {syncingSyspro ? 'Menarik...' : 'Tarik dari SYSPRO'}
                </button>
              </div>
            </div>

            <form onSubmit={handleSaveSyncWebhook} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-neutral-300">
                  URL Webhook Penerima di Aplikasi Utama (Syspro / ERP / n8n)
                </label>
                <input
                  autoComplete="off"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://syspro.perusahaan.com/api/crm/contacts-webhook"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-800"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-neutral-300">
                  Secret / Bearer Token Webhook (Opsional)
                </label>
                <PasswordInput
                  autoComplete="new-password"
                  value={webhookSecret}
                  onChange={(e) => setWebhookSecret(e.target.value)}
                  placeholder="Token autentikasi X-Webhook-Secret"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-800"
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-neutral-700 dark:bg-neutral-800">
                <input
                  type="checkbox"
                  checked={autoSync}
                  onChange={(e) => setAutoSync(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                <span>
                  Otomatis kirim webhook setiap ada kontak baru masuk / diimpor dari Excel
                </span>
              </label>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={pushingSync}
                  onClick={() => void handlePushSyncNow()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${pushingSync ? 'animate-spin' : ''}`} />
                  {pushingSync
                    ? 'Mengirim...'
                    : `Sinkronkan Sekarang (${selectedIds.length > 0 ? `${selectedIds.length} Terpilih` : selectedGroup === 'ALL' ? 'Semua' : selectedGroup})`}
                </button>
                <button
                  type="submit"
                  disabled={syncSaving}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {syncSaving ? 'Menyimpan...' : 'Simpan Pengaturan'}
                </button>
              </div>
            </form>

            <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-[11px] dark:border-neutral-700 dark:bg-neutral-800">
              <div className="font-bold text-slate-800 dark:text-neutral-200">
                Endpoint API untuk Aplikasi Utama (Gunakan Header X-Number-Key):
              </div>
              <div className="mt-2 space-y-1.5 font-mono text-slate-600 dark:text-neutral-300">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate">GET {API_BASE_URL}/external/contacts</span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(`${API_BASE_URL}/external/contacts`);
                      setCopiedId('get');
                      setTimeout(() => setCopiedId(''), 1500);
                    }}
                    className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                  >
                    {copiedId === 'get' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    Salin
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate">POST {API_BASE_URL}/external/contacts/sync</span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(`${API_BASE_URL}/external/contacts/sync`);
                      setCopiedId('post');
                      setTimeout(() => setCopiedId(''), 1500);
                    }}
                    className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                  >
                    {copiedId === 'post' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    Salin
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}