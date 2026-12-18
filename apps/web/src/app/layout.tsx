import type { Metadata } from 'next';
import { UiFeedbackProvider } from '@/components/UiFeedback';
import './globals.css';

export const metadata: Metadata = {
  title: 'CRMChatEngineBroadcast — Workspace',
  description: 'Platform CRM Omnichannel, Broadcast Engine, dan WhatsApp Gateway API',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body className="min-h-screen bg-canvas antialiased">
        <UiFeedbackProvider>{children}</UiFeedbackProvider>
      </body>
    </html>
  );
}
