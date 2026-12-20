'use client';

import { useState } from 'react';
import { Bot, CheckCircle2, Database, RefreshCw, Save, Users, XCircle } from 'lucide-react';
import { PasswordInput } from '@/components/PasswordInput';
import { StatusBadge } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import type {
  BotDirectiveItem,
  BriefingHistoryItem,
  BriefingRecipientItem,
  ErpPartnerPreviewItem,
  ErpTenantItem,
} from './types';

interface SysproIntegrationCardProps {
  erpBaseUrl: string;
  erpTenantCode: string;
  erpMaskedKey: string;
  erpActive: boolean;
  erpHealth: string | null;
  onErpBaseUrlChange: (v: string) => void;
  onErpTenantCodeChange: (v: string) => void;
  onErpMaskedKeyChange: (v: string) => void;
  onErpActiveChange: (v: boolean) => void;
  onErpHealthChange: (v: string | null) => void;
  recipients: BriefingRecipientItem[];
  onRecipientsChange: React.Dispatch<React.SetStateAction<BriefingRecipientItem[]>>;
  botDirectives: BotDirectiveItem[];
  briefingHistory: BriefingHistoryItem[];
  onReload: () => Promise<void>;
}

export function SysproIntegrationCard({
  erpBaseUrl,
  erpTenantCode,
  erpMaskedKey,
  erpActive,
  erpHealth,
  onErpBaseUrlChange,
  onErpTenantCodeChange,
  onErpMaskedKeyChange,
  onErpActiveChange,
  onErpHealthChange,
  recipients,
  onRecipientsChange,
  botDirectives,
  briefingHistory,
  onReload,
}: SysproIntegrationCardProps) {
  const { alertDialog, toast } = useUiFeedback();
  const [strategistTab, setStrategistTab] = useState<'erp' | 'recipients' | 'directives'>('erp');
  const [erpApiKey, setErpApiKey] = useState('');
  const [erpSaving, setErpSaving] = useState(false);
  const [erpTesting, setErpTesting] = useState(false);
  const [erpPreviewLoading, setErpPreviewLoading] = useState(false);
  const [erpTenantsList, setErpTenantsList] = useState<ErpTenantItem[]>([]);
  const [erpPartnersPreview, setErpPartnersPreview] = useState<ErpPartnerPreviewItem[]>([]);
  const [savingRecipientId, setSavingRecipientId] = useState<string | null>(null);
  const [decidingDirectiveId, setDecidingDirectiveId] = useState<string | null>(null);

  const handleDirectiveDecision = async (directiveId: string, botRole: string, decision: 'approve' | 'reject') => {
    setDecidingDirectiveId(directiveId);
    try {
      await apiFetch(`/ai-advisor/bot-directives/${directiveId}/decision`, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      });
      toast(
        decision === 'approve'
          ? `Arahan Bot ${botRole} diaktifkan.`
          : `Arahan Bot ${botRole} ditolak.`,
        decision === 'approve' ? 'success' : 'info',
      );
      await onReload();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Gagal memperbarui keputusan arahan bot.',
        'error',
      );
    } finally {
      setDecidingDirectiveId(null);
    }
  };

  return (
    <div className="rounded-xl border border-border bg-card p-6 text-card-foreground shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-2">
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="font-heading font-semibold text-foreground">
            Integrasi SYSPRO ERP, Briefing Tim &amp; Arahan 3 AI Bot
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Hubungkan SYSPRO Web ERP, atur penerima Morning WhatsApp Briefing, dan kelola fokus taktis 24 jam bot.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'erp' as const, label: 'Konektor SYSPRO ERP', Icon: Database },
            { id: 'recipients' as const, label: 'Penerima Briefing Tim', Icon: Users },
            { id: 'directives' as const, label: 'Arahan Bot & Riwayat', Icon: Bot },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setStrategistTab(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                strategistTab === t.id
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <t.Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {strategistTab === 'erp' && (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium text-muted-foreground">Status Sumber Data:</span>
            <StatusBadge tone={erpHealth === 'UP' ? 'emerald' : 'slate'}>
              SYSPRO ERP: {erpHealth === 'UP' ? 'Terhubung' : 'Mode CRM-Only / Belum Teruji'}
            </StatusBadge>
            <StatusBadge tone="emerald">
              CRM Omnichannel (WA &amp; Telegram): Aktif
            </StatusBadge>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                URL Server SYSPRO Web ERP
              </label>
              <input
                value={erpBaseUrl}
                onChange={(e) => onErpBaseUrlChange(e.target.value)}
                placeholder="https://erp.perusahaan.com"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-primary"
              />
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="block text-xs font-semibold text-foreground">
                  Kode Tenant / Company Code
                </label>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await apiFetch<{
                        ok: boolean;
                        tenants: ErpTenantItem[];
                        message?: string;
                      }>('/ai-advisor/erp-integration/tenants');
                      if (!res.ok) {
                        toast(res.message || 'Gagal memuat daftar tenant SYSPRO.', 'error');
                      } else {
                        setErpTenantsList(res.tenants ?? []);
                        toast(`${res.tenants.length} kode perusahaan SYSPRO ditemukan.`, 'success');
                      }
                    } catch (err) {
                      toast(err instanceof Error ? err.message : 'Gagal memuat daftar.', 'error');
                    }
                  }}
                  className="text-[11px] font-semibold text-primary hover:underline"
                >
                  Muat dari SYSPRO
                </button>
              </div>
              <input
                value={erpTenantCode}
                onChange={(e) => onErpTenantCodeChange(e.target.value)}
                placeholder="Misal: SMA atau SEG"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-primary"
              />
              {erpTenantsList.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {erpTenantsList.map((t) => (
                    <button
                      key={t.db_code}
                      type="button"
                      onClick={() => onErpTenantCodeChange(t.db_code)}
                      className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                        erpTenantCode === t.db_code
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-muted text-muted-foreground hover:bg-muted/80'
                      }`}
                    >
                      {t.db_code}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                Kunci Integrasi SYSPRO {erpMaskedKey ? `(${erpMaskedKey})` : ''}
              </label>
              <PasswordInput
                value={erpApiKey}
                onChange={(e) => setErpApiKey(e.target.value)}
                placeholder={
                  erpMaskedKey ? 'Kosongkan jika kunci tidak diubah' : 'Tempel kunci integrasi'
                }
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={erpActive}
                onChange={(e) => onErpActiveChange(e.target.checked)}
                className="rounded border-border text-primary"
              />
              <span>Aktifkan penarikan snapshot harian dari SYSPRO ERP</span>
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={erpTesting}
                onClick={async () => {
                  setErpTesting(true);
                  try {
                    const res = await apiFetch<{
                      ok: boolean;
                      status: string;
                      message: string;
                    }>('/ai-advisor/erp-integration/test-connection', { method: 'POST' });
                    onErpHealthChange(res.status);
                    await alertDialog({
                      title: res.ok ? 'Koneksi SYSPRO Berhasil' : 'Koneksi SYSPRO Gagal',
                      message: res.message,
                      variant: res.ok ? 'success' : 'warning',
                    });
                  } catch (err) {
                    toast(err instanceof Error ? err.message : 'Gagal menguji koneksi.', 'error');
                  } finally {
                    setErpTesting(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 py-2 text-xs font-semibold text-foreground transition hover:bg-muted disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${erpTesting ? 'animate-spin' : ''}`}
                  strokeWidth={1.75}
                />
                {erpTesting ? 'Menguji...' : 'Tes Koneksi SYSPRO'}
              </button>
              <button
                type="button"
                disabled={erpSaving}
                onClick={async () => {
                  if (!erpBaseUrl.trim() || !erpTenantCode.trim()) {
                    toast('URL Server dan Kode Tenant SYSPRO wajib diisi.', 'error');
                    return;
                  }
                  setErpSaving(true);
                  try {
                    const saved = await apiFetch<{
                      maskedApiKey: string;
                      lastHealthStatus: string | null;
                    }>('/ai-advisor/erp-integration', {
                      method: 'PUT',
                      body: JSON.stringify({
                        baseUrl: erpBaseUrl.trim(),
                        tenantCode: erpTenantCode.trim(),
                        ...(erpApiKey.trim() ? { apiKey: erpApiKey.trim() } : {}),
                        isActive: erpActive,
                      }),
                    });
                    onErpMaskedKeyChange(saved.maskedApiKey);
                    setErpApiKey('');
                    toast('Konfigurasi konektor SYSPRO ERP berhasil disimpan.', 'success');
                  } catch (err) {
                    toast(err instanceof Error ? err.message : 'Gagal menyimpan.', 'error');
                  } finally {
                    setErpSaving(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" strokeWidth={1.75} />
                {erpSaving ? 'Menyimpan...' : 'Simpan Konektor'}
              </button>
              <button
                type="button"
                disabled={erpPreviewLoading}
                onClick={async () => {
                  setErpPreviewLoading(true);
                  try {
                    const res = await apiFetch<{
                      ok: boolean;
                      total: number;
                      partners: ErpPartnerPreviewItem[];
                      message?: string;
                    }>('/ai-advisor/erp-integration/preview-partners');
                    if (!res.ok) {
                      await alertDialog({
                        title: 'Gagal Menarik Data Partner',
                        message:
                          res.message || 'Pastikan koneksi SYSPRO aktif dan Tes Koneksi berhasil.',
                        variant: 'warning',
                      });
                    } else {
                      setErpPartnersPreview(res.partners ?? []);
                      toast(
                        `Berhasil menarik ${res.partners.length} sampel dari total ${res.total.toLocaleString('id-ID')} partner SYSPRO.`,
                        'success',
                      );
                    }
                  } catch (err) {
                    toast(err instanceof Error ? err.message : 'Gagal menarik partner.', 'error');
                  } finally {
                    setErpPreviewLoading(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-accent px-3.5 py-2 text-xs font-semibold text-accent-foreground transition hover:opacity-90 disabled:opacity-50"
              >
                <Users className="h-3.5 w-3.5" strokeWidth={1.75} />
                {erpPreviewLoading ? 'Menarik...' : 'Lihat Sampel Partner'}
              </button>
            </div>
          </div>

          {erpPartnersPreview.length > 0 && (
            <div className="mt-3 overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/60 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Kode Partner</th>
                    <th className="px-3 py-2">Nama Partner</th>
                    <th className="px-3 py-2">Telepon / HP</th>
                    <th className="px-3 py-2">Grup &amp; Kota</th>
                    <th className="px-3 py-2">Sales ERP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-card">
                  {erpPartnersPreview.map((p) => (
                    <tr key={p.partner_id} className="hover:bg-muted/40">
                      <td className="px-3 py-2 font-mono font-semibold text-foreground">
                        {p.partner_code}
                      </td>
                      <td className="px-3 py-2 font-medium text-foreground">{p.name}</td>
                      <td className="px-3 py-2 tabular-nums text-muted-foreground">
                        {p.mobile_phone || p.phone || '-'}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {[p.customer_group, p.city].filter(Boolean).join(' • ') || '-'}
                      </td>
                      <td className="px-3 py-2 text-foreground">
                        {p.sales_person_code
                          ? `${p.sales_person_code}${p.sales_person_name ? ` (${p.sales_person_name})` : ''}`
                          : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {strategistTab === 'recipients' && (
        <div className="mt-4 overflow-x-auto">
          {recipients.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
              Belum ada anggota tim yang terdaftar untuk menerima Morning WhatsApp Briefing. Tambahkan pengguna di menu Manajemen User terlebih dahulu.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <th className="py-2.5 pr-3">Nama User</th>
                <th className="py-2.5 px-3">Nomor WhatsApp (628xx)</th>
                <th className="py-2.5 px-3">Peran Briefing</th>
                <th className="py-2.5 px-3">Kode Sales ERP</th>
                <th className="py-2.5 px-3">Aktif</th>
                <th className="py-2.5 pl-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {recipients.map((u) => (
                <tr key={u.id} className="hover:bg-muted/40">
                  <td className="py-3 pr-3">
                    <div className="font-semibold text-foreground">{u.fullName}</div>
                    <div className="text-[11px] text-muted-foreground">{u.email}</div>
                  </td>
                  <td className="py-3 px-3">
                    <input
                      value={u.whatsappPhone || ''}
                      onChange={(e) =>
                        onRecipientsChange((prev) =>
                          prev.map((row) =>
                            row.id === u.id ? { ...row, whatsappPhone: e.target.value } : row,
                          ),
                        )
                      }
                      placeholder="628123456789"
                      className="w-36 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs tabular-nums text-foreground"
                    />
                  </td>
                  <td className="py-3 px-3">
                    <select
                      value={u.briefingRole || 'none'}
                      onChange={(e) =>
                        onRecipientsChange((prev) =>
                          prev.map((row) =>
                            row.id === u.id
                              ? {
                                  ...row,
                                  briefingRole: e.target.value as
                                    | 'manager'
                                    | 'spv'
                                    | 'sales'
                                    | 'none',
                                }
                              : row,
                          ),
                        )
                      }
                      className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                    >
                      <option value="none">Tidak Terima</option>
                      <option value="manager">Manager (Eksekutif)</option>
                      <option value="spv">SPV (Kontrol Tim)</option>
                      <option value="sales">Sales (Personal)</option>
                    </select>
                  </td>
                  <td className="py-3 px-3">
                    <input
                      value={u.erpSalesPersonCode || ''}
                      onChange={(e) =>
                        onRecipientsChange((prev) =>
                          prev.map((row) =>
                            row.id === u.id
                              ? { ...row, erpSalesPersonCode: e.target.value }
                              : row,
                          ),
                        )
                      }
                      placeholder="SLS-04"
                      disabled={u.briefingRole !== 'sales'}
                      className="w-24 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground disabled:bg-muted"
                    />
                  </td>
                  <td className="py-3 px-3">
                    <input
                      type="checkbox"
                      checked={u.briefingOptIn}
                      onChange={(e) =>
                        onRecipientsChange((prev) =>
                          prev.map((row) =>
                            row.id === u.id ? { ...row, briefingOptIn: e.target.checked } : row,
                          ),
                        )
                      }
                      className="rounded border-border text-primary"
                    />
                  </td>
                  <td className="py-3 pl-3 text-right">
                    <button
                      type="button"
                      disabled={savingRecipientId === u.id}
                      onClick={async () => {
                        setSavingRecipientId(u.id);
                        try {
                          await apiFetch(`/ai-advisor/briefing-recipients/${u.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({
                              whatsappPhone: u.whatsappPhone || null,
                              briefingRole: u.briefingRole,
                              erpSalesPersonCode: u.erpSalesPersonCode || null,
                              briefingOptIn: u.briefingOptIn,
                            }),
                          });
                          toast(`Pengaturan briefing ${u.fullName} disimpan.`, 'success');
                        } catch (err) {
                          toast(
                            err instanceof Error ? err.message : 'Gagal menyimpan user.',
                            'error',
                          );
                        } finally {
                          setSavingRecipientId(null);
                        }
                      }}
                      className="rounded-lg bg-primary px-2.5 py-1.5 text-[11px] font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
                    >
                      {savingRecipientId === u.id ? '...' : 'Simpan'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          )}
        </div>
      )}

      {strategistTab === 'directives' && (
        <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Arahan Taktis 3 AI Bot (Berlaku 24 Jam)
            </h4>
            {botDirectives.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                Belum ada arahan harian. Jalankan Analisa Sekarang untuk menghasilkan arahan 3 Bot.
              </p>
            ) : (
              botDirectives.map((dir) => (
                <div
                  key={dir.id}
                  className="rounded-xl border border-border bg-muted/40 p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold uppercase text-foreground">
                      Bot {dir.botRole} &bull; {dir.directiveDate}
                    </span>
                    <StatusBadge
                      tone={
                        dir.status === 'active'
                          ? 'emerald'
                          : dir.status === 'pending_approval'
                            ? 'amber'
                            : 'rose'
                      }
                      className="text-[10px]"
                    >
                      {dir.status === 'active'
                        ? 'Aktif (24 Jam)'
                        : dir.status === 'pending_approval'
                          ? 'Menunggu Persetujuan'
                          : 'Ditolak / Kedaluwarsa'}
                    </StatusBadge>
                  </div>
                  <p className="mt-2 text-foreground/90">{dir.directiveText}</p>
                  {dir.status === 'pending_approval' && (
                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        disabled={decidingDirectiveId === dir.id}
                        onClick={() => void handleDirectiveDecision(dir.id, dir.botRole, 'approve')}
                        className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
                        {decidingDirectiveId === dir.id ? 'Memproses...' : 'Setujui & Aktifkan'}
                      </button>
                      <button
                        type="button"
                        disabled={decidingDirectiveId === dir.id}
                        onClick={() => void handleDirectiveDecision(dir.id, dir.botRole, 'reject')}
                        className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-semibold text-muted-foreground hover:bg-muted disabled:opacity-50"
                      >
                        <XCircle className="h-3 w-3" strokeWidth={1.75} />
                        Tolak
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Riwayat Pengiriman Morning WA Briefing
            </h4>
            {briefingHistory.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                Belum ada riwayat pengiriman Morning Briefing.
              </p>
            ) : (
              <div className="space-y-2">
                {briefingHistory.slice(0, 8).map((b) => (
                  <div
                    key={b.id}
                    className="flex items-center justify-between rounded-xl border border-border bg-background/60 px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-foreground">
                        {b.recipientName} ({b.recipientRole.toUpperCase()})
                      </div>
                      <div className="text-[11px] tabular-nums text-muted-foreground">
                        {b.briefingDate}
                        {b.errorReason ? ` • ${b.errorReason}` : ''}
                      </div>
                    </div>
                    <StatusBadge
                      tone={
                        b.deliveryStatus === 'sent'
                          ? 'emerald'
                          : b.deliveryStatus === 'failed'
                            ? 'rose'
                            : 'amber'
                      }
                      className="text-[10px]"
                    >
                      {b.deliveryStatus === 'sent'
                        ? 'Terkirim'
                        : b.deliveryStatus === 'failed'
                          ? 'Gagal'
                          : 'Menunggu'}
                    </StatusBadge>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
