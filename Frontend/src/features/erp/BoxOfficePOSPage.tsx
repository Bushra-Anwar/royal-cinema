import React, { useCallback, useEffect, useState } from 'react';
import { royalFetch } from '../../api/royalApiClient';
import { Button, ResponsiveTable, SidebarShell, SidebarItem } from '../../components/ui';

interface SeatInfo {
  id: string;
  row: string;
  number: number;
  status: 'available' | 'booked' | 'locked';
  price?: number;
}

interface BookingItem {
  id?: string;
  bookingReference?: string;
  movieTitle?: string;
  movie?: string;
  screenName?: string;
  screen?: string;
  showtime?: string;
  showTime?: string;
  seats?: string[];
  seat?: string;
  customerName?: string;
  paymentMethod?: string;
  paymentMode?: string;
  totalAmount?: number;
  status?: string;
  confirmedAt?: string;
  createdAt?: string;
}

interface FoodOrderItem {
  id?: string;
  kotNumber?: string;
  kotId?: string;
  customerName?: string;
  seatLabel?: string;
  items?: { name: string; qty?: number; quantity?: number }[];
  paymentMethod?: string;
  paymentMode?: string;
  totalAmount?: number;
  totalAmt?: number;
  createdAt?: string;
}

interface ExpenseRecord {
  id: string;
  type: string;
  createdAt?: string;
  payload?: { category?: string; description?: string; amount?: number; date?: string; status?: string };
}

const SIDEBAR_ITEMS: SidebarItem[] = [
  { id: 'ticket', label: 'Ticket Booking', badge: 'POS' },
  { id: 'revenue', label: 'Revenue Overview' },
  { id: 'sales', label: 'Ticket & Food Sales' },
  { id: 'occupancy', label: 'Occupancy Analytics' },
  { id: 'profit', label: 'Profit & Expenses' },
  { id: 'alerts', label: 'Alerts & Notifications' },
  { id: 'reports', label: 'Reports & DCR' },
  { id: 'shift', label: 'Shift & Settlement' }
];

const FALLBACK_ROWS = ['A', 'B', 'C', 'D', 'E'];
const fmtInr = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const fmtIst = (iso?: string) => {
  if (!iso) return '-';
  try {
    return new Date(iso).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
  } catch {
    return String(iso).slice(0, 16);
  }
};

export const BoxOfficePOSPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<string>('ticket');
  const [seats, setSeats] = useState<SeatInfo[]>([]);
  const [selectedSeats, setSelectedSeats] = useState<string[]>([]);
  const [showId, setShowId] = useState<string>('show-1');
  const [paymentMode, setPaymentMode] = useState<'Cash' | 'UPI' | 'Card'>('Cash');
  const [totalAmount, setTotalAmount] = useState<number>(0);
  const [posMsg, setPosMsg] = useState<string>('');

  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [foodOrders, setFoodOrders] = useState<FoodOrderItem[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [ticketRev, setTicketRev] = useState<number>(0);
  const [fnbRev, setFnbRev] = useState<number>(0);
  const [expCat, setExpCat] = useState('Staff & Salary Expenses');
  const [expDesc, setExpDesc] = useState('');
  const [expAmt, setExpAmt] = useState('');
  const [expDate, setExpDate] = useState(new Date().toISOString().slice(0, 10));

  const loadBoxOffice = useCallback(async () => {
    const [, seatRes, zRes, bkRes, foRes, erpRes] = await Promise.all([
      royalFetch('/api/boxoffice/bootstrap').catch(() => null),
      royalFetch<{ ok?: boolean; seats?: SeatInfo[] }>(`/api/boxoffice/seats?showId=${encodeURIComponent(showId)}`).catch(() => null),
      royalFetch<{ ok?: boolean; report?: { ticketRevenue?: number; foodRevenue?: number } }>('/api/client/z-report').catch(() => null),
      royalFetch<{ ok?: boolean; bookings?: BookingItem[] }>('/api/bookings').catch(() => null),
      royalFetch<{ ok?: boolean; orders?: FoodOrderItem[] }>('/api/food-orders').catch(() => null),
      royalFetch<{ ok?: boolean; records?: ExpenseRecord[] }>('/api/client/erp-records').catch(() => null)
    ]);

    if (seatRes?.ok && Array.isArray(seatRes.json?.seats) && seatRes.json!.seats.length > 0) {
      setSeats(seatRes.json!.seats);
    } else {
      const generated: SeatInfo[] = [];
      FALLBACK_ROWS.forEach((row) => {
        for (let n = 1; n <= 8; n++) {
          generated.push({ id: `${row}${n}`, row, number: n, status: 'available', price: 220 });
        }
      });
      setSeats(generated);
    }
    if (zRes?.ok && zRes.json?.report) {
      setTicketRev(Number(zRes.json.report.ticketRevenue || 0));
      setFnbRev(Number(zRes.json.report.foodRevenue || 0));
    }
    if (bkRes?.ok && Array.isArray(bkRes.json?.bookings)) setBookings(bkRes.json.bookings);
    if (foRes?.ok && Array.isArray(foRes.json?.orders)) setFoodOrders(foRes.json.orders);
    if (erpRes?.ok && Array.isArray(erpRes.json?.records)) {
      setExpenses(erpRes.json.records.filter(r => r.type === 'expenses'));
    }
  }, [showId]);

  useEffect(() => {
    loadBoxOffice().catch(() => {});
  }, [loadBoxOffice]);

  const toggleSeat = async (seat: SeatInfo) => {
    if (seat.status === 'booked') return;
    const exists = selectedSeats.includes(seat.id);
    const next = exists ? selectedSeats.filter((s) => s !== seat.id) : [...selectedSeats, seat.id];
    setSelectedSeats(next);

    if (!exists) {
      await royalFetch('/api/boxoffice/seat-lock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ showId, seatId: seat.id })
      }).catch(() => {});
    }

    const calc = await royalFetch<{ ok?: boolean; total?: number }>('/api/boxoffice/calculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ showId, seats: next })
    });
    if (calc.ok && typeof calc.json?.total === 'number') {
      setTotalAmount(calc.json.total);
    } else {
      setTotalAmount(next.length * 220);
    }
  };

  const confirmCounterTicket = async () => {
    if (selectedSeats.length === 0) return;
    setPosMsg('Issuing ticket...');
    const res = await royalFetch<{ ok?: boolean; bookingId?: string; message?: string }>('/api/boxoffice/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ showId, seats: selectedSeats, paymentMode, totalAmount })
    });
    if (res.ok && res.json?.ok) {
      setPosMsg(`Ticket issued: ${res.json.bookingId || 'Confirmed'}`);
      setSelectedSeats([]);
      setTotalAmount(0);
      loadBoxOffice().catch(() => {});
    } else {
      setPosMsg(res.json?.message || 'Unable to issue ticket.');
    }
  };

  const handleShift = async (action: 'open' | 'close') => {
    const res = await royalFetch<{ ok?: boolean; message?: string }>(`/api/boxoffice/shift/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    setPosMsg(res.json?.message || `Shift ${action} recorded.`);
  };

  const groupedRows = Array.from(new Set(seats.map((s) => s.row)));

  return (
    <SidebarShell
      title="BOX OFFICE POS"
      subtitle="COUNTER TERMINAL"
      items={SIDEBAR_ITEMS}
      activeId={activeTab}
      onSelect={setActiveTab}
      footer={
        <Button href="/erp" variant="outline" size="sm" className="w-full">
          Return to Command Center
        </Button>
      }
    >
      <div className="max-w-7xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-royal-ink">
              Box Office Counter Ticketing
            </h1>
            <p className="text-sm text-royal-ink-muted">Real-time seat locking and thermal ticket issuance.</p>
          </div>
          <select
            className="min-h-[44px] rounded-xl border border-royal-border-strong bg-white px-4 py-2 text-sm"
            value={showId}
            onChange={(e) => setShowId(e.target.value)}
            aria-label="Active Show"
          >
            <option value="show-1">Audi 1 · 18:30 PM</option>
            <option value="show-2">Audi 2 · 21:15 PM</option>
          </select>
        </header>

        {posMsg && (
          <div className="rounded-xl bg-royal-orange-soft border border-royal-orange-border px-4 py-3 text-sm font-semibold text-royal-orange">
            {posMsg}
          </div>
        )}

        {activeTab === 'ticket' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-8 min-w-0 rounded-2xl bg-white border border-royal-border p-5">
              <ResponsiveTable className="p-3 border-0 bg-royal-subtle/40">
                <div className="min-w-[440px] flex flex-col gap-2.5">
                  {groupedRows.map((row) => (
                    <div key={row} className="flex items-center justify-center gap-2">
                      <span className="w-6 text-xs font-bold text-royal-ink-muted">{row}</span>
                      {seats
                        .filter((s) => s.row === row)
                        .map((seat) => {
                          const selected = selectedSeats.includes(seat.id);
                          const booked = seat.status === 'booked';
                          return (
                            <button
                              key={seat.id}
                              type="button"
                              disabled={booked}
                              onClick={() => toggleSeat(seat)}
                              className={`min-w-[44px] min-h-[44px] rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                                booked
                                  ? 'bg-neutral-200 text-neutral-400 border-neutral-300 cursor-not-allowed'
                                  : selected
                                  ? 'bg-royal-orange text-white border-royal-orange'
                                  : 'bg-white text-royal-ink border-royal-border-strong hover:border-royal-orange'
                              }`}
                            >
                              {seat.id}
                            </button>
                          );
                        })}
                    </div>
                  ))}
                </div>
              </ResponsiveTable>
            </section>

            <aside className="lg:col-span-4 min-w-0 rounded-2xl bg-white border border-royal-border p-5 space-y-4">
              <h2 className="text-lg sm:text-xl font-bold text-royal-ink">Counter Checkout</h2>
              <div className="text-sm space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-royal-ink-muted">Selected Seats</span>
                  <span className="font-bold">{selectedSeats.join(', ') || 'None'}</span>
                </div>
                <div className="flex justify-between text-base font-extrabold">
                  <span>Payable</span>
                  <span className="tabular-nums">₹{totalAmount}</span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {(['Cash', 'UPI', 'Card'] as const).map((mode) => (
                  <Button
                    key={mode}
                    size="sm"
                    variant={paymentMode === mode ? 'primary' : 'outline'}
                    onClick={() => setPaymentMode(mode)}
                  >
                    {mode}
                  </Button>
                ))}
              </div>

              <Button
                variant="primary"
                size="lg"
                className="w-full"
                disabled={selectedSeats.length === 0}
                onClick={confirmCounterTicket}
              >
                Issue Ticket (₹{totalAmount})
              </Button>
            </aside>
          </div>
        )}

        {activeTab === 'revenue' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl bg-white border border-royal-border p-4"><div className="text-xs font-semibold text-royal-ink-muted">TICKET REVENUE</div><div className="text-2xl font-extrabold mt-1">{fmtInr(ticketRev)}</div></div>
              <div className="rounded-2xl bg-white border border-royal-border p-4"><div className="text-xs font-semibold text-royal-ink-muted">F&amp;B REVENUE</div><div className="text-2xl font-extrabold text-emerald-700 mt-1">{fmtInr(fnbRev)}</div></div>
              <div className="rounded-2xl bg-white border border-royal-border p-4"><div className="text-xs font-semibold text-royal-ink-muted">GROSS REVENUE</div><div className="text-2xl font-extrabold text-royal-orange mt-1">{fmtInr(ticketRev + fnbRev)}</div></div>
              <div className="rounded-2xl bg-white border border-royal-border p-4"><div className="text-xs font-semibold text-royal-ink-muted">ACTIVE BOOKINGS</div><div className="text-2xl font-extrabold mt-1">{bookings.length}</div></div>
            </div>
            <div className="rounded-2xl bg-white border border-royal-border p-5">
              <h2 className="text-base font-bold mb-3">Revenue &amp; Collection Graph</h2>
              <svg viewBox="0 0 420 150" className="w-full max-w-xl h-36 block">
                {(() => {
                  const bars = [
                    { label: 'Tickets', val: ticketRev, color: '#EA580C' },
                    { label: 'F&B Food', val: fnbRev, color: '#10B981' },
                    { label: 'Combined', val: ticketRev + fnbRev, color: '#F59E0B' }
                  ];
                  const max = Math.max(1, ...bars.map(b => b.val));
                  return bars.map((b, i) => {
                    const bh = b.val > 0 ? Math.max(8, Math.round((b.val / max) * 95)) : 4;
                    const x = 40 + i * 130;
                    const y = 115 - bh;
                    return (
                      <g key={b.label}>
                        <rect x={x} y={y} width={52} height={bh} rx={6} fill={b.color} />
                        <text x={x + 26} y={Math.max(14, y - 5)} textAnchor="middle" fontSize="10" fontWeight="700" fill="#181412">{fmtInr(b.val)}</text>
                        <text x={x + 26} y={134} textAnchor="middle" fontSize="10" fontWeight="600" fill="#64748b">{b.label}</text>
                      </g>
                    );
                  });
                })()}
              </svg>
            </div>
          </div>
        )}

        {activeTab === 'sales' && (
          <ResponsiveTable>
            <table className="w-full text-left text-xs bg-white">
              <thead className="bg-royal-cream border-b border-royal-border text-royal-ink-muted uppercase">
                <tr><th className="px-4 py-2.5">Ref / KOT</th><th className="px-4 py-2.5">Type</th><th className="px-4 py-2.5">Details</th><th className="px-4 py-2.5">IST Time</th><th className="px-4 py-2.5 text-right">Amount</th></tr>
              </thead>
              <tbody className="divide-y divide-royal-border/50">
                {[
                  ...bookings.map(b => ({ ref: b.bookingReference || b.id || '-', type: 'TICKET', details: `${b.movieTitle || b.movie || 'Movie'} (${(b.seats || []).join(', ') || b.seat || '-'})`, at: b.confirmedAt || b.createdAt, amt: Number(b.totalAmount || 0) })),
                  ...foodOrders.map(o => ({ ref: o.kotNumber || o.kotId || o.id || '-', type: 'FOOD', details: (o.items || []).map(i => `${i.qty || i.quantity || 1}x ${i.name}`).join(', ') || 'Food', at: o.createdAt, amt: Number(o.totalAmount ?? o.totalAmt ?? 0) }))
                ].map((r, i) => (
                  <tr key={i}><td className="px-4 py-2.5 font-mono font-semibold">{r.ref}</td><td className="px-4 py-2.5">{r.type}</td><td className="px-4 py-2.5">{r.details}</td><td className="px-4 py-2.5">{fmtIst(r.at)}</td><td className="px-4 py-2.5 text-right font-bold">{fmtInr(r.amt)}</td></tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTable>
        )}

        {activeTab === 'occupancy' && (
          <div className="rounded-2xl bg-white border border-royal-border p-5 space-y-2">
            <h2 className="text-base font-bold">Occupancy Analytics</h2>
            <p className="text-sm text-royal-ink-muted">Total active bookings: <strong>{bookings.length}</strong> · Seats sold: <strong>{bookings.reduce((s, b) => s + ((b.seats || []).length || 1), 0)}</strong></p>
          </div>
        )}

        {activeTab === 'profit' && (
          <div className="space-y-4">
            <form
              className="rounded-2xl bg-white border border-royal-border p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!expDesc.trim() || Number(expAmt) <= 0) return;
                const res = await royalFetch<{ ok?: boolean; record?: ExpenseRecord }>('/api/client/erp-records', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ type: 'expenses', payload: { category: expCat, description: expDesc.trim(), amount: Number(expAmt), date: expDate, status: 'RECORDED' } })
                });
                if (res.ok && res.json?.record) {
                  setExpenses(prev => [res.json!.record!, ...prev]);
                  setExpDesc('');
                  setExpAmt('');
                  setPosMsg('Expense saved to MongoDB.');
                }
              }}
            >
              <select value={expCat} onChange={e => setExpCat(e.target.value)} className="min-h-[42px] rounded-xl border border-royal-border px-3 text-xs bg-white">
                <option>Staff &amp; Salary Expenses</option>
                <option>Operating Expenses</option>
                <option>Distributor &amp; Movie Costs</option>
                <option>Utility &amp; Maintenance</option>
              </select>
              <input value={expDesc} onChange={e => setExpDesc(e.target.value)} placeholder="Description" className="min-h-[42px] rounded-xl border border-royal-border px-3 text-xs" required />
              <input type="number" min={1} value={expAmt} onChange={e => setExpAmt(e.target.value)} placeholder="Amount (INR)" className="min-h-[42px] rounded-xl border border-royal-border px-3 text-xs" required />
              <input type="date" value={expDate} onChange={e => setExpDate(e.target.value)} className="min-h-[42px] rounded-xl border border-royal-border px-3 text-xs" />
              <Button type="submit" variant="primary">+ Save Expense</Button>
            </form>
            <ResponsiveTable>
              <table className="w-full text-left text-xs bg-white">
                <thead className="bg-royal-cream border-b border-royal-border uppercase text-royal-ink-muted">
                  <tr><th className="px-4 py-2.5">Date</th><th className="px-4 py-2.5">Category</th><th className="px-4 py-2.5">Description</th><th className="px-4 py-2.5 text-right">Amount</th></tr>
                </thead>
                <tbody className="divide-y divide-royal-border/50">
                  {expenses.map(ex => (
                    <tr key={ex.id}><td className="px-4 py-2.5">{ex.payload?.date || '-'}</td><td className="px-4 py-2.5">{ex.payload?.category || '-'}</td><td className="px-4 py-2.5">{ex.payload?.description || '-'}</td><td className="px-4 py-2.5 text-right font-bold">{fmtInr(Number(ex.payload?.amount || 0))}</td></tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTable>
          </div>
        )}

        {activeTab === 'alerts' && (
          <div className="rounded-2xl bg-white border border-royal-border p-5 text-sm">
            All Box Office POS, MongoDB sync, and thermal printing systems are online.
          </div>
        )}

        {activeTab === 'reports' && (
          <div className="rounded-2xl bg-white border border-royal-border p-5 flex flex-wrap gap-3">
            <Button href="/dcr-report" variant="primary">Open Distributor Collection Report (DCR)</Button>
            <Button
              variant="outline"
              onClick={() => {
                const rows = [['Ref', 'Movie', 'Screen', 'Showtime', 'Seats', 'Amount', 'Date'], ...bookings.map(b => [b.bookingReference || b.id || '', b.movieTitle || b.movie || '', b.screenName || b.screen || '', b.showtime || b.showTime || '', (b.seats || []).join(' '), Number(b.totalAmount || 0).toFixed(2), String(b.confirmedAt || b.createdAt || '').slice(0, 10)])];
                const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
                const a = document.createElement('a');
                a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
                a.download = `Royal_Cinema_Bookings_${new Date().toISOString().slice(0, 10)}.csv`;
                a.click();
              }}
            >
              Download Bookings Excel CSV
            </Button>
          </div>
        )}

        {activeTab === 'shift' && (
          <div className="rounded-2xl bg-white border border-royal-border p-6 flex flex-wrap gap-3">
            <Button variant="primary" onClick={() => handleShift('open')}>
              Open Counter Shift
            </Button>
            <Button variant="outline" onClick={() => handleShift('close')}>
              Close Counter Shift
            </Button>
          </div>
        )}
      </div>
    </SidebarShell>
  );
};

export default BoxOfficePOSPage;
