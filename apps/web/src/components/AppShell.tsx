'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Command,
  GitBranch,
  Globe,
  HelpCircle,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  Moon,
  MousePointerClick,
  Plug,
  Search,
  Server,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sun,
  Users,
  Workflow,
  X,
} from 'lucide-react';
import { apiFetch, clearAuthSession, getAuthToken, getStoredUser, type StoredUser } from '@/lib/api';
import { findHelpTopicByRoute, HELP_TOPICS } from '@/lib/help-manual';

interface NavItem {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  allowedRoles?: string[];
}

const NAV_GROUPS: Array<{ group: string; items: NavItem[] }> = [
  {
    group: 'Utama',
    items: [
      { href: '/', label: 'Dashboard', icon: LayoutDashboard },
      { href: '/inbox', label: 'Live Chat & AI', icon: MessageSquare },
    ],
  },
  {
    group: 'Kampanye & Kontak',
    items: [
      { href: '/broadcasts', label: 'Broadcast / Blast', icon: Megaphone, allowedRoles: ['owner', 'admin', 'supervisor'] },
      { href: '/contacts', label: 'Kontak & Sales', icon: Users },
      { href: '/ctwa', label: 'Iklan WA (CTWA)', icon: MousePointerClick, allowedRoles: ['owner', 'admin', 'supervisor'] },
      { href: '/commerce', label: 'Commerce & Order', icon: ShoppingBag },
      { href: '/loyalty', label: 'Loyalty & Poin', icon: Award },
    ],
  },
  {
    group: 'Kecerdasan & Data',
    items: [
      { href: '/bots', label: 'Otak AI (3 Bot)', icon: Bot, allowedRoles: ['owner', 'admin', 'supervisor'] },
      { href: '/flows', label: 'WhatsApp Flows', icon: Workflow, allowedRoles: ['owner', 'admin', 'supervisor'] },
      { href: '/workflows', label: 'Automasi Workflow', icon: GitBranch, allowedRoles: ['owner', 'admin', 'supervisor'] },
      { href: '/reports', label: 'Analisa Bisnis & SLA', icon: BarChart3 },
    ],
  },
  {
    group: 'Sistem',
    items: [
      { href: '/channels', label: 'Nomor WhatsApp', icon: Smartphone, allowedRoles: ['owner', 'admin', 'supervisor'] },
      { href: '/omnichannel', label: 'Saluran Omnichannel', icon: Globe, allowedRoles: ['owner', 'admin', 'supervisor'] },
      { href: '/integrations', label: 'Integrasi ERP / POS', icon: Plug, allowedRoles: ['owner', 'admin'] },
      { href: '/settings', label: 'Pengaturan', icon: Settings, allowedRoles: ['owner', 'admin'] },
      { href: '/users', label: 'Manajemen User', icon: ShieldCheck, allowedRoles: ['owner', 'admin'] },
      { href: '/help', label: 'Buku Panduan', icon: BookOpen },
      { href: '/super-admin', label: 'Super Admin', icon: Server, allowedRoles: ['super_admin'] },
    ],
  },
];

export function AppShell({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<StoredUser | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [dark, setDark] = useState(false);
  const [showCommandModal, setShowCommandModal] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [selectedHelpId, setSelectedHelpId] = useState<string | null>(null);
  const [cmdQuery, setCmdQuery] = useState('');
  const [handoverCount, setHandoverCount] = useState(0);
  const [offlineCount, setOfflineCount] = useState(0);
  const [tenantInfo, setTenantInfo] = useState<{
    name: string;
    shortId?: string;
    logoUrl?: string;
  } | null>(null);

  useEffect(() => {
    const token = getAuthToken();
    const stored = getStoredUser();
    if (!token || !stored) {
      router.replace('/login');
      return;
    }
    setUser(stored);

    const cachedTenant = localStorage.getItem('crm_tenant');
    if (cachedTenant) {
      try {
        setTenantInfo(JSON.parse(cachedTenant) as { name: string; shortId?: string; logoUrl?: string });
      } catch {
        // ignore
      }
    }

    const savedTheme = localStorage.getItem('crm_theme');
    if (savedTheme === 'dark') {
      document.documentElement.classList.add('dark');
      setDark(true);
    }
    if (localStorage.getItem('crm_sidebar_collapsed') === '1') {
      setCollapsed(true);
    }

    // Fetch live alert badges & workspace tenant profile silently
    void Promise.all([
      apiFetch<Array<{ id: string }>>('/inbox/conversations?filter=handover').catch(() => []),
      apiFetch<Array<{ status: string }>>('/channels').catch(() => []),
      apiFetch<{ tenant?: { name: string; shortId?: string; quotas?: { logoUrl?: string } } }>('/auth/me').catch(() => null),
    ]).then(([handoverRows, channelRows, meRes]) => {
      setHandoverCount(handoverRows.length);
      setOfflineCount(
        channelRows.filter((c) => c.status !== 'open' && c.status !== 'connected').length,
      );
      if (meRes?.tenant?.name) {
        const nextTenant = {
          name: meRes.tenant.name,
          shortId: meRes.tenant.shortId,
          logoUrl: meRes.tenant.quotas?.logoUrl,
        };
        setTenantInfo(nextTenant);
        localStorage.setItem('crm_tenant', JSON.stringify(nextTenant));
      }
    });

    const onTenantUpdated = () => {
      const updated = localStorage.getItem('crm_tenant');
      if (updated) {
        try {
          setTenantInfo(JSON.parse(updated) as { name: string; shortId?: string; logoUrl?: string });
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('crm-tenant-updated', onTenantUpdated);
    return () => {
      window.removeEventListener('crm-tenant-updated', onTenantUpdated);
    };
  }, [router]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowCommandModal((prev) => !prev);
      } else if (e.key === 'F1') {
        e.preventDefault();
        setSelectedHelpId(null);
        setShowHelpModal((prev) => !prev);
      } else if (e.key === 'Escape') {
        setShowCommandModal(false);
        setShowHelpModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem('crm_sidebar_collapsed', next ? '1' : '0');
  };

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    if (next) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('crm_theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('crm_theme', 'light');
    }
  };

  const handleLogout = () => {
    clearAuthSession();
    router.replace('/login');
  };

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 dark:bg-neutral-900">
        <div className="w-full max-w-md space-y-4 rounded-xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-neutral-800 dark:bg-neutral-800">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 animate-pulse rounded-xl bg-emerald-200/80" />
            <div className="space-y-2 flex-1">
              <div className="h-3.5 w-36 animate-pulse rounded bg-slate-200" />
              <div className="h-2.5 w-24 animate-pulse rounded bg-slate-100" />
            </div>
          </div>
          <div className="h-20 animate-pulse rounded-xl bg-slate-100" />
        </div>
      </div>
    );
  }

  const initials = user.fullName
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-neutral-900">
      {mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-[2px] lg:hidden"
        />
      )}

      {/* Fixed Left Sidebar (Dark Slate #0F172A + Emerald Accent) */}
      <aside
        className={`fixed inset-y-0 start-0 z-50 flex flex-col border-e border-slate-800/90 bg-slate-950 text-slate-300 transition-all duration-200 lg:translate-x-0 ${
          collapsed ? 'w-[72px]' : 'w-[248px]'
        } ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div className="flex h-14 items-center justify-between border-b border-slate-800/80 px-4">
          <Link href="/" className="flex items-center gap-2.5 overflow-hidden">
            {tenantInfo?.logoUrl ? (
              <img
                src={tenantInfo.logoUrl}
                alt={tenantInfo.name}
                className="h-8 w-8 shrink-0 rounded-lg border border-slate-700 object-cover"
              />
            ) : (
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600 font-heading text-xs font-bold uppercase text-white">
                {(tenantInfo?.name || 'CRM')
                  .split(' ')
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((w) => w[0])
                  .join('') || 'CR'}
              </span>
            )}
            {!collapsed && (
              <div className="min-w-0 truncate">
                <div className="truncate font-heading text-sm font-bold tracking-tight text-white">
                  {tenantInfo?.name || 'CRMChatEngine'}
                </div>
                <div className="truncate text-[10px] font-medium text-emerald-400">
                  Workspace Enterprise
                </div>
              </div>
            )}
          </Link>
          <button
            type="button"
            onClick={toggleCollapsed}
            title={collapsed ? 'Perluas Sidebar' : 'Lipat Sidebar'}
            className="hidden rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white lg:inline-flex"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
            ) : (
              <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
            )}
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 lg:hidden"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4">
          {NAV_GROUPS.map((section) => {
            const currentRole = (user.role || 'agent').toLowerCase();
            const visibleItems = section.items.filter(
              (item) =>
                currentRole === 'super_admin' ||
                !item.allowedRoles ||
                item.allowedRoles.includes(currentRole),
            );
            if (visibleItems.length === 0) return null;
            return (
              <div key={section.group}>
                {!collapsed && (
                  <div className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    {section.group}
                  </div>
                )}
                <ul className="space-y-0.5">
                  {visibleItems.map((item) => {
                    const Icon = item.icon;
                    const active =
                      item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
                    const badge =
                      item.href === '/inbox' && handoverCount > 0
                        ? handoverCount
                        : item.href === '/channels' && offlineCount > 0
                          ? offlineCount
                          : 0;
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          title={collapsed ? item.label : undefined}
                          onClick={() => setMobileOpen(false)}
                          className={`relative flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                            active
                              ? 'bg-emerald-500/15 font-semibold text-emerald-400'
                              : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                          }`}
                        >
                          {active && (
                            <span
                              aria-hidden="true"
                              className="absolute inset-y-1.5 start-0 w-[3px] rounded-e-full bg-emerald-400"
                            />
                          )}
                          <span className="flex items-center gap-x-3 overflow-hidden">
                            <Icon
                              strokeWidth={1.75}
                              className={`h-4 w-4 shrink-0 ${
                                active ? 'text-emerald-400' : 'text-slate-400'
                              }`}
                            />
                            {!collapsed && <span className="truncate">{item.label}</span>}
                          </span>
                          {!collapsed && badge > 0 && (
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                                item.href === '/inbox'
                                  ? 'bg-amber-400/20 text-amber-300'
                                  : 'bg-rose-500 text-white'
                              }`}
                            >
                              {badge}
                            </span>
                          )}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>

        <div className="border-t border-slate-800/80 p-3">
          <div className={`flex items-center ${collapsed ? 'justify-center' : 'gap-3'}`}>
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-xs font-bold text-emerald-300 ring-1 ring-emerald-500/30">
              {initials || 'AD'}
            </div>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-xs font-semibold text-white">
                    {user.fullName}
                  </span>
                  <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-emerald-300">
                    {user.role || 'agent'}
                  </span>
                </div>
                <div className="truncate text-[11px] text-slate-400">{user.email}</div>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Viewport */}
      <div
        className={`flex min-h-screen flex-col transition-all duration-200 ${
          collapsed ? 'lg:ps-[72px]' : 'lg:ps-[248px]'
        }`}
      >
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-slate-200/80 bg-white/80 px-4 backdrop-blur-md dark:border-neutral-800 dark:bg-neutral-900/90 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="inline-flex items-center justify-center rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 lg:hidden"
            >
              <Menu className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <nav className="flex items-center gap-1.5 text-sm">
              <span className="hidden max-w-[180px] truncate font-medium text-slate-500 sm:inline">
                {tenantInfo?.name || 'Workspace'}
              </span>
              <ChevronRight className="hidden h-3.5 w-3.5 text-slate-400 sm:inline" strokeWidth={1.75} />
              <h1 className="font-heading font-semibold text-slate-900 dark:text-neutral-100">
                {title}
              </h1>
            </nav>

            {/* Quick Command Search (Ctrl+K) */}
            <button
              type="button"
              onClick={() => {
                setCmdQuery('');
                setShowCommandModal(true);
              }}
              className="hidden items-center gap-2 rounded-lg border border-slate-200/80 bg-slate-50/80 px-3 py-1.5 text-xs text-slate-500 transition hover:border-emerald-300 hover:bg-white md:inline-flex"
            >
              <Search className="h-3.5 w-3.5 text-slate-400" strokeWidth={1.75} />
              <span>Cari menu atau kontak...</span>
              <kbd className="inline-flex items-center gap-0.5 rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-400 ring-1 ring-slate-200">
                <Command className="h-2.5 w-2.5" strokeWidth={1.75} />K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-full border border-slate-200/80 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 xl:inline-flex">
              <Clock className="h-3 w-3 text-emerald-600" strokeWidth={1.75} />
              WIB &bull; GMT+07:00
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedHelpId(null);
                setShowHelpModal(true);
              }}
              title="Pusat Bantuan & Panduan (Tekan F1)"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
            >
              <HelpCircle className="h-4 w-4" strokeWidth={1.75} />
              <span className="hidden sm:inline">Bantuan</span>
              <kbd className="hidden rounded border border-emerald-200 bg-white px-1 text-[10px] font-bold text-emerald-700 md:inline">
                F1
              </kbd>
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              title={dark ? 'Mode Terang' : 'Mode Gelap'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200/80 bg-white text-slate-600 hover:bg-slate-50"
            >
              {dark ? (
                <Sun className="h-4 w-4" strokeWidth={1.75} />
              ) : (
                <Moon className="h-4 w-4" strokeWidth={1.75} />
              )}
            </button>
            <Link
              href="/inbox?filter=handover"
              title="Notifikasi Handover & Nomor Offline"
              className="relative inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200/80 bg-white text-slate-600 transition hover:bg-slate-50"
            >
              <Bell className="h-4 w-4" strokeWidth={1.75} />
              {handoverCount + offlineCount > 0 && (
                <span className="absolute -end-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white tabular-nums">
                  {handoverCount + offlineCount}
                </span>
              )}
            </Link>
            <button
              onClick={handleLogout}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200/80 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span className="hidden sm:inline">Keluar</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6 animate-fade-in">
          {(() => {
            const matchedNav = NAV_GROUPS.flatMap((g) => g.items).find((item) =>
              item.href === '/' ? pathname === '/' : pathname.startsWith(item.href),
            );
            const currentRole = (user.role || 'agent').toLowerCase();
            if (
              currentRole !== 'super_admin' &&
              matchedNav?.allowedRoles &&
              !matchedNav.allowedRoles.includes(currentRole)
            ) {
              return (
                <div className="mx-auto mt-12 max-w-md rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
                    <ShieldCheck className="h-6 w-6" />
                  </div>
                  <h2 className="mt-4 text-lg font-bold text-slate-900">Akses Terbatas (403)</h2>
                  <p className="mt-1.5 text-sm text-slate-600">
                    Peran Anda (<span className="font-semibold uppercase">{currentRole}</span>)
                    tidak memiliki izin untuk membuka halaman <strong>{matchedNav.label}</strong>.
                  </p>
                  <Link
                    href="/"
                    className="mt-5 inline-flex rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    Kembali ke Dashboard
                  </Link>
                </div>
              );
            }
            const PageIcon = matchedNav?.icon;
            return (
              <>
                {action && (
                  <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-2.5">
                      {PageIcon && (
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400">
                          <PageIcon className="h-5 w-5" />
                        </div>
                      )}
                      <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                        {title}
                      </h2>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">{action}</div>
                  </div>
                )}
                {children}
              </>
            );
          })()}
        </main>
      </div>

      {/* Command Palette Modal (Ctrl+K) */}
      {showCommandModal && (
        <div
          onClick={() => setShowCommandModal(false)}
          className="fixed inset-0 z-[70] flex items-start justify-center bg-slate-900/50 p-4 pt-20 backdrop-blur-xs animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl animate-slide-up dark:border-neutral-700 dark:bg-neutral-900"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!cmdQuery.trim()) return;
                setShowCommandModal(false);
                router.push(`/contacts?search=${encodeURIComponent(cmdQuery.trim())}`);
              }}
              className="flex items-center gap-2 border-b border-gray-100 px-4 py-3 dark:border-neutral-800"
            >
              <Search className="h-4 w-4 text-emerald-600" />
              <input
                autoFocus
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
                placeholder="Ketik nama menu atau tekan Enter untuk cari kontak..."
                className="flex-1 bg-transparent text-sm outline-none dark:text-white"
              />
              <button
                type="button"
                onClick={() => setShowCommandModal(false)}
                className="rounded px-1.5 py-0.5 text-[11px] text-gray-400 hover:bg-gray-100"
              >
                ESC
              </button>
            </form>
            <div className="max-h-72 overflow-y-auto p-2">
              {NAV_GROUPS.flatMap((g) => g.items)
                .filter((i) => i.label.toLowerCase().includes(cmdQuery.toLowerCase()))
                .map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.href}
                      type="button"
                      onClick={() => {
                        setShowCommandModal(false);
                        router.push(item.href);
                      }}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-gray-700 hover:bg-emerald-50 hover:text-emerald-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
                    >
                      <Icon className="h-4 w-4 text-emerald-600" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
            </div>
          </div>
        </div>
      )}
      {/* Context-Aware Help Modal (F1) */}
      {showHelpModal && (() => {
        const contextTopic = findHelpTopicByRoute(pathname);
        const activeTopic =
          (selectedHelpId ? HELP_TOPICS.find((t) => t.id === selectedHelpId) : null) ??
          contextTopic;
        return (
          <div
            onClick={() => setShowHelpModal(false)}
            className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs animate-fade-in"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-neutral-700 dark:bg-neutral-900"
            >
              <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-neutral-800">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-600 text-white">
                    <HelpCircle className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Pusat Bantuan Pengguna (F1)
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Panduan otomatis sesuai halaman aktif: {contextTopic.title}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Link
                    href="/help"
                    onClick={() => setShowHelpModal(false)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    Manual Book Lengkap
                  </Link>
                  <button
                    type="button"
                    onClick={() => setShowHelpModal(false)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="grid flex-1 grid-cols-1 overflow-hidden md:grid-cols-12">
                <div className="overflow-y-auto border-b border-slate-200 bg-slate-50/60 p-3 md:col-span-4 md:border-b-0 md:border-e dark:border-neutral-800 dark:bg-neutral-800/40">
                  <p className="mb-2 px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Topik Panduan
                  </p>
                  <div className="space-y-1">
                    {HELP_TOPICS.map((topic) => (
                      <button
                        key={topic.id}
                        type="button"
                        onClick={() => setSelectedHelpId(topic.id)}
                        className={`w-full rounded-xl px-3 py-2 text-left text-xs font-medium transition ${
                          activeTopic.id === topic.id
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'text-slate-700 hover:bg-slate-200/60 dark:text-neutral-200 dark:hover:bg-neutral-700'
                        }`}
                      >
                        {topic.title}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-y-auto p-6 md:col-span-8">
                  <span className="inline-flex rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
                    {activeTopic.category}
                  </span>
                  <h4 className="mt-2 text-lg font-bold text-slate-900 dark:text-white">
                    {activeTopic.title}
                  </h4>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-neutral-300">
                    {activeTopic.summary}
                  </p>

                  <ol className="mt-4 space-y-2.5">
                    {activeTopic.steps.map((step, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-2.5 rounded-xl border border-slate-100 bg-slate-50/80 p-3 text-xs text-slate-700 dark:border-neutral-800 dark:bg-neutral-800/60 dark:text-neutral-200"
                      >
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[11px] font-bold text-white">
                          {i + 1}
                        </span>
                        <span className="leading-relaxed">{step}</span>
                      </li>
                    ))}
                  </ol>

                  {activeTopic.tips && activeTopic.tips.length > 0 && (
                    <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-900">
                      <div className="flex items-center gap-1.5 font-bold">
                        <Lightbulb className="h-3.5 w-3.5" />
                        Tips
                      </div>
                      <ul className="mt-1.5 space-y-1">
                        {activeTopic.tips.map((tip, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                            <span>{tip}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
