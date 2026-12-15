import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes, useSearchParams } from 'react-router-dom';
import './styles/tailwind.css';
import { SaasWebsitePage } from './features/saas/SaasWebsitePage';
import { SubscriptionPlansPage } from './features/saas/SubscriptionPlansPage';
import { CheckoutPage } from './features/saas/CheckoutPage';
import { LegalCentrePage } from './features/saas/LegalCentrePage';
import { ClientPortalPage } from './features/saas/ClientPortalPage';
import { SuperAdminPortalPage } from './features/saas/SuperAdminPortalPage';
import { FoodMenuPage, CustomerBookingPage } from './features/booking';
import { ERPShellPage } from './features/erp/ERPShellPage';
import { BoxOfficePOSPage } from './features/erp/BoxOfficePOSPage';
import { FoodPOSPage } from './features/erp/FoodPOSPage';
import { useSession } from './hooks/useSession';

const QueryAwareDefaultRoute: React.FC = () => {
  const [params] = useSearchParams();
  const page = params.get('page') || 'saas';
  if (page === 'plans') return <SubscriptionPlansPage />;
  if (page === 'checkout') return <CheckoutPage />;
  if (page === 'legal') return <LegalCentrePage />;
  if (page === 'food-menu') return <FoodMenuPage />;
  if (page === 'booking') return <CustomerBookingPage />;
  if (page === 'portal') return <ClientPortalPage />;
  if (page === 'admin') return <SuperAdminPortalPage />;
  if (page === 'erp') return <ERPShellPage />;
  if (page === 'boxoffice') return <BoxOfficePOSPage />;
  if (page === 'foodpos') return <FoodPOSPage />;
  return <SaasWebsitePage />;
};

const ModernPilotShell: React.FC = () => {
  const session = useSession();

  return (
    <div className="min-h-dvh w-full flex flex-col bg-royal-cream text-royal-ink">
      {!session.isLoading && session.authenticated && (
        <div className="px-4 py-1.5 bg-royal-orange-soft border-b border-royal-orange-border text-xs font-medium">
          Signed in ({session.role})
        </div>
      )}
      <div className="flex-1 min-w-0 w-full flex flex-col">
        <Routes>
          <Route path="/subscription-plans" element={<SubscriptionPlansPage />} />
          <Route path="/checkout" element={<CheckoutPage />} />
          <Route path="/legal" element={<LegalCentrePage />} />
          <Route path="/legal-centre" element={<LegalCentrePage />} />
          <Route path="/food-menu" element={<FoodMenuPage />} />
          <Route path="/menu" element={<FoodMenuPage />} />
          <Route path="/booking" element={<CustomerBookingPage />} />
          <Route path="/movies" element={<CustomerBookingPage />} />
          <Route path="/shows" element={<CustomerBookingPage />} />
          <Route path="/portal" element={<ClientPortalPage />} />
          <Route path="/client-portal" element={<ClientPortalPage />} />
          <Route path="/admin" element={<SuperAdminPortalPage />} />
          <Route path="/super-admin" element={<SuperAdminPortalPage />} />
          <Route path="/erp" element={<ERPShellPage />} />
          <Route path="/login" element={<ERPShellPage />} />
          <Route path="/signin" element={<ERPShellPage />} />
          <Route path="/manager" element={<ERPShellPage />} />
          <Route path="/command-center" element={<ERPShellPage />} />
          <Route path="/counter" element={<BoxOfficePOSPage />} />
          <Route path="/pos" element={<BoxOfficePOSPage />} />
          <Route path="/food" element={<FoodPOSPage />} />
          <Route path="/concessions" element={<FoodPOSPage />} />
          <Route path="/kitchen" element={<FoodPOSPage />} />
          <Route path="/saas" element={<SaasWebsitePage />} />
          <Route path="/saas-website" element={<SaasWebsitePage />} />
          <Route path="*" element={<QueryAwareDefaultRoute />} />
        </Routes>
      </div>
    </div>
  );
};

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <BrowserRouter>
      <ModernPilotShell />
    </BrowserRouter>
  );
}
