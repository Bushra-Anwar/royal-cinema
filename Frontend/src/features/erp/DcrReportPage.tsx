import React, { useCallback, useEffect, useState } from 'react';
import { royalFetch } from '../../api/royalApiClient';
import { Button, Container, Navbar } from '../../components/ui';

interface DcrClassRow {
  className: string;
  rate: number;
  openNo: string;
  clNo: string;
  totalSold: number;
  nett: number;
  cgst: number;
  sgst: number;
  grossReceipts: number;
  serviceCharge: number;
}

interface DcrShowBlock {
  screenName: string;
  showLabel: string;
  showTime: string;
  classes: DcrClassRow[];
  totalSold: number;
  nett: number;
  cgst: number;
  sgst: number;
  grossReceipts: number;
  serviceCharge: number;
}

interface DcrTotals {
  totalSold: number;
  nett: number;
  cgst: number;
  sgst: number;
  grossReceipts: number;
  serviceCharge: number;
}

interface DcrDayRow {
  label: string;
  dayNum: string;
  shows: number;
  admits: number;
  housefullNet: number;
  net: number;
  pct: number;
}

interface DcrWeekRow {
  week: number;
  shows: number;
  admits: number;
  housefullNet: number;
  net: number;
  pct: number;
}

interface DcrReportData {
  header: {
    cinemaName: string;
    address: string;
    phone: string;
    gstin: string;
    movieName: string;
    distributorName: string;
    screenName: string;
    date: string;
    dateLabel: string;
    dayName: string;
    weekNum: number;
    weekDayNum: number;
    runNum: number;
  };
  shows: DcrShowBlock[];
  todaysTotal: DcrTotals;
  previousTotal: DcrTotals;
  grandTotal: DcrTotals;
  days: DcrDayRow[];
  daysTotals: { shows: number; admits: number; housefullNet: number; net: number; pct: number };
  weeks: DcrWeekRow[];
  weeksTotals: { shows: number; admits: number; housefullNet: number; net: number; pct: number };
  deductions: {
    inrTax: number;
    msTax: number;
    totalNett: number;
    totalDeduction: number;
    finalTotal: number;
  };
  printedOn: string;
}

interface DcrApiResponse {
  ok: boolean;
  error?: string;
  report?: DcrReportData;
  availableFilters?: {
    branches?: { id: string; name: string }[];
    screens?: string[];
    movies?: string[];
  };
}

const fmt = (n: number | undefined) =>
  Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const DcrReportPage: React.FC = () => {
  const [branchId, setBranchId] = useState('');
  const [screen, setScreen] = useState('ALL');
  const [movie, setMovie] = useState('');
  const [distributor, setDistributor] = useState('');
  const [date, setDate] = useState('');
  const [week, setWeek] = useState('1');
  const [run, setRun] = useState('1');
  const [inrTax, setInrTax] = useState('0');
  const [msTax, setMsTax] = useState('0');

  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  const [screens, setScreens] = useState<string[]>([]);
  const [movies, setMovies] = useState<string[]>([]);
  const [report, setReport] = useState<DcrReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError('');
    const params = new URLSearchParams({
      branchId,
      screen,
      movie: movie.trim(),
      distributor: distributor.trim(),
      date,
      week: week || '1',
      run: run || '1',
      inrTax: inrTax || '0',
      msTax: msTax || '0'
    });
    try {
      const res = await royalFetch<DcrApiResponse>(`/api/reports/distributor-collection?${params.toString()}`);
      if (!res.ok || !res.json?.ok || !res.json.report) {
        setError(res.json?.error || 'Please sign in as Cinema Manager to view DCR Report.');
        setReport(null);
      } else {
        setReport(res.json.report);
        const f = res.json.availableFilters || {};
        if (Array.isArray(f.branches) && branches.length === 0) setBranches(f.branches);
        if (Array.isArray(f.screens)) setScreens(f.screens);
        if (Array.isArray(f.movies)) setMovies(f.movies);
      }
    } catch {
      setError('Network error loading Distributor Collection Report.');
    } finally {
      setLoading(false);
    }
  }, [branchId, screen, movie, distributor, date, week, run, inrTax, msTax, branches.length]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const exportCsv = () => {
    if (!report) return;
    const rows: (string | number)[][] = [
      ['Distributor Collection Report', report.header.cinemaName, report.header.movieName, report.header.distributorName, report.header.dateLabel],
      ['Screen', 'Show', 'Time', 'Class', 'Rate', 'Open No', 'CL No', 'Total Sold', 'Nett', 'CGST', 'SGST', 'Gross Receipts', 'Service Charge']
    ];
    report.shows.forEach(sh => {
      sh.classes.forEach(c => {
        rows.push([sh.screenName, sh.showLabel, sh.showTime, c.className, c.rate, c.openNo, c.clNo, c.totalSold, c.nett, c.cgst, c.sgst, c.grossReceipts, c.serviceCharge]);
      });
    });
    rows.push(['Todays Total', '', '', '', '', '', '', report.todaysTotal.totalSold, report.todaysTotal.nett, report.todaysTotal.cgst, report.todaysTotal.sgst, report.todaysTotal.grossReceipts, report.todaysTotal.serviceCharge]);
    rows.push(['Previous Total', '', '', '', '', '', '', report.previousTotal.totalSold, report.previousTotal.nett, report.previousTotal.cgst, report.previousTotal.sgst, report.previousTotal.grossReceipts, report.previousTotal.serviceCharge]);
    rows.push(['Grand Total', '', '', '', '', '', '', report.grandTotal.totalSold, report.grandTotal.nett, report.grandTotal.cgst, report.grandTotal.sgst, report.grandTotal.grossReceipts, report.grandTotal.serviceCharge]);
    const csv = rows.map(row => row.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `DCR_${report.header.date || 'all'}.csv`;
    a.click();
  };

  return (
    <div className="min-h-dvh flex flex-col bg-royal-cream text-royal-ink">
      <div className="print:hidden">
        <Navbar
          brandTitle="ROYAL CINEMA · DCR"
          items={[
            { label: 'Box Office', href: '/counter' },
            { label: 'Client Portal', href: '/portal' },
            { label: 'ERP Shell', href: '/erp' }
          ]}
        />
      </div>

      <Container className="py-6 space-y-5 flex-1">
        <div className="print:hidden rounded-2xl bg-white border border-royal-border p-4 shadow-xs space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase text-royal-ink-muted mb-1">Branch</label>
              <select value={branchId} onChange={e => { setBranchId(e.target.value); setScreen('ALL'); }} className="w-full min-h-[40px] rounded-lg border border-royal-border px-2.5 text-xs bg-white">
                {branches.length === 0 ? <option value="">All Branches</option> : branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-royal-ink-muted mb-1">Screen</label>
              <select value={screen} onChange={e => setScreen(e.target.value)} className="w-full min-h-[40px] rounded-lg border border-royal-border px-2.5 text-xs bg-white">
                <option value="ALL">All Screen</option>
                {screens.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-royal-ink-muted mb-1">Movie</label>
              <input list="dcrMoviesList" value={movie} onChange={e => setMovie(e.target.value)} placeholder="All / Movie Title" className="w-full min-h-[40px] rounded-lg border border-royal-border px-2.5 text-xs" />
              <datalist id="dcrMoviesList">{movies.map(m => <option key={m} value={m} />)}</datalist>
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-royal-ink-muted mb-1">Distributor</label>
              <input value={distributor} onChange={e => setDistributor(e.target.value)} placeholder="Distributor Name" className="w-full min-h-[40px] rounded-lg border border-royal-border px-2.5 text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-royal-ink-muted mb-1">Report Date (Empty = All)</label>
              <input type="date" value={date} onChange={e => setDate(e.target.value)} className="w-full min-h-[40px] rounded-lg border border-royal-border px-2.5 text-xs" />
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
            <div className="flex flex-wrap gap-2">
              <div>
                <label className="block text-[10px] font-bold uppercase text-royal-ink-muted">Week</label>
                <input type="number" min={1} value={week} onChange={e => setWeek(e.target.value)} className="w-16 min-h-[38px] rounded-lg border border-royal-border px-2 text-xs" />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-royal-ink-muted">Run</label>
                <input type="number" min={1} value={run} onChange={e => setRun(e.target.value)} className="w-16 min-h-[38px] rounded-lg border border-royal-border px-2 text-xs" />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-royal-ink-muted">INR Tax</label>
                <input type="number" min={0} value={inrTax} onChange={e => setInrTax(e.target.value)} className="w-20 min-h-[38px] rounded-lg border border-royal-border px-2 text-xs" />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-royal-ink-muted">MS Tax</label>
                <input type="number" min={0} value={msTax} onChange={e => setMsTax(e.target.value)} className="w-20 min-h-[38px] rounded-lg border border-royal-border px-2 text-xs" />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={loadReport}>Generate Report</Button>
              <Button variant="secondary" onClick={() => window.print()}>Print / PDF</Button>
              <Button variant="outline" onClick={exportCsv}>Export CSV</Button>
            </div>
          </div>
        </div>

        {loading && <div className="rounded-2xl bg-white border border-royal-border p-8 text-center text-sm text-royal-ink-muted">Loading Distributor Collection Report...</div>}
        {!loading && error && (
          <div className="rounded-2xl bg-white border border-red-200 p-8 text-center text-sm text-red-700 space-y-3">
            <p>{error}</p>
            <Button href="/login" variant="primary">Go to Login</Button>
          </div>
        )}

        {!loading && report && (
          <div className="bg-white border border-royal-border rounded-2xl p-4 sm:p-6 shadow-xs text-xs text-black space-y-4 overflow-x-auto">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start border-b border-black/20 pb-3">
              <div>
                <div className="font-bold text-sm">{report.header.cinemaName}</div>
                <div>{report.header.address}</div>
                <div>Phone: {report.header.phone || '-'}</div>
                <div>GSTIN: {report.header.gstin || '-'}</div>
              </div>
              <div className="text-center">
                <div className="font-extrabold text-sm tracking-wide">DISTRIBUTOR COLLECTION REPORT</div>
                <div className="mt-1 border border-black font-semibold py-0.5 bg-neutral-200">{report.header.cinemaName}</div>
                <div className="border-x border-b border-black font-semibold py-0.5">{report.header.movieName}</div>
                <div className="border-x border-b border-black py-0.5">{report.header.distributorName}</div>
              </div>
              <div className="md:text-right space-y-0.5">
                <div><strong>Date:</strong> {report.header.dateLabel}</div>
                <div><strong>Day:</strong> {report.header.dayName}</div>
                <div><strong>Week:</strong> {report.header.weekNum} · <strong>Day:</strong> {report.header.weekDayNum} · <strong>Run:</strong> {report.header.runNum}</div>
                <div><strong>Screen:</strong> {report.header.screenName}</div>
              </div>
            </div>

            <div className="overflow-x-auto w-full">
              <table className="w-full border-collapse border border-black text-[11px]">
                <thead>
                  <tr className="bg-neutral-100">
                    <th className="border border-black px-2 py-1.5 text-left">CLASS</th>
                    <th className="border border-black px-2 py-1.5 text-right">RATE</th>
                    <th className="border border-black px-2 py-1.5 text-center">OPEN NO</th>
                    <th className="border border-black px-2 py-1.5 text-center">CL NO</th>
                    <th className="border border-black px-2 py-1.5 text-center">TOTAL SOLD</th>
                    <th className="border border-black px-2 py-1.5 text-right">NETT</th>
                    <th className="border border-black px-2 py-1.5 text-right">CGST</th>
                    <th className="border border-black px-2 py-1.5 text-right">SGST</th>
                    <th className="border border-black px-2 py-1.5 text-right">GROSS RECEIPTS</th>
                    <th className="border border-black px-2 py-1.5 text-right">SERVICE CHARGE</th>
                  </tr>
                </thead>
                <tbody>
                  {report.shows.map((sh, i) => (
                    <React.Fragment key={i}>
                      <tr className="bg-neutral-50 font-bold">
                        <td colSpan={4} className="border border-black px-2 py-1">{sh.screenName} · {sh.showLabel}</td>
                        <td colSpan={6} className="border border-black px-2 py-1 text-center">@ {sh.showTime}</td>
                      </tr>
                      {sh.classes.map((c, j) => (
                        <tr key={j}>
                          <td className="border border-black px-2 py-1">{c.className}</td>
                          <td className="border border-black px-2 py-1 text-right">{fmt(c.rate)}</td>
                          <td className="border border-black px-2 py-1 text-center">{c.openNo}</td>
                          <td className="border border-black px-2 py-1 text-center">{c.clNo}</td>
                          <td className="border border-black px-2 py-1 text-center font-semibold">{c.totalSold}</td>
                          <td className="border border-black px-2 py-1 text-right">{fmt(c.nett)}</td>
                          <td className="border border-black px-2 py-1 text-right">{fmt(c.cgst)}</td>
                          <td className="border border-black px-2 py-1 text-right">{fmt(c.sgst)}</td>
                          <td className="border border-black px-2 py-1 text-right font-semibold">{fmt(c.grossReceipts)}</td>
                          <td className="border border-black px-2 py-1 text-right">{fmt(c.serviceCharge)}</td>
                        </tr>
                      ))}
                      <tr className="bg-neutral-200 font-bold">
                        <td colSpan={4} className="border border-black px-2 py-1">Total :</td>
                        <td className="border border-black px-2 py-1 text-center">{sh.totalSold}</td>
                        <td className="border border-black px-2 py-1 text-right">{fmt(sh.nett)}</td>
                        <td className="border border-black px-2 py-1 text-right">{fmt(sh.cgst)}</td>
                        <td className="border border-black px-2 py-1 text-right">{fmt(sh.sgst)}</td>
                        <td className="border border-black px-2 py-1 text-right">{fmt(sh.grossReceipts)}</td>
                        <td className="border border-black px-2 py-1 text-right">{fmt(sh.serviceCharge)}</td>
                      </tr>
                    </React.Fragment>
                  ))}
                  {[
                    { label: "Today's Total :", data: report.todaysTotal, cls: 'bg-white font-bold' },
                    { label: 'Previous Total :', data: report.previousTotal, cls: 'bg-white font-bold' },
                    { label: 'Grand Total :', data: report.grandTotal, cls: 'bg-neutral-200 font-extrabold' }
                  ].map(row => (
                    <tr key={row.label} className={row.cls}>
                      <td colSpan={4} className="border border-black px-2 py-1">{row.label}</td>
                      <td className="border border-black px-2 py-1 text-center">{row.data.totalSold}</td>
                      <td className="border border-black px-2 py-1 text-right">{fmt(row.data.nett)}</td>
                      <td className="border border-black px-2 py-1 text-right">{fmt(row.data.cgst)}</td>
                      <td className="border border-black px-2 py-1 text-right">{fmt(row.data.sgst)}</td>
                      <td className="border border-black px-2 py-1 text-right">{fmt(row.data.grossReceipts)}</td>
                      <td className="border border-black px-2 py-1 text-right">{fmt(row.data.serviceCharge)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <table className="w-full border-collapse border border-black text-[11px]">
                <thead>
                  <tr className="bg-neutral-100">
                    <th className="border border-black px-2 py-1">Days</th>
                    <th className="border border-black px-2 py-1">Shows</th>
                    <th className="border border-black px-2 py-1">Admits</th>
                    <th className="border border-black px-2 py-1 text-right">Housefull Net</th>
                    <th className="border border-black px-2 py-1 text-right">Net</th>
                    <th className="border border-black px-2 py-1 text-right">%</th>
                  </tr>
                </thead>
                <tbody>
                  {report.days.map((d, i) => (
                    <tr key={i}>
                      <td className="border border-black px-2 py-1">{d.label} : {d.dayNum}</td>
                      <td className="border border-black px-2 py-1 text-center">{d.shows}</td>
                      <td className="border border-black px-2 py-1 text-center">{d.admits}</td>
                      <td className="border border-black px-2 py-1 text-right">{fmt(d.housefullNet)}</td>
                      <td className="border border-black px-2 py-1 text-right">{fmt(d.net)}</td>
                      <td className="border border-black px-2 py-1 text-right">{fmt(d.pct)}</td>
                    </tr>
                  ))}
                  <tr className="bg-neutral-200 font-bold">
                    <td className="border border-black px-2 py-1">Total :</td>
                    <td className="border border-black px-2 py-1 text-center">{report.daysTotals.shows}</td>
                    <td className="border border-black px-2 py-1 text-center">{report.daysTotals.admits}</td>
                    <td className="border border-black px-2 py-1 text-right">{fmt(report.daysTotals.housefullNet)}</td>
                    <td className="border border-black px-2 py-1 text-right">{fmt(report.daysTotals.net)}</td>
                    <td className="border border-black px-2 py-1 text-right">{fmt(report.daysTotals.pct)}</td>
                  </tr>
                </tbody>
              </table>

              <table className="w-full border-collapse border border-black text-[11px]">
                <thead>
                  <tr className="bg-neutral-100">
                    <th className="border border-black px-2 py-1">Week</th>
                    <th className="border border-black px-2 py-1">Shows</th>
                    <th className="border border-black px-2 py-1">Admits</th>
                    <th className="border border-black px-2 py-1 text-right">Housefull Net</th>
                    <th className="border border-black px-2 py-1 text-right">Net</th>
                    <th className="border border-black px-2 py-1 text-right">%</th>
                  </tr>
                </thead>
                <tbody>
                  {report.weeks.map((w, i) => (
                    <tr key={i}>
                      <td className="border border-black px-2 py-1 text-center">{w.week}</td>
                      <td className="border border-black px-2 py-1 text-center">{w.shows}</td>
                      <td className="border border-black px-2 py-1 text-center">{w.admits}</td>
                      <td className="border border-black px-2 py-1 text-right">{fmt(w.housefullNet)}</td>
                      <td className="border border-black px-2 py-1 text-right">{fmt(w.net)}</td>
                      <td className="border border-black px-2 py-1 text-right">{fmt(w.pct)}</td>
                    </tr>
                  ))}
                  <tr className="bg-neutral-200 font-bold">
                    <td className="border border-black px-2 py-1">Total :</td>
                    <td className="border border-black px-2 py-1 text-center">{report.weeksTotals.shows}</td>
                    <td className="border border-black px-2 py-1 text-center">{report.weeksTotals.admits}</td>
                    <td className="border border-black px-2 py-1 text-right">{fmt(report.weeksTotals.housefullNet)}</td>
                    <td className="border border-black px-2 py-1 text-right">{fmt(report.weeksTotals.net)}</td>
                    <td className="border border-black px-2 py-1 text-right">{fmt(report.weeksTotals.pct)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="border border-black p-3 flex flex-wrap justify-between gap-3 font-bold">
              <span>Total Nett: {fmt(report.deductions.totalNett)}</span>
              <span>Total Deduction: {fmt(report.deductions.totalDeduction)}</span>
              <span>Final Total: {fmt(report.deductions.finalTotal)}</span>
            </div>
          </div>
        )}
      </Container>
    </div>
  );
};
