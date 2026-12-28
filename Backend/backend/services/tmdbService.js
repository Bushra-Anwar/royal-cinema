const env = require('../config/env');

const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMG_POSTER = 'https://image.tmdb.org/t/p/w500';
const TMDB_IMG_BACKDROP = 'https://image.tmdb.org/t/p/w1280';
const TMDB_IMG_PROFILE = 'https://image.tmdb.org/t/p/w300';

const LANG_MAP = {
  hi: 'Hindi',
  en: 'English',
  ta: 'Tamil',
  te: 'Telugu',
  ml: 'Malayalam',
  kn: 'Kannada',
  gu: 'Gujarati',
  mr: 'Marathi',
  pa: 'Punjabi',
  bn: 'Bengali',
  ja: 'Japanese',
  ko: 'Korean',
  fr: 'French',
  es: 'Spanish'
};

function getTmdbAuth() {
  const token = String(process.env.TMDB_READ_ACCESS_TOKEN || env.TMDB_READ_ACCESS_TOKEN || '').trim();
  const apiKey = String(process.env.TMDB_API_KEY || env.TMDB_API_KEY || '').trim();
  return { token, apiKey, configured: Boolean(token || apiKey) };
}

async function tmdbRequest(pathname, params = {}, fetchImpl = globalThis.fetch) {
  const { token, apiKey, configured } = getTmdbAuth();
  if (!configured) {
    return {
      ok: false,
      statusCode: 503,
      error: 'TMDB API credentials are not configured. Set TMDB_API_KEY or TMDB_READ_ACCESS_TOKEN in server environment variables.'
    };
  }
  if (typeof fetchImpl !== 'function') {
    return { ok: false, statusCode: 500, error: 'Fetch API unavailable in this runtime.' };
  }
  const url = new URL(TMDB_BASE + pathname);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }
  const headers = { Accept: 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  } else {
    url.searchParams.set('api_key', apiKey);
  }
  try {
    const res = await fetchImpl(url.toString(), { headers });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      return {
        ok: false,
        statusCode: res.status || 502,
        error: data?.status_message || `TMDB API returned HTTP ${res.status || 502}`
      };
    }
    return { ok: true, data };
  } catch (err) {
    return {
      ok: false,
      statusCode: 502,
      error: `Unable to reach TMDB API: ${err?.message || 'Network error'}`
    };
  }
}

async function searchMovies(query, fetchImpl = globalThis.fetch) {
  const q = String(query || '').trim();
  if (!q) {
    return { ok: false, statusCode: 400, error: 'Enter a movie name to search TMDB.' };
  }
  const resp = await tmdbRequest('/search/movie', { query: q, include_adult: 'false', language: 'en-US', page: 1 }, fetchImpl);
  if (!resp.ok) return resp;
  const results = (Array.isArray(resp.data?.results) ? resp.data.results : []).slice(0, 10).map((m) => ({
    tmdbId: m.id,
    title: m.title || m.original_title || '',
    originalTitle: m.original_title || m.title || '',
    releaseDate: m.release_date || '',
    language: LANG_MAP[m.original_language] || String(m.original_language || 'Hindi').toUpperCase(),
    overview: m.overview || '',
    posterUrl: m.poster_path ? `${TMDB_IMG_POSTER}${m.poster_path}` : '',
    backdropUrl: m.backdrop_path ? `${TMDB_IMG_BACKDROP}${m.backdrop_path}` : ''
  }));
  return { ok: true, results };
}

async function getMovieDetails(tmdbId, fetchImpl = globalThis.fetch) {
  const idNum = Number(tmdbId);
  if (!Number.isInteger(idNum) || idNum <= 0) {
    return { ok: false, statusCode: 400, error: 'A valid numeric tmdbId is required.' };
  }
  const resp = await tmdbRequest(`/movie/${idNum}`, { append_to_response: 'credits,videos', language: 'en-US' }, fetchImpl);
  if (!resp.ok) return resp;
  const m = resp.data || {};
  const crew = Array.isArray(m.credits?.crew) ? m.credits.crew : [];
  const rawCast = Array.isArray(m.credits?.cast) ? m.credits.cast : [];
  const videos = Array.isArray(m.videos?.results) ? m.videos.results : [];

  const directorObj = crew.find((c) => String(c.job || '').toLowerCase() === 'director') || null;
  const trailerObj =
    videos.find((v) => v.site === 'YouTube' && v.type === 'Trailer' && v.official) ||
    videos.find((v) => v.site === 'YouTube' && v.type === 'Trailer') ||
    videos.find((v) => v.site === 'YouTube') ||
    null;

  const seenCast = new Set();
  const castMembers = [];
  for (const c of rawCast) {
    const name = String(c.name || '').trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seenCast.has(key)) continue;
    seenCast.add(key);
    castMembers.push({
      name,
      character: String(c.character || '').trim(),
      profileUrl: c.profile_path ? `${TMDB_IMG_PROFILE}${c.profile_path}` : ''
    });
    if (castMembers.length >= 12) break;
  }

  const genres = Array.isArray(m.genres) ? m.genres.map((g) => g.name).filter(Boolean) : [];
  return {
    ok: true,
    movie: {
      tmdbId: m.id,
      title: m.title || m.original_title || '',
      originalTitle: m.original_title || m.title || '',
      releaseDate: m.release_date || '',
      durationMinutes: Number(m.runtime || 0) >= 30 ? Number(m.runtime) : 140,
      genre: genres[0] || 'Drama',
      language: LANG_MAP[m.original_language] || String(m.original_language || 'Hindi').toUpperCase(),
      synopsis: m.overview || '',
      posterUrl: m.poster_path ? `${TMDB_IMG_POSTER}${m.poster_path}` : '',
      backdropUrl: m.backdrop_path ? `${TMDB_IMG_BACKDROP}${m.backdrop_path}` : '',
      trailerUrl: trailerObj?.key ? `https://www.youtube.com/watch?v=${trailerObj.key}` : '',
      director: directorObj?.name ? String(directorObj.name).trim() : '',
      directorImage: directorObj?.profile_path ? `${TMDB_IMG_PROFILE}${directorObj.profile_path}` : '',
      castMembers,
      cast: castMembers.map((c) => c.name).join(', '),
      attribution: 'Movie metadata & images powered by TMDB (themoviedb.org)'
    }
  };
}

module.exports = {
  getTmdbAuth,
  searchMovies,
  getMovieDetails
};
