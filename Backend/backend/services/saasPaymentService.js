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
  const bizSettings = getPaymentSettings();
  const maskedBizAcct = bizSettings.accountNumber
    ? `${bizSettings.bankName || 'Bank'} (****${bizSettings.accountNumber.slice(-4)} / ${bizSettings.ifscCode})`
    : '';
  const txTime = String(body.transactionDateTime || new Date().toISOString()).trim();

  target.paymentMethod = method === 'BANK_TRANSFER' ? 'Bank Transfer' : (method === 'UPI' ? 'UPI' : 'Cash');
  target.transactionRef = method === 'CASH' ? (transactionRef || `CASH-${target.paymentId}`) : transactionRef;
  target.paymentDate = paymentDate;
  target.receivingAccount = method === 'UPI'
    ? (bizSettings.upiId || 'Configured UPI')
    : (method === 'BANK_TRANSFER' ? (maskedBizAcct || 'Configured Bank Account') : 'Cash Counter');
  target.sourceDetails = method === 'UPI'
    ? {
      channel: 'UPI',
      payerName: String(body.payerName || '').trim(),
      payerUpiId: String(body.payerUpiId || '').trim(),
      utrRef: target.transactionRef,
      transactionDateTime: txTime,
      receivingUpiId: bizSettings.upiId || '',
      amountReceived: target.amount
    }
    : (method === 'BANK_TRANSFER'
      ? {
        channel: 'Bank Transfer',
        senderName: String(body.senderName || '').trim(),
        senderBankName: String(body.senderBankName || '').trim(),
        utrRef: target.transactionRef,
        receivingAccount: target.receivingAccount,
        transactionDate: paymentDate,
        amount: target.amount
      }
      : {
        channel: 'Cash',
        collectorName: String(body.collectorName || '').trim(),
        collectionDate: paymentDate,
        receiptNumber: String(body.cashReceiptNumber || target.transactionRef).trim(),
        ownerConfirmed: false
      });

  if (receiptCheck.value) target.receiptDataUrl = receiptCheck.value;
  target.status = nextStatus;
  target.submittedAt = new Date().toISOString();
  target.rejectionReason = '';
  target.reconciliation = target.reconciliation || { matched: false, statementRef: '', matchedBy: null, matchedAt: null };
  target.verificationHistory = Array.isArray(target.verificationHistory) ? target.verificationHistory : [];
  target.verificationHistory.unshift({
    at: target.submittedAt,
    by: target.companyId,
    action: `SUBMITTED_${method}`,
    status: nextStatus,
    ref: target.transactionRef
  });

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
  const method = String(filters.paymentMethod || '').trim();
  const companyId = String(filters.companyId || '').trim();
  const receivingAccount = String(filters.receivingAccount || '').trim().toLowerCase();
  const utr = String(filters.utr || '').trim().toLowerCase();
  const dateFrom = String(filters.dateFrom || '').trim();
  const dateTo = String(filters.dateTo || '').trim();
  const minAmount = filters.minAmount !== undefined && filters.minAmount !== '' ? Number(filters.minAmount) : null;
  const maxAmount = filters.maxAmount !== undefined && filters.maxAmount !== '' ? Number(filters.maxAmount) : null;
  const q = String(filters.q || '').trim().toLowerCase();

  if (status && status !== 'ALL') {
    if (status === 'Verified / Received' || status === 'Approved') {
      list = list.filter((p) => p.status === 'Approved' || p.status === 'Verified / Received');
    } else {
      list = list.filter((p) => p.status === status);
    }
  }
  if (method && method !== 'ALL') {
    list = list.filter((p) => String(p.paymentMethod || '').toLowerCase() === method.toLowerCase());
  }
  if (companyId) {
    list = list.filter((p) => p.companyId === companyId || String(p.companyName || '').toLowerCase().includes(companyId.toLowerCase()));
  }
  if (receivingAccount) {
    list = list.filter((p) => String(p.receivingAccount || '').toLowerCase().includes(receivingAccount));
  }
  if (utr) {
    list = list.filter((p) =>
      String(p.transactionRef || '').toLowerCase().includes(utr) ||
      String(p.sourceDetails?.gatewayTransactionId || '').toLowerCase().includes(utr)
    );
  }
  if (dateFrom) {
    list = list.filter((p) => String(p.paymentDate || p.submittedAt || '').slice(0, 10) >= dateFrom);
  }
  if (dateTo) {
    list = list.filter((p) => String(p.paymentDate || p.submittedAt || '').slice(0, 10) <= dateTo);
  }
  if (Number.isFinite(minAmount)) {
    list = list.filter((p) => Number(p.amount || 0) >= minAmount);
  }
  if (Number.isFinite(maxAmount)) {
    list = list.filter((p) => Number(p.amount || 0) <= maxAmount);
  }
  if (q) {
    list = list.filter((p) =>
      String(p.paymentId || '').toLowerCase().includes(q) ||
      String(p.applicationId || '').toLowerCase().includes(q) ||
      String(p.companyName || '').toLowerCase().includes(q) ||
      String(p.transactionRef || '').toLowerCase().includes(q) ||
      String(p.sourceDetails?.payerName || p.sourceDetails?.senderName || '').toLowerCase().includes(q) ||
      String(p.sourceDetails?.payerUpiId || '').toLowerCase().includes(q)
    );
  }
  return list;
}

function reconcilePayments(filters = {}) {
  const filtered = listPayments(filters);
  const summary = {
    totalSubmittedCount: filtered.length,
    totalSubmittedAmount: 0,
    totalVerifiedCount: 0,
    totalVerifiedAmount: 0,
    pendingVerificationAmount: 0,
    rejectedAmount: 0,
    refundAmount: 0,
    unmatchedCount: 0,
    unmatchedAmount: 0
  };
  for (const p of filtered) {
    const amt = Number(p.amount || 0);
    summary.totalSubmittedAmount += amt;
    if (p.status === 'Approved' || p.status === 'Verified / Received') {
      summary.totalVerifiedCount += 1;
      summary.totalVerifiedAmount += amt;
    } else if (p.status === 'Pending' || p.status === 'Pending Verification' || p.status === 'Pending Collection') {
      summary.pendingVerificationAmount += amt;
    } else if (p.status === 'Rejected' || p.status === 'Duplicate Transaction') {
      summary.rejectedAmount += amt;
    } else if (p.status === 'Refund Pending' || p.status === 'Refunded') {
      summary.refundAmount += amt;
    }
    if (!p.reconciliation || !p.reconciliation.matched) {
      summary.unmatchedCount += 1;
      summary.unmatchedAmount += amt;
    }
  }
  return { payments: filtered, summary };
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
  if (payment.status === 'Approved' || payment.status === 'Verified / Received') {
    return { ok: false, statusCode: 409, message: 'Payment already approved. Duplicate approval blocked.' };
  }
  if (payment.status === 'Duplicate Transaction' || payment.status === 'Refunded') {
    return { ok: false, statusCode: 409, message: `Cannot approve payment in status: ${payment.status}.` };
  }
  if (payment.status === 'Pending Collection' && !confirmCash && payment.paymentMethod === 'Cash') {
    return { ok: false, statusCode: 400, message: 'Use Confirm Cash Collection for Pending Collection cash payments.' };
  }
  if (payment.transactionRef && payment.paymentMethod !== 'Cash') {
    const dupApproved = payments.find((p) =>
      p.paymentId !== payment.paymentId &&
      (p.status === 'Approved' || p.status === 'Verified / Received') &&
      p.transactionRef &&
      p.transactionRef.toLowerCase() === payment.transactionRef.toLowerCase()
    );
    if (dupApproved) {
      return { ok: false, statusCode: 409, message: `Duplicate UTR/transaction ID already approved on ${dupApproved.paymentId}.` };
    }
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const startDate = nowIso.slice(0, 10);
  const validTill = new Date(now.getTime() + 365 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const invoiceNumber = payment.invoiceNumber || `INV-RC-${now.getFullYear()}-${payment.paymentId.replace('PAY-', '')}`;

  payment.status = 'Approved';
  payment.verificationLabel = 'Verified / Received';
  payment.verifiedBy = actor;
  payment.verifiedAt = nowIso;
  payment.invoiceNumber = invoiceNumber;
  if (payment.sourceDetails && payment.paymentMethod === 'Cash') {
    payment.sourceDetails.ownerConfirmed = true;
  }
  payment.verificationHistory = Array.isArray(payment.verificationHistory) ? payment.verificationHistory : [];
  payment.verificationHistory.unshift({
    at: nowIso,
    by: actor,
    action: confirmCash ? 'CASH_CONFIRMED_AND_APPROVED' : 'VERIFIED_AND_APPROVED',
    status: 'Verified / Received',
    invoiceNumber
  });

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
  payments[idx].verificationHistory = Array.isArray(payments[idx].verificationHistory) ? payments[idx].verificationHistory : [];
  payments[idx].verificationHistory.unshift({
    at: payments[idx].verifiedAt,
    by: actor,
    action: 'REJECTED',
    status: 'Rejected',
    reason: cleanReason
  });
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

async function extendTrial({ trialId, extraDays = 7, actor = 'SaaS Owner' }) {
  const add = parseInt(extraDays, 10);
  if (!trialId || !Number.isFinite(add) || add < 1 || add > 90) {
    return { ok: false, statusCode: 400, message: 'Valid trialId and extraDays (1–90) are required.' };
  }
  const trials = readKv(TRIALS_KEY, []);
  const idx = trials.findIndex((t) => t.trialId === trialId);
  if (idx === -1) return { ok: false, statusCode: 404, message: 'Trial record not found.' };
  if (trials[idx].status === 'Revoked') {
    return { ok: false, statusCode: 409, message: 'Revoked trial cannot be extended.' };
  }

  const baseDate = new Date(trials[idx].expiryDate || Date.now());
  const nextExpiry = new Date(baseDate.getTime() + add * 24 * 3600 * 1000).toISOString().slice(0, 10);
  trials[idx].days = Number(trials[idx].days || 0) + add;
  trials[idx].expiryDate = nextExpiry;
  trials[idx].status = 'Active';
  await writeKv(TRIALS_KEY, trials);

  const companies = getCompanies() || [];
  const cmp = companies.find((c) => c.id === trials[idx].companyId);
  if (cmp && cmp.subscription && cmp.subscription.trialId === trialId) {
    cmp.subscription.validTill = nextExpiry;
    cmp.subscription.nextDueDate = nextExpiry;
    cmp.subscription.status = 'Trial Active';
    saveCompanies(companies);
  }
  if (flushWrites) await flushWrites();
  appendAudit('TRIAL_EXTENDED', actor, trialId, { extraDays: add, nextExpiry });
  return { ok: true, trial: trials[idx] };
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

async function matchBankStatementTransaction({ paymentId, statementRef, statementDate, statementAmount, receivingAccount, notes = '', actor = 'SaaS Owner' }) {
  const cleanRef = String(statementRef || '').trim();
  if (!paymentId || !cleanRef) {
    return { ok: false, statusCode: 400, message: 'paymentId and bank/UPI statement reference are required.' };
  }
  const payments = readKv(PAYMENTS_KEY, []);
  const idx = payments.findIndex((p) => p.paymentId === paymentId);
  if (idx === -1) return { ok: false, statusCode: 404, message: 'Payment record not found.' };

  const nowIso = new Date().toISOString();
  payments[idx].reconciliation = {
    matched: true,
    statementRef: cleanRef,
    statementDate: String(statementDate || payments[idx].paymentDate || nowIso.slice(0, 10)).trim(),
    statementAmount: statementAmount !== undefined && statementAmount !== '' ? Number(statementAmount) : Number(payments[idx].amount || 0),
    receivingAccount: String(receivingAccount || payments[idx].receivingAccount || '').trim(),
    notes: String(notes || '').trim(),
    matchedBy: actor,
    matchedAt: nowIso
  };
  payments[idx].verificationHistory = Array.isArray(payments[idx].verificationHistory) ? payments[idx].verificationHistory : [];
  payments[idx].verificationHistory.unshift({
    at: nowIso,
    by: actor,
    action: 'STATEMENT_MATCHED',
    statementRef: cleanRef
  });
  await writeKv(PAYMENTS_KEY, payments);
  appendAudit('PAYMENT_STATEMENT_MATCHED', actor, paymentId, { statementRef: cleanRef });
  return { ok: true, payment: payments[idx] };
}

async function updatePaymentStatus({ paymentId, status, reason = '', actor = 'SaaS Owner' }) {
  const allowed = ['Duplicate Transaction', 'Refund Pending', 'Refunded', 'Pending Verification'];
  if (!allowed.includes(status)) {
    return { ok: false, statusCode: 400, message: 'Invalid payment status update.' };
  }
  const payments = readKv(PAYMENTS_KEY, []);
  const idx = payments.findIndex((p) => p.paymentId === paymentId);
  if (idx === -1) return { ok: false, statusCode: 404, message: 'Payment record not found.' };

  const nowIso = new Date().toISOString();
  payments[idx].status = status;
  payments[idx].verifiedBy = actor;
  payments[idx].verifiedAt = nowIso;
  if (reason) payments[idx].rejectionReason = String(reason).trim();
  payments[idx].verificationHistory = Array.isArray(payments[idx].verificationHistory) ? payments[idx].verificationHistory : [];
  payments[idx].verificationHistory.unshift({
    at: nowIso,
    by: actor,
    action: 'STATUS_UPDATED',
    status,
    reason: String(reason || '').trim()
  });
  await writeKv(PAYMENTS_KEY, payments);
  appendAudit('PAYMENT_STATUS_UPDATED', actor, paymentId, { status, reason });
  return { ok: true, payment: payments[idx] };
}

module.exports = {
  getPaymentSettings,
  getPublicPaymentInstructions,
  updatePaymentSettings,
  registerPendingApplication,
  submitPaymentDetails,
  listPayments,
  reconcilePayments,
  approvePayment,
  rejectPayment,
  matchBankStatementTransaction,
  updatePaymentStatus,
  listTrials,
  grantTrial,
  extendTrial,
  revokeTrial
};
