#!/usr/bin/env node
/**
 * Dry-run by default MongoDB password rotation script for accounts affected by
 * previously exposed seeded/default credentials.
 *
 * Usage:
 *   node Backend/scripts/rotateExposedStaffPasswords.cjs           # Dry-run (no DB writes)
 *   node Backend/scripts/rotateExposedStaffPasswords.cjs --apply   # Apply scrypt password rotation + session invalidation
 *
 * Security rules:
 * - Never prints, logs, or stores plaintext passwords.
 * - Uses Backend/backend/services/passwordService.js (crypto.scrypt + 16-byte random salt).
 * - Must be paired with APP_SECRET_KEY rotation to invalidate all active JWTs/cookies.
 */

const crypto = require('node:crypto');
const mongoClient = require('../backend/database/mongoClient');
const { hashPassword } = require('../backend/services/passwordService');

const EXPOSED_USERNAMES = new Set([
  'admin',
  'manager',
  'ticketstaff',
  'foodstaff',
  'cashier',
  'food',
  'superadmin',
  'serviceprovider',
  'provider'
]);

const EXPOSED_EMAILS = new Set([
  'admin@royalcinema.in',
  'superadmin@royalcinema.in',
  'manager@royalcinema.in',
  'ticket@royalcinema.in',
  'food@royalcinema.in',
  'ticketstaff@royalcinema.in',
  'foodstaff@royalcinema.in'
]);

function isExposedAccount(doc) {
  if (!doc || typeof doc !== 'object') return false;
  const username = String(doc.username || doc.adminUsername || '').trim().toLowerCase();
  const email = String(doc.email || doc.adminEmail || '').trim().toLowerCase();
  if (EXPOSED_USERNAMES.has(username) || EXPOSED_EMAILS.has(email)) return true;
  if (email.endsWith('@royalcinema.in')) return true;
  return false;
}

function generateStrongSecretPassword() {
  // 24 random bytes -> 32-char URL-safe string; never logged or returned.
  return crypto.randomBytes(24).toString('base64url');
}

async function main() {
  const apply = process.argv.includes('--apply');
  if (!mongoClient.getMongoUri()) {
    console.error('[RotateStaff] MONGODB_URI is not configured.');
    process.exit(1);
  }

  const db = await mongoClient.getDatabase();
  const nowIso = new Date().toISOString();

  const usersCol = db.collection('users');
  const companiesCol = db.collection('companies');
  const saasStaffCol = db.collection('saas_staff');
  const sessionsCol = db.collection('sessions');

  const allUsers = await usersCol.find({}).toArray();
  const targetUsers = allUsers.filter(isExposedAccount);

  const allCompanies = await companiesCol.find({}).toArray();
  const targetCompanies = allCompanies.filter(isExposedAccount);

  const allSaasStaff = await saasStaffCol.find({}).toArray();
  const targetSaasStaff = allSaasStaff.filter(isExposedAccount);

  console.log(`[RotateStaff] Mode: ${apply ? 'APPLY (LIVE WRITE)' : 'DRY-RUN (READ-ONLY)'}`);
  console.log(`[RotateStaff] Matched users: ${targetUsers.length}`);
  console.log(`[RotateStaff] Matched company admins: ${targetCompanies.length}`);
  console.log(`[RotateStaff] Matched saas_staff: ${targetSaasStaff.length}`);

  for (const u of targetUsers) {
    console.log(`  - user id=${u.id || u._id} username=${u.username || '-'} email=${u.email || '-'} role=${u.role || '-'}`);
  }
  for (const c of targetCompanies) {
    console.log(`  - company id=${c.id || c._id} adminUsername=${c.adminUsername || '-'} adminEmail=${c.adminEmail || '-'}`);
  }
  for (const s of targetSaasStaff) {
    console.log(`  - saas_staff id=${s.id || s._id} username=${s.username || '-'} email=${s.email || '-'}`);
  }

  if (!apply) {
    console.log('[RotateStaff] Dry-run complete. Re-run with --apply only after explicit production approval.');
    await mongoClient.closeMongoClient();
    return;
  }

  let rotatedUsers = 0;
  const affectedUserIds = [];
  const affectedEmails = [];

  for (const u of targetUsers) {
    const { salt, hash } = await hashPassword(generateStrongSecretPassword());
    await usersCol.updateOne(
      { _id: u._id },
      { $set: { salt, hash, passwordRotatedAt: nowIso, forcePasswordReset: true } }
    );
    rotatedUsers += 1;
    if (u.id) affectedUserIds.push(u.id);
    if (u.email) affectedEmails.push(String(u.email).toLowerCase());
  }

  let rotatedCompanies = 0;
  for (const c of targetCompanies) {
    const { salt, hash } = await hashPassword(generateStrongSecretPassword());
    await companiesCol.updateOne(
      { _id: c._id },
      { $set: { adminSalt: salt, adminHash: hash, passwordRotatedAt: nowIso, forcePasswordReset: true } }
    );
    rotatedCompanies += 1;
    if (c.adminEmail) affectedEmails.push(String(c.adminEmail).toLowerCase());
  }

  let rotatedSaasStaff = 0;
  for (const s of targetSaasStaff) {
    const { salt, hash } = await hashPassword(generateStrongSecretPassword());
    await saasStaffCol.updateOne(
      { _id: s._id },
      { $set: { salt, hash, passwordRotatedAt: nowIso, forcePasswordReset: true } }
    );
    rotatedSaasStaff += 1;
    if (s.id) affectedUserIds.push(s.id);
    if (s.email) affectedEmails.push(String(s.email).toLowerCase());
  }

  let deletedSessions = 0;
  if (affectedUserIds.length || affectedEmails.length) {
    const sessionRes = await sessionsCol.deleteMany({
      $or: [
        ...(affectedUserIds.length ? [{ userId: { $in: affectedUserIds } }] : []),
        ...(affectedEmails.length ? [{ email: { $in: affectedEmails } }] : [])
      ]
    });
    deletedSessions = Number(sessionRes?.deletedCount || 0);
  }

  console.log(`[RotateStaff] Applied rotation: users=${rotatedUsers}, companies=${rotatedCompanies}, saas_staff=${rotatedSaasStaff}, invalidatedSessions=${deletedSessions}`);
  console.log('[RotateStaff] Plaintext passwords were NOT logged. Rotate APP_SECRET_KEY in Vercel to invalidate all active JWTs/cookies.');
  await mongoClient.closeMongoClient();
}

main().catch(async (err) => {
  console.error('[RotateStaff] Error:', err?.message || err);
  try { await mongoClient.closeMongoClient(); } catch {}
  process.exit(1);
});
