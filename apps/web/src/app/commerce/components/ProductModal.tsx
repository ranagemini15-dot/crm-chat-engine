'use client';

import { useEffect, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type { UpsertProductPayload } from '../actions';
import type { CommerceProduct, ProductVariant } from '../types';

interface ProductModalProps {
  open: boolean;
  editing: CommerceProduct | null;
  onClose: () => void;
  onSave: (payload: UpsertProductPayload, editingId?: string) => Promise<string | null>;
}

export function ProductModal({ open, editing, onClose, onSave }: ProductModalProps) {
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('100000');
  const [compareAtPrice, setCompareAtPrice] = useState('');
  const [stock, setStock] = useState('25');
  const [imageUrl, setImageUrl] = useState('');
  const [waCatalogId, setWaCatalogId] = useState('');
  const [variants, setVariants] = useState<ProductVariant[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    if (editing) {
      setName(editing.name);
      setSku(editing.sku || '');
      setCategory(editing.category || '');
      setDescription(editing.description || '');
      setPrice(String(editing.priceAmount ?? 0));
      setCompareAtPrice(editing.compareAtPrice ? String(editing.compareAtPrice) : '');
      setStock(String(editing.stockQty ?? 0));
      setImageUrl(editing.imageUrl || '');
      setWaCatalogId(editing.waCatalogRetailerId || '');
      setVariants(editing.variants ?? []);
    } else {
      setName('');
      setSku('');
      setCategory('');
      setDescription('');
      setPrice('100000');
      setCompareAtPrice('');
      setStock('25');
      setImageUrl('');
      setWaCatalogId('');
      setVariants([]);
    }
  }, [open, editing]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const cleanVariants = variants.filter((v) => v.sku.trim() && v.label.trim());
      const err = await onSave(
        {
          name: name.trim(),
          sku: sku.trim() || null,
          category: category.trim() || null,
          description: description.trim() || null,
          priceAmount: Math.max(0, Math.round(Number(price) || 0)),
          compareAtPrice: compareAtPrice ? Math.max(0, Math.round(Number(compareAtPrice))) : null,
          stockQty: Math.max(0, Math.floor(Number(stock) || 0)),
          imageUrl: imageUrl.trim() || null,
          waCatalogRetailerId: waCatalogId.trim() || null,
          variants: cleanVariants,
        },
        editing?.id,
      );
      if (err) setError(err);
      else onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 className="font-heading text-base font-bold text-slate-900">
            {editing ? 'Edit Produk Katalog' : 'Tambah Produk Baru'}
          </h3>
          <button type="button" onClick={onClose}>
            <X className="h-5 w-5 text-slate-400" strokeWidth={1.75} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3 text-xs">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700">
              {error}
            </div>
          )}

          <div>
            <label className="mb-1 block font-semibold text-slate-700">Nama Produk</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Paket Hampers Lebaran"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">SKU (Opsional)</label>
              <input
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="HMP-001"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Kategori</label>
              <input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Hampers / Aksesoris"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Harga Jual (Rp)</label>
              <input
                type="number"
                min={0}
                required
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Harga Coret (Opsional)
              </label>
              <input
                type="number"
                min={0}
                value={compareAtPrice}
                onChange={(e) => setCompareAtPrice(e.target.value)}
                placeholder="Misal: 125000"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Stok Tersedia</label>
              <input
                type="number"
                min={0}
                required
                disabled={variants.length > 0}
                value={
                  variants.length > 0
                    ? String(variants.reduce((s, v) => s + Number(v.stockQty || 0), 0))
                    : stock
                }
                onChange={(e) => setStock(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs tabular-nums disabled:bg-slate-50"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                URL Gambar Produk (Opsional)
              </label>
              <input
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="https://..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                ID Katalog WhatsApp (Opsional)
              </label>
              <input
                value={waCatalogId}
                onChange={(e) => setWaCatalogId(e.target.value)}
                placeholder="Retailer ID Meta Catalog"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-semibold text-slate-700">Deskripsi Singkat</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
          </div>

          {/* Variants Editor */}
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Varian Produk (Opsional)
              </span>
              <button
                type="button"
                onClick={() =>
                  setVariants((prev) => [
                    ...prev,
                    {
                      sku: `${sku || 'VAR'}-${prev.length + 1}`,
                      label: '',
                      priceAmount: Number(price) || 0,
                      stockQty: 10,
                    },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
              >
                <Plus className="h-3 w-3" strokeWidth={1.75} />
                Tambah Varian
              </button>
            </div>
            {variants.map((v, idx) => (
              <div key={idx} className="grid grid-cols-12 items-center gap-2">
                <input
                  value={v.sku}
                  onChange={(e) =>
                    setVariants((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, sku: e.target.value } : x)),
                    )
                  }
                  placeholder="SKU"
                  className="col-span-3 rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px]"
                />
                <input
                  value={v.label}
                  onChange={(e) =>
                    setVariants((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)),
                    )
                  }
                  placeholder="Warna / Ukuran"
                  className="col-span-3 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px]"
                />
                <input
                  type="number"
                  min={0}
                  value={v.priceAmount}
                  onChange={(e) =>
                    setVariants((prev) =>
                      prev.map((x, i) =>
                        i === idx ? { ...x, priceAmount: Number(e.target.value) || 0 } : x,
                      ),
                    )
                  }
                  placeholder="Harga"
                  className="col-span-3 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] tabular-nums"
                />
                <input
                  type="number"
                  min={0}
                  value={v.stockQty}
                  onChange={(e) =>
                    setVariants((prev) =>
                      prev.map((x, i) =>
                        i === idx ? { ...x, stockQty: Number(e.target.value) || 0 } : x,
                      ),
                    )
                  }
                  placeholder="Stok"
                  className="col-span-2 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] tabular-nums"
                />
                <button
                  type="button"
                  onClick={() => setVariants((prev) => prev.filter((_, i) => i !== idx))}
                  className="col-span-1 flex justify-center text-slate-400 hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-primary px-5 py-2 font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Simpan Produk'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
