import React, { useCallback, useEffect, useState } from 'react';
import { royalFetch } from '../../api/royalApiClient';
import { useSession } from '../../hooks/useSession';
import { Button, Modal, ResponsiveTable, SidebarShell, type SidebarItem } from '../../components/ui';

interface SeatInfo {
  id: string;
  row: string;
  number: number;
  status: 'available' | 'booked' | 'locked';
  price?: number;
}

interface ShowOption {
  id: string;
  movieTitle?: string;
  screenId?: string;
  screenName?: string;
  startTime?: string;
  showtime?: string;
}

interface BookingRow {
  id: string;
  bookingRef?: string;
  movieTitle?: string;
  showtime?: string;
  seats?: string[];
  totalAmount?: number;
  paymentMode?: string;
  status?: string;
  refundAmount?: number;
  customerName?: string;
  customerMobile?: string;
  createdAt?: string;
}

const SIDEBAR_ITEMS: SidebarItem[] = [
  { id: 'ticket', label: 'Ticket', badge: 'BOOKING', section: 'OPERATIONAL TERMINALS' },
  { id: 'revenue', label: 'Revenue Overview', section: 'OPERATIONAL TERMINALS' },
  { id: 'sales', label: 'Ticket & Food Sales', section: 'OPERATIONAL TERMINALS' },
  { id: 'occupancy', label: 'Occupancy Analytics', section: 'OPERATIONAL TERMINALS' },
  { id: 'profit', label: 'Profit & Expenses', section: 'OPERATIONAL TERMINALS' },
  { id: 'alerts', label: 'Alerts & Notifications', section: 'OPERATIONAL TERMINALS' },
  { id: 'reports', label: 'Reports & Analytics', section: 'OPERATIONAL TERMINALS' }
];

const BO_SUB_TABS = [
  { id: 'bo_dashboard', label: '1. Counter Dashboard' },
  { id: 'bo_booking', label: '2. New Ticket Booking' },
  { id: 'bo_seats', label: '3. Seat Map & Reservations' },
  { id: 'bo_summary', label: '4. Booking Summary' },
  { id: 'bo_payment', label: '5. Payment & Checkout' },
  { id: 'bo_printing', label: '6. Ticket Printing' },
  { id: 'bo_history', label: '7. Booking History' },
  { id: 'bo_refunds', label: '8. Cancellation & Refunds' },
  { id: 'bo_transactions', label: '9. Counter Transactions' },
  { id: 'bo_shift', label: '10. Shift & Cash Closing' }
] as const;

const FALLBACK_ROWS = ['A', 'B', 'C', 'D', 'E', 'F'];

export const BoxOfficePOSPage: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const session = useSession();
  const [activeTab, setActiveTab] = useState<string>('ticket');
  const [boSubTab, setBoSubTab] = useState<string>('bo_dashboard');
  const [shows, setShows] = useState<ShowOption[]>([]);
  const [seats, setSeats] = useState<SeatInfo[]>([]);
  const [selectedSeats, setSelectedSeats] = useState<string[]>([]);
  const [showId, setShowId] = useState<string>('show-1');
  const [counterName, setCounterName] = useState<string>('Counter 1');
  const [paymentMode, setPaymentMode] = useState<'Cash' | 'UPI' | 'Card'>('Cash');
  const [customerName, setCustomerName] = useState<string>('');
  const [customerMobile, setCustomerMobile] = useState<string>('');
  const [totalAmount, setTotalAmount] = useState<number>(0);
  const [posMsg, setPosMsg] = useState<string>('');
  const [bookings, setBookings] = useState<BookingRow[]>([]);
  const [receiptBooking, setReceiptBooking] = useState<BookingRow | null>(null);
  const [cancelTarget, setCancelTarget] = useState<BookingRow | null>(null);
  const [cancelFee, setCancelFee] = useState<string>('0');
  const [cancelReason, setCancelReason] = useState<string>('Customer requested cancellation');
  const [openingCash, setOpeningCash] = useState<string>('2000');
  const [actualCash, setActualCash] = useState<string>('');
  const [activeShiftId, setActiveShiftId] = useState<string>('');
  const [gateCode, setGateCode] = useState<string>('');
  const [gateResult, setGateResult] = useState<string>('');
  const [scanLogs, setScanLogs] = useState<Array<{ id?: string; ticketCode?: string; status?: string; screenName?: string; scannedAt?: string }>>([]);
  const [distributors, setDistributors] = useState<Array<{ id: string; companyName?: string; contactPerson?: string; gstin?: string }>>([]);
  const [auditLogs, setAuditLogs] = useState<Array<{ id?: string; action?: string; actorName?: string; targetResource?: string; createdAt?: string }>>([]);

  const activeShow = shows.find((s) => s.id === showId);

  const loadBoxOffice = useCallback(async () => {
    const boot = await royalFetch<{ ok?: boolean; shows?: ShowOption[]; activeShift?: { id?: string } }>('/api/boxoffice/bootstrap').catch(() => null);
    if (boot?.ok && Array.isArray(boot.json?.shows) && boot.json!.shows.length > 0) {
      setShows(boot.json!.shows);
      if (!boot.json!.shows.some((s) => s.id === showId)) {
        setShowId(boot.json!.shows[0].id);
      }
    }
    if (boot?.ok && boot.json?.activeShift?.id) {
      setActiveShiftId(boot.json.activeShift.id);
    }

    const seatRes = await royalFetch<{ ok?: boolean; seats?: SeatInfo[] }>(
      `/api/boxoffice/seats?showId=${encodeURIComponent(showId)}`
    );
    if (seatRes.ok && Array.isArray(seatRes.json?.seats) && seatRes.json!.seats.length > 0) {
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

    const bRes = await royalFetch<BookingRow[] | { ok?: boolean; bookings?: BookingRow[] }>('/api/bookings');
    if (bRes.ok && bRes.json) {
      const list = Array.isArray(bRes.json) ? bRes.json : (Array.isArray(bRes.json.bookings) ? bRes.json.bookings : []);
      setBookings(list.slice(0, 40));
    }
    const [logsRes, erpRes, audRes] = await Promise.all([
      royalFetch<{ ok?: boolean; logs?: Array<{ id?: string; ticketCode?: string; status?: string; screenName?: string; scannedAt?: string }> }>('/api/tickets/scan-logs').catch(() => null),
      royalFetch<{ ok?: boolean; distributors?: Array<{ id: string; companyName?: string; contactPerson?: string; gstin?: string }> }>('/api/movies-erp/bootstrap').catch(() => null),
      royalFetch<{ ok?: boolean; logs?: Array<{ id?: string; action?: string; actorName?: string; targetResource?: string; createdAt?: string }> }>('/api/audit-logs/list').catch(() => null)
    ]);
    if (logsRes?.ok && Array.isArray(logsRes.json?.logs)) setScanLogs(logsRes.json!.logs);
    if (erpRes?.ok && Array.isArray(erpRes.json?.distributors)) setDistributors(erpRes.json!.distributors);
    if (audRes?.ok && Array.isArray(audRes.json?.logs)) setAuditLogs(audRes.json!.logs.slice(0, 50));
  }, [showId]);

  const handleValidateGate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gateCode.trim()) return;
    setGateResult('Validating ticket...');
    const res = await royalFetch<{ ok?: boolean; status?: string; error?: string }>('/api/tickets/validate-entry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticketCode: gateCode.trim(), gateName: 'Main Gate #1' })
    });
    setGateResult(res.ok && res.json?.ok ? `VALID ENTRY (${res.json.status || 'VERIFIED'})` : `BLOCKED: ${res.json?.error || 'Invalid ticket'}`);
    await loadBoxOffice();
  };

  useEffect(() => {
    loadBoxOffice().catch(() => { });
  }, [loadBoxOffice]);

  const toggleSeat = async (seat: SeatInfo) => {
    if (seat.status === 'booked') return;
    const exists = selectedSeats.includes(seat.id);
    const next = exists ? selectedSeats.filter((s) => s !== seat.id) : [...selectedSeats, seat.id];
    setSelectedSeats(next);

    await royalFetch(exists ? '/api/boxoffice/seat-unlock' : '/api/boxoffice/seat-lock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        showId,
        screenId: activeShow?.screenId || '',
        movieTitle: activeShow?.movieTitle || '',
        showtime: activeShow?.startTime || activeShow?.showtime || '',
        seats: [seat.id]
      })
    }).catch(() => { });

    const calc = await royalFetch<{ ok?: boolean; total?: number; grandTotal?: number }>('/api/boxoffice/calculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ showId, screenId: activeShow?.screenId || '', seats: next })
    });
    if (calc.ok && typeof (calc.json?.grandTotal ?? calc.json?.total) === 'number') {
      setTotalAmount(Number(calc.json?.grandTotal ?? calc.json?.total));
    } else {
      setTotalAmount(next.length * 220);
    }
  };

  const confirmCounterTicket = async () => {
    if (selectedSeats.length === 0) return;
    setPosMsg('Issuing ticket...');
    const res = await royalFetch<{ ok?: boolean; bookingId?: string; booking?: BookingRow; message?: string }>('/api/boxoffice/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        showId,
        screenId: activeShow?.screenId || '',
        movieTitle: activeShow?.movieTitle || 'Feature Show',
        showtime: activeShow?.startTime || activeShow?.showtime || '18:30',
        counterName,
        seats: selectedSeats,
        paymentMode,
        customerName: customerName.trim() || 'Walk-in Guest',
        customerMobile: customerMobile.trim(),
        totalAmount
      })
    });
    if (res.ok && res.json?.ok) {
      const issued: BookingRow = res.json.booking || {
        id: res.json.bookingId || `TKT-${Date.now()}`,
        bookingRef: res.json.bookingId || `TKT-${Date.now()}`,
        movieTitle: activeShow?.movieTitle || 'Feature Show',
        showtime: activeShow?.startTime || activeShow?.showtime || '18:30',
        seats: [...selectedSeats],
        totalAmount,
        paymentMode,
        status: 'CONFIRMED',
        customerName: customerName.trim() || 'Walk-in Guest',
        createdAt: new Date().toISOString()
      };
      setPosMsg(`Ticket issued: ${issued.bookingRef || issued.id}`);
      setReceiptBooking(issued);
      setSelectedSeats([]);
      setTotalAmount(0);
      setCustomerName('');
      setCustomerMobile('');
      await loadBoxOffice();
    } else {
      setPosMsg(res.json?.message || 'Unable to issue ticket.');
    }
  };

  const handleReprint = async (booking: BookingRow) => {
    await royalFetch('/api/boxoffice/reprint', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookingId: booking.id })
    }).catch(() => { });
    setReceiptBooking(booking);
  };

  const handleCancelBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    const res = await royalFetch<{ ok?: boolean; error?: string; message?: string; booking?: BookingRow }>('/api/bookings/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookingId: cancelTarget.id,
        cancellationFee: Number(cancelFee) || 0,
        reason: cancelReason
      })
    });
    if (res.ok && res.json?.ok) {
      setPosMsg(`Booking ${cancelTarget.bookingRef || cancelTarget.id} cancelled & refunded (₹${res.json.booking?.refundAmount ?? 0}).`);
      setCancelTarget(null);
      await loadBoxOffice();
    } else {
      setPosMsg(res.json?.error || res.json?.message || 'Cancellation failed (Manager/Admin permission required).');
    }
  };

  const handleShift = async (action: 'open' | 'close') => {
    const body = action === 'open'
      ? { counterName, openingCash: Number(openingCash) || 0 }
      : { shiftId: activeShiftId, actualCash: Number(actualCash) || 0, notes: 'Closed from React Box Office POS' };
    const res = await royalFetch<{ ok?: boolean; shift?: { id?: string }; message?: string; error?: string }>(`/api/boxoffice/shift/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (res.ok && res.json?.shift?.id) {
      setActiveShiftId(action === 'open' ? res.json.shift.id : '');
    }
    setPosMsg(res.json?.message || res.json?.error || `Shift ${action} recorded.`);
  };

  const groupedRows = Array.from(new Set(seats.map((s) => s.row)));
  const confirmedBookings = bookings.filter((b) => String(b.status || '').toUpperCase() !== 'CANCELLED' && String(b.status || '').toUpperCase() !== 'FAILED');
  const failedBookings = bookings.filter((b) => String(b.status || '').toUpperCase() === 'FAILED');
  const todayRevenue = confirmedBookings.reduce((sum, b) => sum + (Number(b.totalAmount) || 0), 0);
  const ticketsSoldToday = confirmedBookings.reduce((sum, b) => sum + (Array.isArray(b.seats) ? b.seats.length : 1), 0);
  const cashTotal = confirmedBookings.filter((b) => String(b.paymentMode || '').toLowerCase() === 'cash').reduce((s, b) => s + (Number(b.totalAmount) || 0), 0);
  const upiTotal = confirmedBookings.filter((b) => String(b.paymentMode || '').toLowerCase() === 'upi').reduce((s, b) => s + (Number(b.totalAmount) || 0), 0);
  const cardTotal = confirmedBookings.filter((b) => String(b.paymentMode || '').toLowerCase() === 'card').reduce((s, b) => s + (Number(b.totalAmount) || 0), 0);
  const istTime = new Date().toLocaleTimeString('en-IN', { hour12: false, timeZone: 'Asia/Kolkata' });

  const innerContent = (
    <>
      <div className="max-w-7xl mx-auto space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white border border-royal-border px-4 py-2.5 text-xs shadow-2xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-1 rounded-full bg-royal-subtle border border-royal-border font-bold text-royal-ink-muted">
              80MM THERMAL READY
            </span>
            <span className="px-2.5 py-1 rounded-full bg-royal-subtle border border-royal-border font-semibold text-royal-ink-muted tabular-nums">
              IST {istTime}
            </span>
            <span className="inline-flex items-center rounded-full border border-royal-orange-border overflow-hidden font-bold">
              <span className="px-2 py-0.5 bg-royal-orange text-white">LIVE</span>
              <span className="px-2 py-0.5 bg-white text-royal-ink">ERP</span>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="text-right">
              <div className="font-bold text-royal-ink">{String(session.user?.name || session.user?.companyName || 'Artyssa Manager')}</div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-royal-ink-muted">{session.role || 'MANAGER'}</div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white border border-royal-border px-4 py-3 shadow-2xs">
          <div className="flex items-center gap-2.5 text-xs sm:text-sm">
            <span className="px-2 py-0.5 rounded bg-royal-orange-soft text-royal-orange font-extrabold text-[11px]">
              TICKET
            </span>
            <span className="text-royal-ink-muted">
              All transactions made here update the <strong className="text-royal-ink">Cinema Owner Command Center</strong> ledger in real time.
            </span>
          </div>
          <Button href="/command-center" variant="primary" size="sm">
            Return to Owner Command Center
          </Button>
        </div>

        {embedded && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-2xl bg-white border border-royal-border p-2 shadow-2xs">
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

        {posMsg && (
          <div role="status" className="rounded-xl bg-royal-orange-soft border border-royal-orange-border px-4 py-3 text-sm font-semibold text-royal-orange">
            {posMsg}
          </div>
        )}

        {activeTab === 'ticket' && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-white border border-royal-border p-4 space-y-3 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-extrabold uppercase tracking-wider text-royal-orange">
                    {String(session.user?.companyName || 'ARTEYSSA')} • BOX OFFICE DESK POS
                  </div>
                  <div className="text-xs text-royal-ink-muted mt-0.5">
                    Active Shift: <strong className="text-royal-ink">{activeShiftId ? `OPEN (${counterName})` : 'No Open Shift'}</strong>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => void loadBoxOffice()}>
                    Sync
                  </Button>
                  <Button type="button" variant="primary" size="sm" onClick={() => setBoSubTab('bo_booking')}>
                    + New Booking
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {BO_SUB_TABS.map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setBoSubTab(sub.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                      boSubTab === sub.id
                        ? 'bg-royal-orange text-white border-royal-orange'
                        : 'bg-white text-royal-ink border-royal-border hover:border-royal-orange'
                    }`}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>
            </div>

            {boSubTab === 'bo_dashboard' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="rounded-2xl bg-white border border-royal-border p-4">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-royal-ink-muted">TODAY&apos;S REVENUE</div>
                    <div className="mt-2 text-2xl font-extrabold text-royal-ink tabular-nums">₹{todayRevenue.toLocaleString('en-IN')}</div>
                    <button type="button" onClick={() => setBoSubTab('bo_transactions')} className="mt-2 text-xs font-bold text-royal-orange hover:underline cursor-pointer">
                      View transactions &rarr;
                    </button>
                  </div>
                  <div className="rounded-2xl bg-white border border-royal-border p-4">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-royal-ink-muted">TICKETS SOLD TODAY</div>
                    <div className="mt-2 text-2xl font-extrabold text-royal-ink tabular-nums">{ticketsSoldToday}</div>
                    <div className="mt-2 text-xs text-royal-ink-muted">{confirmedBookings.length} bookings</div>
                  </div>
                  <div className="rounded-2xl bg-white border border-royal-border p-4">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-royal-ink-muted">FAILED PAYMENTS</div>
                    <div className="mt-2 text-2xl font-extrabold text-red-600 tabular-nums">{failedBookings.length}</div>
                    <button type="button" onClick={() => setBoSubTab('bo_history')} className="mt-2 text-xs text-royal-ink-muted hover:text-royal-orange cursor-pointer">
                      Click to inspect
                    </button>
                  </div>
                  <div className="rounded-2xl bg-white border border-royal-border p-4">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-royal-ink-muted">ACTIVE SHIFT</div>
                    <div className="mt-2 text-2xl font-extrabold text-royal-ink">{activeShiftId ? 'OPEN' : 'CLOSED'}</div>
                    <button type="button" onClick={() => setBoSubTab('bo_shift')} className="mt-2 text-xs text-royal-ink-muted hover:text-royal-orange cursor-pointer">
                      {activeShiftId ? 'Manage shift' : 'Open shift to reconcile'}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  <div className="lg:col-span-7 rounded-2xl bg-white border border-royal-border p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="font-bold text-sm text-royal-ink">Active &amp; Upcoming Shows (Click to Book)</h2>
                      <span className="text-xs text-royal-ink-muted">{shows.length} shows</span>
                    </div>
                    {shows.length === 0 ? (
                      <div className="py-8 text-center text-xs text-royal-ink-muted">No scheduled shows found. Add shows in Movies &amp; Schedules.</div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {shows.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => { setShowId(s.id); setBoSubTab('bo_seats'); }}
                            className="p-3 rounded-xl border border-royal-border bg-royal-subtle/50 hover:border-royal-orange text-left transition-colors cursor-pointer"
                          >
                            <div className="font-bold text-xs text-royal-ink truncate">{s.movieTitle || 'Feature Show'}</div>
                            <div className="text-[11px] text-royal-ink-muted mt-0.5">{s.screenName || 'Screen 1'} · {s.startTime || s.showtime || '18:30'}</div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="lg:col-span-5 rounded-2xl bg-white border border-royal-border p-5 space-y-3">
                    <h2 className="font-bold text-sm text-royal-ink">Payment Mode Mix (Today)</h2>
                    {todayRevenue === 0 ? (
                      <div className="py-8 text-center text-xs text-royal-ink-muted">No collections recorded today.</div>
                    ) : (
                      <div className="space-y-2 text-xs">
                        <div className="flex justify-between"><span>Cash</span><strong className="tabular-nums">₹{cashTotal.toLocaleString('en-IN')}</strong></div>
                        <div className="flex justify-between"><span>UPI</span><strong className="tabular-nums">₹{upiTotal.toLocaleString('en-IN')}</strong></div>
                        <div className="flex justify-between"><span>Card</span><strong className="tabular-nums">₹{cardTotal.toLocaleString('en-IN')}</strong></div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl bg-white border border-royal-border p-5">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="font-bold text-sm text-royal-ink">Recent Counter Bookings</h2>
                    <button type="button" onClick={() => setBoSubTab('bo_history')} className="text-xs font-bold text-royal-orange hover:underline cursor-pointer">
                      View All &rarr;
                    </button>
                  </div>
                  {bookings.length === 0 ? (
                    <div className="text-xs text-royal-ink-muted py-4 text-center">No recent counter bookings yet.</div>
                  ) : (
                    <div className="space-y-2 text-xs">
                      {bookings.slice(0, 5).map((b) => (
                        <div key={b.id} className="flex items-center justify-between py-2 border-t border-royal-border">
                          <div>
                            <strong>{b.bookingRef || b.id}</strong> · {b.movieTitle || 'Show'} ({(b.seats || []).join(', ')})
                          </div>
                          <div className="font-bold tabular-nums">₹{b.totalAmount ?? 0}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {boSubTab === 'bo_booking' && (
              <div className="rounded-2xl bg-white border border-royal-border p-5 space-y-4">
                <h2 className="font-bold text-base text-royal-ink">Select Counter Terminal &amp; Show</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <select className="min-h-[42px] rounded-xl border border-royal-border-strong bg-white px-3 py-2 text-sm" value={counterName} onChange={(e) => setCounterName(e.target.value)}>
                    <option value="Counter 1">Counter 1</option>
                    <option value="Counter 2">Counter 2</option>
                    <option value="VIP Desk">VIP Desk</option>
                  </select>
                  <select className="min-h-[42px] rounded-xl border border-royal-border-strong bg-white px-3 py-2 text-sm" value={showId} onChange={(e) => setShowId(e.target.value)}>
                    {shows.length > 0 ? shows.map((s) => (
                      <option key={s.id} value={s.id}>{s.movieTitle || 'Show'} · {s.screenName || 'Screen'} · {s.startTime || s.showtime || ''}</option>
                    )) : <option value="show-1">Audi 1 · 18:30 PM</option>}
                  </select>
                </div>
                <Button type="button" variant="primary" size="sm" onClick={() => setBoSubTab('bo_seats')}>
                  Open Seat Map &amp; Reservations &rarr;
                </Button>
              </div>
            )}

            {(boSubTab === 'bo_seats' || boSubTab === 'bo_summary' || boSubTab === 'bo_payment') && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <section className="lg:col-span-8 min-w-0 rounded-2xl bg-white border border-royal-border p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-bold text-royal-ink">
                      {activeShow?.movieTitle || 'Selected Show'} · {activeShow?.screenName || 'Screen 1'} · {activeShow?.startTime || activeShow?.showtime || ''}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-300">Silver</span>
                      <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-300">Gold</span>
                      <span className="px-2 py-0.5 rounded bg-purple-50 text-purple-800 border border-purple-300">Platinum</span>
                      <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-300">VIP</span>
                    </div>
                  </div>
                  <div className="text-center text-[10px] font-bold tracking-widest uppercase text-royal-ink-muted py-1 border-b-2 border-royal-orange/40">
                    SCREEN THIS WAY
                  </div>
                  <ResponsiveTable className="p-3 border-0 bg-royal-subtle/40">
                    <div className="min-w-[440px] flex flex-col gap-2.5">
                      {groupedRows.map((row) => {
                        const tierClass =
                          row === 'A' || row === 'B'
                            ? 'bg-slate-50 border-slate-300 text-slate-800'
                            : row === 'C' || row === 'D'
                            ? 'bg-amber-50/70 border-amber-300 text-amber-900'
                            : row === 'E'
                            ? 'bg-purple-50/70 border-purple-300 text-purple-900'
                            : 'bg-rose-50/70 border-rose-300 text-rose-900';
                        return (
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
                                    onClick={() => void toggleSeat(seat)}
                                    className={`min-w-[42px] min-h-[42px] rounded-lg text-xs font-bold border transition-colors cursor-pointer ${booked
                                      ? 'bg-neutral-200 text-neutral-400 border-neutral-300 cursor-not-allowed'
                                      : selected
                                        ? 'bg-royal-orange text-white border-royal-orange shadow-xs'
                                        : `${tierClass} hover:border-royal-orange`
                                      }`}
                                  >
                                    {seat.id}
                                  </button>
                                );
                              })}
                          </div>
                        );
                      })}
                    </div>
                  </ResponsiveTable>
                </section>

            <aside className="lg:col-span-4 min-w-0 rounded-2xl bg-white border border-royal-border p-5 space-y-4">
              <h2 className="text-lg sm:text-xl font-bold text-royal-ink">Counter Checkout</h2>
              <div className="space-y-2">
                <input
                  className="w-full min-h-[40px] rounded-xl border border-royal-border-strong px-3 text-sm"
                  placeholder="Guest Name (optional)"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                />
                <input
                  className="w-full min-h-[40px] rounded-xl border border-royal-border-strong px-3 text-sm"
                  placeholder="Guest Mobile (optional)"
                  value={customerMobile}
                  onChange={(e) => setCustomerMobile(e.target.value)}
                />
              </div>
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
                onClick={() => void confirmCounterTicket()}
              >
                Issue Ticket (₹{totalAmount})
              </Button>
            </aside>
          </div>
            )}

            {boSubTab === 'bo_printing' && (
              <div className="rounded-2xl bg-white border border-royal-border p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-bold text-base text-royal-ink">6. Ticket Printing (80mm Thermal)</h2>
                  <Button type="button" variant="outline" size="sm" onClick={() => setBoSubTab('bo_history')}>
                    Browse All Tickets
                  </Button>
                </div>
                {bookings.length === 0 ? (
                  <p className="text-xs text-royal-ink-muted">No tickets issued yet. Complete a booking to print.</p>
                ) : (
                  <div className="space-y-2">
                    {bookings.slice(0, 5).map((b) => (
                      <div key={b.id} className="flex items-center justify-between p-3 rounded-xl border border-royal-border bg-royal-subtle/40 text-xs">
                        <div>
                          <strong>{b.bookingRef || b.id}</strong> · {b.movieTitle || 'Show'} · Seats: {(b.seats || []).join(', ')}
                        </div>
                        <Button size="sm" variant="primary" onClick={() => void handleReprint(b)}>
                          Print 80mm Ticket
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {(boSubTab === 'bo_history' || boSubTab === 'bo_refunds') && (
              <div className="rounded-2xl bg-white border border-royal-border p-5">
                <h2 className="text-base font-bold text-royal-ink mb-3">
                  {boSubTab === 'bo_refunds' ? '8. Cancellation & Refunds' : '7. Booking History'}
                </h2>
                <ResponsiveTable>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-royal-border text-left text-xs text-royal-ink-muted">
                        <th className="py-2 pr-3">Ref / ID</th>
                        <th className="py-2 pr-3">Guest</th>
                        <th className="py-2 pr-3">Seats</th>
                        <th className="py-2 pr-3">Amount</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bookings.map((b) => (
                        <tr key={b.id} className="border-b border-royal-border/60">
                          <td className="py-2 pr-3 font-semibold">{b.bookingRef || b.id}</td>
                          <td className="py-2 pr-3">{b.customerName || 'Walk-in'}</td>
                          <td className="py-2 pr-3">{Array.isArray(b.seats) ? b.seats.join(', ') : '-'}</td>
                          <td className="py-2 pr-3">₹{Number(b.totalAmount || 0)}</td>
                          <td className="py-2 pr-3">{b.status || 'CONFIRMED'}</td>
                          <td className="py-2 flex flex-wrap gap-2">
                            <Button size="sm" variant="outline" onClick={() => void handleReprint(b)}>Thermal Print</Button>
                            {String(b.status || '').toUpperCase() !== 'CANCELLED' && (
                              <Button size="sm" variant="outline" onClick={() => { setCancelTarget(b); setCancelFee('0'); }}>
                                Cancel &amp; Refund
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                      {bookings.length === 0 && (
                        <tr><td colSpan={6} className="py-6 text-center text-royal-ink-muted">No bookings found for this cinema.</td></tr>
                      )}
                    </tbody>
                  </table>
                </ResponsiveTable>
              </div>
            )}

            {boSubTab === 'bo_transactions' && (
              <div className="space-y-4">
                <form onSubmit={handleValidateGate} className="rounded-2xl bg-white border border-royal-border p-5 flex flex-wrap gap-3 items-end">
                  <div className="flex-1 min-w-[220px]">
                    <label className="block text-xs font-bold text-royal-ink-muted mb-1">QR Gate Scanner — Enter Booking Ref / Ticket ID</label>
                    <input
                      className="w-full min-h-[40px] rounded-xl border border-royal-border px-3 text-sm"
                      placeholder="e.g. RC88412 or TKT-..."
                      value={gateCode}
                      onChange={(e) => setGateCode(e.target.value)}
                      required
                    />
                  </div>
                  <Button type="submit" variant="primary" size="md">Validate Gate Entry</Button>
                </form>
                {gateResult && (
                  <div className="rounded-xl bg-royal-orange-soft border border-royal-orange-border px-4 py-3 text-sm font-bold text-royal-orange">{gateResult}</div>
                )}
                <ResponsiveTable>
                  <table className="w-full text-left text-xs">
                    <thead className="bg-royal-surface-2 text-royal-ink-muted">
                      <tr>
                        <th className="px-4 py-2.5">Ticket / Ref</th>
                        <th className="px-4 py-2.5">Screen</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5">Time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {scanLogs.length === 0 ? (
                        <tr><td colSpan={4} className="px-4 py-6 text-center text-royal-ink-muted">No gate scans recorded yet.</td></tr>
                      ) : scanLogs.map((l, idx) => (
                        <tr key={l.id || idx} className="border-t border-royal-border">
                          <td className="px-4 py-2.5 font-mono">{l.ticketCode || '-'}</td>
                          <td className="px-4 py-2.5">{l.screenName || '-'}</td>
                          <td className="px-4 py-2.5 font-bold">{l.status || '-'}</td>
                          <td className="px-4 py-2.5">{l.scannedAt || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ResponsiveTable>
                <ResponsiveTable>
                  <table className="w-full text-left text-xs">
                    <thead className="bg-royal-surface-2 text-royal-ink-muted">
                      <tr>
                        <th className="px-4 py-2.5">Action</th>
                        <th className="px-4 py-2.5">Actor</th>
                        <th className="px-4 py-2.5">Resource</th>
                        <th className="px-4 py-2.5">Timestamp</th>
                      </tr>
                    </thead>
                    <tbody>
                      {auditLogs.length === 0 ? (
                        <tr><td colSpan={4} className="px-4 py-6 text-center text-royal-ink-muted">No audit events recorded yet.</td></tr>
                      ) : auditLogs.map((a, idx) => (
                        <tr key={a.id || idx} className="border-t border-royal-border">
                          <td className="px-4 py-2.5 font-bold">{a.action || '-'}</td>
                          <td className="px-4 py-2.5">{a.actorName || '-'}</td>
                          <td className="px-4 py-2.5 font-mono">{a.targetResource || '-'}</td>
                          <td className="px-4 py-2.5">{a.createdAt || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ResponsiveTable>
              </div>
            )}

            {boSubTab === 'bo_shift' && (
              <div className="rounded-2xl bg-white border border-royal-border p-6 space-y-4">
                <h2 className="text-lg font-bold text-royal-ink">10. Shift &amp; Cash Closing</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl border border-royal-border space-y-3">
                    <div className="text-xs font-bold text-royal-ink-muted uppercase">Open Shift ({counterName})</div>
                    <input
                      type="number"
                      className="w-full min-h-[40px] rounded-xl border border-royal-border px-3 text-sm"
                      placeholder="Opening Cash Float (₹)"
                      value={openingCash}
                      onChange={(e) => setOpeningCash(e.target.value)}
                    />
                    <Button variant="primary" size="sm" onClick={() => void handleShift('open')}>Open Counter Shift</Button>
                  </div>
                  <div className="p-4 rounded-xl border border-royal-border space-y-3">
                    <div className="text-xs font-bold text-royal-ink-muted uppercase">Close Shift</div>
                    <input
                      type="number"
                      className="w-full min-h-[40px] rounded-xl border border-royal-border px-3 text-sm"
                      placeholder="Actual Cash Counted (₹)"
                      value={actualCash}
                      onChange={(e) => setActualCash(e.target.value)}
                    />
                    <Button variant="outline" size="sm" onClick={() => void handleShift('close')}>Close Counter Shift</Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {(activeTab === 'revenue' || activeTab === 'sales' || activeTab === 'occupancy' || activeTab === 'profit' || activeTab === 'alerts' || activeTab === 'reports') && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-2xl bg-white border border-royal-border p-5">
                <div className="text-xs font-bold uppercase text-royal-ink-muted">GROSS BOX OFFICE</div>
                <div className="mt-2 text-2xl font-extrabold text-royal-ink tabular-nums">₹{todayRevenue.toLocaleString('en-IN')}</div>
              </div>
              <div className="rounded-2xl bg-white border border-royal-border p-5">
                <div className="text-xs font-bold uppercase text-royal-ink-muted">CASH / UPI / CARD</div>
                <div className="mt-2 text-sm font-bold text-royal-ink tabular-nums">
                  ₹{cashTotal.toLocaleString('en-IN')} / ₹{upiTotal.toLocaleString('en-IN')} / ₹{cardTotal.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="rounded-2xl bg-white border border-royal-border p-5 flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold uppercase text-royal-ink-muted">DISTRIBUTORS &amp; DCR</div>
                  <div className="mt-1 text-lg font-extrabold text-royal-orange">{distributors.length} Active</div>
                </div>
                <Button href="/dcr-report" variant="primary" size="sm">Open DCR Report</Button>
              </div>
            </div>
            <ResponsiveTable>
              <table className="w-full text-left text-xs">
                <thead className="bg-royal-surface-2 text-royal-ink-muted">
                  <tr>
                    <th className="px-4 py-2.5">Distributor Company</th>
                    <th className="px-4 py-2.5">Contact Person</th>
                    <th className="px-4 py-2.5">GSTIN</th>
                  </tr>
                </thead>
                <tbody>
                  {distributors.length === 0 ? (
                    <tr><td colSpan={3} className="px-4 py-6 text-center text-royal-ink-muted">No distributors configured yet.</td></tr>
                  ) : distributors.map((d) => (
                    <tr key={d.id} className="border-t border-royal-border">
                      <td className="px-4 py-2.5 font-bold">{d.companyName || '-'}</td>
                      <td className="px-4 py-2.5">{d.contactPerson || '-'}</td>
                      <td className="px-4 py-2.5 font-mono">{d.gstin || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTable>
          </div>
        )}
      </div>

      <Modal open={Boolean(receiptBooking)} onClose={() => setReceiptBooking(null)} title="80mm Thermal Ticket Receipt">
        {receiptBooking && (
          <div className="space-y-3 font-mono text-xs">
            <div className="text-center border-b border-dashed border-royal-border pb-2">
              <div className="font-bold text-sm">{String(session.user?.companyName || '') || 'Cinema Box Office'}</div>
              <div>{counterName} &middot; Box Office Ticket</div>
            </div>
            <div className="space-y-1">
              <div><strong>Ref:</strong> {receiptBooking.bookingRef || receiptBooking.id}</div>
              <div><strong>Movie:</strong> {receiptBooking.movieTitle || 'Feature Show'}</div>
              <div><strong>Show:</strong> {receiptBooking.showtime || '-'}</div>
              <div><strong>Seats:</strong> {Array.isArray(receiptBooking.seats) ? receiptBooking.seats.join(', ') : '-'}</div>
              <div><strong>Mode:</strong> {receiptBooking.paymentMode || 'Cash'}</div>
              <div className="text-sm font-bold pt-1">TOTAL PAID: ₹{receiptBooking.totalAmount ?? 0}</div>
            </div>
            <div className="text-center text-[10px] text-royal-ink-muted border-t border-dashed border-royal-border pt-2">
              Powered by Arteyssa IT Solutions
            </div>
            <div className="flex justify-end gap-2 pt-2 print:hidden">
              <Button variant="outline" size="sm" onClick={() => setReceiptBooking(null)}>Close</Button>
              <Button variant="primary" size="sm" onClick={() => window.print()}>Print 80mm Ticket</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={Boolean(cancelTarget)} onClose={() => setCancelTarget(null)} title="Cancel Ticket & Process Refund">
        <form onSubmit={handleCancelBooking} className="space-y-3">
          <p className="text-xs text-royal-ink-muted">
            Cancelling booking <strong>{cancelTarget?.bookingRef || cancelTarget?.id}</strong> (Paid: ₹{cancelTarget?.totalAmount ?? 0})
          </p>
          <div>
            <label className="block text-xs font-semibold mb-1">Cancellation Fee (₹)</label>
            <input type="number" className="w-full min-h-[40px] rounded-xl border border-royal-border px-3 text-sm" value={cancelFee} onChange={(e) => setCancelFee(e.target.value)} min="0" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Reason</label>
            <input className="w-full min-h-[40px] rounded-xl border border-royal-border px-3 text-sm" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} required />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setCancelTarget(null)}>Back</Button>
            <Button type="submit" variant="primary" size="sm">Confirm Cancellation</Button>
          </div>
        </form>
      </Modal>
    </>
  );

  if (embedded) {
    return <div className="p-4 sm:p-6">{innerContent}</div>;
  }

  return (
    <SidebarShell
      title="BOX OFFICE POS"
      subtitle={`${counterName} · ${session.role || 'STAFF'}`}
      items={SIDEBAR_ITEMS}
      activeId={activeTab}
      onSelect={setActiveTab}
      footer={
        <Button href="/erp" variant="outline" size="sm" className="w-full">
          Return to Command Center
        </Button>
      }
    >
      {innerContent}
    </SidebarShell>
  );
};

export default BoxOfficePOSPage;
