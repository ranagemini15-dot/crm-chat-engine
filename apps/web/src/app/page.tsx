export default function HomePage() {
  return (
    <main className="flex min-h-screen">
      <aside className="w-64 bg-sidebar p-6 text-white">
        <div className="text-lg font-bold tracking-tight text-emerald-400">
          CRMChatEngine
        </div>
        <p className="mt-1 text-xs text-slate-400">Emerald Command Workspace</p>
      </aside>
      <section className="flex-1 p-8">
        <div className="rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-700 p-6 text-white shadow-sm">
          <h1 className="text-2xl font-semibold">Halo, Admin Internal!</h1>
          <p className="mt-1 text-sm text-emerald-50">
            Fondasi Fase 1 siap. Dashboard lengkap akan dibangun pada fase berikutnya.
          </p>
        </div>
      </section>
    </main>
  );
}
