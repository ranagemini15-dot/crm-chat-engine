'use client';

import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Package,
  Pencil,
  Plus,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';

interface Product {
  id: string;
  sku: string | null;
  name: string;
  description: string | null;
  category: string | null;
  priceAmount: number;
  stockQty: number;
  isActive: boolean;
}

interface Order {
  id: string;
  orderCode: string;
  customerName: string | null;
  customerPhone: string;
  items: Array<{ productId?: string; name: string; qty: number; price: number }>;
  totalAmount: number;
  pointsEarned: number;
  paymentStatus: 'unpaid' | 'paid' | 'cancelled';
  orderStatus: 'pending' | 'processing' | 'shipped' | 'completed' | 'cancelled';
  createdAt: string;
}

export default function CommercePage() {
  const { alertDialog, confirmDialog, toast } = useUiFeedback();
  const [tab, setTab] = useState<'products' | 'orders'>('products');
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);

  const [showProductModal, setShowProductModal] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [sku, setSku] = useState('');
  const [pName, setPName] = useState('');
  const [category, setCategory] = useState('');
  const [price, setPrice] = useState(100000);
  const [stock, setStock] = useState(25);

  const [showOrderModal, setShowOrderModal] = useState(false);
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [selectedProdId, setSelectedProdId] = useState('');
  const [qty, setQty] = useState(1);
  const [paidNow, setPaidNow] = useState(true);

  async function loadData() {
    setLoading(true);
    try {
      const [pRes, oRes] = await Promise.all([
        apiFetch<Product[]>('/commerce/products'),
        apiFetch<Order[]>('/commerce/orders'),
      ]);
      setProducts(pRes ?? []);
      setOrders(oRes ?? []);
      if (pRes?.length && !selectedProdId) {
        setSelectedProdId(pRes[0].id);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  async function handleCreateProduct(e: React.FormEvent) {
    e.preventDefault();
    const payload = {
      sku: sku || null,
      name: pName,
      category: category || null,
      priceAmount: Number(price),
      stockQty: Number(stock),
    };
    if (editingProductId) {
      await apiFetch(`/commerce/products/${editingProductId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      toast('Produk berhasil diperbarui.', 'success');
    } else {
      await apiFetch('/commerce/products', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      toast('Produk berhasil ditambahkan.', 'success');
    }
    setEditingProductId(null);
    setShowProductModal(false);
    setSku('');
    setPName('');
    setCategory('');
    await loadData();
  }

  async function handleDeleteProduct(id: string) {
    const ok = await confirmDialog({
      title: 'Hapus Produk',
      message: 'Hapus produk ini dari katalog Commerce?',
      confirmLabel: 'Hapus Produk',
    });
    if (!ok) return;
    await apiFetch(`/commerce/products/${id}`, { method: 'DELETE' });
    toast('Produk berhasil dihapus.', 'success');
    await loadData();
  }

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    const prod = products.find((p) => p.id === selectedProdId);
    if (!prod) return;
    await apiFetch('/commerce/orders', {
      method: 'POST',
      body: JSON.stringify({
        customerName: cName || undefined,
        customerPhone: cPhone,
        items: [{ productId: prod.id, name: prod.name, qty: Number(qty), price: prod.priceAmount }],
        paymentStatus: paidNow ? 'paid' : 'unpaid',
        orderStatus: paidNow ? 'processing' : 'pending',
      }),
    });
    setShowOrderModal(false);
    setCName('');
    setCPhone('');
    setQty(1);
    await loadData();
  }

  async function markOrderPaid(id: string) {
    await apiFetch(`/commerce/orders/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ paymentStatus: 'paid', orderStatus: 'completed' }),
    });
    await loadData();
  }

  return (
    <AppShell
      title="Commerce (Katalog & Pesanan)"
      action={
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowOrderModal(true)}
            disabled={products.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <ShoppingCart className="h-4 w-4 text-blue-600" />
            + Buat Pesanan
          </button>
          <button
            onClick={() => setShowProductModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            Tambah Produk
          </button>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Tabs */}
        <div className="flex gap-2 border-b border-slate-200 pb-3">
          <button
            onClick={() => setTab('products')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
              tab === 'products'
                ? 'bg-emerald-600 text-white'
                : 'border border-slate-200 bg-white text-slate-600'
            }`}
          >
            <Package className="h-4 w-4" />
            Katalog Produk ({products.length})
          </button>
          <button
            onClick={() => setTab('orders')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
              tab === 'orders'
                ? 'bg-emerald-600 text-white'
                : 'border border-slate-200 bg-white text-slate-600'
            }`}
          >
            <ShoppingBag className="h-4 w-4" />
            Pesanan ({orders.length})
          </button>
        </div>

        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
            Memuat data Commerce...
          </div>
        ) : tab === 'products' ? (
          <div className="rounded-2xl border border-slate-200/80 bg-white overflow-x-auto">
            {products.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Belum ada produk di katalog. Klik <strong>Tambah Produk</strong> untuk memulai.
              </div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-6 py-3">SKU & Nama Produk</th>
                    <th className="px-6 py-3">Kategori</th>
                    <th className="px-6 py-3">Harga</th>
                    <th className="px-6 py-3 text-center">Stok</th>
                    <th className="px-6 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {products.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/60">
                      <td className="px-6 py-3.5">
                        <div className="font-semibold text-slate-900">{p.name}</div>
                        {p.sku && <div className="text-xs text-slate-400">SKU: {p.sku}</div>}
                      </td>
                      <td className="px-6 py-3.5 text-xs text-slate-600">{p.category || '-'}</td>
                      <td className="px-6 py-3.5 font-semibold text-slate-900">
                        Rp {p.priceAmount.toLocaleString('id-ID')}
                      </td>
                      <td className="px-6 py-3.5 text-center font-semibold">{p.stockQty}</td>
                      <td className="px-6 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            title="Lihat Detail Produk"
                            onClick={() =>
                              void alertDialog({
                                variant: 'info',
                                title: p.name,
                                message: `SKU: ${p.sku || '-'} • Kategori: ${p.category || '-'} • Harga: Rp ${p.priceAmount.toLocaleString('id-ID')} • Stok: ${p.stockQty}`,
                                detail: p.description || undefined,
                              })
                            }
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-blue-50 hover:text-blue-600"
                          >
                            <Eye className="h-4 w-4" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            title="Edit Produk"
                            onClick={() => {
                              setEditingProductId(p.id);
                              setSku(p.sku || '');
                              setPName(p.name);
                              setCategory(p.category || '');
                              setPrice(p.priceAmount);
                              setStock(p.stockQty);
                              setShowProductModal(true);
                            }}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-amber-50 hover:text-amber-600"
                          >
                            <Pencil className="h-4 w-4" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            title="Hapus Produk"
                            onClick={() => handleDeleteProduct(p.id)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200/80 bg-white overflow-x-auto">
            {orders.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Belum ada pesanan masuk.
              </div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-6 py-3">Kode Order & Pelanggan</th>
                    <th className="px-6 py-3">Item</th>
                    <th className="px-6 py-3">Total & Poin</th>
                    <th className="px-6 py-3">Pembayaran</th>
                    <th className="px-6 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {orders.map((o) => (
                    <tr key={o.id} className="hover:bg-slate-50/60">
                      <td className="px-6 py-3.5">
                        <div className="font-bold text-slate-900">{o.orderCode}</div>
                        <div className="text-xs text-slate-500">
                          {o.customerName || o.customerPhone}
                        </div>
                      </td>
                      <td className="px-6 py-3.5 text-xs text-slate-600">
                        {o.items.map((i) => `${i.name} x${i.qty}`).join(', ')}
                      </td>
                      <td className="px-6 py-3.5">
                        <div className="font-semibold text-slate-900">
                          Rp {o.totalAmount.toLocaleString('id-ID')}
                        </div>
                        <div className="text-xs text-amber-600">+{o.pointsEarned} poin</div>
                      </td>
                      <td className="px-6 py-3.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            o.paymentStatus === 'paid'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {o.paymentStatus === 'paid' ? 'Lunas' : 'Belum Bayar'}
                        </span>
                      </td>
                      <td className="px-6 py-3.5 text-right">
                        {o.paymentStatus !== 'paid' && (
                          <button
                            onClick={() => markOrderPaid(o.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Tandai Lunas
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>

      {/* Add Product Modal */}
      {showProductModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-slate-900">Tambah Produk</h3>
              <button onClick={() => setShowProductModal(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleCreateProduct} className="mt-4 space-y-3">
              <input
                required
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                placeholder="Nama Produk"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  placeholder="SKU (opsional)"
                  className="rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                />
                <input
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="Kategori"
                  className="rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Harga (Rp)
                  </label>
                  <input
                    type="number"
                    required
                    value={price}
                    onChange={(e) => setPrice(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">Stok</label>
                  <input
                    type="number"
                    required
                    value={stock}
                    onChange={(e) => setStock(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowProductModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white"
                >
                  Simpan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Order Modal */}
      {showOrderModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-slate-900">Buat Pesanan Cepat</h3>
              <button onClick={() => setShowOrderModal(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleCreateOrder} className="mt-4 space-y-3">
              <input
                value={cName}
                onChange={(e) => setCName(e.target.value)}
                placeholder="Nama Pelanggan"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
              <input
                required
                value={cPhone}
                onChange={(e) => setCPhone(e.target.value)}
                placeholder="No. WhatsApp (misal: 628123456789)"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
              <select
                value={selectedProdId}
                onChange={(e) => setSelectedProdId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — Rp {p.priceAmount.toLocaleString('id-ID')}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                value={qty}
                onChange={(e) => setQty(Number(e.target.value))}
                placeholder="Jumlah"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={paidNow}
                  onChange={(e) => setPaidNow(e.target.checked)}
                />
                Sudah dibayar (otomatis tambah Poin Loyalty pelanggan)
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowOrderModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white"
                >
                  Simpan Pesanan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
