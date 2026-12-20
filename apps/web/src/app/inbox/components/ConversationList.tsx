'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Filter,
  Loader2,
  MessageSquare,
  Search,
  Users,
  X,
} from 'lucide-react';
import { EmptyState, SectionSkeleton } from '@/components/shared';
import { HandlerBadge } from '@/components/StatusPill';
import {
  formatRelativeTime,
  type AgentViewer,
  type AssignedToFilter,
  type ChannelOption,
  type ConversationItem,
  type InboxFilters,
  type InboxQuickFilter,
  type TicketStatus,
} from '../types';

interface ConversationListProps {
  conversations: ConversationItem[];
  selectedId: string | null;
  filters: InboxFilters;
  channels: ChannelOption[];
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  currentUserId?: string;
  presenceMap: Record<string, AgentViewer[]>;
  botRoleFilter: string;
  botNameFilter: string;
  channelIdsFilter: string[];
  onClearBotFilter: () => void;
  onFiltersChange: (next: Partial<InboxFilters>) => void;
  onSelect: (conv: ConversationItem) => void;
  onLoadMore: () => void;
}

const QUICK_TABS: Array<{ id: InboxQuickFilter; label: string }> = [
  { id: 'all', label: 'Semua' },
  { id: 'handover', label: 'Butuh Admin' },
  { id: 'ai', label: 'AI' },
  { id: 'snoozed', label: 'Ditunda' },
  { id: 'closed', label: 'Selesai' },
];

const TICKET_STATUS_LABEL: Record<TicketStatus, { label: string; cls: string }> = {
  open: { label: 'Open', cls: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15' },
  pending: { label: 'Pending', cls: 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/15' },
  snoozed: { label: 'Ditunda', cls: 'bg-sky-50 text-sky-700 ring-1 ring-sky-600/15' },
  resolved: { label: 'Selesai', cls: 'bg-slate-100 text-slate-600 ring-1 ring-slate-300/60' },
};

export const ConversationList = React.memo(function ConversationList({
  conversations,
  selectedId,
  filters,
  channels,
  loading,
  loadingMore,
  hasMore,
  currentUserId,
  presenceMap,
  botRoleFilter,
  botNameFilter,
  channelIdsFilter,
  onClearBotFilter,
  onFiltersChange,
  onSelect,
  onLoadMore,
}: ConversationListProps) {
  const [searchInput, setSearchInput] = useState(filters.search ?? '');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  useEffect(() => {
    setSearchInput(filters.search ?? '');
  }, [filters.search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if ((filters.search ?? '') !== searchInput) {
        onFiltersChange({ search: searchInput });
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput, filters.search, onFiltersChange]);

  const activeAdvancedCount = useMemo(() => {
    let count = 0;
    if (filters.channelId) count += 1;
    if (filters.ticketStatus) count += 1;
    if (filters.unreadOnly) count += 1;
    if (filters.tag?.trim()) count += 1;
    if (filters.assignedTo && filters.assignedTo !== 'all') count += 1;
    return count;
  }, [filters]);

  const visibleConversations = useMemo(() => {
    if (!botRoleFilter && channelIdsFilter.length === 0) return conversations;
    return conversations.filter((conv) => {
      const matchRole = botRoleFilter && conv.activeHandler === botRoleFilter;
      const matchChannel =
        channelIdsFilter.length > 0 && channelIdsFilter.includes(conv.channelId);
      return matchRole || matchChannel;
    });
  }, [conversations, botRoleFilter, channelIdsFilter]);

  return (
    <div className="flex min-h-0 flex-col overflow-hidden border-r border-slate-200/80 bg-white lg:col-span-3">
      {/* Search & Advanced Filter Toggle */}
      <div className="border-b border-slate-100 p-3 space-y-2.5">
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              strokeWidth={1.75}
            />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari nama atau nomor WA..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50/70 py-1.5 pl-8 pr-7 text-xs text-slate-800 outline-none transition focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/20"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                aria-label="Hapus pencarian"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowAdvancedFilters((prev) => !prev)}
            title="Filter lanjutan"
            className={`relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition ${
              showAdvancedFilters || activeAdvancedCount > 0
                ? 'border-primary bg-accent text-accent-foreground'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Filter className="h-3.5 w-3.5" strokeWidth={1.75} />
            {activeAdvancedCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold text-primary-foreground tabular-nums">
                {activeAdvancedCount}
              </span>
            )}
          </button>
        </div>

        {/* Quick Status Tabs */}
        <div className="flex flex-wrap gap-1">
          {QUICK_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onFiltersChange({ filter: t.id })}
              className={`rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                filters.filter === t.id
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Collapsible Advanced Filters */}
        {showAdvancedFilters && (
          <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 text-[11px]">
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={filters.ticketStatus ?? ''}
                onChange={(e) =>
                  onFiltersChange({
                    ticketStatus: e.target.value as '' | TicketStatus,
                  })
                }
                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] text-slate-700 outline-none focus:border-primary"
              >
                <option value="">Status: Semua</option>
                <option value="open">Status: Open</option>
                <option value="pending">Status: Pending</option>
                <option value="snoozed">Status: Ditunda</option>
                <option value="resolved">Status: Selesai</option>
              </select>

              <select
                value={filters.assignedTo ?? 'all'}
                onChange={(e) =>
                  onFiltersChange({
                    assignedTo: e.target.value as AssignedToFilter,
                  })
                }
                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] text-slate-700 outline-none focus:border-primary"
              >
                <option value="all">Agen: Semua</option>
                <option value="me">Ditugaskan ke Saya</option>
                <option value="unassigned">Belum Ditugaskan</option>
              </select>
            </div>

            <select
              value={filters.channelId ?? ''}
              onChange={(e) => onFiltersChange({ channelId: e.target.value })}
              className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] text-slate-700 outline-none focus:border-primary"
            >
              <option value="">Nomor WA / Channel: Semua</option>
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.name}
                  {ch.phoneNumber ? ` (${ch.phoneNumber})` : ''}
                </option>
              ))}
            </select>

            <input
              type="text"
              value={filters.tag ?? ''}
              onChange={(e) => onFiltersChange({ tag: e.target.value })}
              placeholder="Filter berdasarkan label kontak..."
              className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] text-slate-700 outline-none focus:border-primary"
            />

            <div className="flex items-center justify-between pt-0.5">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
                <input
                  type="checkbox"
                  checked={Boolean(filters.unreadOnly)}
                  onChange={(e) => onFiltersChange({ unreadOnly: e.target.checked })}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-primary focus:ring-primary/20"
                />
                <span>Hanya belum dibaca</span>
              </label>

              {activeAdvancedCount > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onFiltersChange({
                      channelId: '',
                      ticketStatus: '',
                      unreadOnly: false,
                      tag: '',
                      assignedTo: 'all',
                    })
                  }
                  className="font-semibold text-rose-600 hover:underline"
                >
                  Reset Filter
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bot Deep-Link Banner */}
      {(botRoleFilter || channelIdsFilter.length > 0) && (
        <div className="flex items-center justify-between gap-2 border-b border-sky-100 bg-sky-50 px-3 py-2 text-xs text-sky-800">
          <span className="truncate font-medium">
            Filter Bot: {botNameFilter || botRoleFilter}
          </span>
          <button
            type="button"
            onClick={onClearBotFilter}
            className="shrink-0 font-semibold text-sky-700 hover:underline"
          >
            Tampilkan Semua
          </button>
        </div>
      )}

      {/* List Body */}
      <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
        {loading ? (
          <div className="p-3">
            <SectionSkeleton rows={5} variant="list" />
          </div>
        ) : visibleConversations.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={MessageSquare}
              title="Belum ada percakapan"
              description="Tidak ditemukan percakapan sesuai filter atau pencarian saat ini."
            />
          </div>
        ) : (
          <>
            {visibleConversations.map((conv) => {
              const isSelected = selectedId === conv.id;
              const otherViewers = (presenceMap[conv.id] ?? []).filter(
                (v) => v.userId !== currentUserId,
              );
              const anyOtherTyping = otherViewers.some((v) => v.isTyping);
              const ticketMeta =
                conv.ticketStatus && TICKET_STATUS_LABEL[conv.ticketStatus]
                  ? TICKET_STATUS_LABEL[conv.ticketStatus]
                  : null;

              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => onSelect(conv)}
                  className={`w-full border-l-2 p-3.5 text-left transition ${
                    isSelected
                      ? 'border-l-primary bg-accent/60'
                      : 'border-l-transparent hover:bg-slate-50/90'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold text-slate-900">
                      {conv.contactName || conv.contactPhone}
                    </span>
                    <span className="shrink-0 text-[10px] font-medium text-slate-400 tabular-nums">
                      {formatRelativeTime(conv.lastMessageAt ?? conv.createdAt)}
                    </span>
                  </div>

                  <p className="mt-0.5 truncate text-xs text-slate-500">
                    {anyOtherTyping
                      ? `${otherViewers.find((v) => v.isTyping)?.fullName ?? 'Agen'} sedang mengetik...`
                      : conv.lastMessagePreview || conv.contactPhone}
                  </p>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1">
                      <HandlerBadge handler={conv.activeHandler} />
                      {ticketMeta && conv.ticketStatus !== 'open' && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${ticketMeta.cls}`}
                        >
                          {ticketMeta.label}
                        </span>
                      )}
                      {conv.snoozedUntil && (
                        <span
                          className="inline-flex items-center gap-0.5 rounded-full bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700"
                          title={`Ditunda sampai ${new Date(conv.snoozedUntil).toLocaleString('id-ID')}`}
                        >
                          <Clock className="h-2.5 w-2.5" strokeWidth={1.75} />
                          Snooze
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {otherViewers.length > 0 && (
                        <span
                          title={`Sedang dibuka oleh: ${otherViewers.map((v) => v.fullName).join(', ')}`}
                          className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                            anyOtherTyping
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          <Users className="h-2.5 w-2.5" strokeWidth={1.75} />
                          <span className="tabular-nums">{otherViewers.length}</span>
                        </span>
                      )}
                      {conv.unreadCount > 0 && (
                        <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground tabular-nums">
                          {conv.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-slate-400">
                    <span className="truncate">{conv.channelName}</span>
                    {conv.assignedAgentName && (
                      <span className="shrink-0 truncate font-medium text-slate-500">
                        {conv.assignedAgentName}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}

            {hasMore && (
              <div className="p-3 text-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={onLoadMore}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
                >
                  {loadingMore && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                  )}
                  {loadingMore ? 'Memuat percakapan...' : 'Muat Lebih Banyak'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
});
