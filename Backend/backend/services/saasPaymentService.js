const crypto = require('node:crypto');
const path = require('node:path');
const mongoStore = require('../database/mongoStore');
const { getDataDir } = require('../config/paths');
const {
  getCompanies, saveCompanies,
  getInvoices, saveInvoices,
  getEBills, saveEBills,
  getNotifications, saveNotifications,
  getAuditLogs, saveAuditLogs,
  flushWrites
} = require('../database/db');
const { hashPassword } = require('./passwordService');
const saasPricingService = require('./saasPricingService');
const clientSubscriptionService = require('./clientSubscriptionService');
const env = require('../config/env');

const PAYMENT_SETTINGS_KEY = path.join(getDataDir(), 'saas_payment_settings.json');
const APPLICATIONS_KEY = path.join(getDataDir(), 'subscription_applications.json');
const PAYMENTS_KEY = path.join(getDataDir(), 'subscription_payments.json');
const TRIALS_KEY = path.join(getDataDir(), 'trial_records.json');

const ALLOWED_RECEIPT_MIME = /^data:(image\/(png|jpeg|jpg|webp)|application\/pdf);base64,/i;
const MAX_RECEIPT_BYTES = 2 * 1024 * 1024;
const RESERVED_USERNAMES = new Set(['superadmin', 'super_admin', 'service_provider', 'saas_owner', 'provider']);

function readKv(key, fallback) {
  if (!mongoStore.isMongoActive()) return fallback;
  const val = mongoStore.getCollection(key);
  return val !== null && val !== undefined ? val : fallback;
}

async function writeKv(key, val) {
  mongoStore.saveCollection(key, val);
  if (flushWrites) await flushWrites();
}

function appendAudit(action, actor, targetId, details = {}) {
  try {
    const logs = getAuditLogs() || [];
    logs.unshift({
      id: 'aud_' + crypto.randomBytes(6).toString('hex'),
      action,
      actor: String(actor || 'System'),
      targetId: String(targetId || ''),
      details,
      createdAt: new Date().toISOString()
    });
    saveAuditLogs(logs.slice(0, 1000));
  } catch (_) {}
}

function getPaymentSettings() {
  const stored = readKv(PAYMENT_SETTINGS_KEY, {});
  return {
    upiId: String(stored.upiId || '').trim(),
    upiQrDataUrl: String(stored.upiQrDataUrl || '').trim(),
    accountHolderName: String(stored.accountHolderName || '').trim(),
    bankName: String(stored.bankName || '').trim(),
    accountNumber: String(stored.accountNumber || '').trim(),
    ifscCode: String(stored.ifscCode || '').trim().toUpperCase(),
    branch: String(stored.branch || '').trim(),
    paymentInstructions: String(stored.paymentInstructions || 'Submit your payment reference after completing UPI or Bank Transfer. Activation occurs after Owner verification.').trim(),
    razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
    updatedAt: stored.updatedAt || null,
    updatedBy: stored.updatedBy || null
  };
}

/**
 * Public-safe customer payment instructions (never exposes gateway secrets).
 */
function getPublicPaymentInstructions() {
  const s = getPaymentSettings();
  return {
    upiConfigured: Boolean(s.upiId),
    upiId: s.upiId,
    upiQrDataUrl: s.upiQrDataUrl,
    bankConfigured: Boolean(s.bankName && s.accountNumber && s.ifscCode),
    accountHolderName: s.accountHolderName,
    bankName: s.bankName,
    accountNumber: s.accountNumber,
    ifscCode: s.ifscCode,
    branch: s.branch,
    cashEnabled: true,
    razorpayConfigured: s.razorpayConfigured,
    paymentInstructions: s.paymentInstructions
  };
}

async function updatePaymentSettings(updates = {}, actor = 'SaaS Owner') {
  const current = getPaymentSettings();
  const qr = updates.upiQrDataUrl !== undefined ? String(updates.upiQrDataUrl || '').trim() : current.upiQrDataUrl;
  if (qr && !qr.startsWith('https://') && !/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,/i.test(qr)) {
    return { ok: false, statusCode: 400, message: 'Invalid UPI QR image format.' };
  }
  const next = {
    upiId: updates.upiId !== undefined ? String(updates.upiId || '').trim() : current.upiId,
    upiQrDataUrl: qr,
    accountHolderName: updates.accountHolderName !== undefined ? String(updates.accountHolderName || '').trim() : current.accountHolderName,
    bankName: updates.bankName !== undefined ? String(updates.bankName || '').trim() : current.bankName,
    accountNumber: updates.accountNumber !== undefined ? String(updates.accountNumber || '').trim() : current.accountNumber,
    ifscCode: updates.ifscCode !== undefined ? String(updates.ifscCode || '').trim().toUpperCase() : current.ifscCode,
    branch: updates.branch !== undefined ? String(updates.branch || '').trim() : current.branch,
    paymentInstructions: updates.paymentInstructions !== undefined ? String(updates.paymentInstructions || '').trim() : current.paymentInstructions,
    updatedAt: new Date().toISOString(),
    updatedBy: actor
  };
  await writeKv(PAYMENT_SETTINGS_KEY, next);
  appendAudit('PAYMENT_SETTINGS_UPDATED', actor, 'payment_settings', { upiConfigured: Boolean(next.upiId), bankConfigured: Boolean(next.accountNumber) });
  return { ok: true, settings: getPaymentSettings() };
}

function validateReceipt(receiptDataUrl) {
  if (!receiptDataUrl) return { ok: true, value: '' };
  const str = String(receiptDataUrl).trim();
  if (!ALLOWED_RECEIPT_MIME.test(str)) {
    return { ok: false, message: 'Invalid receipt file type. Only PNG, JPG, WEBP, or PDF is allowed.' };
  }
  const approxBytes = Math.floor((str.length * 3) / 4);
  if (approxBytes > MAX_RECEIPT_BYTES) {
    return { ok: false, message: 'Receipt file exceeds 2 MB limit.' };
  }
  return { ok: true, value: str };
}

/**
 * Registers a pending cinema client application without activating ERP access.
 */
async function registerPendingApplication(body = {}) {
  const companyName = String(body.companyName || '').trim();
  const companyType = String(body.companyType || 'Cinema Multiplex').trim();
  const phone = String(body.phone || '').trim();
  const businessEmail = String(body.businessEmail || body.email || '').trim().toLowerCase();
  const loginEmail = String(body.loginEmail || body.adminEmail || businessEmail).trim().toLowerCase();
  const adminUsername = String(body.adminUsername || loginEmail).trim();
  const password = String(body.password || body.adminPassword || '').trim();
  const planInput = body.planId || body.planName || '';

  if (!companyName || !phone || !loginEmail || !password) {
    return { ok: false, statusCode: 400, message: 'Cinema name, phone, login email, and password are required.' };
  }
  if (password.length < 8) {
    return { ok: false, statusCode: 400, message: 'Password must be at least 8 characters.' };
  }
  const cleanUser = adminUsername.toLowerCase();
  if (RESERVED_USERNAMES.has(cleanUser) || (env.SUPER_ADMIN_EMAIL && loginEmail === String(env.SUPER_ADMIN_EMAIL).trim().toLowerCase())) {
    return { ok: false, statusCode: 400, message: 'Reserved platform identifier cannot be used.' };
  }

  const quote = saasPricingService.calculatePlanQuote(planInput);
  if (!quote.ok) {
    return quote;
  }

  const companies = getCompanies() || [];
  if (companies.some((c) => (c.adminEmail || '').toLowerCase() === loginEmail || (c.adminUsername || '').toLowerCase() === cleanUser)) {
    return { ok: false, statusCode: 409, message: 'An account with this email or username already exists.' };
  }

  const { salt, hash } = await hashPassword(password);
  const companyId = 'cmp-' + crypto.randomBytes(4).toString('hex');
  const applicationId = 'APP-' + crypto.randomBytes(4).toString('hex').toUpperCase();
  const paymentId = 'PAY-' + crypto.randomBytes(4).toString('hex').toUpperCase();
  const nowIso = new Date().toISOString();

  const newCompany = {
    id: companyId,
    name: companyName,
    type: companyType,
    phone,
    businessEmail: businessEmail || loginEmail,
    address: String(body.address || '').trim(),
    adminUsername,
    adminEmail: loginEmail,
    adminSalt: salt,
    adminHash: hash,
    subscription: {
      applicationId,
      planId: quote.planId,
      planName: quote.planName,
      screensCount: quote.screenLimit,
      amountPaid: `₹${quote.finalPayableAmount.toLocaleString('en-IN')}`,
      billingCycle: 'Yearly',
      status: 'Pending Payment',
      paymentVerificationStatus: 'Pending',
      validTill: null
    },
    createdAt: nowIso,
    status: 'pending_payment'
  };

  companies.push(newCompany);
  saveCompanies(companies);

  const applications = readKv(APPLICATIONS_KEY, []);
  const application = {
    applicationId,
    companyId,
    companyName,
    companyType,
    phone,
    businessEmail: businessEmail || loginEmail,
    loginEmail,
    planId: quote.planId,
    planName: quote.planName,
    screenLimit: quote.screenLimit,
    baseAmount: quote.baseAmount,
    gstAmount: quote.gstAmount,
    gstRatePercent: quote.gstRatePercent,
    finalPayableAmount: quote.finalPayableAmount,
    currency: 'INR',
    status: 'Pending Payment',
    createdAt: nowIso
  };
  applications.unshift(application);
  await writeKv(APPLICATIONS_KEY, applications);

  const payments = readKv(PAYMENTS_KEY, []);
  const payment = {
    paymentId,
    applicationId,
    companyId,
    companyName,
    customerContact: `${phone} · ${businessEmail || loginEmail}`,
    planId: quote.planId,
    planName: quote.planName,
    screenCount: quote.screenLimit,
    baseAmount: quote.baseAmount,
    taxAmount: quote.gstAmount,
    gstRatePercent: quote.gstRatePercent,
    amount: quote.finalPayableAmount,
    currency: 'INR',
    paymentMethod: 'Unselected',
    transactionRef: '',
    paymentDate: '',
    receiptDataUrl: '',
    status: 'Pending',
    submittedAt: nowIso,
    verifiedBy: null,
    verifiedAt: null,
    rejectionReason: '',
    invoiceNumber: null
  };
  payments.unshift(payment);
  await writeKv(PAYMENTS_KEY, payments);

  appendAudit('SUBSCRIPTION_APPLICATION_CREATED', loginEmail, applicationId, { companyId, planId: quote.planId, amount: quote.finalPayableAmount });

  return {
    ok: true,
    applicationId,
    paymentId,
    companyId,
    quote,
    paymentInstructions: getPublicPaymentInstructions(),
    message: 'Application created. Please complete payment and submit reference for Owner verification.'
  };
}

/**
 * Submits UPI, Bank Transfer, or Cash payment details against an existing pending payment.
 */
async function submitPaymentDetails(body = {}) {
  const paymentId = String(body.paymentId || '').trim();
  const applicationId = String(body.applicationId || '').trim();
  const method = String(body.paymentMethod || '').trim().toUpperCase();
  const transactionRef = String(body.transactionRef || '').trim();
  const paymentDate = String(body.paymentDate || new Date().toISOString().slice(0, 10)).trim();

  if (!['UPI', 'BANK_TRANSFER', 'CASH'].includes(method)) {
    return { ok: false, statusCode: 400, message: 'Supported payment methods: UPI, BANK_TRANSFER, CASH.' };
  }

  const payments = readKv(PAYMENTS_KEY, []);
  const idx = payments.findIndex((p) => (paymentId && p.paymentId === paymentId) || (applicationId && p.applicationId === applicationId));
  if (idx === -1) {
    return { ok: false, statusCode: 404, message: 'Pending payment record not found.' };
  }

  const target = payments[idx];
  if (target.status === 'Approved') {
    return { ok: false, statusCode: 409, message: 'Payment is already approved.' };
  }

  // Server-side amount tamper check if client sent amount
  if (body.amount !== undefined && body.amount !== null && body.amount !== '') {
    const submittedAmt = Number(body.amount);
    if (!Number.isFinite(submittedAmt) || Math.round(submittedAmt) !== Math.round(Number(target.amount))) {
      return { ok: false, statusCode: 400, message: 'Submitted payment amount does not match server-calculated payable amount.' };
    }
  }

  if (method !== 'CASH') {
    if (!transactionRef || transactionRef.length < 4) {
      return { ok: false, statusCode: 400, message: 'Valid transaction reference number is required for UPI/Bank Transfer.' };
    }
    const dup = payments.find((p) =>
      p.paymentId !== target.paymentId &&
      p.transactionRef &&
      p.transactionRef.toLowerCase() === transactionRef.toLowerCase() &&
      p.status !== 'Rejected'
    );
    if (dup) {
      return { ok: false, statusCode: 409, message: 'Duplicate transaction reference number detected.' };
    }
  }

  const receiptCheck = validateReceipt(body.receiptDataUrl);
  if (!receiptCheck.ok) {
    return { ok: false, statusCode: 400, message: receiptCheck.message };
  }

  const nextStatus = method === 'CASH' ? 'Pending Collection' : 'Pending Verification';
  target.paymentMethod = method === 'BANK_TRANSFER' ? 'Bank Transfer' : (method === 'UPI' ? 'UPI' : 'Cash');
  target.transactionRef = method === 'CASH' ? (transactionRef || `CASH-${target.paymentId}`) : transactionRef;
  target.paymentDate = paymentDate;
  if (receiptCheck.value) target.receiptDataUrl = receiptCheck.value;
  target.status = nextStatus;
  target.submittedAt = new Date().toISOString();
  target.rejectionReason = '';

  await writeKv(PAYMENTS_KEY, payments);

  const companies = getCompanies() || [];
  const cmp = companies.find((c) => c.id === target.companyId);
  if (cmp && cmp.subscription) {
    cmp.subscription.paymentMethod = target.paymentMethod;
    cmp.subscription.paymentVerificationStatus = nextStatus;
    saveCompanies(companies);
  }
  if (flushWrites) await flushWrites();

  appendAudit('PAYMENT_DETAILS_SUBMITTED', target.companyId, target.paymentId, { method: target.paymentMethod, status: nextStatus });

  return {
    ok: true,
    payment: { ...target, receiptDataUrl: target.receiptDataUrl ? '[ATTACHED]' : '' },
    message: method === 'CASH'
      ? 'Cash payment recorded as Pending Collection. ERP activates after Owner confirms cash receipt.'
      : 'Payment submitted for Owner verification. ERP will activate once approved.'
  };
}

function listPayments(filters = {}) {
  let list = readKv(PAYMENTS_KEY, []);
  const status = String(filters.status || '').trim();
  const q = String(filters.q || '').trim().toLowerCase();
  if (status && status !== 'ALL') {
    list = list.filter((p) => p.status === status);
  }
  if (q) {
    list = list.filter((p) =>
      String(p.paymentId || '').toLowerCase().includes(q) ||
      String(p.applicationId || '').toLowerCase().includes(q) ||
      String(p.companyName || '').toLowerCase().includes(q) ||
      String(p.transactionRef || '').toLowerCase().includes(q)
    );
  }
  return list;
}

/**
 * Approves a payment (or confirms cash collection), activates subscription, and creates linked E-Bill/Invoice.
 */
async function approvePayment({ paymentId, confirmCash = false, actor = 'SaaS Owner' }) {
  const payments = readKv(PAYMENTS_KEY, []);
  const idx = payments.findIndex((p) => p.paymentId === paymentId);
  if (idx === -1) {
    return { ok: false, statusCode: 404, message: 'Payment record not found.' };
  }
  const payment = payments[idx];
  if (payment.status === 'Approved') {
    return { ok: false, statusCode: 409, message: 'Payment already approved. Duplicate approval blocked.' };
  }
  if (payment.status === 'Pending Collection' && !confirmCash && payment.paymentMethod === 'Cash') {
    return { ok: false, statusCode: 400, message: 'Use Confirm Cash Collection for Pending Collection cash payments.' };
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const startDate = nowIso.slice(0, 10);
  const validTill = new Date(now.getTime() + 365 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const invoiceNumber = payment.invoiceNumber || `INV-RC-${now.getFullYear()}-${payment.paymentId.replace('PAY-', '')}`;

  payment.status = 'Approved';
  payment.verifiedBy = actor;
  payment.verifiedAt = nowIso;
  payment.invoiceNumber = invoiceNumber;

  await writeKv(PAYMENTS_KEY, payments);

  // Activate company & subscription
  const companies = getCompanies() || [];
  const cmp = companies.find((c) => c.id === payment.companyId);
  if (cmp) {
    cmp.status = 'active';
    cmp.subscription = {
      ...(cmp.subscription || {}),
      applicationId: payment.applicationId,
      paymentId: payment.paymentId,
      planId: payment.planId,
      planName: payment.planName,
      screensCount: payment.screenCount,
      amountPaid: `₹${Number(payment.amount).toLocaleString('en-IN')}`,
      paidDate: startDate,
      validTill,
      nextDueDate: validTill,
      billingCycle: 'Yearly',
      paymentMethod: payment.paymentMethod,
      transactionRef: payment.transactionRef,
      paymentVerificationStatus: 'Verified',
      status: 'Active',
      invoiceNumber
    };
    saveCompanies(companies);
  }

  // Create/update subscription record
  let subscriptionId = null;
  try {
    const subRes = clientSubscriptionService.createSubscriptionRecord({
      companyId: payment.companyId,
      companyName: payment.companyName,
      email: cmp?.adminEmail || '',
      mobile: cmp?.phone || '',
      planName: payment.planName,
      billingCycle: 'Yearly',
      screensCount: payment.screenCount,
      subscriptionAmount: payment.baseAmount,
      gstAmount: payment.taxAmount,
      finalPayableAmount: payment.amount,
      startDate,
      expiryDate: validTill,
      paymentId: payment.paymentId,
      paymentMethod: payment.paymentMethod,
      paymentVerificationStatus: 'Verified',
      status: 'Active',
      idempotencyKey: `pay_${payment.paymentId}`
    });
    subscriptionId = subRes?.subscription?.id || subRes?.id || payment.applicationId;
  } catch (_) {
    subscriptionId = payment.applicationId;
  }

  // Idempotent Invoice + E-Bill creation (prevent duplicates)
  const invoices = getInvoices() || [];
  if (!invoices.some((i) => i.invoiceNumber === invoiceNumber || i.paymentId === payment.paymentId)) {
    invoices.unshift({
      id: 'inv_' + crypto.randomBytes(4).toString('hex'),
      invoiceNumber,
      paymentId: payment.paymentId,
      companyId: payment.companyId,
      subscriptionId,
      companyName: payment.companyName,
      planName: payment.planName,
      screenLimit: payment.screenCount,
      baseAmount: payment.baseAmount,
      taxAmount: payment.taxAmount,
      amount: payment.amount,
      paymentMethod: payment.paymentMethod,
      transactionRef: payment.transactionRef,
      verifiedBy: actor,
      verifiedAt: nowIso,
      paymentDate: payment.paymentDate || startDate,
      status: 'Paid',
      createdAt: nowIso
    });
    saveInvoices(invoices);
  }

  const ebills = getEBills() || [];
  if (!ebills.some((e) => e.invoiceNumber === invoiceNumber || e.paymentId === payment.paymentId)) {
    ebills.unshift({
      id: 'eb_' + crypto.randomBytes(4).toString('hex'),
      invoiceNumber,
      paymentId: payment.paymentId,
      companyId: payment.companyId,
      subscriptionId,
      companyName: payment.companyName,
      plan: payment.planName,
      screenLimit: payment.screenCount,
      amount: payment.amount,
      taxAmount: payment.taxAmount,
      paymentMethod: payment.paymentMethod,
      transactionRef: payment.transactionRef,
      approvedBy: actor,
      approvedAt: nowIso,
      paymentDate: payment.paymentDate || startDate,
      status: 'Paid',
      createdAt: nowIso
    });
    saveEBills(ebills);
  }

  // Notify client
  try {
    const notes = getNotifications() || [];
    notes.unshift({
      id: 'ntf_' + crypto.randomBytes(4).toString('hex'),
      companyId: payment.companyId,
      title: 'Subscription Activated',
      message: `Your ${payment.planName} (${payment.screenCount} screen(s)) is now active until ${validTill}. Invoice ${invoiceNumber} generated.`,
      createdAt: nowIso,
      read: false
    });
    saveNotifications(notes.slice(0, 500));
  } catch (_) {}

  if (flushWrites) await flushWrites();
  appendAudit('SUBSCRIPTION_PAYMENT_APPROVED', actor, payment.paymentId, { companyId: payment.companyId, invoiceNumber, validTill });

  return { ok: true, payment, invoiceNumber, validTill };
}

async function rejectPayment({ paymentId, reason = '', actor = 'SaaS Owner' }) {
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) {
    return { ok: false, statusCode: 400, message: 'Rejection reason is required.' };
  }
  const payments = readKv(PAYMENTS_KEY, []);
  const idx = payments.findIndex((p) => p.paymentId === paymentId);
  if (idx === -1) return { ok: false, statusCode: 404, message: 'Payment record not found.' };
  if (payments[idx].status === 'Approved') {
    return { ok: false, statusCode: 409, message: 'Approved payment cannot be rejected.' };
  }

  payments[idx].status = 'Rejected';
  payments[idx].rejectionReason = cleanReason;
  payments[idx].verifiedBy = actor;
  payments[idx].verifiedAt = new Date().toISOString();
  await writeKv(PAYMENTS_KEY, payments);

  const companies = getCompanies() || [];
  const cmp = companies.find((c) => c.id === payments[idx].companyId);
  if (cmp && cmp.subscription) {
    cmp.subscription.paymentVerificationStatus = 'Rejected';
    cmp.subscription.status = 'Payment Rejected';
    saveCompanies(companies);
  }
  if (flushWrites) await flushWrites();
  appendAudit('SUBSCRIPTION_PAYMENT_REJECTED', actor, paymentId, { reason: cleanReason });
  return { ok: true, payment: payments[idx] };
}

// --- Controlled Free Trial Management (Part 14) ---
function listTrials() {
  const trials = readKv(TRIALS_KEY, []);
  const nowIso = new Date().toISOString().slice(0, 10);
  return trials.map((t) => ({
    ...t,
    computedStatus: t.status === 'Revoked' ? 'Revoked' : (t.expiryDate < nowIso ? 'Expired' : 'Active')
  }));
}

async function grantTrial({ companyId, days = 7, startDate, screenLimit = 1, permittedFeatures = [], actor = 'SaaS Owner' }) {
  const dur = parseInt(days, 10);
  if (!companyId || !Number.isFinite(dur) || dur < 1 || dur > 90) {
    return { ok: false, statusCode: 400, message: 'Valid companyId and trial duration (1–90 days) are required.' };
  }
  const companies = getCompanies() || [];
  const cmp = companies.find((c) => c.id === companyId);
  if (!cmp) {
    return { ok: false, statusCode: 404, message: 'Cinema client not found.' };
  }

  const start = startDate ? new Date(startDate) : new Date();
  const startIso = start.toISOString().slice(0, 10);
  const expiryIso = new Date(start.getTime() + dur * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const trialId = 'TRL-' + crypto.randomBytes(4).toString('hex').toUpperCase();

  const record = {
    trialId,
    companyId: cmp.id,
    companyName: cmp.name,
    days: dur,
    startDate: startIso,
    expiryDate: expiryIso,
    screenLimit: Math.max(1, parseInt(screenLimit, 10) || 1),
    permittedFeatures: Array.isArray(permittedFeatures) ? permittedFeatures : ['Ticketing', 'Food POS'],
    status: 'Active',
    grantedBy: actor,
    createdAt: new Date().toISOString()
  };

  const trials = readKv(TRIALS_KEY, []);
  trials.unshift(record);
  await writeKv(TRIALS_KEY, trials);

  cmp.status = 'active';
  cmp.subscription = {
    ...(cmp.subscription || {}),
    planName: `Controlled Trial (${dur} Days)`,
    screensCount: record.screenLimit,
    paidDate: startIso,
    validTill: expiryIso,
    nextDueDate: expiryIso,
    status: 'Trial Active',
    isTrial: true,
    trialId
  };
  saveCompanies(companies);
  if (flushWrites) await flushWrites();

  appendAudit('TRIAL_GRANTED', actor, trialId, { companyId: cmp.id, days: dur, expiryDate: expiryIso });
  return { ok: true, trial: record };
}

async function revokeTrial({ trialId, actor = 'SaaS Owner' }) {
  const trials = readKv(TRIALS_KEY, []);
  const idx = trials.findIndex((t) => t.trialId === trialId);
  if (idx === -1) return { ok: false, statusCode: 404, message: 'Trial record not found.' };
  trials[idx].status = 'Revoked';
  await writeKv(TRIALS_KEY, trials);

  const companies = getCompanies() || [];
  const cmp = companies.find((c) => c.id === trials[idx].companyId);
  if (cmp && cmp.subscription && cmp.subscription.trialId === trialId) {
    cmp.subscription.status = 'Expired';
    cmp.subscription.validTill = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    saveCompanies(companies);
  }
  if (flushWrites) await flushWrites();
  appendAudit('TRIAL_REVOKED', actor, trialId, {});
  return { ok: true, trial: trials[idx] };
}

module.exports = {
  getPaymentSettings,
  getPublicPaymentInstructions,
  updatePaymentSettings,
  registerPendingApplication,
  submitPaymentDetails,
  listPayments,
  approvePayment,
  rejectPayment,
  listTrials,
  grantTrial,
  revokeTrial
};
