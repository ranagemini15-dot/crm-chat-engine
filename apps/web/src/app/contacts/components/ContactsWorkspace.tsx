'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Download,
  FolderPlus,
  GitMerge,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Upload,
  Webhook,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useUiFeedback } from '@/components/UiFeedback';
import { ensureServerSessionSynced } from '@/lib/api';
import {
  bulkAssignGroupAction,
  bulkOptOutAction,
  createContactAction,
  createCustomFieldAction,
  createGroupAction,
  createSegmentAction,
  deleteContactAction,
  deleteCustomFieldAction,
  deleteGroupAction,
  deleteSegmentAction,
  fetchContactGroupsAction,
  fetchContactsPageAction,
  fetchCustomFieldsAction,
  fetchDealsAction,
  fetchSegmentsAction,
  moveDealStageAction,
  syncWaContactsAction,
  toggleContactOptInAction,
  updateContactAction,
  updateGroupAction,
  updateGroupMembersAction,
  updateSegmentAction,
  verifyWaContactsAction,
} from '../actions';
import type {
  ContactCustomField,
  ContactGroupItem,
  ContactItem,
  ContactSegment,
  ContactsStats,
  CustomFieldType,
  DealItem,
  SegmentRule,
} from '../types';
import { AddContactModal } from './AddContactModal';
import { BulkImportModal } from './BulkImportModal';
import { ContactDetailDrawer } from './ContactDetailDrawer';
import { ContactsTable } from './ContactsTable';
import { CustomFieldsModal } from './CustomFieldsModal';
import { DuplicateMergeModal } from './DuplicateMergeModal';
import { GroupEditorView } from './GroupEditorView';
import { GroupsAndSegmentsSidebar } from './GroupsAndSegmentsSidebar';
import { PartnerOffersTab } from './PartnerOffersTab';
import { SalesPipelineTab } from './SalesPipelineTab';
import { SegmentBuilderModal } from './SegmentBuilderModal';
import { SyncWebhookModal } from './SyncWebhookModal';

const PAGE_LIMIT = 50;

export function ContactsWorkspace() {
  const { alertDialog, confirmDialog, toast } = useUiFeedback();
  const [tab, setTab] = useState<'contacts' | 'pipeline' | 'offers'>('contacts');

  // Data state
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [stats, setStats] = useState<ContactsStats>({
    totalAll: 0,
    totalActive: 0,
    totalInactive: 0,
    totalOptOut: 0,
    unassignedCount: 0,
  });
  const [groups, setGroups] = useState<ContactGroupItem[]>([]);
  const [segments, setSegments] = useState<ContactSegment[]>([]);
  const [customFields, setCustomFields] = useState<ContactCustomField[]>([]);
  const [deals, setDeals] = useState<DealItem[]>([]);

  // Filters & UI state
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedGroup, setSelectedGroup] = useState('ALL');
  const [selectedSegmentId, setSelectedSegmentId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive' | 'opt_out'>('all');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [sessionSynced, setSessionSynced] = useState(false);

  // Selection & bulk actions
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkGroupMode, setBulkGroupMode] = useState<'select' | 'new'>('select');
  const [bulkGroupTarget, setBulkGroupTarget] = useState('');

  // Modals & Drawers
  const [selectedContact, setSelectedContact] = useState<ContactItem | null>(null);
  const [editingGroup, setEditingGroup] = useState<ContactGroupItem | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showDuplicates, setShowDuplicates] = useState(false);
  const [showCustomFields, setShowCustomFields] = useState(false);
  const [showSegmentModal, setShowSegmentModal] = useState(false);
  const [editingSegment, setEditingSegment] = useState<ContactSegment | null>(null);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupParentId, setNewGroupParentId] = useState('');
  const [showSyncModal, setShowSyncModal] = useState(false);

  // Busy flags
  const [syncingWa, setSyncingWa] = useState(false);
  const [verifyingWa, setVerifyingWa] = useState(false);

  // Initialize search query from URL & sync server cookie session
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const q = new URLSearchParams(window.location.search).get('search');
      if (q) {
        setSearchInput(q);
        setDebouncedSearch(q);
      }
    }
    void ensureServerSessionSynced().finally(() => setSessionSynced(true));
  }, []);

  // Debounce search input (350ms)
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchInput.trim()), 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadMetadata = useCallback(async () => {
    const [gRes, sRes, cfRes, dRes] = await Promise.all([
      fetchContactGroupsAction(),
      fetchSegmentsAction(),
      fetchCustomFieldsAction(),
      fetchDealsAction(),
    ]);
    if (gRes.ok) setGroups(gRes.data);
    if (sRes.ok) setSegments(sRes.data);
    if (cfRes.ok) setCustomFields(cfRes.data);
    if (dRes.ok) setDeals(dRes.data);
  }, []);

  const loadContacts = useCallback(
    async (cursorToUse?: string | null, append = false) => {
      if (append) setLoadingMore(true);
      else setLoading(true);

      try {
        const res = await fetchContactsPageAction({
          search: debouncedSearch || undefined,
          tag: selectedSegmentId ? undefined : selectedGroup,
          active:
            statusFilter === 'active' ? 'true' : statusFilter === 'inactive' ? 'false' : 'all',
          optIn: statusFilter === 'opt_out' ? 'blacklisted' : 'all',
          segmentId: selectedSegmentId ?? undefined,
          cursor: cursorToUse ?? undefined,
          limit: PAGE_LIMIT,
        });
        if (!res.ok) {
          if (res.code !== 'SESSION_MISSING') {
            toast(res.error, 'error');
          }
          return;
        }
        setContacts((prev) => (append ? [...prev, ...res.data.items] : res.data.items));
        setNextCursor(res.data.nextCursor);
        setHasMore(res.data.hasMore);
        setTotalCount(res.data.totalCount);
        setStats(res.data.stats);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [debouncedSearch, selectedGroup, selectedSegmentId, statusFilter, toast],
  );

  useEffect(() => {
    if (!sessionSynced) return;
    void loadMetadata();
  }, [sessionSynced, loadMetadata]);

  useEffect(() => {
    if (!sessionSynced) return;
    setSelectedIds([]);
    void loadContacts(null, false);
  }, [sessionSynced, loadContacts]);

  const refreshAll = async () => {
    await Promise.all([loadContacts(null, false), loadMetadata()]);
  };

  const handleExportCsvStream = () => {
    const qs = new URLSearchParams();
    if (debouncedSearch) qs.set('search', debouncedSearch);
    if (!selectedSegmentId && selectedGroup !== 'ALL') qs.set('tag', selectedGroup);
    if (statusFilter === 'active') qs.set('active', 'true');
    if (statusFilter === 'inactive') qs.set('active', 'false');
    if (statusFilter === 'opt_out') qs.set('optIn', 'blacklisted');
    if (selectedSegmentId) qs.set('segmentId', selectedSegmentId);
    const url = `/api/contacts/export${qs.toString() ? `?${qs.toString()}` : ''}`;
    window.location.href = url;
    toast('Menyiapkan unduhan CSV streaming...', 'info');
  };

  const handleSyncWa = async () => {
    setSyncingWa(true);
    try {
      const res = await syncWaContactsAction();
      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }
      toast(
        `Berhasil menarik ${res.data.syncedCount} kontak dari ${res.data.instancesChecked} perangkat WA.`,
        'success',
      );
      await refreshAll();
    } finally {
      setSyncingWa(false);
    }
  };

  const handleVerifyWa = async () => {
    setVerifyingWa(true);
    try {
      const res = await verifyWaContactsAction(selectedIds.length > 0 ? selectedIds : undefined);
      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }
      if (!res.data.ok) {
        await alertDialog({
          variant: 'warning',
          title: 'Verifikasi Nomor WA Gagal',
          message:
            res.data.message || 'Pastikan minimal 1 nomor WhatsApp sedang terhubung (Online).',
        });
        return;
      }
      await loadContacts(null, false);
      await alertDialog({
        variant: 'success',
        title: 'Verifikasi Nomor WA Selesai',
        message: `${res.data.checkedCount} kontak diperiksa: ${res.data.activeCount} aktif di WhatsApp, ${res.data.invalidCount} tidak terdaftar / format salah.`,
      });
    } finally {
      setVerifyingWa(false);
    }
  };

  const handleCreateContact = async (payload: Parameters<typeof createContactAction>[0]) => {
    const res = await createContactAction(payload);
    if (!res.ok) {
      toast(res.error, 'error');
      return false;
    }
    toast('Kontak baru berhasil ditambahkan.', 'success');
    await refreshAll();
    return true;
  };

  const handleSaveContactDetail = async (
    id: string,
    payload: Parameters<typeof updateContactAction>[1],
  ) => {
    const res = await updateContactAction(id, payload);
    if (!res.ok) {
      await alertDialog({
        variant: 'warning',
        title: 'Gagal Memperbarui Kontak',
        message: res.error,
      });
      return;
    }
    setSelectedContact(res.data);
    toast('Perubahan kontak berhasil disimpan.', 'success');
    await refreshAll();
  };

  const handleToggleActive = async (c: ContactItem, nextActive: boolean) => {
    const res = await updateContactAction(c.id, {
      isActive: nextActive,
      inactiveReason: nextActive ? null : 'Dinonaktifkan manual oleh admin',
    });
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    if (selectedContact?.id === c.id) setSelectedContact(res.data);
    toast(
      nextActive
        ? `${c.name || c.phone} diaktifkan kembali.`
        : `${c.name || c.phone} dinonaktifkan.`,
      'success',
    );
    await refreshAll();
  };

  const handleToggleOptIn = async (id: string) => {
    const res = await toggleContactOptInAction(id);
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    if (selectedContact?.id === id) setSelectedContact(res.data);
    toast(
      res.data.optInBroadcast
        ? 'Izin pesan promo diaktifkan (Opt-In).'
        : 'Kontak dikeluarkan dari daftar promo (Opt-Out).',
      'success',
    );
    await loadContacts(null, false);
  };

  const handleDeleteContact = async (c: ContactItem) => {
    const ok = await confirmDialog({
      title: 'Hapus Kontak',
      message: `Hapus kontak "${c.name || '+' + c.phone}"? Data dapat ditelusuri di riwayat aktivitas (soft delete).`,
      confirmLabel: 'Hapus Kontak',
    });
    if (!ok) return;
    const res = await deleteContactAction(c.id);
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    if (selectedContact?.id === c.id) setSelectedContact(null);
    toast('Kontak berhasil dihapus.', 'success');
    await refreshAll();
  };

  const handleBulkAssignGroup = async () => {
    if (!bulkGroupTarget.trim() || selectedIds.length === 0) return;
    const res = await bulkAssignGroupAction({
      contactIds: selectedIds,
      groupName: bulkGroupTarget.trim(),
      mode: 'add',
    });
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    setSelectedIds([]);
    setBulkGroupTarget('');
    setBulkGroupMode('select');
    toast(`${res.data.updated} kontak ditambahkan ke grup.`, 'success');
    await refreshAll();
  };

  const handleBulkOptOut = async (optInBroadcast: boolean, addBlacklistTag = false) => {
    if (selectedIds.length === 0) return;
    const ok = await confirmDialog({
      title: optInBroadcast ? 'Aktifkan Kembali Promo' : 'Blokir Promo Massal',
      message: optInBroadcast
        ? `Aktifkan kembali izin broadcast untuk ${selectedIds.length} kontak terpilih?`
        : `Hentikan broadcast & masukkan ${selectedIds.length} kontak terpilih ke Daftar Blokir?`,
      confirmLabel: optInBroadcast ? 'Aktifkan' : 'Blokir Promo',
      danger: !optInBroadcast,
    });
    if (!ok) return;
    const res = await bulkOptOutAction({
      contactIds: selectedIds,
      optInBroadcast,
      addBlacklistTag,
    });
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    setSelectedIds([]);
    toast(`${res.data.updated} kontak berhasil diperbarui.`, 'success');
    await refreshAll();
  };

  const handleCreateGroupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    const res = await createGroupAction({
      name: newGroupName.trim(),
      parentId: newGroupParentId || null,
    });
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    setShowCreateGroup(false);
    setNewGroupName('');
    setNewGroupParentId('');
    toast('Grup baru berhasil dibuat.', 'success');
    await loadMetadata();
  };

  const handleDeleteGroup = async (group: ContactGroupItem) => {
    const ok = await confirmDialog({
      title: 'Hapus Grup Kontak',
      message: `Hapus grup "${group.name}"? Kontak di dalamnya TIDAK dihapus dan tetap tersimpan.`,
      confirmLabel: 'Hapus Grup',
    });
    if (!ok) return;
    const res = await deleteGroupAction(group.id);
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    if (selectedGroup === group.name) setSelectedGroup('ALL');
    if (editingGroup?.id === group.id) setEditingGroup(null);
    toast(`Grup "${group.name}" dihapus.`, 'success');
    await refreshAll();
  };

  const handleSaveGroupInfo = async (payload: {
    id: string;
    name: string;
    parentId: string | null;
    description: string | null;
  }) => {
    const res = await updateGroupAction(payload.id, {
      name: payload.name,
      parentId: payload.parentId,
      description: payload.description,
    });
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    if (editingGroup && selectedGroup === editingGroup.name) setSelectedGroup(res.data.name);
    setEditingGroup({
      ...(editingGroup as ContactGroupItem),
      name: res.data.name,
      parentId: res.data.parentId,
      description: res.data.description,
    });
    toast('Informasi grup berhasil disimpan.', 'success');
    await refreshAll();
  };

  const handleGroupMembersAction = async (
    groupId: string,
    action: 'move' | 'copy' | 'remove',
    contactIds: string[],
  ) => {
    const res = await updateGroupMembersAction(groupId, { action, contactIds });
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    toast(`${res.data.updated} kontak berhasil diperbarui.`, 'success');
    await refreshAll();
  };

  const handleSaveSegment = async (payload: {
    id?: string;
    name: string;
    description: string | null;
    matchMode: 'all' | 'any';
    rules: SegmentRule[];
  }) => {
    const res = payload.id
      ? await updateSegmentAction(payload.id, payload)
      : await createSegmentAction(payload);
    if (!res.ok) {
      toast(res.error, 'error');
      return false;
    }
    toast(payload.id ? 'Segmen berhasil diperbarui.' : 'Segmen dinamis berhasil dibuat.', 'success');
    await loadMetadata();
    return true;
  };

  const handleDeleteSegment = async (seg: ContactSegment) => {
    const ok = await confirmDialog({
      title: 'Hapus Segmen Dinamis',
      message: `Hapus segmen "${seg.name}"? Kontak tidak akan terhapus.`,
      confirmLabel: 'Hapus Segmen',
    });
    if (!ok) return;
    const res = await deleteSegmentAction(seg.id);
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    if (selectedSegmentId === seg.id) setSelectedSegmentId(null);
    toast('Segmen dihapus.', 'success');
    await loadMetadata();
  };

  const handleCreateCustomField = async (payload: {
    fieldKey: string;
    label: string;
    fieldType: CustomFieldType;
    options?: string[];
  }) => {
    const res = await createCustomFieldAction(payload);
    if (!res.ok) {
      toast(res.error, 'error');
      return false;
    }
    toast(`Field "{{${res.data.fieldKey}}}" ditambahkan.`, 'success');
    await loadMetadata();
    return true;
  };

  const handleDeleteCustomField = async (id: string, label: string) => {
    const ok = await confirmDialog({
      title: 'Hapus Custom Field',
      message: `Hapus kolom "${label}" dari daftar custom fields?`,
      confirmLabel: 'Hapus',
    });
    if (!ok) return;
    const res = await deleteCustomFieldAction(id);
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    toast('Custom field dihapus.', 'success');
    await loadMetadata();
  };

  const handleMoveDealStage = async (dealId: string, stage: string) => {
    const res = await moveDealStageAction(dealId, stage);
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    await loadMetadata();
  };

  const activeSegment = selectedSegmentId
    ? segments.find((s) => s.id === selectedSegmentId) ?? null
    : null;

  return (
    <AppShell
      title="Kontak & Sales"
      action={
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleSyncWa()}
            disabled={syncingWa}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${syncingWa ? 'animate-spin' : ''}`}
              strokeWidth={1.75}
            />
            {syncingWa ? 'Menarik...' : 'Tarik dari WA'}
          </button>
          <button
            type="button"
            onClick={() => void handleVerifyWa()}
            disabled={verifyingWa}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <ShieldCheck
              className={`h-3.5 w-3.5 ${verifyingWa ? 'animate-pulse' : ''}`}
              strokeWidth={1.75}
            />
            {verifyingWa
              ? 'Memeriksa...'
              : selectedIds.length > 0
                ? `Cek WA (${selectedIds.length})`
                : 'Cek Nomor WA'}
          </button>
          <button
            type="button"
            onClick={() => setShowDuplicates(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-700 hover:bg-amber-100"
          >
            <GitMerge className="h-3.5 w-3.5" strokeWidth={1.75} />
            Cek Duplikat
          </button>
          <button
            type="button"
            onClick={() => setShowCustomFields(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
            Custom Fields
          </button>
          <button
            type="button"
            onClick={() => setShowImport(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
            Import Excel/CSV
          </button>
          <button
            type="button"
            onClick={handleExportCsvStream}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => setShowCreateGroup(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <FolderPlus className="h-3.5 w-3.5" strokeWidth={1.75} />
            Buat Grup
          </button>
          <button
            type="button"
            onClick={() => setShowSyncModal(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-700 hover:bg-blue-100"
          >
            <Webhook className="h-3.5 w-3.5" strokeWidth={1.75} />
            Sync ERP
          </button>
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} />
            Tambah Kontak
          </button>
        </div>
      }
    >
      {/* Top Tabs */}
      <div className="mb-5 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab('contacts')}
          className={`rounded-lg px-4 py-2 text-xs font-semibold tabular-nums transition ${
            tab === 'contacts'
              ? 'bg-primary text-primary-foreground'
              : 'border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
          }`}
        >
          Buku Kontak ({stats.totalAll.toLocaleString('id-ID')})
        </button>
        <button
          type="button"
          onClick={() => setTab('pipeline')}
          className={`rounded-lg px-4 py-2 text-xs font-semibold tabular-nums transition ${
            tab === 'pipeline'
              ? 'bg-primary text-primary-foreground'
              : 'border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
          }`}
        >
          Pipeline Sales ({deals.length.toLocaleString('id-ID')})
        </button>
        <button
          type="button"
          onClick={() => setTab('offers')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition ${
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
          <GroupEditorView
            group={editingGroup}
            allGroups={groups}
            contacts={contacts}
            onBack={() => setEditingGroup(null)}
            onSaveInfo={handleSaveGroupInfo}
            onMembersAction={handleGroupMembersAction}
          />
        ) : (
          <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
            <GroupsAndSegmentsSidebar
              groups={groups}
              segments={segments}
              stats={stats}
              selectedGroup={selectedGroup}
              selectedSegmentId={selectedSegmentId}
              expandedGroups={expandedGroups}
              collapsed={sidebarCollapsed}
              onToggleCollapsed={() => setSidebarCollapsed((p) => !p)}
              onToggleExpand={(id) =>
                setExpandedGroups((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }))
              }
              onSelectGroup={(name) => {
                setSelectedSegmentId(null);
                setSelectedGroup(name);
              }}
              onSelectSegment={(id) => {
                setSelectedSegmentId(id);
                setSelectedGroup('ALL');
              }}
              onCreateGroup={() => {
                setNewGroupName('');
                setNewGroupParentId('');
                setShowCreateGroup(true);
              }}
              onEditGroup={(g) => setEditingGroup(g)}
              onDeleteGroup={(g) => void handleDeleteGroup(g)}
              onCreateSegment={() => {
                setEditingSegment(null);
                setShowSegmentModal(true);
              }}
              onEditSegment={(seg) => {
                setEditingSegment(seg);
                setShowSegmentModal(true);
              }}
              onDeleteSegment={(seg) => void handleDeleteSegment(seg)}
            />

            <div className="min-w-0 flex-1 overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 p-4">
                <div className="relative min-w-[240px] flex-1">
                  <Search
                    className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 text-slate-400"
                    strokeWidth={1.75}
                  />
                  <input
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Cari nama, nomor WA, email, atau multi-kata (misal: budi; cv)..."
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pe-8 ps-9 text-xs outline-none focus:border-primary focus:bg-white"
                  />
                  {searchInput && (
                    <button
                      type="button"
                      onClick={() => setSearchInput('')}
                      className="absolute end-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: 'Semua' },
                      { id: 'active', label: `Aktif (${stats.totalActive.toLocaleString('id-ID')})` },
                      {
                        id: 'inactive',
                        label: `Nonaktif (${stats.totalInactive.toLocaleString('id-ID')})`,
                      },
                      {
                        id: 'opt_out',
                        label: `Opt-Out / Blokir (${stats.totalOptOut.toLocaleString('id-ID')})`,
                      },
                    ] as const
                  ).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setStatusFilter(st.id)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold tabular-nums transition ${
                        statusFilter === st.id
                          ? 'bg-primary text-primary-foreground'
                          : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              {activeSegment && (
                <div className="flex items-center justify-between border-b border-blue-100 bg-blue-50/60 px-4 py-2 text-xs text-blue-800">
                  <span>
                    Menampilkan Segmen Dinamis: <strong>{activeSegment.name}</strong>
                    {activeSegment.description ? ` — ${activeSegment.description}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedSegmentId(null)}
                    className="font-semibold underline hover:no-underline"
                  >
                    Tampilkan Semua
                  </button>
                </div>
              )}

              <ContactsTable
                contacts={contacts}
                groups={groups}
                loading={loading}
                loadingMore={loadingMore}
                hasMore={hasMore}
                totalCount={totalCount}
                selectedIds={selectedIds}
                bulkGroupMode={bulkGroupMode}
                bulkGroupTarget={bulkGroupTarget}
                onBulkGroupModeChange={setBulkGroupMode}
                onBulkGroupTargetChange={setBulkGroupTarget}
                onToggleSelect={(id, checked) =>
                  setSelectedIds((prev) =>
                    checked ? [...prev, id] : prev.filter((item) => item !== id),
                  )
                }
                onToggleSelectAll={(checked) =>
                  setSelectedIds(checked ? contacts.map((c) => c.id) : [])
                }
                onClearSelection={() => {
                  setSelectedIds([]);
                  setBulkGroupMode('select');
                  setBulkGroupTarget('');
                }}
                onBulkAssignGroup={() => void handleBulkAssignGroup()}
                onBulkOptOut={(optIn, addBlacklist) => void handleBulkOptOut(optIn, addBlacklist)}
                onOpenDetail={(c) => setSelectedContact(c)}
                onToggleOptIn={(id) => void handleToggleOptIn(id)}
                onDeleteContact={(c) => void handleDeleteContact(c)}
                onLoadMore={() => void loadContacts(nextCursor, true)}
                onOpenAdd={() => setShowAdd(true)}
              />
            </div>
          </div>
        )
      ) : tab === 'pipeline' ? (
        <SalesPipelineTab deals={deals} onMoveStage={(id, stage) => void handleMoveDealStage(id, stage)} />
      ) : (
        <PartnerOffersTab />
      )}

      {/* Drawers & Modals */}
      <ContactDetailDrawer
        contact={selectedContact}
        groups={groups}
        customFields={customFields}
        deals={deals}
        onClose={() => setSelectedContact(null)}
        onSave={handleSaveContactDetail}
        onToggleActive={handleToggleActive}
        onToggleOptIn={handleToggleOptIn}
      />

      <AddContactModal
        open={showAdd}
        groups={groups}
        customFields={customFields}
        defaultGroup={selectedGroup}
        onClose={() => setShowAdd(false)}
        onSubmit={handleCreateContact}
      />

      <BulkImportModal
        open={showImport}
        groups={groups}
        customFields={customFields}
        defaultGroup={selectedGroup}
        onClose={() => setShowImport(false)}
        onCompleted={() => void refreshAll()}
      />

      <DuplicateMergeModal
        open={showDuplicates}
        onClose={() => setShowDuplicates(false)}
        onMerged={() => void refreshAll()}
      />

      <CustomFieldsModal
        open={showCustomFields}
        fields={customFields}
        onClose={() => setShowCustomFields(false)}
        onCreate={handleCreateCustomField}
        onDelete={handleDeleteCustomField}
      />

      <SegmentBuilderModal
        open={showSegmentModal}
        editingSegment={editingSegment}
        customFields={customFields}
        onClose={() => setShowSegmentModal(false)}
        onSave={handleSaveSegment}
      />

      <SyncWebhookModal
        open={showSyncModal}
        selectedGroup={selectedGroup}
        selectedIds={selectedIds}
        onClose={() => setShowSyncModal(false)}
        onSynced={() => void refreshAll()}
      />

      {showCreateGroup && (
        <div
          onClick={() => setShowCreateGroup(false)}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateGroupSubmit}
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
          >
            <h3 className="font-heading text-lg font-bold text-slate-900">Buat Grup Kontak Baru</h3>
            <p className="mt-1 text-xs text-slate-500">
              Kelompokkan pelanggan untuk broadcast tertarget &amp; sinkronisasi aplikasi utama.
            </p>
            <input
              required
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder="Misal: Agen Besar, Reseller VIP"
              className="mt-4 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-primary"
            />
            <div className="mt-3">
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Induk Grup / Parent (Opsional)
              </label>
              <select
                value={newGroupParentId}
                onChange={(e) => setNewGroupParentId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                <option value="">-- Tidak Ada (Grup Utama) --</option>
                {groups
                  .filter((g) => !g.id.startsWith('tag:'))
                  .map((g) => (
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
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
              >
                Simpan Grup
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
