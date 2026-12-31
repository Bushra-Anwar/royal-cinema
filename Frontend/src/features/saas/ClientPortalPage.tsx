import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { royalFetch } from '../../api/royalApiClient';
import { Button, Modal, ResponsiveTable, SidebarShell, SidebarItem } from '../../components/ui';

interface BranchDevice {
  id: string;
  name: string;
  lastActive?: string;
  status: string;
}

interface BranchRecord {
  id: string;
  name: string;
  city?: string;
  state?: string;
  screensCount?: number;
  status?: string;
  devices?: BranchDevice[];
}

interface EBillRecord {
  id?: string;
  billNumber?: string;
  customerName?: string;
  mobile?: string;
  total?: number;
  paymentStatus?: string;
}

interface InvoiceRecord {
  invoiceNumber?: string;
  plan?: string;
  total?: number;
  status?: string;
  date?: string;
}

const SIDEBAR_ITEMS: SidebarItem[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'branches', label: 'My Branches' },
  { id: 'subscriptions', label: 'Subscriptions' },
  { id: 'ebill', label: 'E-Bill', badge: 'DIGITAL' },
  { id: 'devices', label: 'License & Devices' }
];

export const ClientPortalPage: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<string>('overview');
  const [branches, setBranches] = useState<BranchRecord[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [ebills, setEbills] = useState<EBillRecord[]>([]);
  const [summary, setSummary] = useState<{ companyName?: string; activeSubscriptions?: number }>({});
  const [ebillForm, setEbillForm] = useState({ customerName: '', mobile: '', itemName: 'Ticket & Combo', amount: '250', gstRate: '18' });
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [deviceModal, setDeviceModal] = useState<{ branchId: string; device: BranchDevice } | null>(null);
  const [deviceReason, setDeviceReason] = useState('');

  const loadPortalData = useCallback(async () => {
    const [sumRes, brRes, invRes, ebRes] = await Promise.all([
      royalFetch<{ ok?: boolean; companyName?: string; activeSubscriptions?: number }>('/api/client/portal-summary'),
      royalFetch<{ ok?: boolean; branches?: BranchRecord[] }>('/api/client/branches'),
      royalFetch<{ ok?: boolean; invoices?: InvoiceRecord[] }>('/api/client/invoices'),
      royalFetch<{ ok?: boolean; ebills?: EBillRecord[] }>('/api/ebills')
    ]);
    if (sumRes.ok && sumRes.json) setSummary(sumRes.json);
    if (brRes.ok && Array.isArray(brRes.json?.branches)) setBranches(brRes.json!.branches);
    if (invRes.ok && Array.isArray(invRes.json?.invoices)) setInvoices(invRes.json!.invoices);
    if (ebRes.ok && Array.isArray(ebRes.json?.ebills)) setEbills(ebRes.json!.ebills);
  }, []);

  useEffect(() => {
    loadPortalData().catch(() => {});
  }, [loadPortalData]);

  const createEbill = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('Saving E-Bill...');
    const amountNum = Number(ebillForm.amount) || 0;
    const gstNum = Number(ebillForm.gstRate) || 18;
    const res = await royalFetch<{ ok?: boolean; billNumber?: string; message?: string }>('/api/ebills', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: ebillForm.customerName,
        mobile: ebillForm.mobile,
        gstRate: gstNum,
        items: [{ name: ebillForm.itemName, qty: 1, rate: amountNum }]
      })
    });
    if (res.ok && res.json?.ok) {
      setStatusMsg(`E-Bill ${res.json.billNumber || ''} created.`);
      setEbillForm({ customerName: '', mobile: '', itemName: 'Ticket & Combo', amount: '250', gstRate: '18' });
      loadPortalData().catch(() => {});
    } else {
      setStatusMsg(res.json?.message || 'Unable to create E-Bill.');
    }
  };

  const submitDeviceApproval = async () => {
    if (!deviceModal) return;
    const res = await royalFetch<{ ok?: boolean; message?: string }>('/api/client/branch/device/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branchId: deviceModal.branchId,
        deviceId: deviceModal.device.id,
        reason: deviceReason
      })
    });
    setStatusMsg(res.json?.message || (res.ok ? 'Approval request sent to SaaS Owner.' : 'Request failed.'));
    setDeviceModal(null);
    setDeviceReason('');
    loadPortalData().catch(() => {});
  };

  const fieldClass =
    'w-full min-h-[44px] rounded-xl border border-royal-border-strong bg-white px-4 py-2.5 text-sm text-royal-ink placeholder:text-royal-ink-muted focus:outline-2 focus:outline-royal-orange';

  const innerContent = (
    <>
      <div className="max-w-7xl mx-auto space-y-6">
        {embedded && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white border border-royal-border p-2.5 shadow-2xs">
            {SIDEBAR_ITEMS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  activeTab === t.id
                    ? 'bg-royal-orange text-white'
                    : 'text-royal-ink hover:bg-royal-orange-soft hover:text-royal-orange'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white border border-royal-border px-5 py-4 shadow-xs">
          <div>
            <div className="text-xs font-semibold text-royal-ink-muted">
              Client Portal <span className="mx-1">/</span>
              <span className="text-royal-ink font-bold">{SIDEBAR_ITEMS.find((i) => i.id === activeTab)?.label || 'Overview'}</span>
            </div>
            <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-royal-ink mt-0.5">
              {summary.companyName || 'Cinema Client Portal'}
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => navigate('/erp')}>
              ← Back to ERP
            </Button>
            <Button href="/saas" variant="outline" size="sm">
              Public Website
            </Button>
            <Button type="button" variant="primary" size="sm" onClick={() => navigate('/subscription-plans')}>
              + Add New Branch
            </Button>
            <Button variant="outline" size="sm" onClick={() => loadPortalData()}>
              Refresh
            </Button>
          </div>
        </header>

        {statusMsg && (
          <div className="rounded-xl bg-royal-orange-soft border border-royal-orange-border px-4 py-3 text-sm font-semibold text-royal-orange">
            {statusMsg}
          </div>
        )}

        {activeTab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl bg-white border border-royal-border border-l-4 border-l-royal-orange p-5">
                <span className="text-xs font-bold uppercase tracking-wider text-royal-ink-muted">Total Branches</span>
                <div className="mt-2 text-3xl font-extrabold text-royal-ink tabular-nums">{branches.length}</div>
              </div>
              <div className="rounded-2xl bg-white border border-royal-border border-l-4 border-l-emerald-600 p-5">
                <span className="text-xs font-bold uppercase tracking-wider text-royal-ink-muted">Active Subscriptions</span>
                <div className="mt-2 text-3xl font-extrabold text-emerald-700 tabular-nums">
                  {summary.activeSubscriptions ?? branches.length}
                </div>
              </div>
              <div className="rounded-2xl bg-white border border-royal-border border-l-4 border-l-amber-500 p-5">
                <span className="text-xs font-bold uppercase tracking-wider text-royal-ink-muted">Saved E-Bills</span>
                <div className="mt-2 text-3xl font-extrabold text-royal-ink tabular-nums">{ebills.length}</div>
              </div>
              <div className="rounded-2xl bg-white border border-royal-border border-l-4 border-l-sky-600 p-5">
                <span className="text-xs font-bold uppercase tracking-wider text-royal-ink-muted">Tax Invoices</span>
                <div className="mt-2 text-3xl font-extrabold text-royal-ink tabular-nums">{invoices.length}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section className="rounded-2xl bg-white border border-royal-border p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-lg font-bold text-royal-ink">Client Information</h2>
                  <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-royal-orange-soft text-royal-orange">Tenant Isolated</span>
                </div>
                <div className="text-sm space-y-1.5 text-royal-ink-muted">
                  <div><strong className="text-royal-ink">Company:</strong> {summary.companyName || 'Sign in to view'}</div>
                  <div><strong className="text-royal-ink">Branches Configured:</strong> {branches.length}</div>
                  <div><strong className="text-royal-ink">Statutory GSTIN:</strong> Configured in Account Settings</div>
                </div>
              </section>

              <section className="rounded-2xl bg-white border border-royal-border p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-lg font-bold text-royal-ink">Current Subscription</h2>
                  <Button type="button" variant="outline" size="sm" onClick={() => setActiveTab('subscriptions')}>
                    Manage Billing &rarr;
                  </Button>
                </div>
                <div className="text-sm space-y-1.5 text-royal-ink-muted">
                  <div><strong className="text-royal-ink">Active Plans:</strong> {summary.activeSubscriptions ?? branches.length}</div>
                  <div><strong className="text-royal-ink">Billing Status:</strong> {invoices[0]?.status || 'Active'}</div>
                </div>
              </section>
            </div>

            <section className="rounded-2xl bg-white border border-royal-border p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-royal-ink">Your Cinema Branches</h2>
                <Button type="button" variant="outline" size="sm" onClick={() => setActiveTab('branches')}>View All</Button>
              </div>
              {branches.length === 0 ? (
                <p className="text-sm text-royal-ink-muted">Sign in to view and manage your cinema branches.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {branches.map((br) => (
                    <article key={br.id} className="rounded-xl border border-royal-border bg-royal-surface-2 p-4">
                      <h3 className="font-bold text-royal-ink">{br.name}</h3>
                      <p className="text-xs text-royal-ink-muted">{br.city || 'India'} {br.state ? `· ${br.state}` : ''}</p>
                      <p className="mt-2 text-xs font-bold uppercase text-royal-orange">{br.screensCount || 1} Screens · {br.status || 'Active'}</p>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === 'branches' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {branches.map((br) => (
              <article
                key={br.id}
                className="h-full flex flex-col justify-between rounded-2xl bg-white border border-royal-border p-5"
              >
                <div>
                  <h2 className="text-lg sm:text-xl font-bold text-royal-ink">{br.name}</h2>
                  <p className="text-sm text-royal-ink-muted">
                    {br.city || 'India'} {br.state ? `· ${br.state}` : ''}
                  </p>
                  <p className="mt-2 text-xs font-semibold uppercase text-royal-orange">
                    {br.screensCount || 1} Screens · {br.status || 'Active'}
                  </p>
                </div>
              </article>
            ))}
          </div>
        )}

        {activeTab === 'subscriptions' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-royal-ink">Billing &amp; GST Invoices</h2>
                <p className="text-xs text-royal-ink-muted">Tax invoice ledger and direct CA/GST financial reports.</p>
              </div>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => {
                  setActiveTab('ebill');
                  void loadPortalData();
                }}
              >
                Open E-Bill Management &rarr;
              </Button>
            </div>

            <div className="rounded-2xl bg-white border border-royal-border p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-royal-orange">CA &amp; GST Financial Reports</div>
                <div className="text-sm font-bold text-royal-ink">Direct Accounting &amp; Tax Reports</div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="primary" size="sm" onClick={() => navigate('/dcr-report?report=tax')}>
                  Tax Summary Report (CA)
                </Button>
                <Button type="button" variant="secondary" size="sm" onClick={() => navigate('/dcr-report?report=mis')}>
                  Performance Report (MIS)
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => navigate('/dcr-report?report=dcr')}>
                  Ticket DCR
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => navigate('/dcr-report?report=food')}>
                  Food &amp; F&amp;B
                </Button>
              </div>
            </div>

            <ResponsiveTable>
              <table className="w-full min-w-[600px] text-left text-sm">
                <thead className="bg-royal-subtle text-xs uppercase text-royal-ink-muted">
                  <tr>
                    <th className="px-4 py-3">Invoice</th>
                    <th className="px-4 py-3">Plan</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv, idx) => (
                    <tr key={inv.invoiceNumber || idx} className="border-t border-royal-border">
                      <td className="px-4 py-3 font-mono text-xs">{inv.invoiceNumber || '—'}</td>
                      <td className="px-4 py-3 font-semibold">{inv.plan || '—'}</td>
                      <td className="px-4 py-3">{inv.date || '—'}</td>
                      <td className="px-4 py-3 text-right font-bold tabular-nums">₹{inv.total ?? 0}</td>
                      <td className="px-4 py-3">{inv.status || 'Paid'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTable>
          </div>
        )}

        {activeTab === 'ebill' && (
          <div className="space-y-6">
            <form
              onSubmit={createEbill}
              className="rounded-2xl bg-white border border-royal-border p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
            >
              <input
                className={fieldClass}
                value={ebillForm.customerName}
                onChange={(e) => setEbillForm({ ...ebillForm, customerName: e.target.value })}
                placeholder="Customer Name"
                required
              />
              <input
                className={fieldClass}
                value={ebillForm.mobile}
                onChange={(e) => setEbillForm({ ...ebillForm, mobile: e.target.value })}
                placeholder="Mobile Number"
                required
              />
              <input
                className={fieldClass}
                value={ebillForm.itemName}
                onChange={(e) => setEbillForm({ ...ebillForm, itemName: e.target.value })}
                placeholder="Item / Service"
                required
              />
              <input
                className={fieldClass}
                type="number"
                value={ebillForm.amount}
                onChange={(e) => setEbillForm({ ...ebillForm, amount: e.target.value })}
                placeholder="Amount (INR)"
                required
              />
              <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap gap-3">
                <Button type="submit" variant="primary" fullWidthMobile>
                  Create Digital E-Bill
                </Button>
              </div>
            </form>

            <ResponsiveTable>
              <table className="w-full min-w-[600px] text-left text-sm">
                <thead className="bg-royal-subtle text-xs uppercase text-royal-ink-muted">
                  <tr>
                    <th className="px-4 py-3">Bill #</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Mobile</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {ebills.map((eb, idx) => (
                    <tr key={eb.id || eb.billNumber || idx} className="border-t border-royal-border">
                      <td className="px-4 py-3 font-mono text-xs">{eb.billNumber || eb.id || '—'}</td>
                      <td className="px-4 py-3 font-semibold">{eb.customerName || '—'}</td>
                      <td className="px-4 py-3">{eb.mobile || '—'}</td>
                      <td className="px-4 py-3 text-right font-bold tabular-nums">₹{eb.total ?? 0}</td>
                      <td className="px-4 py-3">{eb.paymentStatus || 'Paid'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTable>
          </div>
        )}

        {activeTab === 'devices' && (
          <ResponsiveTable>
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-royal-subtle text-xs uppercase text-royal-ink-muted">
                <tr>
                  <th className="px-4 py-3">Device ID</th>
                  <th className="px-4 py-3">Device Name</th>
                  <th className="px-4 py-3">Branch</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Security Action</th>
                </tr>
              </thead>
              <tbody>
                {branches.flatMap((br) =>
                  (br.devices || []).map((dev) => (
                    <tr key={`${br.id}-${dev.id}`} className="border-t border-royal-border">
                      <td className="px-4 py-3 font-mono text-xs">{dev.id}</td>
                      <td className="px-4 py-3 font-semibold">{dev.name}</td>
                      <td className="px-4 py-3">{br.name}</td>
                      <td className="px-4 py-3">{dev.status}</td>
                      <td className="px-4 py-3">
                        <Button
                          size="sm"
                          variant={dev.status === 'Active' ? 'outline' : 'primary'}
                          onClick={() => setDeviceModal({ branchId: br.id, device: dev })}
                        >
                          {dev.status === 'Active' ? 'Request Deactivate' : 'Request Activate'}
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </ResponsiveTable>
        )}
      </div>

      <Modal
        open={Boolean(deviceModal)}
        onClose={() => setDeviceModal(null)}
        title="Submit Device Approval Request to SaaS Owner"
      >
        <p className="text-sm text-royal-ink-muted mb-3">
          Device status updates only after SaaS Owner approval.
        </p>
        <input
          className={fieldClass}
          value={deviceReason}
          onChange={(e) => setDeviceReason(e.target.value)}
          placeholder="Reason for request (optional)"
        />
        <div className="mt-4 flex flex-wrap gap-3">
          <Button variant="primary" fullWidthMobile onClick={submitDeviceApproval}>
            Submit Approval Request
          </Button>
          <Button variant="outline" fullWidthMobile onClick={() => setDeviceModal(null)}>
            Cancel
          </Button>
        </div>
      </Modal>
    </>
  );

  if (embedded) {
    return <div className="p-4 sm:p-6">{innerContent}</div>;
  }

  return (
    <SidebarShell
      title={summary.companyName || 'ROYAL CINEMA'}
      subtitle="CLIENT PORTAL"
      items={SIDEBAR_ITEMS}
      activeId={activeTab}
      onSelect={setActiveTab}
      footer={
        <Button href="/saas" variant="outline" size="sm" className="w-full">
          SaaS Website
        </Button>
      }
    >
      {innerContent}
    </SidebarShell>
  );
};

export default ClientPortalPage;
