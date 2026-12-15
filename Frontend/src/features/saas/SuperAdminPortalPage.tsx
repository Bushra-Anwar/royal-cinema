import React, { useCallback, useEffect, useState } from 'react';
import { royalFetch } from '../../api/royalApiClient';
import { Button, Modal, ResponsiveTable, SidebarShell, SidebarItem } from '../../components/ui';

interface ClientRow {
  id: string;
  companyId?: string;
  companyName?: string;
  ownerName?: string;
  email?: string;
  accountStatus?: string;
}

interface DeviceRequestRow {
  id: string;
  companyName?: string;
  branchName?: string;
  deviceId?: string;
  deviceName?: string;
  requestedAction?: string;
  status?: string;
  reason?: string;
}

interface CancelRequestRow {
  id: string;
  companyName?: string;
  planName?: string;
  reason?: string;
  cancellationStatus?: string;
  refundStatus?: string;
}

const SIDEBAR_ITEMS: SidebarItem[] = [
  { id: 'dashboard', label: 'SaaS Dashboard' },
  { id: 'clients', label: 'Clients & Tenants' },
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

  const loadSaasData = useCallback(async () => {
    const [cliRes, anaRes, devRes, canRes] = await Promise.all([
      royalFetch<{ ok?: boolean; clients?: ClientRow[]; message?: string }>('/api/saas/clients'),
      royalFetch<{ ok?: boolean; totalClients?: number; activeSubscriptions?: number }>('/api/saas/analytics'),
      royalFetch<{ ok?: boolean; requests?: DeviceRequestRow[] }>('/api/saas/device-requests'),
      royalFetch<{ ok?: boolean; requests?: CancelRequestRow[] }>('/api/saas/cancellation-requests')
    ]);

    if (cliRes.status === 403) {
      setStatusMsg('SaaS Owner authorization required to manage platform tenants.');
      return;
    }
    if (cliRes.ok && Array.isArray(cliRes.json?.clients)) setClients(cliRes.json!.clients);
    if (anaRes.ok && anaRes.json) setAnalytics(anaRes.json);
    if (devRes.ok && Array.isArray(devRes.json?.requests)) setDeviceRequests(devRes.json!.requests);
    if (canRes.ok && Array.isArray(canRes.json?.requests)) setCancelRequests(canRes.json!.requests);
  }, []);

  useEffect(() => {
    loadSaasData().catch(() => {});
  }, [loadSaasData]);

  const handleDeviceDecision = async (decision: 'approve' | 'reject') => {
    if (!decisionModal) return;
    const res = await royalFetch<{ ok?: boolean; message?: string }>('/api/saas/device-requests/decision', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId: decisionModal.id, decision, adminNotes })
    });
    setStatusMsg(res.json?.message || `Device request ${decision}d.`);
    setDecisionModal(null);
    setAdminNotes('');
    loadSaasData().catch(() => {});
  };

  const toggleCompanyStatus = async (companyId?: string) => {
    if (!companyId) return;
    const res = await royalFetch<{ ok?: boolean; message?: string }>('/api/company/toggleStatus', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId })
    });
    setStatusMsg(res.json?.message || 'Company status updated.');
    loadSaasData().catch(() => {});
  };

  return (
    <SidebarShell
      title="SAAS CONSOLE"
      subtitle="PLATFORM OWNER"
      items={SIDEBAR_ITEMS}
      activeId={activeTab}
      onSelect={setActiveTab}
      footer={
        <Button href="/erp" variant="outline" size="sm" className="w-full">
          ERP Command Center
        </Button>
      }
    >
      <div className="max-w-7xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-royal-ink">
              {SIDEBAR_ITEMS.find((i) => i.id === activeTab)?.label || 'SaaS Dashboard'}
            </h1>
            <p className="text-sm text-royal-ink-muted">
              Multi-tenant administration, device approvals, and subscription lifecycle.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => loadSaasData()}>
            Refresh Console
          </Button>
        </header>

        {statusMsg && (
          <div className="rounded-xl bg-royal-orange-soft border border-royal-orange-border px-4 py-3 text-sm font-semibold text-royal-orange">
            {statusMsg}
          </div>
        )}

        {activeTab === 'dashboard' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            <div className="h-full flex flex-col justify-between rounded-2xl bg-white border border-royal-border p-5">
              <span className="text-xs font-bold uppercase tracking-wider text-royal-ink-muted">Registered Clients</span>
              <span className="mt-2 text-3xl font-extrabold text-royal-ink tabular-nums">
                {analytics.totalClients ?? clients.length}
              </span>
            </div>
            <div className="h-full flex flex-col justify-between rounded-2xl bg-white border border-royal-border p-5">
              <span className="text-xs font-bold uppercase tracking-wider text-royal-ink-muted">Active Subscriptions</span>
              <span className="mt-2 text-3xl font-extrabold text-royal-orange tabular-nums">
                {analytics.activeSubscriptions ?? clients.length}
              </span>
            </div>
            <div className="h-full flex flex-col justify-between rounded-2xl bg-white border border-royal-border p-5">
              <span className="text-xs font-bold uppercase tracking-wider text-royal-ink-muted">Pending Device Approvals</span>
              <span className="mt-2 text-3xl font-extrabold text-royal-ink tabular-nums">
                {deviceRequests.filter((r) => r.status === 'Pending Approval').length}
              </span>
            </div>
          </div>
        )}

        {activeTab === 'clients' && (
          <ResponsiveTable>
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="bg-royal-subtle text-xs uppercase text-royal-ink-muted">
                <tr>
                  <th className="px-4 py-3">Client ID</th>
                  <th className="px-4 py-3">Cinema / Company</th>
                  <th className="px-4 py-3">Owner / Email</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody>
                {clients.map((c) => (
                  <tr key={c.id} className="border-t border-royal-border">
                    <td className="px-4 py-3 font-mono text-xs">{c.id}</td>
                    <td className="px-4 py-3 font-bold">{c.companyName || '—'}</td>
                    <td className="px-4 py-3">
                      <div>{c.ownerName || '—'}</div>
                      <div className="text-xs text-royal-ink-muted">{c.email || '—'}</div>
                    </td>
                    <td className="px-4 py-3 font-semibold">{c.accountStatus || 'Active'}</td>
                    <td className="px-4 py-3">
                      <Button size="sm" variant="outline" onClick={() => toggleCompanyStatus(c.companyId)}>
                        Toggle Status
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTable>
        )}

        {activeTab === 'approvals' && (
          <ResponsiveTable>
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="bg-royal-subtle text-xs uppercase text-royal-ink-muted">
                <tr>
                  <th className="px-4 py-3">Request ID</th>
                  <th className="px-4 py-3">Cinema / Branch</th>
                  <th className="px-4 py-3">Device</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Decision</th>
                </tr>
              </thead>
              <tbody>
                {deviceRequests.map((r) => (
                  <tr key={r.id} className="border-t border-royal-border">
                    <td className="px-4 py-3 font-mono text-xs">{r.id}</td>
                    <td className="px-4 py-3">
                      <div className="font-semibold">{r.companyName || '—'}</div>
                      <div className="text-xs text-royal-ink-muted">{r.branchName || '—'}</div>
                    </td>
                    <td className="px-4 py-3">{r.deviceName || r.deviceId}</td>
                    <td className="px-4 py-3 uppercase text-xs font-bold">{r.requestedAction || '—'}</td>
                    <td className="px-4 py-3 font-semibold">{r.status || 'Pending'}</td>
                    <td className="px-4 py-3">
                      <Button size="sm" variant="primary" onClick={() => setDecisionModal(r)}>
                        Review
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTable>
        )}

        {activeTab === 'cancellations' && (
          <ResponsiveTable>
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-royal-subtle text-xs uppercase text-royal-ink-muted">
                <tr>
                  <th className="px-4 py-3">Request ID</th>
                  <th className="px-4 py-3">Company</th>
                  <th className="px-4 py-3">Plan</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Refund</th>
                </tr>
              </thead>
              <tbody>
                {cancelRequests.map((cr) => (
                  <tr key={cr.id} className="border-t border-royal-border">
                    <td className="px-4 py-3 font-mono text-xs">{cr.id}</td>
                    <td className="px-4 py-3 font-semibold">{cr.companyName || '—'}</td>
                    <td className="px-4 py-3">{cr.planName || '—'}</td>
                    <td className="px-4 py-3">{cr.cancellationStatus || 'Pending'}</td>
                    <td className="px-4 py-3">{cr.refundStatus || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTable>
        )}
      </div>

      <Modal open={Boolean(decisionModal)} onClose={() => setDecisionModal(null)} title="Device Approval Decision">
        <p className="text-sm text-royal-ink-muted mb-3">
          {decisionModal?.companyName} · {decisionModal?.deviceName} ({decisionModal?.requestedAction})
        </p>
        <input
          className="w-full min-h-[44px] rounded-xl border border-royal-border-strong bg-white px-4 py-2.5 text-sm"
          value={adminNotes}
          onChange={(e) => setAdminNotes(e.target.value)}
          placeholder="Admin decision notes (optional)"
        />
        <div className="mt-4 flex flex-wrap gap-3">
          <Button variant="primary" fullWidthMobile onClick={() => handleDeviceDecision('approve')}>
            Approve
          </Button>
          <Button variant="danger" fullWidthMobile onClick={() => handleDeviceDecision('reject')}>
            Reject
          </Button>
          <Button variant="outline" fullWidthMobile onClick={() => setDecisionModal(null)}>
            Cancel
          </Button>
        </div>
      </Modal>
    </SidebarShell>
  );
};

export default SuperAdminPortalPage;
