'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { UpsertCampaignPayload } from '../actions';
import type {
  AgentOption,
  ChannelOption,
  CtwaAssignMode,
  CtwaCampaign,
  CtwaPlatform,
  FlowOption,
} from '../types';

interface CtwaCampaignModalProps {
  open: boolean;
  editing: CtwaCampaign | null;
  channels: ChannelOption[];
  flows: FlowOption[];
  agents: AgentOption[];
  onClose: () => void;
  onSave: (payload: UpsertCampaignPayload, editingId?: string) => Promise<string | null>;
}

export function CtwaCampaignModal({
  open,
  editing,
  channels,
  flows,
  agents,
  onClose,
  onSave,
}: CtwaCampaignModalProps) {
  const [name, setName] = useState('');
  const [platform, setPlatform] = useState<CtwaPlatform>('meta_ads');
  const [adCode, setAdCode] = useState('');
  const [metaAdId, setMetaAdId] = useState('');
  const [triggerKeyword, setTriggerKeyword] = useState('');
  const [autoTag, setAutoTag] = useState('CTWA-Promo');
  const [channelId, setChannelId] = useState('');
  const [flowId, setFlowId] = useState('');
  const [defaultGreeting, setDefaultGreeting] = useState('');
  const [assignMode, setAssignMode] = useState<CtwaAssignMode>('none');
  const [assignedAgentId, setAssignedAgentId] = useState('');
  const [assignedAgentIds, setAssignedAgentIds] = useState<string[]>([]);
  const [handoverToHuman, setHandoverToHuman] = useState(false);
  const [capiAutoLead, setCapiAutoLead] = useState(true);
  const [capiAutoPurchase, setCapiAutoPurchase] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    if (editing) {
      setName(editing.name);
      setPlatform(editing.platform);
      setAdCode(editing.adCode);
      setMetaAdId(editing.metaAdId ?? '');
      setTriggerKeyword(editing.triggerKeyword ?? '');
      setAutoTag(editing.autoTag);
      setChannelId(editing.channelId ?? '');
      setFlowId(editing.flowId ?? '');
      setDefaultGreeting(editing.defaultGreeting ?? '');
      setAssignMode(editing.assignMode ?? 'none');
      setAssignedAgentId(editing.assignedAgentId ?? '');
      setAssignedAgentIds(editing.assignedAgentIds ?? []);
      setHandoverToHuman(Boolean(editing.handoverToHuman));
      setCapiAutoLead(editing.capiAutoLead !== false);
      setCapiAutoPurchase(editing.capiAutoPurchase !== false);
    } else {
      setName('');
      setPlatform('meta_ads');
      setAdCode('');
      setMetaAdId('');
      setTriggerKeyword('');
      setAutoTag('CTWA-Promo');
      setChannelId('');
      setFlowId('');
      setDefaultGreeting('');
      setAssignMode('none');
      setAssignedAgentId('');
      setAssignedAgentIds([]);
      setHandoverToHuman(false);
      setCapiAutoLead(true);
      setCapiAutoPurchase(true);
    }
  }, [open, editing]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const err = await onSave(
        {
          name: name.trim(),
          platform,
          adCode: adCode.trim() || undefined,
          metaAdId: metaAdId.trim() || null,
          triggerKeyword: triggerKeyword.trim() || null,
          autoTag: autoTag.trim(),
          channelId: channelId || null,
          flowId: flowId || null,
          defaultGreeting: defaultGreeting.trim() || null,
          assignMode,
          assignedAgentId: assignMode === 'specific_agent' ? assignedAgentId || null : null,
          assignedAgentIds: assignMode === 'round_robin' ? assignedAgentIds : [],
          handoverToHuman,
          capiAutoLead,
          capiAutoPurchase,
        },
        editing?.id,
      );
      if (err) setError(err);
      else onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 className="font-heading text-lg font-bold text-slate-900">
            {editing ? 'Edit Kampanye Iklan CTWA' : 'Buat Kampanye Iklan WhatsApp'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" strokeWidth={1.75} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5 text-xs">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-medium text-rose-700">
              {error}
            </div>
          )}

          <div>
            <label className="mb-1 block font-semibold text-slate-700">Nama Kampanye Iklan</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Promo Ramadan IG Ads"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-primary"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Platform Iklan</label>
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as CtwaPlatform)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="meta_ads">Facebook Ads</option>
                <option value="instagram_ads">Instagram Ads</option>
                <option value="tiktok_ads">TikTok Ads</option>
                <option value="google_ads">Google Ads</option>
                <option value="custom_link">Tautan Khusus / Bio</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Tag Kontak Otomatis
              </label>
              <input
                required
                value={autoTag}
                onChange={(e) => setAutoTag(e.target.value)}
                placeholder="CTWA-Promo"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Meta Ad ID (Opsional, untuk Cloud API)
              </label>
              <input
                value={metaAdId}
                onChange={(e) => setMetaAdId(e.target.value)}
                placeholder="Misal: 120208412345670"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Kode Link Pelacakan (Opsional)
              </label>
              <input
                value={adCode}
                onChange={(e) => setAdCode(e.target.value)}
                placeholder="promo-ramadan"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Nomor WA Penerima</label>
              <select
                value={channelId}
                onChange={(e) => setChannelId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="">Otomatis (Nomor Utama)</option>
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.name} {ch.phoneNumber ? `(${ch.phoneNumber})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                WhatsApp Flow Otomatis
              </label>
              <select
                value={flowId}
                onChange={(e) => setFlowId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="">Tidak ada (AI Bot biasa)</option>
                {flows.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block font-semibold text-slate-700">
              Teks Pembuka Otomatis (Pre-filled Text)
            </label>
            <input
              value={triggerKeyword}
              onChange={(e) => setTriggerKeyword(e.target.value)}
              placeholder="Halo Kak, saya tertarik promo Ramadan dari iklan IG"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
          </div>

          <div>
            <label className="mb-1 block font-semibold text-slate-700">
              Sapaan Khusus CTWA (mendukung {`{{name|Kak}}`}, {`{{headline}}`}, {`{{campaign_name}}`})
            </label>
            <textarea
              rows={2}
              value={defaultGreeting}
              onChange={(e) => setDefaultGreeting(e.target.value)}
              placeholder="Halo {{name|Kak}}! Terima kasih sudah klik iklan {{campaign_name}}. Ada yang bisa dibantu?"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
          </div>

          {/* Routing Otomatis Sales */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Penugasan Otomatis Tim Sales (Auto-Assign)
            </div>
            <select
              value={assignMode}
              onChange={(e) => setAssignMode(e.target.value as CtwaAssignMode)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
            >
              <option value="none">Tidak ada (Default routing inbox)</option>
              <option value="specific_agent">Tugaskan ke 1 Agen Khusus</option>
              <option value="round_robin">Bagi Rata Otomatis (Round-Robin)</option>
            </select>

            {assignMode === 'specific_agent' && (
              <select
                value={assignedAgentId}
                onChange={(e) => setAssignedAgentId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="">-- Pilih Agen Sales --</option>
                {agents.map((ag) => (
                  <option key={ag.id} value={ag.id}>
                    {ag.fullName} ({ag.role})
                  </option>
                ))}
              </select>
            )}

            {assignMode === 'round_robin' && (
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {agents.map((ag) => (
                  <label
                    key={ag.id}
                    className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                  >
                    <input
                      type="checkbox"
                      checked={assignedAgentIds.includes(ag.id)}
                      onChange={(e) =>
                        setAssignedAgentIds((prev) =>
                          e.target.checked ? [...prev, ag.id] : prev.filter((id) => id !== ag.id),
                        )
                      }
                    />
                    <span className="truncate">{ag.fullName}</span>
                  </label>
                ))}
              </div>
            )}

            <label className="flex cursor-pointer items-center gap-2 pt-1">
              <input
                type="checkbox"
                checked={handoverToHuman}
                onChange={(e) => setHandoverToHuman(e.target.checked)}
              />
              <span>Langsung serahkan ke agen manusia (nonaktifkan AI Bot di awal chat)</span>
            </label>
          </div>

          {/* Meta CAPI Toggles */}
          <div className="space-y-2 rounded-xl border border-blue-100 bg-blue-50/40 p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
              Optimasi Meta Conversions API (CAPI)
            </div>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={capiAutoLead}
                onChange={(e) => setCapiAutoLead(e.target.checked)}
              />
              <span>Kirim event <strong>LeadSubmitted</strong> otomatis saat chat iklan masuk</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={capiAutoPurchase}
                onChange={(e) => setCapiAutoPurchase(e.target.checked)}
              />
              <span>Kirim event <strong>Purchase</strong> + nilai omzet otomatis saat Deal Menang</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-primary px-5 py-2 font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : editing ? 'Simpan Perubahan' : 'Simpan Kampanye'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
