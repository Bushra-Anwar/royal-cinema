import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { royalFetch } from '../../api/royalApiClient';
import { useSession } from '../../hooks/useSession';
import { Button, Modal, SidebarShell, SidebarItem } from '../../components/ui';

const CustomerBookingPage = lazy(() => import('../booking/CustomerBookingPage').then(m => ({ default: m.CustomerBookingPage })));
const FoodMenuPage = lazy(() => import('../booking/FoodMenuPage').then(m => ({ default: m.FoodMenuPage })));
const FoodPOSPage = lazy(() => import('./FoodPOSPage').then(m => ({ default: m.FoodPOSPage })));
const BoxOfficePOSPage = lazy(() => import('./BoxOfficePOSPage').then(m => ({ default: m.BoxOfficePOSPage })));
const ClientPortalPage = lazy(() => import('../saas/ClientPortalPage').then(m => ({ default: m.ClientPortalPage })));

interface OwnerKpis {
  ticketRevenue?: number;
  foodRevenue?: number;
  totalRevenue?: number;
}

const NavIcon: React.FC<{ d: string }> = ({ d }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

const WORKSPACE_ITEMS: SidebarItem[] = [
  { id: 'booking', section: 'WORKSPACES', label: 'Ticket Booking', icon: <NavIcon d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z M13 5v2 M13 17v2 M13 11v2" /> },
  { id: 'foodpos', section: 'WORKSPACES', label: 'Food POS', icon: <NavIcon d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2 M7 2v20 M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" /> },
  { id: 'foodmenu', section: 'WORKSPACES', label: 'Food Menu', icon: <NavIcon d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20" /> },
  { id: 'boxoffice', section: 'WORKSPACES', label: 'Box Office', icon: <NavIcon d="M2 7h20v10H2z M6 7v10 M18 7v10" /> },
  { id: 'portal', section: 'WORKSPACES', label: 'E-Bill & Client Portal', icon: <NavIcon d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z M8 7h8 M8 11h8 M8 15h5" /> },
  { id: 'settings', section: 'SYSTEM', label: 'Settings', icon: <NavIcon d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" /> },
  { id: 'about', section: 'SYSTEM', label: 'About', icon: <NavIcon d="M12 16v-4 M12 8h.01 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z" /> },
  { id: 'support', section: 'SYSTEM', label: 'Support', icon: <NavIcon d="M3 18v-6a9 9 0 0 1 18 0v6 M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" /> }
];

const SAAS_ITEMS: SidebarItem[] = [
  { id: 'command-center', section: 'SAAS OWNER', label: 'Owner Command Center', icon: <NavIcon d="M3 3h7v9H3z M14 3h7v5h-7z M14 12h7v9h-7z M3 16h7v5H3z" /> },
  { id: 'subscription', section: 'SAAS OWNER', label: 'Subscription', icon: <NavIcon d="M2 7h20v10H2z M2 11h20" /> },
  { id: 'saas-console', section: 'SAAS OWNER', label: 'SaaS Console', icon: <NavIcon d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /> },
  { id: 'public-website', section: 'SAAS OWNER', label: 'Public Website', icon: <NavIcon d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z M2 12h20 M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /> }
];

export const ERPShellPage: React.FC = () => {
  const navigate = useNavigate();
  const session = useSession();
  const [activeId, setActiveId] = useState<string>('booking');
  const [kpis, setKpis] = useState<OwnerKpis>({});
  const [loginForm, setLoginForm] = useState({ identifier: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('rc_erp_remember_me');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [oauthConfig, setOauthConfig] = useState<{ google?: { enabled?: boolean }; microsoft?: { enabled?: boolean } }>({});
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotStep, setForgotStep] = useState<'send' | 'reset'>('send');
  const [forgotForm, setForgotForm] = useState({ identifier: '', otp: '', newPassword: '' });
  const [forgotMsg, setForgotMsg] = useState('');
  const [demoOpen, setDemoOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [demoForm, setDemoForm] = useState({ cinemaName: '', contactName: '', phone: '', cityState: '', screenCount: '1', email: '' });
  const [demoMsg, setDemoMsg] = useState('');
  const [authMsg, setAuthMsg] = useState<string>('');
  const [settings, setSettings] = useState({
    cinemaName: '',
    branchName: '',
    currency: 'INR',
    gstMode: 'inclusive',
    orderAlerts: true
  });
  const [settingsSavedMsg, setSettingsSavedMsg] = useState<string>('');
  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [branches, setBranches] = useState<Array<{
    id?: string;
    branchId?: string;
    name?: string;
    branchName?: string;
    city?: string;
    screens?: number;
    screensCount?: number;
    status?: string;
    effectiveStatus?: string;
    isExpired?: boolean;
    subscription?: { status?: string; planName?: string; validTill?: string };
  }>>([]);
  const [branchError, setBranchError] = useState('');
  const [selectedBranchId, setSelectedBranchId] = useState(() => {
    try { return localStorage.getItem('rc_active_branch_selected') || ''; } catch { return ''; }
  });

  const isSaasOwner = session.role === 'SERVICE_PROVIDER';

  const sidebarItems = useMemo(() => {
    return isSaasOwner ? [...WORKSPACE_ITEMS, ...SAAS_ITEMS] : WORKSPACE_ITEMS;
  }, [isSaasOwner]);

  useEffect(() => {
    royalFetch<{ ok?: boolean; google?: { enabled?: boolean }; microsoft?: { enabled?: boolean } }>('/api/auth/oauth/config')
      .then((res) => {
        if (res.ok && res.json) setOauthConfig(res.json);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!session.authenticated) return;
    royalFetch<{ ok?: boolean; kpis?: OwnerKpis }>('/api/owner/analytics')
      .then((res) => {
        if (res.ok && res.json?.kpis) setKpis(res.json.kpis);
      })
      .catch(() => {});
    royalFetch<{ ok?: boolean; settings?: { cinemaName?: string; branchName?: string; currency?: string; gstMode?: string; orderAlerts?: boolean } }>('/api/client/erp-settings')
      .then((res) => {
        if (res.ok && res.json?.settings) {
          setSettings((prev) => ({
            cinemaName: res.json?.settings?.cinemaName || prev.cinemaName,
            branchName: res.json?.settings?.branchName || prev.branchName,
            currency: res.json?.settings?.currency || prev.currency,
            gstMode: res.json?.settings?.gstMode || prev.gstMode,
            orderAlerts: res.json?.settings?.orderAlerts !== false
          }));
        }
      })
      .catch(() => {});
  }, [session.authenticated]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthMsg('Signing in...');
    try {
      localStorage.setItem('rc_erp_remember_me', String(rememberMe));
    } catch {}
    const res = await royalFetch<{ ok?: boolean; role?: string; message?: string; forcePasswordReset?: boolean }>('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: loginForm.identifier.trim(),
        password: loginForm.password,
        rememberMe
      })
    });
    if (res.ok && res.json?.ok) {
      const r = String(res.json.role || '').toUpperCase();
      if (r === 'SERVICE_PROVIDER' || r === 'SUPER_ADMIN') {
        window.location.assign('/super-admin');
      } else if (r === 'FOOD_PROVIDER') {
        window.location.assign('/food');
      } else if (r === 'CASHIER') {
        window.location.assign('/counter');
      } else {
        window.location.reload();
      }
      return;
    }
    setAuthMsg(res.json?.message || 'Invalid credentials.');
  };

  const openForgotModal = () => {
    setForgotForm({ identifier: loginForm.identifier.trim(), otp: '', newPassword: '' });
    setForgotStep('send');
    setForgotMsg('');
    setForgotOpen(true);
  };

  const handleSendForgotOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotMsg('Sending 6-digit OTP...');
    const res = await royalFetch<{ ok?: boolean; message?: string; error?: string }>('/api/auth/forgot-password/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: forgotForm.identifier.trim(),
        identifier: forgotForm.identifier.trim()
      })
    });
    if (res.ok && res.json?.ok) {
      setForgotStep('reset');
      setForgotMsg(res.json.message || 'OTP sent to your registered Gmail.');
    } else {
      setForgotMsg(res.json?.error || res.json?.message || 'Unable to send OTP.');
    }
  };

  const handleResetForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotMsg('Updating password...');
    const res = await royalFetch<{ ok?: boolean; message?: string; error?: string }>('/api/auth/forgot-password/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: forgotForm.identifier.trim(),
        identifier: forgotForm.identifier.trim(),
        otp: forgotForm.otp.trim(),
        newPassword: forgotForm.newPassword
      })
    });
    if (res.ok && res.json?.ok) {
      setForgotOpen(false);
      setAuthMsg('Password updated. Please sign in with your new password.');
    } else {
      setForgotMsg(res.json?.error || res.json?.message || 'Invalid OTP or password.');
    }
  };

  const handleBookDemo = async (e: React.FormEvent) => {
    e.preventDefault();
    setDemoMsg('Submitting demo request...');
    const res = await royalFetch<{ ok?: boolean; message?: string }>('/api/saas/demo-requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cinemaName: demoForm.cinemaName,
        contactName: demoForm.contactName,
        phone: demoForm.phone,
        cityState: demoForm.cityState,
        screenCount: Number(demoForm.screenCount) || 1,
        email: demoForm.email
      })
    });
    if (res.ok && res.json?.ok) {
      setDemoMsg('Demo request submitted! Our team will confirm shortly.');
      setDemoForm({ cinemaName: '', contactName: '', phone: '', cityState: '', screenCount: '1', email: '' });
    } else {
      setDemoMsg(res.json?.message || 'Unable to submit demo request.');
    }
  };

  const handleLogout = async () => {
    await royalFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    window.location.reload();
  };

  const routeMap: Record<string, string> = {
    'command-center': '/command-center',
    subscription: '/subscription-plans',
    'saas-console': '/admin',
    'public-website': '/saas'
  };

  const handleSelect = (id: string) => {
    if (id === 'about') {
      setAboutOpen(true);
      return;
    }
    if (id === 'support') {
      setDemoMsg('');
      setDemoOpen(true);
      return;
    }
    if (routeMap[id]) {
      navigate(routeMap[id]);
      return;
    }
    setActiveId(id);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsSavedMsg('Saving to cloud...');
    const res = await royalFetch<{ ok?: boolean; error?: string; message?: string }>('/api/client/erp-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings)
    });
    if (res.ok && res.json?.ok) {
      setSettingsSavedMsg('Workspace settings saved to cloud.');
    } else {
      setSettingsSavedMsg(res.json?.error || res.json?.message || 'Failed to save workspace settings.');
    }
  };

  const fieldClass =
    'w-full min-h-[44px] rounded-xl border border-royal-border-strong bg-white px-4 py-2.5 text-sm text-royal-ink placeholder:text-royal-ink-muted focus:outline-2 focus:outline-royal-orange';

  if (!session.isLoading && !session.authenticated) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center bg-[#fbf8f3] p-4 sm:p-6">
        <div className="w-full max-w-4xl rounded-3xl overflow-hidden bg-white border border-[#eadfd4] shadow-xl grid grid-cols-1 md:grid-cols-12">
          {/* Left Dark Cinema Brand Panel */}
          <div
            className="md:col-span-5 p-7 sm:p-9 text-white flex flex-col justify-between gap-6"
            style={{ background: 'linear-gradient(155deg, #2b170b 0%, #160b06 55%, #231107 100%)' }}
          >
            <div>
              <div className="flex items-center gap-3 mb-7">
                <div className="w-10 h-10 rounded-xl bg-white p-1.5 flex items-center justify-center shrink-0">
                  <img src="/arteyssa-symbol.png" alt="Arteyssa IT Solutions" className="w-full h-full object-contain" />
                </div>
                <div>
                  <div className="text-sm font-extrabold tracking-widest text-white">ARTEYSSA</div>
                  <div className="text-[10px] font-bold tracking-[0.18em] text-amber-400">IT SOLUTIONS</div>
                </div>
              </div>

              <h1 className="font-display text-2xl sm:text-3xl font-extrabold leading-tight text-white">
                Sign in to your<br />Cinema Management Account
              </h1>
              <p className="mt-3 text-xs sm:text-sm text-amber-100/75 leading-relaxed">
                Manage ticketing, bookings, and operations with ease — all in one powerful platform.
              </p>
              <div className="mt-4 h-0.5 w-10 rounded-full bg-orange-500" />

              <div className="mt-6 grid grid-cols-3 gap-2.5 text-center">
                <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                  <div className="text-amber-400 text-base mb-1">🎟️</div>
                  <div className="text-[11px] font-semibold text-white/90 leading-tight">Ticket Booking</div>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                  <div className="text-amber-400 text-base mb-1">🍴</div>
                  <div className="text-[11px] font-semibold text-white/90 leading-tight">Food &amp; Beverage</div>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                  <div className="text-amber-400 text-base mb-1">📊</div>
                  <div className="text-[11px] font-semibold text-white/90 leading-tight">Reports &amp; Analytics</div>
                </div>
              </div>

              <div className="mt-5 rounded-2xl border border-amber-500/25 bg-white/5 p-4">
                <div className="flex items-center justify-between text-[10px] font-bold tracking-wider uppercase text-amber-400 mb-1">
                  <span>ENTERPRISE ANALYTICS</span>
                  <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">LIVE 3D</span>
                </div>
                <div className="text-xs font-bold text-white">Multi-Branch Cloud ERP &amp; Automated DCR Reports</div>
                <div className="text-[11px] text-amber-100/65 mt-1">Distributor shares, cash closing &amp; GST-ready statements in one click.</div>
              </div>
            </div>

            <div className="pt-4 border-t border-white/10 text-[11px] text-amber-100/75 flex items-center gap-2">
              <span>🏢</span>
              <span>Trusted by Cinema Businesses Across India</span>
            </div>
          </div>

          {/* Right Sign-In Form Panel */}
          <div className="md:col-span-7 p-7 sm:p-9 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-end gap-1.5 text-xs text-royal-ink-muted mb-4">
                <span>Don&apos;t have an account?</span>
                <button type="button" onClick={() => { setDemoMsg(''); setDemoOpen(true); }} className="font-bold text-royal-ink hover:text-royal-orange">
                  Book a Demo &rarr;
                </button>
              </div>

              <div className="inline-flex rounded-xl bg-[#faf6f0] border border-[#eadfd4] p-1 mb-5">
                <span className="px-4 py-1.5 rounded-lg bg-[#ea580c] text-white text-xs font-bold">Sign In</span>
                <button
                  type="button"
                  onClick={() => navigate('/subscription-plans')}
                  className="px-4 py-1.5 rounded-lg text-xs font-bold text-royal-ink-muted hover:text-royal-ink"
                >
                  Client &amp; Subscription
                </button>
              </div>

              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-royal-ink text-center">Welcome Back!</h2>
              <p className="mt-1 text-xs sm:text-sm text-royal-ink-muted text-center">Sign in to access your Arteyssa IT Solutions account</p>

              <form onSubmit={handleLogin} className="mt-5 grid grid-cols-1 gap-3.5">
                <input
                  className={fieldClass}
                  value={loginForm.identifier}
                  onChange={(e) => setLoginForm({ ...loginForm, identifier: e.target.value })}
                  placeholder="Email or Username"
                  autoComplete="username"
                  required
                />
                <div className="relative">
                  <input
                    className={`${fieldClass} pr-11`}
                    type={showPassword ? 'text' : 'password'}
                    value={loginForm.password}
                    onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                    placeholder="Password"
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    title={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-royal-ink-muted hover:text-royal-ink p-1 cursor-pointer"
                  >
                    {showPassword ? (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                        <line x1="1" y1="1" x2="23" y2="23" />
                      </svg>
                    ) : (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    )}
                  </button>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <label className="inline-flex items-center gap-2 text-royal-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="w-4 h-4 accent-royal-orange"
                    />
                    <span>Remember me</span>
                  </label>
                  <button
                    type="button"
                    onClick={openForgotModal}
                    className="font-semibold text-royal-orange hover:underline"
                  >
                    Forgot Password?
                  </button>
                </div>

                {authMsg && <p role="alert" className="text-xs font-semibold text-red-600 text-center">{authMsg}</p>}

                <Button type="submit" variant="primary" size="lg" className="w-full rounded-full">
                  Sign In &rarr;
                </Button>
              </form>

              {(oauthConfig.google?.enabled !== false || oauthConfig.microsoft?.enabled !== false) && (
                <div className="mt-4 pt-4 border-t border-royal-border">
                  <div className="text-[11px] font-semibold text-royal-ink-muted text-center mb-2.5">OR</div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {oauthConfig.google?.enabled !== false && (
                      <a
                        href="/api/auth/oauth/google/start?redirect=%2Ferp"
                        className="min-h-[42px] flex items-center justify-center gap-2 rounded-full border border-royal-border bg-white text-xs font-bold text-royal-ink hover:bg-royal-subtle"
                      >
                        Continue with Google
                      </a>
                    )}
                    {oauthConfig.microsoft?.enabled !== false && (
                      <a
                        href="/api/auth/oauth/microsoft/start?redirect=%2Ferp"
                        className="min-h-[42px] flex items-center justify-center gap-2 rounded-full border border-royal-border bg-white text-xs font-bold text-royal-ink hover:bg-royal-subtle"
                      >
                        Continue with Microsoft
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="mt-5 rounded-xl bg-[#fbf8f3] border border-[#eadfd4] px-4 py-3 flex items-center justify-between gap-2 text-xs">
              <div>
                <div className="font-bold text-royal-ink">Need Help?</div>
                <div className="text-royal-ink-muted">Our support team is here for you.</div>
              </div>
              <button
                type="button"
                onClick={() => { setDemoMsg(''); setDemoOpen(true); }}
                className="px-3 py-1.5 rounded-full border border-[#eadfd4] bg-white font-bold text-royal-ink hover:border-royal-orange"
              >
                Contact Support &rarr;
              </button>
            </div>
          </div>
        </div>

        <div className="mt-4 text-[11px] text-royal-ink-muted flex flex-wrap items-center justify-center gap-4">
          <span>🛡️ Secure &amp; Encrypted</span>
          <span>|</span>
          <span>📞 24/7 Support</span>
          <span>|</span>
          <span>Powered by Arteyssa IT Solutions</span>
        </div>

        <Modal open={forgotOpen} onClose={() => setForgotOpen(false)} title="Reset Password via Gmail">
          {forgotStep === 'send' ? (
            <form onSubmit={handleSendForgotOtp} className="space-y-3">
              <p className="text-xs text-royal-ink-muted">Enter your registered Gmail or Username to receive a 6-digit OTP.</p>
              <input
                className={fieldClass}
                value={forgotForm.identifier}
                onChange={(e) => setForgotForm({ ...forgotForm, identifier: e.target.value })}
                placeholder="Registered Gmail or Username"
                required
              />
              {forgotMsg && <p className="text-xs font-medium text-royal-orange">{forgotMsg}</p>}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setForgotOpen(false)}>Cancel</Button>
                <Button type="submit" variant="primary" size="sm">Send Gmail OTP</Button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleResetForgotPassword} className="space-y-3">
              <p className="text-xs text-royal-ink-muted">Enter the 6-digit OTP sent to <strong>{forgotForm.identifier}</strong> and your new password.</p>
              <input
                className={fieldClass}
                value={forgotForm.otp}
                onChange={(e) => setForgotForm({ ...forgotForm, otp: e.target.value })}
                placeholder="6-Digit OTP"
                required
              />
              <input
                className={fieldClass}
                type="password"
                value={forgotForm.newPassword}
                onChange={(e) => setForgotForm({ ...forgotForm, newPassword: e.target.value })}
                placeholder="New Password (min 8 chars)"
                minLength={8}
                required
              />
              {forgotMsg && <p className="text-xs font-medium text-royal-orange">{forgotMsg}</p>}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setForgotStep('send')}>Back</Button>
                <Button type="submit" variant="primary" size="sm">Reset Password</Button>
              </div>
            </form>
          )}
        </Modal>

        <Modal open={demoOpen} onClose={() => setDemoOpen(false)} title="Schedule a Live Cinema Demo">
          <form onSubmit={handleBookDemo} className="space-y-3">
            <input className={fieldClass} placeholder="Cinema / Multiplex Name *" value={demoForm.cinemaName} onChange={(e) => setDemoForm({ ...demoForm, cinemaName: e.target.value })} required />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input className={fieldClass} placeholder="Contact Name *" value={demoForm.contactName} onChange={(e) => setDemoForm({ ...demoForm, contactName: e.target.value })} required />
              <input className={fieldClass} placeholder="Phone / WhatsApp *" value={demoForm.phone} onChange={(e) => setDemoForm({ ...demoForm, phone: e.target.value })} required />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input className={fieldClass} placeholder="City & State *" value={demoForm.cityState} onChange={(e) => setDemoForm({ ...demoForm, cityState: e.target.value })} required />
              <input className={fieldClass} type="email" placeholder="Business Email" value={demoForm.email} onChange={(e) => setDemoForm({ ...demoForm, email: e.target.value })} />
            </div>
            <select className={fieldClass} value={demoForm.screenCount} onChange={(e) => setDemoForm({ ...demoForm, screenCount: e.target.value })}>
              <option value="1">1 Screen (Single Screen)</option>
              <option value="2">2 Screens (Twin Multiplex)</option>
              <option value="4">4+ Screens (Multiplex Pro)</option>
            </select>
            {demoMsg && <p className="text-xs font-medium text-royal-orange">{demoMsg}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setDemoOpen(false)}>Close</Button>
              <Button type="submit" variant="primary" size="sm">Book 15-Min Live Demo</Button>
            </div>
          </form>
        </Modal>
      </div>
    );
  }

  const openBranchModal = async () => {
    setBranchError('');
    setBranchModalOpen(true);
    const res = await royalFetch<{ ok?: boolean; branches?: typeof branches; message?: string }>('/api/client/branches');
    if (res.ok && Array.isArray(res.json?.branches)) {
      setBranches(res.json.branches);
    } else {
      setBranchError(res.json?.message || 'Unable to load cinema branches.');
    }
  };

  const activeLabel =
    activeId === 'foodpos'
      ? 'Food Counter POS'
      : activeId === 'foodmenu'
      ? 'Food Menu (QR)'
      : [...WORKSPACE_ITEMS, ...SAAS_ITEMS].find((i) => i.id === activeId)?.label || 'Ticket Booking';
  const companyLabel =
    settings.cinemaName || String(session.user?.companyName || '') || 'Arteyssa IT Solutions';
  const activeBranchLabel =
    branches.find((b) => (b.branchId || b.id) === selectedBranchId)?.branchName ||
    branches.find((b) => (b.branchId || b.id) === selectedBranchId)?.name ||
    settings.branchName ||
    'Main Branch';

  const erpHeaderBar = (
    <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-royal-border px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="font-bold text-sm sm:text-base text-royal-ink truncate">{activeLabel}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
          Cloud Synced
        </span>
        <button
          type="button"
          onClick={() => void openBranchModal()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-royal-border bg-white text-xs font-semibold text-royal-ink hover:border-royal-orange cursor-pointer"
        >
          <span>{activeBranchLabel}</span>
          <span aria-hidden="true">▾</span>
        </button>
        <button
          type="button"
          onClick={handleLogout}
          className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-royal-border bg-white text-xs font-semibold text-royal-ink hover:border-royal-orange cursor-pointer"
        >
          Lock Portal
        </button>
        <button
          type="button"
          onClick={() => { setDemoMsg(''); setDemoOpen(true); }}
          className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-royal-border bg-white text-xs font-semibold text-royal-ink hover:border-royal-orange cursor-pointer"
        >
          Support
        </button>
        <span className="hidden lg:inline-block text-xs font-semibold text-royal-ink-muted max-w-[140px] truncate px-1">
          {companyLabel}
        </span>
        <button
          type="button"
          onClick={handleLogout}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 text-xs font-semibold text-red-600 hover:bg-red-100 cursor-pointer"
        >
          Logout
        </button>
      </div>
    </div>
  );

  const isFullBleed = activeId === 'booking' || activeId === 'foodmenu' || activeId === 'foodpos' || activeId === 'boxoffice' || activeId === 'portal';

  return (
    <SidebarShell
      title="ARTEYSSA"
      subtitle=""
      brandIcon={
        <div className="w-8 h-8 rounded-xl bg-royal-orange text-white flex items-center justify-center shrink-0 shadow-xs">
          <NavIcon d="M2 7h20v10H2z M6 7v10 M18 7v10" />
        </div>
      }
      items={sidebarItems}
      activeId={activeId}
      onSelect={handleSelect}
      headerBar={erpHeaderBar}
      contentClassName={isFullBleed ? 'p-0' : 'p-4 sm:p-6 lg:p-8'}
      footer={
        <div className="space-y-1.5">
          <div className="text-[10px] text-royal-ink-muted leading-tight">Cloud POS &amp; Multi-Station</div>
          <div className="text-[11px] font-bold text-royal-ink">Arteyssa IT Solutions v0.3.2</div>
          <button
            type="button"
            onClick={() => navigate('/legal')}
            className="w-full text-left text-[11px] font-semibold text-royal-orange hover:underline cursor-pointer"
          >
            Legal &amp; Compliance Centre
          </button>
        </div>
      }
    >
      {activeId === 'booking' ? (
        <Suspense fallback={<div className="p-8 text-sm text-royal-ink-muted">Loading Ticket Booking...</div>}>
          <CustomerBookingPage />
        </Suspense>
      ) : activeId === 'foodpos' ? (
        <Suspense fallback={<div className="p-8 text-sm text-royal-ink-muted">Loading Food Counter POS...</div>}>
          <FoodPOSPage embedded />
        </Suspense>
      ) : activeId === 'foodmenu' ? (
        <Suspense fallback={<div className="p-8 text-sm text-royal-ink-muted">Loading Food Menu...</div>}>
          <FoodMenuPage embedded />
        </Suspense>
      ) : activeId === 'boxoffice' ? (
        <Suspense fallback={<div className="p-8 text-sm text-royal-ink-muted">Loading Box Office...</div>}>
          <BoxOfficePOSPage embedded />
        </Suspense>
      ) : activeId === 'portal' ? (
        <Suspense fallback={<div className="p-8 text-sm text-royal-ink-muted">Loading E-Bill &amp; Client Portal...</div>}>
          <ClientPortalPage embedded />
        </Suspense>
      ) : (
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
              <Button type="button" variant="outline" size="sm" onClick={() => void openBranchModal()}>
                Switch Branch
              </Button>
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
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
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
                  <option value="inclusive">GST Inclusive Pricing</option>
                  <option value="exclusive">GST Exclusive Pricing</option>
                </select>
              </div>
            </div>

            <div className="pt-2 border-t border-royal-border">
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
      )}

      <Modal open={branchModalOpen} onClose={() => setBranchModalOpen(false)} title="Select Cinema Branch to Launch">
        <div className="space-y-3">
          {branchError && <p className="text-xs font-medium text-red-600">{branchError}</p>}
          {branches.length === 0 && !branchError ? (
            <p className="text-sm text-royal-ink-muted">No branches found for this cinema account.</p>
          ) : (
            <div className="space-y-2.5">
              {branches.map((b) => {
                const brId = b.branchId || b.id || '';
                const brName = b.branchName || b.name || b.city || 'Main Branch';
                const rawStatus = String(b.subscription?.status || b.effectiveStatus || b.status || 'Active').trim().toLowerCase();
                const isAct = !b.isExpired && rawStatus === 'active';
                const isCurrent = brId === selectedBranchId;
                return (
                  <div
                    key={brId || brName}
                    className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                      isAct ? 'bg-white border-royal-border' : 'bg-red-50 border-red-200'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <strong className="text-sm text-royal-ink">{brName}</strong>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                            isAct ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {isAct ? 'ACTIVE' : 'EXPIRED'}
                        </span>
                      </div>
                      <div className="text-xs text-royal-ink-muted mt-0.5">
                        {b.city || 'India'} · {b.screens || b.screensCount || 1} Screens · Valid till: {b.subscription?.validTill || 'N/A'}
                      </div>
                    </div>
                    {isAct ? (
                      <Button
                        type="button"
                        size="sm"
                        variant={isCurrent ? 'primary' : 'outline'}
                        onClick={() => {
                          setSelectedBranchId(brId);
                          try { localStorage.setItem('rc_active_branch_selected', brId); } catch {}
                          setBranchModalOpen(false);
                        }}
                      >
                        {isCurrent ? 'Selected' : 'Switch Branch'}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setBranchModalOpen(false);
                          navigate('/portal');
                        }}
                      >
                        Renew Branch &rarr;
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <div className="pt-3 border-t border-royal-border flex items-center justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setBranchModalOpen(false);
                setActiveId('portal');
              }}
            >
              Open Client Portal for Branch Licenses &rarr;
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setBranchModalOpen(false)}>
              Close
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={aboutOpen} onClose={() => setAboutOpen(false)} title="About Arteyssa IT Solutions">
        <div className="space-y-2 text-sm text-royal-ink-muted">
          <p className="font-bold text-royal-ink">Arteyssa IT Solutions v0.3.2</p>
          <p>Cloud Cinema ERP, Multi-Branch Box Office, Food &amp; Beverage POS, KDS, and Client Portal.</p>
          <div className="pt-3 flex justify-end">
            <Button type="button" variant="outline" size="sm" onClick={() => setAboutOpen(false)}>
              Close
            </Button>
          </div>
        </div>
      </Modal>
    </SidebarShell>
  );
};

export default ERPShellPage;
