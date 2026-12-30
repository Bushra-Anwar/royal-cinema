import React, { useEffect, useState } from 'react';
import { royalFetch } from '../../api/royalApiClient';
import { Button, Modal } from '../../components/ui';

export interface CastMember {
  name: string;
  character: string;
  image?: string;
}

export interface MovieOfferItem {
  id: string;
  name: string;
  description?: string;
  posterUrl?: string;
  type: 'percent' | 'fixed_amount' | 'fixed_price' | 'buy_x_get_y';
  value: number;
  buy?: number;
  get?: number;
  code?: string;
  movieIds?: string[];
  startDate?: string;
  endDate?: string;
  weekdays?: number[];
  minTickets?: number;
  maxDiscount?: number;
  paused?: boolean;
  active?: boolean;
}

export interface MovieRecord {
  id: string;
  title: string;
  originalTitle?: string;
  language?: string;
  genre?: string;
  durationMinutes?: number;
  releaseDate?: string;
  certification?: string;
  certificate?: string;
  synopsis?: string;
  description?: string;
  distributorName?: string;
  posterUrl?: string;
  backdropUrl?: string;
  trailerUrl?: string;
  director?: string;
  directorImage?: string;
  castMembers?: CastMember[];
  tmdbId?: number | null;
  archived?: boolean;
}

interface ScreenRecord {
  id: string;
  name: string;
  screenNumber?: number;
}

interface PricingPlanRecord {
  id?: string;
  name: string;
  defaultPrice?: number;
  regularPrice?: number;
  categoryPrices?: Record<string, number>;
  moviePrices?: Record<string, {
    mode?: 'default' | 'custom';
    default?: number;
    weekday?: Record<string, number>;
    weekend?: Record<string, number>;
  }>;
  showPrices?: Record<string, { default?: number }>;
  offers?: MovieOfferItem[];
}

interface MovieManagerModalProps {
  open: boolean;
  onClose: () => void;
  movie: MovieRecord | null;
  movies: MovieRecord[];
  screens: ScreenRecord[];
  onSaved: () => Promise<void> | void;
}

type TabKey = 'basic' | 'cast' | 'media' | 'pricing' | 'screens' | 'schedule' | 'offers';

const DEFAULT_PRICES = {
  base: 150,
  silverWd: 150, silverWe: 180,
  goldWd: 200, goldWe: 250,
  platinumWd: 300, platinumWe: 350,
  vipWd: 400, vipWe: 500
};

export const MovieManagerModal: React.FC<MovieManagerModalProps> = ({
  open,
  onClose,
  movie,
  movies,
  screens,
  onSaved
}) => {
  const [tab, setTab] = useState<TabKey>('basic');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  // Basic + Media + Cast
  const [title, setTitle] = useState('');
  const [originalTitle, setOriginalTitle] = useState('');
  const [language, setLanguage] = useState('Hindi');
  const [genre, setGenre] = useState('Drama');
  const [durationMinutes, setDurationMinutes] = useState('140');
  const [releaseDate, setReleaseDate] = useState('');
  const [certification, setCertification] = useState('UA');
  const [synopsis, setSynopsis] = useState('');
  const [distributorName, setDistributorName] = useState('');
  const [posterUrl, setPosterUrl] = useState('');
  const [backdropUrl, setBackdropUrl] = useState('');
  const [trailerUrl, setTrailerUrl] = useState('');
  const [director, setDirector] = useState('');
  const [directorImage, setDirectorImage] = useState('');
  const [castMembers, setCastMembers] = useState<CastMember[]>([]);
  const [tmdbId, setTmdbId] = useState<number | null>(null);
  const [tmdbResults, setTmdbResults] = useState<Array<{ id: number; title: string; releaseDate?: string; posterUrl?: string }>>([]);
  const [tmdbLoading, setTmdbLoading] = useState(false);

  // Pricing
  const [pricingPlan, setPricingPlan] = useState<PricingPlanRecord>({ name: 'Default Cinema Pricing', offers: [] });
  const [pricingMovieId, setPricingMovieId] = useState<string>('');
  const [pricingMode, setPricingMode] = useState<'default' | 'custom'>('default');
  const [basePrice, setBasePrice] = useState(String(DEFAULT_PRICES.base));
  const [silverWd, setSilverWd] = useState(String(DEFAULT_PRICES.silverWd));
  const [silverWe, setSilverWe] = useState(String(DEFAULT_PRICES.silverWe));
  const [goldWd, setGoldWd] = useState(String(DEFAULT_PRICES.goldWd));
  const [goldWe, setGoldWe] = useState(String(DEFAULT_PRICES.goldWe));
  const [platinumWd, setPlatinumWd] = useState(String(DEFAULT_PRICES.platinumWd));
  const [platinumWe, setPlatinumWe] = useState(String(DEFAULT_PRICES.platinumWe));
  const [vipWd, setVipWd] = useState(String(DEFAULT_PRICES.vipWd));
  const [vipWe, setVipWe] = useState(String(DEFAULT_PRICES.vipWe));

  // Screen Assignment & Show Schedule
  const [assignedScreens, setAssignedScreens] = useState<Record<string, { selected: boolean; showDate: string; startTime: string }>>({});
  const [schedScreenId, setSchedScreenId] = useState('');
  const [schedDate, setSchedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [schedTime, setSchedTime] = useState('18:30');

  // Offers
  const [offers, setOffers] = useState<MovieOfferItem[]>([]);
  const [editOfferId, setEditOfferId] = useState('');
  const [offerForm, setOfferForm] = useState<{
    name: string;
    description: string;
    posterUrl: string;
    type: 'percent' | 'fixed_amount' | 'fixed_price' | 'buy_x_get_y';
    value: string;
    code: string;
    scope: 'movie' | 'all';
    startDate: string;
    endDate: string;
    minTickets: string;
  }>({
    name: '',
    description: '',
    posterUrl: '',
    type: 'percent',
    value: '20',
    code: '',
    scope: 'movie',
    startDate: '',
    endDate: '',
    minTickets: '1'
  });

  useEffect(() => {
    if (!open) return;
    setTab('basic');
    setMsg('');
    setTmdbResults([]);
    setTitle(movie?.title || '');
    setOriginalTitle(movie?.originalTitle || '');
    setLanguage(movie?.language || 'Hindi');
    setGenre(movie?.genre || 'Drama');
    setDurationMinutes(String(movie?.durationMinutes || 140));
    setReleaseDate(movie?.releaseDate || '');
    setCertification(movie?.certification || movie?.certificate || 'UA');
    setSynopsis(movie?.synopsis || movie?.description || '');
    setDistributorName(movie?.distributorName || '');
    setPosterUrl(movie?.posterUrl || '');
    setBackdropUrl(movie?.backdropUrl || '');
    setTrailerUrl(movie?.trailerUrl || '');
    setDirector(movie?.director || '');
    setDirectorImage(movie?.directorImage || '');
    setCastMembers(Array.isArray(movie?.castMembers) ? movie!.castMembers : []);
    setTmdbId(movie?.tmdbId || null);
    setPricingMovieId(movie?.id || '');
    setSchedScreenId(screens[0]?.id || '');

    const initAssign: Record<string, { selected: boolean; showDate: string; startTime: string }> = {};
    const today = new Date().toISOString().slice(0, 10);
    for (const s of screens) {
      initAssign[s.id] = { selected: false, showDate: today, startTime: '18:30' };
    }
    setAssignedScreens(initAssign);

    royalFetch<{ ok?: boolean; pricingPlans?: PricingPlanRecord[] }>('/api/movies-erp/bootstrap')
      .then((res) => {
        if (res.ok && Array.isArray(res.json?.pricingPlans) && res.json!.pricingPlans.length > 0) {
          const plan = res.json!.pricingPlans[0];
          setPricingPlan(plan);
          setOffers(Array.isArray(plan.offers) ? plan.offers : []);
          const mp = movie?.id ? plan.moviePrices?.[movie.id] : undefined;
          if (mp) {
            setPricingMode(mp.mode === 'custom' ? 'custom' : 'default');
            setBasePrice(String(mp.default ?? plan.defaultPrice ?? 150));
            setSilverWd(String(mp.weekday?.Silver ?? 150));
            setSilverWe(String(mp.weekend?.Silver ?? 180));
            setGoldWd(String(mp.weekday?.Gold ?? 200));
            setGoldWe(String(mp.weekend?.Gold ?? 250));
            setPlatinumWd(String(mp.weekday?.Platinum ?? 300));
            setPlatinumWe(String(mp.weekend?.Platinum ?? 350));
            setVipWd(String(mp.weekday?.VIP ?? 400));
            setVipWe(String(mp.weekend?.VIP ?? 500));
          } else {
            setPricingMode('default');
            setBasePrice(String(plan.defaultPrice ?? 150));
          }
        }
      })
      .catch(() => {});
  }, [open, movie, screens]);

  const handleTmdbSearch = async () => {
    if (!title.trim()) {
      setMsg('Enter a movie name first.');
      return;
    }
    setTmdbLoading(true);
    setMsg('Searching TMDB...');
    try {
      const res = await royalFetch<{ ok?: boolean; results?: Array<{ id: number; title: string; releaseDate?: string; posterUrl?: string }>; error?: string }>(
        `/api/movies-erp/tmdb/search?q=${encodeURIComponent(title.trim())}`
      );
      if (res.ok && Array.isArray(res.json?.results)) {
        setTmdbResults(res.json!.results.slice(0, 6));
        setMsg(res.json!.results.length ? 'Select a matching movie below.' : 'No TMDB matches found.');
      } else {
        setMsg(res.json?.error || 'TMDB search unavailable.');
      }
    } finally {
      setTmdbLoading(false);
    }
  };

  const applyTmdbMovie = async (id: number) => {
    setTmdbLoading(true);
    setMsg('Fetching movie metadata & cast...');
    try {
      const res = await royalFetch<{
        ok?: boolean;
        movie?: {
          tmdbId?: number;
          title?: string;
          originalTitle?: string;
          language?: string;
          genre?: string;
          durationMinutes?: number;
          releaseDate?: string;
          certification?: string;
          synopsis?: string;
          posterUrl?: string;
          backdropUrl?: string;
          trailerUrl?: string;
          director?: string;
          directorImage?: string;
          castMembers?: CastMember[];
        };
      }>(`/api/movies-erp/tmdb/details?tmdbId=${id}`);
      if (res.ok && res.json?.movie) {
        const m = res.json.movie;
        setTmdbId(m.tmdbId || id);
        if (m.title) setTitle(m.title);
        if (m.originalTitle) setOriginalTitle(m.originalTitle);
        if (m.language) setLanguage(m.language);
        if (m.genre) setGenre(m.genre);
        if (m.durationMinutes) setDurationMinutes(String(m.durationMinutes));
        if (m.releaseDate) setReleaseDate(m.releaseDate);
        if (m.certification) setCertification(m.certification);
        if (m.synopsis) setSynopsis(m.synopsis);
        if (m.posterUrl) setPosterUrl(m.posterUrl);
        if (m.backdropUrl) setBackdropUrl(m.backdropUrl);
        if (m.trailerUrl) setTrailerUrl(m.trailerUrl);
        if (m.director) setDirector(m.director);
        if (m.directorImage) setDirectorImage(m.directorImage);
        if (Array.isArray(m.castMembers)) setCastMembers(m.castMembers);
        setTmdbResults([]);
        setMsg('TMDB details & cast populated. Review and click Save Movie.');
      }
    } finally {
      setTmdbLoading(false);
    }
  };

  const handleImageUpload = (file: File | undefined, onDone: (dataUrl: string) => void) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const maxDim = 900;
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          const scale = maxDim / Math.max(w, h);
          w = Math.round(w * scale);
          h = Math.round(h * scale);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          onDone(canvas.toDataURL('image/jpeg', 0.85));
        } else {
          onDone(raw);
        }
      };
      img.onerror = () => onDone(raw);
      img.src = raw;
    };
    reader.readAsDataURL(file);
  };

  const persistPricingAndOffers = async (targetMovieId: string, nextOffers: MovieOfferItem[]) => {
    const num = (v: string, fb: number) => Math.max(0, Number(v || fb) || fb);
    const nextMoviePrices = { ...(pricingPlan.moviePrices || {}) };
    if (targetMovieId) {
      nextMoviePrices[targetMovieId] = {
        mode: pricingMode,
        default: num(basePrice, 150),
        weekday: {
          Silver: num(silverWd, 150),
          Gold: num(goldWd, 200),
          Platinum: num(platinumWd, 300),
          VIP: num(vipWd, 400)
        },
        weekend: {
          Silver: num(silverWe, 180),
          Gold: num(goldWe, 250),
          Platinum: num(platinumWe, 350),
          VIP: num(vipWe, 500)
        }
      };
    }
    const res = await royalFetch<{ ok?: boolean; pricingPlan?: PricingPlanRecord; error?: string }>('/api/movies-erp/pricing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...pricingPlan,
        name: pricingPlan.name || 'Default Cinema Pricing',
        defaultPrice: num(basePrice, 150),
        regularPrice: num(silverWd, 150),
        premiumPrice: num(goldWd, 200),
        reclinerPrice: num(vipWd, 400),
        moviePrices: nextMoviePrices,
        offers: nextOffers
      })
    });
    if (!res.ok || !res.json?.ok) {
      throw new Error(res.json?.error || 'Could not save pricing/offers.');
    }
    if (res.json.pricingPlan) setPricingPlan(res.json.pricingPlan);
  };

  const handleSaveMovie = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setMsg('Movie title is required.');
      return;
    }
    setSaving(true);
    setMsg('Saving movie & pricing...');
    try {
      const saveRes = await royalFetch<{ ok?: boolean; movie?: MovieRecord; error?: string }>('/api/movies-erp/movies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: movie?.id || undefined,
          tmdbId,
          title: title.trim(),
          originalTitle: originalTitle.trim(),
          language: language.trim(),
          genre: genre.trim(),
          durationMinutes: Number(durationMinutes) || 140,
          releaseDate,
          certification,
          synopsis: synopsis.trim(),
          distributorName: distributorName.trim(),
          posterUrl: posterUrl.trim(),
          backdropUrl: backdropUrl.trim(),
          trailerUrl: trailerUrl.trim(),
          director: director.trim(),
          directorImage: directorImage.trim(),
          castMembers
        })
      });
      if (!saveRes.ok || !saveRes.json?.ok) {
        setMsg(saveRes.json?.error || 'Failed to save movie.');
        return;
      }
      const savedMovieId = saveRes.json.movie?.id || movie?.id || '';
      await persistPricingAndOffers(savedMovieId, offers);

      // Save any checked Screen Assignments
      const selectedEntries = Object.entries(assignedScreens).filter(([, cfg]) => cfg.selected);
      for (const [scrId, cfg] of selectedEntries) {
        await royalFetch('/api/client/schedules', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            movieId: savedMovieId,
            movieTitle: title.trim(),
            screenId: scrId,
            showDate: cfg.showDate,
            showTime: cfg.startTime,
            language: language.trim()
          })
        });
      }

      setMsg('Movie, pricing, and assignments saved.');
      await onSaved();
      onClose();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveOffer = async () => {
    if (!offerForm.name.trim()) {
      setMsg('Offer name is required.');
      return;
    }
    if (offerForm.startDate && offerForm.endDate && offerForm.startDate > offerForm.endDate) {
      setMsg('Start date cannot be after expiry date.');
      return;
    }
    const nextItem: MovieOfferItem = {
      id: editOfferId || `ofr_${Date.now().toString(36)}`,
      name: offerForm.name.trim(),
      description: offerForm.description.trim(),
      posterUrl: offerForm.posterUrl.trim(),
      type: offerForm.type,
      value: Math.max(0, Number(offerForm.value || 0)),
      code: offerForm.code.trim().toUpperCase(),
      movieIds: offerForm.scope === 'movie' && (movie?.id || pricingMovieId) ? [movie?.id || pricingMovieId] : [],
      startDate: offerForm.startDate,
      endDate: offerForm.endDate,
      minTickets: Math.max(1, Number(offerForm.minTickets || 1)),
      paused: false,
      active: true
    };
    const nextOffers = editOfferId
      ? offers.map((o) => (o.id === editOfferId ? { ...o, ...nextItem } : o))
      : [nextItem, ...offers];
    try {
      await persistPricingAndOffers(movie?.id || pricingMovieId, nextOffers);
      setOffers(nextOffers);
      setEditOfferId('');
      setOfferForm({ name: '', description: '', posterUrl: '', type: 'percent', value: '20', code: '', scope: 'movie', startDate: '', endDate: '', minTickets: '1' });
      setMsg('Offer saved to MongoDB & synced with Customer Offers page.');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Could not save offer.');
    }
  };

  const field = 'w-full min-h-[40px] rounded-xl border border-royal-border-strong bg-white px-3 text-sm text-royal-ink';

  return (
    <Modal open={open} onClose={onClose} title={movie?.id ? `Edit Movie: ${movie.title}` : 'Add New Movie'}>
      <form onSubmit={handleSaveMovie} className="space-y-4">
        <div className="flex flex-wrap gap-1.5 border-b border-royal-border pb-2.5">
          {([
            ['basic', 'Basic Details'],
            ['cast', 'Cast & Crew'],
            ['media', 'Trailer & Images'],
            ['pricing', 'Distributor & Pricing'],
            ['screens', 'Screen Assignment'],
            ['schedule', 'Show Schedule'],
            ['offers', 'Offers']
          ] as Array<[TabKey, string]>).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                tab === k ? 'bg-royal-orange text-white border-royal-orange' : 'bg-white text-royal-ink border-royal-border'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'basic' && (
          <div className="space-y-3">
            <div className="flex gap-2">
              <input className={field} placeholder="Movie Name *" value={title} onChange={(e) => setTitle(e.target.value)} required />
              <Button type="button" variant="outline" size="sm" onClick={() => void handleTmdbSearch()} disabled={tmdbLoading}>
                {tmdbLoading ? 'Searching...' : 'Fetch Movie Details'}
              </Button>
            </div>
            {tmdbResults.length > 0 && (
              <div className="rounded-xl border border-royal-border bg-royal-surface-2 p-2.5 space-y-1.5 max-h-40 overflow-y-auto">
                {tmdbResults.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => void applyTmdbMovie(r.id)}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-white text-xs flex justify-between"
                  >
                    <span className="font-bold">{r.title}</span>
                    <span className="text-royal-ink-muted">{r.releaseDate || ''}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input className={field} placeholder="Language" value={language} onChange={(e) => setLanguage(e.target.value)} />
              <input className={field} placeholder="Genre" value={genre} onChange={(e) => setGenre(e.target.value)} />
              <input className={field} type="number" placeholder="Duration (mins)" value={durationMinutes} onChange={(e) => setDurationMinutes(e.target.value)} />
              <input className={field} type="date" value={releaseDate} onChange={(e) => setReleaseDate(e.target.value)} />
              <select className={field} value={certification} onChange={(e) => setCertification(e.target.value)}>
                <option value="U">U</option>
                <option value="UA">UA</option>
                <option value="A">A</option>
              </select>
              <input className={field} placeholder="Distributor Name" value={distributorName} onChange={(e) => setDistributorName(e.target.value)} />
            </div>
            <textarea className={`${field} py-2 min-h-[70px]`} placeholder="Movie Description / Synopsis" value={synopsis} onChange={(e) => setSynopsis(e.target.value)} />
            <div className="rounded-xl border border-royal-border bg-royal-surface-2 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-xs text-royal-ink">Ticket Pricing (₹)</strong>
                <div className="flex gap-2 text-xs">
                  <label className="inline-flex items-center gap-1"><input type="radio" checked={pricingMode === 'default'} onChange={() => setPricingMode('default')} /> Default</label>
                  <label className="inline-flex items-center gap-1"><input type="radio" checked={pricingMode === 'custom'} onChange={() => setPricingMode('custom')} /> Custom</label>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <label>Base ₹<input type="number" className={field} value={basePrice} onChange={(e) => setBasePrice(e.target.value)} /></label>
                <label>Silver (WD/WE)<div className="flex gap-1"><input type="number" className={field} value={silverWd} onChange={(e) => setSilverWd(e.target.value)} /><input type="number" className={field} value={silverWe} onChange={(e) => setSilverWe(e.target.value)} /></div></label>
                <label>Gold (WD/WE)<div className="flex gap-1"><input type="number" className={field} value={goldWd} onChange={(e) => setGoldWd(e.target.value)} /><input type="number" className={field} value={goldWe} onChange={(e) => setGoldWe(e.target.value)} /></div></label>
                <label>VIP (WD/WE)<div className="flex gap-1"><input type="number" className={field} value={vipWd} onChange={(e) => setVipWd(e.target.value)} /><input type="number" className={field} value={vipWe} onChange={(e) => setVipWe(e.target.value)} /></div></label>
              </div>
            </div>
          </div>
        )}

        {tab === 'cast' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input className={field} placeholder="Director Name" value={director} onChange={(e) => setDirector(e.target.value)} />
              <input className={field} placeholder="Director Photo URL" value={directorImage} onChange={(e) => setDirectorImage(e.target.value)} />
            </div>
            <div className="flex justify-between items-center">
              <strong className="text-xs">Cast Members ({castMembers.length})</strong>
              <Button type="button" size="sm" variant="outline" onClick={() => setCastMembers([...castMembers, { name: '', character: '', image: '' }])}>+ Add Actor</Button>
            </div>
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {castMembers.map((c, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <input className={`${field} col-span-4`} placeholder="Actor Name" value={c.name} onChange={(e) => setCastMembers(castMembers.map((x, i) => i === idx ? { ...x, name: e.target.value } : x))} />
                  <input className={`${field} col-span-4`} placeholder="Character" value={c.character} onChange={(e) => setCastMembers(castMembers.map((x, i) => i === idx ? { ...x, character: e.target.value } : x))} />
                  <input className={`${field} col-span-3`} placeholder="Photo URL" value={c.image || ''} onChange={(e) => setCastMembers(castMembers.map((x, i) => i === idx ? { ...x, image: e.target.value } : x))} />
                  <button type="button" onClick={() => setCastMembers(castMembers.filter((_, i) => i !== idx))} className="col-span-1 text-xs font-bold text-red-600">×</button>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'media' && (
          <div className="space-y-3">
            <label className="block text-xs font-bold">Upload Poster <input type="file" accept="image/*" className="block mt-1 text-xs" onChange={(e) => handleImageUpload(e.target.files?.[0], setPosterUrl)} /></label>
            <input className={field} placeholder="Poster Image URL" value={posterUrl} onChange={(e) => setPosterUrl(e.target.value)} />
            <input className={field} placeholder="Backdrop Image URL" value={backdropUrl} onChange={(e) => setBackdropUrl(e.target.value)} />
            <input className={field} placeholder="Trailer YouTube URL" value={trailerUrl} onChange={(e) => setTrailerUrl(e.target.value)} />
          </div>
        )}

        {tab === 'pricing' && (
          <div className="space-y-3 text-xs">
            <select className={field} value={pricingMovieId} onChange={(e) => setPricingMovieId(e.target.value)}>
              <option value="">{title || 'New Movie'}</option>
              {movies.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
            </select>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <label>Silver Weekday ₹<input type="number" className={field} value={silverWd} onChange={(e) => setSilverWd(e.target.value)} /></label>
              <label>Silver Weekend ₹<input type="number" className={field} value={silverWe} onChange={(e) => setSilverWe(e.target.value)} /></label>
              <label>Gold Weekday ₹<input type="number" className={field} value={goldWd} onChange={(e) => setGoldWd(e.target.value)} /></label>
              <label>Gold Weekend ₹<input type="number" className={field} value={goldWe} onChange={(e) => setGoldWe(e.target.value)} /></label>
              <label>Platinum Weekday ₹<input type="number" className={field} value={platinumWd} onChange={(e) => setPlatinumWd(e.target.value)} /></label>
              <label>Platinum Weekend ₹<input type="number" className={field} value={platinumWe} onChange={(e) => setPlatinumWe(e.target.value)} /></label>
              <label>VIP Weekday ₹<input type="number" className={field} value={vipWd} onChange={(e) => setVipWd(e.target.value)} /></label>
              <label>VIP Weekend ₹<input type="number" className={field} value={vipWe} onChange={(e) => setVipWe(e.target.value)} /></label>
            </div>
          </div>
        )}

        {tab === 'screens' && (
          <div className="space-y-2.5 max-h-60 overflow-y-auto text-xs">
            {screens.length === 0 ? (
              <p className="text-royal-ink-muted">No screens configured for this branch yet.</p>
            ) : screens.map((s) => {
              const cfg = assignedScreens[s.id] || { selected: false, showDate: schedDate, startTime: '18:30' };
              return (
                <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-royal-border p-2.5">
                  <label className="inline-flex items-center gap-2 font-bold">
                    <input
                      type="checkbox"
                      checked={cfg.selected}
                      onChange={(e) => setAssignedScreens({ ...assignedScreens, [s.id]: { ...cfg, selected: e.target.checked } })}
                    />
                    {s.name}
                  </label>
                  <div className="flex gap-2">
                    <input type="date" className="rounded border px-2 py-1" value={cfg.showDate} onChange={(e) => setAssignedScreens({ ...assignedScreens, [s.id]: { ...cfg, showDate: e.target.value } })} />
                    <input type="time" className="rounded border px-2 py-1" value={cfg.startTime} onChange={(e) => setAssignedScreens({ ...assignedScreens, [s.id]: { ...cfg, startTime: e.target.value } })} />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {tab === 'schedule' && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select className={field} value={schedScreenId} onChange={(e) => setSchedScreenId(e.target.value)}>
                {screens.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <input type="date" className={field} value={schedDate} onChange={(e) => setSchedDate(e.target.value)} />
              <input type="time" className={field} value={schedTime} onChange={(e) => setSchedTime(e.target.value)} />
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={async () => {
                if (!title.trim() || !schedScreenId) { setMsg('Movie title and screen are required.'); return; }
                const r = await royalFetch<{ ok?: boolean; error?: string }>('/api/client/schedules', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ movieId: movie?.id, movieTitle: title.trim(), screenId: schedScreenId, showDate: schedDate, showTime: schedTime, language })
                });
                setMsg(r.ok && r.json?.ok ? 'Show scheduled.' : (r.json?.error || 'Schedule conflict or error.'));
              }}
            >
              + Add Showtime
            </Button>
          </div>
        )}

        {tab === 'offers' && (
          <div className="space-y-3 text-xs">
            <div className="space-y-1.5 max-h-32 overflow-y-auto">
              {offers.map((o) => (
                <div key={o.id} className="flex items-center justify-between gap-2 rounded-xl border border-royal-border p-2 bg-royal-surface-2">
                  <div className="flex items-center gap-2">
                    {o.posterUrl && <img src={o.posterUrl} alt="" className="w-8 h-10 object-cover rounded" />}
                    <div>
                      <strong>{o.name}</strong> ({o.type === 'fixed_price' ? `Flat ₹${o.value}` : `${o.value}${o.type === 'percent' ? '%' : '₹'}`})
                      <div className="text-[11px] text-royal-ink-muted">{o.paused || o.active === false ? 'Disabled' : 'Active'} {o.code ? `· ${o.code}` : ''}</div>
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <button type="button" onClick={async () => {
                      const next = offers.map((x) => x.id === o.id ? { ...x, paused: !(x.paused || x.active === false), active: (x.paused || x.active === false) } : x);
                      await persistPricingAndOffers(movie?.id || pricingMovieId, next);
                      setOffers(next);
                    }} className="px-2 py-1 rounded border bg-white">{o.paused || o.active === false ? 'Enable' : 'Disable'}</button>
                    <button type="button" onClick={() => {
                      setEditOfferId(o.id);
                      setOfferForm({
                        name: o.name, description: o.description || '', posterUrl: o.posterUrl || '',
                        type: o.type, value: String(o.value), code: o.code || '',
                        scope: o.movieIds?.length ? 'movie' : 'all', startDate: o.startDate || '', endDate: o.endDate || '', minTickets: String(o.minTickets || 1)
                      });
                    }} className="px-2 py-1 rounded border bg-white">Edit</button>
                    <button type="button" onClick={async () => {
                      const next = offers.filter((x) => x.id !== o.id);
                      await persistPricingAndOffers(movie?.id || pricingMovieId, next);
                      setOffers(next);
                    }} className="px-2 py-1 rounded border bg-white text-red-600">Delete</button>
                  </div>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 border-t border-royal-border pt-2.5">
              <input className={field} placeholder="Offer Name *" value={offerForm.name} onChange={(e) => setOfferForm({ ...offerForm, name: e.target.value })} />
              <input className={field} placeholder="Description" value={offerForm.description} onChange={(e) => setOfferForm({ ...offerForm, description: e.target.value })} />
              <select className={field} value={offerForm.type} onChange={(e) => setOfferForm({ ...offerForm, type: e.target.value as 'percent' | 'fixed_amount' | 'fixed_price' | 'buy_x_get_y' })}>
                <option value="percent">Percentage (%)</option>
                <option value="fixed_amount">Fixed Discount (₹)</option>
                <option value="fixed_price">Fixed Ticket Price (₹)</option>
                <option value="buy_x_get_y">Buy X Get Y Free</option>
              </select>
              <input type="number" className={field} placeholder="Value (% or ₹)" value={offerForm.value} onChange={(e) => setOfferForm({ ...offerForm, value: e.target.value })} />
              <input className={field} placeholder="Promo Code (optional)" value={offerForm.code} onChange={(e) => setOfferForm({ ...offerForm, code: e.target.value })} />
              <select className={field} value={offerForm.scope} onChange={(e) => setOfferForm({ ...offerForm, scope: e.target.value as 'movie' | 'all' })}>
                <option value="movie">This Movie Only</option>
                <option value="all">All Cinema Movies</option>
              </select>
              <input type="date" className={field} value={offerForm.startDate} onChange={(e) => setOfferForm({ ...offerForm, startDate: e.target.value })} />
              <input type="date" className={field} value={offerForm.endDate} onChange={(e) => setOfferForm({ ...offerForm, endDate: e.target.value })} />
              <input className={field} placeholder="Offer Poster URL" value={offerForm.posterUrl} onChange={(e) => setOfferForm({ ...offerForm, posterUrl: e.target.value })} />
              <label className="flex items-center gap-2">Upload Poster <input type="file" accept="image/*" onChange={(e) => handleImageUpload(e.target.files?.[0], (url) => setOfferForm({ ...offerForm, posterUrl: url }))} /></label>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={() => void handleSaveOffer()}>
              {editOfferId ? 'Update Offer' : '+ Save Offer'}
            </Button>
          </div>
        )}

        {msg && <p className="text-xs font-semibold text-royal-orange">{msg}</p>}

        <div className="flex justify-end gap-2 pt-2 border-t border-royal-border">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" size="sm" disabled={saving}>{saving ? 'Saving...' : 'Save Movie'}</Button>
        </div>
      </form>
    </Modal>
  );
};
