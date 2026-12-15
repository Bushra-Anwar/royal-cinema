import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { royalFetch } from '../../api/royalApiClient';
import { Button, Container, Modal, Navbar } from '../../components/ui';

const Product3DViewer = lazy(() =>
  import('./Product3DViewer').then(m => ({ default: m.Product3DViewer }))
);

interface FoodProduct {
  id: string;
  name: string;
  category?: string;
  description?: string;
  price: number;
  stock?: number;
  badge?: string;
  image?: string;
}

interface CartItem {
  product: FoodProduct;
  qty: number;
}

interface SeatContext {
  verified: boolean;
  cinemaName?: string;
  branchId?: string;
  branchName?: string;
  screenName?: string;
  seatLabel?: string;
  bookingId?: string;
}

const FALLBACK_PRODUCTS: FoodProduct[] = [
  {
    id: 'combo-1',
    name: 'Blockbuster Combo 1',
    category: 'Combos',
    description: 'Jumbo Butter Popcorn + 600ml Chilled Cola delivered directly to your seat.',
    price: 380,
    stock: 48,
    badge: 'SAVE ₹60 • MOVIE COMBO'
  },
  {
    id: 'popcorn-cheese',
    name: 'Cheese Burst Popcorn XL',
    category: 'Popcorn',
    description: 'Freshly popped gourmet kernels coated with aged cheddar dust.',
    price: 240,
    stock: 60,
    badge: 'BESTSELLER'
  },
  {
    id: 'nachos-salsa',
    name: 'Loaded Jalapeno Nachos',
    category: 'Nachos',
    description: 'Crisp corn tortilla chips with warm cheese dip and house salsa.',
    price: 220,
    stock: 35,
    badge: 'CHEF SPECIAL'
  }
];

const NAV_ITEMS = [
  { label: 'Tickets', href: '/booking' },
  { label: 'Client Portal', href: '/portal' },
  { label: 'Legal', href: '/legal-centre' }
];

export const FoodMenuPage: React.FC = () => {
  const [products, setProducts] = useState<FoodProduct[]>(FALLBACK_PRODUCTS);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [activeProduct, setActiveProduct] = useState<FoodProduct>(FALLBACK_PRODUCTS[0]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [seatCtx, setSeatCtx] = useState<SeatContext>({ verified: false });
  const [seatInput, setSeatInput] = useState({ bookingId: '', mobile: '', branchId: '', screen: '', seat: '' });
  const [seatStatus, setSeatStatus] = useState<string>('');
  const [cartOpen, setCartOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [orderLookupId, setOrderLookupId] = useState('');
  const [orderStatusMsg, setOrderStatusMsg] = useState('');
  const [checkoutMsg, setCheckoutMsg] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const branchId = params.get('branchId') || '';
    const token = params.get('token') || params.get('qr') || '';

    const pubUrl = branchId
      ? `/api/food-products/public?branchId=${encodeURIComponent(branchId)}`
      : '/api/food-products/public';

    royalFetch<{ ok?: boolean; products?: FoodProduct[] }>(pubUrl)
      .then((res) => {
        if (res.ok && Array.isArray(res.json?.products) && res.json!.products.length > 0) {
          setProducts(res.json!.products);
          setActiveProduct(res.json!.products[0]);
        }
      })
      .catch(() => {});

    if (token) {
      royalFetch<{ ok?: boolean; seat?: SeatContext }>(
        `/api/qr-seats/resolve?token=${encodeURIComponent(token)}`
      )
        .then((res) => {
          if (res.ok && res.json?.seat) {
            setSeatCtx({ ...res.json.seat, verified: true });
          }
        })
        .catch(() => {});
    }
  }, []);

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    products.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set);
  }, [products]);

  const filteredProducts = useMemo(() => {
    if (selectedCategory === 'All') return products;
    return products.filter((p) => p.category === selectedCategory);
  }, [products, selectedCategory]);

  const addToCart = (product: FoodProduct) => {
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

  const updateQty = (id: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) => (i.product.id === id ? { ...i, qty: i.qty + delta } : i))
        .filter((i) => i.qty > 0)
    );
  };

  const cartCount = useMemo(() => cart.reduce((acc, i) => acc + i.qty, 0), [cart]);
  const subtotal = useMemo(() => cart.reduce((acc, i) => acc + i.product.price * i.qty, 0), [cart]);
  const gstAmount = useMemo(() => Math.round(subtotal * 0.05 * 100) / 100, [subtotal]);
  const totalPayable = useMemo(() => Math.round((subtotal + gstAmount) * 100) / 100, [subtotal, gstAmount]);

  const verifySeatManual = async (e: React.FormEvent) => {
    e.preventDefault();
    setSeatStatus('Verifying seat...');
    const res = await royalFetch<{ ok?: boolean; message?: string; booking?: SeatContext }>(
      '/api/qr-seats/verify-manual',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(seatInput)
      }
    );
    if (res.ok && res.json?.ok) {
      setSeatCtx({
        verified: true,
        bookingId: seatInput.bookingId || res.json.booking?.bookingId,
        branchName: res.json.booking?.branchName || seatInput.branchId || 'Verified Cinema',
        screenName: res.json.booking?.screenName || seatInput.screen || 'Screen 1',
        seatLabel: res.json.booking?.seatLabel || seatInput.seat || 'Verified Seat'
      });
      setSeatStatus('Seat verified for delivery.');
    } else {
      setSeatStatus(res.json?.message || 'Could not verify seat or booking.');
    }
  };

  const placeSeatOrder = async () => {
    if (cart.length === 0) return;
    setCheckoutMsg('Creating Seat Delivery order...');
    const res = await royalFetch<{ ok?: boolean; orderId?: string; kotNumber?: string; message?: string }>(
      '/api/qr-food-orders/checkout',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: cart.map((c) => ({ productId: c.product.id, name: c.product.name, qty: c.qty, price: c.product.price })),
          seatContext: seatCtx,
          subtotal,
          gstAmount,
          totalPayable
        })
      }
    );
    if (res.ok && res.json?.ok) {
      setCheckoutMsg(
        `Order ${res.json.orderId || ''} placed! ${res.json.kotNumber ? `KOT: ${res.json.kotNumber}` : ''}`
      );
      if (res.json.orderId) setOrderLookupId(res.json.orderId);
      setCart([]);
    } else {
      setCheckoutMsg(res.json?.message || 'Order checkout requires verified seat or active session.');
    }
  };

  const checkOrderStatus = async () => {
    if (!orderLookupId.trim()) return;
    const res = await royalFetch<{ ok?: boolean; status?: string; kotNumber?: string; message?: string }>(
      `/api/qr-food-orders/status?orderId=${encodeURIComponent(orderLookupId.trim())}`
    );
    setOrderStatusMsg(
      res.ok && res.json?.ok
        ? `Status: ${res.json.status || 'Confirmed'} ${res.json.kotNumber ? `· KOT ${res.json.kotNumber}` : ''}`
        : res.json?.message || 'Order not found.'
    );
  };

  const renderInteractiveStage = useCallback(
    (canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      let frameId = 0;
      let angle = 0;

      const draw = () => {
        const w = canvas.width;
        const h = canvas.height;
        ctx.clearRect(0, 0, w, h);

        const grad = ctx.createRadialGradient(w * 0.5, h * 0.48, w * 0.05, w * 0.5, h * 0.5, w * 0.55);
        grad.addColorStop(0, 'rgba(234, 88, 12, 0.22)');
        grad.addColorStop(1, 'rgba(24, 20, 18, 0.04)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        angle += 0.015;
        const cx = w * 0.5 + Math.sin(angle) * (w * 0.025);
        const cy = h * 0.5 + Math.cos(angle * 0.8) * (h * 0.02);
        const r = Math.min(w, h) * 0.24;

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(Math.sin(angle * 0.6) * 0.08);
        ctx.fillStyle = '#EA580C';
        ctx.beginPath();
        ctx.roundRect(-r * 0.72, -r * 0.75, r * 1.44, r * 1.55, r * 0.16);
        ctx.fill();

        ctx.fillStyle = '#FFF7ED';
        for (let i = -2; i <= 2; i += 2) {
          ctx.fillRect(i * r * 0.22 - r * 0.08, -r * 0.68, r * 0.16, r * 1.4);
        }

        ctx.fillStyle = '#F59E0B';
        for (let k = 0; k < 7; k++) {
          const kx = ((k - 3) * r) / 3.4;
          const ky = -r * 0.82 - (k % 2) * (r * 0.14);
          ctx.beginPath();
          ctx.arc(kx, ky, r * 0.22, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        frameId = requestAnimationFrame(draw);
      };
      draw();
      return () => cancelAnimationFrame(frameId);
    },
    [activeProduct.id]
  );

  const fieldClass =
    'w-full min-h-[44px] rounded-xl border border-royal-border-strong bg-white px-4 py-2.5 text-sm text-royal-ink placeholder:text-royal-ink-muted focus:outline-2 focus:outline-royal-orange';

  return (
    <div className="min-h-dvh flex flex-col bg-royal-cream text-royal-ink">
      <Navbar
        brandTitle="ROYAL CONCESSIONS"
        brandHref="/food-menu"
        items={NAV_ITEMS}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => setOrdersOpen(true)}>
              My Orders
            </Button>
            <Button variant="primary" size="sm" onClick={() => setCartOpen(true)}>
              Seat Cart ({cartCount})
            </Button>
          </>
        }
      />

      <main className="flex-1 min-w-0 py-8 md:py-14">
        <Container>
          <div className="flex items-center gap-2 overflow-x-auto pb-2 mb-8">
            {categories.map((cat) => (
              <Button
                key={cat}
                size="sm"
                className="shrink-0"
                variant={selectedCategory === cat ? 'primary' : 'outline'}
                onClick={() => setSelectedCategory(cat)}
              >
                {cat}
              </Button>
            ))}
          </div>

          <section className="grid grid-cols-1 lg:grid-cols-2 items-center gap-8 lg:gap-12 rounded-2xl bg-white border border-royal-border p-5 sm:p-8 shadow-xs mb-10">
            <div className="order-first lg:order-last w-full">
              <Suspense
                fallback={
                  <div className="relative w-full aspect-square sm:aspect-[4/3] lg:aspect-[16/10] max-h-[550px] rounded-2xl bg-royal-cream-warm border border-royal-border animate-pulse flex items-center justify-center text-xs font-semibold text-royal-ink-muted">
                    Loading 3D Food Showcase...
                  </div>
                }
              >
                <Product3DViewer
                  onCanvasReady={renderInteractiveStage}
                  posterUrl={activeProduct.image}
                  alt={activeProduct.name}
                  badgeText={`360° 3D · ${activeProduct.name}`}
                />
              </Suspense>
            </div>

            <div className="flex flex-col items-start gap-4">
              {activeProduct.badge && (
                <span className="inline-flex items-center rounded-full bg-royal-orange-soft border border-royal-orange-border px-3 py-1 text-xs font-bold text-royal-orange">
                  {activeProduct.badge}
                </span>
              )}
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-royal-ink leading-tight">
                {activeProduct.name}
              </h1>
              <p className="text-sm text-royal-ink-muted max-w-xl leading-relaxed">
                {activeProduct.description || 'Freshly prepared and delivered directly to your cinema seat.'}
              </p>
              <div className="flex items-baseline gap-3">
                <span className="text-2xl sm:text-3xl font-extrabold text-royal-ink tabular-nums">
                  ₹{activeProduct.price}
                </span>
                {typeof activeProduct.stock === 'number' && (
                  <span className="text-xs font-semibold text-royal-ink-muted">{activeProduct.stock} in stock</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3 w-full pt-2">
                <Button variant="primary" size="lg" fullWidthMobile onClick={() => addToCart(activeProduct)}>
                  Add to Seat Order
                </Button>
                <Button variant="outline" size="lg" fullWidthMobile onClick={() => setCartOpen(true)}>
                  View Cart ({cartCount})
                </Button>
              </div>
            </div>
          </section>

          <section className="mb-12">
            <h2 className="text-lg sm:text-xl font-bold text-royal-ink mb-5">Cinema Menu</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredProducts.map((item) => (
                <article
                  key={item.id}
                  className="h-full flex flex-col justify-between rounded-2xl bg-white border border-royal-border p-5 shadow-xs"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-base font-bold text-royal-ink">{item.name}</h3>
                      <span className="text-base font-extrabold text-royal-orange whitespace-nowrap tabular-nums">
                        ₹{item.price}
                      </span>
                    </div>
                    {item.category && (
                      <span className="inline-block mt-1 text-xs font-semibold uppercase tracking-wider text-royal-ink-muted">
                        {item.category}
                      </span>
                    )}
                    <p className="mt-2 text-sm text-royal-ink-muted leading-relaxed">{item.description}</p>
                  </div>
                  <div className="mt-5 pt-4 border-t border-royal-border flex flex-wrap gap-2.5">
                    <Button variant="outline" size="sm" onClick={() => setActiveProduct(item)}>
                      Preview 3D
                    </Button>
                    <Button variant="primary" size="sm" onClick={() => addToCart(item)}>
                      Add +
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section className="rounded-2xl bg-white border border-royal-border p-5 sm:p-7 shadow-xs">
            <h2 className="text-lg sm:text-xl font-bold text-royal-ink">Seat Delivery Verification</h2>
            <p className="mt-1 text-sm text-royal-ink-muted">
              {seatCtx.verified
                ? `Verified: ${seatCtx.branchName || 'Cinema'} · ${seatCtx.screenName || 'Screen'} · ${seatCtx.seatLabel || 'Seat'}`
                : 'Enter your Booking ID or Mobile & Seat details to verify seat delivery.'}
            </p>
            <form onSubmit={verifySeatManual} className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                className={fieldClass}
                value={seatInput.bookingId}
                onChange={(e) => setSeatInput({ ...seatInput, bookingId: e.target.value })}
                placeholder="Booking ID (e.g. RC...)"
              />
              <input
                className={fieldClass}
                value={seatInput.mobile}
                onChange={(e) => setSeatInput({ ...seatInput, mobile: e.target.value })}
                placeholder="Registered Mobile"
              />
              <input
                className={fieldClass}
                value={seatInput.seat}
                onChange={(e) => setSeatInput({ ...seatInput, seat: e.target.value })}
                placeholder="Seat (e.g. A4)"
              />
              <Button type="submit" variant="secondary" fullWidthMobile>
                Auto-Fill &amp; Verify
              </Button>
            </form>
            {seatStatus && <p className="mt-2.5 text-sm font-medium text-royal-orange">{seatStatus}</p>}
          </section>
        </Container>
      </main>

      <Modal open={cartOpen} onClose={() => setCartOpen(false)} title="Seat Delivery Cart">
        {cart.length === 0 ? (
          <p className="text-sm text-royal-ink-muted">Your seat cart is empty.</p>
        ) : (
          <div className="space-y-4">
            {cart.map(({ product, qty }) => (
              <div
                key={product.id}
                className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-royal-border"
              >
                <div>
                  <div className="font-bold text-sm text-royal-ink">{product.name}</div>
                  <div className="text-xs text-royal-ink-muted">₹{product.price} each</div>
                </div>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => updateQty(product.id, -1)}>
                    -
                  </Button>
                  <span className="min-w-[24px] text-center font-bold text-sm">{qty}</span>
                  <Button size="sm" variant="outline" onClick={() => updateQty(product.id, 1)}>
                    +
                  </Button>
                </div>
              </div>
            ))}
            <div className="space-y-1 text-sm">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span className="tabular-nums">₹{subtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-royal-ink-muted">
                <span>GST (5%)</span>
                <span className="tabular-nums">₹{gstAmount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-base font-extrabold pt-2 border-t border-royal-border">
                <span>Total Payable</span>
                <span className="tabular-nums">₹{totalPayable.toFixed(2)}</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-3 pt-2">
              <Button variant="primary" fullWidthMobile onClick={placeSeatOrder}>
                Place Seat Order
              </Button>
              <Button variant="outline" fullWidthMobile onClick={() => setCartOpen(false)}>
                Close
              </Button>
            </div>
          </div>
        )}
        {checkoutMsg && <p className="mt-3 text-sm font-semibold text-royal-orange">{checkoutMsg}</p>}
      </Modal>

      <Modal open={ordersOpen} onClose={() => setOrdersOpen(false)} title="My Food Orders">
        <div className="flex flex-wrap gap-3">
          <input
            className={`${fieldClass} flex-1 min-w-[180px]`}
            value={orderLookupId}
            onChange={(e) => setOrderLookupId(e.target.value)}
            placeholder="Enter Order ID"
          />
          <Button variant="primary" fullWidthMobile onClick={checkOrderStatus}>
            Track Order
          </Button>
        </div>
        {orderStatusMsg && <p className="mt-3 text-sm font-medium text-royal-ink">{orderStatusMsg}</p>}
      </Modal>
    </div>
  );
};

export default FoodMenuPage;
