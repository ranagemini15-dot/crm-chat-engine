'use client';

import { useId } from 'react';
import { cn } from '@/lib/utils';

type IconSize = 'sm' | 'md' | 'lg';

const SIZE_CLASSES: Record<IconSize, string> = {
  sm: 'h-8 w-8',
  md: 'h-10 w-10',
  lg: 'h-11 w-11',
};

export function ChannelBrandIcon({
  type,
  size = 'lg',
  className,
}: {
  type: string;
  size?: IconSize;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const sizeClass = SIZE_CLASSES[size];

  switch (type) {
    case 'whatsapp':
      return (
        <span
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-xl bg-[#25D366] shadow-[0_1px_2px_rgba(15,23,42,0.08)]',
            sizeClass,
            className,
          )}
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" className="h-[60%] w-[60%]" fill="none">
            <path
              fill="#FFFFFF"
              d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2Zm5.76 14.01c-.24.68-1.4 1.3-1.93 1.38-.5.07-1.12.1-1.81-.11-.42-.13-.95-.31-1.64-.61-2.88-1.24-4.76-4.15-4.9-4.34-.14-.19-1.17-1.56-1.17-2.97 0-1.41.74-2.1 1-2.39.26-.29.57-.36.76-.36.19 0 .38 0 .55.01.18.01.42-.07.65.49.24.58.82 2 .89 2.14.07.14.12.31.02.5-.1.19-.15.31-.29.48-.15.17-.3.38-.43.5-.14.14-.29.29-.13.57.17.29.74 1.22 1.59 1.97 1.09.97 2.01 1.27 2.3 1.42.29.14.46.12.63-.07.17-.19.72-.84.91-1.13.19-.29.38-.24.65-.14.26.1 1.67.79 1.96.93.29.14.48.21.55.33.07.12.07.69-.17 1.37Z"
            />
          </svg>
        </span>
      );

    case 'telegram':
      return (
        <span
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-xl bg-[#26A5E4] shadow-[0_1px_2px_rgba(15,23,42,0.08)]',
            sizeClass,
            className,
          )}
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" className="h-[60%] w-[60%]" fill="none">
            <path
              fill="#FFFFFF"
              d="M20.665 3.717 2.935 10.554c-1.21.486-1.203 1.161-.222 1.462l4.552 1.42 10.532-6.645c.498-.303.953-.14.579.192l-8.533 7.701-.314 4.692c.46 0 .663-.211.921-.46l2.211-2.15 4.599 3.397c.848.467 1.457.227 1.668-.785l3.019-14.228c.309-1.239-.473-1.8-1.282-1.433Z"
            />
          </svg>
        </span>
      );

    case 'instagram':
      return (
        <span
          className={cn(
            'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.08)]',
            sizeClass,
            className,
          )}
          aria-hidden="true"
        >
          <svg viewBox="0 0 40 40" className="h-full w-full">
            <defs>
              <radialGradient id={`ig-${uid}`} cx="30%" cy="107%" r="150%">
                <stop offset="0%" stopColor="#FDF497" />
                <stop offset="5%" stopColor="#FDF497" />
                <stop offset="45%" stopColor="#FD5949" />
                <stop offset="60%" stopColor="#D6249F" />
                <stop offset="90%" stopColor="#285AEB" />
              </radialGradient>
            </defs>
            <rect width="40" height="40" fill={`url(#ig-${uid})`} />
            <rect
              x="9.5"
              y="9.5"
              width="21"
              height="21"
              rx="6"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="2.4"
            />
            <circle
              cx="20"
              cy="20"
              r="5"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="2.4"
            />
            <circle cx="26.2" cy="13.8" r="1.4" fill="#FFFFFF" />
          </svg>
        </span>
      );

    case 'messenger':
      return (
        <span
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-xl bg-[#0084FF] shadow-[0_1px_2px_rgba(15,23,42,0.08)]',
            sizeClass,
            className,
          )}
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" className="h-[60%] w-[60%]" fill="none">
            <path
              fill="#FFFFFF"
              d="M12 2C6.477 2 2 6.145 2 11.243c0 2.91 1.453 5.504 3.724 7.204V22l3.403-1.868c.91.252 1.874.388 2.873.388 5.523 0 10-4.145 10-9.277C22 6.145 17.523 2 12 2Zm1.06 12.466-2.548-2.718-4.97 2.718 5.467-5.803 2.61 2.718 4.908-2.718-5.467 5.803Z"
            />
          </svg>
        </span>
      );

    case 'meta_capi':
      return (
        <span
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]',
            sizeClass,
            className,
          )}
          aria-hidden="true"
        >
          <svg viewBox="0 0 36 24" className="h-[58%] w-[68%]" fill="none">
            <path
              d="M4.2 14.9c0-2.6 1.5-7.4 4.9-7.4 2.5 0 4.5 2.7 6.8 6.4l.9 1.5c2 3.2 3.9 5.3 6.3 5.3 2.4 0 4-2.1 4-5.4 0-3.1-1.6-7.8-4.6-7.8-2.1 0-3.8 1.9-5.8 5.2"
              stroke="#0081FB"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M14.8 12.2c-1.7 3-3.6 8.5-6.6 8.5-2.4 0-4-2.4-4-5.8"
              stroke="#0064E0"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M27.1 15.3c0 3.3-1.6 5.4-4 5.4"
              stroke="#0081FB"
              strokeWidth="3.2"
              strokeLinecap="round"
            />
          </svg>
        </span>
      );

    case 'tokopedia':
      return (
        <span
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-xl bg-[#03AC0E] shadow-[0_1px_2px_rgba(15,23,42,0.08)]',
            sizeClass,
            className,
          )}
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" className="h-[62%] w-[62%]" fill="none">
            <path
              d="M8.5 7.5a3.5 3.5 0 0 1 7 0"
              stroke="#FFFFFF"
              strokeWidth="1.9"
              strokeLinecap="round"
            />
            <rect
              x="4"
              y="7.5"
              width="16"
              height="13"
              rx="3"
              fill="#FFFFFF"
            />
            <circle cx="9.2" cy="13.2" r="2.3" fill="#03AC0E" />
            <circle cx="14.8" cy="13.2" r="2.3" fill="#03AC0E" />
            <circle cx="9.2" cy="13.2" r="1" fill="#0F172A" />
            <circle cx="14.8" cy="13.2" r="1" fill="#0F172A" />
            <path d="M12 15.2 10.6 17h2.8L12 15.2Z" fill="#FBBF24" />
          </svg>
        </span>
      );

    case 'shopee':
      return (
        <span
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-xl bg-[#EE4D2D] shadow-[0_1px_2px_rgba(15,23,42,0.08)]',
            sizeClass,
            className,
          )}
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" className="h-[62%] w-[62%]" fill="none">
            <path
              d="M8.6 7.5a3.4 3.4 0 0 1 6.8 0"
              stroke="#FFFFFF"
              strokeWidth="1.9"
              strokeLinecap="round"
            />
            <path
              d="M5.2 7.5h13.6l-.9 11.4a2 2 0 0 1-2 1.85H8.1a2 2 0 0 1-2-1.85L5.2 7.5Z"
              fill="#FFFFFF"
            />
            <path
              d="M14.3 11.5c-.4-.7-1.15-1.05-2.2-1.05-1.25 0-2.1.6-2.1 1.5 0 .85.7 1.35 2.05 1.65 1.35.3 2.05.75 2.05 1.65 0 .95-.9 1.6-2.25 1.6-1.15 0-2-.45-2.4-1.2"
              stroke="#EE4D2D"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
          </svg>
        </span>
      );

    case 'email':
      return (
        <span
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]',
            sizeClass,
            className,
          )}
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" className="h-[60%] w-[60%]" fill="none">
            <path d="M4 6.5v11h2.5v-7.1l5.5 4.1 5.5-4.1v7.1H20v-11h-2.1L12 11 6.1 6.5H4Z" fill="#EA4335" />
            <path d="M4 6.5v11h2.5v-7.1L4 8.5V6.5Z" fill="#4285F4" />
            <path d="M20 6.5v11h-2.5v-7.1l2.5-1.9V6.5Z" fill="#34A853" />
            <path d="M6.5 6.5H4l8 6 8-6h-2.5L12 10.6 6.5 6.5Z" fill="#FBBC04" />
          </svg>
        </span>
      );

    case 'web_chat':
      return (
        <span
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-xl bg-[#2563EB] shadow-[0_1px_2px_rgba(15,23,42,0.08)]',
            sizeClass,
            className,
          )}
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" className="h-[58%] w-[58%]" fill="none">
            <path
              fill="#FFFFFF"
              d="M4.5 6.5A3.5 3.5 0 0 1 8 3h8a3.5 3.5 0 0 1 3.5 3.5v6A3.5 3.5 0 0 1 16 16h-4.7l-3.9 3.3c-.6.5-1.4.08-1.4-.7V16H8a3.5 3.5 0 0 1-3.5-3.5v-6Z"
            />
            <circle cx="8.5" cy="9.5" r="1.2" fill="#2563EB" />
            <circle cx="12" cy="9.5" r="1.2" fill="#2563EB" />
            <circle cx="15.5" cy="9.5" r="1.2" fill="#2563EB" />
          </svg>
        </span>
      );

    case 'ticket_api':
      return (
        <span
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-xl bg-[#D97706] shadow-[0_1px_2px_rgba(15,23,42,0.08)]',
            sizeClass,
            className,
          )}
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" className="h-[58%] w-[58%]" fill="none">
            <path
              d="M3.5 8.5A2 2 0 0 1 5.5 6.5h13a2 2 0 0 1 2 2v1.6a1.9 1.9 0 0 0 0 3.8v1.6a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-1.6a1.9 1.9 0 0 0 0-3.8V8.5Z"
              fill="#FFFFFF"
            />
            <path
              d="M10.5 9.2v5.6M13.5 11.2h3M13.5 13.8h2"
              stroke="#D97706"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
        </span>
      );

    default:
      return (
        <span
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 ring-1 ring-slate-200',
            sizeClass,
            className,
          )}
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" className="h-[55%] w-[55%]" fill="none" stroke="currentColor" strokeWidth="1.75">
            <circle cx="12" cy="12" r="9" />
            <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
          </svg>
        </span>
      );
  }
}
