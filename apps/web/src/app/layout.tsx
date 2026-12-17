import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'CRMChatEngineBroadcast — Workspace',
  description: 'Platform CRM Omnichannel, Broadcast Engine, dan WhatsApp Gateway API',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body className="min-h-screen bg-canvas antialiased">{children}</body>
    </html>
  );
}
