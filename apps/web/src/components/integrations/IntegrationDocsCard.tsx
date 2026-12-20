'use client';

import { useState } from 'react';
import { Check, Code2, Copy } from 'lucide-react';
import { useUiFeedback } from '@/components/UiFeedback';
import { API_BASE_URL } from '@/lib/api';
import type { IntegrationEndpointId } from './types';

interface EndpointSpec {
  id: IntegrationEndpointId;
  label: string;
  path: string;
  description: string;
  idempotent: boolean;
  fields: Array<{ field: string; type: string; req: boolean; desc: string }>;
  sampleBody: Record<string, unknown>;
}

const ENDPOINT_SPECS: EndpointSpec[] = [
  {
    id: 'send-invoice',
    label: 'Kirim Nota / Invoice',
    path: '/external/send-invoice',
    description:
      'Antrean transaksional prioritas tinggi: nota POS dan invoice ERP langsung dikirim tanpa mengantre di belakang broadcast massal.',
    idempotent: true,
    fields: [
      {
        field: 'phone',
        type: 'string',
        req: true,
        desc: 'Nomor WhatsApp tujuan (contoh: "628123456789" atau "08123456789")',
      },
      {
        field: 'invoiceNumber',
        type: 'string',
        req: true,
        desc: 'Nomor nota/invoice unik (contoh: "INV-2026-001")',
      },
      {
        field: 'pdfUrl / pdfBase64',
        type: 'string',
        req: false,
        desc: 'URL file PDF nota (https://...) atau Base64 PDF (maks 10MB)',
      },
      {
        field: 'message',
        type: 'string',
        req: false,
        desc: 'Teks pengantar kustom. Kosongkan untuk memakai template default.',
      },
      {
        field: 'fileName',
        type: 'string',
        req: false,
        desc: 'Nama file lampiran di WhatsApp (default: {invoiceNumber}.pdf)',
      },
    ],
    sampleBody: {
      phone: '628123456789',
      invoiceNumber: 'INV-2026-001',
      pdfUrl: 'https://pos.anda.com/nota.pdf',
      message: 'Terima kasih telah berbelanja! Berikut nota transaksi Anda.',
    },
  },
  {
    id: 'send-message',
    label: 'Kirim Pesan / Media',
    path: '/external/send-message',
    description:
      'Kirim notifikasi pesanan, resi pengiriman, pengingat jatuh tempo, atau lampiran gambar/PDF dari sistem eksternal.',
    idempotent: true,
    fields: [
      {
        field: 'phone',
        type: 'string',
        req: true,
        desc: 'Nomor WhatsApp tujuan (9–16 digit)',
      },
      {
        field: 'message',
        type: 'string',
        req: false,
        desc: 'Isi pesan teks / caption media. Wajib diisi jika tanpa mediaUrl/mediaBase64.',
      },
      {
        field: 'mediaUrl / mediaBase64',
        type: 'string',
        req: false,
        desc: 'URL lampiran http(s) atau data Base64 (maks 10MB)',
      },
      {
        field: 'mimeType',
        type: 'string',
        req: false,
        desc: 'Tipe file (contoh: "application/pdf" atau "image/jpeg")',
      },
      {
        field: 'fileName',
        type: 'string',
        req: false,
        desc: 'Nama file lampiran (contoh: "Resi-001.pdf")',
      },
    ],
    sampleBody: {
      phone: '628123456789',
      message: 'Pesanan Anda sedang dikirim dengan resi JNE123456789.',
    },
  },
  {
    id: 'tickets',
    label: 'Buat Tiket CS',
    path: '/external/tickets',
    description:
      'Buat tiket bantuan baru langsung ke kotak masuk Live Chat agen dari form website, portal pelanggan, atau ERP.',
    idempotent: false,
    fields: [
      {
        field: 'phone',
        type: 'string',
        req: true,
        desc: 'Nomor WhatsApp pelapor',
      },
      {
        field: 'subject',
        type: 'string',
        req: true,
        desc: 'Judul singkat keluhan / permintaan (maks 200 karakter)',
      },
      {
        field: 'description',
        type: 'string',
        req: true,
        desc: 'Detail isi tiket bantuan (maks 4000 karakter)',
      },
      {
        field: 'priority',
        type: 'enum',
        req: false,
        desc: 'low | normal | high | urgent (default: normal)',
      },
      {
        field: 'name',
        type: 'string',
        req: false,
        desc: 'Nama pelanggan untuk disimpan di kontak',
      },
    ],
    sampleBody: {
      phone: '628123456789',
      name: 'Budi Santoso',
      subject: 'Kendala Pembayaran INV-2026-001',
      priority: 'high',
      description: 'Mohon bantu cek status transfer invoice INV-2026-001.',
    },
  },
  {
    id: 'contacts-sync',
    label: 'Sinkronisasi Kontak',
    path: '/external/contacts/sync',
    description:
      'Kirim atau perbarui hingga 500 kontak sekaligus dari aplikasi ERP/POS ke database CRM (otomatis gabung tag).',
    idempotent: false,
    fields: [
      {
        field: 'contacts',
        type: 'array',
        req: true,
        desc: 'Daftar objek kontak (maksimal 500 kontak per request)',
      },
      {
        field: 'contacts[].phone',
        type: 'string',
        req: true,
        desc: 'Nomor WhatsApp pelanggan (otomatis dinormalisasi ke 628xx)',
      },
      {
        field: 'contacts[].name',
        type: 'string',
        req: false,
        desc: 'Nama lengkap pelanggan atau toko',
      },
      {
        field: 'contacts[].email',
        type: 'string',
        req: false,
        desc: 'Alamat email pelanggan yang valid',
      },
      {
        field: 'contacts[].tags',
        type: 'string[]',
        req: false,
        desc: 'Daftar segmen/label (digabung dengan tag yang sudah ada)',
      },
    ],
    sampleBody: {
      contacts: [
        {
          phone: '628123456789',
          name: 'Toko Sumber Makmur',
          email: 'owner@sumbermakmur.co.id',
          tags: ['VIP', 'Grosir'],
        },
      ],
    },
  },
];

function toPhpArray(obj: Record<string, unknown>, indent = '    '): string {
  return JSON.stringify(obj, null, 2)
    .replace(/\{/g, '[')
    .replace(/\}/g, ']')
    .replace(/": /g, "' => ")
    .replace(/"/g, "'")
    .split('\n')
    .map((line, i) => (i === 0 ? line : `${indent}${line}`))
    .join('\n');
}

export function IntegrationDocsCard({ selectedKey }: { selectedKey: string }) {
  const { toast } = useUiFeedback();
  const [endpointId, setEndpointId] = useState<IntegrationEndpointId>('send-invoice');
  const [codeTab, setCodeTab] = useState<'curl' | 'php' | 'node' | 'n8n'>('curl');
  const [copied, setCopied] = useState(false);

  const spec = ENDPOINT_SPECS.find((s) => s.id === endpointId) ?? ENDPOINT_SPECS[0];
  const nk = selectedKey || 'nk_kunci_nomor_anda';
  const fullUrl = `${API_BASE_URL}${spec.path}`;
  const jsonBody = JSON.stringify(spec.sampleBody, null, 2);

  const headersObj: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Number-Key': nk,
    ...(spec.idempotent ? { 'Idempotency-Key': 'INV-2026-001' } : {}),
  };

  const curlSnippet = [
    `curl -X POST ${fullUrl} \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -H "X-Number-Key: ${nk}" \\`,
    ...(spec.idempotent ? [`  -H "Idempotency-Key: INV-2026-001" \\`] : []),
    `  -d '${JSON.stringify(spec.sampleBody)}'`,
  ].join('\n');

  const phpSnippet = [
    '<?php',
    '$response = Http::withHeaders([',
    `    'X-Number-Key' => '${nk}',`,
    ...(spec.idempotent ? [`    'Idempotency-Key' => 'INV-2026-001',`] : []),
    `])->post('${fullUrl}', ${toPhpArray(spec.sampleBody, '')});`,
  ].join('\n');

  const nodeSnippet = [
    `await fetch('${fullUrl}', {`,
    `  method: 'POST',`,
    `  headers: ${JSON.stringify(headersObj, null, 4).replace(/\n/g, '\n  ')},`,
    `  body: JSON.stringify(${jsonBody.replace(/\n/g, '\n  ')}),`,
    `});`,
  ].join('\n');

  const n8nSnippet = JSON.stringify(
    {
      method: 'POST',
      url: fullUrl,
      headers: {
        'X-Number-Key': nk,
        ...(spec.idempotent ? { 'Idempotency-Key': '={{ $json.invoiceNumber }}' } : {}),
      },
      body: spec.sampleBody,
    },
    null,
    2,
  );

  const activeSnippet =
    codeTab === 'php'
      ? phpSnippet
      : codeTab === 'node'
        ? nodeSnippet
        : codeTab === 'n8n'
          ? n8nSnippet
          : curlSnippet;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeSnippet);
      setCopied(true);
      toast('Contoh kode berhasil disalin!', 'success');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast('Gagal menyalin kode. Silakan salin secara manual.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-card p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-primary">
              <Code2 className="h-5 w-5" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="font-heading font-semibold text-foreground">
                Spesifikasi Endpoint &amp; Contoh Kode
              </h3>
              <p className="text-xs text-muted-foreground">
                Pilih endpoint integrasi untuk melihat format data dan contoh kode siap pakai.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ENDPOINT_SPECS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setEndpointId(item.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  endpointId === item.id
                    ? 'bg-primary text-primary-foreground'
                    : 'border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-primary px-2 py-0.5 text-[11px] font-bold text-primary-foreground">
              POST
            </span>
            <code className="font-mono text-xs font-semibold text-foreground">
              /api/v1{spec.path}
            </code>
            {spec.idempotent && (
              <span className="rounded-full bg-accent px-2.5 py-0.5 text-[10px] font-semibold text-accent-foreground">
                Mendukung Idempotency-Key
              </span>
            )}
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">{spec.description}</p>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto lg:col-span-6">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <th className="pb-2.5 pr-3">Field</th>
                  <th className="pb-2.5 px-2">Tipe</th>
                  <th className="pb-2.5 px-2">Wajib</th>
                  <th className="pb-2.5 pl-2">Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {spec.fields.map((row) => (
                  <tr key={row.field} className="hover:bg-muted/40">
                    <td className="py-3 pr-3 font-mono font-semibold text-primary">{row.field}</td>
                    <td className="py-3 px-2 text-muted-foreground">{row.type}</td>
                    <td className="py-3 px-2">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          row.req
                            ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15'
                            : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        {row.req ? 'YA' : 'Opsional'}
                      </span>
                    </td>
                    <td className="py-3 pl-2 text-foreground/85">{row.desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="lg:col-span-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'curl' as const, label: 'cURL' },
                  { id: 'php' as const, label: 'PHP / Laravel' },
                  { id: 'node' as const, label: 'Node.js' },
                  { id: 'n8n' as const, label: 'n8n HTTP' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setCodeTab(t.id)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                      codeTab === t.id
                        ? 'bg-primary text-primary-foreground'
                        : 'border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-semibold text-foreground transition hover:bg-muted"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" strokeWidth={1.75} />
                ) : (
                  <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
                {copied ? 'Disalin!' : 'Salin Kode'}
              </button>
            </div>

            <div className="mt-3 overflow-hidden rounded-xl border border-border bg-slate-950 p-4 text-xs text-emerald-300">
              <pre className="overflow-x-auto whitespace-pre-wrap font-mono leading-relaxed">
                {activeSnippet}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
