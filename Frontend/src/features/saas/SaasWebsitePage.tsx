import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { royalFetch } from '../../api/royalApiClient';
import { Modal } from '../../components/ui';
import './saas-website.css';

interface PricingPlan {
  id: string;
  planName: string;
  screenLimit: number;
  annualPrice: number | null;
  monthlyPrice?: number | null;
  contactForPricing?: boolean;
}

const FEATURES_12 = [
  {
    num: '01',
    key: 'ticket_booking',
    title: 'Ticket Booking Management',
    desc: 'Interactive 2D & 3D seating matrices with customizable rows, prime recliners, club seats, dynamic pricing rules, and instant seat blocking.',
    bullets: [
      'Visual seat grid with live occupancy colors',
      'Flexible tier pricing (VIP, Gold, Silver, Balcony)',
      'Safe seat-locking to avoid double bookings'
    ]
  },
  {
    num: '02',
    key: 'online_booking',
    title: 'Online Ticket Booking',
    desc: 'Direct branded customer booking web app. Let moviegoers reserve seats on their phones with UPI/Cards and receive scannable WhatsApp passes.',
    bullets: [
      'Direct UPI QR & Gateway captured flow',
      'Scannable QR code on mobile entry passes',
      'Instant WhatsApp & SMS admission confirmations'
    ]
  },
  {
    num: '03',
    key: 'counter_pos',
    title: 'Counter POS (Box Office)',
    desc: 'Ultra-fast touch-optimized cashier interface. Instant cash tendered calculators, exact due shortcuts, and split payment capabilities.',
    bullets: [
      '80mm ESC/POS direct thermal slip print',
      'Cash tender change tracker to prevent till errors',
      '1-click Download Admission Pass as PNG'
    ]
  },
  {
    num: '04',
    key: 'fnb_pos',
    title: 'Food & Beverage POS',
    desc: 'Fast-concessions terminal with itemized 5% GST (2.5% CGST + 2.5% SGST), FSSAI licensing printout, combo modifiers, and KOT dispatch.',
    bullets: [
      'Fast concession item grid with pictures',
      'Kitchen Order Tokens (KOT) generation',
      'Real-time scannable customer digital e-Invoice QR'
    ]
  },
  {
    num: '05',
    key: 'pre_food_booking',
    title: 'Pre-Food Booking',
    desc: 'Allows online movie patrons to pre-order popcorn, samosas, and beverages during seat checkout for expedited counter pickup.',
    bullets: [
      'Express food pickup tokens on confirmed tickets',
      'Eliminates intermission counter congestion',
      'Boosts average order value per ticket by 35%'
    ]
  },
  {
    num: '06',
    key: 'screen_management',
    title: 'Screen & Show Management',
    desc: 'Multi-auditorium daily scheduler. Manage morning, matinee, evening and night showtimes, distributor shares, and KDM security keys.',
    bullets: [
      'Multi-Audi scheduler (Audi 1, 2, 3, 4)',
      'Distributor share percentage tracking (e.g. 50%)',
      'KDM server key expiry alerts & projector tags'
    ]
  },
  {
    num: '07',
    key: 'staff_rbac',
    title: 'Staff & Role Management (RBAC)',
    desc: 'Granular role-based access. Dedicated login environments for Super Admins, Branch Managers, Ticketing Staff, and Concessions Cashiers.',
    bullets: [
      'Automatic role-based workstation routing',
      'Prevent cashier access to financial ledgers',
      'Cash drawer lock & shift closing balance audit'
    ]
  },
  {
    num: '08',
    key: 'customer_crm',
    title: 'Customer Management (CRM)',
    desc: 'Complete customer directory with phone number lookups, past booking records, ticket cancellation history, and VIP customer tagging.',
    bullets: [
      'Search bookings by mobile or reference ID',
      'Fast 1-click ticket re-printing & duplicate receipts',
      'Customer loyalty preferences & feedback'
    ]
  },
  {
    num: '09',
    key: 'inventory_management',
    title: 'Inventory Management',
    desc: 'Live raw material and concession stock audit. Tracks popcorn tubs, syrups, cold drinks, cups, and snacks with automated low-stock warnings.',
    bullets: [
      'Automatic stock deduction on POS sale',
      'Critical low-stock warning banners (≤2 units)',
      'Waste management & damaged stock reconciliation'
    ]
  },
  {
    num: '10',
    key: 'reports_analytics',
    title: 'Reports & Live Analytics',
    desc: 'Instant business intelligence. Daily box office collections, show-wise seat occupancy heatmaps, cashier cash reports, and peak hour trends.',
    bullets: [
      'Live revenue updates & occupancy telemetry',
      'Counter cashier cash reconciliation sheets',
      'Export reports to Excel, PDF and CSV'
    ]
  },
  {
    num: '11',
    key: 'multi_branch',
    title: 'Multi-Branch Management',
    desc: 'Centralized multi-property administration. Maintain independent branch operations while aggregating financial revenues at corporate HQ.',
    bullets: [
      'Strict tenant isolation per cinema property',
      'Independent pricing & show schedule per branch',
      'Corporate executive multi-cinema view'
    ]
  },
  {
    num: '12',
    key: 'financial_reports',
    title: 'Business & Financial Reports',
    desc: 'Complete statutory compliance. GST breakup (CGST + SGST on tickets and food), SAC code 999632, and distributor settlement invoices.',
    bullets: [
      'Automated SAC 999632 Tax Invoicing',
      'Transparent distributor Net Gross settlement sheets',
      'Chartered Accountant / Audit-ready exports'
    ]
  }
];

const FAQ_ITEMS = [
  {
    q: 'Does Royal Cinema ERP work with my existing 80mm thermal receipt printers?',
    a: 'Yes, 100%. Royal Cinema ERP connects directly to standard 80mm thermal printers (Epson, TVS, NGX, Posiflex, Citizen, and generic USB/Network thermal printers). It prints crisp tickets, QR codes, and F&B receipts in under 3 seconds.'
  },
  {
    q: 'What happens if the internet goes down during showtime?',
    a: 'The desktop application features offline resilience. Cashiers can continue issuing tickets and recording concession sales locally. As soon as the network reconnects, all transactions sync automatically to the cloud database.'
  },
  {
    q: 'How does per-branch pricing work?',
    a: 'Subscriptions are billed per physical cinema branch. If you own 1 cinema property with 2 screens, you subscribe to the 2 Screen plan for that branch. If you add a second branch, an independent subscription is created for that new location, giving each manager isolated reports.'
  },
  {
    q: 'Are GST and distributor splits calculated automatically?',
    a: 'Yes. The system automatically calculates ticket GST according to Indian entertainment tax rules (CGST 9% + SGST 9% for tickets over ₹100, 6% + 6% for tickets under ₹100) and 5% GST for F&B concessions under SAC code 999632. Distributor share settlement sheets (e.g. 50% Net Gross) can be generated with a single click.'
  },
  {
    q: 'Do you charge any per-ticket booking commission?',
    a: 'Never. Unlike ticketing aggregators that charge 10% to 20% on every ticket sold, Royal Cinema ERP operates on a fixed SaaS subscription. You keep 100% of your ticket and food sales.'
  },
  {
    q: 'What are the technical requirements, data backup & security standards?',
    a: 'Supported Platforms: Any modern browser (Chrome, Edge, Safari) or our installable Desktop App (Windows/macOS) with 4GB+ RAM. Backup & Security: All transactions sync over HTTPS/TLS 1.3 to MongoDB Atlas with automated cloud backups, strict branch/tenant isolation, role-based access control (RBAC), and tamper-evident audit logs.'
  },
  {
    q: 'What integrations, training & onboarding are included?',
    a: 'Included Integrations: Direct UPI QR dynamic billing, 80mm USB/Network thermal receipt printers, Gmail OTP & digital E-Bill dispatch, and CSV/JSON exports for GSTR-1 & DCR. Every plan includes guided staff training, interactive walkthroughs, auditorium seat-map setup, and WhatsApp/Phone support.'
  },
  {
    q: 'Is it suitable for single-screen cinemas & how does the 2 Months Free offer work?',
    a: 'Yes! Our 1 Screen Starter Plan (₹35,000/year) is built specifically for standalone single-screen theatres with full Box Office POS, thermal printing, and daily cash closing. When you choose Annual Billing or an eligible 2 Months Free promotional trial, you can manage or cancel anytime from your Subscription & Billing dashboard.'
  }
];

export const SaasWebsitePage: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [previewTab, setPreviewTab] = useState<'pos' | 'fb' | 'cmd' | 'app'>('pos');
  const [billingCycle, setBillingCycle] = useState<'yearly' | 'monthly'>('yearly');
  const [plans, setPlans] = useState<PricingPlan[]>([]);
  const [openFaqIdx, setOpenFaqIdx] = useState<number>(0);
  const [walkthroughFeature, setWalkthroughFeature] = useState<typeof FEATURES_12[number] | null>(null);
  const [policyType, setPolicyType] = useState<'privacy' | 'terms' | 'refund' | null>(null);

  const [demoForm, setDemoForm] = useState({
    ownerName: '',
    companyName: '',
    email: '',
    mobile: '',
    cityState: '',
    branches: '1 Branch',
    screens: '2 Screens',
    dateTime: '',
    requirements: ''
  });
  const [demoSubmitting, setDemoSubmitting] = useState(false);
  const [demoError, setDemoError] = useState('');
  const [demoSuccess, setDemoSuccess] = useState<{
    enquiryId: string;
    cinemaName: string;
    scheduledDate: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    document.title = 'Royal Cinema ERP — Complete SaaS Cinema Management Solution';
    royalFetch<{ ok?: boolean; plans?: PricingPlan[] }>('/api/saas/pricing')
      .then((res) => {
        if (res.ok && Array.isArray(res.json?.plans)) setPlans(res.json.plans);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const particles = Array.from({ length: 34 }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      r: 0.9 + Math.random() * 1.8,
      vx: (Math.random() - 0.5) * 0.22,
      vy: -0.15 - Math.random() * 0.25,
      a: 0.14 + Math.random() * 0.28
    }));

    const tick = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        if (p.y < -10) { p.y = canvas.height + 10; p.x = Math.random() * canvas.width; }
        if (p.x < -10) p.x = canvas.width + 10;
        if (p.x > canvas.width + 10) p.x = -10;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(197, 148, 58, ${p.a})`;
        ctx.fill();
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.removeEventListener('resize', resize);
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  const getPlanPrice = (screenLimit: number, fallbackAnnual: number | null) => {
    const found = plans.find((p) => Number(p.screenLimit) === screenLimit);
    if (found?.contactForPricing || (screenLimit >= 4 && !found?.annualPrice)) {
      return { text: 'Contact for Pricing', period: '' };
    }
    const annual = found?.annualPrice ?? fallbackAnnual;
    if (annual == null) return { text: 'Contact for Pricing', period: '' };
    if (billingCycle === 'monthly') {
      const monthly = found?.monthlyPrice ?? Math.round(annual / 12);
      return { text: `₹${monthly.toLocaleString('en-IN')}`, period: '/ month' };
    }
    return { text: `₹${annual.toLocaleString('en-IN')}`, period: '/ year' };
  };

  const starterPrice = getPlanPrice(1, 35000);
  const twinPrice = getPlanPrice(2, 60000);
  const proPrice = getPlanPrice(4, null);

  const handleDemoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDemoError('');
    setDemoSubmitting(true);
    try {
      const [prefDate, prefTime] = String(demoForm.dateTime || '').split('T');
      const res = await royalFetch<{
        ok?: boolean;
        enquiry?: { id?: string };
        demoRequest?: { id?: string };
        message?: string;
        error?: string;
      }>('/api/saas/demo-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'website',
          ownerName: demoForm.ownerName.trim(),
          cinemaName: demoForm.companyName.trim(),
          email: demoForm.email.trim(),
          phone: demoForm.mobile.trim(),
          cityState: demoForm.cityState.trim(),
          branchesCount: demoForm.branches,
          screensPerBranch: demoForm.screens,
          preferredDate: prefDate || '',
          preferredTime: prefTime || '',
          requirements: demoForm.requirements.trim()
        })
      });
      if (res.ok && res.json?.ok) {
        setDemoSuccess({
          enquiryId: res.json.enquiry?.id || res.json.demoRequest?.id || `DEMO-${Date.now().toString().slice(-5)}`,
          cinemaName: demoForm.companyName.trim(),
          scheduledDate: demoForm.dateTime ? demoForm.dateTime.replace('T', ' · ') : 'Confirmed via WhatsApp',
          message: res.json.message || 'Your Sales Enquiry has been logged into our centralized SaaS CRM. Our cinema specialist will contact you on WhatsApp to confirm your personalized walkthrough.'
        });
      } else {
        setDemoError(res.json?.error || res.json?.message || 'Unable to submit demo request.');
      }
    } catch {
      setDemoError('Network error submitting demo request. Please try again.');
    } finally {
      setDemoSubmitting(false);
    }
  };

  return (
    <div className="saas-legacy-page">
      <canvas ref={canvasRef} id="goldParticles" />

      {/* TOP NAVIGATION HEADER */}
      <header className="site-header">
        <div className="container header-inner">
          <a href="#home" className="brand-logo">
            <img src="/arteyssa-symbol.png" alt="Arteyssa IT Solutions" style={{ width: 40, height: 40, flexShrink: 0, display: 'block' }} />
            <div>
              <div className="logo-text-title">ARTEYSSA</div>
              <div className="logo-text-sub" style={{ color: 'var(--gold-deep)', letterSpacing: '0.1em', fontWeight: 700 }}>IT SOLUTIONS</div>
            </div>
          </a>

          <nav className="nav-links">
            <a href="#home">Home</a>
            <a href="#solutions">Solutions</a>
            <a href="#features">Features</a>
            <a href="#pricing">Pricing</a>
            <a href="#how-it-works">How It Works</a>
            <a href="#about">About</a>
            <a href="#contact">Contact</a>
            <a href="#faq">FAQ</a>
          </nav>

          <div className="header-actions">
            <Link to="/erp" className="btn-login" title="Open Operational Box Office & Client Portal">
              <span>Client Login</span>
              <span>&rarr;</span>
            </Link>
            <a href="#demo" className="btn-demo-primary">
              <span>Book a Free Demo</span>
            </a>
          </div>

          <button
            type="button"
            className="saas-mobile-menu-btn"
            aria-label="Toggle navigation"
            onClick={() => setMobileMenuOpen((v) => !v)}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>
        </div>

        <nav className={`saas-mobile-drawer ${mobileMenuOpen ? 'open' : ''}`} aria-label="Mobile Navigation" onClick={() => setMobileMenuOpen(false)}>
          <a href="#home">Home</a>
          <a href="#solutions">Solutions</a>
          <a href="#features">Features</a>
          <a href="#pricing">Pricing</a>
          <a href="#how-it-works">How It Works</a>
          <a href="#about">About</a>
          <a href="#contact">Contact</a>
          <a href="#faq">FAQ</a>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8, paddingTop: 10, borderTop: '1px solid rgba(197,148,58,0.2)' }}>
            <Link to="/erp" className="btn-login" style={{ justifyContent: 'center', minHeight: 44 }}>Client Login &rarr;</Link>
            <a href="#demo" className="btn-demo-primary" style={{ justifyContent: 'center', minHeight: 44 }}>Book a Free Demo</a>
          </div>
        </nav>
      </header>

      {/* HERO SECTION */}
      <section className="hero-sec" id="home">
        <div className="container text-center">
          <div className="hero-badge-wrap">
            <span className="filigree-pill">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="#C5943A" aria-hidden="true">
                <path d="M12 2L14.9 8.6L22 9.3L16.6 14L18.2 21L12 17.3L5.8 21L7.4 14L2 9.3L9.1 8.6L12 2Z" />
              </svg>
              One Platform. Every Cinema Operation.
            </span>
          </div>

          <h1 className="hero-title">
            Manage Your Cinema. <span className="gold-shimmer">All in One Place.</span>
          </h1>

          <p className="hero-description">
            Simplify ticketing, box office counter operations, food &amp; beverage sales, distributor shares and cinema management. A complete multi-tenant cloud SaaS solution tailored for single-screens, twin multiplexes and multi-branch chains.
          </p>

          <div className="hero-cta-group">
            <a href="#demo" className="btn-demo-primary btn-hero-lg">
              <span>⚡ Book a Free Demo</span>
            </a>
            <a href="#features" className="btn-login btn-hero-lg">
              <span>Explore Features &rarr;</span>
            </a>
          </div>

          {/* 4 ARCHITECTURAL PILLARS */}
          <div className="pillars-grid">
            <div className="pillar-card royal-tilt-card">
              <div className="icon-pedestal">
                <svg width="38" height="38" viewBox="0 0 48 48" fill="none" aria-hidden="true">
                  <rect x="8" y="16" width="32" height="24" rx="3" fill="#F2D79B" stroke="#8E631B" strokeWidth="2" />
                  <path d="M14 16V10C14 8.9 14.9 8 16 8H32C33.1 8 34 8.9 34 10V16" fill="#DFB35B" stroke="#8E631B" strokeWidth="2" />
                  <rect x="20" y="28" width="8" height="12" rx="1.5" fill="#8E631B" />
                  <path d="M5 40H43" stroke="#8E631B" strokeWidth="2.2" strokeLinecap="round" />
                </svg>
              </div>
              <div>
                <div className="pillar-title">Per Branch</div>
                <div className="pillar-desc">Independent subscription &amp; tenant isolation per cinema branch.</div>
              </div>
            </div>

            <div className="pillar-card royal-tilt-card">
              <div className="icon-pedestal">
                <svg width="38" height="38" viewBox="0 0 48 48" fill="none" aria-hidden="true">
                  <rect x="8" y="10" width="32" height="28" rx="4" fill="#F2D79B" stroke="#8E631B" strokeWidth="2" />
                  <path d="M8 18H40" stroke="#8E631B" strokeWidth="2" />
                  <path d="M16 6V12M32 6V12" stroke="#8E631B" strokeWidth="2.4" strokeLinecap="round" />
                  <circle cx="33" cy="33" r="8" fill="#DFB35B" stroke="#8E631B" strokeWidth="2" />
                  <path d="M29.5 33L32 35.5L36.5 30.5" stroke="#5A3D0C" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
              <div>
                <div className="pillar-title">Monthly / Yearly</div>
                <div className="pillar-desc">Transparent annual cinema licensing tailored per branch.</div>
              </div>
            </div>

            <div className="pillar-card royal-tilt-card">
              <div className="icon-pedestal">
                <svg width="38" height="38" viewBox="0 0 48 48" fill="none" aria-hidden="true">
                  <rect x="7" y="20" width="24" height="15" rx="3" fill="#DFB35B" stroke="#8E631B" strokeWidth="2" />
                  <circle cx="14" cy="13" r="5" fill="#F2D79B" stroke="#8E631B" strokeWidth="2" />
                  <circle cx="25" cy="13" r="5" fill="#F2D79B" stroke="#8E631B" strokeWidth="2" />
                  <path d="M31 24L40 20V35L31 31V24Z" fill="#C5943A" stroke="#8E631B" strokeWidth="2" strokeLinejoin="round" />
                  <polygon points="17,24.5 23,27.5 17,30.5" fill="#5A3D0C" />
                </svg>
              </div>
              <div>
                <div className="pillar-title">Demo First</div>
                <div className="pillar-desc">Experience a live tailored walkthrough before any purchase.</div>
              </div>
            </div>

            <div className="pillar-card royal-tilt-card">
              <div className="icon-pedestal">
                <svg width="38" height="38" viewBox="0 0 48 48" fill="none" aria-hidden="true">
                  <path d="M11 26V22C11 14.8 16.8 9 24 9C31.2 9 37 14.8 37 22V26" stroke="#8E631B" strokeWidth="2.4" strokeLinecap="round" />
                  <rect x="8" y="23" width="6" height="11" rx="3" fill="#DFB35B" stroke="#8E631B" strokeWidth="2" />
                  <rect x="34" y="23" width="6" height="11" rx="3" fill="#DFB35B" stroke="#8E631B" strokeWidth="2" />
                  <rect x="19" y="19" width="10" height="14" rx="2" fill="#F2D79B" stroke="#8E631B" strokeWidth="1.8" />
                </svg>
              </div>
              <div>
                <div className="pillar-title">Complete Support</div>
                <div className="pillar-desc">Dedicated ticketing, WhatsApp chat and 24/7 hotline.</div>
              </div>
            </div>
          </div>

          {/* MODULES QUICK BAR */}
          <div className="modules-bar-wrap">
            <div className="modules-bar-header">
              <strong style={{ fontSize: '14.5px', color: 'var(--ink-900)' }}>Core Modules In One Unified Cloud Suite:</strong>
              <div className="live-sync-badge">
                <span className="pulse-dot" />
                Real-time sync across Counter POS &amp; Cloud
              </div>
            </div>
            <div className="modules-pills-row">
              <div className="module-pill-item">🎟️ Ticket Booking</div>
              <div className="module-pill-item">🍿 Food &amp; Beverage POS</div>
              <div className="module-pill-item">💻 Counter Box Office</div>
              <div className="module-pill-item">📊 Reports &amp; Analytics</div>
              <div className="module-pill-item">🏢 Multi-Branch HQ</div>
              <div className="module-pill-item">🖨️ 80mm Thermal Printing</div>
            </div>
          </div>
        </div>
      </section>

      {/* INTERACTIVE LIVE PRODUCT PREVIEW */}
      <section className="preview-sec">
        <div className="container">
          <div className="text-center">
            <span className="badge-pill">Interactive Preview</span>
            <h2 className="sec-title" style={{ marginTop: 10 }}>Engineered For <span className="gold-inline">Real Cinema Speed</span></h2>
            <p className="sec-sub">Select any operational workstation below to see how Royal Cinema ERP handles high-volume box office queues with zero lag.</p>
          </div>

          <div className="preview-container">
            <div className="preview-nav">
              <button type="button" className={`preview-tab-btn ${previewTab === 'pos' ? 'active' : ''}`} onClick={() => setPreviewTab('pos')}>🎟️ Box Office Counter POS</button>
              <button type="button" className={`preview-tab-btn ${previewTab === 'fb' ? 'active' : ''}`} onClick={() => setPreviewTab('fb')}>🍿 F&amp;B Concessions Terminal</button>
              <button type="button" className={`preview-tab-btn ${previewTab === 'cmd' ? 'active' : ''}`} onClick={() => setPreviewTab('cmd')}>📊 Command Center &amp; Telemetry</button>
              <button type="button" className={`preview-tab-btn ${previewTab === 'app' ? 'active' : ''}`} onClick={() => setPreviewTab('app')}>📱 Online Customer Booking</button>
            </div>

            {previewTab === 'pos' && (
              <div className="preview-tab-pane">
                <div className="preview-content-grid">
                  <div className="preview-screen-mockup">
                    <div className="mockup-header">
                      <div className="mockup-dots"><span className="mockup-dot red" /><span className="mockup-dot yellow" /><span className="mockup-dot green" /></div>
                      <strong style={{ fontSize: '11.5px', fontFamily: 'monospace', color: 'var(--ink-600)' }}>Box Office Station #01 — 4K Laser Audi</strong>
                      <span className="badge-pill" style={{ fontSize: '9.5px', padding: '2px 8px' }}>LIVE POS</span>
                    </div>
                    <div style={{ background: '#fff', borderRadius: 12, padding: 18, border: '1px solid #eeded1' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                        <div>
                          <h4 style={{ fontSize: 16, fontWeight: 800, color: 'var(--ink-900)' }}>STREE 2 (UA) — 18:30 SHOW</h4>
                          <small style={{ color: 'var(--ink-600)' }}>Screen 1 · Dolby Atmos 7.1 · Palanpur Flagship</small>
                        </div>
                        <span style={{ fontSize: 10, fontWeight: 800, color: '#10b981', background: '#ecfdf5', padding: '3px 8px', borderRadius: 4 }}>PRINTER READY</span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6, margin: '16px 0', background: '#fbf8f5', padding: 10, borderRadius: 10, textAlign: 'center', fontSize: 10, fontWeight: 700 }}>
                        <div style={{ background: '#ea580c', color: '#fff', padding: '6px 0', borderRadius: 4 }}>A1 ✓</div>
                        <div style={{ background: '#ea580c', color: '#fff', padding: '6px 0', borderRadius: 4 }}>A2 ✓</div>
                        <div style={{ background: '#fff', border: '1px solid #d1d5db', padding: '6px 0', borderRadius: 4 }}>A3</div>
                        <div style={{ background: '#fff', border: '1px solid #d1d5db', padding: '6px 0', borderRadius: 4 }}>A4</div>
                        <div style={{ background: '#111827', color: '#fff', padding: '6px 0', borderRadius: 4 }}>B1 ✕</div>
                        <div style={{ background: '#111827', color: '#fff', padding: '6px 0', borderRadius: 4 }}>B2 ✕</div>
                        <div style={{ background: '#fff', border: '1px solid #d1d5db', padding: '6px 0', borderRadius: 4 }}>B3</div>
                        <div style={{ background: '#fff', border: '1px solid #d1d5db', padding: '6px 0', borderRadius: 4 }}>B4</div>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10, borderTop: '1px dashed #e5e7eb', paddingTop: 12 }}>
                        <div><strong>Total: ₹442.50</strong> <small style={{ color: 'var(--ink-400)' }}>(Incl. CGST+SGST)</small></div>
                        <Link to="/erp" style={{ padding: '8px 14px', minHeight: 40, borderRadius: 8, background: 'var(--brand-gradient)', color: '#fff', fontWeight: 800, fontSize: 12, display: 'inline-flex', alignItems: 'center' }}>💵 Open Box Office POS</Link>
                      </div>
                    </div>
                  </div>
                  <div>
                    <span className="badge-pill">High-Throughput Ticketing</span>
                    <h3 style={{ fontSize: 24, fontWeight: 800, margin: '10px 0 12px' }}>Box Office Counter That Never Freezes</h3>
                    <p style={{ fontSize: 14, color: 'var(--ink-600)', lineHeight: 1.6, marginBottom: 16 }}>
                      Designed specifically for peak weekend rush. Cashiers can select seats, calculate cash change, verify UPI, and trigger physical 80mm thermal receipts in under 3 seconds per customer.
                    </p>
                    <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13, fontWeight: 600 }}>
                      <li>✓ Instant Cash change calculator &amp; Exact Due shortcuts</li>
                      <li>✓ 80mm ESC/POS direct thermal print with GST SAC 999632</li>
                      <li>✓ 1-click Download Ticket as High-Res PNG image</li>
                    </ul>
                  </div>
                </div>
              </div>
            )}

            {previewTab === 'fb' && (
              <div className="preview-tab-pane">
                <div className="preview-content-grid">
                  <div className="preview-screen-mockup">
                    <div className="mockup-header">
                      <div className="mockup-dots"><span className="mockup-dot red" /><span className="mockup-dot yellow" /><span className="mockup-dot green" /></div>
                      <strong style={{ fontSize: '11.5px', fontFamily: 'monospace', color: 'var(--ink-600)' }}>F&amp;B Concessions Terminal #02</strong>
                      <span className="badge-pill" style={{ fontSize: '9.5px', padding: '2px 8px' }}>GST 5%</span>
                    </div>
                    <div style={{ background: '#fff', borderRadius: 12, padding: 18, border: '1px solid #eeded1' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                        <span>Large Cheese Popcorn (1×)</span><strong>₹240.00</strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                        <span>Fountain Pepsi 500ml (2×)</span><strong>₹180.00</strong>
                      </div>
                      <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: '8px 12px', fontSize: 11, color: '#b91c1c', margin: '10px 0' }}>
                        ⚠️ Stock Alert: Fountain Syrup (Cola) has 2 units remaining!
                      </div>
                      <div style={{ borderTop: '1px solid #e5e7eb', paddingTop: 10, display: 'flex', justifyContent: 'space-between', fontWeight: 800 }}>
                        <span>Total (2.5% CGST + 2.5% SGST):</span>
                        <span style={{ color: 'var(--brand-orange)' }}>₹441.00</span>
                      </div>
                    </div>
                  </div>
                  <div>
                    <span className="badge-pill">Concessions Revenue Booster</span>
                    <h3 style={{ fontSize: 24, fontWeight: 800, margin: '10px 0 12px' }}>Fast F&amp;B POS With Real-Time Inventory</h3>
                    <p style={{ fontSize: 14, color: 'var(--ink-600)', lineHeight: 1.6, marginBottom: 16 }}>
                      Concessions drive over 40% of cinema profitability. Royal Cinema ERP tracks every tub of popcorn and cup of soda down to the unit, deducting stock instantly upon sale and printing Kitchen Order Tickets (KOT).
                    </p>
                    <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13, fontWeight: 600 }}>
                      <li>✓ Itemized 5% GST (2.5% CGST + 2.5% SGST) compliance</li>
                      <li>✓ Real-time low-stock triggers (≤2 units)</li>
                      <li>✓ Scannable Customer e-Invoice QR code</li>
                    </ul>
                  </div>
                </div>
              </div>
            )}

            {previewTab === 'cmd' && (
              <div className="preview-tab-pane">
                <div className="preview-content-grid">
                  <div className="preview-screen-mockup">
                    <div className="mockup-header">
                      <div className="mockup-dots"><span className="mockup-dot red" /><span className="mockup-dot yellow" /><span className="mockup-dot green" /></div>
                      <strong style={{ fontSize: '11.5px', fontFamily: 'monospace', color: 'var(--ink-600)' }}>Command Center — Palanpur Flagship</strong>
                      <span className="badge-pill" style={{ fontSize: '9.5px', padding: '2px 8px' }}>ADMIN BI</span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                      <div style={{ background: '#fff', padding: 14, borderRadius: 10, border: '1px solid #eeded1' }}>
                        <small style={{ color: 'var(--ink-400)', fontWeight: 700 }}>TODAY&apos;S GROSS</small>
                        <div style={{ fontSize: 22, fontWeight: 900, color: '#10b981', marginTop: 4 }}>₹1,71,000</div>
                        <small style={{ color: '#059669' }}>↑ 18.4% vs last Sunday</small>
                      </div>
                      <div style={{ background: '#fff', padding: 14, borderRadius: 10, border: '1px solid #eeded1' }}>
                        <small style={{ color: 'var(--ink-400)', fontWeight: 700 }}>SEAT OCCUPANCY</small>
                        <div style={{ fontSize: 22, fontWeight: 900, color: 'var(--brand-orange)', marginTop: 4 }}>88.6%</div>
                        <small style={{ color: 'var(--ink-600)' }}>556 / 627 Seats Filled</small>
                      </div>
                    </div>
                  </div>
                  <div>
                    <span className="badge-pill">Executive Cinema Telemetry</span>
                    <h3 style={{ fontSize: 24, fontWeight: 800, margin: '10px 0 12px' }}>Complete Control From Any Device</h3>
                    <p style={{ fontSize: 14, color: 'var(--ink-600)', lineHeight: 1.6, marginBottom: 16 }}>
                      Inspect every active auditorium, live projector laser temperatures, sound decibels, distributor shares and cash vault balances in real-time.
                    </p>
                    <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13, fontWeight: 600 }}>
                      <li>✓ Distributor settlement calculator &amp; automated 50% split</li>
                      <li>✓ Hardware telemetry: KDM keys validity &amp; laser temps</li>
                      <li>✓ Statutory GST &amp; Entertainment duty ledger export</li>
                    </ul>
                  </div>
                </div>
              </div>
            )}

            {previewTab === 'app' && (
              <div className="preview-tab-pane">
                <div className="preview-content-grid">
                  <div className="preview-screen-mockup">
                    <div className="mockup-header">
                      <div className="mockup-dots"><span className="mockup-dot red" /><span className="mockup-dot yellow" /><span className="mockup-dot green" /></div>
                      <strong style={{ fontSize: '11.5px', fontFamily: 'monospace', color: 'var(--ink-600)' }}>Customer Mobile Web Booking</strong>
                      <span className="badge-pill" style={{ fontSize: '9.5px', padding: '2px 8px' }}>DIRECT WEB</span>
                    </div>
                    <div style={{ background: '#fff', borderRadius: 12, padding: 18, border: '1px solid #eeded1', textAlign: 'center' }}>
                      <div style={{ fontSize: 24, marginBottom: 6 }}>🎟️</div>
                      <h4 style={{ fontSize: 16, fontWeight: 800 }}>Direct Online Seat Selection</h4>
                      <p style={{ fontSize: 12, color: 'var(--ink-600)', margin: '6px 0 14px' }}>Instant UPI, Google Pay &amp; QR Admission Pass</p>
                      <div style={{ background: '#fff7ed', padding: 10, borderRadius: 8, border: '1px solid #fed7aa', fontSize: '11.5px', fontWeight: 700, color: '#ea580c' }}>
                        Zero 3rd Party Convenience Cut — Keep 100% Revenue
                      </div>
                    </div>
                  </div>
                  <div>
                    <span className="badge-pill">Direct Online Channel</span>
                    <h3 style={{ fontSize: 24, fontWeight: 800, margin: '10px 0 12px' }}>Sell Directly To Your Patrons</h3>
                    <p style={{ fontSize: 14, color: 'var(--ink-600)', lineHeight: 1.6, marginBottom: 16 }}>
                      Stop paying exorbitant commissions to third-party aggregator portals. Royal Cinema ERP gives you your own direct online booking portal with seat maps, snack pre-orders, and instant WhatsApp tickets.
                    </p>
                    <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13, fontWeight: 600 }}>
                      <li>✓ Direct UPI webhook &amp; QR instant payment</li>
                      <li>✓ Express F&amp;B combo pre-booking</li>
                      <li>✓ Automated WhatsApp admission pass delivery</li>
                    </ul>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* SOLUTIONS BY CINEMA TYPE */}
      <section className="solutions-sec" id="solutions">
        <div className="container">
          <div className="text-center">
            <span className="badge-pill">Tailored Solutions</span>
            <h2 className="sec-title" style={{ marginTop: 10 }}>Built For Your <span className="gold-inline">Cinema Scale</span></h2>
            <p className="sec-sub">Whether you run a heritage single-screen theatre or an expanding regional multiplex chain, we have the exact operational blueprint for your venue.</p>
          </div>

          <div className="solutions-grid">
            <div className="solution-card" style={{ textAlign: 'center' }}>
              <span className="solution-badge">SINGLE-SCREEN THEATRES</span>
              <div className="sol-icon-pedestal">🏛️</div>
              <h3 className="solution-title">Heritage &amp; Standalone Cinemas</h3>
              <p className="solution-desc">
                Affordable, ultra-reliable 1-Screen plan designed to replace obsolete legacy software. Works lightning fast on standard desktop PCs and supports direct 80mm thermal printers.
              </p>
              <ul style={{ listStyle: 'none', textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13, color: 'var(--ink-800)', marginBottom: 24 }}>
                <li>✓ 1-Screen dedicated starter license</li>
                <li>✓ Rapid counter cash &amp; UPI ticketing</li>
                <li>✓ Works seamlessly even with spotty internet</li>
                <li>✓ Full GST compliant invoicing (SAC 999632)</li>
              </ul>
              <a href="#demo" className="btn-login" style={{ textAlign: 'center', justifyContent: 'center' }}>Book Single-Screen Demo &rarr;</a>
            </div>

            <div className="solution-card featured" style={{ textAlign: 'center' }}>
              <span className="solution-badge" style={{ background: 'linear-gradient(135deg,#D5A345,#B48026)', color: '#fff', border: 'none' }}>★ RECOMMENDED · MULTIPLEX</span>
              <div className="sol-icon-pedestal">🎬</div>
              <h3 className="solution-title">Twin &amp; 4-Screen Multiplexes</h3>
              <p className="solution-desc">
                Complete synchronized power for multi-auditorium complexes. Run concurrent ticketing box offices alongside dedicated concession food counters with zero seat-locking collisions.
              </p>
              <ul style={{ listStyle: 'none', textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13, color: 'var(--ink-800)', marginBottom: 24 }}>
                <li>✓ 2 to 4 screens multi-audi live scheduling</li>
                <li>✓ Concurrent Box Office POS + F&amp;B Concession stations</li>
                <li>✓ Real-time occupancy telemetry &amp; sound/laser monitoring</li>
                <li>✓ Automatic distributor share deduction (50/50 net gross)</li>
              </ul>
              <a href="#demo" className="btn-demo-primary" style={{ textAlign: 'center', justifyContent: 'center' }}>Book Multiplex Demo &rarr;</a>
            </div>

            <div className="solution-card" style={{ textAlign: 'center' }}>
              <span className="solution-badge">MULTI-BRANCH CHAINS</span>
              <div className="sol-icon-pedestal">🏙️</div>
              <h3 className="solution-title">Cinema Chains &amp; Groups</h3>
              <p className="solution-desc">
                Centralized headquarters cloud governance. Oversee multiple cinema properties across different cities from one unified executive dashboard with branch-level tenant isolation.
              </p>
              <ul style={{ listStyle: 'none', textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13, color: 'var(--ink-800)', marginBottom: 24 }}>
                <li>✓ Centralized multi-branch HQ dashboard</li>
                <li>✓ Independent per-branch operational isolation</li>
                <li>✓ Aggregated group financial &amp; tax reports</li>
                <li>✓ Centralized staff RBAC &amp; branch manager governance</li>
              </ul>
              <a href="#demo" className="btn-login" style={{ textAlign: 'center', justifyContent: 'center' }}>Book Enterprise Chain Demo &rarr;</a>
            </div>
          </div>
        </div>
      </section>

      {/* 12 CORE FEATURES SHOWCASE */}
      <section className="features-sec" id="features">
        <div className="container">
          <div className="text-center">
            <span className="badge-pill">Complete Feature Suite</span>
            <h2 className="sec-title" style={{ marginTop: 10 }}>12 Enterprise Modules. <span className="gold-inline">Zero Compromises.</span></h2>
            <p className="sec-sub">Every module is purpose-built to streamline operations, plug revenue leaks, and maximize cinema admissions.</p>
          </div>

          <div className="features-grid">
            {FEATURES_12.map((f) => (
              <div key={f.key} className="feature-card">
                <span className="feature-card-num">{f.num}</span>
                <div className="feature-icon-box">
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#8E631B" strokeWidth="1.9">
                    <rect x="3" y="5" width="18" height="14" rx="2.5" fill="#F2D79B" />
                    <path d="M8 10h8M8 14h5" strokeLinecap="round" />
                  </svg>
                </div>
                <h3 className="feature-title">{f.title}</h3>
                <p className="feature-desc">{f.desc}</p>
                <ul className="feature-bullet-list">
                  {f.bullets.map((b) => (
                    <li key={b} className="feature-bullet-item"><span className="check">✓</span> {b}</li>
                  ))}
                </ul>
                <button type="button" className="fvm-trigger-btn" onClick={() => setWalkthroughFeature(f)}>
                  ▶ Interactive Walkthrough
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* PRICING SECTION (PER BRANCH) */}
      <section className="pricing-sec" id="pricing">
        <div className="container">
          <div className="text-center">
            <span className="badge-pill">Transparent Pricing</span>
            <h2 className="sec-title" style={{ marginTop: 10 }}>Simple Plans. <span className="gold-inline">Per Branch Billing.</span></h2>
            <p className="sec-sub">No hidden fees, no per-ticket commission clawbacks. You own 100% of your box office revenue.</p>

            <div className="pricing-toggle-wrap">
              <div className="toggle-switch-container">
                <button type="button" className={`toggle-btn ${billingCycle === 'monthly' ? 'active' : ''}`} onClick={() => setBillingCycle('monthly')}>Monthly</button>
                <button type="button" className={`toggle-btn ${billingCycle === 'yearly' ? 'active' : ''}`} onClick={() => setBillingCycle('yearly')}>Yearly</button>
              </div>
            </div>
          </div>

          <div className="pricing-grid">
            <div className="pricing-card" style={{ textAlign: 'center' }}>
              <div className="price-icon-pedestal">🎞️</div>
              <div className="price-plan-name">1 Screen Starter</div>
              <div className="price-plan-sub">Perfect for standalone single-screen cinema halls</div>
              <span className="per-branch-pill">Per Branch / Location</span>
              <div className="price-amount-box">
                <span className="price-val">{starterPrice.text}</span>
                <span className="price-period">{starterPrice.period}</span>
              </div>
              <ul className="price-features-list">
                <li className="price-feature-item">✓ <strong>1 Screen Auditorium</strong> support</li>
                <li className="price-feature-item">✓ Box Office Counter POS Terminal</li>
                <li className="price-feature-item">✓ 80mm Thermal Receipt Printing</li>
                <li className="price-feature-item">✓ Standard Cash change &amp; daily reports</li>
                <li className="price-feature-item">✓ WhatsApp &amp; Ticket Support</li>
              </ul>
              <Link to="/erp?mode=onboard&plan=single_screen" className="btn-login" style={{ textAlign: 'center', justifyContent: 'center' }}>Choose 1 Screen &rarr;</Link>
            </div>

            <div className="pricing-card" style={{ textAlign: 'center' }}>
              <div className="price-icon-pedestal">🎭</div>
              <div className="price-plan-name">2 Screen Twin Multiplex</div>
              <div className="price-plan-sub">Ideal for growing twin-screen cinema multiplexes</div>
              <span className="per-branch-pill">Per Branch / Location</span>
              <div className="price-amount-box">
                <span className="price-val">{twinPrice.text}</span>
                <span className="price-period">{twinPrice.period}</span>
              </div>
              <ul className="price-features-list">
                <li className="price-feature-item">✓ <strong>2 Screen Auditoriums</strong> (Audi 1 &amp; Audi 2)</li>
                <li className="price-feature-item">✓ Box Office POS + F&amp;B Concession Terminal</li>
                <li className="price-feature-item">✓ F&amp;B Inventory deduction &amp; KOT tokens</li>
                <li className="price-feature-item">✓ Online direct mobile ticket booking</li>
                <li className="price-feature-item">✓ Priority WhatsApp Business support</li>
              </ul>
              <Link to="/erp?mode=onboard&plan=two_screens" className="btn-login" style={{ textAlign: 'center', justifyContent: 'center' }}>Choose 2 Screens &rarr;</Link>
            </div>

            <div className="pricing-card popular" style={{ textAlign: 'center' }}>
              <span className="popular-flag">★ MOST POPULAR ★</span>
              <div className="price-icon-pedestal">🏛️</div>
              <div className="price-plan-name">4 Screen Multiplex Pro</div>
              <div className="price-plan-sub">Comprehensive solution for flagship multiplexes</div>
              <span className="per-branch-pill">Per Branch / Location</span>
              <div className="price-amount-box">
                <span className="price-val" style={{ color: 'var(--brand-orange)' }}>{proPrice.text}</span>
                <span className="price-period">{proPrice.period}</span>
              </div>
              <ul className="price-features-list">
                <li className="price-feature-item">✓ <strong>4 Screen Auditoriums</strong> (Audi 1, 2, 3, 4)</li>
                <li className="price-feature-item">✓ Full Command Center &amp; Sound/Laser Telemetry</li>
                <li className="price-feature-item">✓ Unlimited Cashier &amp; Staff user logins (RBAC)</li>
                <li className="price-feature-item">✓ Automated Distributor 50/50 net gross split</li>
                <li className="price-feature-item">✓ 24/7 Dedicated Account Manager &amp; Phone Line</li>
              </ul>
              <Link to="/erp?mode=onboard&plan=four_screens" className="btn-demo-primary" style={{ textAlign: 'center', justifyContent: 'center' }}>Choose 4 Screens Pro &rarr;</Link>
            </div>
          </div>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section className="how-sec" id="how-it-works">
        <div className="container">
          <div className="text-center">
            <span className="badge-pill">Seamless Onboarding</span>
            <h2 className="sec-title" style={{ marginTop: 10 }}>From Demo to Live <span className="gold-inline">In 4 Steps</span></h2>
            <p className="sec-sub">We handle the technical setup so your box office can begin issuing tickets without missing a single showtime.</p>
          </div>
          <div className="steps-grid">
            <div className="step-card">
              <div className="step-badge">1</div>
              <div className="step-title">Book a Free Demo</div>
              <div className="step-desc">Share your cinema details below. Our cinema engineer will tailor a sandbox with your exact seat count and showtimes.</div>
            </div>
            <div className="step-card">
              <div className="step-badge">2</div>
              <div className="step-title">Guided Walkthrough</div>
              <div className="step-desc">We demonstrate seat layout configuration, thermal receipt printing, F&amp;B inventory, and daily collection reports.</div>
            </div>
            <div className="step-card">
              <div className="step-badge">3</div>
              <div className="step-title">Cloud Account Setup</div>
              <div className="step-desc">Your dedicated tenant database is provisioned. Configure your staff user accounts and link existing 80mm printers.</div>
            </div>
            <div className="step-card">
              <div className="step-badge">4</div>
              <div className="step-title">Go Live &amp; 24/7 Support</div>
              <div className="step-desc">Open your box office with total confidence. Our technical team remains on live standby via WhatsApp &amp; phone during your first shows.</div>
            </div>
          </div>
        </div>
      </section>

      {/* BOOK A DEMO FORM */}
      <section className="demo-sec" id="demo">
        <div className="container">
          <div className="text-center">
            <span className="badge-pill">Start Here</span>
            <h2 className="sec-title" style={{ marginTop: 10 }}>Schedule Your Private <span className="gold-inline">Live Demo</span></h2>
            <p className="sec-sub">See Royal Cinema ERP in action tailored to your cinema. Fill out this brief form and our cinema sales team will confirm your session.</p>
          </div>

          <div className="demo-box">
            {!demoSuccess ? (
              <form onSubmit={handleDemoSubmit}>
                <div className="demo-form-grid">
                  <div className="form-field">
                    <label className="form-label">Owner / Manager Name *</label>
                    <input type="text" className="form-input" placeholder="e.g. Rajesh Sharma" required value={demoForm.ownerName} onChange={(e) => setDemoForm({ ...demoForm, ownerName: e.target.value })} />
                  </div>
                  <div className="form-field">
                    <label className="form-label">Cinema / Company Name *</label>
                    <input type="text" className="form-input" placeholder="e.g. City Lite Cinema" required value={demoForm.companyName} onChange={(e) => setDemoForm({ ...demoForm, companyName: e.target.value })} />
                  </div>
                  <div className="form-field">
                    <label className="form-label">Business Email Address *</label>
                    <input type="email" className="form-input" placeholder="e.g. contact@citylite.in" required value={demoForm.email} onChange={(e) => setDemoForm({ ...demoForm, email: e.target.value })} />
                  </div>
                  <div className="form-field">
                    <label className="form-label">Mobile Number (WhatsApp Preferred) *</label>
                    <input type="tel" className="form-input" placeholder="e.g. +91 98250 12345" required value={demoForm.mobile} onChange={(e) => setDemoForm({ ...demoForm, mobile: e.target.value })} />
                  </div>
                  <div className="form-field">
                    <label className="form-label">City and State *</label>
                    <input type="text" className="form-input" placeholder="e.g. Palanpur, Gujarat" required value={demoForm.cityState} onChange={(e) => setDemoForm({ ...demoForm, cityState: e.target.value })} />
                  </div>
                  <div className="form-field">
                    <label className="form-label">Number of Cinema Branches *</label>
                    <select className="form-select" required value={demoForm.branches} onChange={(e) => setDemoForm({ ...demoForm, branches: e.target.value })}>
                      <option value="1 Branch">1 Branch (Single Property)</option>
                      <option value="2 Branches">2 Branches</option>
                      <option value="3-5 Branches">3 to 5 Branches</option>
                      <option value="6+ Branches">6+ Regional Cinema Chain</option>
                    </select>
                  </div>
                  <div className="form-field">
                    <label className="form-label">Screens Per Branch *</label>
                    <select className="form-select" required value={demoForm.screens} onChange={(e) => setDemoForm({ ...demoForm, screens: e.target.value })}>
                      <option value="1 Screen">1 Screen (Single Screen Theatre)</option>
                      <option value="2 Screens">2 Screens (Twin Multiplex)</option>
                      <option value="4 Screens">4 Screens (Multiplex Pro)</option>
                      <option value="5+ Screens">5+ Screens (Mega Multiplex)</option>
                    </select>
                  </div>
                  <div className="form-field">
                    <label className="form-label">Preferred Demo Date &amp; Time *</label>
                    <input type="datetime-local" className="form-input" required value={demoForm.dateTime} onChange={(e) => setDemoForm({ ...demoForm, dateTime: e.target.value })} />
                  </div>
                  <div className="form-field full">
                    <label className="form-label">Additional Operational Requirements / Current Software</label>
                    <textarea className="form-textarea" placeholder="Tell us about your current ticketing software, thermal printer models, or any specific questions..." value={demoForm.requirements} onChange={(e) => setDemoForm({ ...demoForm, requirements: e.target.value })} />
                  </div>
                  {demoError && (
                    <div className="form-field full" style={{ color: '#b91c1c', fontWeight: 700, fontSize: 13 }}>
                      {demoError}
                    </div>
                  )}
                  <button type="submit" disabled={demoSubmitting} className="btn-submit-demo">
                    <span>{demoSubmitting ? 'Submitting...' : '🚀 Submit Demo Request & Generate Sales Enquiry'}</span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="demo-success-card" style={{ display: 'block' }}>
                <div style={{ fontSize: 36, marginBottom: 8 }}>🎉</div>
                <h3 style={{ fontSize: 22, fontWeight: 800, color: '#065f46' }}>Demo Request Confirmed!</h3>
                <p style={{ fontSize: 14, color: '#047857', margin: '8px auto', maxWidth: 600 }}>{demoSuccess.message}</p>
                <div style={{ background: '#ffffff', border: '1px dashed #86efac', borderRadius: 12, padding: 16, margin: '16px auto', maxWidth: 480, textAlign: 'left' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}><span>Enquiry ID:</span><strong style={{ color: 'var(--brand-orange)' }}>{demoSuccess.enquiryId}</strong></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}><span>Cinema:</span><strong>{demoSuccess.cinemaName}</strong></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}><span>Scheduled Date:</span><strong>{demoSuccess.scheduledDate}</strong></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Status:</span><span style={{ color: '#059669', fontWeight: 800 }}>● Sales Team Dispatched</span></div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'center', gap: 12, marginTop: 16, flexWrap: 'wrap' }}>
                  <a href="https://wa.me/919825012345?text=Hello%20Royal%20Cinema%20ERP%2C%20I%20have%20submitted%20a%20demo%20request." target="_blank" rel="noreferrer" className="btn-demo-primary" style={{ background: '#25D366', boxShadow: 'none' }}>
                    <span>💬 Chat Directly on WhatsApp</span>
                  </a>
                  <Link to="/erp" className="btn-login"><span>Explore Client Portal &rarr;</span></Link>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ABOUT & CONTACT SECTION */}
      <section className="about-contact-sec" id="about">
        <div className="container">
          <div className="about-contact-grid">
            <div className="info-card">
              <span className="badge-pill">About Us</span>
              <h3 style={{ fontSize: 24, fontWeight: 800, margin: '12px 0 10px' }}>Empowering Modern Cinema Theatres</h3>
              <p style={{ fontSize: 14, color: 'var(--ink-600)', lineHeight: 1.6, marginBottom: 14 }}>
                Royal Cinema ERP was built with a single objective: to liberate independent cinema operators and multiplexes from brittle, expensive legacy ticketing systems.
              </p>
              <p style={{ fontSize: 14, color: 'var(--ink-600)', lineHeight: 1.6, marginBottom: 20 }}>
                Our centralized cloud SaaS architecture provides complete operational tenant isolation, statutory GST compliance (SAC 999632), and zero per-ticket commissions, ensuring that cinema owners keep what they earn.
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, borderTop: '1px solid var(--border-subtle)', paddingTop: 16 }}>
                <div>
                  <div style={{ fontSize: 24, fontWeight: 900, color: 'var(--brand-orange)' }}>99.9%</div>
                  <small style={{ color: 'var(--ink-600)', fontWeight: 600 }}>Cloud Uptime SLA</small>
                </div>
                <div>
                  <div style={{ fontSize: 24, fontWeight: 900, color: 'var(--ink-900)' }}>&lt; 3 Sec</div>
                  <small style={{ color: 'var(--ink-600)', fontWeight: 600 }}>POS Ticket Print Time</small>
                </div>
              </div>
            </div>

            <div className="info-card" id="contact">
              <span className="badge-pill">Get In Touch</span>
              <h3 style={{ fontSize: 24, fontWeight: 800, margin: '12px 0 10px' }}>Sales Enquiries &amp; 24/7 Support</h3>
              <p style={{ fontSize: 14, color: 'var(--ink-600)', lineHeight: 1.6, marginBottom: 14 }}>
                Have questions about hardware compatibility, multiple branches, or custom integrations? Our engineering and sales team is ready to assist.
              </p>
              <div className="contact-item">
                <div className="contact-icon">📞</div>
                <div>
                  <small style={{ fontSize: 11, color: 'var(--ink-400)', textTransform: 'uppercase', fontWeight: 800 }}>Phone Hotline</small>
                  <div style={{ fontWeight: 800 }}>+91 98250 12345</div>
                </div>
              </div>
              <div className="contact-item">
                <div className="contact-icon">💬</div>
                <div>
                  <small style={{ fontSize: 11, color: 'var(--ink-400)', textTransform: 'uppercase', fontWeight: 800 }}>WhatsApp Support</small>
                  <div style={{ fontWeight: 800 }}>+91 98250 12345 (Instant Reply)</div>
                </div>
              </div>
              <div className="contact-item">
                <div className="contact-icon">✉️</div>
                <div>
                  <small style={{ fontSize: 11, color: 'var(--ink-400)', textTransform: 'uppercase', fontWeight: 800 }}>Sales Email</small>
                  <div style={{ fontWeight: 800 }}>sales@royalcinema.in</div>
                </div>
              </div>
              <div className="contact-item">
                <div className="contact-icon">📍</div>
                <div>
                  <small style={{ fontSize: 11, color: 'var(--ink-400)', textTransform: 'uppercase', fontWeight: 800 }}>Headquarters</small>
                  <div style={{ fontWeight: 800 }}>Highway Crossroad Commercial Complex, Palanpur, Gujarat 385001</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ ACCORDION */}
      <section className="faq-sec" id="faq">
        <div className="container">
          <div className="text-center">
            <span className="badge-pill">Common Questions</span>
            <h2 className="sec-title" style={{ marginTop: 10 }}>Frequently Asked Questions</h2>
            <p className="sec-sub">Everything you need to know about Royal Cinema ERP hardware, pricing, and installation.</p>
          </div>
          <div className="faq-list">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div key={item.q} className={`faq-item ${isOpen ? 'open' : ''}`}>
                  <button type="button" className="faq-question" onClick={() => setOpenFaqIdx(isOpen ? -1 : idx)}>
                    <span>{item.q}</span>
                    <span className="faq-icon">+</span>
                  </button>
                  <div className="faq-answer">{item.a}</div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* FOOTER */}
      <footer className="site-footer">
        <div className="container">
          <div className="footer-grid">
            <div className="footer-col">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                <img src="/arteyssa-symbol.png" alt="Arteyssa IT Solutions" style={{ width: 36, height: 36, display: 'inline-block' }} />
                <strong style={{ fontSize: 16, fontFamily: 'var(--font-display)' }}>ROYAL CINEMA ERP</strong>
              </div>
              <p style={{ fontSize: 13, color: '#a89e9e', lineHeight: 1.6, maxWidth: 320, marginBottom: 16 }}>
                The complete multi-tenant cinema management cloud SaaS. Trusted by single-screen theatres, twin multiplexes and regional cinema chains.
              </p>
              <span style={{ fontSize: 11, background: '#2a2020', color: '#fed7aa', padding: '4px 10px', borderRadius: 6, fontWeight: 700 }}>
                GSTIN: 24AAAPC1234H1ZV · Palanpur, India
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 14, paddingTop: 12, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                <img src="/arteyssa-symbol.png" alt="Arteyssa IT Solutions" style={{ width: 30, height: 30, objectFit: 'contain', background: 'rgba(255,255,255,0.95)', borderRadius: 8, padding: 3, flexShrink: 0 }} />
                <div style={{ lineHeight: 1.15 }}>
                  <div style={{ fontSize: '12.5px', fontWeight: 800, letterSpacing: '0.06em', color: '#f8fafc' }}>ARTEYSSA</div>
                  <div style={{ fontSize: '9.5px', fontWeight: 700, letterSpacing: '0.14em', color: 'var(--gold-bright)' }}>IT SOLUTIONS · PARENT DEVELOPER</div>
                </div>
              </div>
            </div>

            <div className="footer-col">
              <h4>Product</h4>
              <ul className="footer-links">
                <li><a href="#features">Ticket Booking</a></li>
                <li><a href="#features">Counter POS</a></li>
                <li><a href="#features">F&amp;B Concessions</a></li>
                <li><a href="#features">Command Center</a></li>
                <li><a href="#pricing">Pricing Plans</a></li>
              </ul>
            </div>

            <div className="footer-col">
              <h4>Solutions</h4>
              <ul className="footer-links">
                <li><a href="#solutions">Single-Screen Cinemas</a></li>
                <li><a href="#solutions">Multiplex Theatres</a></li>
                <li><a href="#solutions">Multi-Branch Chains</a></li>
                <li><a href="#how-it-works">How It Works</a></li>
                <li><a href="#demo">Book a Demo</a></li>
              </ul>
            </div>

            <div className="footer-col">
              <h4>Legal &amp; Account</h4>
              <ul className="footer-links">
                <li><Link to="/erp">Client Login</Link></li>
                <li><button type="button" style={{ background: 'none', border: 'none', color: 'inherit', padding: 0 }} onClick={() => setPolicyType('privacy')}>Privacy Policy</button></li>
                <li><button type="button" style={{ background: 'none', border: 'none', color: 'inherit', padding: 0 }} onClick={() => setPolicyType('terms')}>Terms &amp; Conditions</button></li>
                <li><button type="button" style={{ background: 'none', border: 'none', color: 'inherit', padding: 0 }} onClick={() => setPolicyType('refund')}>Refund Policy</button></li>
                <li><Link to="/legal-centre">Legal &amp; Compliance Centre</Link></li>
                <li><a href="#contact">Contact Support</a></li>
              </ul>
            </div>
          </div>

          <div className="footer-bottom">
            <div>&copy; 2026 Royal Cinema ERP Cloud SaaS. All rights reserved.</div>
            <div style={{ display: 'flex', gap: 16 }}>
              <span>ISO 27001 &bull; 99.9% Uptime SLA</span>
              <span>DPDP Compliant</span>
              <span>Made for Cinema Operators</span>
            </div>
          </div>
        </div>
      </footer>

      <Modal open={Boolean(walkthroughFeature)} onClose={() => setWalkthroughFeature(null)} title={walkthroughFeature?.title || 'Module Walkthrough'}>
        {walkthroughFeature && (
          <div className="space-y-3 text-sm text-royal-ink">
            <p>{walkthroughFeature.desc}</p>
            <ul className="list-disc pl-5 space-y-1">
              {walkthroughFeature.bullets.map((b) => <li key={b}>{b}</li>)}
            </ul>
            <div className="pt-2 flex gap-2">
              <Link to="/erp" className="btn-demo-primary" style={{ padding: '8px 14px', borderRadius: 8 }}>Open Live ERP</Link>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(policyType)}
        onClose={() => setPolicyType(null)}
        title={policyType === 'privacy' ? 'Privacy Policy' : policyType === 'terms' ? 'Terms & Conditions' : 'Refund Policy'}
      >
        <div className="space-y-3 text-sm text-royal-ink">
          <p>
            {policyType === 'privacy'
              ? 'Arteyssa IT Solutions processes tenant, cinema booking, and billing records strictly under DPDP Act 2023 guidelines with full tenant isolation.'
              : policyType === 'terms'
                ? 'Subscriptions are licensed per physical cinema branch according to the selected screen tier (1 Screen ₹35,000/year, 2 Screens ₹60,000/year, 4+ Screens Custom).'
                : 'Annual and monthly SaaS subscriptions can be cancelled or managed from the Client Portal. Historical invoices and statutory GST records are preserved.'}
          </p>
          <Link to="/legal-centre" className="btn-login" style={{ display: 'inline-flex' }}>Open Full Legal &amp; Compliance Centre &rarr;</Link>
        </div>
      </Modal>
    </div>
  );
};
