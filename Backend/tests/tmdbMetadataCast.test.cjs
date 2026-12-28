const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-tmdb-test-'));
process.env.RC_DATA_DIR = isolatedDir;
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/royalcinema_test_tmdb';
process.env.MONGODB_DB_NAME = `royalcinema_test_tmdb_${process.pid}`;
process.env.APP_SECRET_KEY = 'test-secret-tmdb-workflow';
process.env.QR_PICKUP_SECRET = 'test-qr-tmdb-workflow';

const db = require('../backend/database/db');
const tmdbService = require('../backend/services/tmdbService');
const moviesScheduleService = require('../backend/services/moviesScheduleService');

test('TMDB search, details, error handling, director/cast persistence & tenant isolation', async (t) => {
  const prevKey = process.env.TMDB_API_KEY;
  const prevToken = process.env.TMDB_READ_ACCESS_TOKEN;
  t.after(() => {
    process.env.TMDB_API_KEY = prevKey || '';
    process.env.TMDB_READ_ACCESS_TOKEN = prevToken || '';
    try { fs.rmSync(isolatedDir, { recursive: true, force: true }); } catch (_) {}
  });

  // 1. Missing credentials returns clean 503
  delete process.env.TMDB_API_KEY;
  delete process.env.TMDB_READ_ACCESS_TOKEN;
  const noCreds = await tmdbService.searchMovies('King');
  assert.equal(noCreds.ok, false);
  assert.equal(noCreds.statusCode, 503);

  // 2. Search multiple matching results
  process.env.TMDB_READ_ACCESS_TOKEN = 'test-tmdb-bearer-token';
  const mockSearchFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      results: [
        { id: 101, title: 'King', original_title: 'King', release_date: '2026-12-24', original_language: 'hi', overview: 'Action drama', poster_path: '/king_p.jpg', backdrop_path: '/king_b.jpg' },
        { id: 202, title: 'King', original_title: 'The King', release_date: '2019-10-11', original_language: 'en', overview: 'Historical', poster_path: null, backdrop_path: null }
      ]
    })
  });
  const searchOut = await tmdbService.searchMovies('King', mockSearchFetch);
  assert.equal(searchOut.ok, true);
  assert.equal(searchOut.results.length, 2);
  assert.equal(searchOut.results[0].tmdbId, 101);
  assert.equal(searchOut.results[0].language, 'Hindi');

  // 3. Details fetch extracts director, directorImage, deduplicated cast, trailer, fallback missing photo
  const mockDetailsFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      id: 101,
      title: 'King',
      original_title: 'King',
      release_date: '2026-12-24',
      runtime: 165,
      original_language: 'hi',
      genres: [{ name: 'Action' }, { name: 'Drama' }],
      overview: 'High-octane thriller.',
      poster_path: '/king_p.jpg',
      backdrop_path: '/king_b.jpg',
      videos: { results: [{ site: 'YouTube', type: 'Trailer', official: true, key: 'qKGCxBLO3FU' }] },
      credits: {
        crew: [{ job: 'Director', name: 'Siddharth Anand', profile_path: '/sid.jpg' }],
        cast: [
          { name: 'Shah Rukh Khan', character: 'King', profile_path: '/srk.jpg' },
          { name: 'Shah Rukh Khan', character: 'Duplicate', profile_path: '/srk.jpg' },
          { name: 'Suhana Khan', character: 'Aria', profile_path: null }
        ]
      }
    })
  });
  const detailsOut = await tmdbService.getMovieDetails(101, mockDetailsFetch);
  assert.equal(detailsOut.ok, true);
  assert.equal(detailsOut.movie.director, 'Siddharth Anand');
  assert.match(detailsOut.movie.directorImage, /\/sid\.jpg$/);
  assert.equal(detailsOut.movie.castMembers.length, 2);
  assert.equal(detailsOut.movie.castMembers[1].profileUrl, '');
  assert.equal(detailsOut.movie.trailerUrl, 'https://www.youtube.com/watch?v=qKGCxBLO3FU');

  // 4. Network/API failure handled gracefully
  const failOut = await tmdbService.searchMovies('King', async () => { throw new Error('TMDB timeout'); });
  assert.equal(failOut.ok, false);
  assert.equal(failOut.statusCode, 502);

  // 5. Persist directorImage & castMembers in Mongo/DB + public movies + tenant isolation
  await db.initStorage();
  const tenantA = 'cmp-tmdb-a-' + Date.now();
  const tenantB = 'cmp-tmdb-b-' + Date.now();
  const saved = await moviesScheduleService.saveMovie({
    companyId: tenantA,
    body: {
      title: 'King',
      distributorName: 'August Private Limited',
      tmdbId: 101,
      director: 'Siddharth Anand',
      directorImage: 'https://image.tmdb.org/t/p/w300/sid.jpg',
      castMembers: [
        { name: 'Shah Rukh Khan', character: 'King', profileUrl: 'https://image.tmdb.org/t/p/w300/srk.jpg' },
        { name: 'Shah Rukh Khan', character: 'Dup', profileUrl: '' },
        { name: 'Suhana Khan', character: 'Aria', profileUrl: '' }
      ]
    },
    actor: { name: 'Manager A', role: 'MANAGER', companyId: tenantA }
  });
  assert.equal(saved.ok, true);
  assert.equal(saved.movie.director, 'Siddharth Anand');
  assert.equal(saved.movie.castMembers.length, 2);

  const pubA = moviesScheduleService.getPublicMovies({ companyId: tenantA, strictTenant: true });
  assert.equal(pubA.movies.length, 1);
  assert.equal(pubA.movies[0].director, 'Siddharth Anand');
  assert.equal(pubA.movies[0].castMembers.length, 2);

  const pubB = moviesScheduleService.getPublicMovies({ companyId: tenantB, strictTenant: true });
  assert.equal(pubB.movies.length, 0);
});
