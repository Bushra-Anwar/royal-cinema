import React, { useEffect, useMemo, useState } from 'react';
import { royalFetch } from '../../api/royalApiClient';
import { useSession } from '../../hooks/useSession';
import { Button, Container, Modal, Navbar, ResponsiveTable } from '../../components/ui';

interface BranchItem {
  id: string;
  companyId?: string;
  companyName?: string;
  name?: string;
  city?: string;
}

interface ScreenItem {
  id: string;
  companyId?: string;
  branchId?: string;
  name?: string;
  screenName?: string;
  branchName?: string;
  rows?: string[];
  seatsPerRow?: number;
}

interface MovieItem {
  id: string;
  title: string;
  language?: string;
  genre?: string;
  certificate?: string;
  durationMinutes?: number;
  basePrice?: number;
}

interface ShowItem {
  id: string;
  movieId?: string;
  movieTitle?: string;
  screenId?: string;
  screenName?: string;
  showDate?: string;
  startTime?: string;
  showtime?: string;
  basePrice?: number;
}

interface QuoteData {
  baseTotal?: number;
  discountAmount?: number;
  taxAmount?: number;
  grandTotal?: number;
  promoApplied?: string;
  message?: string;
}

interface PublicOfferItem {
  id: string;
  name?: string;
  description?: string;
  posterUrl?: string;
  type?: string;
  value?: number;
  buy?: number;
  get?: number;
  code?: string;
  movieIds?: string[];
  movieNames?: string[];
  showTimes?: string[];
  weekdays?: number[];
  startDate?: string;
  endDate?: string;
  minTickets?: number;
  maxDiscount?: number;
}

interface CustomerBookingRecord {
  bookingId: string;
  ticketNumber?: string;
  companyId?: string;
  companyName?: string;
  branchId?: string;
  branchName?: string;
  movieTitle: string;
  screenId?: string;
  screenName: string;
  showDate: string;
  showTime: string;
  seats: string[];
  seatClasses?: Record<string, string>;
  amount: number;
  paymentMode: string;
  status: string;
}

const DEFAULT_ROWS = ['A', 'B', 'C', 'D', 'E', 'F'];
const NAV_ITEMS = [
  { label: 'Food Menu', href: '/food-menu' },
  { label: 'Client Portal', href: '/portal' },
  { label: 'Legal', href: '/legal-centre' }
];

export const CustomerBookingPage: React.FC = () => {
  const session = useSession();
  const [movies, setMovies] = useState<MovieItem[]>([]);
  const [shows, setShows] = useState<ShowItem[]>([]);
  const [screens, setScreens] = useState<ScreenItem[]>([]);
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [companyName, setCompanyName] = useState<string>('');
  const [confirmedRecord, setConfirmedRecord] = useState<CustomerBookingRecord | null>(null);
  const [selectedMovieId, setSelectedMovieId] = useState<string>('ALL');
  const [languageFilter, setLanguageFilter] = useState<string>('ALL');
  const [selectedDate, setSelectedDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [selectedScreenId, setSelectedScreenId] = useState<string>('');
  const [showTime, setShowTime] = useState<string>('18:30');
  const [selectedSeats, setSelectedSeats] = useState<string[]>([]);
  const [promoCode, setPromoCode] = useState<string>('');
  const [quote, setQuote] = useState<QuoteData | null>(null);
  const [promoMsg, setPromoMsg] = useState<string>('');
  const [activeView, setActiveView] = useState<'booking' | 'offers'>('booking');
  const [offers, setOffers] = useState<PublicOfferItem[]>([]);
  const [offersLoading, setOffersLoading] = useState(false);
  const [selectedOffer, setSelectedOffer] = useState<PublicOfferItem | null>(null);
  const [paymentMode, setPaymentMode] = useState<'UPI' | 'Card' | 'Pay at Counter'>('UPI');
  const [customer, setCustomer] = useState({ name: '', mobile: '', email: '' });
  const [bookingMsg, setBookingMsg] = useState<string>('');
  const [ticketModalOpen, setTicketModalOpen] = useState(false);
  const [confirmedBookingId, setConfirmedBookingId] = useState<string>('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [bookingHistory, setBookingHistory] = useState<CustomerBookingRecord[]>(() => {
    try {
      const raw = localStorage.getItem('rc_customer_booking_history');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const compId = String(session.user?.companyId || params.get('companyId') || '');
    const brId = String(selectedBranchId || params.get('branchId') || '');
    const qs = new URLSearchParams();
    if (compId) qs.set('companyId', compId);
    if (brId) qs.set('branchId', brId);
    setOffersLoading(true);
    royalFetch<{ ok?: boolean; offers?: PublicOfferItem[] }>(`/api/public/offers${qs.toString() ? `?${qs.toString()}` : ''}`)
      .then((res) => {
        if (res.ok && res.json?.ok && Array.isArray(res.json.offers)) {
          setOffers(res.json.offers);
        } else {
          setOffers([]);
        }
      })
      .catch(() => setOffers([]))
      .finally(() => setOffersLoading(false));
  }, [selectedBranchId, session.user?.companyId]);

  useEffect(() => {
    royalFetch<{ ok?: boolean; movies?: MovieItem[]; shows?: ShowItem[]; schedules?: ShowItem[] }>('/api/public/movies')
      .then((res) => {
        if (res.ok && res.json) {
          if (Array.isArray(res.json.movies)) setMovies(res.json.movies);
          const s = Array.isArray(res.json.shows) ? res.json.shows : (Array.isArray(res.json.schedules) ? res.json.schedules : []);
          setShows(s);
        }
      })
      .catch(() => {});

    royalFetch<{ ok?: boolean; screens?: ScreenItem[]; branches?: BranchItem[] }>('/api/public/cinema-screens')
      .then((res) => {
        if (res.ok && res.json) {
          if (Array.isArray(res.json.branches) && res.json.branches.length > 0) {
            setBranches(res.json.branches);
            setSelectedBranchId((prev) => prev || res.json!.branches![0].id);
          }
          if (Array.isArray(res.json.screens) && res.json.screens.length > 0) {
            setScreens(res.json.screens);
            setSelectedScreenId(res.json.screens[0].id);
          }
        }
      })
      .catch(() => {});

    royalFetch<{ ok?: boolean; companyName?: string }>('/api/client/portal-summary')
      .then((res) => {
        if (res.ok && res.json?.companyName) setCompanyName(res.json.companyName);
      })
      .catch(() => {});

    royalFetch<{ ok?: boolean; layouts?: ScreenItem[] }>('/api/cinema-seating/layouts').catch(() => {});
  }, []);

  const languages = useMemo(
    () => Array.from(new Set(movies.map((m) => m.language).filter(Boolean) as string[])),
    [movies]
  );

  const filteredMovies = useMemo(() => {
    return movies.filter((m) => languageFilter === 'ALL' || m.language === languageFilter);
  }, [movies, languageFilter]);

  const filteredShows = useMemo(() => {
    return shows.filter((s) => {
      if (selectedMovieId !== 'ALL' && s.movieId !== selectedMovieId) return false;
      if (s.showDate && selectedDate && s.showDate !== selectedDate) return false;
      return true;
    });
  }, [shows, selectedMovieId, selectedDate]);

  const activeMovie = useMemo(
    () => movies.find((m) => m.id === selectedMovieId) || filteredMovies[0],
    [movies, filteredMovies, selectedMovieId]
  );

  const activeScreen = useMemo(
    () => screens.find((s) => s.id === selectedScreenId) || screens[0],
    [screens, selectedScreenId]
  );

  const activeBranch = useMemo(
    () => branches.find((b) => b.id === (activeScreen?.branchId || selectedBranchId)) || branches[0] || null,
    [branches, activeScreen, selectedBranchId]
  );
  const resolvedCompanyId = String(session.user?.companyId || activeBranch?.companyId || activeScreen?.companyId || '');
  const resolvedCompanyName = String(session.user?.companyName || companyName || activeBranch?.companyName || '').trim();
  const resolvedBranchId = String(activeBranch?.id || activeScreen?.branchId || selectedBranchId || '');
  const resolvedBranchName = String(activeBranch?.name || activeScreen?.branchName || '').trim();

  const rows = activeScreen?.rows && activeScreen.rows.length > 0 ? activeScreen.rows : DEFAULT_ROWS;
  const cols = activeScreen?.seatsPerRow || 8;
  const baseTicketPrice = Number(activeMovie?.basePrice || 240);
  const fallbackTotal = selectedSeats.length * baseTicketPrice;
  const payableTotal = quote?.grandTotal ?? fallbackTotal;

  const requestQuote = async (seats: string[], code: string) => {
    if (seats.length === 0) {
      setQuote(null);
      return;
    }
    const res = await royalFetch<{ ok?: boolean; quote?: QuoteData; error?: string }>('/api/public/ticket-quote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        movieId: activeMovie?.id || '',
        movieTitle: activeMovie?.title || '',
        screenId: selectedScreenId || 'screen-1',
        showDate: selectedDate,
        showTime,
        seats,
        seatCount: seats.length,
        promoCode: code.trim() || undefined
      })
    });
    if (res.ok && res.json?.quote) {
      setQuote(res.json.quote);
      if (code.trim()) {
        setPromoMsg(res.json.quote.discountAmount ? `Promo applied: -₹${res.json.quote.discountAmount}` : 'Quote updated.');
      }
    } else if (code.trim()) {
      setPromoMsg(res.json?.error || 'Promo code not applicable.');
    }
  };

  const toggleSeat = (seatId: string) => {
    const next = selectedSeats.includes(seatId)
      ? selectedSeats.filter((s) => s !== seatId)
      : [...selectedSeats, seatId];
    setSelectedSeats(next);
    void requestQuote(next, promoCode);
  };

  const confirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedSeats.length === 0) {
      setBookingMsg('Please select at least one seat.');
      return;
    }
    if (!resolvedCompanyName || !resolvedBranchName) {
      setBookingMsg('Cinema company or branch information is missing. Please select an active branch before confirming.');
      return;
    }
    setBookingMsg('Confirming booking...');
    const res = await royalFetch<{ ok?: boolean; bookingId?: string; message?: string }>(
      '/api/bookings/confirm',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyId: resolvedCompanyId,
          companyName: resolvedCompanyName,
          branchId: resolvedBranchId,
          branchName: resolvedBranchName,
          movieId: activeMovie?.id || '',
          movieTitle: activeMovie?.title || 'Feature Film',
          screenId: selectedScreenId || 'screen-1',
          showDate: selectedDate,
          showTime,
          seats: selectedSeats,
          promoCode: promoCode.trim() || undefined,
          paymentMode,
          customerName: customer.name,
          customerMobile: customer.mobile,
          customerEmail: customer.email,
          amount: payableTotal
        })
      }
    );
    if (res.ok && res.json?.ok) {
      const bId = res.json.bookingId || `BK-${Date.now()}`;
      setConfirmedBookingId(bId);
      setBookingMsg(`Booking confirmed! ID: ${bId}`);
      const nextRec: CustomerBookingRecord = {
        bookingId: bId,
        companyId: resolvedCompanyId,
        companyName: resolvedCompanyName,
        branchId: resolvedBranchId,
        branchName: resolvedBranchName,
        movieTitle: activeMovie?.title || 'Feature Film',
        screenName: activeScreen?.screenName || activeScreen?.name || selectedScreenId || 'Screen 1',
        showDate: selectedDate,
        showTime,
        seats: [...selectedSeats],
        amount: payableTotal,
        paymentMode,
        status: 'CONFIRMED'
      };
      setConfirmedRecord(nextRec);
      const updated = [nextRec, ...bookingHistory].slice(0, 20);
      setBookingHistory(updated);
      try {
        localStorage.setItem('rc_customer_booking_history', JSON.stringify(updated));
      } catch {}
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
    setQuote(null);
    setBookingMsg('Selected seats released.');
  };

  const fieldClass =
    'w-full min-h-[44px] rounded-xl border border-royal-border-strong bg-white px-4 py-2.5 text-sm text-royal-ink placeholder:text-royal-ink-muted focus:outline-2 focus:outline-royal-orange';

  return (
    <div className="min-h-dvh flex flex-col bg-royal-cream text-royal-ink">
      <Navbar
        brandTitle={resolvedCompanyName ? `${resolvedCompanyName} Tickets` : 'Cinema Tickets'}
        brandHref="/booking"
        items={NAV_ITEMS}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant={activeView === 'offers' ? 'primary' : 'outline'}
              size="sm"
              onClick={() => setActiveView(activeView === 'offers' ? 'booking' : 'offers')}
            >
              {activeView === 'offers' ? '← Back to Movies' : `Offers (${offers.length})`}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setHistoryOpen(true)}>
              My Bookings ({bookingHistory.length})
            </Button>
            <Button href="/food-menu" variant="primary" size="sm">
              Order Food
            </Button>
          </div>
        }
      />

      <main className="flex-1 min-w-0 py-10 md:py-14">
        <Container>
          {activeView === 'offers' ? (
            <section aria-label="Cinema Offers">
              <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
                <div>
                  <span className="text-xs font-extrabold uppercase tracking-wider text-royal-orange">
                    Cinema Promotions
                  </span>
                  <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-royal-ink">
                    Active Offers &amp; Deals
                  </h1>
                  <p className="mt-1.5 text-sm text-royal-ink-muted">
                    Tap any offer to view full eligibility conditions and apply it to your booking.
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={() => setActiveView('booking')}>
                  ← Browse Movies
                </Button>
              </header>

              {offersLoading ? (
                <div className="rounded-2xl border border-royal-border bg-white p-10 text-center text-sm text-royal-ink-muted">
                  Loading active cinema offers...
                </div>
              ) : offers.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-royal-border-strong bg-white p-12 text-center">
                  <h2 className="font-display text-lg font-bold text-royal-ink">No active offers right now</h2>
                  <p className="mt-1 text-sm text-royal-ink-muted">
                    Check back soon for new ticket promotions, or browse currently playing movies.
                  </p>
                  <div className="mt-4">
                    <Button variant="primary" size="sm" onClick={() => setActiveView('booking')}>
                      Explore Movies →
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {offers.map((offer) => {
                    const badge = offer.type === 'buy_x_get_y'
                      ? `BUY ${offer.buy || 1} GET ${offer.get || 1} FREE`
                      : offer.type === 'percent'
                        ? `${offer.value || 0}% OFF`
                        : offer.type === 'fixed_price'
                          ? `FLAT ₹${offer.value || 0}`
                          : `₹${offer.value || 0} OFF`;
                    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
                    const daysLabel = Array.isArray(offer.weekdays) && offer.weekdays.length > 0 && offer.weekdays.length < 7
                      ? offer.weekdays.map((d) => dayNames[d]).filter(Boolean).join(', ')
                      : 'All Days';
                    return (
                      <article
                        key={offer.id}
                        onClick={() => setSelectedOffer(offer)}
                        className="cursor-pointer rounded-2xl border border-royal-border bg-white overflow-hidden shadow-xs hover:shadow-md transition-shadow flex flex-col"
                      >
                        <div className="relative aspect-[4/5] bg-royal-ink overflow-hidden">
                          {offer.posterUrl ? (
                            <img src={offer.posterUrl} alt={offer.name || 'Offer poster'} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-amber-900 to-orange-700 text-white">
                              <span className="text-2xl font-black">{badge}</span>
                              <span className="mt-2 text-sm opacity-90">{offer.name || 'Special Offer'}</span>
                            </div>
                          )}
                          <span className="absolute top-3 left-3 rounded-full bg-royal-orange px-3 py-1 text-[11px] font-extrabold text-white shadow">
                            {badge}
                          </span>
                        </div>
                        <div className="p-4 flex flex-col gap-2 flex-1">
                          <h3 className="font-display text-base font-bold text-royal-ink">{offer.name || 'Special Offer'}</h3>
                          <p className="text-xs text-royal-ink-muted line-clamp-2">{offer.description || 'Limited time cinema promotion.'}</p>
                          <div className="mt-auto pt-2 border-t border-royal-border flex items-center justify-between text-[11px] text-royal-ink-muted">
                            <span>{offer.movieNames?.length ? offer.movieNames.join(', ') : 'All Movies'}</span>
                            <span>{daysLabel}</span>
                          </div>
                          {offer.code && (
                            <div className="rounded-lg border border-dashed border-orange-300 bg-orange-50 px-2.5 py-1 text-center text-xs font-bold text-orange-800">
                              Code: {offer.code}
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              <Modal
                open={Boolean(selectedOffer)}
                onClose={() => setSelectedOffer(null)}
                title={selectedOffer?.name || 'Offer Details'}
              >
                {selectedOffer && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                    <div className="rounded-xl overflow-hidden border border-royal-border bg-royal-ink">
                      {selectedOffer.posterUrl ? (
                        <img src={selectedOffer.posterUrl} alt={selectedOffer.name || 'Offer'} className="w-full max-h-80 object-cover" />
                      ) : (
                        <div className="p-10 text-center text-white font-bold">{selectedOffer.name}</div>
                      )}
                    </div>
                    <div className="space-y-3 text-sm">
                      <p className="text-royal-ink-muted">{selectedOffer.description || 'Applicable on eligible movie bookings.'}</p>
                      <div className="rounded-xl bg-royal-surface-2 border border-royal-border p-3 text-xs space-y-1.5">
                        <div><strong>Movies:</strong> {selectedOffer.movieNames?.length ? selectedOffer.movieNames.join(', ') : 'All Movies'}</div>
                        <div><strong>Shows:</strong> {selectedOffer.showTimes?.length ? selectedOffer.showTimes.join(', ') : 'All Shows'}</div>
                        <div><strong>Validity:</strong> {(selectedOffer.startDate || selectedOffer.endDate) ? `${selectedOffer.startDate || 'Now'} to ${selectedOffer.endDate || 'Ongoing'}` : 'Limited Time'}</div>
                        <div><strong>Min Tickets:</strong> {selectedOffer.minTickets || 1}</div>
                        {selectedOffer.code && <div><strong>Promo Code:</strong> <code>{selectedOffer.code}</code></div>}
                      </div>
                      <div className="flex gap-2 pt-1">
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => {
                            if (selectedOffer.code) setPromoCode(selectedOffer.code);
                            if (selectedOffer.movieIds?.length) setSelectedMovieId(selectedOffer.movieIds[0]);
                            setSelectedOffer(null);
                            setActiveView('booking');
                          }}
                        >
                          Book with this Offer →
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => setSelectedOffer(null)}>Close</Button>
                      </div>
                    </div>
                  </div>
                )}
              </Modal>
            </section>
          ) : (
            <>
          <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-royal-ink">
                Book Movie Tickets
              </h1>
              <p className="mt-1.5 text-sm text-royal-ink-muted">
                Filter movies by language and date, apply promo offers, and lock seats instantly.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                className="min-h-[40px] rounded-xl border border-royal-border-strong bg-white px-3 text-sm"
                value={languageFilter}
                onChange={(e) => setLanguageFilter(e.target.value)}
                aria-label="Filter by Language"
              >
                <option value="ALL">All Languages</option>
                {languages.map((lang) => (
                  <option key={lang} value={lang}>{lang}</option>
                ))}
              </select>
              <input
                type="date"
                className="min-h-[40px] rounded-xl border border-royal-border-strong bg-white px-3 text-sm"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                aria-label="Show Date"
              />
            </div>
          </header>

          {filteredMovies.length > 0 && (
            <div className="mb-6 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSelectedMovieId('ALL')}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border ${
                  selectedMovieId === 'ALL'
                    ? 'bg-royal-orange text-white border-royal-orange'
                    : 'bg-white text-royal-ink border-royal-border'
                }`}
              >
                All Movies ({filteredMovies.length})
              </button>
              {filteredMovies.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedMovieId(m.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border ${
                    selectedMovieId === m.id
                      ? 'bg-royal-orange text-white border-royal-orange'
                      : 'bg-white text-royal-ink border-royal-border'
                  }`}
                >
                  {m.title} {m.language ? `(${m.language})` : ''}
                </button>
              ))}
            </div>
          )}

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
                  {filteredShows.length > 0 ? (
                    filteredShows.map((sh) => {
                      const t = sh.startTime || sh.showtime || '18:30';
                      return (
                        <option key={sh.id} value={t}>
                          {sh.movieTitle ? `${sh.movieTitle} · ` : ''}{t}
                        </option>
                      );
                    })
                  ) : (
                    <>
                      <option value="11:30">11:30 AM</option>
                      <option value="15:00">03:00 PM</option>
                      <option value="18:30">06:30 PM</option>
                      <option value="21:45">09:45 PM</option>
                    </>
                  )}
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
                  <span className="text-royal-ink-muted">Movie</span>
                  <span className="font-bold">{activeMovie?.title || 'Feature Show'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-royal-ink-muted">Date &amp; Show</span>
                  <span className="font-bold">{selectedDate} · {showTime}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-royal-ink-muted">Seats</span>
                  <span className="font-bold">{selectedSeats.join(', ') || 'None'}</span>
                </div>
                {quote?.discountAmount ? (
                  <div className="flex justify-between text-emerald-700">
                    <span>Promo Discount</span>
                    <span>-₹{quote.discountAmount}</span>
                  </div>
                ) : null}
                {quote?.taxAmount ? (
                  <div className="flex justify-between text-royal-ink-muted">
                    <span>GST / Taxes</span>
                    <span>₹{quote.taxAmount}</span>
                  </div>
                ) : null}
                <div className="flex justify-between text-base font-extrabold pt-1">
                  <span>Total Payable</span>
                  <span className="tabular-nums">₹{payableTotal}</span>
                </div>
              </div>

              <div className="flex gap-2 mb-4">
                <input
                  className={fieldClass}
                  placeholder="Promo Code (optional)"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                />
                <Button type="button" variant="outline" size="sm" onClick={() => void requestQuote(selectedSeats, promoCode)}>
                  Apply
                </Button>
              </div>
              {promoMsg && <p className="text-xs font-medium text-royal-orange mb-3">{promoMsg}</p>}

              <form onSubmit={confirmBooking} className="grid grid-cols-1 gap-3">
                <input
                  className={fieldClass}
                  placeholder="Full Name"
                  value={customer.name}
                  onChange={(e) => setCustomer({ ...customer, name: e.target.value })}
                  required
                />
                <input
                  className={fieldClass}
                  placeholder="Mobile Number"
                  value={customer.mobile}
                  onChange={(e) => setCustomer({ ...customer, mobile: e.target.value })}
                  required
                />
                <input
                  className={fieldClass}
                  type="email"
                  placeholder="Email (for E-Ticket)"
                  value={customer.email}
                  onChange={(e) => setCustomer({ ...customer, email: e.target.value })}
                />
                <div className="flex flex-wrap gap-2">
                  {(['UPI', 'Card', 'Pay at Counter'] as const).map((mode) => (
                    <Button
                      key={mode}
                      type="button"
                      size="sm"
                      variant={paymentMode === mode ? 'primary' : 'outline'}
                      onClick={() => setPaymentMode(mode)}
                    >
                      {mode}
                    </Button>
                  ))}
                </div>
                <Button type="submit" variant="primary" size="lg" className="w-full">
                  Confirm Tickets (₹{payableTotal})
                </Button>
                {selectedSeats.length > 0 && (
                  <Button type="button" variant="outline" size="sm" onClick={() => void releaseSeats()}>
                    Release Seats
                  </Button>
                )}
              </form>

              {bookingMsg && (
                <p role="status" className="mt-3 text-sm font-medium text-royal-orange">
                  {bookingMsg}
                </p>
              )}
            </aside>
          </div>
            </>
          )}
        </Container>
      </main>

      <Modal open={ticketModalOpen} onClose={() => setTicketModalOpen(false)} title="Digital E-Ticket Confirmed">
        <div className="space-y-3 text-sm">
          {(confirmedRecord?.seats || selectedSeats).map((seat) => {
            const coName = confirmedRecord?.companyName || resolvedCompanyName || 'Cinema';
            const brName = confirmedRecord?.branchName || resolvedBranchName || '';
            const mvName = confirmedRecord?.movieTitle || activeMovie?.title || 'Feature Film';
            const dtVal = confirmedRecord?.showDate || selectedDate;
            const tmVal = confirmedRecord?.showTime || showTime;
            return (
              <div
                key={seat}
                className="flex flex-col sm:flex-row rounded-2xl border border-royal-border bg-royal-subtle/40 overflow-hidden"
              >
                <div className="sm:w-48 shrink-0 p-3.5 bg-royal-subtle border-b sm:border-b-0 sm:border-r border-dashed border-royal-border-strong flex flex-col justify-between gap-2 font-mono">
                  <div className="space-y-1">
                    <div className="text-[10px] font-extrabold uppercase tracking-wider text-royal-orange truncate">
                      {coName}
                    </div>
                    <div className="text-[10px] font-extrabold text-royal-orange uppercase">
                      SCREEN: {confirmedRecord?.screenName || activeScreen?.screenName || activeScreen?.name || 'Screen 1'}
                    </div>
                    <div className="text-xs font-extrabold text-royal-ink leading-snug line-clamp-2 break-words">
                      {mvName.toUpperCase()}
                    </div>
                    <div className="text-[10px] font-bold text-royal-ink-muted">
                      {dtVal} &middot; {tmVal}
                    </div>
                    <div className="text-[11px] font-extrabold text-royal-ink">
                      {(confirmedRecord?.seatClasses?.[seat] || 'STANDARD').toUpperCase()} &middot; SEAT: {seat}
                    </div>
                  </div>
                  <div
                    className="h-7 w-full"
                    style={{
                      background:
                        'repeating-linear-gradient(90deg, #111 0 2px, #fff 2px 4px, #111 4px 5px, #fff 5px 8px)'
                    }}
                    aria-label="Ticket Barcode"
                  />
                  <div className="text-[9px] text-center text-royal-ink-muted">
                    {confirmedBookingId}{confirmedRecord?.ticketNumber ? ` · ${confirmedRecord.ticketNumber}` : ''}
                  </div>
                </div>
                <div className="flex-1 p-3.5 flex flex-col justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-royal-ink-muted">
                      {confirmedRecord?.paymentMode || paymentMode} &middot; CONFIRMED
                    </div>
                    <div className="font-bold text-base text-royal-ink">{mvName.toUpperCase()}</div>
                    <div className="text-xs text-royal-ink-muted">
                      {brName}{confirmedRecord?.screenName ? ` · ${confirmedRecord.screenName}` : ''}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-2 border-t border-royal-border/60">
                    <div>
                      <div className="text-[9px] text-royal-ink-muted">DATE</div>
                      <strong className="text-royal-orange">{dtVal}</strong>
                    </div>
                    <div>
                      <div className="text-[9px] text-royal-ink-muted">TIME</div>
                      <strong className="text-royal-orange">{tmVal}</strong>
                    </div>
                    <div>
                      <div className="text-[9px] text-royal-ink-muted">SCREEN &amp; SEAT</div>
                      <strong className="text-royal-orange">{confirmedRecord?.screenName || 'Screen 1'} · {seat}</strong>
                    </div>
                    <div>
                      <div className="text-[9px] text-royal-ink-muted">BOOKING ID</div>
                      <strong className="text-royal-orange break-all">{confirmedBookingId}</strong>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
          <p className="text-xs text-royal-ink-muted">
            <strong>Payment:</strong> {confirmedRecord?.paymentMode || paymentMode} &middot;{' '}
            <strong>Total Paid:</strong> ₹{confirmedRecord?.amount ?? payableTotal}
          </p>
          <div className="pt-2 flex flex-wrap gap-2">
            <Button href="/food-menu" variant="primary" size="sm">
              Pre-order Snacks to Seat
            </Button>
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              Print E-Ticket
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={historyOpen} onClose={() => setHistoryOpen(false)} title="My Booking History">
        {bookingHistory.length === 0 ? (
          <p className="text-sm text-royal-ink-muted">No bookings recorded in this browser yet.</p>
        ) : (
          <div className="space-y-2.5 text-xs">
            {bookingHistory.map((b) => (
              <div key={b.bookingId} className="p-3 rounded-xl border border-royal-border bg-royal-subtle/40">
                <div className="font-bold text-sm">{b.movieTitle} · {b.bookingId}</div>
                {b.companyName && <div className="text-[11px] font-semibold text-royal-orange">{b.companyName}{b.branchName ? ` · ${b.branchName}` : ''}</div>}
                <div>{b.screenName} · {b.showDate} {b.showTime}</div>
                <div>Seats: <strong>{b.seats.join(', ')}</strong> · ₹{b.amount} ({b.paymentMode})</div>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
};

export default CustomerBookingPage;
