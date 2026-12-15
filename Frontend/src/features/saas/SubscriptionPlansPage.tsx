import React, { useState } from 'react';
import { Button, Container, Navbar } from '../../components/ui';

interface PlanSpec {
  id: 'Starter' | 'Professional' | 'Enterprise';
  screens: number;
  devices: number;
  monthly: number;
  yearly: number;
  popular?: boolean;
  features: string[];
}

const PLANS: PlanSpec[] = [
  {
    id: 'Starter',
    screens: 1,
    devices: 2,
    monthly: 999,
    yearly: 9999,
    features: ['1 Screen Seat Layout', 'Box Office POS', 'E-Bill & GST Invoices', '2 Counter Devices']
  },
  {
    id: 'Professional',
    screens: 2,
    devices: 4,
    monthly: 1699,
    yearly: 16999,
    popular: true,
    features: ['2 Screens', 'Box Office + Food POS', 'Royal Concessions QR Menu & KDS', '4 Counter Devices']
  },
  {
    id: 'Enterprise',
    screens: 4,
    devices: 8,
    monthly: 2499,
    yearly: 24999,
    features: ['4+ Screens Multiplex', 'All ERP & Analytics Modules', 'Multi-Branch Control', '8 Counter Devices']
  }
];

const NAV_ITEMS = [
  { label: 'Home', href: '/saas' },
  { label: 'Checkout', href: '/checkout' },
  { label: 'Legal & Compliance', href: '/legal-centre' }
];

export const SubscriptionPlansPage: React.FC = () => {
  const [cycle, setCycle] = useState<'Monthly' | 'Yearly'>('Yearly');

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

      <main className="flex-1 min-w-0 py-12 md:py-20">
        <Container>
          <header className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-royal-ink">
                Screen-Based Subscription Plans
              </h1>
              <p className="mt-2 text-sm text-royal-ink-muted max-w-2xl">
                Transparent INR pricing for single-screen cinemas and multi-branch multiplexes.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant={cycle === 'Monthly' ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setCycle('Monthly')}
              >
                Monthly
              </Button>
              <Button
                variant={cycle === 'Yearly' ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setCycle('Yearly')}
              >
                Yearly (Save 2 Months)
              </Button>
            </div>
          </header>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {PLANS.map((plan) => {
              const price = cycle === 'Yearly' ? plan.yearly : plan.monthly;
              const checkoutUrl = `/checkout?plan=${encodeURIComponent(plan.id)}&cycle=${encodeURIComponent(cycle)}&screens=${plan.screens}`;
              return (
                <article
                  key={plan.id}
                  className={`h-full flex flex-col justify-between rounded-2xl bg-white p-6 shadow-xs border ${
                    plan.popular ? 'border-royal-orange ring-2 ring-royal-orange/15' : 'border-royal-border'
                  }`}
                >
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-lg sm:text-xl font-bold text-royal-ink">{plan.id}</h2>
                      {plan.popular && (
                        <span className="rounded-full bg-royal-orange-soft border border-royal-orange-border px-2.5 py-0.5 text-xs font-bold text-royal-orange whitespace-nowrap">
                          Most Popular
                        </span>
                      )}
                    </div>
                    <div className="text-3xl font-extrabold text-royal-ink tabular-nums">
                      ₹{price.toLocaleString('en-IN')}{' '}
                      <span className="text-xs font-medium text-royal-ink-muted">/ {cycle}</span>
                    </div>
                    <div className="text-xs font-semibold uppercase tracking-wider text-royal-ink-muted">
                      {plan.screens} Screen{plan.screens > 1 ? 's' : ''} · {plan.devices} Devices
                    </div>
                    <ul className="mt-2 space-y-2 text-sm text-royal-ink/85 list-disc pl-5">
                      {plan.features.map((f) => (
                        <li key={f}>{f}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-6 pt-4 border-t border-royal-border">
                    <Button href={checkoutUrl} variant="primary" fullWidthMobile className="w-full">
                      Choose {plan.id}
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        </Container>
      </main>
    </div>
  );
};

export default SubscriptionPlansPage;
