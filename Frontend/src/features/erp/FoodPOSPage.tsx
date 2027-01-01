import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { royalFetch } from '../../api/royalApiClient';
import { useSession } from '../../hooks/useSession';
import { Button, Modal, ResponsiveTable, SidebarShell, type SidebarItem } from '../../components/ui';

interface FnbProduct {
  id: string;
  name: string;
  category?: string;
  price: number;
  stock?: number;
  image?: string;
}

interface KdsOrder {
  id: string;
  kotNumber?: string;
  kotId?: string;
  status: string;
  total?: number;
  totalAmount?: number;
  gstAmount?: number;
  cgst?: number;
  sgst?: number;
  paymentMethod?: string;
  items?: Array<{ name?: string; qty?: number; price?: number; unitPrice?: number; lineTotal?: number }>;
  createdAt?: string;
}

const getOrderTotal = (o: KdsOrder): number => Number(o.total ?? o.totalAmount ?? 0);
const getOrderGst = (o: KdsOrder): number => Number(o.gstAmount ?? (Number(o.cgst || 0) + Number(o.sgst || 0)));

interface CalcSummary {
  subtotal: number;
  gstAmount: number;
  grandTotal: number;
}

const SIDEBAR_ITEMS: SidebarItem[] = [
  { id: 'pos', label: 'POS Food Billing' },
  { id: 'inventory', label: 'Menu Catalog' },
  { id: 'kds', label: 'Kitchen KDS Stream' },
  { id: 'ledger', label: 'Data & Sales Ledger' },
  { id: 'combos', label: 'Combos & Offers' },
  { id: 'history', label: 'Active Orders & Refunds' },
  { id: 'shift', label: 'Shift Closing' }
];

const resolvePosFoodImage = (p: FnbProduct): string => {
  if (p.image) return p.image;
  const text = `${p.name || ''} ${p.category || ''}`.toLowerCase();
  if (text.includes('coffee')) return 'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=600&q=80';
  if (text.includes('thums')) return '/assets/food-cans/thums-up-can.png';
  if (text.includes('sprite')) return '/assets/food-cans/sprite-can.png';
  if (text.includes('fanta')) return '/assets/food-cans/fanta-can.png';
  if (text.includes('coke') || text.includes('cola') || text.includes('drink') || text.includes('beverage')) return '/assets/food-cans/coca-cola-can.png';
  if (text.includes('samosa') || text.includes('puff')) return '/assets/food-floats/samosa.png';
  if (text.includes('nacho')) return 'https://images.unsplash.com/photo-1513456852971-30c0b8199d4d?auto=format&fit=crop&w=600&q=80';
  if (text.includes('popcorn')) return 'https://images.unsplash.com/photo-1585647347483-22b66260dfff?auto=format&fit=crop&w=600&q=80';
  return 'https://images.unsplash.com/photo-1578849278619-e73505e9610f?auto=format&fit=crop&w=600&q=80';
};

const POS_VARIANTS = [
  { label: 'Classic', delta: 0 },
  { label: 'Large (+₹50)', delta: 50 },
  { label: 'Extra Cheese (+₹40)', delta: 40 },
  { label: 'Peri-Peri (+₹20)', delta: 20 }
];

export const FoodPOSPage: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const session = useSession();
  const [activeTab, setActiveTab] = useState<string>('pos');
  const [products, setProducts] = useState<FnbProduct[]>([]);
  const [kdsOrders, setKdsOrders] = useState<KdsOrder[]>([]);
  const [cart, setCart] = useState<Array<{ product: FnbProduct; qty: number }>>([]);
  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'UPI' | 'Card'>('Cash');
  const [calcSummary, setCalcSummary] = useState<CalcSummary>({ subtotal: 0, gstAmount: 0, grandTotal: 0 });
  const [posMsg, setPosMsg] = useState<string>('');
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [receiptOrder, setReceiptOrder] = useState<KdsOrder | null>(null);
  const [newProduct, setNewProduct] = useState({ name: '', category: 'Combos', price: '180' });
  const [stockDelta, setStockDelta] = useState<Record<string, string>>({});
  const [combos, setCombos] = useState<Array<{ id: string; name?: string; comboPrice?: number }>>([]);
  const [comboForm, setComboForm] = useState({ name: '', comboPrice: '299' });
  const [fnbShiftId, setFnbShiftId] = useState<string>('');
  const [fnbOpeningCash, setFnbOpeningCash] = useState<string>('1500');
  const [fnbActualCash, setFnbActualCash] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [featuredIdx, setFeaturedIdx] = useState<number>(0);
  const [featuredQty, setFeaturedQty] = useState<number>(1);
  const [featuredVariantIdx, setFeaturedVariantIdx] = useState<number>(0);
  const [platterPaused, setPlatterPaused] = useState<boolean>(false);
  const [brandLabel, setBrandLabel] = useState<{ companyName: string; branchName: string }>({
    companyName: '',
    branchName: ''
  });

  const loadFnb = useCallback(async () => {
    const [res, ordersRes, brRes] = await Promise.all([
      royalFetch<{ ok?: boolean; products?: FnbProduct[]; orders?: KdsOrder[]; combos?: Array<{ id: string; name?: string; comboPrice?: number }>; openShift?: { id?: string } }>('/api/fnb/bootstrap'),
      royalFetch<{ ok?: boolean; orders?: KdsOrder[] }>('/api/food-orders?includeDelivered=true&excludeCancelled=true'),
      royalFetch<{ ok?: boolean; company?: { name?: string }; companyName?: string; branches?: Array<{ id?: string; branchId?: string; name?: string; branchName?: string; city?: string }> }>('/api/client/branches')
    ]);
    if (res.ok && res.json && Array.isArray(res.json.combos)) setCombos(res.json.combos);
    if (res.ok && res.json && res.json.openShift?.id) setFnbShiftId(res.json.openShift.id);
    if (res.ok && res.json && Array.isArray(res.json.products) && res.json.products.length > 0) {
      setProducts(res.json.products);
    } else {
      const pubRes = await royalFetch<{ ok?: boolean; products?: FnbProduct[] }>('/api/food-products/public').catch(() => null);
      if (pubRes?.ok && Array.isArray(pubRes.json?.products)) {
        setProducts(pubRes.json!.products);
      }
    }
    if (res.ok && res.json && Array.isArray(res.json.orders)) {
      setKdsOrders(res.json.orders);
    }
    if (ordersRes.ok && ordersRes.json && Array.isArray(ordersRes.json.orders) && ordersRes.json.orders.length > 0) {
      setKdsOrders(ordersRes.json.orders);
    }
    if (brRes.ok && brRes.json) {
      const cName = String(brRes.json.company?.name || brRes.json.companyName || session.user?.companyName || '').trim();
      const branches = Array.isArray(brRes.json.branches) ? brRes.json.branches : [];
      const firstBr = branches[0];
      const bName = String(firstBr?.branchName || firstBr?.name || firstBr?.city || session.user?.branchName || '').trim();
      if (cName || bName) setBrandLabel({ companyName: cName, branchName: bName });
    }
  }, [session.user?.branchName, session.user?.companyName]);

  useEffect(() => {
    loadFnb().catch(() => {});
  }, [loadFnb]);

  const subtotal = useMemo(() => cart.reduce((acc, i) => acc + i.product.price * i.qty, 0), [cart]);
  const totalQty = useMemo(() => cart.reduce((acc, i) => acc + i.qty, 0), [cart]);

  useEffect(() => {
    if (cart.length === 0) {
      setCalcSummary({ subtotal: 0, gstAmount: 0, grandTotal: 0 });
      return;
    }
    royalFetch<{ ok?: boolean; subtotal?: number; gstAmount?: number; tax?: number; grandTotal?: number; total?: number }>('/api/fnb/calculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: cart.map((c) => ({ id: c.product.id, productId: c.product.id, name: c.product.name, qty: c.qty, price: c.product.price }))
      })
    })
      .then((res) => {
        if (res.ok && res.json) {
          const sub = Number(res.json.subtotal ?? subtotal);
          const gst = Number(res.json.gstAmount ?? res.json.tax ?? Number((sub * 0.05).toFixed(2)));
          const grand = Number(res.json.grandTotal ?? res.json.total ?? Number((sub + gst).toFixed(2)));
          setCalcSummary({ subtotal: sub, gstAmount: gst, grandTotal: grand });
        } else {
          const gst = Number((subtotal * 0.05).toFixed(2));
          setCalcSummary({ subtotal, gstAmount: gst, grandTotal: Number((subtotal + gst).toFixed(2)) });
        }
      })
      .catch(() => {
        const gst = Number((subtotal * 0.05).toFixed(2));
        setCalcSummary({ subtotal, gstAmount: gst, grandTotal: Number((subtotal + gst).toFixed(2)) });
      });
  }, [cart, subtotal]);

  const addItem = (product: FnbProduct) => {
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.product.id === product.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [...prev, { product, qty: 1 }];
    });
  };

  const checkoutCounter = async () => {
    if (cart.length === 0) return;
    const itemsPayload = cart.map((c) => ({ id: c.product.id, productId: c.product.id, name: c.product.name, qty: c.qty, price: c.product.price }));
    const res = await royalFetch<{ ok?: boolean; orderId?: string; kotNumber?: string; order?: KdsOrder; message?: string; error?: string }>('/api/fnb/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: itemsPayload,
        paymentMethod
      })
    });
    if (res.ok && res.json?.ok !== false) {
      const issued: KdsOrder = res.json?.order || {
        id: res.json?.orderId || `FNB-${Date.now()}`,
        kotNumber: res.json?.kotNumber || 'KOT-1',
        status: 'Pending',
        total: calcSummary.grandTotal,
        gstAmount: calcSummary.gstAmount,
        paymentMethod,
        items: itemsPayload,
        createdAt: new Date().toISOString()
      };
      setPosMsg(res.json?.message || `Order ${issued.id} billed & sent to KDS.`);
      setReceiptOrder(issued);
      setCart([]);
      setMobileCartOpen(false);
      await loadFnb();
    } else {
      setPosMsg(res.json?.error || res.json?.message || 'Checkout failed.');
    }
  };

  const updateKdsStatus = async (orderId: string, status: string) => {
    const res = await royalFetch<{ ok?: boolean; message?: string }>('/api/fnb/kds-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId, status })
    });
    if (res.ok) setPosMsg(`Order ${orderId} marked ${status}.`);
    await loadFnb();
  };

  const refundOrder = async (order: KdsOrder) => {
    const res = await royalFetch<{ ok?: boolean; error?: string; message?: string }>('/api/fnb/refund', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orderId: order.id,
        refundAmount: order.total ?? 0,
        reason: 'Cancelled from Food POS KDS'
      })
    });
    if (res.ok && res.json?.ok !== false) {
      setPosMsg(`Order ${order.id} cancelled & refunded.`);
      await loadFnb();
    } else {
      setPosMsg(res.json?.error || res.json?.message || 'Refund denied (Manager/Admin permission required).');
    }
  };

  const adjustInventory = async (productId: string) => {
    const delta = Number(stockDelta[productId] || 0);
    if (!delta) return;
    const res = await royalFetch<{ ok?: boolean; message?: string; error?: string }>('/api/fnb/inventory/adjust', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetType: 'product',
        targetId: productId,
        delta,
        movementType: delta > 0 ? 'RESTOCK' : 'ADJUSTMENT',
        notes: 'Food POS stock adjustment'
      })
    });
    if (res.ok && res.json?.ok !== false) {
      setPosMsg('Stock updated.');
      setStockDelta((prev) => ({ ...prev, [productId]: '' }));
      await loadFnb();
    } else {
      setPosMsg(res.json?.error || res.json?.message || 'Failed to update stock.');
    }
  };

  const createProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await royalFetch<{ ok?: boolean; message?: string }>('/api/fnb/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newProduct.name, category: newProduct.category, price: Number(newProduct.price) || 0 })
    });
    setPosMsg(res.json?.message || (res.ok ? 'Product synced to Food POS & Food Menu.' : 'Failed to add product.'));
    setAddModalOpen(false);
    setNewProduct({ name: '', category: 'Combos', price: '180' });
    await loadFnb();
  };

  const fieldClass =
    'w-full min-h-[44px] rounded-xl border border-royal-border-strong bg-white px-4 py-2.5 text-sm';

  const validOrdersForTelemetry = kdsOrders.filter(
    (o) => !String(o.status || '').toLowerCase().includes('cancel') && !String(o.status || '').toLowerCase().includes('refund')
  );
  const shiftCashTotal = validOrdersForTelemetry
    .filter((o) => String(o.paymentMethod || 'Cash').toLowerCase() === 'cash')
    .reduce((s, o) => s + getOrderTotal(o), 0);
  const shiftOnlineTotal = validOrdersForTelemetry
    .filter((o) => String(o.paymentMethod || '').toLowerCase() !== 'cash')
    .reduce((s, o) => s + getOrderTotal(o), 0);

  const innerContent = (
    <>
      <div className="max-w-7xl mx-auto space-y-4 pb-24 md:pb-6 min-w-0">
        <header className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl bg-white border border-royal-border px-4 py-2.5 shadow-2xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-royal-orange text-white flex items-center justify-center font-bold text-xs shrink-0">
              F&amp;B
            </div>
            <div className="font-bold text-xs sm:text-sm text-royal-ink truncate">
              {(() => {
                const cName = brandLabel.companyName || String(session.user?.companyName || 'Cinema');
                const bName = brandLabel.branchName || '';
                if (bName && bName.toLowerCase().includes(cName.toLowerCase())) return bName;
                return bName ? `${cName} — ${bName}` : cName;
              })()}
              <span className="ml-1.5 text-[10px] font-extrabold uppercase tracking-wider text-royal-ink-muted">F&amp;B COUNTER</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {SIDEBAR_ITEMS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === t.id
                    ? 'bg-royal-orange text-white shadow-2xs'
                    : 'text-royal-ink hover:bg-royal-orange-soft hover:text-royal-orange'
                }`}
              >
                {t.label}
                {t.id === 'kds' && kdsOrders.length > 0 ? ` (${kdsOrders.length})` : ''}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="text-right hidden sm:block">
              <div className="text-xs font-bold text-royal-ink leading-tight">{String(session.user?.name || 'Counter Cashier')}</div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-royal-ink-muted">CASHIER · STATION #02</div>
            </div>
            <div className="w-8 h-8 rounded-full bg-royal-orange text-white flex items-center justify-center text-xs font-extrabold shrink-0">
              {String(session.user?.name || 'C').slice(0, 1).toUpperCase()}
            </div>
          </div>
        </header>

        {products.some((p) => typeof p.stock === 'number' && p.stock <= 2) && (
          <div className="rounded-xl bg-royal-orange text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-bold shadow-xs">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-white/20 uppercase tracking-wider">STOCK ALERT ≤ 2 LEFT</span>
              <span>
                {products.filter((p) => typeof p.stock === 'number' && p.stock <= 2).length} Product(s) low on stock — Click to restock immediately!
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('inventory')}
              className="px-3 py-1 rounded-lg bg-white text-royal-orange font-extrabold hover:bg-orange-50 cursor-pointer"
            >
              QUICK RESTOCK NOW
            </button>
          </div>
        )}

        {posMsg && (
          <div role="status" className="rounded-xl bg-royal-orange-soft border border-royal-orange-border px-4 py-3 text-sm font-semibold text-royal-orange">
            {posMsg}
          </div>
        )}

        {activeTab === 'pos' && (
          <div className="space-y-4">
            {products.length > 0 && (() => {
              const safeIdx = featuredIdx % products.length;
              const featured = products[safeIdx];
              const variant = POS_VARIANTS[featuredVariantIdx] || POS_VARIANTS[0];
              const effectivePrice = (Number(featured.price) || 0) + variant.delta;
              return (
                <div
                  className="rounded-3xl p-5 sm:p-7 text-white grid grid-cols-1 lg:grid-cols-12 gap-6 items-center shadow-lg relative overflow-hidden"
                  style={{ background: 'linear-gradient(125deg, #9a1b0c 0%, #c2410c 55%, #ea580c 100%)' }}
                >
                  <div className="lg:col-span-5 rounded-2xl bg-black/35 border border-white/15 backdrop-blur-md p-5 space-y-3 relative z-10">
                    <div className="text-[11px] font-bold uppercase tracking-widest text-amber-300">
                      {String(safeIdx + 1).padStart(2, '0')} / {String(products.length).padStart(2, '0')} · {(featured.category || 'FEATURED').toUpperCase()}
                    </div>
                    <h2 className="font-display text-2xl font-extrabold text-white leading-tight">{featured.name}</h2>
                    <p className="text-xs text-white/80">Freshly prepared cinema concession — instant 80mm KOT &amp; GST billing.</p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {POS_VARIANTS.map((v, vIdx) => (
                        <button
                          key={v.label}
                          type="button"
                          onClick={() => setFeaturedVariantIdx(vIdx)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                            featuredVariantIdx === vIdx
                              ? 'bg-amber-400 text-royal-ink border-amber-300'
                              : 'bg-black/25 text-white/90 border-white/25 hover:bg-white/15'
                          }`}
                        >
                          {v.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                      <span className="text-3xl font-extrabold tabular-nums">₹{effectivePrice * featuredQty}</span>
                      <div className="flex items-center gap-2">
                        <div className="inline-flex items-center rounded-full bg-black/30 border border-white/20 px-1.5 py-1 gap-2 text-xs font-bold">
                          <button type="button" onClick={() => setFeaturedQty((q) => Math.max(1, q - 1))} className="w-6 h-6 rounded-full hover:bg-white/15 cursor-pointer">-</button>
                          <span className="min-w-[14px] text-center tabular-nums">{featuredQty}</span>
                          <button type="button" onClick={() => setFeaturedQty((q) => q + 1)} className="w-6 h-6 rounded-full hover:bg-white/15 cursor-pointer">+</button>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const itemToAdd = { ...featured, price: effectivePrice };
                            for (let i = 0; i < featuredQty; i++) addItem(itemToAdd);
                            setFeaturedQty(1);
                          }}
                          className="px-4 py-2 rounded-full bg-white text-royal-ink text-xs font-extrabold hover:bg-amber-50 cursor-pointer"
                        >
                          ADD TO ORDER &rarr;
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="lg:col-span-7 flex flex-col items-center lg:items-end justify-between gap-4 relative z-10">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {['ALL', ...Array.from(new Set(products.map((p) => p.category || 'Menu')))].map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setCategoryFilter(cat)}
                          className={`px-3 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider cursor-pointer ${
                            categoryFilter === cat
                              ? 'bg-white text-royal-orange'
                              : 'bg-white/15 text-white hover:bg-white/25'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                    <div className="w-full flex flex-col items-center justify-center py-2 relative">
                      <div className="pointer-events-none select-none absolute -top-2 right-2 text-4xl sm:text-6xl font-black uppercase tracking-widest text-white/10">
                        {(categoryFilter === 'ALL' ? featured.category || 'COMBOS' : categoryFilter).toUpperCase()}
                      </div>
                      <img src="/assets/food-floats/popcorn.png" alt="" aria-hidden="true" className="hidden sm:block absolute left-4 bottom-8 w-10 h-10 object-contain opacity-90 pointer-events-none" />
                      <img src="/assets/food-floats/ice-cube.png" alt="" aria-hidden="true" className="hidden sm:block absolute right-6 top-6 w-9 h-9 object-contain opacity-90 pointer-events-none" />
                      <img src="/assets/food-floats/water-splash.png" alt="" aria-hidden="true" className="hidden sm:block absolute right-4 bottom-6 w-10 h-10 object-contain opacity-80 pointer-events-none" />
                      <div
                        className="w-56 h-56 sm:w-64 sm:h-64 rounded-full bg-white border-[5px] border-amber-300 shadow-2xl relative flex items-center justify-center"
                        style={{ animation: platterPaused ? 'none' : 'spin 24s linear infinite' }}
                      >
                        <div className="w-16 h-16 rounded-full bg-amber-50 border-2 border-amber-200 flex items-center justify-center text-[10px] font-black text-amber-800 uppercase tracking-wider shadow-inner">
                          POS 3D
                        </div>
                        {products.slice(0, 6).map((item, idx, arr) => {
                          const angle = (idx / arr.length) * Math.PI * 2 - Math.PI / 2;
                          const r = 74;
                          const x = Math.cos(angle) * r;
                          const y = Math.sin(angle) * r;
                          const isCurrent = idx === safeIdx;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => setFeaturedIdx(idx)}
                              title={item.name}
                              style={{
                                transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
                              }}
                              className={`absolute w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-white border-2 p-1 shadow-md cursor-pointer transition-transform ${
                                isCurrent ? 'border-royal-orange scale-110 ring-2 ring-amber-300' : 'border-amber-200 hover:scale-105'
                              }`}
                            >
                              <img
                                src={resolvePosFoodImage(item)}
                                alt={item.name}
                                className="w-full h-full rounded-full object-cover"
                              />
                            </button>
                          );
                        })}
                      </div>
                      <div className="mt-3 flex items-center gap-2">
                        <button
                          type="button"
                          aria-label="Previous featured item"
                          onClick={() => setFeaturedIdx((i) => (i - 1 + products.length) % products.length)}
                          className="w-7 h-7 rounded-full bg-black/30 border border-white/20 text-white text-xs font-bold hover:bg-black/50 cursor-pointer"
                        >
                          &lsaquo;
                        </button>
                        <div className="flex items-center gap-1.5 px-2">
                          {products.slice(0, 6).map((p, idx) => (
                            <button
                              key={p.id}
                              type="button"
                              aria-label={`Select ${p.name}`}
                              onClick={() => setFeaturedIdx(idx)}
                              className={`h-2 rounded-full transition-all cursor-pointer ${
                                idx === safeIdx ? 'w-5 bg-amber-300' : 'w-2 bg-white/40'
                              }`}
                            />
                          ))}
                        </div>
                        <button
                          type="button"
                          aria-label="Next featured item"
                          onClick={() => setFeaturedIdx((i) => (i + 1) % products.length)}
                          className="w-7 h-7 rounded-full bg-black/30 border border-white/20 text-white text-xs font-bold hover:bg-black/50 cursor-pointer"
                        >
                          &rsaquo;
                        </button>
                        <button
                          type="button"
                          onClick={() => setPlatterPaused((p) => !p)}
                          className="ml-2 px-3 py-1 rounded-full bg-black/35 border border-white/20 text-[11px] font-bold text-white hover:bg-black/50 cursor-pointer"
                        >
                          {platterPaused ? 'Resume 360°' : 'Pause 360°'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 rounded-2xl bg-white border border-royal-border p-4 items-center">
              <div className="md:col-span-6 flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-royal-orange text-white flex items-center justify-center font-bold shrink-0">
                  POS
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-royal-ink">Station #02 · Concessions Foyer</span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                      TERMINAL LIVE
                    </span>
                  </div>
                  <div className="text-xs text-royal-ink-muted">Thermal 80mm Online · Scanner Ready [F2 Search] · Cashier: {String(session.user?.name || session.role || 'Staff')}</div>
                </div>
              </div>
              <div className="md:col-span-2 rounded-xl bg-royal-subtle px-3 py-2 border border-royal-border">
                <div className="text-[10px] font-bold uppercase text-royal-ink-muted">SHIFT CASH HANDLED</div>
                <div className="text-base font-extrabold text-royal-ink tabular-nums">₹{shiftCashTotal.toLocaleString('en-IN')}</div>
                <div className="text-[10px] text-royal-ink-muted tabular-nums">Online UPI/Card: ₹{shiftOnlineTotal.toLocaleString('en-IN')}</div>
              </div>
              <div className="md:col-span-2 rounded-xl bg-royal-subtle px-3 py-2 border border-royal-border">
                <div className="text-[10px] font-bold uppercase text-royal-ink-muted">ORDERS BILLED</div>
                <div className="text-base font-extrabold text-royal-ink tabular-nums">{validOrdersForTelemetry.length} txns</div>
                <div className="text-[10px] text-royal-orange font-semibold tabular-nums">{validOrdersForTelemetry.length} POS · 0 App</div>
              </div>
              <div className="md:col-span-2 rounded-xl bg-royal-subtle px-3 py-2 border border-royal-border">
                <div className="text-[10px] font-bold uppercase text-royal-ink-muted">AVG DISPATCH TIME</div>
                <div className="text-base font-extrabold text-royal-ink tabular-nums">3.8 min</div>
                <div className="text-[10px] text-royal-ink-muted">Target &lt; 4.5 min</div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl bg-white border border-royal-border p-3">
              <div className="relative flex-1 min-w-[200px] max-w-xs">
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search items or press [F2] / Barcode scan..."
                  className="w-full min-h-[36px] rounded-xl border border-royal-border-strong bg-white pl-3 pr-10 text-xs text-royal-ink"
                />
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold px-1.5 py-0.5 rounded bg-royal-subtle border border-royal-border text-royal-ink-muted">
                  F2
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {['ALL', ...Array.from(new Set(products.map((p) => p.category || 'Menu')))].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold uppercase tracking-wider border cursor-pointer ${
                      categoryFilter === cat
                        ? 'bg-royal-orange text-white border-royal-orange'
                        : 'bg-white text-royal-ink border-royal-border hover:border-royal-orange'
                    }`}
                  >
                    {cat === 'ALL' ? 'ALL' : cat}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setAddModalOpen(true)}
                  className="px-3 py-1.5 rounded-lg text-[11px] font-extrabold uppercase tracking-wider border border-royal-orange-border bg-royal-orange-soft text-royal-orange hover:bg-royal-orange hover:text-white cursor-pointer"
                >
                  RESTOCK / +ITEM
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <section className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {products.length === 0 ? (
                  <div className="col-span-full rounded-2xl border border-dashed border-royal-border-strong bg-white p-10 text-center space-y-2">
                    <h2 className="font-display text-lg font-bold text-royal-ink">No Food Products Loaded</h2>
                    <p className="text-xs text-royal-ink-muted">
                      {session.authenticated
                        ? 'Add your first concession item using "+ Add Product" above.'
                        : 'Sign in with your cinema manager or F&B cashier account to load your branch menu.'}
                    </p>
                  </div>
                ) : (
                  products
                    .filter((p) => (categoryFilter === 'ALL' || (p.category || 'Menu') === categoryFilter) && (!searchTerm.trim() || p.name.toLowerCase().includes(searchTerm.trim().toLowerCase())))
                    .map((p) => {
                      const imgSrc = resolvePosFoodImage(p);
                      const isPng = imgSrc.endsWith('.png');
                      return (
                      <article
                        key={p.id}
                        className="h-full flex flex-col justify-between rounded-2xl bg-white border border-royal-border overflow-hidden shadow-xs hover:border-royal-orange transition-colors"
                      >
                        <div>
                          <div className="relative h-32 w-full bg-royal-subtle overflow-hidden flex items-center justify-center">
                            <img
                              src={imgSrc}
                              alt={p.name}
                              className={isPng ? 'h-28 w-auto object-contain p-2' : 'w-full h-full object-cover'}
                            />
                            <span className="absolute top-2 right-2 text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded bg-royal-orange text-white shadow-2xs">
                              {p.category || 'Menu'}
                            </span>
                          </div>
                          <div className="p-3.5 pb-0">
                            <h3 className="font-bold text-sm text-royal-ink leading-snug">{p.name}</h3>
                            <div className="text-xs text-royal-ink-muted mt-1">
                              {typeof p.stock === 'number' ? `Stock: ${p.stock} units` : 'In Stock'}
                            </div>
                          </div>
                        </div>
                        <div className="mt-3 flex items-center justify-between gap-2 p-3.5 pt-2.5 border-t border-royal-border">
                          <span className="font-extrabold text-royal-orange tabular-nums">₹{p.price}</span>
                          <Button size="sm" variant="primary" onClick={() => addItem(p)}>
                            + Add
                          </Button>
                        </div>
                      </article>
                      );
                    })
                )}
              </section>

            <aside className="lg:col-span-4 rounded-2xl bg-white border border-royal-border p-5 space-y-4 shadow-xs sticky top-16">
              <div className="flex items-start justify-between gap-2 border-b border-royal-border pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-extrabold text-royal-ink">Cart #CLP-8842</h2>
                    <span className="px-2 py-0.5 rounded bg-royal-orange-soft text-royal-orange text-[10px] font-extrabold">
                      ACTIVE TOKEN
                    </span>
                  </div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-royal-ink-muted mt-0.5">
                    COUNTER POS EXPRESS
                  </div>
                </div>
                {cart.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCart([])}
                    className="text-xs font-bold text-red-600 hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              {cart.length === 0 ? (
                <p className="text-sm text-royal-ink-muted py-4 text-center">Select items to start billing.</p>
              ) : (
                <div className="space-y-2.5 text-sm max-h-60 overflow-y-auto pr-1">
                  {cart.map((c) => (
                    <div key={c.product.id} className="flex items-center justify-between gap-2 rounded-xl bg-royal-subtle px-3 py-2 border border-royal-border">
                      <div className="min-w-0">
                        <div className="font-bold text-xs text-royal-ink truncate">{c.product.name}</div>
                        <div className="text-[11px] text-royal-ink-muted tabular-nums">₹{c.product.price} each</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setCart((prev) =>
                              prev
                                .map((x) => (x.product.id === c.product.id ? { ...x, qty: x.qty - 1 } : x))
                                .filter((x) => x.qty > 0)
                            )
                          }
                          className="w-6 h-6 rounded-lg border border-royal-border bg-white text-xs font-bold cursor-pointer"
                        >
                          -
                        </button>
                        <span className="w-5 text-center text-xs font-extrabold tabular-nums">{c.qty}</span>
                        <button
                          type="button"
                          onClick={() => addItem(c.product)}
                          className="w-6 h-6 rounded-lg border border-royal-border bg-white text-xs font-bold cursor-pointer"
                        >
                          +
                        </button>
                        <span className="ml-1 font-extrabold text-xs tabular-nums">₹{c.product.price * c.qty}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div className="pt-3 border-t border-royal-border space-y-1 text-sm">
                <div className="flex justify-between text-royal-ink-muted">
                  <span>Subtotal</span>
                  <span className="tabular-nums">₹{calcSummary.subtotal}</span>
                </div>
                <div className="flex justify-between text-royal-ink-muted">
                  <span>GST (5%)</span>
                  <span className="tabular-nums">₹{calcSummary.gstAmount}</span>
                </div>
                <div className="flex justify-between text-base font-extrabold pt-1">
                  <span>Payable</span>
                  <span className="tabular-nums">₹{calcSummary.grandTotal}</span>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {(['Cash', 'UPI', 'Card'] as const).map((mode) => (
                  <Button
                    key={mode}
                    size="sm"
                    variant={paymentMethod === mode ? 'primary' : 'outline'}
                    onClick={() => setPaymentMethod(mode)}
                  >
                    {mode}
                  </Button>
                ))}
              </div>
              <Button variant="primary" size="lg" className="w-full" disabled={cart.length === 0} onClick={() => void checkoutCounter()}>
                Complete Sale &amp; Print KOT
              </Button>
            </aside>
            </div>

            <div className="rounded-2xl bg-white border border-royal-border p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-royal-ink">Active Kitchen KDS Stream</h3>
                <button type="button" onClick={() => setActiveTab('kds')} className="text-xs font-bold text-royal-orange hover:underline cursor-pointer">
                  Open Full KDS ({kdsOrders.length}) &rarr;
                </button>
              </div>
              {kdsOrders.length === 0 ? (
                <p className="text-xs text-royal-ink-muted py-3">No active KOT orders yet. Complete a sale above to stream to Kitchen KDS.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {kdsOrders.slice(0, 3).map((o) => (
                    <div key={o.id} className="rounded-xl border border-royal-border bg-royal-subtle/60 p-3.5 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <strong className="text-royal-ink">{o.kotNumber || o.kotId || o.id}</strong>
                        <span className="px-2 py-0.5 rounded bg-royal-orange-soft text-royal-orange font-bold">{o.status || 'PREPARING'}</span>
                      </div>
                      <div className="text-royal-ink-muted">
                        {(o.items || []).map((it) => `${it.name || 'Item'} ×${it.qty || 1}`).join(', ') || 'Counter Order'}
                      </div>
                      <div className="flex items-center justify-between pt-1 border-t border-royal-border font-bold">
                        <span>{o.paymentMethod || 'Cash'}</span>
                        <span className="tabular-nums">₹{getOrderTotal(o)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'ledger' && (() => {
          const validOrders = kdsOrders.filter((o) => !String(o.status || '').toLowerCase().includes('cancel') && !String(o.status || '').toLowerCase().includes('refund'));
          const grossSales = validOrders.reduce((s, o) => s + getOrderTotal(o), 0);
          const cashSales = validOrders.filter((o) => String(o.paymentMethod || 'Cash').toLowerCase() === 'cash').reduce((s, o) => s + getOrderTotal(o), 0);
          const onlineSales = validOrders.filter((o) => String(o.paymentMethod || '').toLowerCase() !== 'cash').reduce((s, o) => s + getOrderTotal(o), 0);
          const gstTotal = validOrders.reduce((s, o) => s + getOrderGst(o), 0);
          return (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-2xl bg-white border border-royal-border p-4">
                  <div className="text-[11px] font-bold uppercase text-royal-ink-muted">TOTAL GROSS SALES</div>
                  <div className="mt-2 text-2xl font-extrabold text-royal-ink tabular-nums">₹{grossSales.toLocaleString('en-IN')}</div>
                </div>
                <div className="rounded-2xl bg-white border border-royal-border p-4">
                  <div className="text-[11px] font-bold uppercase text-royal-ink-muted">CASH COLLECTION</div>
                  <div className="mt-2 text-2xl font-extrabold text-emerald-700 tabular-nums">₹{cashSales.toLocaleString('en-IN')}</div>
                </div>
                <div className="rounded-2xl bg-white border border-royal-border p-4">
                  <div className="text-[11px] font-bold uppercase text-royal-ink-muted">ONLINE UPI / CARD</div>
                  <div className="mt-2 text-2xl font-extrabold text-royal-orange tabular-nums">₹{onlineSales.toLocaleString('en-IN')}</div>
                </div>
                <div className="rounded-2xl bg-white border border-royal-border p-4">
                  <div className="text-[11px] font-bold uppercase text-royal-ink-muted">GST COLLECTED (5%)</div>
                  <div className="mt-2 text-2xl font-extrabold text-royal-ink tabular-nums">₹{gstTotal.toLocaleString('en-IN')}</div>
                </div>
              </div>
              <ResponsiveTable>
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead className="bg-royal-subtle uppercase text-royal-ink-muted">
                    <tr>
                      <th className="px-4 py-3">Product</th>
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3 text-right">Price</th>
                      <th className="px-4 py-3 text-right">Remaining Stock</th>
                    </tr>
                  </thead>
                  <tbody>
                    {products.map((p) => (
                      <tr key={p.id} className="border-t border-royal-border">
                        <td className="px-4 py-2.5 font-bold">{p.name}</td>
                        <td className="px-4 py-2.5">{p.category || 'Menu'}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">₹{p.price}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{p.stock ?? '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ResponsiveTable>
            </div>
          );
        })()}

        {activeTab === 'kds' && (
          <ResponsiveTable>
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="bg-royal-subtle text-xs uppercase text-royal-ink-muted">
                <tr>
                  <th className="px-4 py-3">Order ID</th>
                  <th className="px-4 py-3">KOT</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {kdsOrders.map((o) => (
                  <tr key={o.id} className="border-t border-royal-border">
                    <td className="px-4 py-3 font-mono text-xs">{o.id}</td>
                    <td className="px-4 py-3 font-bold">{o.kotNumber || o.kotId || '—'}</td>
                    <td className="px-4 py-3 text-right tabular-nums">₹{getOrderTotal(o)}</td>
                    <td className="px-4 py-3 font-semibold">{o.status}</td>
                    <td className="px-4 py-3 flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={() => void updateKdsStatus(o.id, 'Preparing')}>
                        Preparing
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => void updateKdsStatus(o.id, 'Ready')}>
                        Ready
                      </Button>
                      <Button size="sm" variant="primary" onClick={() => void updateKdsStatus(o.id, 'Completed')}>
                        Complete
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setReceiptOrder(o)}>
                        Print
                      </Button>
                      {String(o.status || '').toUpperCase() !== 'REFUNDED' && (
                        <Button size="sm" variant="outline" onClick={() => void refundOrder(o)}>
                          Cancel / Refund
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTable>
        )}

        {activeTab === 'inventory' && (
          <ResponsiveTable>
            <table className="w-full min-w-[540px] text-left text-sm">
              <thead className="bg-royal-subtle text-xs uppercase text-royal-ink-muted">
                <tr>
                  <th className="px-4 py-3">Item</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Stock</th>
                  <th className="px-4 py-3">Adjust (+/-)</th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p.id} className="border-t border-royal-border">
                    <td className="px-4 py-3 font-semibold">{p.name}</td>
                    <td className="px-4 py-3">{p.category || 'Menu'}</td>
                    <td className="px-4 py-3 tabular-nums">{p.stock ?? 0}</td>
                    <td className="px-4 py-3 flex items-center gap-2">
                      <input
                        type="number"
                        className="w-24 min-h-[36px] rounded-lg border border-royal-border px-2 text-sm"
                        placeholder="+/-"
                        value={stockDelta[p.id] || ''}
                        onChange={(e) => setStockDelta((prev) => ({ ...prev, [p.id]: e.target.value }))}
                      />
                      <Button size="sm" variant="outline" onClick={() => void adjustInventory(p.id)}>
                        Apply
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTable>
        )}
        {activeTab === 'combos' && (
          <div className="space-y-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const r = await royalFetch<{ ok?: boolean; error?: string }>('/api/fnb/combos', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ name: comboForm.name, comboPrice: Number(comboForm.comboPrice || 0), active: true, items: [] })
                });
                setPosMsg(r.ok && r.json?.ok ? 'Combo saved.' : (r.json?.error || 'Could not save combo.'));
                setComboForm({ name: '', comboPrice: '299' });
                await loadFnb();
              }}
              className="rounded-2xl bg-white border border-royal-border p-4 flex flex-wrap gap-3 items-end"
            >
              <div className="flex-1 min-w-[200px]">
                <label className="block text-xs font-bold text-royal-ink-muted mb-1">Combo Name</label>
                <input className="w-full min-h-[38px] rounded-xl border border-royal-border px-3 text-sm" value={comboForm.name} onChange={(e) => setComboForm({ ...comboForm, name: e.target.value })} placeholder="Family Popcorn + 2 Coke" required />
              </div>
              <div>
                <label className="block text-xs font-bold text-royal-ink-muted mb-1">Combo Price (₹)</label>
                <input type="number" className="w-32 min-h-[38px] rounded-xl border border-royal-border px-3 text-sm" value={comboForm.comboPrice} onChange={(e) => setComboForm({ ...comboForm, comboPrice: e.target.value })} required />
              </div>
              <Button type="submit" variant="primary" size="sm">Create Combo</Button>
            </form>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {combos.length === 0 ? (
                <div className="col-span-full rounded-2xl bg-white border border-royal-border p-6 text-center text-sm text-royal-ink-muted">No combos created yet.</div>
              ) : combos.map((c) => (
                <div key={c.id} className="rounded-2xl bg-white border border-royal-border p-4 flex justify-between items-center">
                  <span className="font-bold text-royal-ink">{c.name}</span>
                  <span className="font-extrabold text-royal-orange">₹{c.comboPrice || 0}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'history' && (
          <ResponsiveTable>
            <table className="w-full text-left text-xs">
              <thead className="bg-royal-surface-2 text-royal-ink-muted">
                <tr>
                  <th className="px-4 py-2.5">Order ID / KOT</th>
                  <th className="px-4 py-2.5">Mode</th>
                  <th className="px-4 py-2.5">Total</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Action</th>
                </tr>
              </thead>
              <tbody>
                {kdsOrders.length === 0 ? (
                  <tr><td colSpan={5} className="px-4 py-6 text-center text-royal-ink-muted">No F&amp;B orders recorded yet.</td></tr>
                ) : kdsOrders.map((o) => (
                  <tr key={o.id} className="border-t border-royal-border">
                    <td className="px-4 py-2.5 font-mono">{o.kotNumber || o.kotId || o.id}</td>
                    <td className="px-4 py-2.5">{o.paymentMethod || 'Cash'}</td>
                    <td className="px-4 py-2.5 font-bold">₹{getOrderTotal(o)}</td>
                    <td className="px-4 py-2.5">{o.status}</td>
                    <td className="px-4 py-2.5">
                      {o.status !== 'REFUNDED' && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            const r = await royalFetch<{ ok?: boolean; error?: string }>('/api/fnb/refund', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ orderId: o.id, refundAmount: getOrderTotal(o), reason: 'Counter refund' })
                            });
                            setPosMsg(r.ok && r.json?.ok ? `Order ${o.id} refunded.` : (r.json?.error || 'Refund failed.'));
                            await loadFnb();
                          }}
                        >
                          Refund
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTable>
        )}

        {activeTab === 'shift' && (
          <div className="rounded-2xl bg-white border border-royal-border p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl border border-royal-border space-y-3">
              <div className="text-xs font-bold text-royal-ink-muted uppercase">Open F&amp;B Shift</div>
              <input type="number" className="w-full min-h-[40px] rounded-xl border border-royal-border px-3 text-sm" value={fnbOpeningCash} onChange={(e) => setFnbOpeningCash(e.target.value)} placeholder="Opening Cash (₹)" />
              <Button
                variant="primary"
                size="sm"
                onClick={async () => {
                  const r = await royalFetch<{ ok?: boolean; shift?: { id?: string }; error?: string }>('/api/fnb/shift/open', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ counterName: 'F&B Counter #01', openingCash: Number(fnbOpeningCash || 0) })
                  });
                  if (r.ok && r.json?.shift?.id) setFnbShiftId(r.json.shift.id);
                  setPosMsg(r.ok && r.json?.ok ? 'F&B shift opened.' : (r.json?.error || 'Failed to open shift.'));
                }}
              >
                Open F&amp;B Shift
              </Button>
            </div>
            <div className="p-4 rounded-xl border border-royal-border space-y-3">
              <div className="text-xs font-bold text-royal-ink-muted uppercase">Close F&amp;B Shift</div>
              <input type="number" className="w-full min-h-[40px] rounded-xl border border-royal-border px-3 text-sm" value={fnbActualCash} onChange={(e) => setFnbActualCash(e.target.value)} placeholder="Actual Cash Counted (₹)" />
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  const r = await royalFetch<{ ok?: boolean; error?: string }>('/api/fnb/shift/close', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ shiftId: fnbShiftId, actualCash: Number(fnbActualCash || 0), managerApproval: true })
                  });
                  setPosMsg(r.ok && r.json?.ok ? 'F&B shift closed.' : (r.json?.error || 'Failed to close shift.'));
                }}
              >
                Close F&amp;B Shift
              </Button>
            </div>
          </div>
        )}
      </div>

      <div className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-royal-border px-4 py-2.5 flex items-center gap-3 shadow-2xl">
        <Button variant="primary" size="sm" className="flex-1" onClick={() => setMobileCartOpen(true)}>
          Cart / Bill ({totalQty} · ₹{calcSummary.grandTotal})
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="flex-1"
          onClick={() => {
            setActiveTab('kds');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        >
          Kitchen KDS ({kdsOrders.length})
        </Button>
      </div>

      <Modal open={mobileCartOpen} onClose={() => setMobileCartOpen(false)} title="POS Bill">
        {cart.length === 0 ? (
          <p className="text-sm text-royal-ink-muted">Select items to start billing.</p>
        ) : (
          <div className="space-y-3 text-sm">
            {cart.map((c) => (
              <div key={c.product.id} className="flex justify-between">
                <span>
                  {c.product.name} × {c.qty}
                </span>
                <span className="font-bold tabular-nums">₹{c.product.price * c.qty}</span>
              </div>
            ))}
            <div className="pt-3 border-t border-royal-border space-y-1">
              <div className="flex justify-between text-royal-ink-muted">
                <span>Subtotal</span>
                <span className="tabular-nums">₹{calcSummary.subtotal}</span>
              </div>
              <div className="flex justify-between text-royal-ink-muted">
                <span>GST (5%)</span>
                <span className="tabular-nums">₹{calcSummary.gstAmount}</span>
              </div>
              <div className="flex justify-between text-base font-extrabold">
                <span>Payable</span>
                <span className="tabular-nums">₹{calcSummary.grandTotal}</span>
              </div>
            </div>
            <Button variant="primary" size="lg" className="w-full" onClick={() => void checkoutCounter()}>
              Complete Sale &amp; Print KOT
            </Button>
          </div>
        )}
      </Modal>

      <Modal open={addModalOpen} onClose={() => setAddModalOpen(false)} title="Add F&B Product">
        <form onSubmit={createProduct} className="space-y-4">
          <input
            className={fieldClass}
            placeholder="Item Name (e.g. Caramel Popcorn)"
            value={newProduct.name}
            onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })}
            required
          />
          <input
            className={fieldClass}
            placeholder="Category (e.g. Popcorn, Combos, Beverages)"
            value={newProduct.category}
            onChange={(e) => setNewProduct({ ...newProduct, category: e.target.value })}
          />
          <input
            className={fieldClass}
            type="number"
            min="1"
            placeholder="Price (INR)"
            value={newProduct.price}
            onChange={(e) => setNewProduct({ ...newProduct, price: e.target.value })}
            required
          />
          <Button type="submit" variant="primary" className="w-full">
            Save &amp; Sync Product
          </Button>
        </form>
      </Modal>

      <Modal open={Boolean(receiptOrder)} onClose={() => setReceiptOrder(null)} title="80mm Thermal F&B Receipt / KOT">
        {receiptOrder && (
          <div className="space-y-3 font-mono text-xs">
            <div className="text-center border-b border-dashed border-royal-border pb-2">
              <div className="font-bold text-sm">{String(session.user?.companyName || '') || 'Cinema Concessions'}</div>
              <div>Concessions POS &middot; KOT {receiptOrder.kotNumber || receiptOrder.id}</div>
            </div>
            <div className="space-y-1">
              <div><strong>Order:</strong> {receiptOrder.id}</div>
              <div><strong>Payment:</strong> {receiptOrder.paymentMethod || paymentMethod}</div>
              {Array.isArray(receiptOrder.items) && receiptOrder.items.map((it, idx) => (
                <div key={idx} className="flex justify-between">
                  <span>{it.name} &times; {it.qty}</span>
                  <span>₹{Number(it.lineTotal ?? ((it.unitPrice ?? it.price ?? 0) * (it.qty || 1)))}</span>
                </div>
              ))}
              {getOrderGst(receiptOrder) > 0 && (
                <div className="flex justify-between text-royal-ink-muted">
                  <span>GST</span>
                  <span>₹{getOrderGst(receiptOrder)}</span>
                </div>
              )}
              <div className="text-sm font-bold pt-1 border-t border-dashed border-royal-border flex justify-between">
                <span>TOTAL</span>
                <span>₹{getOrderTotal(receiptOrder)}</span>
              </div>
            </div>
            <div className="text-center text-[10px] text-royal-ink-muted border-t border-dashed border-royal-border pt-2">
              Powered by Arteyssa IT Solutions
            </div>
            <div className="flex justify-end gap-2 pt-2 print:hidden">
              <Button variant="outline" size="sm" onClick={() => setReceiptOrder(null)}>Close</Button>
              <Button variant="primary" size="sm" onClick={() => window.print()}>Print 80mm KOT</Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );

  if (embedded) {
    return <div className="p-4 sm:p-6">{innerContent}</div>;
  }

  return (
    <SidebarShell
      title="FOOD POS & KDS"
      subtitle={`CONCESSIONS · ${session.role || 'STAFF'}`}
      items={SIDEBAR_ITEMS}
      activeId={activeTab}
      onSelect={setActiveTab}
      footer={
        <Button href="/erp" variant="outline" size="sm" className="w-full">
          Return to Command Center
        </Button>
      }
    >
      {innerContent}
    </SidebarShell>
  );
};

export default FoodPOSPage;
