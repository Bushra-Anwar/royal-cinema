import React, { useEffect, useMemo, useState } from 'react';
import { royalFetch } from '../../api/royalApiClient';
import { Button, Container, Modal, Navbar, ResponsiveTable } from '../../components/ui';

interface ScreenItem {
  id: string;
  name?: string;
  screenName?: string;
  branchName?: string;
  rows?: string[];
  seatsPerRow?: number;
}

const DEFAULT_ROWS = ['A', 'B', 'C', 'D', 'E', 'F'];
const NAV_ITEMS = [
  { label: 'Food Menu', href: '/food-menu' },
  { label: 'Client Portal', href: '/portal' },
  { label: 'Legal', href: '/legal-centre' }
];

export const CustomerBookingPage: React.FC = () => {
  const [screens, setScreens] = useState<ScreenItem[]>([]);
  const [selectedScreenId, setSelectedScreenId] = useState<string>('');
  const [showTime, setShowTime] = useState<string>('18:30');
  const [selectedSeats, setSelectedSeats] = useState<string[]>([]);
  const [customer, setCustomer] = useState({ name: '', mobile: '', email: '' });
  const [bookingMsg, setBookingMsg] = useState<string>('');
  const [ticketModalOpen, setTicketModalOpen] = useState(false);
  const [confirmedBookingId, setConfirmedBookingId] = useState<string>('');

  useEffect(() => {
    royalFetch<{ ok?: boolean; screens?: ScreenItem[] }>('/api/public/cinema-screens')
      .then((res) => {
        if (res.ok && Array.isArray(res.json?.screens) && res.json!.screens.length > 0) {
          setScreens(res.json!.screens);
          setSelectedScreenId(res.json!.screens[0].id);
        }
      })
      .catch(() => {});

    royalFetch<{ ok?: boolean; layouts?: ScreenItem[] }>('/api/cinema-seating/layouts').catch(() => {});
  }, []);

  const activeScreen = useMemo(
    () => screens.find((s) => s.id === selectedScreenId) || screens[0],
    [screens, selectedScreenId]
  );

  const rows = activeScreen?.rows && activeScreen.rows.length > 0 ? activeScreen.rows : DEFAULT_ROWS;
  const cols = activeScreen?.seatsPerRow || 8;
  const ticketTotal = selectedSeats.length * 240;

  const toggleSeat = (seatId: string) => {
    setSelectedSeats((prev) =>
      prev.includes(seatId) ? prev.filter((s) => s !== seatId) : [...prev, seatId]
    );
  };

  const confirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedSeats.length === 0) {
      setBookingMsg('Please select at least one seat.');
      return;
    }
    setBookingMsg('Confirming booking...');
    const res = await royalFetch<{ ok?: boolean; bookingId?: string; message?: string }>(
      '/api/bookings/confirm',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          screenId: selectedScreenId || 'screen-1',
          showTime,
          seats: selectedSeats,
          customerName: customer.name,
          customerMobile: customer.mobile,
          customerEmail: customer.email,
          amount: ticketTotal
        })
      }
    );
    if (res.ok && res.json?.ok) {
      setConfirmedBookingId(res.json.bookingId || 'Confirmed');
      setBookingMsg(`Booking confirmed! ID: ${res.json.bookingId || 'Recorded'}`);
      setTicketModalOpen(true);
    } else {
      setBookingMsg(res.json?.message || 'Unable to confirm booking.');
    }
  };

  const releaseSeats = async () => {
    await royalFetch('/api/bookings/release', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ screenId: selectedScreenId || 'screen-1', seats: selectedSeats })
    }).catch(() => {});
    setSelectedSeats([]);
    setBookingMsg('Selected seats released.');
  };

  const fieldClass =
    'w-full min-h-[44px] rounded-xl border border-royal-border-strong bg-white px-4 py-2.5 text-sm text-royal-ink placeholder:text-royal-ink-muted focus:outline-2 focus:outline-royal-orange';

  return (
    <div className="min-h-dvh flex flex-col bg-royal-cream text-royal-ink">
      <Navbar
        brandTitle="ROYAL CINEMA TICKETS"
        brandHref="/booking"
        items={NAV_ITEMS}
        actions={
          <Button href="/food-menu" variant="primary" size="sm">
            Order Food
          </Button>
        }
      />

      <main className="flex-1 min-w-0 py-10 md:py-16">
        <Container>
          <header className="mb-8">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-royal-ink">
              Book Movie Tickets
            </h1>
            <p className="mt-1.5 text-sm text-royal-ink-muted">
              Select your cinema screen, showtime, and seats.
            </p>
          </header>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-8 min-w-0 rounded-2xl bg-white border border-royal-border p-5 sm:p-6 shadow-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
                <select
                  className={fieldClass}
                  value={selectedScreenId}
                  onChange={(e) => setSelectedScreenId(e.target.value)}
                  aria-label="Select Screen"
                >
                  {screens.length === 0 ? (
                    <option value="screen-1">Screen 1 — Dolby Atmos</option>
                  ) : (
                    screens.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.branchName ? `${s.branchName} · ` : ''}
                        {s.screenName || s.name || s.id}
                      </option>
                    ))
                  )}
                </select>

                <select
                  className={fieldClass}
                  value={showTime}
                  onChange={(e) => setShowTime(e.target.value)}
                  aria-label="Select Showtime"
                >
                  <option value="11:30">11:30 AM</option>
                  <option value="15:00">03:00 PM</option>
                  <option value="18:30">06:30 PM</option>
                  <option value="21:45">09:45 PM</option>
                </select>
              </div>

              <div className="text-center text-xs font-bold uppercase tracking-widest text-royal-ink-muted pb-3 mb-4 border-b-2 border-royal-orange/40">
                Cinema Screen This Way
              </div>

              <ResponsiveTable className="p-3 border-0 bg-royal-subtle/40">
                <div className="min-w-[440px] flex flex-col gap-2.5">
                  {rows.map((row) => (
                    <div key={row} className="flex items-center justify-center gap-2">
                      <span className="w-6 text-xs font-bold text-royal-ink-muted">{row}</span>
                      {Array.from({ length: cols }, (_, idx) => {
                        const seatId = `${row}${idx + 1}`;
                        const isSelected = selectedSeats.includes(seatId);
                        return (
                          <button
                            key={seatId}
                            type="button"
                            onClick={() => toggleSeat(seatId)}
                            className={`min-w-[44px] min-h-[44px] rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-royal-orange text-white border-royal-orange'
                                : 'bg-white text-royal-ink border-royal-border-strong hover:border-royal-orange'
                            }`}
                          >
                            {seatId}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </ResponsiveTable>
            </section>

            <aside className="lg:col-span-4 min-w-0 rounded-2xl bg-white border border-royal-border p-5 sm:p-6 shadow-xs">
              <h2 className="text-lg sm:text-xl font-bold text-royal-ink mb-3">Booking Summary</h2>
              <div className="text-sm space-y-1.5 pb-4 mb-4 border-b border-royal-border">
                <div className="flex justify-between">
                  <span className="text-royal-ink-muted">Seats</span>
                  <span className="font-bold">{selectedSeats.join(', ') || 'None'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-royal-ink-muted">Showtime</span>
                  <span className="font-semibold">{showTime}</span>
                </div>
                <div className="flex justify-between text-base font-extrabold pt-1">
                  <span>Total</span>
                  <span className="tabular-nums">₹{ticketTotal}</span>
                </div>
              </div>

              <form onSubmit={confirmBooking} className="grid grid-cols-1 gap-3">
                <input
                  className={fieldClass}
                  value={customer.name}
                  onChange={(e) => setCustomer({ ...customer, name: e.target.value })}
                  placeholder="Full Name"
                  required
                />
                <input
                  className={fieldClass}
                  value={customer.mobile}
                  onChange={(e) => setCustomer({ ...customer, mobile: e.target.value })}
                  placeholder="Mobile Number"
                  required
                />
                <input
                  className={fieldClass}
                  type="email"
                  value={customer.email}
                  onChange={(e) => setCustomer({ ...customer, email: e.target.value })}
                  placeholder="Email Address"
                />
                <div className="flex flex-wrap gap-3 pt-2">
                  <Button type="submit" variant="primary" fullWidthMobile className="flex-1">
                    Confirm Booking
                  </Button>
                  {selectedSeats.length > 0 && (
                    <Button variant="outline" fullWidthMobile onClick={releaseSeats}>
                      Clear
                    </Button>
                  )}
                </div>
              </form>
              {bookingMsg && <p className="mt-3 text-sm font-semibold text-royal-orange">{bookingMsg}</p>}
            </aside>
          </div>
        </Container>
      </main>

      <Modal open={ticketModalOpen} onClose={() => setTicketModalOpen(false)} title="Booking Confirmed">
        <p className="text-sm text-royal-ink">
          Booking ID: <strong>{confirmedBookingId}</strong>
        </p>
        <p className="mt-2 text-sm text-royal-ink-muted">
          Seats: {selectedSeats.join(', ')} · Showtime: {showTime}
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Button href="/food-menu" variant="primary" fullWidthMobile>
            Pre-Order Seat Food
          </Button>
          <Button variant="outline" fullWidthMobile onClick={() => setTicketModalOpen(false)}>
            Done
          </Button>
        </div>
      </Modal>
    </div>
  );
};

export default CustomerBookingPage;
