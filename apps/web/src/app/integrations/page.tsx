'use client';

import { useEffect, useState } from 'react';
import { Check, Copy, Send } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { API_BASE_URL, apiFetch } from '@/lib/api';

interface ChannelKeyItem {
  id: string;
  name: string;
  numberKey: string;
}

interface ExternalLogItem {
  id: string;
  endpoint: string;
  idempotencyKey: string | null;
  status: string;
  errorMessage: string | null;
  createdAt: string;
}

export default function IntegrationsPage() {
  const [channels, setChannels] = useState<ChannelKeyItem[]>([]);
  const [logs, setLogs] = useState<ExternalLogItem[]>([]);
  const [selectedKey, setSelectedKey] = useState('');
  const [copied, setCopied] = useState(false);
  const [copiedHeader, setCopiedHeader] = useState(false);
  const [codeTab, setCodeTab] = useState<'curl' | 'php' | 'node' | 'n8n'>('curl');

  // Tester form
  const [testPhone, setTestPhone] = useState('');
  const [testInvoice, setTestInvoice] = useState('INV-2026-001');
  const [testPdfUrl, setTestPdfUrl] = useState('');
  const [testResult, setTestResult] = useState('');

  const loadData = async () => {
    const [chRes, logRes] = await Promise.all([
      apiFetch<ChannelKeyItem[]>('/channels'),
      apiFetch<ExternalLogItem[]>('/external/logs'),
    ]);
    setChannels(chRes);
    setLogs(logRes);
    if (!selectedKey && chRes.length > 0) setSelectedKey(chRes[0].numberKey);
  };

  useEffect(() => {
    void loadData();
  }, []);

  const nk = selectedKey || 'nk_kunci_nomor_anda';
  const curlSnippet = `curl -X POST ${API_BASE_URL}/external/send-invoice \\
  -H "Content-Type: application/json" \\
  -H "X-Number-Key: ${nk}" \\
  -H "Idempotency-Key: INV-2026-001" \\
  -d '{"phone":"628123456789","invoiceNumber":"INV-2026-001","pdfUrl":"https://pos.anda.com/nota.pdf"}'`;

  const phpSnippet = `<?php
$response = Http::withHeaders([
    'X-Number-Key' => '${nk}',
    'Idempotency-Key' => 'INV-2026-001',
])->post('${API_BASE_URL}/external/send-invoice', [
    'phone' => '628123456789',
    'invoiceNumber' => 'INV-2026-001',
    'pdfUrl' => 'https://pos.anda.com/nota.pdf',
]);`;

  const nodeSnippet = `await fetch('${API_BASE_URL}/external/send-invoice', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-Number-Key': '${nk}',
    'Idempotency-Key': 'INV-2026-001',
  },
  body: JSON.stringify({
    phone: '628123456789',
    invoiceNumber: 'INV-2026-001',
    pdfUrl: 'https://pos.anda.com/nota.pdf',
  }),
});`;

  const n8nSnippet = JSON.stringify(
    {
      method: 'POST',
      url: `${API_BASE_URL}/external/send-invoice`,
      headers: { 'X-Number-Key': nk, 'Idempotency-Key': '={{ $json.invoiceNumber }}' },
      body: {
        phone: '={{ $json.phone }}',
        invoiceNumber: '={{ $json.invoiceNumber }}',
        pdfUrl: '={{ $json.pdfUrl }}',
      },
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

  const handleCopyCurl = async () => {
    await navigator.clipboard.writeText(activeSnippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleTestSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setTestResult('');
    try {
      const res = await fetch(`${API_BASE_URL}/external/send-invoice`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Number-Key': selectedKey,
          'Idempotency-Key': `${testInvoice}-${Date.now()}`,
        },
        body: JSON.stringify({
          phone: testPhone,
          invoiceNumber: testInvoice,
          pdfUrl: testPdfUrl || undefined,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; logId?: string; message?: string };
      if (!res.ok) throw new Error(data.message || 'Gagal mengirim nota percobaan');
      setTestResult(`Nota berhasil masuk antrean! ID Log: ${data.logId}`);
      await loadData();
    } catch (err) {
      setTestResult(err instanceof Error ? err.message : 'Gagal mengirim');
    }
  };

  return (
    <AppShell title="Integrasi ERP / POS">
      {/* Kredensial Header Bar + Payload Reference */}
      <div className="mb-6 space-y-5">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Kredensial Koneksi POS / ERP (X-Number-Key)
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Gunakan header <code className="font-mono text-emerald-700">X-Number-Key</code> untuk mengautentikasi request kirim nota/pesan dari Laravel, Node.js, Python, atau n8n.
              </p>
            </div>
            <select
              value={selectedKey}
              onChange={(e) => setSelectedKey(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              {channels.map((c) => (
                <option key={c.id} value={c.numberKey}>
                  {c.name} ({c.numberKey})
                </option>
              ))}
            </select>
          </div>
          <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-slate-900 px-4 py-3 font-mono text-xs text-emerald-300">
            <span className="truncate">
              X-Number-Key: {selectedKey || 'nk_belum_ada_nomor'}
            </span>
            <button
              type="button"
              onClick={async () => {
                if (!selectedKey) return;
                await navigator.clipboard.writeText(`X-Number-Key: ${selectedKey}`);
                setCopiedHeader(true);
                setTimeout(() => setCopiedHeader(false), 2000);
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-700"
            >
              {copiedHeader ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedHeader ? 'Disalin!' : 'Salin'}
            </button>
          </div>
        </div>

        {/* Body Payload Table */}
        <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white">
              POST
            </span>
            <code className="font-mono text-xs font-semibold text-slate-800">
              /api/v1/external/send-invoice
            </code>
            <span className="text-xs text-slate-400">atau</span>
            <code className="font-mono text-xs font-semibold text-slate-800">
              /api/v1/external/send-message
            </code>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Prioritas tinggi (antrean transaksional): nota POS &amp; invoice ERP langsung dikirim tanpa mengantre di belakang broadcast massal.
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="pb-2.5">Field</th>
                  <th className="pb-2.5">Tipe</th>
                  <th className="pb-2.5">Wajib</th>
                  <th className="pb-2.5">Keterangan &amp; Contoh</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[
                  {
                    field: 'phone',
                    type: 'string',
                    req: true,
                    desc: 'Nomor WhatsApp tujuan (contoh: "628123456789")',
                  },
                  {
                    field: 'invoiceNumber',
                    type: 'string',
                    req: true,
                    desc: 'Nomor nota/invoice (contoh: "INV-2026-001")',
                  },
                  {
                    field: 'pdfUrl / mediaUrl',
                    type: 'string',
                    req: false,
                    desc: 'URL file PDF nota atau gambar lampiran (https://...)',
                  },
                  {
                    field: 'message',
                    type: 'string',
                    req: false,
                    desc: 'Teks pengantar nota. Mendukung Spintax {Halo|Hai} dan emotikon.',
                  },
                ].map((row) => (
                  <tr key={row.field}>
                    <td className="py-2.5 font-mono font-semibold text-emerald-700">{row.field}</td>
                    <td className="py-2.5 text-slate-500">{row.type}</td>
                    <td className="py-2.5">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          row.req
                            ? 'bg-rose-50 text-rose-600'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {row.req ? 'YA' : 'Opsional'}
                      </span>
                    </td>
                    <td className="py-2.5 text-slate-600">{row.desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Left: Snippet + Number Key */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <h3 className="font-semibold text-slate-900">
            Contoh Kirim Nota / Invoice dari Kasir POS & ERP
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Pilih nomor WhatsApp pengirim, lalu salin contoh kode berikut ke aplikasi kasir/ERP Anda.
          </p>

          <select
            value={selectedKey}
            onChange={(e) => setSelectedKey(e.target.value)}
            className="mt-4 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
          >
            {channels.map((c) => (
              <option key={c.id} value={c.numberKey}>
                {c.name} ({c.numberKey})
              </option>
            ))}
          </select>

          <div className="mt-4 flex flex-wrap gap-1.5">
            {[
              { id: 'curl', label: 'cURL' },
              { id: 'php', label: 'PHP / Laravel' },
              { id: 'node', label: 'Node.js' },
              { id: 'n8n', label: 'n8n HTTP' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setCodeTab(t.id as 'curl' | 'php' | 'node' | 'n8n')}
                className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                  codeTab === t.id
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="relative mt-3 rounded-xl bg-slate-900 p-4 text-xs text-emerald-300">
            <pre className="overflow-x-auto whitespace-pre-wrap">{activeSnippet}</pre>
            <button
              onClick={handleCopyCurl}
              className="mt-3 inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Berhasil Disalin!' : 'Salin Kode'}
            </button>
          </div>
        </div>

        {/* Right: Tester Kirim Nota */}
        <form
          onSubmit={handleTestSend}
          className="rounded-2xl border border-slate-200/80 bg-white p-5"
        >
          <h3 className="font-semibold text-slate-900">Kirim Nota Percobaan</h3>
          <p className="mt-1 text-xs text-slate-500">
            Uji pengiriman nota transaksi langsung ke WhatsApp pelanggan.
          </p>
          <div className="mt-4 space-y-3">
            <input
              required
              placeholder="Nomor WA Tujuan (62812...)"
              value={testPhone}
              onChange={(e) => setTestPhone(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Nomor Invoice (INV-2026-001)"
              value={testInvoice}
              onChange={(e) => setTestInvoice(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              placeholder="Link PDF Nota (Opsional)"
              value={testPdfUrl}
              onChange={(e) => setTestPdfUrl(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={!selectedKey}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              Kirim Nota Percobaan
            </button>
            {testResult && (
              <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-700">{testResult}</div>
            )}
          </div>
        </form>
      </div>

      {/* Log Pengiriman API */}
      <div className="mt-6 rounded-2xl border border-slate-200/80 bg-white p-5">
        <h3 className="mb-4 font-semibold text-slate-900">Log Pengiriman API POS / ERP</h3>
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-100 text-xs text-slate-500">
              <th className="pb-3">Endpoint</th>
              <th className="pb-3">Idempotency Key</th>
              <th className="pb-3">Status</th>
              <th className="pb-3">Catatan</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {logs.length === 0 && (
              <tr>
                <td colSpan={4} className="py-6 text-center text-slate-500">
                  Belum ada riwayat pengiriman dari ERP/POS.
                </td>
              </tr>
            )}
            {logs.map((l) => (
              <tr key={l.id}>
                <td className="py-3 font-mono text-xs">{l.endpoint}</td>
                <td className="py-3 text-xs text-slate-600">{l.idempotencyKey || '-'}</td>
                <td className="py-3">
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium">
                    {l.status}
                  </span>
                </td>
                <td className="py-3 text-xs text-rose-600">{l.errorMessage || '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
