import React from 'react';
import { createRoot } from 'react-dom/client';
import { SaasWebsitePage } from './pages/SaasWebsitePage';
import { SubscriptionPlansPage } from './pages/SubscriptionPlansPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { LegalCentrePage } from './pages/LegalCentrePage';
import { useSession } from './hooks/useSession';

const ModernPilotShell: React.FC = () => {
  const page = new URLSearchParams(window.location.search).get('page') || 'saas';
  const session = useSession();

  return (
    <div>
      {!session.isLoading && session.authenticated && (
        <div style={{ padding: '6px 16px', background: '#fff7ed', borderBottom: '1px solid #fed7aa', fontSize: 12 }}>
          Signed in ({session.role})
        </div>
      )}
      {page === 'plans' && <SubscriptionPlansPage />}
      {page === 'checkout' && <CheckoutPage />}
      {page === 'legal' && <LegalCentrePage />}
      {page === 'saas' && <SaasWebsitePage />}
    </div>
  );
};

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(<ModernPilotShell />);
}
