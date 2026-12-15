import React, { useState } from 'react';
import { royalFetch } from '../../api/royalApiClient';
import { Button, Container, Navbar } from '../../components/ui';

const NAV_ITEMS = [
  { label: 'Home', href: '/saas' },
  { label: 'Pricing', href: '/subscription-plans' },
  { label: 'Legal & Compliance', href: '/legal-centre' }
];

export const CheckoutPage: React.FC = () => {
  const params = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
  const [planName, setPlanName] = useState<'Starter' | 'Professional' | 'Enterprise'>(
    (['Starter', 'Professional', 'Enterprise'].includes(params.get('plan') || '')
      ? params.get('plan')
      : 'Professional') as 'Starter' | 'Professional' | 'Enterprise'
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
      const ord = await royalFetch<{ ok?: boolean; checkoutOrderToken?: string; message?: string }>(
        '/api/checkout/create-order',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ planName, billingCycle })
        }
      );
      if (!ord.ok || !ord.json?.checkoutOrderToken) {
        setResultMsg(ord.json?.message || 'Could not initialize server checkout order.');
        return;
      }

      const reg = await royalFetch<{ ok?: boolean; invoiceNumber?: string; message?: string }>(
        '/api/checkout/register-checkout',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...form,
            planName,
            billingCycle,
            screensCount,
            checkoutOrderToken: ord.json.checkoutOrderToken
          })
        }
      );
      setResultMsg(reg.json?.message || (reg.ok ? 'Subscription activated!' : 'Checkout failed.'));
    } finally {
      setSubmitting(false);
    }
  };

  const fieldClass =
    'w-full min-h-[44px] rounded-xl border border-royal-border-strong bg-white px-4 py-2.5 text-sm text-royal-ink placeholder:text-royal-ink-muted focus:outline-2 focus:outline-royal-orange';

  return (
    <div className="min-h-dvh flex flex-col bg-royal-cream text-royal-ink">
      <Navbar
        brandTitle="ROYAL CINEMA ERP"
        brandHref="/saas"
        items={NAV_ITEMS}
        actions={
          <Button href="/login" variant="primary" size="sm">
            Sign In
          </Button>
        }
      />

      <main className="flex-1 min-w-0 py-12 md:py-16">
        <Container narrow>
          <div className="mb-6">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-royal-ink">
              Royal Cinema ERP — Subscription Checkout
            </h1>
            <p className="mt-1.5 text-sm text-royal-ink-muted">
              Complete your verified cinema onboarding and activate your subscription.
            </p>
          </div>

          <form
            onSubmit={handleCheckout}
            className="rounded-2xl bg-white border border-royal-border p-5 sm:p-8 shadow-xs grid grid-cols-1 gap-4"
          >
            <h2 className="text-lg sm:text-xl font-bold text-royal-ink">1. Plan &amp; Screen Configuration</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                className={fieldClass}
                value={planName}
                onChange={(e) => setPlanName(e.target.value as 'Starter' | 'Professional' | 'Enterprise')}
                aria-label="Subscription Plan"
              >
                <option value="Starter">Starter</option>
                <option value="Professional">Professional</option>
                <option value="Enterprise">Enterprise</option>
              </select>
              <select
                className={fieldClass}
                value={billingCycle}
                onChange={(e) => setBillingCycle(e.target.value as 'Monthly' | 'Yearly')}
                aria-label="Billing Cycle"
              >
                <option value="Yearly">Yearly</option>
                <option value="Monthly">Monthly</option>
              </select>
              <input
                className={fieldClass}
                type="number"
                min={1}
                value={screensCount}
                onChange={(e) => setScreensCount(Math.max(1, Number(e.target.value) || 1))}
                aria-label="Screens Count"
              />
            </div>

            <h2 className="text-lg sm:text-xl font-bold text-royal-ink pt-2">2. Owner &amp; Cinema Details</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <input
                className={fieldClass}
                value={form.ownerName}
                onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
                placeholder="Owner Full Name"
                required
              />
              <input
                className={fieldClass}
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="Registered Email"
                required
              />
              <input
                className={fieldClass}
                value={form.mobile}
                onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                placeholder="Mobile Number"
                required
              />
              <input
                className={fieldClass}
                value={form.companyName}
                onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                placeholder="Company / Cinema Name"
                required
              />
              <input
                className={fieldClass}
                value={form.branchName}
                onChange={(e) => setForm({ ...form, branchName: e.target.value })}
                placeholder="First Branch Name"
                required
              />
              <input
                className={fieldClass}
                value={form.gstin}
                onChange={(e) => setForm({ ...form, gstin: e.target.value })}
                placeholder="GSTIN (Optional)"
              />
            </div>

            <input
              className={fieldClass}
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="Cinema Address (City, State)"
            />
            <input
              className={fieldClass}
              type="password"
              minLength={6}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              placeholder="Account Password (min 6 chars)"
              required
            />

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button type="submit" disabled={submitting} variant="primary" size="lg" fullWidthMobile>
                {submitting ? 'Processing...' : 'Complete Verified Checkout'}
              </Button>
              <Button href="/subscription-plans" variant="outline" size="lg" fullWidthMobile>
                Compare Plans
              </Button>
            </div>

            {resultMsg && (
              <p role="status" className="text-sm font-semibold text-royal-orange pt-1">
                {resultMsg}
              </p>
            )}
          </form>
        </Container>
      </main>
    </div>
  );
};

export default CheckoutPage;
