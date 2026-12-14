import React, { useEffect, useState } from 'react';
import { royalFetch } from '../api/royalApiClient';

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

export const SaasWebsitePage: React.FC = () => {
  const [content, setContent] = useState<WebsiteContent>({});
  const [ads, setAds] = useState<AdvertisementItem[]>([]);
  const [demoForm, setDemoForm] = useState({ name: '', email: '', phone: '', cinemaName: '', screens: '2' });
  const [demoStatus, setDemoStatus] = useState<string>('');

  useEffect(() => {
    royalFetch<{ ok?: boolean; content?: WebsiteContent }>('/api/saas/website/content')
      .then((res) => { if (res.ok && res.json?.content) setContent(res.json.content); })
      .catch(() => {});
    royalFetch<{ ok?: boolean; ads?: AdvertisementItem[] }>('/api/saas/advertisements')
      .then((res) => {
        if (res.ok && Array.isArray(res.json?.ads)) {
          setAds(res.json!.ads.filter(a => a.status === 'active'));
        }
      })
      .catch(() => {});
  }, []);

  const submitDemoRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setDemoStatus('Submitting...');
    const res = await royalFetch<{ ok?: boolean; message?: string }>('/api/sales/demo-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(demoForm)
    });
    if (res.ok && res.json?.ok) {
      setDemoStatus(res.json.message || 'Demo request submitted! Our team will reach out shortly.');
      setDemoForm({ name: '', email: '', phone: '', cinemaName: '', screens: '2' });
    } else {
      setDemoStatus(res.json?.message || 'Unable to submit demo request.');
    }
  };

  return (
    <div className="rc-modern-page" style={{ maxWidth: 1120, margin: '0 auto', padding: '24px 20px' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 32 }}>
        <strong>ROYAL CINEMA ERP</strong>
        <nav style={{ display: 'flex', gap: 12 }}>
          <a href="/subscription-plans.html" className="rc-btn-outline rc-btn-sm">Pricing</a>
          <a href="/legal-centre.html" className="rc-btn-ghost rc-btn-sm">Legal</a>
          <a href="/login.html" className="rc-btn-primary rc-btn-sm">Sign In</a>
        </nav>
      </header>

      <section className="rc-card" style={{ padding: 28, marginBottom: 24 }}>
        <h1>{content.heroTitle || 'India-First Cinema Management SaaS'}</h1>
        <p>{content.heroSubtitle || 'Box Office POS, Food POS, Royal Concessions 3D QR Menu, KDS, and GST E-Billing on one unified platform.'}</p>
        <div style={{ display: 'flex', gap: 12, marginTop: 16 }}>
          <a href="/subscription-plans.html" className="rc-btn-primary">{content.ctaText || 'View Pricing Plans'}</a>
          <a href="/checkout.html" className="rc-btn-secondary">Start Subscription</a>
        </div>
      </section>

      {ads.length > 0 && (
        <section style={{ display: 'grid', gap: 12, marginBottom: 24 }}>
          {ads.map(ad => (
            <div key={ad.id} className="rc-card" style={{ padding: 16 }}>
              <strong>{ad.title}</strong>
              {ad.subtitle && <p style={{ margin: '4px 0 0' }}>{ad.subtitle}</p>}
            </div>
          ))}
        </section>
      )}

      <section className="rc-card" style={{ padding: 24 }}>
        <h2>Request a Live Demo</h2>
        <form onSubmit={submitDemoRequest} style={{ display: 'grid', gap: 12, maxWidth: 520 }}>
          <input value={demoForm.name} onChange={e => setDemoForm({ ...demoForm, name: e.target.value })} placeholder="Your Name" required />
          <input type="email" value={demoForm.email} onChange={e => setDemoForm({ ...demoForm, email: e.target.value })} placeholder="Email Address" required />
          <input value={demoForm.phone} onChange={e => setDemoForm({ ...demoForm, phone: e.target.value })} placeholder="Mobile Number" required />
          <input value={demoForm.cinemaName} onChange={e => setDemoForm({ ...demoForm, cinemaName: e.target.value })} placeholder="Cinema / Multiplex Name" required />
          <button type="submit" className="rc-btn-primary">Request Demo</button>
        </form>
        {demoStatus && <p role="status" style={{ marginTop: 10 }}>{demoStatus}</p>}
      </section>
    </div>
  );
};

export default SaasWebsitePage;
