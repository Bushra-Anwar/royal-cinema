import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { royalFetch } from '../../api/royalApiClient';
import { Button, Modal } from '../../components/ui';
import './food-menu.css';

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
    badge: 'SAVE ₹60 • MOVIE COMBO',
    image: 'https://images.unsplash.com/photo-1585647347483-22b66260dfff?auto=format&fit=crop&w=600&q=80'
  },
  {
    id: 'popcorn-cheese',
    name: 'Cheese Burst Popcorn XL',
    category: 'Popcorn',
    description: 'Freshly popped gourmet kernels coated with aged cheddar dust.',
    price: 240,
    stock: 60,
    badge: 'BESTSELLER',
    image: 'https://images.unsplash.com/photo-1578849278619-e73505e9610f?auto=format&fit=crop&w=600&q=80'
  },
  {
    id: 'nachos-salsa',
    name: 'Loaded Jalapeno Nachos',
    category: 'Nachos',
    description: 'Crisp corn tortilla chips with warm cheese dip and house salsa.',
    price: 220,
    stock: 35,
    badge: 'CHEF SPECIAL',
    image: 'https://images.unsplash.com/photo-1513456852971-30c0b8199d4d?auto=format&fit=crop&w=600&q=80'
  }
];

const CATEGORY_TABS = [
  { id: 'All', label: 'All' },
  { id: 'Combos', label: 'Combos' },
  { id: 'Popcorn', label: 'Popcorn' },
  { id: 'Nachos', label: 'Nachos' },
  { id: 'Puffs', label: 'Puffs & Sweet' },
  { id: 'Drinks', label: 'Drinks' },
  { id: 'Offers', label: 'Offers' }
];

const resolveFoodImage = (p: FoodProduct): string => {
  if (p.image) return p.image;
  const text = `${p.name || ''} ${p.category || ''}`.toLowerCase();
  if (text.includes('coffee')) return 'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=600&q=80';
  if (text.includes('coke') || text.includes('cola') || text.includes('drink') || text.includes('beverage')) return '/assets/food-cans/coca-cola-can.png';
  if (text.includes('samosa') || text.includes('puff')) return '/assets/food-floats/samosa.png';
  if (text.includes('nacho')) return 'https://images.unsplash.com/photo-1513456852971-30c0b8199d4d?auto=format&fit=crop&w=600&q=80';
  if (text.includes('popcorn')) return 'https://images.unsplash.com/photo-1585647347483-22b66260dfff?auto=format&fit=crop&w=600&q=80';
  return 'https://images.unsplash.com/photo-1578849278619-e73505e9610f?auto=format&fit=crop&w=600&q=80';
};

const resolveDrinkCanTexture = (p: FoodProduct): string | null => {
  const text = `${p.name || ''} ${p.category || ''}`.toLowerCase();
  if (text.includes('coffee') || text.includes('tea') || text.includes('shake')) return null;
  if (text.includes('thums')) return '/assets/food-cans/thums-up-uv.jpg';
  if (text.includes('sprite')) return '/assets/food-cans/sprite-uv.jpg';
  if (text.includes('fanta')) return '/assets/food-cans/fanta-uv.jpg';
  if (text.includes('coca') || text.includes('coke') || text.includes('cola') || text.includes('drink') || text.includes('beverage')) {
    return '/assets/food-cans/coca-cola-uv.jpg';
  }
  return null;
};

export const FoodMenuPage: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const [products, setProducts] = useState<FoodProduct[]>(FALLBACK_PRODUCTS);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [activeProduct, setActiveProduct] = useState<FoodProduct>(FALLBACK_PRODUCTS[0]);
  const [stageTilt, setStageTilt] = useState({ x: 0, y: 0 });
  const modelViewerRef = useRef<HTMLElement | null>(null);
  const bubblesRef = useRef<HTMLDivElement | null>(null);
  const canTextureCacheRef = useRef<Record<string, unknown>>({});
  const [cart, setCart] = useState<CartItem[]>([]);
  const [seatCtx, setSeatCtx] = useState<SeatContext>({ verified: false });
  const [seatInput, setSeatInput] = useState({ bookingId: '', mobile: '', branchId: '', screen: '', seat: '' });
  const [seatStatus, setSeatStatus] = useState<string>('');
  const [seatModalOpen, setSeatModalOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [orderLookupId, setOrderLookupId] = useState('');
  const [orderStatusMsg, setOrderStatusMsg] = useState('');
  const [checkoutMsg, setCheckoutMsg] = useState('');

  useEffect(() => {
    const container = bubblesRef.current;
    if (!container) return;
    const spawnBubble = () => {
      if (document.hidden || container.childElementCount > 16) return;
      const b = document.createElement('img');
      b.src = 'https://api.getlayers.ai/storage/v1/object/public/public/assets/soda-14ff8a788d/bubble.png';
      b.alt = '';
      b.className = 'bubble-img';
      b.style.width = `${Math.round(Math.random() * 20 + 10)}px`;
      b.style.height = 'auto';
      b.style.left = `${(Math.random() * 100).toFixed(1)}%`;
      b.style.bottom = '-50px';
      b.style.opacity = String((Math.random() * 0.4 + 0.2).toFixed(2));
      const dur = Math.random() * 6 + 4;
      b.style.animation = `floatUpImg ${dur.toFixed(2)}s linear forwards`;
      container.appendChild(b);
      window.setTimeout(() => b.remove(), dur * 1000);
    };
    for (let i = 0; i < 6; i++) window.setTimeout(spawnBubble, i * 250);
    const id = window.setInterval(spawnBubble, 750);
    return () => {
      window.clearInterval(id);
      container.innerHTML = '';
    };
  }, []);

  useEffect(() => {
    let rafId = 0;
    const mouse = { x: 0, y: 0, px: -9999, py: -9999 };
    const currentMouse = { x: 0, y: 0 };
    const onMove = (e: MouseEvent) => {
      mouse.x = (e.clientX / window.innerWidth - 0.5) * 2;
      mouse.y = (e.clientY / window.innerHeight - 0.5) * 2;
      mouse.px = e.clientX;
      mouse.py = e.clientY;
    };
    window.addEventListener('mousemove', onMove);

    const animate = () => {
      const time = performance.now() * 0.001;
      const isMobile = window.innerWidth <= 960;
      currentMouse.x += (mouse.x - currentMouse.x) * 0.05;
      currentMouse.y += (mouse.y - currentMouse.y) * 0.05;

      const berriesFG = document.querySelector<HTMLElement>('.rc-foodmenu-legacy .berries-container');
      const berriesBG = document.querySelector<HTMLElement>('.rc-foodmenu-legacy .berries-container-bg');
      const leavesBG = document.querySelector<HTMLElement>('.rc-foodmenu-legacy .leaves-container');
      if (berriesFG) berriesFG.style.transform = isMobile ? 'none' : `translate(${(currentMouse.x * 60).toFixed(1)}px, ${(currentMouse.y * 60).toFixed(1)}px)`;
      if (berriesBG) berriesBG.style.transform = isMobile ? 'none' : `translate(${(currentMouse.x * -30).toFixed(1)}px, ${(currentMouse.y * -30).toFixed(1)}px)`;
      if (leavesBG) leavesBG.style.transform = isMobile ? 'none' : `translate(${(currentMouse.x * -15).toFixed(1)}px, ${(currentMouse.y * -15).toFixed(1)}px)`;

      document.querySelectorAll<HTMLElement>('.rc-foodmenu-legacy .berry').forEach((berry, i) => {
        let targetRx = 0;
        let targetRy = 0;
        let speedMult = 1;
        if (!isMobile) {
          const rect = berry.getBoundingClientRect();
          const cx = rect.left + rect.width / 2;
          const cy = rect.top + rect.height / 2;
          const dx = mouse.px - cx;
          const dy = mouse.py - cy;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < 400 && dist > 0) {
            const force = (400 - dist) / 400;
            targetRx = (dx / dist) * force * -80;
            targetRy = (dy / dist) * force * -80;
            speedMult = 1 + force * 5;
          }
        }
        let rx = parseFloat(berry.dataset.rx || '0') || 0;
        let ry = parseFloat(berry.dataset.ry || '0') || 0;
        let angle = parseFloat(berry.dataset.angle || '0') || 0;
        rx += (targetRx - rx) * 0.1;
        ry += (targetRy - ry) * 0.1;
        angle += (isMobile ? 0.12 : 0.2) * speedMult;
        berry.dataset.rx = String(rx);
        berry.dataset.ry = String(ry);
        berry.dataset.angle = String(angle);

        const dur = [5, 7, 6, 8, 5.5, 6.5, 9, 11, 10][i % 9];
        const phase = (time + i * 0.7) * ((Math.PI * 2) / dur);
        const floatY = Math.sin(phase) * (isMobile ? 5 : 15);
        const floatAngle = Math.cos(phase) * (isMobile ? 3 : 6);
        berry.style.transform = `translate(${rx.toFixed(1)}px, ${(ry + floatY).toFixed(1)}px) rotate(${(angle + floatAngle).toFixed(1)}deg)`;
      });

      document.querySelectorAll<HTMLElement>('.rc-foodmenu-legacy .leaf').forEach((leaf, i) => {
        const dur = 10 + i * 2;
        const phase = (time + i * 1.2) * ((Math.PI * 2) / dur);
        const floatY = Math.sin(phase) * (isMobile ? 5 : 20);
        const floatX = Math.cos(phase * 0.5) * (isMobile ? 4 : 15);
        const floatAngle = Math.sin(phase * 0.3) * (isMobile ? 6 : 15);
        leaf.style.transform = `translate(${floatX.toFixed(1)}px, ${floatY.toFixed(1)}px) rotate(${floatAngle.toFixed(1)}deg)`;
      });

      rafId = window.requestAnimationFrame(animate);
    };

    rafId = window.requestAnimationFrame(animate);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    if (!window.customElements?.get('model-viewer') && !document.querySelector('script[data-rc-model-viewer]')) {
      const s = document.createElement('script');
      s.type = 'module';
      s.dataset.rcModelViewer = '1';
      s.src = 'https://unpkg.com/@google/model-viewer/dist/model-viewer.min.js';
      document.head.appendChild(s);
    }
  }, []);

  const activeDrinkUv = resolveDrinkCanTexture(activeProduct);

  useEffect(() => {
    const mv = modelViewerRef.current as (HTMLElement & {
      model?: { materials?: Array<{ pbrMetallicRoughness?: { baseColorTexture?: { setTexture: (t: unknown) => void } } }> };
      createTexture?: (url: string) => Promise<unknown>;
    }) | null;
    if (!mv || !activeDrinkUv) return;

    const applyTex = async () => {
      if (!mv.model || !mv.createTexture) return;
      try {
        if (!canTextureCacheRef.current[activeDrinkUv]) {
          canTextureCacheRef.current[activeDrinkUv] = await mv.createTexture(activeDrinkUv);
        }
        const tex = canTextureCacheRef.current[activeDrinkUv];
        mv.model.materials?.forEach((mat) => {
          mat.pbrMetallicRoughness?.baseColorTexture?.setTexture(tex);
        });
      } catch {
        // ignore texture swap error
      }
    };

    void applyTex();
    const onLoad = () => { void applyTex(); };
    mv.addEventListener('load', onLoad);
    return () => mv.removeEventListener('load', onLoad);
  }, [activeDrinkUv]);

  useEffect(() => {
    document.title = 'Royal Cinema | 3D Food & Beverage Menu';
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
      royalFetch<{
        ok?: boolean;
        cinemaName?: string;
        branchId?: string;
        branchName?: string;
        screenName?: string;
        seatLabel?: string;
        bookingId?: string;
      }>(`/api/qr-seats/resolve?token=${encodeURIComponent(token)}`)
        .then((res) => {
          if (res.ok && res.json?.ok) {
            setSeatCtx({
              verified: true,
              cinemaName: res.json.cinemaName,
              branchId: res.json.branchId,
              branchName: res.json.branchName,
              screenName: res.json.screenName,
              seatLabel: res.json.seatLabel,
              bookingId: res.json.bookingId
            });
            setSeatStatus('QR Seat verified for in-seat delivery.');
          }
        })
        .catch(() => {});
    }
  }, []);

  const filteredProducts = useMemo(() => {
    if (selectedCategory === 'All') return products;
    const catLower = selectedCategory.toLowerCase();
    return products.filter((p) => {
      const c = `${p.category || ''} ${p.name || ''}`.toLowerCase();
      if (catLower === 'puffs') return c.includes('puff') || c.includes('sweet') || c.includes('snack') || c.includes('samosa');
      if (catLower === 'drinks') return c.includes('drink') || c.includes('beverage') || c.includes('cola') || c.includes('coke') || c.includes('sprite') || c.includes('fanta') || c.includes('thums') || c.includes('coffee');
      if (catLower === 'combos') return c.includes('combo');
      if (catLower === 'offers') return c.includes('offer') || c.includes('combo') || Boolean(p.badge);
      return c.includes(catLower);
    });
  }, [products, selectedCategory]);

  useEffect(() => {
    if (filteredProducts.length > 0 && !filteredProducts.some((p) => p.id === activeProduct.id)) {
      setActiveProduct(filteredProducts[0]);
    }
  }, [filteredProducts, activeProduct.id]);

  const activeIdx = Math.max(0, filteredProducts.findIndex((p) => p.id === activeProduct.id));

  const stepCarousel = (delta: number) => {
    if (!filteredProducts.length) return;
    const nextIdx = (activeIdx + delta + filteredProducts.length) % filteredProducts.length;
    setActiveProduct(filteredProducts[nextIdx]);
  };

  const addToCart = useCallback((product: FoodProduct) => {
    setCart((prev) => {
      const existing = prev.find((c) => c.product.id === product.id);
      if (existing) {
        return prev.map((c) => (c.product.id === product.id ? { ...c, qty: c.qty + 1 } : c));
      }
      return [...prev, { product, qty: 1 }];
    });
    setCartOpen(true);
  }, []);

  const updateQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.product.id === productId ? { ...c, qty: c.qty + delta } : c))
        .filter((c) => c.qty > 0)
    );
  };

  const subtotal = useMemo(() => cart.reduce((sum, c) => sum + c.product.price * c.qty, 0), [cart]);
  const gstAmount = useMemo(() => Math.round(subtotal * 0.05), [subtotal]);
  const grandTotal = subtotal + gstAmount;
  const totalCount = useMemo(() => cart.reduce((sum, c) => sum + c.qty, 0), [cart]);

  const verifySeatByBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    setSeatStatus('Verifying booking...');
    const res = await royalFetch<{
      ok?: boolean;
      branchId?: string;
      branchName?: string;
      screenName?: string;
      seatLabel?: string;
      bookingId?: string;
      message?: string;
    }>('/api/qr-seats/verify-by-booking', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookingId: seatInput.bookingId.trim(),
        mobile: seatInput.mobile.trim()
      })
    });
    if (res.ok && res.json?.ok) {
      setSeatCtx({
        verified: true,
        branchId: res.json.branchId,
        branchName: res.json.branchName,
        screenName: res.json.screenName,
        seatLabel: res.json.seatLabel,
        bookingId: res.json.bookingId || seatInput.bookingId.trim()
      });
      setSeatStatus('Booking verified. Seat delivery unlocked.');
      setSeatModalOpen(false);
    } else {
      const manualRes = await royalFetch<{ ok?: boolean; message?: string }>('/api/qr-seats/verify-manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branchId: seatInput.branchId.trim() || 'main',
          screenName: seatInput.screen.trim() || 'Screen 1',
          seatLabel: seatInput.seat.trim()
        })
      });
      if (manualRes.ok && manualRes.json?.ok) {
        setSeatCtx({
          verified: true,
          branchId: seatInput.branchId.trim() || 'main',
          screenName: seatInput.screen.trim() || 'Screen 1',
          seatLabel: seatInput.seat.trim()
        });
        setSeatStatus('Manual seat verified.');
        setSeatModalOpen(false);
      } else {
        setSeatStatus(res.json?.message || manualRes.json?.message || 'Unable to verify seat.');
      }
    }
  };

  const checkoutFoodOrder = async () => {
    if (cart.length === 0) return;
    setCheckoutMsg('Creating seat order...');
    const res = await royalFetch<{ ok?: boolean; orderId?: string; kotId?: string; message?: string }>(
      '/api/qr-food-orders/checkout',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branchId: seatCtx.branchId || 'main',
          screenName: seatCtx.screenName || 'Screen 1',
          seatLabel: seatCtx.seatLabel || seatInput.seat || 'COUNTER',
          bookingId: seatCtx.bookingId,
          items: cart.map((c) => ({ productId: c.product.id, name: c.product.name, qty: c.qty, price: c.product.price })),
          subtotal,
          gstAmount,
          totalAmount: grandTotal
        })
      }
    );
    if (res.ok && res.json?.ok) {
      setCheckoutMsg(`Order placed! Order ID: ${res.json.orderId || 'ORD-NEW'} · KOT: ${res.json.kotId || 'PENDING'}`);
      setCart([]);
    } else {
      setCheckoutMsg(res.json?.message || 'Checkout failed.');
    }
  };

  const lookupOrderStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderLookupId.trim()) return;
    const res = await royalFetch<{ ok?: boolean; status?: string; kotStatus?: string; message?: string }>(
      `/api/qr-food-orders/status?orderId=${encodeURIComponent(orderLookupId.trim())}`
    );
    if (res.ok && res.json) {
      setOrderStatusMsg(`Status: ${res.json.kotStatus || res.json.status || 'PREPARING'}`);
    } else {
      setOrderStatusMsg(res.json?.message || 'Order not found.');
    }
  };

const resolveThemeAndMeta = (p: FoodProduct) => {
  const text = `${p.name || ''} ${p.category || ''}`.toLowerCase();
  if (text.includes('coca') || text.includes('coke') || text.includes('cola')) {
    return { inner: '#8a0b1e', mid: '#4e0410', outer: '#140104', badge: p.badge || 'ICE COLD COCA-COLA', statusNote: 'CO2 Pressure OK' };
  }
  if (text.includes('thums')) {
    return { inner: '#0f2d5e', mid: '#071836', outer: '#010610', badge: p.badge || 'TASTE THE THUNDER', statusNote: 'Chilled in Cooler' };
  }
  if (text.includes('sprite')) {
    return { inner: '#0b8a78', mid: '#044e3b', outer: '#011411', badge: p.badge || 'CLEAR LIME CHILL', statusNote: 'Chilled Dispenser' };
  }
  if (text.includes('fanta')) {
    return { inner: '#c2410c', mid: '#641e04', outer: '#1a0701', badge: p.badge || 'TANGY ORANGE POP', statusNote: 'Chilled Dispenser' };
  }
  if (text.includes('coffee')) {
    return { inner: '#5c3317', mid: '#2f1809', outer: '#0e0702', badge: p.badge || 'CINEMA CAFE SIGNATURE', statusNote: 'Fresh Barista Brew' };
  }
  if (text.includes('nacho')) {
    return { inner: '#991b1b', mid: '#4c0d0d', outer: '#170303', badge: p.badge || 'HOT SALSA & QUESO', statusNote: `${p.stock ?? 45} in stock` };
  }
  return { inner: '#8a4b0b', mid: '#4e2604', outer: '#140901', badge: p.badge || 'CINEMA SPECIAL', statusNote: `${p.stock ?? 25} in stock` };
};

  const activeTheme = resolveThemeAndMeta(activeProduct);

  return (
    <div
      className={`rc-foodmenu-legacy ${embedded ? 'rc-foodmenu-embedded' : ''}`}
      style={{
        minHeight: embedded ? 'calc(100dvh - 54px)' : '100dvh',
        position: 'relative',
        ['--bg-inner' as string]: activeTheme.inner,
        ['--bg-mid' as string]: activeTheme.mid,
        ['--bg-outer' as string]: activeTheme.outer
      }}
    >
      <div id="bubbles-container" ref={bubblesRef} aria-hidden="true" />
      <div className="leaves-container" aria-hidden="true">
        {React.createElement('model-viewer', { class: 'leaf l1', src: 'https://api.getlayers.ai/storage/v1/object/public/public/assets/soda-14ff8a788d/leaves.glb', 'environment-image': 'neutral', exposure: '1.0', 'interaction-prompt': 'none', 'camera-orbit': '45deg 75deg 105%' })}
        {React.createElement('model-viewer', { class: 'leaf l2', src: 'https://api.getlayers.ai/storage/v1/object/public/public/assets/soda-14ff8a788d/leaves.glb', 'environment-image': 'neutral', exposure: '1.0', 'interaction-prompt': 'none', 'camera-orbit': '-30deg 60deg 105%' })}
        {React.createElement('model-viewer', { class: 'leaf l3', src: 'https://api.getlayers.ai/storage/v1/object/public/public/assets/soda-14ff8a788d/leaves.glb', 'environment-image': 'neutral', exposure: '1.0', 'interaction-prompt': 'none', 'camera-orbit': '120deg 85deg 105%' })}
        {React.createElement('model-viewer', { class: 'leaf l4', src: 'https://api.getlayers.ai/storage/v1/object/public/public/assets/soda-14ff8a788d/leaves.glb', 'environment-image': 'neutral', exposure: '1.0', 'interaction-prompt': 'none', 'camera-orbit': '10deg 45deg 105%' })}
      </div>
      <div className="berries-container-bg" aria-hidden="true">
        <div className={`berry b7 ${activeDrinkUv ? 'is-glb' : ''}`}>
          <img className="float-sprite" src="/assets/food-floats/popcorn.png" alt="" />
          {activeDrinkUv && React.createElement('model-viewer', { class: 'float-glb', src: 'https://api.getlayers.ai/storage/v1/object/public/public/assets/soda-14ff8a788d/cherry.glb', 'environment-image': 'neutral', exposure: '1.0', 'interaction-prompt': 'none', 'camera-orbit': '-20deg 110deg 105%' })}
        </div>
        <div className="berry b8">
          <img className="float-sprite" src={activeDrinkUv ? '/assets/food-floats/ice-cube.png' : '/assets/food-floats/popcorn.png'} alt="" />
        </div>
        <div className="berry b9">
          <img className="float-sprite" src={activeDrinkUv ? '/assets/food-floats/water-splash.png' : '/assets/food-floats/ice-cube.png'} alt="" />
        </div>
      </div>
      <div className="berries-container" aria-hidden="true">
        <div className={`berry b1 ${activeDrinkUv ? 'is-glb' : ''}`}>
          <img className="float-sprite" src={activeDrinkUv ? '/assets/food-floats/ice-cube.png' : '/assets/food-floats/popcorn.png'} alt="" />
          {activeDrinkUv && React.createElement('model-viewer', { class: 'float-glb', src: 'https://api.getlayers.ai/storage/v1/object/public/public/assets/soda-14ff8a788d/cherry.glb', 'environment-image': 'neutral', exposure: '1.2', 'interaction-prompt': 'none', 'camera-orbit': '45deg 120deg 105%' })}
        </div>
        <div className="berry b2">
          <img className="float-sprite" src={activeDrinkUv ? '/assets/food-floats/water-splash.png' : '/assets/food-floats/ice-cube.png'} alt="" />
        </div>
        <div className={`berry b3 ${activeDrinkUv ? 'is-glb' : ''}`}>
          <img className="float-sprite" src={activeDrinkUv ? '/assets/food-floats/ice-cube.png' : '/assets/food-floats/popcorn.png'} alt="" />
          {activeDrinkUv && React.createElement('model-viewer', { class: 'float-glb', src: 'https://api.getlayers.ai/storage/v1/object/public/public/assets/soda-14ff8a788d/cherry.glb', 'environment-image': 'neutral', exposure: '1.2', 'interaction-prompt': 'none', 'camera-orbit': '200deg 90deg 105%' })}
        </div>
        <div className="berry b4">
          <img className="float-sprite" src={activeDrinkUv ? '/assets/food-floats/water-splash.png' : '/assets/food-floats/ice-cube.png'} alt="" />
        </div>
        <div className="berry b5">
          <img className="float-sprite" src={activeDrinkUv ? '/assets/food-floats/ice-cube.png' : '/assets/food-floats/popcorn.png'} alt="" />
        </div>
      </div>
      <header className="header">
        <Link to="/booking" className="logo">
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2" />
            <path d="M12 8V16M8 12H16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <span>Royal Concessions</span>
        </Link>

        <nav className="nav glass" aria-label="Food Categories">
          {CATEGORY_TABS.map((cat) => (
            <button
              key={cat.id}
              type="button"
              className={`nav-item ${selectedCategory === cat.id ? 'active' : ''}`}
              onClick={() => setSelectedCategory(cat.id)}
            >
              {cat.id === 'All' ? `All (${products.length})` : cat.label}
            </button>
          ))}
        </nav>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="contact-btn"
            style={{ background: 'rgba(255,255,255,0.1)', borderColor: 'rgba(255,255,255,0.22)' }}
            onClick={() => setSeatModalOpen(true)}
          >
            {seatCtx.verified ? `Seat ${seatCtx.seatLabel}` : 'Verify Seat'}
          </button>
          <button
            type="button"
            className="contact-btn"
            style={{ background: 'rgba(255,255,255,0.1)', borderColor: 'rgba(255,255,255,0.22)' }}
            onClick={() => setOrdersOpen(true)}
          >
            My Orders
          </button>
          <button type="button" className="contact-btn" onClick={() => setCartOpen(true)}>
            Seat Cart <span className="cart-badge">{totalCount}</span>
          </button>
        </div>
      </header>

      <main className="hero">
        <div className="hero-content">
          <div className="hero-left">
            <span className="offer-pill">{activeTheme.badge}</span>
            <h1 className="main-title">{activeProduct.name}</h1>
            <p className="description">
              {activeProduct.description || 'Freshly prepared and delivered directly to your cinema seat.'}
            </p>
            <div className="price-meta">
              <span className="price-tag">₹{activeProduct.price}</span>
              <span className="stock-note">{activeTheme.statusNote}</span>
            </div>
            <div className="cta-group">
              <button type="button" className="primary-btn" onClick={() => addToCart(activeProduct)}>
                Add to Seat Order
                <span className="plus-icon">+</span>
              </button>
            </div>
            <div className="award-badge">
              <div className="award-icon">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                  <path d="M12 15L15 18L19 14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M7 10L12 15L17 10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
              <div className="award-text">
                <span className="award-title">ROYAL CINEMA F&amp;B</span>
                <span className="award-subtitle">QR SEAT DELIVERY · 2026</span>
              </div>
            </div>
          </div>

          <div className="hero-center">
            {activeDrinkUv ? (
              React.createElement('model-viewer', {
                ref: modelViewerRef,
                id: 'product-model',
                src: 'https://api.getlayers.ai/storage/v1/object/public/public/assets/soda-14ff8a788d/deit_soda2.glb',
                alt: activeProduct.name,
                'camera-controls': true,
                'auto-rotate': true,
                'disable-zoom': true,
                'shadow-intensity': '0',
                'environment-image': 'neutral',
                exposure: '1.45',
                'interaction-prompt': 'none',
                'camera-orbit': '0deg 90deg 380%',
                'field-of-view': '30deg',
                class: 'main-product-3d active-3d'
              })
            ) : (
            <div
              className="food-stage-3d"
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 24;
                const ny = ((e.clientY - rect.top) / rect.height - 0.5) * -24;
                setStageTilt({ x: ny, y: nx });
              }}
              onMouseLeave={() => setStageTilt({ x: 0, y: 0 })}
              style={{ perspective: 900 }}
            >
              <div className="food-halo" />
              <div
                className="photo-layer-wrap"
                style={{
                  transform: `rotateX(${stageTilt.x}deg) rotateY(${stageTilt.y}deg)`,
                  transition: 'transform 160ms ease-out'
                }}
              >
                <img
                  className="photo-main-card"
                  src={resolveFoodImage(activeProduct)}
                  alt={activeProduct.name}
                  style={{ borderRadius: '50%', objectFit: 'cover' }}
                />
                {`${activeProduct.category || ''} ${activeProduct.name || ''}`.toLowerCase().includes('combo') && (
                  <>
                    <img src="/assets/food-floats/popcorn.png" alt="" aria-hidden="true" className="photo-combo-item slot-top" />
                    <img src="/assets/food-floats/ice-cube.png" alt="" aria-hidden="true" className="photo-combo-item slot-left" />
                    <img src="/assets/food-cans/coca-cola-can.png" alt="" aria-hidden="true" className="photo-combo-item slot-right" />
                  </>
                )}
              </div>
              {activeProduct.description && (
                <div className="combo-contents-pill visible">{activeProduct.description}</div>
              )}
            </div>
            )}
          </div>

          <div className="drag-360-hint">{activeDrinkUv ? '↻ Drag 3D Can to Rotate 360°' : '↻ Drag to Tilt / Rotate in 3D'}</div>

          <div className="hero-right">
            <div className="product-carousel">
              <div className="carousel-viewport">
                <div style={{ display: 'flex', gap: 12, overflowX: 'auto', paddingBottom: 4 }}>
                  {filteredProducts.slice(0, 4).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setActiveProduct(p)}
                      style={{
                        minWidth: 112,
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 8,
                        padding: '12px 10px',
                        borderRadius: 18,
                        border: activeProduct.id === p.id ? '1.5px solid #fbcfe8' : '1px solid rgba(255,255,255,0.16)',
                        background: activeProduct.id === p.id ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.06)',
                        color: '#fff',
                        textAlign: 'center',
                        cursor: 'pointer',
                        flexShrink: 0
                      }}
                    >
                      <img
                        src={resolveFoodImage(p)}
                        alt={p.name}
                        style={{ width: 62, height: 62, borderRadius: '50%', objectFit: 'cover', border: '2px solid rgba(255,255,255,0.25)' }}
                      />
                      <div style={{ fontSize: 12, fontWeight: 700, lineHeight: 1.25 }}>{p.name}</div>
                      <strong style={{ fontSize: 12, opacity: 0.9 }}>₹{p.price}</strong>
                    </button>
                  ))}
                </div>
              </div>
              <div className="carousel-controls">
                <span className="carousel-counter">{activeIdx + 1} / {filteredProducts.length || 1}</span>
                <div className="carousel-nav">
                  <button type="button" className="nav-arrow" aria-label="Previous item" onClick={() => stepCarousel(-1)}>←</button>
                  <button type="button" className="nav-arrow" aria-label="Next item" onClick={() => stepCarousel(1)}>→</button>
                </div>
              </div>
            </div>
            <h2 className="side-title">Cinema<br />Cravings</h2>
          </div>
        </div>
      </main>

      <Modal open={seatModalOpen} onClose={() => setSeatModalOpen(false)} title="Seat Delivery Verification">
        <form onSubmit={verifySeatByBooking} className="space-y-3 text-sm text-royal-ink">
          <input
            className="w-full min-h-[42px] rounded-xl border border-royal-border-strong px-3"
            placeholder="Booking ID (e.g. RC-1042)"
            value={seatInput.bookingId}
            onChange={(e) => setSeatInput({ ...seatInput, bookingId: e.target.value })}
          />
          <input
            className="w-full min-h-[42px] rounded-xl border border-royal-border-strong px-3"
            placeholder="Mobile Number"
            value={seatInput.mobile}
            onChange={(e) => setSeatInput({ ...seatInput, mobile: e.target.value })}
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              className="min-h-[42px] rounded-xl border border-royal-border-strong px-3"
              placeholder="Screen (e.g. Screen 1)"
              value={seatInput.screen}
              onChange={(e) => setSeatInput({ ...seatInput, screen: e.target.value })}
            />
            <input
              className="min-h-[42px] rounded-xl border border-royal-border-strong px-3"
              placeholder="Seat (e.g. G12)"
              value={seatInput.seat}
              onChange={(e) => setSeatInput({ ...seatInput, seat: e.target.value })}
            />
          </div>
          {seatStatus && <p className="text-xs font-medium text-royal-orange">{seatStatus}</p>}
          <Button type="submit" variant="primary" size="md" className="w-full">Verify Seat for Delivery</Button>
        </form>
      </Modal>

      <Modal open={cartOpen} onClose={() => setCartOpen(false)} title="Your Seat Order Cart">
        <div className="space-y-4 text-sm text-royal-ink">
          {cart.length === 0 ? (
            <p className="text-royal-ink-muted">Your seat cart is empty.</p>
          ) : (
            <>
              <div className="space-y-2.5">
                {cart.map((c) => (
                  <div key={c.product.id} className="flex items-center justify-between gap-3 border-b border-royal-border pb-2.5">
                    <div>
                      <p className="font-semibold">{c.product.name}</p>
                      <p className="text-xs text-royal-ink-muted">₹{c.product.price} × {c.qty}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button variant="outline" size="sm" onClick={() => updateQty(c.product.id, -1)}>−</Button>
                      <span className="w-5 text-center font-semibold">{c.qty}</span>
                      <Button variant="outline" size="sm" onClick={() => updateQty(c.product.id, 1)}>+</Button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="rounded-xl bg-royal-surface-2 p-3.5 space-y-1 text-xs">
                <div className="flex justify-between"><span>Subtotal</span><span>₹{subtotal}</span></div>
                <div className="flex justify-between"><span>GST (5%)</span><span>₹{gstAmount}</span></div>
                <div className="flex justify-between font-bold text-sm pt-1 border-t border-royal-border"><span>Total</span><span>₹{grandTotal}</span></div>
              </div>
              <Button variant="primary" size="lg" className="w-full" onClick={checkoutFoodOrder}>
                Place Seat Food Order (₹{grandTotal})
              </Button>
            </>
          )}
          {checkoutMsg && <p className="text-sm font-medium text-royal-orange">{checkoutMsg}</p>}
        </div>
      </Modal>

      <Modal open={ordersOpen} onClose={() => setOrdersOpen(false)} title="Track Seat Food Order">
        <form onSubmit={lookupOrderStatus} className="space-y-4 text-sm text-royal-ink">
          <input
            className="w-full min-h-[44px] rounded-xl border border-royal-border-strong bg-white px-4"
            placeholder="Enter Order ID (e.g. ORD-...)"
            value={orderLookupId}
            onChange={(e) => setOrderLookupId(e.target.value)}
            required
          />
          <Button type="submit" variant="primary" size="md" className="w-full">Check Kitchen Status</Button>
          {orderStatusMsg && <p className="font-medium text-royal-orange">{orderStatusMsg}</p>}
        </form>
      </Modal>
    </div>
  );
};
