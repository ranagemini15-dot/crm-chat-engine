'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Clock,
  Package,
  Plus,
  RefreshCw,
  ShoppingCart,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { StatCard } from '@/components/StatCard';
import { useUiFeedback } from '@/components/UiFeedback';
import { ensureServerSessionSynced } from '@/lib/api';
import {
  cancelOrderAction,
  createProductAction,
  deleteProductAction,
  fetchOrdersPageAction,
  fetchPaymentConfigAction,
  fetchProductsPageAction,
  fetchVouchersAction,
  markOrderPaidAction,
  syncSysproCatalogAction,
  updateProductAction,
  type UpsertProductPayload,
} from '../actions';
import type {
  CommerceOrder,
  CommerceProduct,
  CommerceVoucher,
  OrderStats,
  PaymentConfig,
  ProductStats,
} from '../types';
import { CreateOrderModal } from './CreateOrderModal';
import { OrdersTab } from './OrdersTab';
import { PaymentSettingsTab } from './PaymentSettingsTab';
import { ProductModal } from './ProductModal';
import { ProductsTab } from './ProductsTab';
import { VouchersTab } from './VouchersTab';

export function CommerceWorkspace() {
  const { confirmDialog, toast } = useUiFeedback();
  const [tab, setTab] = useState<'products' | 'orders' | 'vouchers' | 'settings'>('products');
  const [sessionSynced, setSessionSynced] = useState(false);

  // Products state
  const [products, setProducts] = useState<CommerceProduct[]>([]);
  const [productStats, setProductStats] = useState<ProductStats>({
    totalProducts: 0,
    lowStockCount: 0,
    outOfStockCount: 0,
  });
  const [productTotal, setProductTotal] = useState(0);
  const [productCursor, setProductCursor] = useState<string | null>(null);
  const [productHasMore, setProductHasMore] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [productSearchDebounced, setProductSearchDebounced] = useState('');
  const [productSource, setProductSource] = useState('all');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [loadingMoreProducts, setLoadingMoreProducts] = useState(false);
  const [syncingSyspro, setSyncingSyspro] = useState(false);

  // Orders state
  const [orders, setOrders] = useState<CommerceOrder[]>([]);
  const [orderStats, setOrderStats] = useState<OrderStats>({
    unpaidCount: 0,
    paidCount: 0,
    paidRevenue: 0,
  });
  const [orderTotal, setOrderTotal] = useState(0);
  const [orderCursor, setOrderCursor] = useState<string | null>(null);
  const [orderHasMore, setOrderHasMore] = useState(false);
  const [orderSearch, setOrderSearch] = useState('');
  const [orderSearchDebounced, setOrderSearchDebounced] = useState('');
  const [orderPaymentFilter, setOrderPaymentFilter] = useState('all');
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [loadingMoreOrders, setLoadingMoreOrders] = useState(false);

  // Vouchers & Payment config
  const [vouchers, setVouchers] = useState<CommerceVoucher[]>([]);
  const [loadingVouchers, setLoadingVouchers] = useState(false);
  const [paymentConfig, setPaymentConfig] = useState<PaymentConfig | null>(null);
  const [loadingConfig, setLoadingConfig] = useState(false);

  // Modals
  const [showProductModal, setShowProductModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<CommerceProduct | null>(null);
  const [showOrderModal, setShowOrderModal] = useState(false);

  useEffect(() => {
    let active = true;
    void ensureServerSessionSynced().finally(() => {
      if (active) setSessionSynced(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setProductSearchDebounced(productSearch), 350);
    return () => clearTimeout(t);
  }, [productSearch]);

  useEffect(() => {
    const t = setTimeout(() => setOrderSearchDebounced(orderSearch), 350);
    return () => clearTimeout(t);
  }, [orderSearch]);

  const loadProducts = useCallback(
    async (opts?: { append?: boolean; cursor?: string | null }) => {
      if (!sessionSynced) return;
      const append = Boolean(opts?.append);
      if (append) setLoadingMoreProducts(true);
      else setLoadingProducts(true);

      try {
        const res = await fetchProductsPageAction({
          search: productSearchDebounced,
          source: productSource,
          lowStock: lowStockOnly,
          cursor: append ? opts?.cursor : null,
          limit: 50,
        });
        if (!res.ok) {
          toast(res.error, 'error');
          return;
        }
        setProducts((prev) => (append ? [...prev, ...res.data.items] : res.data.items));
        setProductCursor(res.data.nextCursor);
        setProductHasMore(res.data.hasMore);
        setProductTotal(res.data.totalCount);
        setProductStats(res.data.stats);
      } finally {
        setLoadingProducts(false);
        setLoadingMoreProducts(false);
      }
    },
    [sessionSynced, productSearchDebounced, productSource, lowStockOnly, toast],
  );

  const loadOrders = useCallback(
    async (opts?: { append?: boolean; cursor?: string | null }) => {
      if (!sessionSynced) return;
      const append = Boolean(opts?.append);
      if (append) setLoadingMoreOrders(true);
      else setLoadingOrders(true);

      try {
        const res = await fetchOrdersPageAction({
          search: orderSearchDebounced,
          paymentStatus: orderPaymentFilter,
          cursor: append ? opts?.cursor : null,
          limit: 50,
        });
        if (!res.ok) {
          toast(res.error, 'error');
          return;
        }
        setOrders((prev) => (append ? [...prev, ...res.data.items] : res.data.items));
        setOrderCursor(res.data.nextCursor);
        setOrderHasMore(res.data.hasMore);
        setOrderTotal(res.data.totalCount);
        setOrderStats(res.data.stats);
      } finally {
        setLoadingOrders(false);
        setLoadingMoreOrders(false);
      }
    },
    [sessionSynced, orderSearchDebounced, orderPaymentFilter, toast],
  );

  const loadVouchers = useCallback(async () => {
    if (!sessionSynced) return;
    setLoadingVouchers(true);
    try {
      const res = await fetchVouchersAction();
      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }
      setVouchers(res.data);
    } finally {
      setLoadingVouchers(false);
    }
  }, [sessionSynced, toast]);

  const loadPaymentConfig = useCallback(async () => {
    if (!sessionSynced) return;
    setLoadingConfig(true);
    try {
      const res = await fetchPaymentConfigAction();
      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }
      setPaymentConfig(res.data);
    } finally {
      setLoadingConfig(false);
    }
  }, [sessionSynced, toast]);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    if (!sessionSynced) return;
    void loadVouchers();
    void loadPaymentConfig();
  }, [sessionSynced, loadVouchers, loadPaymentConfig]);

  const handleSaveProduct = async (
    payload: UpsertProductPayload,
    editingId?: string,
  ): Promise<string | null> => {
    const res = editingId
      ? await updateProductAction(editingId, payload)
      : await createProductAction(payload);
    if (!res.ok) {
      return res.error;
    }
    toast(
      editingId ? 'Produk berhasil diperbarui.' : 'Produk baru berhasil ditambahkan.',
      'success',
    );
    void loadProducts();
    return null;
  };

  const handleDeleteProduct = async (product: CommerceProduct) => {
    const ok = await confirmDialog({
      title: `Hapus Produk "${product.name}"?`,
      message:
        'Produk yang dihapus akan hilang dari katalog. Riwayat pesanan lama tetap tersimpan rapi.',
      confirmLabel: 'Ya, Hapus',
      cancelLabel: 'Batal',
      danger: true,
    });
    if (!ok) return;
    const res = await deleteProductAction(product.id);
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    toast('Produk berhasil dihapus.', 'success');
    void loadProducts();
  };

  const handleSyncSyspro = async () => {
    setSyncingSyspro(true);
    try {
      const res = await syncSysproCatalogAction();
      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }
      toast(res.data.message || 'Sinkronisasi katalog SYSPRO selesai.', 'success');
      void loadProducts();
      void loadPaymentConfig();
    } finally {
      setSyncingSyspro(false);
    }
  };

  const handleMarkPaid = async (orderId: string) => {
    const res = await markOrderPaidAction(orderId);
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    toast('Pesanan ditandai Lunas, poin ditambahkan & notifikasi WA dikirim.', 'success');
    void loadOrders();
    void loadProducts();
  };

  const handleCancelOrder = async (order: CommerceOrder) => {
    const ok = await confirmDialog({
      title: `Batalkan Pesanan ${order.orderCode}?`,
      message:
        'Stok produk yang sempat dikunci oleh pesanan ini akan dikembalikan otomatis ke katalog.',
      confirmLabel: 'Ya, Batalkan & Kembalikan Stok',
      cancelLabel: 'Kembali',
      danger: true,
    });
    if (!ok) return;
    const res = await cancelOrderAction(order.id, 'Dibatalkan oleh admin');
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    toast(`Pesanan ${order.orderCode} dibatalkan dan stok berhasil dikembalikan.`, 'success');
    void loadOrders();
    void loadProducts();
  };

  return (
    <AppShell
      title="Katalog & Pesanan"
      action={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={syncingSyspro}
            onClick={() => void handleSyncSyspro()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${syncingSyspro ? 'animate-spin' : ''}`}
              strokeWidth={1.75}
            />
            {syncingSyspro ? 'Menarik SYSPRO...' : 'Sync Katalog SYSPRO'}
          </button>
          <button
            type="button"
            onClick={() => setShowOrderModal(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/5 px-3 text-xs font-semibold text-primary hover:bg-primary/10"
          >
            <ShoppingCart className="h-3.5 w-3.5" strokeWidth={1.75} />
            Buat Pesanan
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingProduct(null);
              setShowProductModal(true);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-sm hover:bg-primary-hover"
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} />
            Tambah Produk
          </button>
        </div>
      }
    >
      <div className="space-y-6">
        {/* KPI Cards */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Total Produk"
            value={productStats.totalProducts.toLocaleString('id-ID')}
            icon={Package}
            accent="indigo"
            subtext={`${productStats.outOfStockCount} produk habis`}
          />
          <StatCard
            label="Stok Menipis"
            value={productStats.lowStockCount.toLocaleString('id-ID')}
            icon={AlertTriangle}
            accent={productStats.lowStockCount > 0 ? 'amber' : 'emerald'}
            subtext="Sisa 5 unit atau kurang"
          />
          <StatCard
            label="Menunggu Bayar"
            value={orderStats.unpaidCount.toLocaleString('id-ID')}
            icon={Clock}
            accent={orderStats.unpaidCount > 0 ? 'amber' : 'sky'}
            subtext={`${orderStats.paidCount} pesanan lunas`}
          />
          <StatCard
            label="Omzet Lunas"
            value={`Rp ${Number(orderStats.paidRevenue || 0).toLocaleString('id-ID')}`}
            icon={Banknote}
            accent="emerald"
            subtext="Terverifikasi di server"
          />
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-1 border-b border-slate-200">
          {[
            { id: 'products', label: 'Katalog Produk', count: productTotal },
            { id: 'orders', label: 'Pesanan & Pengiriman', count: orderTotal },
            { id: 'vouchers', label: 'Voucher Promo', count: vouchers.length },
            { id: 'settings', label: 'Pembayaran & Otomasi' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                setTab(item.id as 'products' | 'orders' | 'vouchers' | 'settings')
              }
              className={`-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
                tab === item.id
                  ? 'border-primary text-primary'
                  : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700'
              }`}
            >
              <span>{item.label}</span>
              {typeof item.count === 'number' && (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold tabular-nums text-slate-600">
                  {item.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Tab Content */}
        {tab === 'products' && (
          <ProductsTab
            products={products}
            loading={loadingProducts}
            loadingMore={loadingMoreProducts}
            hasMore={productHasMore}
            totalCount={productTotal}
            search={productSearch}
            sourceFilter={productSource}
            lowStockOnly={lowStockOnly}
            onSearchChange={setProductSearch}
            onSourceChange={setProductSource}
            onToggleLowStock={() => setLowStockOnly((prev) => !prev)}
            onLoadMore={() => void loadProducts({ append: true, cursor: productCursor })}
            onEdit={(p) => {
              setEditingProduct(p);
              setShowProductModal(true);
            }}
            onDelete={(p) => void handleDeleteProduct(p)}
            onCreateNew={() => {
              setEditingProduct(null);
              setShowProductModal(true);
            }}
          />
        )}

        {tab === 'orders' && (
          <OrdersTab
            orders={orders}
            loading={loadingOrders}
            loadingMore={loadingMoreOrders}
            hasMore={orderHasMore}
            totalCount={orderTotal}
            search={orderSearch}
            paymentFilter={orderPaymentFilter}
            onSearchChange={setOrderSearch}
            onPaymentFilterChange={setOrderPaymentFilter}
            onLoadMore={() => void loadOrders({ append: true, cursor: orderCursor })}
            onMarkPaid={(id) => void handleMarkPaid(id)}
            onCancel={(o) => void handleCancelOrder(o)}
            onOrderUpdated={() => {
              void loadOrders();
              void loadProducts();
            }}
          />
        )}

        {tab === 'vouchers' && (
          <VouchersTab
            vouchers={vouchers}
            loading={loadingVouchers}
            onRefresh={() => void loadVouchers()}
          />
        )}

        {tab === 'settings' && (
          <PaymentSettingsTab
            config={paymentConfig}
            loading={loadingConfig}
            onUpdated={(cfg) => setPaymentConfig(cfg)}
          />
        )}
      </div>

      <ProductModal
        open={showProductModal}
        editing={editingProduct}
        onClose={() => {
          setShowProductModal(false);
          setEditingProduct(null);
        }}
        onSave={handleSaveProduct}
      />

      <CreateOrderModal
        open={showOrderModal}
        products={products}
        defaultTaxRateBps={paymentConfig?.defaultTaxRateBps ?? 0}
        onClose={() => setShowOrderModal(false)}
        onCreated={() => {
          void loadOrders();
          void loadProducts();
          void loadVouchers();
        }}
      />
    </AppShell>
  );
}
