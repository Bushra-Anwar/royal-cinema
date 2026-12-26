import React, { useEffect, useState } from 'react';
import { royalFetch } from '../../api/royalApiClient';
import { Button, Container, Navbar } from '../../components/ui';

interface CentralPlan {
  id: string;
  planName: string;
  screenLimit: number;
  annualPrice: number | null;
  monthlyPrice?: number | null;
  yearlyDiscountPercent?: number;
  contactForPricing?: boolean;
  badge?: string;
  features: string[];
}

interface PricingPayload {
  ok?: boolean;
  hasMonthlyPricing?: boolean;
  plans?: CentralPlan[];
  message?: string;
}

const NAV_ITEMS = [
  { label: 'Home', href: '/saas' },
  { label: 'Checkout', href: '/checkout' },
  { label: 'Legal & Compliance', href: '/legal-centre' }
];

export const SubscriptionPlansPage: React.FC = () => {
  const [cycle, setCycle] = useState<'Monthly' | 'Yearly'>('Yearly');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hasMonthly, setHasMonthly] = useState(false);
  const [plans, setPlans] = useState<CentralPlan[]>([]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    royalFetch<PricingPayload>('/api/saas/pricing')
      .then((res) => {
        if (cancelled) return;
        if (!res.ok || !res.json?.plans) {
          setError(res.json?.message || 'Unable to load centralized subscription pricing.');
        } else {
          setPlans(res.json.plans);
          setHasMonthly(Boolean(res.json.hasMonthlyPricing));
        }
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Network error loading pricing.');
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

  const maxDiscount = plans.reduce((acc, p) => Math.max(acc, Number(p.yearlyDiscountPercent || 0)), 0);

  return (
    <div className="min-h-dvh flex flex-col bg-royal-cream text-royal-ink">
      <Navbar
        brandTitle="ARTEYSSA IT SOLUTIONS"
        brandHref="/saas"
        items={NAV_ITEMS}
        actions={
          <Button href="/erp" variant="primary" size="sm">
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
                Centralized INR pricing for single-screen cinemas and multi-branch multiplexes.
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
                {hasMonthly && maxDiscount > 0 ? `Yearly (Save ${maxDiscount}%)` : 'Yearly'}
              </Button>
            </div>
          </header>

          {loading && (
            <div className="rounded-2xl bg-white border border-royal-border p-8 text-center text-sm text-royal-ink-muted">
              Loading centralized subscription pricing...
            </div>
          )}

          {!loading && error && (
            <div className="rounded-2xl bg-red-50 border border-red-200 p-4 text-sm text-red-700">
              {error}
            </div>
          )}

          {!loading && !error && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {plans.map((plan) => {
                const priceVal = cycle === 'Yearly' ? plan.annualPrice : (plan.monthlyPrice ?? null);
                const isContactOnly = !priceVal || priceVal <= 0;
                const checkoutUrl = `/checkout?plan=${encodeURIComponent(plan.id)}&cycle=${encodeURIComponent(cycle)}&screens=${plan.screenLimit}`;
                const isPopular = plan.id === 'two_screens';

                return (
                  <article
                    key={plan.id}
                    className={`h-full flex flex-col justify-between rounded-2xl bg-white p-6 shadow-xs border ${
                      isPopular ? 'border-royal-orange ring-2 ring-royal-orange/15' : 'border-royal-border'
                    }`}
                  >
                    <div className="flex flex-col gap-3">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-lg sm:text-xl font-bold text-royal-ink">{plan.planName}</h2>
                        {isPopular && (
                          <span className="rounded-full bg-royal-orange-soft border border-royal-orange-border px-2.5 py-0.5 text-xs font-bold text-royal-orange whitespace-nowrap">
                            Popular
                          </span>
                        )}
                      </div>
                      <div className="text-3xl font-extrabold text-royal-ink tabular-nums">
                        {isContactOnly ? (
                          <span className="text-2xl text-royal-ink-muted">Contact for Pricing</span>
                        ) : (
                          <>
                            ₹{Number(priceVal).toLocaleString('en-IN')}{' '}
                            <span className="text-xs font-medium text-royal-ink-muted">/ {cycle}</span>
                          </>
                        )}
                      </div>
                      <div className="text-xs font-semibold uppercase tracking-wider text-royal-ink-muted">
                        {plan.screenLimit} Screen{plan.screenLimit > 1 ? 's' : ''} Limit
                      </div>
                      <ul className="mt-2 space-y-2 text-sm text-royal-ink/85 list-disc pl-5">
                        {plan.features.map((f) => (
                          <li key={f}>{f}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="mt-6 pt-4 border-t border-royal-border">
                      {isContactOnly ? (
                        <Button href="/saas#demo" variant="outline" fullWidthMobile className="w-full">
                          Contact / Book Demo
                        </Button>
                      ) : (
                        <Button href={checkoutUrl} variant="primary" fullWidthMobile className="w-full">
                          Choose {plan.planName}
                        </Button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </Container>
      </main>
    </div>
  );
};

export default SubscriptionPlansPage;
