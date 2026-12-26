import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { royalFetch } from '../../api/royalApiClient';
import { useSession } from '../../hooks/useSession';
import { Button, SidebarShell, SidebarItem } from '../../components/ui';

interface OwnerKpis {
  ticketRevenue?: number;
  foodRevenue?: number;
  totalRevenue?: number;
}

const WORKSPACE_ITEMS: SidebarItem[] = [
  { id: 'command', label: 'Owner Command Center' },
  { id: 'booking', label: 'Customer Kiosk' },
  { id: 'foodpos', label: 'Food POS' },
  { id: 'foodmenu', label: 'Food Menu' },
  { id: 'boxoffice', label: 'Box Office' },
  { id: 'portal', label: 'E-Bill & Client Portal' },
  { id: 'settings', label: 'Settings' }
];

const SAAS_ITEMS: SidebarItem[] = [
  { id: 'subscription', label: 'Subscription' },
  { id: 'saas-console', label: 'SaaS Console' },
  { id: 'public-website', label: 'Public Website' }
];

export const ERPShellPage: React.FC = () => {
  const navigate = useNavigate();
  const session = useSession();
  const [activeId, setActiveId] = useState<string>('command');
  const [kpis, setKpis] = useState<OwnerKpis>({});
  const [loginForm, setLoginForm] = useState({ username: '', password: '' });
  const [authMsg, setAuthMsg] = useState<string>('');
  const [settings, setSettings] = useState({
    cinemaName: 'Royal Cinema Palanpur',
    branchName: 'Main Multiplex · Screen 1-4',
    currency: 'INR (₹)',
    gstMode: 'Standard GST (5% F&B / 18% Tickets)',
    thermalPrint: true,
    orderAlerts: true
  });
  const [settingsSavedMsg, setSettingsSavedMsg] = useState<string>('');

  const isSaasOwner = session.role === 'SERVICE_PROVIDER';

  const sidebarItems = useMemo(() => {
    return isSaasOwner ? [...WORKSPACE_ITEMS, ...SAAS_ITEMS] : WORKSPACE_ITEMS;
  }, [isSaasOwner]);

  useEffect(() => {
    if (!session.authenticated) return;
    royalFetch<{ ok?: boolean; kpis?: OwnerKpis }>('/api/owner/analytics')
      .then((res) => {
        if (res.ok && res.json?.kpis) setKpis(res.json.kpis);
      })
      .catch(() => {});
  }, [session.authenticated]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthMsg('Signing in...');
    const res = await royalFetch<{ ok?: boolean; message?: string }>('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(loginForm)
    });
    if (res.ok && res.json?.ok) {
      window.location.reload();
    } else {
      setAuthMsg(res.json?.message || 'Invalid credentials.');
    }
  };

  const handleLogout = async () => {
    await royalFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    window.location.reload();
  };

  const routeMap: Record<string, string> = {
    booking: '/booking',
    foodpos: '/food',
    foodmenu: '/food-menu',
    boxoffice: '/counter',
    portal: '/portal',
    subscription: '/subscription-plans',
    'saas-console': '/admin',
    'public-website': '/saas'
  };

  const handleSelect = (id: string) => {
    if (routeMap[id]) {
      navigate(routeMap[id]);
      return;
    }
    setActiveId(id);
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      localStorage.setItem('rc_erp_workspace_settings', JSON.stringify(settings));
    } catch (_) {}
    setSettingsSavedMsg('Workspace settings saved.');
  };

  const fieldClass =
    'w-full min-h-[44px] rounded-xl border border-royal-border-strong bg-white px-4 py-2.5 text-sm text-royal-ink placeholder:text-royal-ink-muted focus:outline-2 focus:outline-royal-orange';

  if (!session.isLoading && !session.authenticated) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-royal-cream p-4">
        <div className="w-full max-w-md rounded-2xl bg-white border border-royal-border p-6 sm:p-8 shadow-sm">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-royal-ink">
            Royal Cinema ERP Sign In
          </h1>
          <p className="mt-1 text-sm text-royal-ink-muted">Sign in to access your cinema workspaces.</p>
          <form onSubmit={handleLogin} className="mt-5 grid grid-cols-1 gap-3.5">
            <input
              className={fieldClass}
              value={loginForm.username}
              onChange={(e) => setLoginForm({ ...loginForm, username: e.target.value })}
              placeholder="Email or Username"
              required
            />
            <input
              className={fieldClass}
              type="password"
              value={loginForm.password}
              onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
              placeholder="Password"
              required
            />
            <Button type="submit" variant="primary" size="lg" className="w-full">
              Sign In
            </Button>
          </form>
          {authMsg && <p className="mt-3 text-sm font-medium text-royal-orange">{authMsg}</p>}
        </div>
      </div>
    );
  }

  return (
    <SidebarShell
      title="ROYAL CINEMA"
      subtitle={isSaasOwner ? 'SAAS OWNER ERP' : 'WORKSPACES'}
      items={sidebarItems}
      activeId={activeId}
      onSelect={handleSelect}
      footer={
        <Button variant="outline" size="sm" className="w-full" onClick={handleLogout}>
          Logout
        </Button>
      }
    >
      <div className="max-w-7xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-royal-ink">
              {activeId === 'settings' ? 'Workspace Settings' : 'Owner Command Center'}
            </h1>
            <p className="text-sm text-royal-ink-muted">
              {activeId === 'settings'
                ? 'Configure cinema branch identity, GST & currency preferences, and POS printing/alerts.'
                : 'Unified operational overview across Box Office, Food POS, and Client Portals.'}
            </p>
          </div>
          {activeId !== 'settings' && (
            <div className="flex flex-wrap items-center gap-3">
              <Button href="/counter" variant="primary" size="sm">
                Open Box Office
              </Button>
              <Button href="/food" variant="secondary" size="sm">
                Open Food POS
              </Button>
            </div>
          )}
        </header>

        {activeId === 'settings' ? (
          <form
            onSubmit={handleSaveSettings}
            className="rounded-2xl bg-white border border-royal-border p-5 sm:p-7 shadow-xs space-y-5"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-royal-ink-muted mb-1.5">
                  Cinema Display Name
                </label>
                <input
                  className={fieldClass}
                  value={settings.cinemaName}
                  onChange={(e) => setSettings({ ...settings, cinemaName: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-royal-ink-muted mb-1.5">
                  Active Branch
                </label>
                <input
                  className={fieldClass}
                  value={settings.branchName}
                  onChange={(e) => setSettings({ ...settings, branchName: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-royal-ink-muted mb-1.5">
                  Default Currency
                </label>
                <select
                  className={fieldClass}
                  value={settings.currency}
                  onChange={(e) => setSettings({ ...settings, currency: e.target.value })}
                >
                  <option value="INR (₹)">INR (₹)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-royal-ink-muted mb-1.5">
                  Tax &amp; Invoice Preference
                </label>
                <select
                  className={fieldClass}
                  value={settings.gstMode}
                  onChange={(e) => setSettings({ ...settings, gstMode: e.target.value })}
                >
                  <option value="Standard GST (5% F&B / 18% Tickets)">Standard GST (5% F&amp;B / 18% Tickets)</option>
                  <option value="Composition / Flat Tax">Composition / Flat Tax</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-royal-border">
              <label className="min-h-[44px] flex items-center justify-between gap-3 rounded-xl border border-royal-border bg-royal-subtle/60 px-4 py-2.5 text-sm font-medium cursor-pointer">
                <span>80mm Thermal Receipt &amp; KOT Auto-Print</span>
                <input
                  type="checkbox"
                  checked={settings.thermalPrint}
                  onChange={(e) => setSettings({ ...settings, thermalPrint: e.target.checked })}
                  className="w-4 h-4 accent-royal-orange"
                />
              </label>
              <label className="min-h-[44px] flex items-center justify-between gap-3 rounded-xl border border-royal-border bg-royal-subtle/60 px-4 py-2.5 text-sm font-medium cursor-pointer">
                <span>Live Kitchen &amp; Low-Stock Order Alerts</span>
                <input
                  type="checkbox"
                  checked={settings.orderAlerts}
                  onChange={(e) => setSettings({ ...settings, orderAlerts: e.target.checked })}
                  className="w-4 h-4 accent-royal-orange"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button type="submit" variant="primary" fullWidthMobile>
                Save Workspace Settings
              </Button>
              {settingsSavedMsg && (
                <span role="status" className="text-sm font-semibold text-royal-orange">
                  {settingsSavedMsg}
                </span>
              )}
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3">
              <Button href="/subscription-plans" variant="outline" size="sm">Plans &amp; Pricing</Button>
              <Button href="/checkout" variant="primary" size="sm">Subscribe / Renew</Button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            <div className="h-full flex flex-col justify-between rounded-2xl bg-white border border-royal-border p-5">
              <span className="text-xs font-bold uppercase tracking-wider text-royal-ink-muted">Total Revenue</span>
              <span className="mt-2 text-3xl font-extrabold text-royal-ink tabular-nums">
                ₹{(kpis.totalRevenue ?? 0).toLocaleString('en-IN')}
              </span>
            </div>
            <div className="h-full flex flex-col justify-between rounded-2xl bg-white border border-royal-border p-5">
              <span className="text-xs font-bold uppercase tracking-wider text-royal-ink-muted">Box Office Sales</span>
              <span className="mt-2 text-3xl font-extrabold text-royal-orange tabular-nums">
                ₹{(kpis.ticketRevenue ?? 0).toLocaleString('en-IN')}
              </span>
            </div>
            <div className="h-full flex flex-col justify-between rounded-2xl bg-white border border-royal-border p-5">
              <span className="text-xs font-bold uppercase tracking-wider text-royal-ink-muted">Concessions F&amp;B</span>
              <span className="mt-2 text-3xl font-extrabold text-royal-ink tabular-nums">
                ₹{(kpis.foodRevenue ?? 0).toLocaleString('en-IN')}
              </span>
            </div>
            </div>
          </div>
        )}
      </div>
    </SidebarShell>
  );
};

export default ERPShellPage;
