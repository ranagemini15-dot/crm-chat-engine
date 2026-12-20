'use client';

import type React from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  Filter,
  Folder,
  Pencil,
  Plus,
  Trash2,
  Users,
} from 'lucide-react';
import type { ContactGroupItem, ContactSegment, ContactsStats } from '../types';

interface GroupsAndSegmentsSidebarProps {
  groups: ContactGroupItem[];
  segments: ContactSegment[];
  stats: ContactsStats;
  selectedGroup: string;
  selectedSegmentId: string | null;
  expandedGroups: Record<string, boolean>;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onToggleExpand: (groupId: string) => void;
  onSelectGroup: (groupName: string) => void;
  onSelectSegment: (segmentId: string) => void;
  onCreateGroup: () => void;
  onEditGroup: (group: ContactGroupItem) => void;
  onDeleteGroup: (group: ContactGroupItem) => void;
  onCreateSegment: () => void;
  onEditSegment: (segment: ContactSegment) => void;
  onDeleteSegment: (segment: ContactSegment) => void;
}

export function GroupsAndSegmentsSidebar({
  groups,
  segments,
  stats,
  selectedGroup,
  selectedSegmentId,
  expandedGroups,
  collapsed,
  onToggleCollapsed,
  onToggleExpand,
  onSelectGroup,
  onSelectSegment,
  onCreateGroup,
  onEditGroup,
  onDeleteGroup,
  onCreateSegment,
  onEditSegment,
  onDeleteSegment,
}: GroupsAndSegmentsSidebarProps) {
  if (collapsed) {
    return (
      <div className="flex shrink-0 flex-row items-center justify-between rounded-xl border border-slate-200/80 bg-white p-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:w-12 lg:flex-col lg:gap-3 lg:py-3">
        <button
          type="button"
          title="Buka Panel Grup & Segmen"
          onClick={onToggleCollapsed}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-accent-foreground hover:opacity-90"
        >
          <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          title={`Lihat Grup (${groups.length})`}
          onClick={onToggleCollapsed}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
        >
          <Folder className="h-4 w-4" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          title={`Lihat Segmen Dinamis (${segments.length})`}
          onClick={onToggleCollapsed}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
        >
          <Filter className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>
    );
  }

  const validGroupIds = new Set(groups.map((g) => g.id));
  const childrenByParent = new Map<string, ContactGroupItem[]>();
  const rootGroups: ContactGroupItem[] = [];

  for (const g of groups) {
    if (g.parentId && validGroupIds.has(g.parentId)) {
      const list = childrenByParent.get(g.parentId) ?? [];
      list.push(g);
      childrenByParent.set(g.parentId, list);
    } else {
      rootGroups.push(g);
    }
  }

  const renderGroupNode = (g: ContactGroupItem, depth: number): React.ReactNode => {
    const children = childrenByParent.get(g.id) ?? [];
    const hasChildren = children.length > 0;
    const isExpanded = expandedGroups[g.id] ?? true;
    const isActive = !selectedSegmentId && selectedGroup === g.name;

    return (
      <div key={g.id}>
        <div
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          className={`group flex items-center justify-between rounded-lg py-1.5 pe-2 text-xs transition ${
            isActive
              ? 'bg-accent font-semibold text-accent-foreground'
              : 'text-slate-700 hover:bg-slate-50'
          }`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-1">
            {hasChildren ? (
              <button
                type="button"
                onClick={() => onToggleExpand(g.id)}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
              >
                {isExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
              </button>
            ) : (
              <span className="w-4 shrink-0" />
            )}
            <button
              type="button"
              onClick={() => onSelectGroup(g.name)}
              className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
            >
              <Folder className="h-3.5 w-3.5 shrink-0 text-slate-400" strokeWidth={1.75} />
              <span className="truncate">{g.name}</span>
            </button>
          </div>
          <div className="flex items-center gap-1">
            <span className="text-[11px] tabular-nums text-slate-400">
              {g.memberCount.toLocaleString('id-ID')}
            </span>
            <button
              type="button"
              title="Lihat Anggota Grup"
              onClick={() => onSelectGroup(g.name)}
              className="hidden rounded p-0.5 text-slate-400 hover:text-blue-600 group-hover:inline-flex"
            >
              <Eye className="h-3 w-3" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title="Edit Grup & Anggota"
              onClick={() => onEditGroup(g)}
              className="hidden rounded p-0.5 text-slate-400 hover:text-amber-600 group-hover:inline-flex"
            >
              <Pencil className="h-3 w-3" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title="Hapus Grup (Kontak tetap aman)"
              onClick={() => onDeleteGroup(g)}
              className="hidden rounded p-0.5 text-slate-400 hover:text-rose-600 group-hover:inline-flex"
            >
              <Trash2 className="h-3 w-3" strokeWidth={1.75} />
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

  return (
    <div className="w-full shrink-0 space-y-4 lg:w-72">
      {/* Static Groups Card */}
      <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="mb-3 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500">
          <span>Grup Kontak ({groups.length})</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onCreateGroup}
              title="Buat Grup Baru"
              className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-accent text-accent-foreground hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={onToggleCollapsed}
              title="Ciutkan Panel"
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>
        </div>

        <div className="space-y-1">
          <button
            type="button"
            onClick={() => onSelectGroup('ALL')}
            className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold transition ${
              !selectedSegmentId && selectedGroup === 'ALL'
                ? 'bg-accent text-accent-foreground'
                : 'text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span className="flex items-center gap-2">
              <Users className="h-3.5 w-3.5" strokeWidth={1.75} />
              Semua Kontak
            </span>
            <span className="tabular-nums">{stats.totalAll.toLocaleString('id-ID')}</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectGroup('__NONE__')}
            className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium transition ${
              !selectedSegmentId && selectedGroup === '__NONE__'
                ? 'bg-accent font-semibold text-accent-foreground'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <span className="flex items-center gap-2">
              <Folder className="h-3.5 w-3.5 text-slate-400" strokeWidth={1.75} />
              Tanpa Grup (-)
            </span>
            <span className="tabular-nums">{stats.unassignedCount.toLocaleString('id-ID')}</span>
          </button>

          <div className="max-h-[300px] space-y-0.5 overflow-y-auto pt-1">
            {rootGroups.map((rg) => renderGroupNode(rg, 0))}
          </div>
        </div>
      </div>

      {/* Dynamic Segments Card */}
      <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="mb-3 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500">
          <span>Segmen Dinamis ({segments.length})</span>
          <button
            type="button"
            onClick={onCreateSegment}
            title="Buat Segmen Dinamis Baru"
            className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-accent text-accent-foreground hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>

        {segments.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 p-3 text-[11px] text-slate-500">
            Simpan filter otomatis (mis. &ldquo;VIP Aktif 30 Hari&rdquo;) agar langsung siap dipakai untuk Broadcast.
          </p>
        ) : (
          <div className="space-y-1">
            {segments.map((seg) => {
              const isActive = selectedSegmentId === seg.id;
              return (
                <div
                  key={seg.id}
                  className={`group flex items-center justify-between rounded-lg px-2.5 py-2 text-xs transition ${
                    isActive
                      ? 'bg-accent font-semibold text-accent-foreground'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectSegment(seg.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <Filter className="h-3.5 w-3.5 shrink-0 text-slate-400" strokeWidth={1.75} />
                    <span className="truncate">{seg.name}</span>
                  </button>
                  <div className="flex items-center gap-1">
                    <span className="text-[11px] tabular-nums text-slate-400">
                      {(seg.estimatedCount ?? 0).toLocaleString('id-ID')}
                    </span>
                    <button
                      type="button"
                      title="Edit Aturan Segmen"
                      onClick={() => onEditSegment(seg)}
                      className="hidden rounded p-0.5 text-slate-400 hover:text-amber-600 group-hover:inline-flex"
                    >
                      <Pencil className="h-3 w-3" strokeWidth={1.75} />
                    </button>
                    <button
                      type="button"
                      title="Hapus Segmen"
                      onClick={() => onDeleteSegment(seg)}
                      className="hidden rounded p-0.5 text-slate-400 hover:text-rose-600 group-hover:inline-flex"
                    >
                      <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
