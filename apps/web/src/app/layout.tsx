import type { Metadata } from 'next';
import { Inter, Plus_Jakarta_Sans } from 'next/font/google';
import { ThemeProvider } from '@/components/ThemeProvider';
import { UiFeedbackProvider } from '@/components/UiFeedback';
import { THEME_INIT_SCRIPT } from '@/lib/theme';
import { cn } from '@/lib/utils';
import './globals.css';
import './themes.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-sans',
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-heading',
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
      className={cn('font-sans', inter.variable, plusJakarta.variable)}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-background font-sans text-foreground antialiased">
        <ThemeProvider>
          <UiFeedbackProvider>{children}</UiFeedbackProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}