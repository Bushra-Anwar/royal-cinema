import React, { useEffect, useState } from 'react';
import { royalFetch } from '../../api/royalApiClient';
import { Button, Container, Modal, Navbar } from '../../components/ui';

interface WebsiteContent {
  heroTitle?: string;
  heroSubtitle?: string;
  ctaText?: string;
}

interface AdvertisementItem {
  id: string;
  title?: string;
  subtitle?: string;
  ctaLabel?: string;
  status?: string;
}

const NAV_ITEMS = [
  { label: 'About', href: '#about' },
  { label: 'Pricing', href: '/subscription-plans' },
  { label: 'Checkout', href: '/checkout' },
  { label: 'Legal & Compliance', href: '/legal-centre' }
];

const FEATURE_PILLARS = [
  {
    title: 'Box Office & Seat Layout POS',
    desc: 'Multi-counter ticketing, real-time seat locking, thermal receipt printing, and DCR reporting.'
  },
  {
    title: 'Food POS & Royal Concessions',
    desc: '3D QR seat-delivery food menu, Kitchen Display System (KDS), and GST-compliant billing.'
  },
  {
    title: 'Multi-Branch & Offline Sync',
    desc: 'Centralized MongoDB cloud ledger with resilient Windows Electron desktop counter terminals.'
  }
];

export const SaasWebsitePage: React.FC = () => {
  const [content, setContent] = useState<WebsiteContent>({});
  const [ads, setAds] = useState<AdvertisementItem[]>([]);
  const [plans, setPlans] = useState<{ id: string; planName: string; screenLimit: number; annualPrice: number | null }[]>([]);
  const [demoModalOpen, setDemoModalOpen] = useState(false);
  const [demoForm, setDemoForm] = useState({ name: '', email: '', phone: '', cinemaName: '', cityState: '', screens: '2', preferredDate: '', preferredTime: '' });
  const [demoStatus, setDemoStatus] = useState<string>('');

  useEffect(() => {
    royalFetch<{ ok?: boolean; content?: WebsiteContent }>('/api/saas/website/content')
      .then((res) => {
        if (res.ok && res.json?.content) setContent(res.json.content);
      })
      .catch(() => {});

    royalFetch<{ ok?: boolean; ads?: AdvertisementItem[] }>('/api/saas/advertisements')
      .then((res) => {
        if (res.ok && Array.isArray(res.json?.ads)) {
          setAds(res.json!.ads.filter((a) => a.status === 'active'));
        }
      })
      .catch(() => {});

    royalFetch<{ ok?: boolean; plans?: { id: string; planName: string; screenLimit: number; annualPrice: number | null }[] }>('/api/saas/pricing')
      .then((res) => {
        if (res.ok && Array.isArray(res.json?.plans)) setPlans(res.json.plans);
      })
      .catch(() => {});
  }, []);

  const submitDemoRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setDemoStatus('Submitting...');
    const res = await royalFetch<{ ok?: boolean; message?: string }>('/api/saas/demo-requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'website',
        ownerName: demoForm.name,
        email: demoForm.email,
        phone: demoForm.phone,
        cinemaName: demoForm.cinemaName,
        cityState: demoForm.cityState || 'India',
        screensPerBranch: `${demoForm.screens} Screen(s)`,
        preferredDate: demoForm.preferredDate,
        preferredTime: demoForm.preferredTime
      })
    });
    if (res.ok && res.json?.ok) {
      setDemoStatus(res.json.message || 'Your demo request has been received. Our team will review your preferred schedule and confirm your appointment.');
      setDemoForm({ name: '', email: '', phone: '', cinemaName: '', cityState: '', screens: '2', preferredDate: '', preferredTime: '' });
    } else {
      setDemoStatus(res.json?.message || 'Unable to submit demo request.');
    }
  };

  const inputClass =
    'w-full min-h-[44px] rounded-xl border border-royal-border-strong bg-white px-4 py-2.5 text-sm text-royal-ink placeholder:text-royal-ink-muted focus:outline-2 focus:outline-royal-orange';

  return (
    <div className="min-h-dvh flex flex-col bg-royal-cream text-royal-ink">
      <Navbar
        brandTitle="ARTEYSSA IT SOLUTIONS"
        brandHref="/saas"
        items={NAV_ITEMS}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => setDemoModalOpen(true)}>
              Book Demo
            </Button>
            <Button href="/login" variant="primary" size="sm">
              Sign In
            </Button>
          </>
        }
      />

      <main className="flex-1 min-w-0">
        <section className="py-12 md:py-20">
          <Container>
            <div className="rounded-2xl bg-white border border-royal-border p-6 sm:p-10 shadow-xs">
              <span className="inline-flex items-center rounded-full bg-royal-orange-soft border border-royal-orange-border px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-royal-orange">
                India-First Cinema SaaS
              </span>
              <h1 className="mt-4 font-display text-2xl sm:text-3xl font-bold tracking-tight text-royal-ink leading-tight max-w-2xl">
                {content.heroTitle || 'India-First Cinema Management SaaS'}
              </h1>
              <p className="mt-4 text-sm sm:text-base text-royal-ink-muted max-w-2xl leading-relaxed">
                {content.heroSubtitle ||
                  'Box Office POS, Food POS, Royal Concessions 3D QR Menu, KDS, and GST E-Billing on one unified platform.'}
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Button href="/subscription-plans" variant="primary" size="lg" fullWidthMobile>
                  {content.ctaText || 'View Pricing Plans'}
                </Button>
                <Button href="/checkout" variant="secondary" size="lg" fullWidthMobile>
                  Start Subscription
                </Button>
                <Button variant="outline" size="lg" fullWidthMobile onClick={() => setDemoModalOpen(true)}>
                  Request Live Demo
                </Button>
              </div>
            </div>
          </Container>
        </section>

        <section className="pb-12 md:pb-20">
          <Container>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {FEATURE_PILLARS.map((pillar) => (
                <article
                  key={pillar.title}
                  className="h-full flex flex-col justify-between rounded-2xl bg-white border border-royal-border p-6 shadow-xs"
                >
                  <div>
                    <h3 className="text-base font-bold text-royal-ink">{pillar.title}</h3>
                    <p className="mt-2 text-sm text-royal-ink-muted leading-relaxed">{pillar.desc}</p>
                  </div>
                  <div className="mt-5 pt-4 border-t border-royal-border">
                    <Button href="/subscription-plans" variant="ghost" size="sm">
                      Explore Plans
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          </Container>
        </section>

        {ads.length > 0 && (
          <section className="pb-12 md:pb-16">
            <Container>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {ads.map((ad) => (
                  <div
                    key={ad.id}
                    className="h-full flex flex-col justify-between rounded-2xl bg-royal-orange-soft border border-royal-orange-border p-5"
                  >
                    <div>
                      <strong className="text-base font-bold text-royal-ink">{ad.title}</strong>
                      {ad.subtitle && <p className="mt-1.5 text-sm text-royal-ink-muted">{ad.subtitle}</p>}
                    </div>
                  </div>
                ))}
              </div>
            </Container>
          </section>
        )}

        <section id="about" className="pb-12 md:pb-20">
          <Container>
            <div className="rounded-2xl bg-white border border-royal-border p-6 sm:p-8 shadow-xs space-y-6">
              <div>
                <h2 className="text-lg sm:text-xl font-bold text-royal-ink">About Royal Cinema ERP</h2>
                <p className="mt-2 text-sm text-royal-ink-muted max-w-3xl leading-relaxed">
                  Royal Cinema ERP is an India-first cinema management platform unifying Box Office POS, Food POS &amp;
                  Kitchen Display System (KDS), 3D Food Menu QR seat delivery, and the Owner Command Center in one
                  cloud-synced workspace.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-xl bg-royal-subtle/70 border border-royal-border p-4">
                  <h3 className="text-base font-bold text-royal-ink">Box Office POS</h3>
                  <p className="mt-1 text-sm text-royal-ink-muted">Seat locking, counter ticketing, and 80mm thermal slips.</p>
                </div>
                <div className="rounded-xl bg-royal-subtle/70 border border-royal-border p-4">
                  <h3 className="text-base font-bold text-royal-ink">Food POS &amp; KDS</h3>
                  <p className="mt-1 text-sm text-royal-ink-muted">Live menu sync, 5% GST billing, and kitchen order queues.</p>
                </div>
                <div className="rounded-xl bg-royal-subtle/70 border border-royal-border p-4">
                  <h3 className="text-base font-bold text-royal-ink">3D Food Menu QR</h3>
                  <p className="mt-1 text-sm text-royal-ink-muted">Interactive 360° concessions ordering right from cinema seats.</p>
                </div>
                <div className="rounded-xl bg-royal-subtle/70 border border-royal-border p-4">
                  <h3 className="text-base font-bold text-royal-ink">ERP Command Center</h3>
                  <p className="mt-1 text-sm text-royal-ink-muted">Multi-branch revenue, E-Billing, and device approvals.</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-royal-border">
                <Button href="/subscription-plans" variant="primary" size="sm" fullWidthMobile>
                  View Plans
                </Button>
                <Button href="/booking" variant="outline" size="sm" fullWidthMobile>
                  Ticket Booking
                </Button>
                <Button href="/legal-centre" variant="ghost" size="sm" fullWidthMobile>
                  Legal &amp; Support
                </Button>
              </div>
            </div>
          </Container>
        </section>

        <section className="pb-12 md:pb-20">
          <Container narrow>
            <div className="rounded-2xl bg-white border border-royal-border p-6 sm:p-8 shadow-xs">
              <h2 className="text-lg sm:text-xl font-bold text-royal-ink">Request a Live Demo</h2>
              <p className="mt-1 text-sm text-royal-ink-muted">
                Schedule a guided walkthrough for your cinema screens and counters.
              </p>
              <form onSubmit={submitDemoRequest} className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <input
                  className={inputClass}
                  value={demoForm.name}
                  onChange={(e) => setDemoForm({ ...demoForm, name: e.target.value })}
                  placeholder="Your Name"
                  required
                />
                <input
                  className={inputClass}
                  type="email"
                  value={demoForm.email}
                  onChange={(e) => setDemoForm({ ...demoForm, email: e.target.value })}
                  placeholder="Email Address"
                  required
                />
                <input
                  className={inputClass}
                  value={demoForm.phone}
                  onChange={(e) => setDemoForm({ ...demoForm, phone: e.target.value })}
                  placeholder="Mobile Number"
                  required
                />
                <input
                  className={inputClass}
                  value={demoForm.cinemaName}
                  onChange={(e) => setDemoForm({ ...demoForm, cinemaName: e.target.value })}
                  placeholder="Cinema / Multiplex Name"
                  required
                />
                <input
                  className={inputClass}
                  value={demoForm.cityState}
                  onChange={(e) => setDemoForm({ ...demoForm, cityState: e.target.value })}
                  placeholder="City & State"
                  required
                />
                <input
                  className={inputClass}
                  type="date"
                  value={demoForm.preferredDate}
                  onChange={(e) => setDemoForm({ ...demoForm, preferredDate: e.target.value })}
                />
                <input
                  className={inputClass}
                  type="time"
                  value={demoForm.preferredTime}
                  onChange={(e) => setDemoForm({ ...demoForm, preferredTime: e.target.value })}
                />
                <div className="sm:col-span-2 flex flex-wrap gap-3 pt-1">
                  <Button type="submit" variant="primary" fullWidthMobile>
                    Request Demo
                  </Button>
                  {plans.length > 0 && (
                    <div className="text-xs text-royal-ink-muted self-center">
                      Plans: {plans.map(p => `${p.planName} (${p.annualPrice ? '₹' + Number(p.annualPrice).toLocaleString('en-IN') + '/yr' : 'Contact for Pricing'})`).join(' · ')}
                    </div>
                  )}
                </div>
              </form>
              {demoStatus && (
                <p role="status" className="mt-3 text-sm font-medium text-royal-orange">
                  {demoStatus}
                </p>
              )}
            </div>
          </Container>
        </section>
      </main>

      <footer className="border-t border-royal-border bg-white py-8">
        <Container className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-royal-ink-muted">
          <span>© {new Date().getFullYear()} Royal Cinema ERP · India-First Multiplex Platform</span>
          <div className="flex flex-wrap gap-4">
            <a href="/subscription-plans" className="hover:text-royal-orange whitespace-nowrap">
              Pricing
            </a>
            <a href="/legal-centre" className="hover:text-royal-orange whitespace-nowrap">
              Legal &amp; Compliance
            </a>
            <a href="/login" className="hover:text-royal-orange whitespace-nowrap">
              ERP Login
            </a>
          </div>
        </Container>
      </footer>

      <Modal open={demoModalOpen} onClose={() => setDemoModalOpen(false)} title="Schedule a Live Demo">
        <form onSubmit={submitDemoRequest} className="grid grid-cols-1 gap-3.5">
          <input
            className={inputClass}
            value={demoForm.name}
            onChange={(e) => setDemoForm({ ...demoForm, name: e.target.value })}
            placeholder="Your Name"
            required
          />
          <input
            className={inputClass}
            type="email"
            value={demoForm.email}
            onChange={(e) => setDemoForm({ ...demoForm, email: e.target.value })}
            placeholder="Email Address"
            required
          />
          <input
            className={inputClass}
            value={demoForm.phone}
            onChange={(e) => setDemoForm({ ...demoForm, phone: e.target.value })}
            placeholder="Mobile Number"
            required
          />
          <input
            className={inputClass}
            value={demoForm.cinemaName}
            onChange={(e) => setDemoForm({ ...demoForm, cinemaName: e.target.value })}
            placeholder="Cinema / Multiplex Name"
            required
          />
          <div className="flex flex-wrap gap-3 pt-2">
            <Button type="submit" variant="primary" fullWidthMobile>
              Submit Request
            </Button>
            <Button variant="outline" fullWidthMobile onClick={() => setDemoModalOpen(false)}>
              Cancel
            </Button>
          </div>
          {demoStatus && (
            <p role="status" className="text-sm font-medium text-royal-orange">
              {demoStatus}
            </p>
          )}
        </form>
      </Modal>
    </div>
  );
};

export default SaasWebsitePage;
