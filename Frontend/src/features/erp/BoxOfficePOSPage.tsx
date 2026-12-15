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

const SIDEBAR_ITEMS: SidebarItem[] = [
  { id: 'ticket', label: 'Ticket Booking', badge: 'POS' },
  { id: 'shift', label: 'Shift & Settlement' }
];

const FALLBACK_ROWS = ['A', 'B', 'C', 'D', 'E'];

export const BoxOfficePOSPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<string>('ticket');
  const [seats, setSeats] = useState<SeatInfo[]>([]);
  const [selectedSeats, setSelectedSeats] = useState<string[]>([]);
  const [showId, setShowId] = useState<string>('show-1');
  const [paymentMode, setPaymentMode] = useState<'Cash' | 'UPI' | 'Card'>('Cash');
  const [totalAmount, setTotalAmount] = useState<number>(0);
  const [posMsg, setPosMsg] = useState<string>('');

  const loadBoxOffice = useCallback(async () => {
    await royalFetch('/api/boxoffice/bootstrap').catch(() => {});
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
