'use client';

import type { WorkflowAction, WorkflowActionType } from '../types';
import { ACTION_LABELS, defaultConfigForAction, makeStepId } from './constants';

export function ActionFieldsEditor({
  action,
  onChange,
  compact = false,
}: {
  action: WorkflowAction;
  onChange: (next: WorkflowAction) => void;
  compact?: boolean;
}) {
  const cfg = action.config ?? {};
  const setCfg = (patch: Record<string, unknown>) =>
    onChange({ ...action, config: { ...cfg, ...patch } });

  if (action.type === 'delay') {
    return (
      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <input
            type="number"
            min={1}
            max={90}
            value={Number(cfg.durationValue ?? 24)}
            onChange={(e) => setCfg({ durationValue: Math.max(1, Number(e.target.value) || 1) })}
            className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground tabular-nums outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
          <select
            value={String(cfg.durationUnit ?? 'hours')}
            onChange={(e) => setCfg({ durationUnit: e.target.value })}
            className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
          >
            <option value="minutes">Menit</option>
            <option value="hours">Jam</option>
            <option value="days">Hari</option>
          </select>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] text-muted-foreground">
          <input
            type="checkbox"
            checked={Boolean(cfg.respectBusinessHours)}
            onChange={(e) => setCfg({ respectBusinessHours: e.target.checked })}
            className="h-3.5 w-3.5 accent-primary"
          />
          Tunda sampai jam operasional buka (tersimpan persisten di database)
        </label>
      </div>
    );
  }

  if (action.type === 'condition' && !compact) {
    const condType = String(cfg.conditionType ?? 'contact_has_tag');
    const thenList = action.thenActions ?? [];
    const elseList = action.elseActions ?? [];
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <select
            value={condType}
            onChange={(e) => setCfg({ conditionType: e.target.value })}
            className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
          >
            <option value="contact_has_tag">Kontak Punya Tag</option>
            <option value="contact_not_has_tag">Kontak Tidak Punya Tag</option>
            <option value="contact_attribute">Atribut / Skor / Tier Kontak</option>
            <option value="business_hours">Jam Operasional Toko</option>
            <option value="has_replied">Kontak Sudah Membalas Chat</option>
            <option value="order_paid">Order Sudah Dibayar Lunas</option>
          </select>

          {(condType === 'contact_has_tag' || condType === 'contact_not_has_tag') && (
            <input
              value={String(cfg.tag ?? '')}
              onChange={(e) => setCfg({ tag: e.target.value })}
              placeholder="Nama Tag (misal: VIP)"
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
            />
          )}

          {condType === 'business_hours' && (
            <select
              value={String(cfg.expected ?? 'inside')}
              onChange={(e) => setCfg({ expected: e.target.value })}
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
            >
              <option value="inside">Di Dalam Jam Kerja</option>
              <option value="outside">Di Luar Jam Kerja</option>
            </select>
          )}
        </div>

        {condType === 'contact_attribute' && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input
              value={String(cfg.field ?? 'loyaltyTier')}
              onChange={(e) => setCfg({ field: e.target.value })}
              placeholder="loyaltyTier / leadScore / metadata.kota"
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
            />
            <select
              value={String(cfg.operator ?? 'equals')}
              onChange={(e) => setCfg({ operator: e.target.value })}
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
            >
              <option value="equals">Sama dengan (=)</option>
              <option value="not_equals">Tidak sama (!=)</option>
              <option value="contains">Mengandung</option>
              <option value="gt">Lebih besar (&gt;)</option>
              <option value="lt">Lebih kecil (&lt;)</option>
              <option value="exists">Ada nilainya</option>
            </select>
            <input
              value={String(cfg.value ?? '')}
              onChange={(e) => setCfg({ value: e.target.value })}
              placeholder="Nilai target..."
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
            />
          </div>
        )}

        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          <div className="space-y-2 rounded-lg border border-emerald-200/80 bg-emerald-50/40 p-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-emerald-800">Jika YA (Benar)</span>
              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...action,
                    thenActions: [
                      ...thenList,
                      {
                        id: makeStepId(),
                        type: 'send_whatsapp',
                        config: defaultConfigForAction('send_whatsapp'),
                      },
                    ],
                  })
                }
                className="text-[11px] font-semibold text-emerald-700 hover:underline"
              >
                + Aksi
              </button>
            </div>
            {thenList.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">Belum ada aksi cabang YA.</p>
            ) : (
              thenList.map((sub, si) => (
                <div
                  key={sub.id ?? si}
                  className="space-y-1.5 rounded-lg border border-border bg-card p-2"
                >
                  <div className="flex items-center justify-between gap-1">
                    <select
                      value={sub.type}
                      onChange={(e) => {
                        const nt = e.target.value as WorkflowActionType;
                        const next = thenList.map((x, idx) =>
                          idx === si ? { ...x, type: nt, config: defaultConfigForAction(nt) } : x,
                        );
                        onChange({ ...action, thenActions: next });
                      }}
                      className="rounded border border-border bg-background px-1.5 py-1 text-[11px] font-medium text-foreground"
                    >
                      {Object.entries(ACTION_LABELS)
                        .filter(([k]) => k !== 'condition')
                        .map(([k, l]) => (
                          <option key={k} value={k}>
                            {l}
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        onChange({
                          ...action,
                          thenActions: thenList.filter((_, idx) => idx !== si),
                        })
                      }
                      className="text-[10px] text-rose-600 hover:underline"
                    >
                      Hapus
                    </button>
                  </div>
                  <ActionFieldsEditor
                    compact
                    action={sub}
                    onChange={(updated) =>
                      onChange({
                        ...action,
                        thenActions: thenList.map((x, idx) => (idx === si ? updated : x)),
                      })
                    }
                  />
                </div>
              ))
            )}
          </div>

          <div className="space-y-2 rounded-lg border border-slate-200 bg-muted/40 p-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-foreground">Jika TIDAK (Salah)</span>
              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...action,
                    elseActions: [
                      ...elseList,
                      {
                        id: makeStepId(),
                        type: 'add_tag',
                        config: defaultConfigForAction('add_tag'),
                      },
                    ],
                  })
                }
                className="text-[11px] font-semibold text-primary hover:underline"
              >
                + Aksi
              </button>
            </div>
            {elseList.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">Belum ada aksi cabang TIDAK.</p>
            ) : (
              elseList.map((sub, si) => (
                <div
                  key={sub.id ?? si}
                  className="space-y-1.5 rounded-lg border border-border bg-card p-2"
                >
                  <div className="flex items-center justify-between gap-1">
                    <select
                      value={sub.type}
                      onChange={(e) => {
                        const nt = e.target.value as WorkflowActionType;
                        const next = elseList.map((x, idx) =>
                          idx === si ? { ...x, type: nt, config: defaultConfigForAction(nt) } : x,
                        );
                        onChange({ ...action, elseActions: next });
                      }}
                      className="rounded border border-border bg-background px-1.5 py-1 text-[11px] font-medium text-foreground"
                    >
                      {Object.entries(ACTION_LABELS)
                        .filter(([k]) => k !== 'condition')
                        .map(([k, l]) => (
                          <option key={k} value={k}>
                            {l}
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        onChange({
                          ...action,
                          elseActions: elseList.filter((_, idx) => idx !== si),
                        })
                      }
                      className="text-[10px] text-rose-600 hover:underline"
                    >
                      Hapus
                    </button>
                  </div>
                  <ActionFieldsEditor
                    compact
                    action={sub}
                    onChange={(updated) =>
                      onChange({
                        ...action,
                        elseActions: elseList.map((x, idx) => (idx === si ? updated : x)),
                      })
                    }
                  />
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }

  if (action.type === 'add_tag' || action.type === 'remove_tag') {
    return (
      <input
        required
        value={String(cfg.tag ?? '')}
        onChange={(e) => setCfg({ tag: e.target.value })}
        placeholder="Nama Tag (misal: VIP-Lead)"
        className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
      />
    );
  }

  if (action.type === 'update_contact_field') {
    return (
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <input
          required
          value={String(cfg.field ?? '')}
          onChange={(e) => setCfg({ field: e.target.value })}
          placeholder="name / email / tag / custom"
          className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
        />
        <input
          required
          value={String(cfg.value ?? '')}
          onChange={(e) => setCfg({ value: e.target.value })}
          placeholder="Nilai baru..."
          className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary sm:col-span-2"
        />
      </div>
    );
  }

  if (action.type === 'set_ticket_priority') {
    return (
      <select
        value={String(cfg.priority ?? 'high')}
        onChange={(e) => setCfg({ priority: e.target.value })}
        className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
      >
        <option value="low">Rendah (Low)</option>
        <option value="normal">Normal</option>
        <option value="high">Tinggi (High)</option>
        <option value="urgent">Mendesak (Urgent)</option>
      </select>
    );
  }

  if (action.type === 'assign_agent') {
    return (
      <div className="space-y-2">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input
            value={String(cfg.team ?? '')}
            onChange={(e) => setCfg({ team: e.target.value })}
            placeholder="Nama Tim (misal: Tim CS & Retur)"
            className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
          />
          <input
            value={String(cfg.agentId ?? '')}
            onChange={(e) => setCfg({ agentId: e.target.value })}
            placeholder="ID Agen (opsional)"
            className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
          />
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] text-muted-foreground">
          <input
            type="checkbox"
            checked={Boolean(cfg.notifyCustomer)}
            onChange={(e) => setCfg({ notifyCustomer: e.target.checked })}
            className="h-3.5 w-3.5 accent-primary"
          />
          Kirim pesan &ldquo;sedang disambungkan ke Admin&rdquo; (bot langsung berhenti)
        </label>
      </div>
    );
  }

  if (action.type === 'create_deal') {
    return (
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <input
          required
          value={String(cfg.title ?? '')}
          onChange={(e) => setCfg({ title: e.target.value })}
          placeholder="Judul Deal (boleh pakai {{name}})"
          className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary sm:col-span-2"
        />
        <select
          value={String(cfg.stage ?? 'new')}
          onChange={(e) => setCfg({ stage: e.target.value })}
          className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
        >
          <option value="new">New</option>
          <option value="qualified">Qualified</option>
          <option value="proposal">Proposal</option>
          <option value="negotiation">Negotiation</option>
        </select>
      </div>
    );
  }

  if (action.type === 'add_loyalty_points' || action.type === 'redeem_loyalty_points') {
    return (
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <input
          type="number"
          min={1}
          required
          value={Number(cfg.points ?? 50)}
          onChange={(e) => setCfg({ points: Math.max(1, Number(e.target.value) || 1) })}
          placeholder="Jumlah poin"
          className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground tabular-nums outline-none focus:border-primary"
        />
        <input
          value={String(cfg.note ?? '')}
          onChange={(e) => setCfg({ note: e.target.value })}
          placeholder="Catatan transaksi poin (opsional)"
          className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary sm:col-span-2"
        />
      </div>
    );
  }

  if (action.type === 'send_whatsapp') {
    const mode = String(cfg.mode ?? 'text');
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={mode}
            onChange={(e) => setCfg({ mode: e.target.value })}
            className="rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-foreground outline-none focus:border-primary"
          >
            <option value="text">Pesan Teks Biasa</option>
            <option value="template">Template WhatsApp Resmi</option>
          </select>
          <span className="text-[10px] text-muted-foreground">
            Jeda pengiriman aman terpusat &amp; otomatis lewati Opt-Out
          </span>
        </div>
        {mode === 'template' && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input
              value={String(cfg.templateName ?? '')}
              onChange={(e) => setCfg({ templateName: e.target.value })}
              placeholder="Nama template Meta (misal: reminder_order)"
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary sm:col-span-2"
            />
            <input
              value={String(cfg.templateLanguage ?? 'id')}
              onChange={(e) => setCfg({ templateLanguage: e.target.value })}
              placeholder="id"
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
            />
          </div>
        )}
        <textarea
          required={mode !== 'template'}
          rows={2}
          value={String(cfg.message ?? '')}
          onChange={(e) => setCfg({ message: e.target.value })}
          placeholder="Isi pesan WA (gunakan {{name}}, {{order_code}}, {{total}}, {{payment_url}}, {{tier}}, {{flow_name}}, {{answer.nama}})..."
          className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
        />
        <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] text-muted-foreground">
          <input
            type="checkbox"
            checked={cfg.respectBusinessHours !== false}
            onChange={(e) => setCfg({ respectBusinessHours: e.target.checked })}
            className="h-3.5 w-3.5 accent-primary"
          />
          Tahan di luar jam operasional (Quiet Hours) &amp; kirim otomatis saat buka
        </label>
      </div>
    );
  }

  if (action.type === 'call_webhook') {
    return (
      <input
        required
        type="url"
        value={String(cfg.url ?? '')}
        onChange={(e) => setCfg({ url: e.target.value })}
        placeholder="https://erp-anda.com/webhook/crm"
        className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
      />
    );
  }

  return null;
}
