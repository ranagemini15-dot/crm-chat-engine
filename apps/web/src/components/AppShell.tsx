'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  Bell,
  Bot,
  Clock,
  LayoutDashboard,
  LogOut,
  Megaphone,
  MessageSquare,
  Plug,
  Settings,
  Smartphone,
  Users,
} from 'lucide-react';
import { clearAuthSession, getAuthToken, getStoredUser, type StoredUser } from '@/lib/api';

const NAV_ITEMS = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/channels', label: 'Nomor WhatsApp', icon: Smartphone },
  { href: '/inbox', label: 'Live Chat & AI', icon: MessageSquare },
  { href: '/broadcasts', label: 'Broadcast / Blast', icon: Megaphone },
  { href: '/contacts', label: 'Kontak & Sales', icon: Users },
  { href: '/bots', label: 'Otak AI (3 Bot)', icon: Bot },
  { href: '/integrations', label: 'Integrasi ERP / POS', icon: Plug },
  { href: '/settings', label: 'Pengaturan', icon: Settings },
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

  useEffect(() => {
    const token = getAuthToken();
    const stored = getStoredUser();
    if (!token || !stored) {
      router.replace('/login');
      return;
    }
    setUser(stored);
  }, [router]);

  const handleLogout = () => {
    clearAuthSession();
    router.replace('/login');
  };

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-sm text-slate-500">
        Memuat workspace...
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-canvas">
      {/* Dark Navy Sidebar */}
      <aside className="flex w-64 shrink-0 flex-col bg-sidebar text-slate-200">
        <div className="border-b border-slate-800 px-6 py-5">
          <div className="text-lg font-bold tracking-tight text-emerald-400">
            CRMChatEngine
          </div>
          <p className="mt-0.5 text-xs text-slate-400">Emerald Command Workspace</p>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                  active
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-slate-800 p-4 text-xs text-slate-400">
          <div className="font-medium text-slate-200">{user.fullName}</div>
          <div className="truncate">{user.email}</div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 items-center justify-between border-b border-slate-200/80 bg-white px-6">
          <div className="flex items-center gap-4">
            <h1 className="text-lg font-semibold text-slate-900">{title}</h1>
            <span className="hidden items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600 sm:inline-flex">
              <Clock className="h-3.5 w-3.5 text-emerald-600" />
              GMT+07:00 WIB
            </span>
          </div>

          <div className="flex items-center gap-3">
            {action}
            <Link
              href="/inbox?filter=handover"
              title="Lihat chat butuh bantuan Admin"
              className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
            >
              <Bell className="h-4 w-4" />
            </Link>
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              Keluar
            </button>
          </div>
        </header>

        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}
