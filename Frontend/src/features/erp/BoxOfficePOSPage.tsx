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
  { id: 'ticket', label: 'Ticket Booking', badge: 'POS' },
  { id: 'bookings', label: 'Bookings & Refunds' },
  { id: 'qr', label: 'QR Gate Scanner' },
  { id: 'distributors', label: 'Distributors' },
  { id: 'audit', label: 'Audit & Security' },
  { id: 'shift', label: 'Shift & Settlement' }
];

const FALLBACK_ROWS = ['A', 'B', 'C', 'D', 'E'];

export const BoxOfficePOSPage: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const session = useSession();
  const [activeTab, setActiveTab] = useState<string>('ticket');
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
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-royal-ink">
              Box Office Counter Ticketing
            </h1>
            <p className="text-sm text-royal-ink-muted">Real-time seat locking, thermal ticket printing, and refunds.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              className="min-h-[42px] rounded-xl border border-royal-border-strong bg-white px-3 py-2 text-sm"
              value={counterName}
              onChange={(e) => setCounterName(e.target.value)}
              aria-label="Counter Terminal"
            >
              <option value="Counter 1">Counter 1</option>
              <option value="Counter 2">Counter 2</option>
              <option value="VIP Desk">VIP Desk</option>
            </select>
            <select
              className="min-h-[42px] rounded-xl border border-royal-border-strong bg-white px-3 py-2 text-sm"
              value={showId}
              onChange={(e) => setShowId(e.target.value)}
              aria-label="Active Show"
            >
              {shows.length > 0 ? (
                shows.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.movieTitle || 'Show'} · {s.screenName || 'Screen'} · {s.startTime || s.showtime || ''}
                  </option>
                ))
              ) : (
                <>
                  <option value="show-1">Audi 1 · 18:30 PM</option>
                  <option value="show-2">Audi 2 · 21:15 PM</option>
                </>
              )}
            </select>
          </div>
        </header>

        {posMsg && (
          <div role="status" className="rounded-xl bg-royal-orange-soft border border-royal-orange-border px-4 py-3 text-sm font-semibold text-royal-orange">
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
                              onClick={() => void toggleSeat(seat)}
                              className={`min-w-[44px] min-h-[44px] rounded-lg text-xs font-bold border transition-colors cursor-pointer ${booked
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

        {activeTab === 'bookings' && (
          <div className="rounded-2xl bg-white border border-royal-border p-5">
            <h2 className="text-lg font-bold text-royal-ink mb-3">Recent Box Office Bookings</h2>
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

        {activeTab === 'qr' && (
          <div className="space-y-4">
            <form onSubmit={handleValidateGate} className="rounded-2xl bg-white border border-royal-border p-5 flex flex-wrap gap-3 items-end">
              <div className="flex-1 min-w-[220px]">
                <label className="block text-xs font-bold text-royal-ink-muted mb-1">Scan QR or Enter Booking Ref / Ticket ID</label>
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
          </div>
        )}

        {activeTab === 'distributors' && (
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
        )}

        {activeTab === 'audit' && (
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
        )}

        {activeTab === 'shift' && (
          <div className="rounded-2xl bg-white border border-royal-border p-6 space-y-4">
            <h2 className="text-lg font-bold text-royal-ink">Counter Shift &amp; Cash Settlement</h2>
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
