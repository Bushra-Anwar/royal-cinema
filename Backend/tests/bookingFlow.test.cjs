const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../backend/database/db');
const movies = require('../backend/services/moviesScheduleService');

test('booking confirmation saves once, rejects occupied seats and separates show dates', async () => {
  const saved = [];
  const original = {
    getBookings: db.getBookings, getEBills: db.getEBills, saveEBills: db.saveEBills,
    readJson: db.readJson, writeJson: db.writeJson, flushWrites: db.flushWrites,
    insertBooking: db.async.insertBooking, isMovieArchived: movies.isMovieArchived
  };
  try {
    db.getBookings = () => saved;
    db.getEBills = () => [];
    db.saveEBills = () => true;
    db.readJson = () => [];
    db.writeJson = () => true;
    db.flushWrites = async () => {};
    db.async.insertBooking = async booking => { saved.push(booking); };
    movies.isMovieArchived = () => false;
    const { confirmBooking } = require('../backend/services/bookingService');
    const booking = { movieTitle: 'Test film', showId: 'branch|screen|film|2026-12-18|15:00',
      seats: ['A12', 'A13'], bookingReference: 'test-1', totalAmount: 100 };
    assert.equal((await confirmBooking(booking)).ok, true);
    const retry = await confirmBooking(booking);
    assert.equal(retry.ok, true);
    assert.equal(retry.booking.id, saved[0].id);
    assert.equal(saved.length, 1);
    assert.equal((await confirmBooking({ ...booking, seats: ['B1'] })).statusCode, 409);
    const conflict = await confirmBooking({ ...booking, bookingReference: 'test-2' });
    assert.equal(conflict.statusCode, 409);
    assert.deepEqual(conflict.conflictingSeats, ['A12', 'A13']);
    assert.equal((await confirmBooking({ ...booking, showId: 'branch|screen|film|2026-12-19|15:00', bookingReference: 'test-3' })).ok, true);
    assert.equal(saved.length, 2);
    db.async.insertBooking = async () => { throw Error('test write failure'); };
    const failure = await confirmBooking({ ...booking, seats: ['B1'], bookingReference: 'test-4' });
    assert.equal(failure.ok, false);
    assert.equal(saved.length, 2);
  } finally {
    const { insertBooking, isMovieArchived, ...methods } = original;
    Object.assign(db, methods);
    db.async.insertBooking = insertBooking;
    movies.isMovieArchived = isMovieArchived;
  }
});
