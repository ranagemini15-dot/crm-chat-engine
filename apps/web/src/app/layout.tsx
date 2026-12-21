import type { Metadata } from 'next';
import { DM_Sans, Geist, Inter, Plus_Jakarta_Sans } from 'next/font/google';
import { DynamicFavicon } from '@/components/DynamicFavicon';
import { ThemeProvider } from '@/components/ThemeProvider';
import { UiFeedbackProvider } from '@/components/UiFeedback';
import { THEME_INIT_SCRIPT } from '@/lib/theme';
import { cn } from '@/lib/utils';
import './globals.css';
import './themes.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-jakarta',
});

const dmSans = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-dm-sans',
});

const geist = Geist({
  subsets: ['latin'],
  variable: '--font-geist',
});

export const metadata: Metadata = {
  title: 'CRMChatEngineBroadcast \u2014 Workspace',
  description: 'Platform CRM Omnichannel, Broadcast Engine, dan WhatsApp Gateway API',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="id"
      suppressHydrationWarning
      className={cn(
        'font-sans',
        inter.variable,
        plusJakarta.variable,
        dmSans.variable,
        geist.variable,
      )}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-background font-sans text-foreground antialiased">
        <ThemeProvider>
          <DynamicFavicon />
          <UiFeedbackProvider>{children}</UiFeedbackProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}