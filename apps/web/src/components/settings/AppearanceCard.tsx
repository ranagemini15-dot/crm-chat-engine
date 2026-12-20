'use client';

import { useEffect, useState } from 'react';
import { Moon, Palette, Sun } from 'lucide-react';
import { ThemeSwitcher } from '@/components/ThemeSwitcher';

export function AppearanceCard() {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const sync = () => {
      setDark(
        document.documentElement.classList.contains('dark') ||
          localStorage.getItem('crm_theme') === 'dark',
      );
    };
    sync();
    window.addEventListener('crm-dark-mode-updated', sync);
    return () => window.removeEventListener('crm-dark-mode-updated', sync);
  }, []);

  const applyDarkMode = (nextDark: boolean) => {
    setDark(nextDark);
    if (nextDark) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('crm_theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('crm_theme', 'light');
    }
    window.dispatchEvent(new Event('crm-dark-mode-updated'));
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-card p-6 text-card-foreground shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-primary">
            <Palette className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <div>
            <h3 className="font-heading font-semibold text-foreground">
              Tema Warna &amp; Gaya Antarmuka
            </h3>
            <p className="text-xs text-muted-foreground">
              Pilih gaya visual workspace. Perubahan diterapkan langsung dan disimpan di browser Anda.
            </p>
          </div>
        </div>

        <div className="mt-5">
          <ThemeSwitcher variant="cards" />
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card p-6 text-card-foreground shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-primary">
            {dark ? (
              <Moon className="h-5 w-5" strokeWidth={1.75} />
            ) : (
              <Sun className="h-5 w-5" strokeWidth={1.75} />
            )}
          </div>
          <div>
            <h3 className="font-heading font-semibold text-foreground">Mode Kecerahan Layar</h3>
            <p className="text-xs text-muted-foreground">
              Sesuaikan tampilan terang atau gelap untuk kenyamanan bekerja. Tersinkron dengan tombol di bagian atas layar.
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => applyDarkMode(false)}
            aria-pressed={!dark}
            className={`flex items-center gap-3 rounded-xl border p-4 text-left transition ${
              !dark
                ? 'border-primary bg-accent/60'
                : 'border-border bg-background hover:bg-muted/60'
            }`}
          >
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-lg ${
                !dark ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
              }`}
            >
              <Sun className="h-5 w-5" strokeWidth={1.75} />
            </div>
            <div>
              <div className="text-sm font-semibold text-foreground">Mode Terang</div>
              <div className="text-xs text-muted-foreground">
                Latar bersih dan kontras tinggi untuk ruang kerja terang.
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => applyDarkMode(true)}
            aria-pressed={dark}
            className={`flex items-center gap-3 rounded-xl border p-4 text-left transition ${
              dark
                ? 'border-primary bg-accent/60'
                : 'border-border bg-background hover:bg-muted/60'
            }`}
          >
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-lg ${
                dark ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
              }`}
            >
              <Moon className="h-5 w-5" strokeWidth={1.75} />
            </div>
            <div>
              <div className="text-sm font-semibold text-foreground">Mode Gelap</div>
              <div className="text-xs text-muted-foreground">
                Nyaman di mata saat digunakan pada kondisi cahaya redup.
              </div>
            </div>
          </button>
        </div>
      </div>
    </div>
  );
}
