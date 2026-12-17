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

  const curlSnippet = `curl -X POST ${API_BASE_URL}/external/send-invoice \\
  -H "Content-Type: application/json" \\
  -H "X-Number-Key: ${selectedKey || 'nk_kunci_nomor_anda'}" \\
  -H "Idempotency-Key: INV-2026-001" \\
  -d '{"phone":"628123456789","invoiceNumber":"INV-2026-001","pdfUrl":"https://pos.anda.com/nota.pdf"}'`;

  const handleCopyCurl = async () => {
    await navigator.clipboard.writeText(curlSnippet);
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

          <div className="relative mt-4 rounded-xl bg-slate-900 p-4 text-xs text-emerald-300">
            <pre className="overflow-x-auto whitespace-pre-wrap">{curlSnippet}</pre>
            <button
              onClick={handleCopyCurl}
              className="mt-3 inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Berhasil Disalin!' : 'Salin Contoh'}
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
