import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { royalFetch } from '../../api/royalApiClient';
import { useSession } from '../../hooks/useSession';
import { Button, Container, Modal, ResponsiveTable } from '../../components/ui';
import { MovieManagerModal, type CastMember, type MovieRecord } from '../erp/MovieManagerModal';
import './customer-booking.css';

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
  certification?: string;
  durationMinutes?: number;
  basePrice?: number;
  posterUrl?: string;
  backdropUrl?: string;
  trailerUrl?: string;
  synopsis?: string;
  description?: string;
  director?: string;
  directorImage?: string;
  castMembers?: CastMember[];
  rating?: string | number;
  status?: string;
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
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [categoryTab, setCategoryTab] = useState<'now' | 'soon' | 'top'>('now');
  const [selectedDate, setSelectedDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [selectedScreenId, setSelectedScreenId] = useState<string>('');
  const [showTime, setShowTime] = useState<string>('18:30');
  const [selectedSeats, setSelectedSeats] = useState<string[]>([]);
  const [promoCode, setPromoCode] = useState<string>('');
  const [quote, setQuote] = useState<QuoteData | null>(null);
  const [promoMsg, setPromoMsg] = useState<string>('');
  const [activeView, setActiveView] = useState<'movies' | 'detail' | 'booking' | 'offers'>('movies');
  const [movieManagerOpen, setMovieManagerOpen] = useState(false);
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
    document.title = 'Royal Cinema — Movies, Shows & Tickets';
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
    const q = searchQuery.trim().toLowerCase();
    return movies.filter((m) => {
      if (languageFilter !== 'ALL' && m.language !== languageFilter) return false;
      if (categoryTab === 'soon' && String(m.status || '').toUpperCase() !== 'UPCOMING') return false;
      if (q && !m.title.toLowerCase().includes(q) && !String(m.genre || '').toLowerCase().includes(q) && !String(m.language || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [movies, languageFilter, searchQuery, categoryTab]);

  const filteredShows = useMemo(() => {
    return shows.filter((s) => {
      if (selectedMovieId !== 'ALL' && s.movieId !== selectedMovieId) return false;
      if (s.showDate && selectedDate && s.showDate !== selectedDate) return false;
      return true;
    });
  }, [shows, selectedMovieId, selectedDate]);

  const activeMovie = useMemo(
    () => movies.find((m) => m.id === selectedMovieId) || filteredMovies[0] || movies[0],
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
  const resolvedCompanyName = String(session.user?.companyName || companyName || activeBranch?.companyName || 'Arteyssa IT Solutions').trim();
  const resolvedBranchId = String(activeBranch?.id || activeScreen?.branchId || selectedBranchId || '');
  const resolvedBranchName = String(activeBranch?.name || activeScreen?.branchName || 'Main Branch').trim();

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
        companyId: resolvedCompanyId,
        branchId: resolvedBranchId,
        movieId: activeMovie?.id || '',
        movieTitle: activeMovie?.title || '',
        screenId: selectedScreenId || 'screen-1',
        date: selectedDate,
        showDate: selectedDate,
        time: showTime,
        showTime,
        seats,
        quantity: seats.length,
        seatCount: seats.length,
        coupon: code.trim() || undefined,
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
        screenId: selectedScreenId || 'screen-1',
        screenName: activeScreen?.name || activeScreen?.screenName || 'Screen 1',
        showDate: selectedDate,
        showTime,
        seats: [...selectedSeats],
        amount: payableTotal,
        paymentMode,
        status: 'Confirmed'
      };
      setConfirmedRecord(nextRec);
      const updated = [nextRec, ...bookingHistory].slice(0, 20);
      setBookingHistory(updated);
      try {
        localStorage.setItem('rc_customer_booking_history', JSON.stringify(updated));
      } catch {
        // ignore storage quota
      }
      setTicketModalOpen(true);
    } else {
      setBookingMsg(res.json?.message || 'Booking confirmation failed.');
    }
  };

  const releaseSeats = async () => {
    if (selectedSeats.length === 0) return;
    await royalFetch('/api/bookings/release', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        screenId: selectedScreenId || 'screen-1',
        showDate: selectedDate,
        showTime,
        seats: selectedSeats
      })
    }).catch(() => {});
    setSelectedSeats([]);
    setQuote(null);
    setBookingMsg('Selected seats released.');
  };

  const fieldClass =
    'w-full min-h-[44px] rounded-xl border border-royal-border-strong bg-white px-3.5 text-sm text-royal-ink focus:outline-2 focus:outline-royal-orange';

  return (
    <div className="rc-booking-legacy" style={{ minHeight: '100dvh' }}>
      <header className="site-header" style={{ position: 'sticky', top: 0, zIndex: 40, background: 'rgba(251, 248, 242, 0.95)', backdropFilter: 'blur(12px)', borderBottom: '1px solid #eadfd4' }}>
        <div style={{ maxWidth: 1280, margin: '0 auto', padding: '12px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setActiveView('movies')}
            style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'none', border: 'none', textAlign: 'left', cursor: 'pointer' }}
          >
            <img src="/arteyssa-symbol.png" alt={resolvedCompanyName} style={{ width: 34, height: 34, objectFit: 'contain' }} />
            <div>
              <div style={{ fontWeight: 800, fontSize: 15, color: '#1e1b18' }}>{resolvedCompanyName}</div>
              <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', color: '#8e631b', textTransform: 'uppercase' }}>{resolvedBranchName}</div>
              <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
          </button>

          <nav className="desktop-nav-links royal-main-nav" aria-label="Main navigation" style={{ display: 'flex', gap: 20, fontSize: 13.5, fontWeight: 700 }}>
            <button type="button" onClick={() => setActiveView('movies')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: activeView === 'movies' ? '#ea580c' : '#44403c' }}>Movies</button>
            <a href="#experienceSection" onClick={() => setActiveView('movies')} style={{ color: '#44403c' }}>Experience</a>
            <button type="button" onClick={() => setActiveView('offers')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: activeView === 'offers' ? '#ea580c' : '#44403c' }}>
              Offers {offers.length > 0 ? `(${offers.length})` : ''}
            </button>
            <Link to="/food-menu" style={{ color: '#44403c' }}>Food Menu</Link>
          </nav>

          <div className="nav-actions royal-customer-actions" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'nowrap' }}>
            {session.authenticated && (
              <button
                type="button"
                className="header-btn"
                onClick={() => setMovieManagerOpen(true)}
                style={{ padding: '7px 12px', borderRadius: 10, border: '2px solid #e87900', background: '#fff1dd', color: '#7c3500', fontSize: 12.5, fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap' }}
              >
                ⚙ Manage Movies
              </button>
            )}
            {branches.length > 0 && (
              <select
                className="header-btn royal-location-btn"
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                aria-label="Select Branch"
                style={{ padding: '7px 12px', borderRadius: 10, border: '1px solid #e2d5c8', background: '#fff', fontSize: 12.5, fontWeight: 700, maxWidth: 200, textOverflow: 'ellipsis' }}
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name || b.id}</option>
                ))}
              </select>
            )}
            <button
              type="button"
              className="header-btn primary royal-tickets-btn"
              onClick={() => setHistoryOpen(true)}
              style={{ padding: '8px 14px', borderRadius: 10, background: '#ea580c', color: '#fff', border: 'none', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}
            >
              My tickets ({bookingHistory.length})
            </button>
            <Link
              to="/legal-centre"
              className="header-btn"
              style={{ padding: '8px 12px', borderRadius: 10, border: '1px solid #e2d5c8', background: '#fff', fontSize: 12.5, fontWeight: 700, color: '#1e1b18' }}
            >
              Legal
            </Link>
            <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
          <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
      </header>

      <div className="page-container">
        {activeView === 'movies' && (
          <section className="view-screen active" id="screen-movies">
            <section className="royal-hero" aria-label="Featured movie">
              <div className="royal-hero-copy">
                <div className="royal-eyebrow">
                  <span /> NOW PLAYING AT <strong>{resolvedCompanyName.toUpperCase()}</strong>
                  <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                <h1>Every story deserves<br /><em>the big screen.</em></h1>
                <p>Feel every frame, every sound, every emotion. Your next cinema night starts here.</p>
                <div className="royal-hero-actions">
                  <button
                    type="button"
                    className="btn-action-primary royal-book-featured"
                    onClick={() => {
                      if (activeMovie) setSelectedMovieId(activeMovie.id);
                      setActiveView('booking');
                    }}
                  >
                    🎟️ Book tickets
                  </button>
                  <button
                    type="button"
                    className="royal-watch-featured"
                    onClick={() => {
                      if (activeMovie) setSelectedMovieId(activeMovie.id);
                      setActiveView('detail');
                    }}
                  >
                    <span className="royal-play-icon" aria-hidden="true">▶</span> Explore movie
                  </button>
                  <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                <div className="royal-tech-notes">
                  <span><b>4K</b><small>Laser projection</small></span>
                  <i />
                  <span><b>Dolby</b><small>Atmos sound</small></span>
                  <i />
                  <span><b>7.1</b><small>Surround audio</small></span>
                  <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>

              <button
                type="button"
                className="royal-hero-poster"
                onClick={() => {
                  if (activeMovie) setSelectedMovieId(activeMovie.id);
                  setActiveView('booking');
                }}
                style={activeMovie?.posterUrl ? { backgroundImage: `url(${activeMovie.posterUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}
              >
                <span className="royal-rating-chip">★ <b>{activeMovie?.rating || '8.5'}</b><small>Rating</small></span>
                <span className="royal-poster-shade" />
                <span className="royal-poster-copy">
                  <small>{activeMovie ? 'NOW SHOWING' : 'CINEMA LINEUP'}</small>
                  <strong>{activeMovie?.title || 'NO MOVIES SCHEDULED'}</strong>
                  <span>{activeMovie ? 'ONLY IN CINEMAS' : 'CHECK BACK SOON'}</span>
                </span>
              </button>
            </section>

            <section className="royal-section royal-catalog" id="catalogSection">
              <div className="royal-section-heading">
                <div>
                  <span className="royal-eyebrow">CURATED FOR YOU</span>
                  <h2 className="sec-title">What do you want to watch?</h2>
                  <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                <button type="button" className="royal-text-link" onClick={() => setActiveView('booking')}>
                  Book seats directly →
                </button>
                <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>

              <div className="search-box-row">
                <div className="search-bar">
                  <input
                    type="text"
                    placeholder="Search films, languages, genres..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                  <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                <select
                  className="branch-pill-btn"
                  value={languageFilter}
                  onChange={(e) => setLanguageFilter(e.target.value)}
                  aria-label="Filter by Language"
                >
                  <option value="ALL">All Languages</option>
                  {languages.map((lang) => (
                    <option key={lang} value={lang}>{lang}</option>
                  ))}
                </select>
                <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>

              <div className="pill-tabs">
                <button type="button" className={`pill-tab ${categoryTab === 'now' ? 'active' : ''}`} onClick={() => setCategoryTab('now')}>Now Playing</button>
                <button type="button" className={`pill-tab ${categoryTab === 'soon' ? 'active' : ''}`} onClick={() => setCategoryTab('soon')}>Coming Soon</button>
                <button type="button" className={`pill-tab ${categoryTab === 'top' ? 'active' : ''}`} onClick={() => setCategoryTab('top')}>Dolby Atmos Specials</button>
                <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>

              <div className="sec-header">
                <div>
                  <h2 className="sec-title">Now Showing</h2>
                  <small className="sec-subtitle">Hardware-accelerated 3D view &amp; instant atomic seat booking</small>
                  <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>

              {filteredMovies.length === 0 ? (
                <div style={{ padding: 36, textAlign: 'center', border: '1.5px dashed #e2d5c8', borderRadius: 16, background: '#fffaf5' }}>
                  <p style={{ margin: 0, fontWeight: 700, color: '#1e1b18' }}>No movies scheduled for the current filter.</p>
                  <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
              ) : (
                <div className="movie-cards-grid">
                  {filteredMovies.map((m) => (
                    <article
                      key={m.id}
                      onClick={() => { setSelectedMovieId(m.id); setActiveView('detail'); }}
                      style={{ border: '1px solid #eadfd4', borderRadius: 16, overflow: 'hidden', background: '#fff', cursor: 'pointer', display: 'flex', flexDirection: 'column' }}
                    >
                      <div style={{ aspectRatio: '3/4', background: '#1e1b18', position: 'relative' }}>
                        {m.posterUrl ? (
                          <img src={m.posterUrl} alt={m.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: 800, padding: 16, textAlign: 'center' }}>{m.title}</div>
                        )}
                        <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                      <div style={{ padding: 14 }}>
                        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#1e1b18' }}>{m.title}</h3>
                        <p style={{ margin: '4px 0 10px', fontSize: 12, color: '#64748b' }}>
                          {m.language || 'Hindi'} · {m.certificate || 'UA'} · {m.durationMinutes || 140}m
                        </p>
                        <button type="button" className="btn-action-primary" style={{ width: '100%', justifyContent: 'center' }}>
                          Book Tickets →
                        </button>
                        <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                    </article>
                  ))}
                  <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
              )}
            </section>

            <section className="royal-promo-strip" id="offersSection">
              <div>
                <span className="royal-eyebrow">A LITTLE EXTRA MAGIC</span>
                <h2>Make movie night a little more special.</h2>
                <p>Find your next favourite story, then pick your seats in a few clicks.</p>
                <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
              <button type="button" className="btn-action-primary" onClick={() => setActiveView('offers')}>
                View active offers <span aria-hidden="true">→</span>
              </button>
            </section>

            <section className="royal-experience" id="experienceSection">
              <div className="royal-experience-intro">
                <span className="royal-eyebrow">BEYOND CINEMA</span>
                <h2>Not just a movie.<br />A whole new world.</h2>
                <p>Crystal-clear projection, immersive sound and comfort crafted around you.</p>
                <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
              <article><small>01</small><div className="royal-feature-icon" aria-hidden="true">◉</div><h3>Dolby Atmos</h3><p>Sound that moves around you with breathtaking realism.</p></article>
              <article><small>02</small><div className="royal-feature-icon" aria-hidden="true">✦</div><h3>Laser 4K</h3><p>Richer blacks and brilliant detail in every frame.</p></article>
              <article><small>03</small><div className="royal-feature-icon" aria-hidden="true">▱</div><h3>Luxe seating</h3><p>Extra space and plush recliners for total comfort.</p></article>
            </section>
          </section>
        )}

        {activeView === 'detail' && activeMovie && (
          <section className="view-screen active" id="screen-detail">
            <div style={{ marginBottom: 14 }}>
              <button type="button" className="header-btn" onClick={() => setActiveView('movies')}>← Back to Movies</button>
            </div>
            <div className="hero-movie-detail">
              <div
                className="hero-poster"
                style={activeMovie.posterUrl ? { backgroundImage: `url(${activeMovie.posterUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}
              />
              <div className="hero-info-pane">
                <div className="hero-badge-row">
                  <span className="tag-badge red">{activeMovie.certification || activeMovie.certificate || 'UA'}</span>
                  <span className="tag-badge">{activeMovie.durationMinutes || 140} min</span>
                  <span className="tag-badge">{activeMovie.language || 'Hindi'}</span>
                  <span className="tag-badge">★ {activeMovie.rating || '8.5'}</span>
                </div>
                <h1>{activeMovie.title}</h1>
                <p className="hero-description">{activeMovie.synopsis || activeMovie.description || 'Experience this feature film in 4K Laser & Dolby Atmos.'}</p>
                <div className="rc-detail-actions" style={{ marginTop: 16 }}>
                  <button type="button" className="btn-action-primary" onClick={() => setActiveView('booking')}>▣ Book tickets</button>
                  {activeMovie.trailerUrl && (
                    <a href={activeMovie.trailerUrl} target="_blank" rel="noreferrer" className="header-btn">▶ Official trailer</a>
                  )}
                </div>
              </div>
            </div>

            {(activeMovie.director || (activeMovie.castMembers && activeMovie.castMembers.length > 0)) && (
              <div style={{ marginTop: 28, padding: 20, borderRadius: 18, background: '#fff', border: '1px solid #eadfd4' }}>
                <h2 style={{ margin: '0 0 14px', fontSize: 18, fontWeight: 800, color: '#1e1b18' }}>Cast &amp; Creative Team</h2>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 14 }}>
                  {activeMovie.director && (
                    <div style={{ border: '1px solid #eadfd4', borderRadius: 14, overflow: 'hidden', background: '#faf8f5', textAlign: 'center', padding: 10 }}>
                      {activeMovie.directorImage ? (
                        <img src={activeMovie.directorImage} alt={activeMovie.director} style={{ width: 76, height: 76, borderRadius: '50%', objectFit: 'cover', margin: '0 auto 8px' }} />
                      ) : (
                        <div style={{ width: 76, height: 76, borderRadius: '50%', background: '#eadfd4', margin: '0 auto 8px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800 }}>{activeMovie.director.slice(0, 1)}</div>
                      )}
                      <div style={{ fontWeight: 800, fontSize: 13 }}>{activeMovie.director}</div>
                      <div style={{ fontSize: 11, color: '#ea580c', fontWeight: 700 }}>Director</div>
                    </div>
                  )}
                  {(activeMovie.castMembers || []).map((c, idx) => (
                    <div key={idx} style={{ border: '1px solid #eadfd4', borderRadius: 14, overflow: 'hidden', background: '#faf8f5', textAlign: 'center', padding: 10 }}>
                      {c.image ? (
                        <img src={c.image} alt={c.name} style={{ width: 76, height: 76, borderRadius: '50%', objectFit: 'cover', margin: '0 auto 8px' }} />
                      ) : (
                        <div style={{ width: 76, height: 76, borderRadius: '50%', background: '#eadfd4', margin: '0 auto 8px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800 }}>{(c.name || 'A').slice(0, 1)}</div>
                      )}
                      <div style={{ fontWeight: 800, fontSize: 13 }}>{c.name}</div>
                      <div style={{ fontSize: 11, color: '#64748b' }}>{c.character || 'Cast'}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {activeView === 'offers' && (
          <main className="flex-1 min-w-0 py-10">
            <Container>
              <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
                <div>
                  <span className="text-xs font-extrabold uppercase tracking-wider text-royal-orange">Cinema Promotions</span>
                  <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-royal-ink">Active Offers &amp; Deals</h1>
                  <p className="mt-1.5 text-sm text-royal-ink-muted">Tap any offer to view full eligibility conditions and apply it to your booking.</p>
                  <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                <Button variant="outline" size="sm" onClick={() => setActiveView('movies')}>← Back to Movies</Button>
              </header>

              {offersLoading ? (
                <div className="rounded-2xl border border-royal-border bg-white p-10 text-center text-sm text-royal-ink-muted">Loading active cinema offers...</div>
              ) : offers.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-royal-border-strong bg-white p-12 text-center">
                  <h2 className="font-display text-lg font-bold text-royal-ink">No active offers right now</h2>
                  <p className="mt-1 text-sm text-royal-ink-muted">Check back soon for new ticket promotions, or browse currently playing movies.</p>
                  <div className="mt-4">
                    <Button variant="primary" size="sm" onClick={() => setActiveView('movies')}>Explore Movies →</Button>
                    <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                  <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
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
                              <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                          )}
                          <span className="absolute top-3 left-3 rounded-full bg-royal-orange px-3 py-1 text-[11px] font-extrabold text-white shadow">{badge}</span>
                          <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                        <div className="p-4 flex flex-col gap-2 flex-1">
                          <h3 className="font-display text-base font-bold text-royal-ink">{offer.name || 'Special Offer'}</h3>
                          <p className="text-xs text-royal-ink-muted line-clamp-2">{offer.description || 'Limited time cinema promotion.'}</p>
                          <div className="mt-auto pt-2 border-t border-royal-border flex items-center justify-between text-[11px] text-royal-ink-muted">
                            <span>{offer.movieNames?.length ? offer.movieNames.join(', ') : 'All Movies'}</span>
                            <span>{daysLabel}</span>
                            <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                          {offer.code && (
                            <div className="rounded-lg border border-dashed border-orange-300 bg-orange-50 px-2.5 py-1 text-center text-xs font-bold text-orange-800">
                              Code: {offer.code}
                              <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                          )}
                          <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                      </article>
                    );
                  })}
                  <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
              )}

              <Modal open={Boolean(selectedOffer)} onClose={() => setSelectedOffer(null)} title={selectedOffer?.name || 'Offer Details'}>
                {selectedOffer && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                    <div className="rounded-xl overflow-hidden border border-royal-border bg-royal-ink">
                      {selectedOffer.posterUrl ? (
                        <img src={selectedOffer.posterUrl} alt={selectedOffer.name || 'Offer'} className="w-full max-h-80 object-cover" />
                      ) : (
                        <div className="p-10 text-center text-white font-bold">{selectedOffer.name}</div>
                      )}
                      <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                    <div className="space-y-3 text-sm">
                      <p className="text-royal-ink-muted">{selectedOffer.description || 'Applicable on eligible movie bookings.'}</p>
                      <div className="rounded-xl bg-royal-surface-2 border border-royal-border p-3 text-xs space-y-1.5">
                        <div><strong>Movies:</strong> {selectedOffer.movieNames?.length ? selectedOffer.movieNames.join(', ') : 'All Movies'}</div>
                        <div><strong>Shows:</strong> {selectedOffer.showTimes?.length ? selectedOffer.showTimes.join(', ') : 'All Shows'}</div>
                        <div><strong>Validity:</strong> {(selectedOffer.startDate || selectedOffer.endDate) ? `${selectedOffer.startDate || 'Now'} to ${selectedOffer.endDate || 'Ongoing'}` : 'Limited Time'}</div>
                        <div><strong>Min Tickets:</strong> {selectedOffer.minTickets || 1}</div>
                        {selectedOffer.code && <div><strong>Promo Code:</strong> <code>{selectedOffer.code}</code></div>}
                        <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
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
                        <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                      <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                    <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                )}
              </Modal>
            </Container>
          </main>
        )}

        {activeView === 'booking' && (
          <main className="flex-1 min-w-0 py-10">
            <Container>
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <Button variant="outline" size="sm" onClick={() => setActiveView('movies')}>← Back to Movies</Button>
                  <h1 className="mt-3 font-display text-2xl font-bold text-royal-ink">{activeMovie?.title || 'Select Seats & Showtime'}</h1>
                  <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                <input
                  type="date"
                  className="min-h-[40px] rounded-xl border border-royal-border-strong bg-white px-3 text-sm"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  aria-label="Show Date"
                />
                <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <section className="lg:col-span-8 min-w-0 rounded-2xl bg-white border border-royal-border p-5 sm:p-6 shadow-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
                    <select className={fieldClass} value={selectedScreenId} onChange={(e) => setSelectedScreenId(e.target.value)} aria-label="Select Screen">
                      {screens.length === 0 ? <option value="screen-1">Screen 1 (Dolby Atmos)</option> : screens.map((s) => (
                        <option key={s.id} value={s.id}>{s.name || s.screenName || s.id}</option>
                      ))}
                    </select>
                    <select className={fieldClass} value={showTime} onChange={(e) => setShowTime(e.target.value)} aria-label="Select Showtime">
                      {filteredShows.length > 0 ? filteredShows.map((s) => (
                        <option key={s.id} value={s.startTime || s.showtime || '18:30'}>
                          {s.movieTitle || 'Show'} · {s.startTime || s.showtime || '18:30'}
                        </option>
                      )) : (
                        <>
                          <option value="10:30">10:30 AM</option>
                          <option value="14:15">02:15 PM</option>
                          <option value="18:30">06:30 PM</option>
                          <option value="21:45">09:45 PM</option>
                        </>
                      )}
                    </select>
                    <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>

                  <div className="mb-6 text-center">
                    <div className="mx-auto max-w-md h-2 rounded-full bg-royal-orange/30 mb-1.5" />
                    <p className="text-[11px] uppercase tracking-widest text-royal-ink-muted font-semibold">Screen This Way</p>
                    <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>

                  <div className="overflow-x-auto pb-2">
                    <div className="inline-flex flex-col gap-2 min-w-max mx-auto">
                      {rows.map((row) => (
                        <div key={row} className="flex items-center gap-2">
                          <span className="w-5 text-xs font-bold text-royal-ink-muted">{row}</span>
                          <div className="flex gap-1.5">
                            {Array.from({ length: cols }, (_, i) => {
                              const seatId = `${row}${i + 1}`;
                              const isSelected = selectedSeats.includes(seatId);
                              return (
                                <button
                                  key={seatId}
                                  type="button"
                                  onClick={() => toggleSeat(seatId)}
                                  className={`w-9 h-9 rounded-lg text-xs font-semibold border transition-colors ${
                                    isSelected ? 'bg-royal-orange text-white border-royal-orange' : 'bg-white text-royal-ink border-royal-border-strong hover:border-royal-orange'
                                  }`}
                                >
                                  {seatId}
                                </button>
                              );
                            })}
                            <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                          <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                      ))}
                      <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                    <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                </section>

                <aside className="lg:col-span-4 min-w-0 rounded-2xl bg-white border border-royal-border p-5 sm:p-6 shadow-xs">
                  <h2 className="font-display text-lg font-bold text-royal-ink mb-4">Booking Summary</h2>
                  <form onSubmit={confirmBooking} className="space-y-4">
                    <div className="text-xs text-royal-ink-muted space-y-1">
                      <p><strong className="text-royal-ink">Movie:</strong> {activeMovie?.title || 'Select a Movie'}</p>
                      <p><strong className="text-royal-ink">Show:</strong> {selectedDate} · {showTime}</p>
                      <p><strong className="text-royal-ink">Seats:</strong> {selectedSeats.length > 0 ? selectedSeats.join(', ') : 'None'}</p>
                      <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                    <div className="flex gap-2">
                      <input className={fieldClass} placeholder="Promo Code" value={promoCode} onChange={(e) => setPromoCode(e.target.value)} />
                      <Button type="button" variant="outline" size="md" onClick={() => void requestQuote(selectedSeats, promoCode)}>Apply</Button>
                      <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                    {promoMsg && <p className="text-xs text-royal-orange font-medium">{promoMsg}</p>}
                    <div className="rounded-xl bg-royal-surface-2 border border-royal-border p-3.5 text-sm space-y-1">
                      <div className="flex justify-between"><span>Base Total</span><span>₹{quote?.baseTotal ?? fallbackTotal}</span></div>
                      {quote?.discountAmount ? <div className="flex justify-between text-emerald-700"><span>Discount</span><span>-₹{quote.discountAmount}</span></div> : null}
                      <div className="flex justify-between font-bold text-base pt-1.5 border-t border-royal-border"><span>Payable</span><span>₹{payableTotal}</span></div>
                      <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                    <input className={fieldClass} placeholder="Your Full Name" value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} required />
                    <input className={fieldClass} placeholder="Mobile Number" value={customer.mobile} onChange={(e) => setCustomer({ ...customer, mobile: e.target.value })} required />
                    <input type="email" className={fieldClass} placeholder="Email Address" value={customer.email} onChange={(e) => setCustomer({ ...customer, email: e.target.value })} required />
                    <select className={fieldClass} value={paymentMode} onChange={(e) => setPaymentMode(e.target.value as 'UPI' | 'Card' | 'Pay at Counter')}>
                      <option value="UPI">UPI Instant Pay</option>
                      <option value="Card">Debit / Credit Card</option>
                      <option value="Pay at Counter">Pay at Box Office Counter</option>
                    </select>
                    <Button type="submit" variant="primary" size="lg" className="w-full">Confirm Tickets (₹{payableTotal})</Button>
                    {selectedSeats.length > 0 && (
                      <Button type="button" variant="outline" size="sm" onClick={() => void releaseSeats()}>Release Seats</Button>
                    )}
                  </form>
                  {bookingMsg && <p role="status" className="mt-3 text-sm font-medium text-royal-orange">{bookingMsg}</p>}
                </aside>
                <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
            </Container>
          </main>
        )}
        <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>

      <Modal open={ticketModalOpen} onClose={() => setTicketModalOpen(false)} title="Digital E-Ticket Confirmed">
        <div className="space-y-3 text-sm">
          {(confirmedRecord?.seats || selectedSeats).map((seat) => {
            const coName = confirmedRecord?.companyName || resolvedCompanyName;
            const brName = confirmedRecord?.branchName || resolvedBranchName;
            const mvName = confirmedRecord?.movieTitle || activeMovie?.title || 'Feature Film';
            const dtVal = confirmedRecord?.showDate || selectedDate;
            const tmVal = confirmedRecord?.showTime || showTime;
            return (
              <div key={seat} className="rounded-xl border border-royal-border bg-white overflow-hidden flex flex-col sm:flex-row">
                <div className="sm:w-44 bg-royal-surface-2 border-b sm:border-b-0 sm:border-r border-dashed border-royal-border-strong p-3 flex flex-col justify-between gap-1.5 text-xs">
                  <div className="font-bold text-royal-orange uppercase">{coName}</div>
                  <div className="font-bold text-royal-ink">{mvName}</div>
                  <div>{dtVal} · {tmVal}</div>
                  <div className="font-bold text-royal-ink">Seat: {seat}</div>
                  <div className="text-[11px] font-mono text-royal-ink-muted">{confirmedRecord?.bookingId || confirmedBookingId}</div>
                  <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                <div className="flex-1 p-3.5 space-y-1">
                  <p className="font-bold text-royal-ink">{mvName}</p>
                  <p className="text-xs text-royal-ink-muted">{coName} — {brName}</p>
                  <p className="text-xs"><strong>Screen:</strong> {confirmedRecord?.screenName || 'Screen 1'} · <strong>Seat:</strong> {seat}</p>
                  <p className="text-xs"><strong>Total Paid:</strong> ₹{confirmedRecord?.amount ?? payableTotal}</p>
                  <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
                <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
            );
          })}
          <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
      </Modal>

      <Modal open={historyOpen} onClose={() => setHistoryOpen(false)} title="My Ticket Bookings">
        {bookingHistory.length === 0 ? (
          <p className="text-sm text-royal-ink-muted">No recent bookings in this browser yet.</p>
        ) : (
          <ResponsiveTable>
            <table className="w-full text-left text-xs">
              <thead className="bg-royal-surface-2 text-royal-ink-muted">
                <tr>
                  <th className="px-3 py-2">Booking ID</th>
                  <th className="px-3 py-2">Movie</th>
                  <th className="px-3 py-2">Seats</th>
                  <th className="px-3 py-2">Amount</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {bookingHistory.map((b) => (
                  <tr key={b.bookingId} className="border-t border-royal-border">
                    <td className="px-3 py-2 font-mono">{b.bookingId}</td>
                    <td className="px-3 py-2">{b.movieTitle}</td>
                    <td className="px-3 py-2">{b.seats.join(', ')}</td>
                    <td className="px-3 py-2">₹{b.amount}</td>
                    <td className="px-3 py-2">{b.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTable>
        )}
      </Modal>
      <MovieManagerModal
        open={movieManagerOpen}
        onClose={() => setMovieManagerOpen(false)}
        movie={null}
        movies={movies as unknown as MovieRecord[]}
        screens={screens.map((s) => ({ id: s.id, name: s.name || s.screenName || s.id }))}
        onSaved={async () => {
          const res = await royalFetch<{ ok?: boolean; movies?: MovieItem[] }>('/api/public/movies');
          if (res.ok && Array.isArray(res.json?.movies)) setMovies(res.json!.movies);
        }}
      />
    </div>
  );
};
