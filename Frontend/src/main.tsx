import React, { Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes, useSearchParams } from 'react-router-dom';
import './styles/tailwind.css';
import { useSession } from './hooks/useSession';

const SaasWebsitePage = lazy(() => import('./features/saas/SaasWebsitePage').then(m => ({ default: m.SaasWebsitePage })));
const SubscriptionPlansPage = lazy(() => import('./features/saas/SubscriptionPlansPage').then(m => ({ default: m.SubscriptionPlansPage })));
const CheckoutPage = lazy(() => import('./features/saas/CheckoutPage').then(m => ({ default: m.CheckoutPage })));
const LegalCentrePage = lazy(() => import('./features/saas/LegalCentrePage').then(m => ({ default: m.LegalCentrePage })));
const ClientPortalPage = lazy(() => import('./features/saas/ClientPortalPage').then(m => ({ default: m.ClientPortalPage })));
const SuperAdminPortalPage = lazy(() => import('./features/saas/SuperAdminPortalPage').then(m => ({ default: m.SuperAdminPortalPage })));
const FoodMenuPage = lazy(() => import('./features/booking/FoodMenuPage').then(m => ({ default: m.FoodMenuPage })));
const CustomerBookingPage = lazy(() => import('./features/booking/CustomerBookingPage').then(m => ({ default: m.CustomerBookingPage })));
const ERPShellPage = lazy(() => import('./features/erp/ERPShellPage').then(m => ({ default: m.ERPShellPage })));
const BoxOfficePOSPage = lazy(() => import('./features/erp/BoxOfficePOSPage').then(m => ({ default: m.BoxOfficePOSPage })));
const FoodPOSPage = lazy(() => import('./features/erp/FoodPOSPage').then(m => ({ default: m.FoodPOSPage })));
const DcrReportPage = lazy(() => import('./features/erp/DcrReportPage').then(m => ({ default: m.DcrReportPage })));
const EInvoicePage = lazy(() => import('./features/erp/EInvoicePage').then(m => ({ default: m.EInvoicePage })));

const PageShellSkeleton: React.FC = () => (
  <div className="min-h-[60vh] w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 animate-pulse" aria-busy="true" aria-label="Loading page">
    <div className="h-8 w-56 rounded-lg bg-royal-border/50 mb-4" />
    <div className="h-4 w-80 max-w-full rounded bg-royal-border/40 mb-8" />
    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
      <div className="h-40 rounded-2xl bg-white border border-royal-border" />
      <div className="h-40 rounded-2xl bg-white border border-royal-border" />
      <div className="h-40 rounded-2xl bg-white border border-royal-border" />
    </div>
  </div>
);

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
        <Suspense fallback={<PageShellSkeleton />}>
          <Routes>
            <Route path="/subscription-plans" element={<SubscriptionPlansPage />} />
            <Route path="/subscription-plans.html" element={<SubscriptionPlansPage />} />
            <Route path="/checkout" element={<CheckoutPage />} />
            <Route path="/checkout.html" element={<CheckoutPage />} />
            <Route path="/legal" element={<LegalCentrePage />} />
            <Route path="/legal-centre" element={<LegalCentrePage />} />
            <Route path="/legal-centre.html" element={<LegalCentrePage />} />
            <Route path="/food-menu" element={<FoodMenuPage />} />
            <Route path="/food-menu.html" element={<FoodMenuPage />} />
            <Route path="/menu" element={<FoodMenuPage />} />
            <Route path="/booking" element={<CustomerBookingPage />} />
            <Route path="/movies" element={<CustomerBookingPage />} />
            <Route path="/shows" element={<CustomerBookingPage />} />
            <Route path="/workspaces/customer-ticket-booking" element={<CustomerBookingPage />} />
            <Route path="/workspaces/customer-ticket-booking.html" element={<CustomerBookingPage />} />
            <Route path="/portal" element={<ClientPortalPage />} />
            <Route path="/client-portal" element={<ClientPortalPage />} />
            <Route path="/client-portal.html" element={<ClientPortalPage />} />
            <Route path="/admin" element={<SuperAdminPortalPage />} />
            <Route path="/super-admin" element={<SuperAdminPortalPage />} />
            <Route path="/super-admin-portal" element={<SuperAdminPortalPage />} />
            <Route path="/super-admin-portal.html" element={<SuperAdminPortalPage />} />
            <Route path="/erp" element={<ERPShellPage />} />
            <Route path="/erp.html" element={<ERPShellPage />} />
            <Route path="/login" element={<ERPShellPage />} />
            <Route path="/signin" element={<ERPShellPage />} />
            <Route path="/manager" element={<ERPShellPage />} />
            <Route path="/command-center" element={<ERPShellPage />} />
            <Route path="/counter" element={<BoxOfficePOSPage />} />
            <Route path="/pos" element={<BoxOfficePOSPage />} />
            <Route path="/workspaces/city_lite_cinema_erp_multi_counter_role_login" element={<BoxOfficePOSPage />} />
            <Route path="/workspaces/city_lite_cinema_erp_multi_counter_role_login.html" element={<BoxOfficePOSPage />} />
            <Route path="/food" element={<FoodPOSPage />} />
            <Route path="/concessions" element={<FoodPOSPage />} />
            <Route path="/kitchen" element={<FoodPOSPage />} />
            <Route path="/workspaces/city_lite_f_b_counter_pos_role_login" element={<FoodPOSPage />} />
            <Route path="/workspaces/city_lite_f_b_counter_pos_role_login.html" element={<FoodPOSPage />} />
            <Route path="/dcr-report" element={<DcrReportPage />} />
            <Route path="/dcr-report.html" element={<DcrReportPage />} />
            <Route path="/e-invoice" element={<EInvoicePage />} />
            <Route path="/e-invoice.html" element={<EInvoicePage />} />
            <Route path="/saas" element={<SaasWebsitePage />} />
            <Route path="/saas-website" element={<SaasWebsitePage />} />
            <Route path="/saas-website.html" element={<SaasWebsitePage />} />
            <Route path="/website" element={<SaasWebsitePage />} />
            <Route path="*" element={<QueryAwareDefaultRoute />} />
          </Routes>
        </Suspense>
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
