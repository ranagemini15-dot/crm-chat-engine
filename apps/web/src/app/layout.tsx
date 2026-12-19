import type { Metadata } from 'next';
import { Inter, Plus_Jakarta_Sans } from 'next/font/google';
import { UiFeedbackProvider } from '@/components/UiFeedback';
import { cn } from '@/lib/utils';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-sans',
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-heading',
});

export const metadata: Metadata = {
  title: 'CRMChatEngineBroadcast — Workspace',
  description: 'Platform CRM Omnichannel, Broadcast Engine, dan WhatsApp Gateway API',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" className={cn('font-sans', inter.variable, plusJakarta.variable)}>
      <body className="min-h-screen bg-slate-50 font-sans text-slate-900 antialiased">
        <UiFeedbackProvider>{children}</UiFeedbackProvider>
      </body>
    </html>
  );
}
