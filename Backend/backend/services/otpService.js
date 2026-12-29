const crypto = require('node:crypto');
const db = require('../database/db');
const { hashPassword } = require('./passwordService');
const emailService = require('./emailService');

const OTP_EXPIRY_MS = 5 * 60 * 1000; // 5 minutes
const RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
const RATE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_SENDS_PER_WINDOW = 5;
const MAX_VERIFY_ATTEMPTS = 5;

const ipSendRateMap = new Map();

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function normalizePurpose(purpose) {
  const p = String(purpose || 'email_verification').trim().toLowerCase();
  if (['email_verification', 'login', 'password_reset', 'registration'].includes(p)) return p;
  return 'email_verification';
}

function generateSixDigitOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function scryptHashOtp(otp, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(String(otp), String(salt), 64, (err, derived) => {
      if (err) reject(err);
      else resolve(derived.toString('hex'));
    });
  });
}

async function verifyOtpHash(otp, salt, expectedHash) {
  try {
    const candidate = Buffer.from(await scryptHashOtp(otp, salt), 'hex');
    const expected = Buffer.from(String(expectedHash || ''), 'hex');
    return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

function checkIpRateLimit(clientIp) {
  const ip = String(clientIp || 'unknown');
  const now = Date.now();
  const timestamps = (ipSendRateMap.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (timestamps.length >= MAX_SENDS_PER_WINDOW * 2) {
    return { allowed: false, retryAfterSeconds: Math.ceil((RATE_WINDOW_MS - (now - timestamps[0])) / 1000) };
  }
  timestamps.push(now);
  ipSendRateMap.set(ip, timestamps);
  return { allowed: true };
}

function pruneStaleOtps(list) {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  return (list || []).filter((r) => r && (r.createdAtMs || 0) > cutoff);
}

async function sendEmailOtp({ email, name = 'Guest', purpose = 'email_verification', clientIp = 'unknown', skipSend = false }) {
  const normEmail = normalizeEmail(email);
  if (!emailService.isValidEmail(normEmail)) {
    return { ok: false, statusCode: 400, error: 'Please enter a valid email address.' };
  }

  const ipCheck = checkIpRateLimit(clientIp);
  if (!ipCheck.allowed) {
    return {
      ok: false,
      statusCode: 429,
      retryAfterSeconds: ipCheck.retryAfterSeconds,
      error: `Too many OTP requests. Please try again in ${ipCheck.retryAfterSeconds}s.`
    };
  }

  const normPurpose = normalizePurpose(purpose);
  const now = Date.now();
  const otps = pruneStaleOtps(db.getEmailOtps());

  // 1. Check 60s resend cooldown for this email + purpose
  const activeRecords = otps
    .filter((r) => r.email === normEmail && r.purpose === normPurpose && !r.consumed)
    .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));

  const latest = activeRecords[0];
  if (latest && latest.lastSentAtMs && now - latest.lastSentAtMs < RESEND_COOLDOWN_MS) {
    const waitSec = Math.ceil((RESEND_COOLDOWN_MS - (now - latest.lastSentAtMs)) / 1000);
    return {
      ok: false,
      statusCode: 429,
      retryAfterSeconds: waitSec,
      error: `Please wait ${waitSec} seconds before requesting another OTP.`
    };
  }

  // 2. Per-email 15-minute rate limit
  const recentForEmail = otps.filter((r) => r.email === normEmail && now - (r.createdAtMs || 0) < RATE_WINDOW_MS);
  if (recentForEmail.length >= MAX_SENDS_PER_WINDOW) {
    return {
      ok: false,
      statusCode: 429,
      retryAfterSeconds: 60,
      error: 'Maximum OTP send limit reached for this email. Please try again later.'
    };
  }

  // 3. Generate & hash 6-digit OTP (never store plaintext OTP)
  const otp = generateSixDigitOtp();
  const otpSalt = crypto.randomBytes(16).toString('hex');
  const otpHash = await scryptHashOtp(otp, otpSalt);

  // Invalidate previous unconsumed OTPs for same email & purpose
  for (const r of otps) {
    if (r.email === normEmail && r.purpose === normPurpose && !r.consumed) {
      r.consumed = true;
      r.invalidatedAt = new Date(now).toISOString();
    }
  }

  const record = {
    id: 'otp_' + crypto.randomBytes(8).toString('hex'),
    email: normEmail,
    purpose: normPurpose,
    otpSalt,
    otpHash,
    attempts: 0,
    maxAttempts: MAX_VERIFY_ATTEMPTS,
    consumed: false,
    verified: false,
    createdAtMs: now,
    lastSentAtMs: now,
    expiresAtMs: now + OTP_EXPIRY_MS,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + OTP_EXPIRY_MS).toISOString()
  };

  if (!skipSend) {
    const mailRes = await emailService.sendOtpEmail({
      to: normEmail,
      otp,
      name,
      purpose: normPurpose,
      expiresMinutes: 5
    });
    if (!mailRes.ok) {
      return {
        ok: false,
        statusCode: mailRes.statusCode || 502,
        error: mailRes.error || 'Could not send OTP email.'
      };
    }
  }

  otps.unshift(record);
  db.saveEmailOtps(otps);

  return {
    ok: true,
    message: `A 6-digit verification code has been sent to ${normEmail}.`,
    expiresInSeconds: Math.floor(OTP_EXPIRY_MS / 1000),
    resendCooldownSeconds: Math.floor(RESEND_COOLDOWN_MS / 1000)
  };
}

function markUserEmailVerified(normEmail) {
  const nowIso = new Date().toISOString();
  let updatedUser = null;

  const users = db.getUsers();
  let usersChanged = false;
  for (const u of users) {
    if (String(u.email || '').trim().toLowerCase() === normEmail) {
      u.emailVerified = true;
      u.emailVerifiedAt = nowIso;
      usersChanged = true;
      updatedUser = u;
    }
  }
  if (usersChanged) {
    db.saveUsers(users);
  }

  const companies = db.getCompanies();
  let cmpChanged = false;
  for (const c of companies) {
    if (String(c.adminEmail || '').trim().toLowerCase() === normEmail) {
      c.emailVerified = true;
      c.emailVerifiedAt = nowIso;
      cmpChanged = true;
    }
  }
  if (cmpChanged) {
    db.saveCompanies(companies);
  }

  return updatedUser;
}

async function verifyEmailOtp({ email, otp, purpose = 'email_verification' }) {
  const normEmail = normalizeEmail(email);
  const code = String(otp || '').trim();
  const normPurpose = normalizePurpose(purpose);

  if (!emailService.isValidEmail(normEmail)) {
    return { ok: false, statusCode: 400, error: 'Valid email address is required.' };
  }
  if (!/^\d{6}$/.test(code)) {
    return { ok: false, statusCode: 400, error: 'Please enter a valid 6-digit OTP.' };
  }

  const otps = db.getEmailOtps();
  const record = otps
    .filter((r) => r.email === normEmail && r.purpose === normPurpose && !r.consumed)
    .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))[0];

  if (!record) {
    return { ok: false, statusCode: 400, error: 'No active OTP found. Please request a new verification code.' };
  }

  const now = Date.now();
  if (now > Number(record.expiresAtMs || 0)) {
    record.consumed = true;
    record.expiredAt = new Date(now).toISOString();
    db.saveEmailOtps(otps);
    return { ok: false, statusCode: 400, error: 'OTP has expired. Please request a new 6-digit code.' };
  }

  if ((record.attempts || 0) >= (record.maxAttempts || MAX_VERIFY_ATTEMPTS)) {
    record.consumed = true;
    db.saveEmailOtps(otps);
    return { ok: false, statusCode: 429, error: 'Too many invalid OTP attempts. Please request a new code.' };
  }

  const valid = await verifyOtpHash(code, record.otpSalt, record.otpHash);
  if (!valid) {
    record.attempts = (record.attempts || 0) + 1;
    if (record.attempts >= (record.maxAttempts || MAX_VERIFY_ATTEMPTS)) {
      record.consumed = true;
    }
    db.saveEmailOtps(otps);
    return { ok: false, statusCode: 400, error: 'Invalid OTP code. Please check your email and try again.' };
  }

  record.consumed = true;
  record.verified = true;
  record.verifiedAt = new Date(now).toISOString();
  db.saveEmailOtps(otps);

  const verifiedUser = markUserEmailVerified(normEmail);

  return {
    ok: true,
    emailVerified: true,
    email: normEmail,
    message: 'Email verified successfully.',
    user: verifiedUser ? sanitizeUser(verifiedUser) : null
  };
}

function sanitizeUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    companyId: u.companyId || null,
    name: u.name,
    username: u.username,
    email: u.email,
    role: u.role || u.station || 'CUSTOMER',
    station: u.station || null,
    emailVerified: Boolean(u.emailVerified),
    emailVerifiedAt: u.emailVerifiedAt || null,
    status: u.status || 'active',
    createdAt: u.createdAt
  };
}

async function registerUser({ name, email, password, role = 'CUSTOMER', accountType = 'customer', phone = '', otp = '', sendVerificationEmail = true, clientIp = 'unknown' }) {
  const cleanName = String(name || '').trim();
  const normEmail = normalizeEmail(email);
  const rawPass = String(password || '');

  if (!cleanName || cleanName.length < 2) {
    return { ok: false, success: false, statusCode: 400, error: 'Full name is required.' };
  }
  if (!emailService.isValidEmail(normEmail)) {
    return { ok: false, success: false, statusCode: 400, error: 'Please enter a valid email address.' };
  }
  if (rawPass.length < 8) {
    return { ok: false, success: false, statusCode: 400, error: 'Password must be at least 8 characters.' };
  }

  const users = db.getUsers();
  const existing = users.find((u) => normalizeEmail(u.email) === normEmail);
  if (existing) {
    return { ok: false, success: false, statusCode: 409, error: 'An account with this email already exists.' };
  }

  let emailVerified = false;
  let emailVerifiedAt = null;
  if (otp && String(otp).trim()) {
    const otpCheck = await verifyEmailOtp({ email: normEmail, otp, purpose: 'email_verification' });
    if (!otpCheck.ok) {
      return { ok: false, success: false, statusCode: otpCheck.statusCode || 400, error: otpCheck.error };
    }
    emailVerified = true;
    emailVerifiedAt = new Date().toISOString();
  }

  // Hash password via passwordService (never store plaintext password)
  const { salt, hash } = await hashPassword(rawPass);
  const isBusiness = String(accountType || '').toLowerCase() === 'business' || String(role || '').toUpperCase() === 'BUSINESS_USER';
  const safeRole = isBusiness ? 'BUSINESS_USER' : 'CUSTOMER';
  const usernameBase = normEmail.split('@')[0].replace(/[^a-z0-9._-]/gi, '') || 'user';

  const newUser = {
    id: 'usr-' + crypto.randomBytes(6).toString('hex'),
    companyId: null,
    name: cleanName,
    username: `${usernameBase}_${crypto.randomBytes(2).toString('hex')}`,
    email: normEmail,
    phone: String(phone || '').trim(),
    salt,
    hash,
    role: safeRole,
    station: isBusiness ? 'saas_website' : 'customer',
    subscriptionStatus: isBusiness ? 'UNSUBSCRIBED' : null,
    emailVerified,
    emailVerifiedAt,
    createdAt: new Date().toISOString(),
    status: 'active'
  };

  users.push(newUser);
  db.saveUsers(users);

  if (isBusiness) {
    try {
      const clientSubscriptionService = require('./clientSubscriptionService');
      clientSubscriptionService.ensureClientRecord({
        ownerName: cleanName,
        email: normEmail,
        mobile: newUser.phone,
        accountStatus: 'Pending Subscription',
        registrationDate: newUser.createdAt,
        createdAt: newUser.createdAt
      });
    } catch (err) {
      console.error('[otpService] ensureClientRecord error:', err);
    }
  }

  let otpDispatch = null;
  if (!emailVerified && sendVerificationEmail && emailService.isGmailConfigured()) {
    otpDispatch = await sendEmailOtp({
      email: normEmail,
      name: cleanName,
      purpose: 'email_verification',
      clientIp
    });
  }

  return {
    ok: true,
    success: true,
    requiresEmailVerification: !emailVerified,
    otpSent: Boolean(otpDispatch && otpDispatch.ok),
    user: sanitizeUser(newUser)
  };
}

function findAccountByIdentifier(identifier) {
  const id = normalizeEmail(identifier);
  if (!id) return null;

  const users = db.getUsers();
  const matchedUser = users.find(
    (u) => normalizeEmail(u.email) === id || String(u.username || '').trim().toLowerCase() === id
  );
  if (matchedUser && emailService.isValidEmail(matchedUser.email)) {
    return {
      email: normalizeEmail(matchedUser.email),
      name: matchedUser.name || matchedUser.username || 'User',
      type: 'user'
    };
  }

  const companies = db.getCompanies();
  const matchedCompany = companies.find(
    (c) => normalizeEmail(c.adminEmail) === id || normalizeEmail(c.email) === id || String(c.adminUsername || '').trim().toLowerCase() === id
  );
  const matchedCompanyEmail = matchedCompany ? normalizeEmail(matchedCompany.adminEmail || matchedCompany.email) : '';
  if (matchedCompany && emailService.isValidEmail(matchedCompanyEmail)) {
    return {
      email: matchedCompanyEmail,
      name: matchedCompany.adminName || matchedCompany.name || 'Cinema Admin',
      type: 'company'
    };
  }

  const clients = typeof db.getClients === 'function' ? (db.getClients() || []) : [];
  const matchedClient = clients.find(
    (cl) => normalizeEmail(cl.email) === id || String(cl.companyName || '').trim().toLowerCase() === id
  );
  if (matchedClient && emailService.isValidEmail(matchedClient.email)) {
    return {
      email: normalizeEmail(matchedClient.email),
      name: matchedClient.ownerName || matchedClient.companyName || 'Cinema Admin',
      type: 'client'
    };
  }

  return null;
}

async function sendPasswordResetOtp({ email, identifier, clientIp = 'unknown' }) {
  const rawInput = normalizeEmail(email || identifier);
  if (!rawInput) {
    return { ok: false, statusCode: 400, error: 'Please enter your registered Gmail address or username.' };
  }

  const account = findAccountByIdentifier(rawInput);
  if (!account) {
    return { ok: false, statusCode: 404, error: 'No registered account found with that email or username.' };
  }

  const res = await sendEmailOtp({
    email: account.email,
    name: account.name,
    purpose: 'password_reset',
    clientIp
  });
  if (!res.ok) return res;

  return {
    ...res,
    email: account.email
  };
}

async function resetPasswordWithOtp({ email, identifier, otp, newPassword }) {
  const account = findAccountByIdentifier(email || identifier);
  const targetEmail = account ? account.email : normalizeEmail(email || identifier);
  const rawPass = String(newPassword || '');

  if (!emailService.isValidEmail(targetEmail)) {
    return { ok: false, statusCode: 400, error: 'Valid registered email address is required.' };
  }
  if (rawPass.length < 8) {
    return { ok: false, statusCode: 400, error: 'New password must be at least 8 characters.' };
  }

  const otpRes = await verifyEmailOtp({
    email: targetEmail,
    otp,
    purpose: 'password_reset'
  });
  if (!otpRes.ok) return otpRes;

  const { salt, hash } = await hashPassword(rawPass);
  let updated = false;

  const users = db.getUsers();
  let usersChanged = false;
  for (const u of users) {
    if (normalizeEmail(u.email) === targetEmail) {
      u.salt = salt;
      u.hash = hash;
      delete u.plainPassword;
      u.forcePasswordReset = false;
      u.passwordUpdatedAt = new Date().toISOString();
      usersChanged = true;
      updated = true;
    }
  }
  if (usersChanged) db.saveUsers(users);

  const companies = db.getCompanies();
  let cmpChanged = false;
  for (const c of companies) {
    if (normalizeEmail(c.adminEmail) === targetEmail || normalizeEmail(c.email) === targetEmail) {
      c.adminSalt = salt;
      c.adminHash = hash;
      if (!c.adminEmail) c.adminEmail = targetEmail;
      delete c.plainPassword;
      c.forcePasswordReset = false;
      c.passwordUpdatedAt = new Date().toISOString();
      cmpChanged = true;
      updated = true;
    }
  }
  if (!updated && typeof db.getClients === 'function') {
    const clients = db.getClients() || [];
    const matchedClient = clients.find((cl) => normalizeEmail(cl.email) === targetEmail);
    if (matchedClient) {
      const subs = typeof db.getSubscriptions === 'function' ? (db.getSubscriptions() || []) : [];
      const activeSub = subs.find((s) => (matchedClient.companyId && s.companyId === matchedClient.companyId) || s.clientId === matchedClient.id) || null;
      const cmpStatus = String(matchedClient.accountStatus || '').toLowerCase() === 'suspended' ? 'suspended' : 'active';
      companies.push({
        id: matchedClient.companyId || `cmp-${matchedClient.id.replace(/^cli-/, '')}`,
        name: matchedClient.companyName || 'Cinema',
        adminUsername: targetEmail,
        adminEmail: targetEmail,
        email: targetEmail,
        ownerName: matchedClient.ownerName || 'Cinema Admin',
        phone: matchedClient.mobile || '',
        address: matchedClient.address || '',
        gstin: matchedClient.gstin || '',
        adminSalt: salt,
        adminHash: hash,
        status: cmpStatus,
        forcePasswordReset: false,
        passwordUpdatedAt: new Date().toISOString(),
        subscription: activeSub ? {
          planName: activeSub.planName || 'Standard Cloud Plan',
          billingCycle: activeSub.billingCycle || 'Yearly',
          amountPaid: activeSub.finalPayableAmount ? `₹${activeSub.finalPayableAmount}` : '₹0',
          paidDate: activeSub.startDate || '',
          validTill: activeSub.expiryDate || '',
          status: activeSub.status || 'Active'
        } : { status: matchedClient.accountStatus || 'Active' },
        createdAt: matchedClient.createdAt || new Date().toISOString()
      });
      cmpChanged = true;
      updated = true;
    }
  }
  if (cmpChanged) db.saveCompanies(companies);

  if (!updated) {
    return { ok: false, statusCode: 404, error: 'No matching account found to update password.' };
  }

  return {
    ok: true,
    email: targetEmail,
    message: 'Password reset successfully. You can now log in with your new password.'
  };
}

module.exports = {
  OTP_EXPIRY_MS,
  RESEND_COOLDOWN_MS,
  sendEmailOtp,
  verifyEmailOtp,
  registerUser,
  sendPasswordResetOtp,
  resetPasswordWithOtp,
  sanitizeUser
};
