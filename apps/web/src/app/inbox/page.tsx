'use client';

import { AppShell } from '@/components/AppShell';
import { InboxWorkspace } from './components/InboxWorkspace';

export default function InboxPage() {
  return (
    <AppShell title="Live Chat & AI">
      <InboxWorkspace />
    </AppShell>
  );
}
