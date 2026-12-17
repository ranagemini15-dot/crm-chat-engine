'use client';

export function ChannelStatusPill({ status }: { status: string }) {
  if (status === 'open') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
        <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
        Terhubung (Online)
      </span>
    );
  }
  if (status === 'connecting') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700">
        <span className="h-2 w-2 rounded-full bg-amber-500" />
        Menghubungkan
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700">
      <span className="h-2 w-2 rounded-full bg-rose-500" />
      Terputus (Offline)
    </span>
  );
}

export function EngineBadge({ engineType }: { engineType: string }) {
  if (engineType === 'WHATSAPP_CLOUD') {
    return (
      <span className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700">
        Resmi (Cloud API)
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-purple-50 px-2.5 py-0.5 text-xs font-medium text-purple-700">
      Personal (Scan QR)
    </span>
  );
}

export function HandlerBadge({ handler }: { handler: string }) {
  switch (handler) {
    case 'bot_sales':
      return (
        <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
          Bot Sales
        </span>
      );
    case 'bot_marketing':
      return (
        <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700">
          Bot Marketing
        </span>
      );
    case 'bot_cs':
      return (
        <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-700">
          Bot CS
        </span>
      );
    default:
      return (
        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
          Admin
        </span>
      );
  }
}

export function CampaignStatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    completed: { label: 'Selesai', cls: 'bg-emerald-50 text-emerald-700' },
    completed_with_errors: { label: 'Sebagian Gagal', cls: 'bg-amber-50 text-amber-700' },
    failed: { label: 'Gagal', cls: 'bg-rose-50 text-rose-700' },
    running: { label: 'Sedang Mengirim', cls: 'bg-blue-50 text-blue-700' },
    scheduled: { label: 'Terjadwal', cls: 'bg-purple-50 text-purple-700' },
    paused: { label: 'Dijeda', cls: 'bg-slate-100 text-slate-700' },
    draft: { label: 'Draf', cls: 'bg-slate-100 text-slate-600' },
  };
  const info = map[status] ?? { label: status, cls: 'bg-slate-100 text-slate-700' };
  return (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${info.cls}`}>
      {info.label}
    </span>
  );
}
