import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { royalFetch } from '../../api/royalApiClient';
import { Button, Modal, ResponsiveTable, SidebarShell, SidebarItem } from '../../components/ui';

interface FnbProduct {
  id: string;
  name: string;
  category?: string;
  price: number;
}

interface KdsOrder {
  id: string;
  kotNumber?: string;
  status: string;
  total?: number;
}

const SIDEBAR_ITEMS: SidebarItem[] = [
  { id: 'pos', label: 'Counter POS' },
  { id: 'kds', label: 'Kitchen KDS' }
];

export const FoodPOSPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<string>('pos');
  const [products, setProducts] = useState<FnbProduct[]>([]);
  const [kdsOrders, setKdsOrders] = useState<KdsOrder[]>([]);
  const [cart, setCart] = useState<Array<{ product: FnbProduct; qty: number }>>([]);
  const [posMsg, setPosMsg] = useState<string>('');
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [newProduct, setNewProduct] = useState({ name: '', category: 'Combos', price: '180' });

  const loadFnb = useCallback(async () => {
    const res = await royalFetch<{ ok?: boolean; products?: FnbProduct[]; orders?: KdsOrder[] }>('/api/fnb/bootstrap');
    if (res.ok && res.json) {
      if (Array.isArray(res.json.products)) setProducts(res.json.products);
      if (Array.isArray(res.json.orders)) setKdsOrders(res.json.orders);
    }
  }, []);

  useEffect(() => {
    loadFnb().catch(() => {});
  }, [loadFnb]);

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

  const subtotal = useMemo(() => cart.reduce((acc, i) => acc + i.product.price * i.qty, 0), [cart]);
  const totalQty = useMemo(() => cart.reduce((acc, i) => acc + i.qty, 0), [cart]);

  const checkoutCounter = async () => {
    if (cart.length === 0) return;
    const res = await royalFetch<{ ok?: boolean; orderId?: string; message?: string }>('/api/fnb/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: cart.map((c) => ({ productId: c.product.id, name: c.product.name, qty: c.qty, price: c.product.price })),
        paymentMethod: 'Cash'
      })
    });
    setPosMsg(res.json?.message || (res.ok ? `Order ${res.json?.orderId || ''} billed & sent to KDS.` : 'Checkout failed.'));
    if (res.ok) {
      setCart([]);
      loadFnb().catch(() => {});
    }
  };

  const updateKdsStatus = async (orderId: string, status: string) => {
    await royalFetch('/api/fnb/kds-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId, status })
    });
    loadFnb().catch(() => {});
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
    loadFnb().catch(() => {});
  };

  const fieldClass =
    'w-full min-h-[44px] rounded-xl border border-royal-border-strong bg-white px-4 py-2.5 text-sm';

  return (
    <SidebarShell
      title="FOOD POS & KDS"
      subtitle="CONCESSIONS"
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
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-royal-ink">
              {activeTab === 'kds' ? 'Kitchen Display System (KDS)' : 'Food & Beverage POS'}
            </h1>
            <p className="text-sm text-royal-ink-muted">Live menu sync, GST billing, and kitchen order tracking.</p>
          </div>
          <Button variant="primary" size="sm" onClick={() => setAddModalOpen(true)}>
            + Add Product
          </Button>
        </header>

        {posMsg && (
          <div className="rounded-xl bg-royal-orange-soft border border-royal-orange-border px-4 py-3 text-sm font-semibold text-royal-orange">
            {posMsg}
          </div>
        )}

        {activeTab === 'pos' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {products.map((p) => (
                <article
                  key={p.id}
                  className="h-full flex flex-col justify-between rounded-2xl bg-white border border-royal-border p-4"
                >
                  <div>
                    <h3 className="font-bold text-base text-royal-ink">{p.name}</h3>
                    <span className="text-xs text-royal-ink-muted">{p.category || 'Menu'}</span>
                  </div>
                  <div className="mt-4 flex items-center justify-between gap-2">
                    <span className="font-extrabold text-royal-orange tabular-nums">₹{p.price}</span>
                    <Button size="sm" variant="primary" onClick={() => addItem(p)}>
                      Add
                    </Button>
                  </div>
                </article>
              ))}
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
              <div className="pt-3 border-t border-royal-border flex justify-between text-base font-extrabold">
                <span>Subtotal</span>
                <span className="tabular-nums">₹{subtotal}</span>
              </div>
              <Button variant="primary" size="lg" className="w-full" disabled={cart.length === 0} onClick={checkoutCounter}>
                Complete Sale &amp; Print KOT
              </Button>
            </aside>
          </div>
        )}

        {activeTab === 'kds' && (
          <ResponsiveTable>
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead className="bg-royal-subtle text-xs uppercase text-royal-ink-muted">
                <tr>
                  <th className="px-4 py-3">Order ID</th>
                  <th className="px-4 py-3">KOT</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Update</th>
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
                      <Button size="sm" variant="outline" onClick={() => updateKdsStatus(o.id, 'Preparing')}>
                        Preparing
                      </Button>
                      <Button size="sm" variant="primary" onClick={() => updateKdsStatus(o.id, 'Ready')}>
                        Ready
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTable>
        )}
      </div>

      <div className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-royal-border px-4 py-2.5 flex items-center gap-3 shadow-2xl">
        <Button variant="primary" size="sm" className="flex-1" onClick={() => setMobileCartOpen(true)}>
          Cart / Bill ({totalQty} · ₹{subtotal})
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
            <div className="pt-3 border-t border-royal-border flex justify-between text-base font-extrabold">
              <span>Subtotal</span>
              <span className="tabular-nums">₹{subtotal}</span>
            </div>
            <div className="flex flex-wrap gap-3 pt-2">
              <Button
                variant="primary"
                fullWidthMobile
                onClick={() => {
                  setMobileCartOpen(false);
                  checkoutCounter();
                }}
              >
                Complete Sale &amp; Print KOT
              </Button>
              <Button variant="outline" fullWidthMobile onClick={() => setMobileCartOpen(false)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={addModalOpen} onClose={() => setAddModalOpen(false)} title="Add Food POS Product">
        <form onSubmit={createProduct} className="grid grid-cols-1 gap-3.5">
          <input
            className={fieldClass}
            value={newProduct.name}
            onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })}
            placeholder="Product Name"
            required
          />
          <input
            className={fieldClass}
            value={newProduct.category}
            onChange={(e) => setNewProduct({ ...newProduct, category: e.target.value })}
            placeholder="Category"
            required
          />
          <input
            className={fieldClass}
            type="number"
            value={newProduct.price}
            onChange={(e) => setNewProduct({ ...newProduct, price: e.target.value })}
            placeholder="Selling Price (INR)"
            required
          />
          <div className="flex flex-wrap gap-3 pt-2">
            <Button type="submit" variant="primary" fullWidthMobile>
              Save Product
            </Button>
            <Button variant="outline" fullWidthMobile onClick={() => setAddModalOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      </Modal>
    </SidebarShell>
  );
};

export default FoodPOSPage;
