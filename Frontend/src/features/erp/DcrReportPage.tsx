import React, { useEffect, useState } from 'react';
import { royalFetch } from '../../api/royalApiClient';
import { useSession } from '../../hooks/useSession';
import { Button } from '../../components/ui';

type ReportType = 'dcr' | 'tax' | 'mis' | 'food';

interface ReportState {
  loading: boolean;
  error: string | null;
  payload: Record<string, unknown> | null;
}

const ENDPOINTS: Record<ReportType, string> = {
  dcr: '/api/reports/distributor-collection',
  tax: '/api/reports/tax-summary',
  mis: '/api/reports/performance-mis',
  food: '/api/reports/food-sales'
};

const TITLES: Record<ReportType, string> = {
  dcr: 'Distributor Collection Report (DCR)',
  tax: 'Tax Summary Report (CA / GST)',
  mis: 'Performance Report (MIS)',
  food: 'Food & F&B Financial Report'
};

export const DcrReportPage: React.FC = () => {
  const session = useSession();
  const [reportType, setReportType] = useState<ReportType>('dcr');
  const [reportDate, setReportDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [branchId, setBranchId] = useState('');
  const [state, setState] = useState<ReportState>({ loading: false, error: null, payload: null });

  const loadReport = async (type: ReportType = reportType) => {
    setState({ loading: true, error: null, payload: null });
    try {
      const qs = new URLSearchParams();
      if (reportDate) {
        qs.set('date', reportDate);
        qs.set('from', reportDate);
        qs.set('to', reportDate);
      }
      if (branchId) qs.set('branchId', branchId);
      const res = await royalFetch<Record<string, unknown>>(`${ENDPOINTS[type]}?${qs.toString()}`);
      if (!res.ok || !res.json) {
        setState({ loading: false, error: (res.json?.message as string) || `Failed to load report (HTTP ${res.status})`, payload: null });
        return;
      }
      setState({ loading: false, error: null, payload: res.json });
    } catch (err) {
      setState({ loading: false, error: err instanceof Error ? err.message : 'Network error', payload: null });
    }
  };

  useEffect(() => {
    if (!session.isLoading && session.authenticated) {
      void loadReport(reportType);
    }
  }, [session.isLoading, session.authenticated, reportType]);

  const exportCsv = () => {
    const p = state.payload || {};
    const rows: string[][] = [
      ['ARTEYSSA IT SOLUTIONS', TITLES[reportType]],
      ['Generated On', new Date().toLocaleString('en-IN')],
      ['Payload Summary', JSON.stringify(p.grandTotal || p.totals || p.summary || {})],
      ['Powered by Arteyssa IT Solutions']
    ];
    const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `arteyssa_${reportType}_${reportDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const p = state.payload || {};
  const cinemaName = String(
    (p.cinema as Record<string, unknown>)?.name ||
    (p.header as Record<string, unknown>)?.cinemaName ||
    session.user?.companyName ||
    'Cinema Property'
  );
  const shows = Array.isArray(p.shows) ? (p.shows as Record<string, unknown>[]) : [];
  const grand = (p.grandTotal || p.totals || p.summary || {}) as Record<string, unknown>;

  return (
    <div className="max-w-6xl mx-auto w-full px-4 py-6">
      <div className="bg-white border border-royal-border rounded-2xl p-4 mb-5 flex flex-wrap items-end gap-3 print:hidden">
        <div>
          <label className="block text-xs font-semibold text-royal-muted mb-1">Report Type</label>
          <select
            value={reportType}
            onChange={(e) => setReportType(e.target.value as ReportType)}
            className="h-9 px-3 rounded-lg border border-royal-border bg-white text-sm"
          >
            <option value="dcr">Ticket DCR Report</option>
            <option value="tax">Tax Summary Report (CA / GST)</option>
            <option value="mis">Performance Report (MIS)</option>
            <option value="food">Food &amp; F&amp;B Financial Report</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-royal-muted mb-1">Report Date</label>
          <input
            type="date"
            value={reportDate}
            onChange={(e) => setReportDate(e.target.value)}
            className="h-9 px-3 rounded-lg border border-royal-border bg-white text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-royal-muted mb-1">Branch ID (optional)</label>
          <input
            type="text"
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            placeholder="All Branches"
            className="h-9 px-3 rounded-lg border border-royal-border bg-white text-sm"
          />
        </div>
        <Button onClick={() => void loadReport(reportType)}>Generate Report</Button>
        <Button variant="secondary" onClick={() => window.print()}>Print / PDF</Button>
        <Button variant="secondary" onClick={exportCsv} disabled={!state.payload}>Export CSV</Button>
      </div>

      {!session.isLoading && !session.authenticated && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-4 text-sm">
          Sign in required to view financial and DCR reports.
        </div>
      )}

      {state.loading && (
        <div className="bg-white border border-royal-border rounded-2xl p-8 text-center text-sm text-royal-muted">
          Generating {TITLES[reportType]}...
        </div>
      )}

      {state.error && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 text-sm">
          {state.error}
        </div>
      )}

      {state.payload && (
        <div className="bg-white border border-royal-border rounded-2xl overflow-hidden shadow-sm">
          <div className="px-6 py-4 bg-[#fffaf3] border-b border-royal-border flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <img src="/arteyssa-symbol.png" alt="Arteyssa IT Solutions" className="w-6 h-6 object-contain" />
              <div>
                <div className="text-xs font-extrabold tracking-wide text-royal-ink">ARTEYSSA IT SOLUTIONS &middot; {TITLES[reportType]}</div>
                <div className="text-sm font-bold text-[#c2410c]">{cinemaName}</div>
              </div>
            </div>
            <div className="text-xs text-royal-muted text-right">
              <div>Date: <strong>{reportDate}</strong></div>
              <div>Generated: {new Date().toLocaleString('en-IN')}</div>
            </div>
          </div>

          <div className="p-6 overflow-x-auto">
            {shows.length > 0 ? (
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#fff7ed] border-b border-royal-border text-left">
                    <th className="p-2">Screen / Show</th>
                    <th className="p-2">Movie</th>
                    <th className="p-2 text-right">Admits</th>
                    <th className="p-2 text-right">Nett</th>
                    <th className="p-2 text-right">CGST</th>
                    <th className="p-2 text-right">SGST</th>
                    <th className="p-2 text-right">Gross</th>
                    <th className="p-2 text-right">Service Charge (12%)</th>
                  </tr>
                </thead>
                <tbody>
                  {shows.map((sh, i) => {
                    const tot = (sh.totals || {}) as Record<string, unknown>;
                    return (
                      <tr key={i} className="border-b border-royal-border/60">
                        <td className="p-2 font-medium">{String(sh.screenName || '-')} · {String(sh.showTime || '-')}</td>
                        <td className="p-2">{String(sh.movieName || '-')}</td>
                        <td className="p-2 text-right">{Number(tot.totalSold || 0)}</td>
                        <td className="p-2 text-right">₹{Number(tot.nett || 0).toFixed(2)}</td>
                        <td className="p-2 text-right">₹{Number(tot.cgst || 0).toFixed(2)}</td>
                        <td className="p-2 text-right">₹{Number(tot.sgst || 0).toFixed(2)}</td>
                        <td className="p-2 text-right font-semibold">₹{Number(tot.grossReceipts || 0).toFixed(2)}</td>
                        <td className="p-2 text-right">₹{Number(tot.serviceCharge || 0).toFixed(2)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {Object.entries(grand).slice(0, 8).map(([k, v]) => (
                  <div key={k} className="p-3 rounded-xl border border-royal-border bg-[#fffaf3]">
                    <div className="text-[11px] uppercase tracking-wide text-royal-muted">{k}</div>
                    <div className="text-base font-bold text-royal-ink mt-1">{typeof v === 'number' ? v.toLocaleString('en-IN') : String(v ?? '-')}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="px-6 py-3 border-t border-royal-border bg-white flex flex-wrap items-center justify-between gap-3 text-xs text-royal-muted">
            <span className="inline-flex items-center gap-2">
              <img src="/arteyssa-symbol.png" alt="Arteyssa IT Solutions" className="w-4 h-4 object-contain" />
              <strong>Powered by Arteyssa IT Solutions</strong>
            </span>
            <span>Printed On: {new Date().toLocaleString('en-IN')} &middot; For, Manager</span>
          </div>
        </div>
      )}
    </div>
  );
};
