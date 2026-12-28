import React, { useCallback, useEffect, useState } from 'react';
import { royalFetch } from '../../api/royalApiClient';
import { Button, Modal, ResponsiveTable, SidebarShell, type SidebarItem } from '../../components/ui';

interface ClientRow {
  id: string;
  name?: string;
  email?: string;
  phone?: string;
  status?: string;
  subscription?: { planName?: string; status?: string; validTill?: string };
}

interface DeviceRequestRow {
  id: string;
  companyName?: string;
  userEmail?: string;
  deviceFingerprint?: string;
  status?: string;
}

interface CancelRequestRow {
  id: string;
  companyId?: string;
  companyName?: string;
  reason?: string;
  cancellationStatus?: string;
}

interface PaymentRow {
  paymentId: string;
  applicationId: string;
  companyName: string;
  customerContact?: string;
  planName: string;
  screenCount: number;
  amount: number;
  taxAmount?: number;
  paymentMethod: string;
  transactionRef?: string;
  receivingAccount?: string;
  status: string;
  verificationLabel?: string;
  invoiceNumber?: string;
  sourceDetails?: { payerName?: string; payerUpiId?: string; senderName?: string; senderBankName?: string; collectorName?: string };
  reconciliation?: { matched?: boolean; statementRef?: string };
}

interface DemoRow {
  id: string;
  requestId?: string;
  source?: string;
  cinemaName: string;
  contactName: string;
  email?: string;
  phone: string;
  cityState?: string;
  preferredDate?: string;
  preferredTime?: string;
  confirmedDate?: string;
  confirmedTime?: string;
  status: string;
  outcome?: string;
}

interface TrialRow {
  trialId: string;
  companyId: string;
  companyName: string;
  days: number;
  startDate: string;
  expiryDate: string;
  screenLimit: number;
  computedStatus: string;
}

const SIDEBAR_ITEMS: SidebarItem[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'pricing', label: 'Pricing & Plans' },
  { id: 'paymentSettings', label: 'Payment Settings' },
  { id: 'payments', label: 'Payments & Reconciliation' },
  { id: 'demos', label: 'Demo Management' },
  { id: 'trials', label: 'Trial Management' },
  { id: 'clients', label: 'Clients' },
  { id: 'approvals', label: 'Device Approvals' },
  { id: 'cancellations', label: 'Cancellations' }
];

export const SuperAdminPortalPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [analytics, setAnalytics] = useState<{ totalClients?: number; activeSubscriptions?: number }>({});
  const [deviceRequests, setDeviceRequests] = useState<DeviceRequestRow[]>([]);
  const [cancelRequests, setCancelRequests] = useState<CancelRequestRow[]>([]);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [decisionModal, setDecisionModal] = useState<DeviceRequestRow | null>(null);
  const [adminNotes, setAdminNotes] = useState<string>('');

  // Pricing Config
  const [p1Price, setP1Price] = useState('35000');
  const [p2Price, setP2Price] = useState('60000');
  const [p4Price, setP4Price] = useState('');
  const [gstEnabled, setGstEnabled] = useState(false);
  const [gstRate, setGstRate] = useState('0');
  const [gstin, setGstin] = useState('');

  // Payment Settings
  const [paySettings, setPaySettings] = useState({
    upiId: '',
    upiQrDataUrl: '',
    accountHolderName: '',
    bankName: '',
    accountNumber: '',
    ifscCode: '',
    branch: '',
    paymentInstructions: ''
  });

  // Payments & Reconciliation
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [reconSummary, setReconSummary] = useState<Record<string, number>>({});
  const [payFilterStatus, setPayFilterStatus] = useState('ALL');
  const [paySearch, setPaySearch] = useState('');

  // Demo Management & Availability
  const [demos, setDemos] = useState<DemoRow[]>([]);
  const [avail, setAvail] = useState({ workingHoursStart: '10:00', workingHoursEnd: '19:00', maxDemosPerDay: 8, minAdvanceHours: 2 });

  // Trial Management
  const [trials, setTrials] = useState<TrialRow[]>([]);
  const [trialForm, setTrialForm] = useState({ companyId: '', days: '7', screenLimit: '1' });

  const loadAll = useCallback(async () => {
    const [cliRes, anaRes, devRes, canRes, prRes, psRes, recRes, demRes, avRes, trRes] = await Promise.all([
      royalFetch<{ ok?: boolean; clients?: ClientRow[] }>('/api/saas/clients'),
      royalFetch<{ ok?: boolean; totalClients?: number; activeSubscriptions?: number }>('/api/saas/analytics'),
      royalFetch<{ ok?: boolean; requests?: DeviceRequestRow[] }>('/api/saas/device-requests'),
      royalFetch<{ ok?: boolean; requests?: CancelRequestRow[] }>('/api/saas/cancellation-requests'),
      royalFetch<{ ok?: boolean; config?: { plans?: { id: string; annualPrice: number | null }[]; gst?: { enabled?: boolean; ratePercent?: number; gstin?: string } } }>('/api/saas/pricing/config'),
      royalFetch<{ ok?: boolean; settings?: typeof paySettings }>('/api/saas/payment-settings'),
      royalFetch<{ ok?: boolean; payments?: PaymentRow[]; summary?: Record<string, number> }>(`/api/saas/payments/reconciliation?status=${encodeURIComponent(payFilterStatus)}&q=${encodeURIComponent(paySearch)}`),
      royalFetch<{ ok?: boolean; demos?: DemoRow[] }>('/api/saas/demos'),
      royalFetch<{ ok?: boolean; availability?: typeof avail }>('/api/saas/demo-availability'),
      royalFetch<{ ok?: boolean; trials?: TrialRow[] }>('/api/saas/trials')
    ]);
    if (cliRes.ok && Array.isArray(cliRes.json?.clients)) setClients(cliRes.json.clients);
    if (anaRes.ok && anaRes.json) setAnalytics(anaRes.json);
    if (devRes.ok && Array.isArray(devRes.json?.requests)) setDeviceRequests(devRes.json.requests);
    if (canRes.ok && Array.isArray(canRes.json?.requests)) setCancelRequests(canRes.json.requests);
    if (prRes.ok && prRes.json?.config) {
      const plans = prRes.json.config.plans || [];
      const p1 = plans.find((p) => p.id === 'single_screen');
      const p2 = plans.find((p) => p.id === 'two_screens');
      const p4 = plans.find((p) => p.id === 'four_screens');
      if (p1?.annualPrice) setP1Price(String(p1.annualPrice));
      if (p2?.annualPrice) setP2Price(String(p2.annualPrice));
      setP4Price(p4?.annualPrice ? String(p4.annualPrice) : '');
      setGstEnabled(Boolean(prRes.json.config.gst?.enabled));
      setGstRate(String(prRes.json.config.gst?.ratePercent || 0));
      setGstin(String(prRes.json.config.gst?.gstin || ''));
    }
    if (psRes.ok && psRes.json?.settings) setPaySettings((prev) => ({ ...prev, ...psRes.json!.settings }));
    if (recRes.ok && recRes.json) {
      setPayments(recRes.json.payments || []);
      setReconSummary(recRes.json.summary || {});
    }
    if (demRes.ok && Array.isArray(demRes.json?.demos)) setDemos(demRes.json.demos);
    if (avRes.ok && avRes.json?.availability) setAvail((prev) => ({ ...prev, ...avRes.json!.availability }));
    if (trRes.ok && Array.isArray(trRes.json?.trials)) setTrials(trRes.json.trials);
  }, [payFilterStatus, paySearch]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const submitDeviceDecision = async (decision: 'APPROVED' | 'REJECTED') => {
    if (!decisionModal) return;
    const res = await royalFetch<{ ok?: boolean; message?: string }>('/api/saas/device-requests/decision', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId: decisionModal.id, decision, adminNotes })
    });
    setStatusMsg(res.json?.message || `Device request ${decision.toLowerCase()}.`);
    setDecisionModal(null);
    setAdminNotes('');
    await loadAll();
  };

  const toggleCompanyStatus = async (companyId: string) => {
    const res = await royalFetch<{ ok?: boolean; message?: string }>('/api/company/toggleStatus', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId })
    });
    setStatusMsg(res.json?.message || 'Company status updated.');
    await loadAll();
  };

  const savePricing = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await royalFetch<{ ok?: boolean; message?: string }>('/api/saas/pricing/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        plans: [
          { id: 'single_screen', annualPrice: Number(p1Price || 35000) },
          { id: 'two_screens', annualPrice: Number(p2Price || 60000) },
          { id: 'four_screens', annualPrice: p4Price.trim() ? Number(p4Price) : null }
        ],
        gst: { enabled: gstEnabled, ratePercent: Number(gstRate || 0), gstin }
      })
    });
    setStatusMsg(res.ok ? 'Centralized pricing updated.' : (res.json?.message || 'Failed to update pricing.'));
    await loadAll();
  };

  const savePaySettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await royalFetch<{ ok?: boolean; message?: string }>('/api/saas/payment-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(paySettings)
    });
    setStatusMsg(res.ok ? 'Payment settings saved.' : (res.json?.message || 'Save failed.'));
  };

  const handlePaymentAction = async (paymentId: string, action: 'approve' | 'cash' | 'reject' | 'match') => {
    let url = '/api/saas/payments/approve';
    const body: Record<string, unknown> = { paymentId };
    if (action === 'cash') url = '/api/saas/payments/confirm-cash';
    if (action === 'reject') {
      const reason = window.prompt('Enter rejection reason:') || '';
      if (!reason.trim()) return;
      url = '/api/saas/payments/reject';
      body.reason = reason;
    }
    if (action === 'match') {
      const statementRef = window.prompt('Enter Bank/UPI Statement Reference ID:') || '';
      if (!statementRef.trim()) return;
      url = '/api/saas/payments/match-statement';
      body.statementRef = statementRef;
    }
    const res = await royalFetch<{ ok?: boolean; message?: string }>(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    setStatusMsg(res.json?.message || (res.ok ? 'Payment updated.' : 'Action failed.'));
    await loadAll();
  };

  const handleConfirmDemo = async (requestId: string) => {
    const confirmedDate = window.prompt('Confirmed Date (YYYY-MM-DD):', new Date(Date.now() + 86400000).toISOString().slice(0, 10));
    if (!confirmedDate) return;
    const confirmedTime = window.prompt('Confirmed Time (HH:MM IST):', '11:00');
    if (!confirmedTime) return;
    const res = await royalFetch<{ ok?: boolean; message?: string }>('/api/saas/demos/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId, confirmedDate, confirmedTime, durationMin: 15, assignedRep: 'Primary Specialist' })
    });
    setStatusMsg(res.ok ? 'Demo confirmed.' : (res.json?.message || 'Demo scheduling failed.'));
    await loadAll();
  };

  const saveDemoAvail = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await royalFetch<{ ok?: boolean; message?: string }>('/api/saas/demo-availability', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(avail)
    });
    setStatusMsg(res.ok ? 'Demo availability updated (Asia/Kolkata).' : (res.json?.message || 'Save failed.'));
  };

  const handleGrantTrial = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await royalFetch<{ ok?: boolean; message?: string }>('/api/saas/trials', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId: trialForm.companyId, days: Number(trialForm.days || 7), screenLimit: Number(trialForm.screenLimit || 1) })
    });
    setStatusMsg(res.ok ? 'Trial granted.' : (res.json?.message || 'Failed to grant trial.'));
    await loadAll();
  };

  const handleTrialAction = async (trialId: string, action: 'extend' | 'revoke') => {
    const url = action === 'extend' ? '/api/saas/trials/extend' : '/api/saas/trials/revoke';
    const body = action === 'extend' ? { trialId, extraDays: 7 } : { trialId };
    const res = await royalFetch<{ ok?: boolean; message?: string }>(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    setStatusMsg(res.ok ? `Trial ${action}ed.` : (res.json?.message || 'Trial action failed.'));
    await loadAll();
  };

  const handleCancellationDecision = async (requestId: string, decision: 'Approved' | 'Rejected') => {
    const res = await royalFetch<{ ok?: boolean; message?: string }>('/api/saas/subscription/process-cancellation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId, decision })
    });
    setStatusMsg(res.json?.message || `Cancellation ${decision}.`);
    await loadAll();
  };

  const inputCls = 'w-full min-h-[40px] rounded-xl border border-royal-border bg-white px-3 py-2 text-sm';

  return (
    <SidebarShell
      title="ARTEYSSA"
      subtitle="IT SOLUTIONS · SAAS OWNER"
      items={SIDEBAR_ITEMS}
      activeId={activeTab}
      onSelect={setActiveTab}
      footer={<Button href="/erp" variant="outline" size="sm" className="w-full">Back to ERP</Button>}
    >
      <div className="flex flex-col gap-6">
        <header className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-royal-border">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-royal-ink">
              {SIDEBAR_ITEMS.find((i) => i.id === activeTab)?.label || 'SaaS Dashboard'}
            </h1>
            <p className="mt-1 text-sm text-royal-ink-muted">
              Centralized pricing, payment reconciliation, demo scheduling, trials, and tenant governance.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void loadAll()}>Refresh</Button>
        </header>

        {statusMsg && (
          <div role="status" className="rounded-xl border border-royal-orange-border bg-royal-orange-soft px-4 py-3 text-sm font-medium text-royal-ink">
            {statusMsg}
          </div>
        )}

        {activeTab === 'dashboard' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            <div className="rounded-2xl bg-white border border-royal-border p-5">
              <span className="text-xs font-bold uppercase tracking-wider text-royal-ink-muted">Total Clients</span>
              <div className="mt-2 text-3xl font-extrabold">{analytics.totalClients ?? clients.length}</div>
            </div>
            <div className="rounded-2xl bg-white border border-royal-border p-5">
              <span className="text-xs font-bold uppercase tracking-wider text-royal-ink-muted">Active Subscriptions</span>
              <div className="mt-2 text-3xl font-extrabold text-royal-orange">{analytics.activeSubscriptions ?? 0}</div>
            </div>
            <div className="rounded-2xl bg-white border border-royal-border p-5">
              <span className="text-xs font-bold uppercase tracking-wider text-royal-ink-muted">Verified Collections</span>
              <div className="mt-2 text-3xl font-extrabold text-emerald-700">₹{Number(reconSummary.totalVerifiedAmount || 0).toLocaleString('en-IN')}</div>
            </div>
            <div className="rounded-2xl bg-white border border-royal-border p-5">
              <span className="text-xs font-bold uppercase tracking-wider text-royal-ink-muted">Pending Verification</span>
              <div className="mt-2 text-3xl font-extrabold text-amber-700">₹{Number(reconSummary.pendingVerificationAmount || 0).toLocaleString('en-IN')}</div>
            </div>
          </div>
        )}

        {activeTab === 'pricing' && (
          <form onSubmit={savePricing} className="rounded-2xl bg-white border border-royal-border p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="text-xs font-bold text-royal-ink-muted">1 Screen (INR/yr)</label>
                <input className={inputCls} type="number" value={p1Price} onChange={(e) => setP1Price(e.target.value)} />
              </div>
              <div>
                <label className="text-xs font-bold text-royal-ink-muted">2 Screens (INR/yr)</label>
                <input className={inputCls} type="number" value={p2Price} onChange={(e) => setP2Price(e.target.value)} />
              </div>
              <div>
                <label className="text-xs font-bold text-royal-ink-muted">4 Screens (&gt;60,000 or blank)</label>
                <input className={inputCls} type="number" placeholder="Contact for Pricing" value={p4Price} onChange={(e) => setP4Price(e.target.value)} />
              </div>
            </div>
            <div className="flex flex-wrap gap-3 items-center">
              <label className="text-sm flex items-center gap-2"><input type="checkbox" checked={gstEnabled} onChange={(e) => setGstEnabled(e.target.checked)} /> Enable GST</label>
              <input className="w-28 rounded-xl border border-royal-border px-3 py-1.5 text-sm" type="number" value={gstRate} onChange={(e) => setGstRate(e.target.value)} placeholder="GST %" />
              <input className="w-56 rounded-xl border border-royal-border px-3 py-1.5 text-sm" value={gstin} onChange={(e) => setGstin(e.target.value)} placeholder="GSTIN" />
            </div>
            <Button type="submit" variant="primary">Save Centralized Pricing</Button>
          </form>
        )}

        {activeTab === 'paymentSettings' && (
          <form onSubmit={savePaySettings} className="rounded-2xl bg-white border border-royal-border p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <input className={inputCls} placeholder="Business UPI ID" value={paySettings.upiId} onChange={(e) => setPaySettings({ ...paySettings, upiId: e.target.value })} />
              <input className={inputCls} placeholder="UPI QR Image URL" value={paySettings.upiQrDataUrl} onChange={(e) => setPaySettings({ ...paySettings, upiQrDataUrl: e.target.value })} />
              <input className={inputCls} placeholder="Account Holder Name" value={paySettings.accountHolderName} onChange={(e) => setPaySettings({ ...paySettings, accountHolderName: e.target.value })} />
              <input className={inputCls} placeholder="Bank Name" value={paySettings.bankName} onChange={(e) => setPaySettings({ ...paySettings, bankName: e.target.value })} />
              <input className={inputCls} placeholder="Account Number" value={paySettings.accountNumber} onChange={(e) => setPaySettings({ ...paySettings, accountNumber: e.target.value })} />
              <input className={inputCls} placeholder="IFSC Code" value={paySettings.ifscCode} onChange={(e) => setPaySettings({ ...paySettings, ifscCode: e.target.value })} />
            </div>
            <Button type="submit" variant="primary">Save Payment Settings</Button>
          </form>
        )}

        {activeTab === 'payments' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3">
              <input className="rounded-xl border border-royal-border bg-white px-3 py-2 text-sm" placeholder="Search UTR, Cinema..." value={paySearch} onChange={(e) => setPaySearch(e.target.value)} />
              <select className="rounded-xl border border-royal-border bg-white px-3 py-2 text-sm" value={payFilterStatus} onChange={(e) => setPayFilterStatus(e.target.value)}>
                <option value="ALL">All Statuses</option>
                <option value="Pending Verification">Pending Verification</option>
                <option value="Pending Collection">Pending Collection</option>
                <option value="Verified / Received">Verified / Received</option>
                <option value="Rejected">Rejected</option>
              </select>
            </div>
            <ResponsiveTable>
              <table className="w-full text-left text-sm border-collapse">
                <thead className="bg-royal-subtle border-b border-royal-border">
                  <tr>
                    <th className="px-4 py-3">Payment / App ID</th>
                    <th className="px-4 py-3">Cinema &amp; Source</th>
                    <th className="px-4 py-3">Amount</th>
                    <th className="px-4 py-3">Method / UTR</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-royal-border">
                  {payments.map((p) => (
                    <tr key={p.paymentId}>
                      <td className="px-4 py-3 font-semibold">{p.paymentId}<div className="text-xs text-royal-ink-muted">{p.applicationId}</div></td>
                      <td className="px-4 py-3">{p.companyName}<div className="text-xs text-royal-ink-muted">{p.sourceDetails?.payerName || p.sourceDetails?.senderName || ''}</div></td>
                      <td className="px-4 py-3 font-bold">₹{Number(p.amount).toLocaleString('en-IN')}</td>
                      <td className="px-4 py-3">{p.paymentMethod} · {p.transactionRef || '-'}</td>
                      <td className="px-4 py-3 font-semibold">{p.verificationLabel || p.status}</td>
                      <td className="px-4 py-3 flex flex-wrap gap-1.5">
                        {p.status === 'Pending Verification' && <Button size="sm" onClick={() => void handlePaymentAction(p.paymentId, 'approve')}>Approve</Button>}
                        {p.status === 'Pending Collection' && <Button size="sm" onClick={() => void handlePaymentAction(p.paymentId, 'cash')}>Confirm Cash</Button>}
                        {!p.reconciliation?.matched && <Button size="sm" variant="outline" onClick={() => void handlePaymentAction(p.paymentId, 'match')}>Match Stmt</Button>}
                        {p.status !== 'Approved' && p.status !== 'Rejected' && <Button size="sm" variant="outline" onClick={() => void handlePaymentAction(p.paymentId, 'reject')}>Reject</Button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTable>
          </div>
        )}

        {activeTab === 'demos' && (
          <div className="space-y-4">
            <form onSubmit={saveDemoAvail} className="rounded-2xl bg-white border border-royal-border p-4 flex flex-wrap gap-3 items-end">
              <label className="text-xs">Start <input type="time" className={inputCls} value={avail.workingHoursStart} onChange={(e) => setAvail({ ...avail, workingHoursStart: e.target.value })} /></label>
              <label className="text-xs">End <input type="time" className={inputCls} value={avail.workingHoursEnd} onChange={(e) => setAvail({ ...avail, workingHoursEnd: e.target.value })} /></label>
              <label className="text-xs">Max/Day <input type="number" className={inputCls} value={avail.maxDemosPerDay} onChange={(e) => setAvail({ ...avail, maxDemosPerDay: Number(e.target.value) })} /></label>
              <Button type="submit" size="sm">Save Availability (IST)</Button>
            </form>
            <ResponsiveTable>
              <table className="w-full text-left text-sm border-collapse">
                <thead className="bg-royal-subtle border-b border-royal-border">
                  <tr>
                    <th className="px-4 py-3">Req ID</th>
                    <th className="px-4 py-3">Cinema / Contact</th>
                    <th className="px-4 py-3">Preferred / Confirmed</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-royal-border">
                  {demos.map((d) => (
                    <tr key={d.id}>
                      <td className="px-4 py-3 font-semibold">{d.requestId || d.id}</td>
                      <td className="px-4 py-3">{d.cinemaName} ({d.contactName})</td>
                      <td className="px-4 py-3">{d.preferredDate || '-'} {d.preferredTime || ''} → {d.confirmedDate || '-'}</td>
                      <td className="px-4 py-3">{d.status}</td>
                      <td className="px-4 py-3"><Button size="sm" onClick={() => void handleConfirmDemo(d.requestId || d.id)}>Confirm</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTable>
          </div>
        )}

        {activeTab === 'trials' && (
          <div className="space-y-4">
            <form onSubmit={handleGrantTrial} className="rounded-2xl bg-white border border-royal-border p-4 flex flex-wrap gap-3 items-end">
              <input className="rounded-xl border border-royal-border px-3 py-2 text-sm" placeholder="Company ID (cmp-...)" value={trialForm.companyId} onChange={(e) => setTrialForm({ ...trialForm, companyId: e.target.value })} required />
              <select className="rounded-xl border border-royal-border px-3 py-2 text-sm" value={trialForm.days} onChange={(e) => setTrialForm({ ...trialForm, days: e.target.value })}>
                <option value="3">3-Day Trial</option>
                <option value="7">7-Day Trial</option>
                <option value="14">14-Day Trial</option>
                <option value="30">30-Day Custom</option>
              </select>
              <input className="w-24 rounded-xl border border-royal-border px-3 py-2 text-sm" type="number" min="1" value={trialForm.screenLimit} onChange={(e) => setTrialForm({ ...trialForm, screenLimit: e.target.value })} />
              <Button type="submit" size="sm">Grant Trial</Button>
            </form>
            <ResponsiveTable>
              <table className="w-full text-left text-sm border-collapse">
                <thead className="bg-royal-subtle border-b border-royal-border">
                  <tr>
                    <th className="px-4 py-3">Trial ID</th>
                    <th className="px-4 py-3">Company</th>
                    <th className="px-4 py-3">Dates</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-royal-border">
                  {trials.map((t) => (
                    <tr key={t.trialId}>
                      <td className="px-4 py-3 font-semibold">{t.trialId}</td>
                      <td className="px-4 py-3">{t.companyName}</td>
                      <td className="px-4 py-3">{t.startDate} → {t.expiryDate} ({t.days}d)</td>
                      <td className="px-4 py-3">{t.computedStatus}</td>
                      <td className="px-4 py-3 flex gap-2">
                        {t.computedStatus === 'Active' && (
                          <>
                            <Button size="sm" variant="outline" onClick={() => void handleTrialAction(t.trialId, 'extend')}>+7d</Button>
                            <Button size="sm" variant="outline" onClick={() => void handleTrialAction(t.trialId, 'revoke')}>Revoke</Button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTable>
          </div>
        )}

        {activeTab === 'clients' && (
          <ResponsiveTable>
            <table className="w-full text-left text-sm border-collapse">
              <thead className="bg-royal-subtle border-b border-royal-border">
                <tr>
                  <th className="px-4 py-3">Company</th>
                  <th className="px-4 py-3">Plan</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-royal-border">
                {clients.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-3 font-semibold">{c.name || c.id}</td>
                    <td className="px-4 py-3">{c.subscription?.planName || 'Standard'}</td>
                    <td className="px-4 py-3">{c.status || 'active'}</td>
                    <td className="px-4 py-3">
                      <Button variant="outline" size="sm" onClick={() => void toggleCompanyStatus(c.id)}>Toggle Status</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTable>
        )}

        {activeTab === 'approvals' && (
          <ResponsiveTable>
            <table className="w-full text-left text-sm border-collapse">
              <thead className="bg-royal-subtle border-b border-royal-border">
                <tr>
                  <th className="px-4 py-3">Company</th>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-royal-border">
                {deviceRequests.map((req) => (
                  <tr key={req.id}>
                    <td className="px-4 py-3 font-semibold">{req.companyName || '-'}</td>
                    <td className="px-4 py-3">{req.userEmail || '-'}</td>
                    <td className="px-4 py-3">{req.status || 'PENDING'}</td>
                    <td className="px-4 py-3">
                      <Button variant="primary" size="sm" onClick={() => setDecisionModal(req)}>Review</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTable>
        )}

        {activeTab === 'cancellations' && (
          <ResponsiveTable>
            <table className="w-full text-left text-sm border-collapse">
              <thead className="bg-royal-subtle border-b border-royal-border">
                <tr>
                  <th className="px-4 py-3">Company</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-royal-border">
                {cancelRequests.map((cr) => (
                  <tr key={cr.id}>
                    <td className="px-4 py-3 font-semibold">{cr.companyName || cr.companyId}</td>
                    <td className="px-4 py-3">{cr.reason || '-'}</td>
                    <td className="px-4 py-3">{cr.cancellationStatus || 'Pending'}</td>
                    <td className="px-4 py-3 flex gap-2">
                      <Button size="sm" onClick={() => void handleCancellationDecision(cr.id, 'Approved')}>Approve</Button>
                      <Button size="sm" variant="outline" onClick={() => void handleCancellationDecision(cr.id, 'Rejected')}>Reject</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTable>
        )}
      </div>

      <Modal open={Boolean(decisionModal)} onClose={() => setDecisionModal(null)} title="Device Approval Decision">
        <div className="space-y-4">
          <p className="text-sm text-royal-ink-muted">
            Reviewing device for <strong>{decisionModal?.companyName}</strong> ({decisionModal?.userEmail}).
          </p>
          <textarea
            rows={3}
            value={adminNotes}
            onChange={(e) => setAdminNotes(e.target.value)}
            placeholder="Admin decision notes (optional)"
            className="w-full rounded-xl border border-royal-border-strong p-3 text-sm"
          />
          <div className="flex flex-wrap gap-3 justify-end">
            <Button variant="outline" onClick={() => void submitDeviceDecision('REJECTED')}>Reject</Button>
            <Button variant="primary" onClick={() => void submitDeviceDecision('APPROVED')}>Approve Device</Button>
          </div>
        </div>
      </Modal>
    </SidebarShell>
  );
};

export default SuperAdminPortalPage;
