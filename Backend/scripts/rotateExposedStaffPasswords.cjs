#!/usr/bin/env node
/**
 * Safe, allowlist-gated MongoDB password rotation script for accounts verified
 * against operator-supplied exposed candidate passwords (in memory only) or
 * exact known seeded account IDs.
 *
 * Usage:
 *   # Strictly read-only audit (checks KNOWN_SEEDED_ACCOUNT_IDS + optional hidden-input candidates):
 *   node Backend/scripts/rotateExposedStaffPasswords.cjs --prompt-candidates
 *   node Backend/scripts/rotateExposedStaffPasswords.cjs
 *
 *   # Allowlist-gated rotation (writes ONLY to explicitly approved account IDs):
 *   node Backend/scripts/rotateExposedStaffPasswords.cjs --apply --allowlist=id1,id2 --prompt-candidates
 *
 * Security rules:
 * - ZERO plaintext passwords embedded in source code or Git.
 * - NEVER matches generic usernames (e.g. "admin", "manager", "cashier") or blanket domain suffixes.
 * - NEVER prints, logs, or commits plaintext passwords, salts, or hashes.
 * - Uses Backend/backend/services/passwordService.js (crypto.scrypt + 16-byte random salt).
 */

const fs = require('node:fs');
const crypto = require('node:crypto');
const readline = require('node:readline');
const mongoClient = require('../backend/database/mongoClient');
const { hashPassword, verifyPassword } = require('../backend/services/passwordService');

const KNOWN_SEEDED_ACCOUNT_IDS = new Set([
  'cmp-royal-demo',
  'usr-demo-manager',
  'usr-demo-ticket',
  'usr-demo-food',
  'usr-demo-customer'
]);

function readHiddenLine(promptText) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl.stdoutMuted = true;
    rl._writeToOutput = function _writeToOutput(str) {
      if (!rl.stdoutMuted) process.stdout.write(str);
    };
    process.stdout.write(promptText);
    rl.question('', (ans) => {
      rl.close();
      process.stdout.write('\n');
      resolve(String(ans || ''));
    });
  });
}

async function loadOperatorCandidates(argv = process.argv) {
  const candidates = [];
  if (process.env.RC_EXPOSED_CANDIDATES) {
    for (const part of String(process.env.RC_EXPOSED_CANDIDATES).split(/[\r\n,]+/)) {
      const clean = part.trim();
      if (clean) candidates.push(clean);
    }
    delete process.env.RC_EXPOSED_CANDIDATES;
  }
  if (argv.includes('--prompt-candidates')) {
    console.log('[RotateStaff] Enter previously exposed candidate passwords one per line (hidden input). Submit an empty line to finish:');
    while (true) {
      const val = (await readHiddenLine('  candidate> ')).trim();
      if (!val) break;
      candidates.push(val);
    }
  }
  return candidates;
}

async function checkExposedCredential(doc, saltField, hashField, exposedCandidates = []) {
  if (!Array.isArray(exposedCandidates) || exposedCandidates.length === 0) return false;
  const salt = String(doc?.[saltField] || '').trim();
  const hash = String(doc?.[hashField] || '').trim();
  if (!salt || !hash) return false;
  for (const candidate of exposedCandidates) {
    if (candidate && await verifyPassword(candidate, salt, hash)) {
      return true;
    }
  }
  return false;
}

async function classifyAccount(doc, collectionType, exposedCandidates = []) {
  if (!doc || typeof doc !== 'object') return null;
  const accountId = String(doc.id || doc._id || '').trim();
  if (!accountId) return null;

  const isCompany = collectionType === 'company_admin';
  const saltField = isCompany ? 'adminSalt' : 'salt';
  const hashField = isCompany ? 'adminHash' : 'hash';

  const matchedExposedPw = await checkExposedCredential(doc, saltField, hashField, exposedCandidates);
  const matchedSeedId = KNOWN_SEEDED_ACCOUNT_IDS.has(accountId);

  if (!matchedExposedPw && !matchedSeedId) {
    return null;
  }

  const reasons = [];
  if (matchedExposedPw) reasons.push('EXPOSED_CREDENTIAL_MATCH');
  if (matchedSeedId) reasons.push('KNOWN_SEEDED_ACCOUNT_ID');

  const email = String(isCompany ? (doc.adminEmail || '') : (doc.email || '')).trim();
  return {
    accountId,
    collectionType,
    role: isCompany ? 'COMPANY_ADMIN' : String(doc.role || 'STAFF').toUpperCase(),
    companyId: isCompany ? accountId : (doc.companyId || null),
    hasRegisteredEmail: Boolean(email && email.includes('@')),
    reason: reasons.join('+')
  };
}

function parseAllowlistArgs(argv = process.argv) {
  const ids = new Set();
  for (const arg of argv) {
    if (arg.startsWith('--allowlist=')) {
      const raw = arg.slice('--allowlist='.length);
      for (const part of raw.split(',')) {
        const clean = part.trim();
        if (clean) ids.add(clean);
      }
    } else if (arg.startsWith('--allowlist-file=')) {
      const filePath = arg.slice('--allowlist-file='.length).trim();
      if (filePath && fs.existsSync(filePath)) {
        const content = fs.readFileSync(filePath, 'utf8');
        for (const part of content.split(/[\r\n,]+/)) {
          const clean = part.trim();
          if (clean && !clean.startsWith('#')) ids.add(clean);
        }
      }
    }
  }
  return ids;
}

function generateStrongSecretPassword() {
  return crypto.randomBytes(24).toString('base64url');
}

async function auditCompromisedAccounts({ users = [], companies = [], saasStaff = [], exposedCandidates = [] }) {
  const findings = [];
  for (const u of users) {
    const item = await classifyAccount(u, 'staff', exposedCandidates);
    if (item) findings.push(item);
  }
  for (const c of companies) {
    const item = await classifyAccount(c, 'company_admin', exposedCandidates);
    if (item) findings.push(item);
  }
  for (const s of saasStaff) {
    const item = await classifyAccount(s, 'saas_staff', exposedCandidates);
    if (item) findings.push(item);
  }
  return findings;
}

async function applyApprovedRotation({ db, findings, allowlistIds }) {
  if (!allowlistIds || allowlistIds.size === 0) {
    throw new Error('Refusing rotation: explicit non-empty allowlist of approved account IDs is required.');
  }

  const approved = findings.filter((f) => allowlistIds.has(f.accountId));
  const rejected = findings.filter((f) => !allowlistIds.has(f.accountId));

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const usersCol = db.collection('users');
  const companiesCol = db.collection('companies');
  const saasStaffCol = db.collection('saas_staff');
  const sessionsCol = db.collection('sessions');

  let rotatedCount = 0;
  const rotatedIds = [];

  for (const item of approved) {
    const { salt, hash } = await hashPassword(generateStrongSecretPassword());
    if (item.collectionType === 'company_admin') {
      await companiesCol.updateOne(
        { $or: [{ id: item.accountId }, { _id: item.accountId }] },
        {
          $set: {
            adminSalt: salt,
            adminHash: hash,
            passwordRotatedAt: nowIso,
            passwordInvalidatedBeforeMs: nowMs,
            forcePasswordReset: true
          },
          $unset: { plainPassword: '' }
        }
      );
    } else if (item.collectionType === 'saas_staff') {
      await saasStaffCol.updateOne(
        { $or: [{ id: item.accountId }, { _id: item.accountId }] },
        {
          $set: {
            salt,
            hash,
            passwordRotatedAt: nowIso,
            passwordInvalidatedBeforeMs: nowMs,
            forcePasswordReset: true
          },
          $unset: { plainPassword: '' }
        }
      );
    } else {
      await usersCol.updateOne(
        { $or: [{ id: item.accountId }, { _id: item.accountId }] },
        {
          $set: {
            salt,
            hash,
            passwordRotatedAt: nowIso,
            passwordInvalidatedBeforeMs: nowMs,
            forcePasswordReset: true
          },
          $unset: { plainPassword: '' }
        }
      );
    }
    rotatedCount += 1;
    rotatedIds.push(item.accountId);
  }

  let deletedSessions = 0;
  if (rotatedIds.length > 0) {
    const sessRes = await sessionsCol.deleteMany({ userId: { $in: rotatedIds } });
    deletedSessions = Number(sessRes?.deletedCount || 0);
  }

  return { rotatedCount, skippedUnapproved: rejected.length, deletedSessions, rotatedIds };
}

async function main() {
  const apply = process.argv.includes('--apply');
  const allowlistIds = parseAllowlistArgs(process.argv);

  if (apply && allowlistIds.size === 0) {
    console.error('[RotateStaff] Refusing --apply without explicit --allowlist=<id1,id2> or --allowlist-file=<path>.');
    process.exit(1);
  }

  if (!mongoClient.getMongoUri()) {
    console.error('[RotateStaff] MONGODB_URI is not configured.');
    process.exit(1);
  }

  const exposedCandidates = await loadOperatorCandidates(process.argv);
  const db = await mongoClient.getDatabase();
  const [users, companies, saasStaff] = await Promise.all([
    db.collection('users').find({}).toArray(),
    db.collection('companies').find({}).toArray(),
    db.collection('saas_staff').find({}).toArray()
  ]);

  const findings = await auditCompromisedAccounts({ users, companies, saasStaff, exposedCandidates });
  exposedCandidates.fill('');

  const byRole = {};
  let withoutEmail = 0;
  for (const f of findings) {
    byRole[f.role] = (byRole[f.role] || 0) + 1;
    if (!f.hasRegisteredEmail) withoutEmail += 1;
  }

  console.log(`[RotateStaff] Mode: ${apply ? 'APPLY (ALLOWLIST-GATED WRITE)' : 'READ-ONLY AUDIT (ZERO WRITES)'}`);
  console.log(`[RotateStaff] Scanned: users=${users.length}, companies=${companies.length}, saas_staff=${saasStaff.length}`);
  console.log(`[RotateStaff] Matched compromised/seeded accounts: ${findings.length}`);
  console.log(`[RotateStaff] Counts by role: ${JSON.stringify(byRole)}`);
  console.log(`[RotateStaff] Accounts without registered email (requiring admin recovery): ${withoutEmail}`);
  for (const f of findings) {
    console.log(`  - accountId=${f.accountId} role=${f.role} companyId=${f.companyId || '-'} hasEmail=${f.hasRegisteredEmail} reason=${f.reason}`);
  }

  if (!apply) {
    console.log('[RotateStaff] Read-only audit complete. Zero writes performed.');
    await mongoClient.closeMongoClient();
    return;
  }

  const result = await applyApprovedRotation({ db, findings, allowlistIds });
  console.log(`[RotateStaff] Applied rotation: rotated=${result.rotatedCount}, skippedUnapproved=${result.skippedUnapproved}, invalidatedSessions=${result.deletedSessions}`);
  console.log('[RotateStaff] Plaintext passwords were NOT logged. Rotate APP_SECRET_KEY in Vercel to invalidate all JWTs/cookies.');
  await mongoClient.closeMongoClient();
}

if (require.main === module) {
  main().catch(async (err) => {
    console.error('[RotateStaff] Error:', err?.message || err);
    try { await mongoClient.closeMongoClient(); } catch {}
    process.exit(1);
  });
}

module.exports = {
  KNOWN_SEEDED_ACCOUNT_IDS,
  parseAllowlistArgs,
  auditCompromisedAccounts,
  applyApprovedRotation
};
