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
}

interface KdsOrder {
  id: string;
  kotNumber?: string;
  status: string;
  total?: number;
  gstAmount?: number;
  paymentMethod?: string;
  items?: Array<{ name?: string; qty?: number; price?: number }>;
  createdAt?: string;
}

interface CalcSummary {
  subtotal: number;
  gstAmount: number;
  grandTotal: number;
}

const SIDEBAR_ITEMS: SidebarItem[] = [
  { id: 'pos', label: 'Counter POS' },
  { id: 'kds', label: 'Kitchen KDS' },
  { id: 'inventory', label: 'Stock & Inventory' },
  { id: 'combos', label: 'Combos & Offers' },
  { id: 'history', label: 'Order History & Refunds' },
  { id: 'shift', label: 'Shift Closing' }
];

export const FoodPOSPage: React.FC = () => {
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
        items: cart.map((c) => ({ productId: c.product.id, name: c.product.name, qty: c.qty, price: c.product.price }))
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
    const itemsPayload = cart.map((c) => ({ productId: c.product.id, name: c.product.name, qty: c.qty, price: c.product.price }));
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
      <div className="max-w-7xl mx-auto space-y-6 pb-24 md:pb-6 min-w-0">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            {Boolean(brandLabel.companyName || session.user?.companyName) && (
              <div className="text-xs font-extrabold uppercase tracking-wider text-royal-orange mb-0.5">
                {brandLabel.companyName || String(session.user?.companyName || '')}
                {brandLabel.branchName ? ` — ${brandLabel.branchName}` : ''}
              </div>
            )}
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-royal-ink">
              {activeTab === 'kds'
                ? 'Kitchen Display System (KDS)'
                : activeTab === 'inventory'
                ? 'F&B Stock & Inventory'
                : 'Food & Beverage POS'}
            </h1>
            <p className="text-sm text-royal-ink-muted">Live menu sync, GST billing, thermal KOT printing, and refunds.</p>
          </div>
          <Button variant="primary" size="sm" onClick={() => setAddModalOpen(true)}>
            + Add Product
          </Button>
        </header>

        {posMsg && (
          <div role="status" className="rounded-xl bg-royal-orange-soft border border-royal-orange-border px-4 py-3 text-sm font-semibold text-royal-orange">
            {posMsg}
          </div>
        )}

        {activeTab === 'pos' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white border border-royal-border p-3.5">
              <div className="flex flex-wrap gap-1.5">
                {['ALL', ...Array.from(new Set(products.map((p) => p.category || 'Menu')))].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                      categoryFilter === cat
                        ? 'bg-royal-orange text-white border-royal-orange'
                        : 'bg-white text-royal-ink border-royal-border hover:border-royal-orange'
                    }`}
                  >
                    {cat === 'ALL' ? `All Items (${products.length})` : cat}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search food or beverage..."
                className="min-h-[36px] rounded-lg border border-royal-border-strong bg-white px-3 text-xs text-royal-ink"
              />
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
                    .map((p) => (
                      <article
                        key={p.id}
                        className="h-full flex flex-col justify-between rounded-2xl bg-white border border-royal-border p-4 shadow-xs"
                      >
                        <div>
                          <span className="inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-royal-surface-2 text-royal-ink-muted mb-2">
                            {p.category || 'Menu'}
                          </span>
                          <h3 className="font-bold text-base text-royal-ink">{p.name}</h3>
                          <div className="text-xs text-royal-ink-muted mt-1">
                            {typeof p.stock === 'number' ? `Stock: ${p.stock} units` : 'In Stock'}
                          </div>
                        </div>
                        <div className="mt-4 flex items-center justify-between gap-2 pt-3 border-t border-royal-border">
                          <span className="font-extrabold text-royal-orange tabular-nums">₹{p.price}</span>
                          <Button size="sm" variant="primary" onClick={() => addItem(p)}>
                            + Add
                          </Button>
                        </div>
                      </article>
                    ))
                )}
              </section>

            <aside className="lg:col-span-4 rounded-2xl bg-white border border-royal-border p-5 space-y-4">
              <h2 className="text-lg sm:text-xl font-bold text-royal-ink">POS Bill</h2>
              {cart.length === 0 ? (
                <p className="text-sm text-royal-ink-muted">Select items to start billing.</p>
              ) : (
                <div className="space-y-2 text-sm">
                  {cart.map((c) => (
                    <div key={c.product.id} className="flex justify-between">
                      <span>
                        {c.product.name} × {c.qty}
                      </span>
                      <span className="font-bold tabular-nums">₹{c.product.price * c.qty}</span>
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
          </div>
        )}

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
                    <td className="px-4 py-3 font-bold">{o.kotNumber || '—'}</td>
                    <td className="px-4 py-3 text-right tabular-nums">₹{o.total ?? 0}</td>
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
                    <td className="px-4 py-2.5 font-mono">{o.kotNumber || o.id}</td>
                    <td className="px-4 py-2.5">{o.paymentMethod || 'Cash'}</td>
                    <td className="px-4 py-2.5 font-bold">₹{o.total ?? 0}</td>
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
                              body: JSON.stringify({ orderId: o.id, refundAmount: Number(o.total || 0), reason: 'Counter refund' })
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
                  <span>₹{(it.price || 0) * (it.qty || 1)}</span>
                </div>
              ))}
              {typeof receiptOrder.gstAmount === 'number' && (
                <div className="flex justify-between text-royal-ink-muted">
                  <span>GST</span>
                  <span>₹{receiptOrder.gstAmount}</span>
                </div>
              )}
              <div className="text-sm font-bold pt-1 border-t border-dashed border-royal-border flex justify-between">
                <span>TOTAL</span>
                <span>₹{receiptOrder.total ?? 0}</span>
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
    </SidebarShell>
  );
};

export default FoodPOSPage;
