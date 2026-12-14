import React, { useState } from 'react';

interface PlanSpec {
  id: 'Starter' | 'Professional' | 'Enterprise';
  screens: number;
  devices: number;
  monthly: number;
  yearly: number;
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

export const SubscriptionPlansPage: React.FC = () => {
  const [cycle, setCycle] = useState<'Monthly' | 'Yearly'>('Yearly');

  return (
    <div className="rc-modern-page" style={{ maxWidth: 1120, margin: '0 auto', padding: '28px 20px' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <div>
          <h1 style={{ margin: 0 }}>Screen-Based Subscription Plans</h1>
          <p style={{ margin: '4px 0 0' }}>Transparent INR pricing for single-screen cinemas and multiplexes.</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className={cycle === 'Monthly' ? 'rc-btn-primary rc-btn-sm' : 'rc-btn-outline rc-btn-sm'}
            onClick={() => setCycle('Monthly')}
          >
            Monthly
          </button>
          <button
            type="button"
            className={cycle === 'Yearly' ? 'rc-btn-primary rc-btn-sm' : 'rc-btn-outline rc-btn-sm'}
            onClick={() => setCycle('Yearly')}
          >
            Yearly (Save 2 Months)
          </button>
        </div>
      </header>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 18 }}>
        {PLANS.map(plan => {
          const price = cycle === 'Yearly' ? plan.yearly : plan.monthly;
          const checkoutUrl = `/checkout.html?plan=${encodeURIComponent(plan.id)}&cycle=${encodeURIComponent(cycle)}&screens=${plan.screens}`;
          return (
            <article key={plan.id} className="rc-card" style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h2 style={{ margin: 0 }}>{plan.id}</h2>
              <div style={{ fontSize: 28, fontWeight: 800 }}>
                ₹{price.toLocaleString('en-IN')} <small style={{ fontSize: 13 }}>/ {cycle}</small>
              </div>
              <div style={{ fontSize: 13 }}>{plan.screens} Screen{plan.screens > 1 ? 's' : ''} · {plan.devices} Devices</div>
              <ul style={{ margin: 0, paddingLeft: 18, flex: 1 }}>
                {plan.features.map(f => <li key={f}>{f}</li>)}
              </ul>
              <a href={checkoutUrl} className="rc-btn-primary">Choose {plan.id}</a>
            </article>
          );
        })}
      </div>
    </div>
  );
};

export default SubscriptionPlansPage;
