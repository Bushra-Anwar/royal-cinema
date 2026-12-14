import React, { useState } from 'react';
import { royalFetch } from '../api/royalApiClient';

export const CheckoutPage: React.FC = () => {
  const params = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
  const [planName, setPlanName] = useState<'Starter' | 'Professional' | 'Enterprise'>(
    (['Starter', 'Professional', 'Enterprise'].includes(params.get('plan') || '') ? params.get('plan') : 'Professional') as 'Starter' | 'Professional' | 'Enterprise'
  );
  const [billingCycle, setBillingCycle] = useState<'Monthly' | 'Yearly'>(
    params.get('cycle') === 'Monthly' ? 'Monthly' : 'Yearly'
  );
  const [screensCount, setScreensCount] = useState<number>(Math.max(1, Number(params.get('screens')) || 2));
  const [form, setForm] = useState({
    ownerName: '',
    email: '',
    mobile: '',
    companyName: '',
    branchName: '',
    address: '',
    gstin: '',
    password: ''
  });
  const [resultMsg, setResultMsg] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setResultMsg('');
    try {
      const ord = await royalFetch<{ ok?: boolean; checkoutOrderToken?: string; message?: string }>('/api/checkout/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planName, billingCycle })
      });
      if (!ord.ok || !ord.json?.checkoutOrderToken) {
        setResultMsg(ord.json?.message || 'Could not initialize server checkout order.');
        return;
      }

      const reg = await royalFetch<{ ok?: boolean; invoiceNumber?: string; message?: string }>('/api/checkout/register-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          planName,
          billingCycle,
          screensCount,
          checkoutOrderToken: ord.json.checkoutOrderToken
        })
      });
      setResultMsg(reg.json?.message || (reg.ok ? 'Subscription activated!' : 'Checkout failed.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rc-modern-page" style={{ maxWidth: 680, margin: '0 auto', padding: '28px 20px' }}>
      <h1>Royal Cinema ERP — Subscription Checkout</h1>
      <form onSubmit={handleCheckout} className="rc-card" style={{ padding: 24, display: 'grid', gap: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
          <select value={planName} onChange={e => setPlanName(e.target.value as 'Starter' | 'Professional' | 'Enterprise')}>
            <option value="Starter">Starter</option>
            <option value="Professional">Professional</option>
            <option value="Enterprise">Enterprise</option>
          </select>
          <select value={billingCycle} onChange={e => setBillingCycle(e.target.value as 'Monthly' | 'Yearly')}>
            <option value="Yearly">Yearly</option>
            <option value="Monthly">Monthly</option>
          </select>
          <input type="number" min={1} value={screensCount} onChange={e => setScreensCount(Math.max(1, Number(e.target.value) || 1))} />
        </div>
        <input value={form.ownerName} onChange={e => setForm({ ...form, ownerName: e.target.value })} placeholder="Owner Full Name" required />
        <input type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} placeholder="Registered Email" required />
        <input value={form.mobile} onChange={e => setForm({ ...form, mobile: e.target.value })} placeholder="Mobile Number" required />
        <input value={form.companyName} onChange={e => setForm({ ...form, companyName: e.target.value })} placeholder="Company / Cinema Name" required />
        <input value={form.branchName} onChange={e => setForm({ ...form, branchName: e.target.value })} placeholder="First Branch Name" required />
        <input value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} placeholder="Cinema Address (City, State)" />
        <input value={form.gstin} onChange={e => setForm({ ...form, gstin: e.target.value })} placeholder="GSTIN (Optional)" />
        <input type="password" minLength={6} value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} placeholder="Account Password (min 6 chars)" required />
        <button type="submit" disabled={submitting} className="rc-btn-primary">
          {submitting ? 'Processing...' : 'Complete Verified Checkout'}
        </button>
        {resultMsg && <p role="status">{resultMsg}</p>}
      </form>
    </div>
  );
};

export default CheckoutPage;
