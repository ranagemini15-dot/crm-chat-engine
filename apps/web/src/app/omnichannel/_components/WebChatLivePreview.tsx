'use client';

import { MessageCircle, Send, X } from 'lucide-react';

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function WebChatLivePreview({
  title,
  greeting,
  primaryColor,
}: {
  title: string;
  greeting: string;
  primaryColor: string;
}) {
  const safeColor = HEX_COLOR_RE.test(primaryColor.trim()) ? primaryColor.trim() : '#059669';
  const safeTitle = title.trim() || 'Live Chat Website';
  const safeGreeting = greeting.trim() || 'Halo Kak! Ada yang bisa kami bantu hari ini?';

  return (
    <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-4">
      <div className="mb-3 flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-700">
          Pratinjau Langsung Widget
        </span>
        <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-slate-500 ring-1 ring-slate-200">
          Tampilan Pengunjung
        </span>
      </div>

      <div className="flex flex-col items-end gap-3">
        <div className="w-full max-w-[300px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_8px_24px_rgba(15,23,42,0.08)]">
          <div
            className="flex items-center justify-between gap-2 px-4 py-3 text-white"
            style={{ backgroundColor: safeColor }}
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{safeTitle}</p>
              <p className="text-[11px] text-white/85">Online • Biasanya membalas cepat</p>
            </div>
            <X className="h-4 w-4 shrink-0 opacity-85" strokeWidth={1.75} />
          </div>

          <div className="space-y-2.5 bg-slate-50/80 p-3.5 text-xs">
            <div className="max-w-[85%] rounded-2xl rounded-tl-sm border border-slate-200/80 bg-white px-3 py-2 text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              {safeGreeting}
            </div>
            <div
              className="ml-auto max-w-[78%] rounded-2xl rounded-tr-sm px-3 py-2 text-white"
              style={{ backgroundColor: safeColor }}
            >
              Halo, mau tanya ketersediaan produk ya.
            </div>
          </div>

          <div className="flex items-center gap-2 border-t border-slate-200/80 bg-white p-2.5">
            <div className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-400">
              Tulis pesan...
            </div>
            <span
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white"
              style={{ backgroundColor: safeColor }}
            >
              <Send className="h-3.5 w-3.5" strokeWidth={1.75} />
            </span>
          </div>
        </div>

        <span
          className="inline-flex h-11 w-11 items-center justify-center rounded-full text-white shadow-[0_6px_18px_rgba(15,23,42,0.18)]"
          style={{ backgroundColor: safeColor }}
        >
          <MessageCircle className="h-5 w-5" strokeWidth={1.75} />
        </span>
      </div>
    </div>
  );
}
