import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { royalFetch } from '../../api/royalApiClient';
import { useSession } from '../../hooks/useSession';
import { Button, Modal, ResponsiveTable, SidebarShell, type SidebarItem } from '../../components/ui';
import { MovieManagerModal, type MovieRecord } from './MovieManagerModal';

interface AnalyticsData {
  totalRevenue?: number;
  totalTickets?: number;
  foodRevenue?: number;
  activeShows?: number;
}

interface MovieRow {
  id: string;
  title: string;
  language?: string;
  genre?: string;
  durationMinutes?: number;
  certificate?: string;
  availabilityStatus?: string;
  archived?: boolean;
}

interface ShowRow {
  id: string;
  movieId?: string;
  movieTitle?: string;
  screenId?: string;
  screenName?: string;
  showDate?: string;
  startTime?: string;
  status?: string;
}

interface ScreenRow {
  id: string;
  name: string;
  screenNumber?: number;
  auditoriumType?: string;
  technology?: string;
  totalCapacity?: number;
}

interface StaffRow {
  id: string;
  name?: string;
  email?: string;
  username?: string;
  role?: string;
  status?: string;
}

interface FnbInventoryItem {
  id: string;
  name: string;
  category?: string;
  price?: number;
  stock?: number;
}

interface BranchRow {
  id: string;
  name?: string;
  branchName?: string;
  city?: string;
  status?: string;
}

const SIDEBAR_ITEMS: SidebarItem[] = [
  { id: 'overview', label: 'Operations Overview' },
  { id: 'movies', label: 'Movies & Shows' },
  { id: 'screens', label: 'Screens & Auditoriums' },
  { id: 'staff', label: 'Staff & Roles' },
  { id: 'inventory', label: 'F&B Inventory' },
  { id: 'branches', label: 'Branches' }
];

const fieldClass =
  'w-full min-h-[42px] rounded-xl border border-royal-border-strong bg-white px-3.5 py-2 text-sm text-royal-ink placeholder:text-royal-ink-muted focus:outline-2 focus:outline-royal-orange';

export const CommandCenterPage: React.FC = () => {
  const navigate = useNavigate();
  const session = useSession();
  const [activeTab, setActiveTab] = useState<string>('overview');
  const [upgradeModal, setUpgradeModal] = useState<{ open: boolean; limit: number; message: string }>({ open: false, limit: 1, message: '' });
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [movies, setMovies] = useState<MovieRow[]>([]);
  const [movieViewTab, setMovieViewTab] = useState<'ACTIVE' | 'ARCHIVED'>('ACTIVE');
  const [movieModalOpen, setMovieModalOpen] = useState(false);
  const [editingMovie, setEditingMovie] = useState<MovieRecord | null>(null);
  const [shows, setShows] = useState<ShowRow[]>([]);
  const [screens, setScreens] = useState<ScreenRow[]>([]);
  const [entitlement, setEntitlement] = useState<{ maxScreens?: number; usedScreens?: number }>({});
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [inventory, setInventory] = useState<FnbInventoryItem[]>([]);
  const [branches, setBranches] = useState<BranchRow[]>([]);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  const [movieForm, setMovieForm] = useState({ title: '', language: 'Hindi', genre: 'Drama', durationMinutes: '140', certificate: 'UA' });
  const [showForm, setShowForm] = useState({ movieId: '', screenId: '', showDate: new Date().toISOString().slice(0, 10), startTime: '18:30', basePrice: '220' });
  const [screenForm, setScreenForm] = useState({ name: '', screenNumber: '1', auditoriumType: 'Standard', technology: '2K Laser', totalCapacity: '120' });
  const [staffForm, setStaffForm] = useState({ name: '', email: '', username: '', password: '', role: 'CASHIER' });
  const [branchForm, setBranchForm] = useState({ branchName: '', city: '', address: '', phone: '' });
  const [stockDelta, setStockDelta] = useState<Record<string, string>>({});

  const loadAll = useCallback(async () => {
    if (!session.authenticated) return;
    setError(null);
    const [anRes, mvRes, scRes, stRes, fnbRes, brRes] = await Promise.all([
      royalFetch<{ ok?: boolean; analytics?: AnalyticsData; kpis?: AnalyticsData; message?: string }>('/api/owner/analytics'),
      royalFetch<{ ok?: boolean; movies?: MovieRow[]; shows?: ShowRow[]; schedules?: ShowRow[] }>('/api/movies-erp/bootstrap'),
      royalFetch<{ ok?: boolean; screens?: ScreenRow[]; entitlement?: { maxScreens?: number; usedScreens?: number } }>('/api/client/screens'),
      royalFetch<StaffRow[] | { ok?: boolean; users?: StaffRow[] }>('/api/user/list'),
      royalFetch<{ ok?: boolean; products?: FnbInventoryItem[] }>('/api/fnb/bootstrap'),
      royalFetch<{ ok?: boolean; branches?: BranchRow[] }>('/api/client/branches')
    ]);

    if (anRes.ok && anRes.json) {
      setAnalytics(anRes.json.analytics || anRes.json.kpis || (anRes.json as unknown as AnalyticsData));
    } else if (anRes.status >= 400) {
      setError(anRes.json?.message || 'Unable to load Command Center analytics.');
    }
    if (mvRes.ok && mvRes.json) {
      const mList = Array.isArray(mvRes.json.movies) ? mvRes.json.movies : [];
      setMovies(mList);
      setShows(Array.isArray(mvRes.json.shows) ? mvRes.json.shows : (Array.isArray(mvRes.json.schedules) ? mvRes.json.schedules : []));
      if (mList.length > 0 && !showForm.movieId) {
        setShowForm((prev) => ({ ...prev, movieId: mList[0].id }));
      }
    }
    if (scRes.ok && scRes.json) {
      const sList = Array.isArray(scRes.json.screens) ? scRes.json.screens : [];
      setScreens(sList);
      if (scRes.json.entitlement) setEntitlement(scRes.json.entitlement);
      if (sList.length > 0 && !showForm.screenId) {
        setShowForm((prev) => ({ ...prev, screenId: sList[0].id }));
      }
    }
    if (stRes.ok && stRes.json) {
      setStaff(Array.isArray(stRes.json) ? stRes.json : (Array.isArray(stRes.json.users) ? stRes.json.users : []));
    }
    if (fnbRes.ok && Array.isArray(fnbRes.json?.products)) {
      setInventory(fnbRes.json.products);
    }
    if (brRes.ok && Array.isArray(brRes.json?.branches)) {
      setBranches(brRes.json.branches);
    }
  }, [session.authenticated]);

  useEffect(() => {
    if (!session.isLoading && session.authenticated) {
      void loadAll();
    }
  }, [session.isLoading, session.authenticated, loadAll]);

  const handleSaveMovie = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('Saving movie...');
    const res = await royalFetch<{ ok?: boolean; message?: string; error?: string }>('/api/movies-erp/movies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: movieForm.title,
        language: movieForm.language,
        genre: movieForm.genre,
        durationMinutes: Number(movieForm.durationMinutes) || 120,
        certificate: movieForm.certificate,
        availabilityStatus: 'NOW_PLAYING'
      })
    });
    if (res.ok && res.json?.ok) {
      setStatusMsg('Movie saved.');
      setMovieForm({ title: '', language: 'Hindi', genre: 'Drama', durationMinutes: '140', certificate: 'UA' });
      await loadAll();
    } else {
      setStatusMsg(res.json?.error || res.json?.message || 'Failed to save movie.');
    }
  };

  const handleArchiveMovie = async (movie: MovieRow) => {
    const confirmMsg = movie.archived
      ? 'Restore this movie to Active Movies? Existing historical bookings will remain intact.'
      : 'Archive this movie? It will move to Archived Movies while preserving all bookings, shows and DCR history.';
    if (typeof window !== 'undefined' && !window.confirm(confirmMsg)) return;
    const endpoint = movie.archived ? '/api/movies-erp/movies/restore' : '/api/movies-erp/movies/archive';
    let res = await royalFetch<{ ok?: boolean; requiresConfirmation?: boolean; error?: string; message?: string }>(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ movieId: movie.id })
    });
    if (!movie.archived && res.status === 409 && res.json?.requiresConfirmation) {
      const proceed = typeof window !== 'undefined' && window.confirm(`${res.json.error || res.json.message}\n\nProceed with archiving?`);
      if (!proceed) return;
      res = await royalFetch<{ ok?: boolean; requiresConfirmation?: boolean; error?: string; message?: string }>(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ movieId: movie.id, forceArchive: true })
      });
    }
    if (res.ok && res.json?.ok) {
      setStatusMsg(movie.archived ? 'Movie restored to Active Movies.' : 'Movie moved to Archived Movies.');
      await loadAll();
    } else {
      setStatusMsg(res.json?.error || res.json?.message || 'Unable to update movie status.');
    }
  };

  const handleScheduleShow = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('Scheduling show...');
    const res = await royalFetch<{ ok?: boolean; message?: string; error?: string }>('/api/movies-erp/shows', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        movieId: showForm.movieId,
        screenId: showForm.screenId,
        showDate: showForm.showDate,
        startTime: showForm.startTime,
        basePrice: Number(showForm.basePrice) || 200
      })
    });
    if (res.ok && res.json?.ok) {
      setStatusMsg('Show scheduled.');
      await loadAll();
    } else {
      setStatusMsg(res.json?.error || res.json?.message || 'Failed to schedule show.');
    }
  };

  const handleToggleShowStatus = async (show: ShowRow) => {
    const nextStatus = show.status === 'CANCELLED' ? 'SCHEDULED' : 'CANCELLED';
    const res = await royalFetch<{ ok?: boolean; message?: string }>('/api/movies-erp/shows/status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scheduleId: show.id, status: nextStatus })
    });
    if (res.ok && res.json?.ok) {
      setStatusMsg(`Show marked ${nextStatus}.`);
      await loadAll();
    } else {
      setStatusMsg(res.json?.message || 'Failed to update show status.');
    }
  };

  const handleCreateScreen = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('Creating screen...');
    const res = await royalFetch<{ ok?: boolean; code?: string; limit?: number; message?: string; error?: string }>('/api/client/screens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: screenForm.name,
        screenNumber: Number(screenForm.screenNumber) || 1,
        auditoriumType: screenForm.auditoriumType,
        technology: screenForm.technology,
        totalCapacity: Number(screenForm.totalCapacity) || 100
      })
    });
    if (res.ok && res.json?.ok) {
      setStatusMsg('Screen created.');
      setScreenForm({ name: '', screenNumber: String(screens.length + 2), auditoriumType: 'Standard', technology: '2K Laser', totalCapacity: '120' });
      await loadAll();
    } else if (res.status === 403 || res.json?.code === 'SCREEN_LIMIT_EXCEEDED' || res.json?.code === 'SCREEN_LIMIT_REACHED') {
      const lim = Number(res.json?.limit || entitlement.maxScreens || 1);
      const msg = res.json?.error || res.json?.message || `Your current subscription allows only ${lim} screen(s). Upgrade your plan to add more screens and continue.`;
      setStatusMsg(msg);
      setUpgradeModal({ open: true, limit: lim, message: msg });
    } else {
      setStatusMsg(res.json?.error || res.json?.message || 'Failed to create screen.');
    }
  };

  const handleDeleteScreen = async (screenId: string) => {
    const res = await royalFetch<{ ok?: boolean; message?: string }>('/api/client/screens/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ screenId })
    });
    if (res.ok && res.json?.ok) {
      setStatusMsg('Screen deleted.');
      await loadAll();
    } else {
      setStatusMsg(res.json?.message || 'Unable to delete screen.');
    }
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('Creating staff account...');
    const res = await royalFetch<{ ok?: boolean; message?: string; error?: string }>('/api/user/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(staffForm)
    });
    if (res.ok && res.json?.ok !== false) {
      setStatusMsg('Staff account created.');
      setStaffForm({ name: '', email: '', username: '', password: '', role: 'CASHIER' });
      await loadAll();
    } else {
      setStatusMsg(res.json?.error || res.json?.message || 'Failed to add staff.');
    }
  };

  const handleToggleStaff = async (userId: string) => {
    const res = await royalFetch<{ ok?: boolean; message?: string }>('/api/user/toggleStatus', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId })
    });
    if (res.ok) {
      setStatusMsg('Staff status updated.');
      await loadAll();
    }
  };

  const handleDeleteStaff = async (userId: string) => {
    const res = await royalFetch<{ ok?: boolean; message?: string }>('/api/user/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId })
    });
    if (res.ok) {
      setStatusMsg('Staff account removed.');
      await loadAll();
    }
  };

  const handleAdjustStock = async (productId: string) => {
    const delta = Number(stockDelta[productId] || 0);
    if (!delta) return;
    const res = await royalFetch<{ ok?: boolean; message?: string; error?: string }>('/api/fnb/inventory/adjust', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetType: 'product',
        targetId: productId,
        delta,
        movementType: delta > 0 ? 'RESTOCK' : 'ADJUSTMENT',
        notes: 'Command Center stock adjustment'
      })
    });
    if (res.ok && res.json?.ok) {
      setStatusMsg('Inventory updated.');
      setStockDelta((prev) => ({ ...prev, [productId]: '' }));
      await loadAll();
    } else {
      setStatusMsg(res.json?.error || res.json?.message || 'Failed to adjust inventory.');
    }
  };

  const handleAddBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('Adding branch...');
    const res = await royalFetch<{ ok?: boolean; code?: string; limit?: number; message?: string; error?: string }>('/api/client/branch/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(branchForm)
    });
    if (res.ok && res.json?.ok) {
      setStatusMsg('Branch added.');
      setBranchForm({ branchName: '', city: '', address: '', phone: '' });
      await loadAll();
    } else if (res.status === 403 || res.json?.code === 'SCREEN_LIMIT_EXCEEDED' || res.json?.code === 'SCREEN_LIMIT_REACHED') {
      const lim = Number(res.json?.limit || entitlement.maxScreens || 1);
      const msg = res.json?.error || res.json?.message || `Your current subscription allows only ${lim} screen(s). Upgrade your plan to add more screens and continue.`;
      setStatusMsg(msg);
      setUpgradeModal({ open: true, limit: lim, message: msg });
    } else {
      setStatusMsg(res.json?.error || res.json?.message || 'Failed to add branch.');
    }
  };

  const companyName = String(session.user?.companyName || 'Cinema Command Center');

  return (
    <SidebarShell
      title="COMMAND CENTER"
      subtitle={companyName}
      items={SIDEBAR_ITEMS}
      activeId={activeTab}
      onSelect={setActiveTab}
      footer={
        <div className="space-y-2">
          <Link to="/erp" className="block text-xs font-semibold text-royal-orange hover:underline">&larr; Back to ERP Shell</Link>
        </div>
      }
    >
      <div className="max-w-6xl mx-auto w-full space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 rounded-xl bg-white border border-royal-border text-[11px] font-bold text-royal-ink-muted">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-emerald-700"><span className="w-2 h-2 rounded-full bg-emerald-500" /> CLOUD SYNC ACTIVE</span>
            <span>·</span>
            <span>80MM THERMAL READY</span>
            <span>·</span>
            <span className="text-royal-orange">LIVE ERP</span>
          </div>
          <div className="flex items-center gap-2">
            <span>IST {new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour12: false })}</span>
          </div>
        </div>

        <div className="bg-white border border-royal-border rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img src="/arteyssa-symbol.png" alt="Arteyssa IT Solutions" className="w-10 h-10 object-contain" />
            <div>
              <div className="text-xs font-extrabold text-[#c2410c]">ARTEYSSA IT SOLUTIONS &middot; COMMAND CENTER</div>
              <h1 className="text-xl font-extrabold text-royal-ink">{companyName}</h1>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/booking"><Button variant="secondary" size="sm">Ticket Booking</Button></Link>
            <Link to="/counter"><Button variant="secondary" size="sm">Box Office POS</Button></Link>
            <Link to="/food"><Button variant="secondary" size="sm">Food POS</Button></Link>
            <Link to="/portal"><Button variant="secondary" size="sm">Client Portal</Button></Link>
            <Link to="/dcr-report"><Button size="sm">DCR &amp; Reports</Button></Link>
          </div>
        </div>

        {error && (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm flex flex-wrap items-center justify-between gap-2">
            <div><strong>CONNECTION STATUS:</strong> {error}</div>
            <Link to="/erp" className="text-xs font-bold underline text-royal-orange">Sign In to Connect Live Data &rarr;</Link>
          </div>
        )}
        {statusMsg && (
          <div role="status" className="p-3 rounded-xl bg-royal-orange-soft border border-royal-orange-border text-sm font-medium text-royal-ink">
            {statusMsg}
          </div>
        )}

        {activeTab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-royal-border border-l-4 border-l-royal-orange rounded-2xl p-5">
                <div className="text-xs font-bold uppercase tracking-wider text-royal-ink-muted">Ticket Revenue</div>
                <div className="text-2xl font-extrabold text-royal-ink mt-1 tabular-nums">₹{Number(analytics?.totalRevenue || 0).toLocaleString('en-IN')}</div>
              </div>
              <div className="bg-white border border-royal-border border-l-4 border-l-emerald-600 rounded-2xl p-5">
                <div className="text-xs font-bold uppercase tracking-wider text-royal-ink-muted">Tickets Sold</div>
                <div className="text-2xl font-extrabold text-emerald-700 mt-1 tabular-nums">{Number(analytics?.totalTickets || 0).toLocaleString('en-IN')}</div>
              </div>
              <div className="bg-white border border-royal-border border-l-4 border-l-amber-500 rounded-2xl p-5">
                <div className="text-xs font-bold uppercase tracking-wider text-royal-ink-muted">F&amp;B Revenue</div>
                <div className="text-2xl font-extrabold text-royal-ink mt-1 tabular-nums">₹{Number(analytics?.foodRevenue || 0).toLocaleString('en-IN')}</div>
              </div>
              <div className="bg-white border border-royal-border border-l-4 border-l-sky-600 rounded-2xl p-5">
                <div className="text-xs font-bold uppercase tracking-wider text-royal-ink-muted">Active Shows</div>
                <div className="text-2xl font-extrabold text-royal-ink mt-1 tabular-nums">{shows.length || Number(analytics?.activeShows || 0)}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-royal-border rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-bold text-base text-royal-ink">Movies &amp; Screen Telemetry</h2>
                  <button type="button" onClick={() => setActiveTab('movies')} className="text-xs font-bold text-royal-orange hover:underline">Manage Movies &rarr;</button>
                </div>
                <div className="text-sm text-royal-ink-muted space-y-1">
                  <div><strong className="text-royal-ink">Active Movies:</strong> {movies.filter((m) => !m.archived).length}</div>
                  <div><strong className="text-royal-ink">Configured Screens:</strong> {screens.length}</div>
                  <div><strong className="text-royal-ink">Scheduled Shows:</strong> {shows.length}</div>
                </div>
              </div>
              <div className="bg-white border border-royal-border rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-bold text-base text-royal-ink">Quick Operational Actions</h2>
                  <Link to="/dcr-report" className="text-xs font-bold text-royal-orange hover:underline">Open DCR &rarr;</Link>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setActiveTab('screens')}>Screen Inventory</Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => setActiveTab('staff')}>Staff RBAC</Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => setActiveTab('inventory')}>F&amp;B Stock</Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => setActiveTab('branches')}>Branches</Button>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'movies' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form onSubmit={handleSaveMovie} className="bg-white border border-royal-border rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-bold text-base text-royal-ink">Add Movie</h2>
                  <Button type="button" variant="outline" size="sm" onClick={() => { setEditingMovie(null); setMovieModalOpen(true); }}>
                    ⚙ Full Movie Manager
                  </Button>
                </div>
                <input className={fieldClass} placeholder="Movie Title *" value={movieForm.title} onChange={(e) => setMovieForm({ ...movieForm, title: e.target.value })} required />
                <div className="grid grid-cols-2 gap-2.5">
                  <input className={fieldClass} placeholder="Language" value={movieForm.language} onChange={(e) => setMovieForm({ ...movieForm, language: e.target.value })} />
                  <input className={fieldClass} placeholder="Genre" value={movieForm.genre} onChange={(e) => setMovieForm({ ...movieForm, genre: e.target.value })} />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <input className={fieldClass} type="number" placeholder="Duration (mins)" value={movieForm.durationMinutes} onChange={(e) => setMovieForm({ ...movieForm, durationMinutes: e.target.value })} />
                  <input className={fieldClass} placeholder="Certificate (U/UA/A)" value={movieForm.certificate} onChange={(e) => setMovieForm({ ...movieForm, certificate: e.target.value })} />
                </div>
                <Button type="submit" size="sm">Save Movie</Button>
              </form>

              <form onSubmit={handleScheduleShow} className="bg-white border border-royal-border rounded-2xl p-5 space-y-3">
                <h2 className="font-bold text-base text-royal-ink">Schedule Show</h2>
                <select className={fieldClass} value={showForm.movieId} onChange={(e) => setShowForm({ ...showForm, movieId: e.target.value })} required>
                  <option value="">Select Movie</option>
                  {movies.filter((m) => !m.archived).map((m) => (
                    <option key={m.id} value={m.id}>{m.title}</option>
                  ))}
                </select>
                <select className={fieldClass} value={showForm.screenId} onChange={(e) => setShowForm({ ...showForm, screenId: e.target.value })} required>
                  <option value="">Select Screen</option>
                  {screens.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
                <div className="grid grid-cols-3 gap-2.5">
                  <input className={fieldClass} type="date" value={showForm.showDate} onChange={(e) => setShowForm({ ...showForm, showDate: e.target.value })} required />
                  <input className={fieldClass} type="time" value={showForm.startTime} onChange={(e) => setShowForm({ ...showForm, startTime: e.target.value })} required />
                  <input className={fieldClass} type="number" placeholder="Price ₹" value={showForm.basePrice} onChange={(e) => setShowForm({ ...showForm, basePrice: e.target.value })} required />
                </div>
                <Button type="submit" size="sm">Schedule Show</Button>
              </form>
            </div>

            <div className="bg-white border border-royal-border rounded-2xl p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h3 className="font-bold text-base text-royal-ink">
                  {movieViewTab === 'ARCHIVED' ? 'Archived Movies' : 'Active Movies'} (
                  {movies.filter((m) => (movieViewTab === 'ARCHIVED' ? Boolean(m.archived) : !m.archived)).length})
                </h3>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={movieViewTab === 'ACTIVE' ? 'primary' : 'outline'}
                    onClick={() => setMovieViewTab('ACTIVE')}
                  >
                    Active Movies ({movies.filter((m) => !m.archived).length})
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={movieViewTab === 'ARCHIVED' ? 'primary' : 'outline'}
                    onClick={() => setMovieViewTab('ARCHIVED')}
                  >
                    Archived Movies ({movies.filter((m) => Boolean(m.archived)).length})
                  </Button>
                </div>
              </div>
              <ResponsiveTable>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-royal-border text-left text-xs text-royal-ink-muted">
                      <th className="py-2 pr-3">Title</th>
                      <th className="py-2 pr-3">Language</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movies
                      .filter((m) => (movieViewTab === 'ARCHIVED' ? Boolean(m.archived) : !m.archived))
                      .map((m) => (
                        <tr key={m.id} className="border-b border-royal-border/60">
                          <td className="py-2 pr-3 font-semibold">{m.title}</td>
                          <td className="py-2 pr-3">{m.language || '-'}</td>
                          <td className="py-2 pr-3">{m.archived ? 'Archived' : (m.availabilityStatus || 'Active')}</td>
                          <td className="py-2 flex flex-wrap gap-1.5">
                            <Button variant="outline" size="sm" onClick={() => { setEditingMovie(m as unknown as MovieRecord); setMovieModalOpen(true); }}>
                              Edit
                            </Button>
                            <Button variant="outline" size="sm" onClick={() => void handleArchiveMovie(m)}>
                              {m.archived ? 'Restore' : 'Archive'}
                            </Button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </ResponsiveTable>
            </div>

            <div className="bg-white border border-royal-border rounded-2xl p-5">
              <h3 className="font-bold text-base text-royal-ink mb-3">Scheduled Shows ({shows.length})</h3>
              <ResponsiveTable>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-royal-border text-left text-xs text-royal-ink-muted">
                      <th className="py-2 pr-3">Movie</th>
                      <th className="py-2 pr-3">Screen</th>
                      <th className="py-2 pr-3">Date &amp; Time</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shows.map((s) => (
                      <tr key={s.id} className="border-b border-royal-border/60">
                        <td className="py-2 pr-3 font-semibold">{s.movieTitle || s.movieId}</td>
                        <td className="py-2 pr-3">{s.screenName || s.screenId}</td>
                        <td className="py-2 pr-3">{s.showDate} {s.startTime}</td>
                        <td className="py-2 pr-3">{s.status || 'SCHEDULED'}</td>
                        <td className="py-2">
                          <Button variant="outline" size="sm" onClick={() => void handleToggleShowStatus(s)}>
                            {s.status === 'CANCELLED' ? 'Re-enable' : 'Cancel Show'}
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ResponsiveTable>
            </div>
          </div>
        )}

        {activeTab === 'screens' && (
          <div className="space-y-6">
            <form onSubmit={handleCreateScreen} className="bg-white border border-royal-border rounded-2xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-bold text-base text-royal-ink">Add Screen / Auditorium</h2>
                <span className="text-xs text-royal-ink-muted">
                  Used: {entitlement.usedScreens ?? screens.length} / {entitlement.maxScreens ?? '-'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <input className={fieldClass} placeholder="Screen Name *" value={screenForm.name} onChange={(e) => setScreenForm({ ...screenForm, name: e.target.value })} required />
                <input className={fieldClass} type="number" placeholder="Screen #" value={screenForm.screenNumber} onChange={(e) => setScreenForm({ ...screenForm, screenNumber: e.target.value })} />
                <input className={fieldClass} placeholder="Technology (2K/IMAX)" value={screenForm.technology} onChange={(e) => setScreenForm({ ...screenForm, technology: e.target.value })} />
                <input className={fieldClass} type="number" placeholder="Capacity" value={screenForm.totalCapacity} onChange={(e) => setScreenForm({ ...screenForm, totalCapacity: e.target.value })} />
              </div>
              <Button type="submit" size="sm">Create Screen</Button>
            </form>

            <div className="bg-white border border-royal-border rounded-2xl p-5">
              <ResponsiveTable>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-royal-border text-left text-xs text-royal-ink-muted">
                      <th className="py-2 pr-3">Screen</th>
                      <th className="py-2 pr-3">Tech</th>
                      <th className="py-2 pr-3">Capacity</th>
                      <th className="py-2">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {screens.map((s) => (
                      <tr key={s.id} className="border-b border-royal-border/60">
                        <td className="py-2 pr-3 font-semibold">{s.name}</td>
                        <td className="py-2 pr-3">{s.technology || s.auditoriumType || 'Standard'}</td>
                        <td className="py-2 pr-3">{s.totalCapacity || 0}</td>
                        <td className="py-2">
                          <Button variant="outline" size="sm" onClick={() => void handleDeleteScreen(s.id)}>Delete</Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ResponsiveTable>
            </div>
          </div>
        )}

        {activeTab === 'staff' && (
          <div className="space-y-6">
            <form onSubmit={handleAddStaff} className="bg-white border border-royal-border rounded-2xl p-5 space-y-3">
              <h2 className="font-bold text-base text-royal-ink">Add Staff &amp; Role Permissions</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                <input className={fieldClass} placeholder="Full Name *" value={staffForm.name} onChange={(e) => setStaffForm({ ...staffForm, name: e.target.value })} required />
                <input className={fieldClass} type="email" placeholder="Email *" value={staffForm.email} onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })} required />
                <input className={fieldClass} placeholder="Username *" value={staffForm.username} onChange={(e) => setStaffForm({ ...staffForm, username: e.target.value })} required />
                <input className={fieldClass} type="password" placeholder="Temp Password *" minLength={8} value={staffForm.password} onChange={(e) => setStaffForm({ ...staffForm, password: e.target.value })} required />
                <select className={fieldClass} value={staffForm.role} onChange={(e) => setStaffForm({ ...staffForm, role: e.target.value })}>
                  <option value="CASHIER">Box Office Cashier</option>
                  <option value="FOOD_PROVIDER">Food Counter / KDS</option>
                  <option value="MANAGER">Branch Manager</option>
                </select>
              </div>
              <Button type="submit" size="sm">Create Staff User</Button>
            </form>

            <div className="bg-white border border-royal-border rounded-2xl p-5">
              <ResponsiveTable>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-royal-border text-left text-xs text-royal-ink-muted">
                      <th className="py-2 pr-3">Name</th>
                      <th className="py-2 pr-3">Email / Username</th>
                      <th className="py-2 pr-3">Role</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {staff.map((u) => (
                      <tr key={u.id} className="border-b border-royal-border/60">
                        <td className="py-2 pr-3 font-semibold">{u.name || '-'}</td>
                        <td className="py-2 pr-3">{u.email || u.username}</td>
                        <td className="py-2 pr-3">{u.role}</td>
                        <td className="py-2 pr-3">{u.status || 'Active'}</td>
                        <td className="py-2 flex flex-wrap gap-2">
                          <Button variant="outline" size="sm" onClick={() => void handleToggleStaff(u.id)}>Toggle</Button>
                          <Button variant="outline" size="sm" onClick={() => void handleDeleteStaff(u.id)}>Delete</Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ResponsiveTable>
            </div>
          </div>
        )}

        {activeTab === 'inventory' && (
          <div className="bg-white border border-royal-border rounded-2xl p-5">
            <h2 className="font-bold text-base text-royal-ink mb-3">F&amp;B Stock &amp; Inventory Control</h2>
            <ResponsiveTable>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-royal-border text-left text-xs text-royal-ink-muted">
                    <th className="py-2 pr-3">Product</th>
                    <th className="py-2 pr-3">Category</th>
                    <th className="py-2 pr-3">Current Stock</th>
                    <th className="py-2">Adjust (+/-)</th>
                  </tr>
                </thead>
                <tbody>
                  {inventory.map((item) => (
                    <tr key={item.id} className="border-b border-royal-border/60">
                      <td className="py-2 pr-3 font-semibold">{item.name}</td>
                      <td className="py-2 pr-3">{item.category || '-'}</td>
                      <td className="py-2 pr-3">{item.stock ?? 0}</td>
                      <td className="py-2 flex items-center gap-2">
                        <input
                          type="number"
                          className="w-24 min-h-[36px] rounded-lg border border-royal-border px-2 text-sm"
                          placeholder="+/- qty"
                          value={stockDelta[item.id] || ''}
                          onChange={(e) => setStockDelta((prev) => ({ ...prev, [item.id]: e.target.value }))}
                        />
                        <Button size="sm" variant="outline" onClick={() => void handleAdjustStock(item.id)}>Apply</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTable>
          </div>
        )}

        {activeTab === 'branches' && (
          <div className="space-y-6">
            <form onSubmit={handleAddBranch} className="bg-white border border-royal-border rounded-2xl p-5 space-y-3">
              <h2 className="font-bold text-base text-royal-ink">Add Cinema Branch</h2>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <input className={fieldClass} placeholder="Branch Name *" value={branchForm.branchName} onChange={(e) => setBranchForm({ ...branchForm, branchName: e.target.value })} required />
                <input className={fieldClass} placeholder="City *" value={branchForm.city} onChange={(e) => setBranchForm({ ...branchForm, city: e.target.value })} required />
                <input className={fieldClass} placeholder="Address" value={branchForm.address} onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })} />
                <input className={fieldClass} placeholder="Phone" value={branchForm.phone} onChange={(e) => setBranchForm({ ...branchForm, phone: e.target.value })} />
              </div>
              <Button type="submit" size="sm">Add Branch</Button>
            </form>

            <div className="bg-white border border-royal-border rounded-2xl p-5">
              <ResponsiveTable>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-royal-border text-left text-xs text-royal-ink-muted">
                      <th className="py-2 pr-3">Branch</th>
                      <th className="py-2 pr-3">City</th>
                      <th className="py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {branches.map((b) => (
                      <tr key={b.id} className="border-b border-royal-border/60">
                        <td className="py-2 pr-3 font-semibold">{b.branchName || b.name || b.id}</td>
                        <td className="py-2 pr-3">{b.city || '-'}</td>
                        <td className="py-2">{b.status || 'Active'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ResponsiveTable>
            </div>
          </div>
        )}

        <div className="text-xs text-royal-ink-muted flex items-center justify-between pt-4 border-t border-royal-border">
          <span className="inline-flex items-center gap-2">
            <img src="/arteyssa-symbol.png" alt="Arteyssa IT Solutions" className="w-4 h-4 object-contain" />
            <strong>Powered by Arteyssa IT Solutions</strong>
          </span>
          <span>Multi-Tenant Cinema Operations</span>
        </div>
      </div>

      <Modal
        open={upgradeModal.open}
        onClose={() => setUpgradeModal((prev) => ({ ...prev, open: false }))}
        title="Upgrade Required"
      >
        <div className="space-y-4">
          <p className="text-sm text-royal-ink">
            {upgradeModal.message || `Your current subscription allows only ${upgradeModal.limit} screen(s). Upgrade your plan to add more screens and continue.`}
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setUpgradeModal((prev) => ({ ...prev, open: false }))}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => {
                setUpgradeModal((prev) => ({ ...prev, open: false }));
                navigate('/subscription-plans');
              }}
            >
              Upgrade Plan
            </Button>
          </div>
        </div>
      </Modal>
      <MovieManagerModal
        open={movieModalOpen}
        onClose={() => setMovieModalOpen(false)}
        movie={editingMovie}
        movies={movies as unknown as MovieRecord[]}
        screens={screens}
        onSaved={loadAll}
      />
    </SidebarShell>
  );
};
