'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PasswordInput } from '@/components/PasswordInput';
import { apiFetch, saveAuthSession, type StoredUser } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('admin@internal.local');
  const [password, setPassword] = useState('Admin12345!');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ accessToken: string; user: StoredUser }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      saveAuthSession(res.accessToken, res.user);
      router.replace('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke akun.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200/80 bg-white p-8 shadow-sm">
        <div className="mb-6">
          <div className="text-xl font-bold text-emerald-600">CRMChatEngine</div>
          <h1 className="mt-2 text-2xl font-semibold text-slate-900">
            Masuk ke Workspace
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Kelola WhatsApp, Broadcast, AI Bot, dan Nota POS dalam satu tempat.
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Kata Sandi</label>
            <PasswordInput
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {loading ? 'Memproses...' : 'Masuk Sekarang'}
          </button>
        </form>
        <p className="mt-5 text-center text-xs text-slate-500">
          Belum punya workspace perusahaan?{' '}
          <a href="/register" className="font-semibold text-blue-600 hover:underline">
            Daftar Baru
          </a>
        </p>
      </div>
    </div>
  );
}
