import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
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
  const [searchParams] = useSearchParams();
  const initialReport = ((): ReportType => {
    const q = (searchParams.get('report') || '').toLowerCase();
    if (q === 'tax' || q === 'mis' || q === 'food' || q === 'dcr') return q;
    return 'dcr';
  })();
  const session = useSession();
  const [reportType, setReportType] = useState<ReportType>(initialReport);
  const [dateFrom, setDateFrom] = useState(() => new Date().toISOString().slice(0, 10));
  const [dateTo, setDateTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [screenFilter, setScreenFilter] = useState('ALL');
  const [movieFilter, setMovieFilter] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('ALL');
  const [distributorFilter, setDistributorFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [offerFilter, setOfferFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [branchId, setBranchId] = useState(() => searchParams.get('branchId') || '');
  const [state, setState] = useState<ReportState>({ loading: false, error: null, payload: null });

  const loadReport = async (type: ReportType = reportType) => {
    setState({ loading: true, error: null, payload: null });
    try {
      const qs = new URLSearchParams();
      if (dateFrom) {
        qs.set('date', dateFrom);
        qs.set('dateFrom', dateFrom);
        qs.set('fromDate', dateFrom);
      }
      if (dateTo) {
        qs.set('dateTo', dateTo);
        qs.set('toDate', dateTo);
      }
      if (screenFilter && screenFilter !== 'ALL') qs.set('screen', screenFilter);
      if (movieFilter.trim()) {
        qs.set('movie', movieFilter.trim());
        qs.set('search', movieFilter.trim());
      }
      if (paymentFilter && paymentFilter !== 'ALL') {
        qs.set('payment', paymentFilter);
        qs.set('paymentMode', paymentFilter);
      }
      if (distributorFilter.trim()) qs.set('distributor', distributorFilter.trim());
      if (categoryFilter && categoryFilter !== 'ALL') qs.set('category', categoryFilter);
      if (offerFilter.trim()) qs.set('offer', offerFilter.trim());
      if (sourceFilter && sourceFilter !== 'ALL') qs.set('source', sourceFilter);
      if (branchId.trim()) qs.set('branchId', branchId.trim());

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
    const raw = state.payload || {};
    const p = ((raw.report && typeof raw.report === 'object') ? raw.report : raw) as Record<string, unknown>;
    const shows = Array.isArray(p.shows) ? (p.shows as Record<string, unknown>[]) : [];
    const rows: string[][] = [
      ['ARTEYSSA IT SOLUTIONS', TITLES[reportType]],
      ['Period', `${dateFrom} to ${dateTo}`],
      ['Generated On', new Date().toLocaleString('en-IN')],
      []
    ];
    if (shows.length > 0) {
      rows.push(['Screen', 'Show Time', 'Movie', 'Admits', 'Nett', 'CGST', 'SGST', 'Gross', 'Service Charge (12%)']);
      shows.forEach((sh) => {
        const tot = (sh.totals || {}) as Record<string, unknown>;
        rows.push([
          String(sh.screenName || '-'),
          String(sh.showTime || '-'),
          String(sh.movieName || '-'),
          String(tot.totalSold ?? 0),
          String(Number(tot.nett || 0).toFixed(2)),
          String(Number(tot.cgst || 0).toFixed(2)),
          String(Number(tot.sgst || 0).toFixed(2)),
          String(Number(tot.grossReceipts || 0).toFixed(2)),
          String(Number(tot.serviceCharge || 0).toFixed(2))
        ]);
      });
    }
    rows.push([]);
    rows.push(['Summary', JSON.stringify(p.grandTotal || p.totals || p.summary || {})]);
    rows.push(['Powered by Arteyssa IT Solutions']);

    const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `arteyssa_${reportType}_${dateFrom}_to_${dateTo}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const rawPayload = state.payload || {};
  const p = ((rawPayload.report && typeof rawPayload.report === 'object') ? rawPayload.report : rawPayload) as Record<string, unknown>;
  const cinemaName = String(
    (p.cinema as Record<string, unknown>)?.name ||
    (p.header as Record<string, unknown>)?.cinemaName ||
    session.user?.companyName ||
    'Cinema Property'
  );
  const shows = Array.isArray(p.shows) ? (p.shows as Record<string, unknown>[]) : [];
  const movieBreakdown = Array.isArray(p.movieSummary)
    ? (p.movieSummary as Record<string, unknown>[])
    : (Array.isArray(p.movieBreakdown) ? (p.movieBreakdown as Record<string, unknown>[]) : []);
  const screenBreakdown = Array.isArray(p.screenSummary)
    ? (p.screenSummary as Record<string, unknown>[])
    : (Array.isArray(p.screenBreakdown) ? (p.screenBreakdown as Record<string, unknown>[]) : []);
  const paymentBreakdown = (p.paymentBreakdown || p.payments || null) as Record<string, unknown> | Record<string, unknown>[] | null;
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
          <label className="block text-xs font-semibold text-royal-muted mb-1">From Date</label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="h-9 px-3 rounded-lg border border-royal-border bg-white text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-royal-muted mb-1">To Date</label>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="h-9 px-3 rounded-lg border border-royal-border bg-white text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-royal-muted mb-1">Movie / Search</label>
          <input
            type="text"
            value={movieFilter}
            onChange={(e) => setMovieFilter(e.target.value)}
            placeholder="All Movies"
            className="h-9 px-3 rounded-lg border border-royal-border bg-white text-sm w-36"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-royal-muted mb-1">Payment Mode</label>
          <select
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            className="h-9 px-3 rounded-lg border border-royal-border bg-white text-sm"
          >
            <option value="ALL">All Modes</option>
            <option value="Cash">Cash</option>
            <option value="UPI">UPI</option>
            <option value="Card">Card</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-royal-muted mb-1">Screen / Branch</label>
          <input
            type="text"
            value={branchId}
            onChange={(e) => { setBranchId(e.target.value); setScreenFilter(e.target.value || 'ALL'); }}
            placeholder="All"
            className="h-9 px-3 rounded-lg border border-royal-border bg-white text-sm w-28"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-royal-muted mb-1">Distributor</label>
          <input
            type="text"
            value={distributorFilter}
            onChange={(e) => setDistributorFilter(e.target.value)}
            placeholder="All Distributors"
            className="h-9 px-3 rounded-lg border border-royal-border bg-white text-sm w-32"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-royal-muted mb-1">Ticket Category</label>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 px-3 rounded-lg border border-royal-border bg-white text-sm"
          >
            <option value="ALL">All Classes</option>
            <option value="Silver">Silver</option>
            <option value="Gold">Gold</option>
            <option value="Platinum">Platinum</option>
            <option value="VIP">VIP</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-royal-muted mb-1">Offer / Promo</label>
          <input
            type="text"
            value={offerFilter}
            onChange={(e) => setOfferFilter(e.target.value)}
            placeholder="All Offers"
            className="h-9 px-3 rounded-lg border border-royal-border bg-white text-sm w-28"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-royal-muted mb-1">Booking Source</label>
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="h-9 px-3 rounded-lg border border-royal-border bg-white text-sm"
          >
            <option value="ALL">All Sources</option>
            <option value="BOX_OFFICE">Box Office</option>
            <option value="ONLINE">Online Web</option>
          </select>
        </div>
        <Button onClick={() => void loadReport(reportType)}>Generate Report</Button>
        <Button variant="secondary" onClick={() => window.print()}>Print / Multi-Page PDF</Button>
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
              <div>Branch: <strong>{branchId || String(session.user?.branchId || '') || 'All Branches'}</strong></div>
              <div>Period: <strong>{dateFrom}</strong> to <strong>{dateTo}</strong></div>
              <div>Generated: {new Date().toLocaleString('en-IN')}</div>
            </div>
          </div>

          <div className="p-6 space-y-6 overflow-x-auto">
            {!shows.some((s) => Number((s.totals as Record<string, unknown>)?.totalSold || 0) > 0) && Number(((p.todaysTotal as Record<string, unknown>)?.totalSold) ?? grand.totalTickets ?? grand.totalRevenue ?? grand.orders ?? 0) === 0 && (
              <div className="p-6 rounded-xl border border-royal-border bg-[#fffaf3] text-center text-sm text-royal-ink-muted">
                No financial records found for the selected branch and reporting period ({dateFrom} to {dateTo}).
              </div>
            )}
            {Object.keys(grand).length > 0 && (
              <div className="print-break-avoid">
                <h2 className="text-xs font-bold uppercase tracking-wider text-royal-muted mb-2">Financial Summary &amp; Tax / Discount / Refund Totals</h2>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {Object.entries(grand).slice(0, 12).map(([k, v]) => (
                    <div key={k} className="p-3 rounded-xl border border-royal-border bg-[#fffaf3]">
                      <div className="text-[11px] uppercase tracking-wide text-royal-muted">{k}</div>
                      <div className="text-base font-bold text-royal-ink mt-1">
                        {typeof v === 'number' ? v.toLocaleString('en-IN') : String(v ?? '-')}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {shows.length > 0 && (
              <div className="print-break-avoid">
                <h2 className="text-xs font-bold uppercase tracking-wider text-royal-muted mb-2">Show-wise Collection</h2>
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
              </div>
            )}

            {movieBreakdown.length > 0 && (
              <div className="print-break-avoid">
                <h2 className="text-xs font-bold uppercase tracking-wider text-royal-muted mb-2">Movie-wise Collection</h2>
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#fff7ed] border-b border-royal-border text-left">
                      <th className="p-2">Movie</th>
                      <th className="p-2 text-right">Admits</th>
                      <th className="p-2 text-right">Nett</th>
                      <th className="p-2 text-right">Gross</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movieBreakdown.map((m, i) => (
                      <tr key={i} className="border-b border-royal-border/60">
                        <td className="p-2 font-medium">{String(m.movieName || m.title || m.movie || '-')}</td>
                        <td className="p-2 text-right">{Number(m.admits ?? m.totalSold ?? 0)}</td>
                        <td className="p-2 text-right">₹{Number(m.nett || 0).toFixed(2)}</td>
                        <td className="p-2 text-right font-semibold">₹{Number(m.gross ?? m.grossReceipts ?? m.revenue ?? 0).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {screenBreakdown.length > 0 && (
              <div className="print-break-avoid">
                <h2 className="text-xs font-bold uppercase tracking-wider text-royal-muted mb-2">Screen-wise Collection</h2>
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#fff7ed] border-b border-royal-border text-left">
                      <th className="p-2">Screen</th>
                      <th className="p-2 text-right">Admits</th>
                      <th className="p-2 text-right">Gross</th>
                    </tr>
                  </thead>
                  <tbody>
                    {screenBreakdown.map((sc, i) => (
                      <tr key={i} className="border-b border-royal-border/60">
                        <td className="p-2 font-medium">{String(sc.screenName || sc.screen || '-')}</td>
                        <td className="p-2 text-right">{Number(sc.admits ?? sc.totalSold ?? 0)}</td>
                        <td className="p-2 text-right font-semibold">₹{Number(sc.gross ?? sc.grossReceipts ?? sc.revenue ?? 0).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {paymentBreakdown && (
              <div className="print-break-avoid">
                <h2 className="text-xs font-bold uppercase tracking-wider text-royal-muted mb-2">Payment-Method Reconciliation</h2>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {(Array.isArray(paymentBreakdown)
                    ? paymentBreakdown.map((row) => [String(row.mode || row.method || 'Mode'), row.amount ?? row.total ?? 0] as [string, unknown])
                    : Object.entries(paymentBreakdown)
                  ).map(([mode, val]) => (
                    <div key={mode} className="p-3 rounded-xl border border-royal-border bg-[#fffaf3]">
                      <div className="text-[11px] uppercase tracking-wide text-royal-muted">{mode}</div>
                      <div className="text-sm font-bold text-royal-ink mt-1">
                        {typeof val === 'number' ? `₹${val.toLocaleString('en-IN')}` : String(val ?? '-')}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="print-footer px-6 py-3 border-t border-royal-border bg-white flex flex-wrap items-center justify-between gap-3 text-xs text-royal-muted">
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
