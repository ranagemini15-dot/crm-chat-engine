'use client';

import { StatusBadge, type BadgeTone } from '@/components/StatusBadge';

export function ChannelStatusPill({ status }: { status: string }) {
  if (status === 'open' || status === 'connected') {
    return (
      <StatusBadge tone="emerald" pulse>
        Terhubung
      </StatusBadge>
    );
  }
  if (status === 'connecting') {
    return <StatusBadge tone="amber">Menghubungkan</StatusBadge>;
  }
  if (status === 'qr_pending') {
    return (
      <StatusBadge tone="sky" pulse>
        Menunggu Scan QR
      </StatusBadge>
    );
  }
  if (status === 'rate_limited') {
    return <StatusBadge tone="amber">Dibatasi Sementara</StatusBadge>;
  }
  return <StatusBadge tone="rose">Terputus</StatusBadge>;
}

export function EngineBadge({ engineType }: { engineType: string }) {
  if (engineType === 'WHATSAPP_CLOUD') {
    return (
      <StatusBadge tone="sky" dot={false}>
        Resmi (Cloud API)
      </StatusBadge>
    );
  }
  return (
    <StatusBadge tone="indigo" dot={false}>
      Personal (Scan QR)
    </StatusBadge>
  );
}

export function HandlerBadge({ handler }: { handler: string }) {
  switch (handler) {
    case 'bot_sales':
      return (
        <StatusBadge tone="indigo" dot={false}>
          Sales AI
        </StatusBadge>
      );
    case 'bot_marketing':
      return (
        <StatusBadge tone="amber" dot={false}>
          Marketing AI
        </StatusBadge>
      );
    case 'bot_cs':
      return (
        <StatusBadge tone="sky" dot={false}>
          CS AI
        </StatusBadge>
      );
    case 'human':
      return (
        <StatusBadge tone="rose" pulse>
          Butuh Admin
        </StatusBadge>
      );
    default:
      return (
        <StatusBadge tone="emerald" dot={false}>
          Admin
        </StatusBadge>
      );
  }
}

export function CampaignStatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; tone: BadgeTone }> = {
    completed: { label: 'Selesai', tone: 'emerald' },
    completed_with_errors: { label: 'Sebagian Gagal', tone: 'amber' },
    failed: { label: 'Gagal', tone: 'rose' },
    running: { label: 'Sedang Mengirim', tone: 'sky' },
    scheduled: { label: 'Terjadwal', tone: 'indigo' },
    paused: { label: 'Dijeda', tone: 'slate' },
    cancelled: { label: 'Dibatalkan', tone: 'slate' },
    draft: { label: 'Draf', tone: 'slate' },
  };
  const item = map[status] ?? { label: status, tone: 'slate' as BadgeTone };
  return <StatusBadge tone={item.tone}>{item.label}</StatusBadge>;
}
