const crypto = require('node:crypto');
const db = require('../database/db');

const SUBSCRIPTION_STATUSES = {
  TRIAL: 'Trial',
  PENDING_PAYMENT: 'Pending Payment',
  ACTIVE: 'Active',
  PAYMENT_FAILED: 'Payment Failed',
  EXPIRED: 'Expired',
  CANCELLED: 'Cancelled',
  SUSPENDED: 'Suspended'
};

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function parseNumericAmount(val) {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const cleaned = String(val || '').replace(/[^0-9.]/g, '');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function normalizeSubscriptionStatus(rawStatus, isFreeTrial = false) {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (s === 'trial' || (isFreeTrial && (s === 'active' || !s))) return SUBSCRIPTION_STATUSES.TRIAL;
  if (s === 'active') return SUBSCRIPTION_STATUSES.ACTIVE;
  if (s === 'pending' || s === 'pending payment' || s === 'pending_payment') return SUBSCRIPTION_STATUSES.PENDING_PAYMENT;
  if (s === 'failed' || s === 'payment failed' || s === 'payment_failed') return SUBSCRIPTION_STATUSES.PAYMENT_FAILED;
  if (s === 'expired') return SUBSCRIPTION_STATUSES.EXPIRED;
  if (s === 'cancelled' || s === 'canceled') return SUBSCRIPTION_STATUSES.CANCELLED;
  if (s === 'suspended') return SUBSCRIPTION_STATUSES.SUSPENDED;
  return SUBSCRIPTION_STATUSES.PENDING_PAYMENT;
}

function parseCityStateFromAddress(address = '') {
  const parts = String(address || '')
    .split(',')
    .map(p => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    return {
      city: parts[parts.length - 2] || '',
      state: parts[parts.length - 1] || ''
    };
  }
  return { city: parts[0] || '', state: '' };
}

/**
 * Upserts a persistent cinema client record in MongoDB (`clients` collection)
 * without duplicating records on retries or fabricating missing fields.
 */
function ensureClientRecord(data = {}) {
  const clients = db.getClients();
  const cleanEmail = normalizeEmail(data.email || data.adminEmail);
  const companyId = data.companyId || data.tenantId || null;

  let idx = -1;
  if (companyId) {
    idx = clients.findIndex(c => c.companyId === companyId || c.tenantId === companyId);
  }
  if (idx === -1 && cleanEmail) {
    idx = clients.findIndex(c => normalizeEmail(c.email) === cleanEmail);
  }

  const nowIso = new Date().toISOString();
  const parsedAddr = parseCityStateFromAddress(data.address || '');
  const existing = idx >= 0 ? clients[idx] : null;

  const assignedBranches = Array.isArray(data.assignedBranches)
    ? data.assignedBranches
    : (existing && Array.isArray(existing.assignedBranches) ? existing.assignedBranches : []);

  const record = {
    id: (existing && existing.id) || data.clientId || ('cli-' + crypto.randomBytes(5).toString('hex')),
    companyId: companyId || (existing && existing.companyId) || null,
    tenantId: companyId || (existing && existing.tenantId) || null,
    companyName: String(data.companyName || (existing && existing.companyName) || '').trim(),
    ownerName: String(data.ownerName || (existing && existing.ownerName) || '').trim(),
    email: cleanEmail || (existing && existing.email) || '',
    mobile: String(data.mobile || data.phone || (existing && existing.mobile) || '').trim(),
    address: String(data.address || (existing && existing.address) || '').trim(),
    city: String(data.city || parsedAddr.city || (existing && existing.city) || '').trim(),
    state: String(data.state || parsedAddr.state || (existing && existing.state) || '').trim(),
    gstin: String(data.gstin !== undefined ? data.gstin : (existing && existing.gstin) || '').trim(),
    registrationDate: (existing && existing.registrationDate) || data.registrationDate || data.createdAt || nowIso,
    accountStatus: data.accountStatus || (existing && existing.accountStatus) || 'Pending Subscription',
    assignedBranches,
    currentSubscriptionId: data.currentSubscriptionId || (existing && existing.currentSubscriptionId) || null,
    createdAt: (existing && existing.createdAt) || data.createdAt || nowIso,
    updatedAt: nowIso
  };

  if (idx >= 0) {
    clients[idx] = record;
  } else {
    clients.unshift(record);
  }
  db.saveClients(clients);
  return record;
}

/**
 * Appends a separate historical subscription record in MongoDB (`subscriptions` collection).
 * Deduplicates by `idempotencyKey` or `paymentId` so retries/webhooks never create duplicates.
 */
function createSubscriptionRecord(data = {}) {
  const subs = db.getSubscriptions();
  const nowIso = new Date().toISOString();

  if (data.idempotencyKey) {
    const dupByKey = subs.find(s => s.idempotencyKey && s.idempotencyKey === data.idempotencyKey);
    if (dupByKey) return { ok: true, duplicate: true, subscription: dupByKey };
  }
  if (data.paymentId) {
    const dupByPay = subs.find(s => s.paymentId && s.paymentId === data.paymentId);
    if (dupByPay) return { ok: true, duplicate: true, subscription: dupByPay };
  }

  const client = ensureClientRecord({
    clientId: data.clientId,
    companyId: data.companyId || data.tenantId,
    companyName: data.companyName,
    ownerName: data.ownerName,
    email: data.email,
    mobile: data.mobile,
    address: data.address,
    city: data.city,
    state: data.state,
    gstin: data.gstin,
    assignedBranches: data.assignedBranches
  });

  const screensCount = Math.max(1, parseInt(data.screensCount, 10) || 1);
  const subAmount = parseNumericAmount(data.subscriptionAmount !== undefined ? data.subscriptionAmount : data.amountPaid);
  const gstAmount = parseNumericAmount(data.gstAmount);
  const discountAmount = parseNumericAmount(data.discountAmount);
  const finalPayableAmount = data.finalPayableAmount !== undefined
    ? parseNumericAmount(data.finalPayableAmount)
    : Math.max(0, subAmount + gstAmount - discountAmount);
  const perScreenPrice = data.perScreenPrice !== undefined
    ? parseNumericAmount(data.perScreenPrice)
    : Math.round((subAmount / screensCount) * 100) / 100;

  const status = normalizeSubscriptionStatus(data.status, Boolean(data.isFreeTrial));
  const record = {
    id: data.id || ('sub-' + crypto.randomBytes(5).toString('hex')),
    clientId: client.id,
    tenantId: client.companyId || data.tenantId || null,
    companyId: client.companyId || data.companyId || null,
    companyName: client.companyName || String(data.companyName || '').trim(),
    branchId: data.branchId || null,
    branchName: data.branchName || null,
    planName: String(data.planName || 'Professional').trim(),
    billingCycle: String(data.billingCycle || 'Yearly').trim(),
    screensCount,
    perScreenPrice,
    subscriptionAmount: subAmount,
    gstAmount,
    discountAmount,
    finalPayableAmount,
    startDate: data.startDate || nowIso.slice(0, 10),
    expiryDate: data.expiryDate || data.validTill || '',
    trialStartDate: data.trialStartDate || null,
    trialEndDate: data.trialEndDate || null,
    paymentId: data.paymentId || null,
    paymentRef: data.paymentRef || data.invoiceNumber || null,
    paymentMethod: data.paymentMethod || '',
    paymentVerificationStatus: data.paymentVerificationStatus || (status === SUBSCRIPTION_STATUSES.ACTIVE ? 'Verified' : (status === SUBSCRIPTION_STATUSES.PAYMENT_FAILED ? 'Failed' : 'Pending')),
    status,
    eventType: data.eventType || 'initial',
    idempotencyKey: data.idempotencyKey || null,
    failureReason: data.failureReason || null,
    createdAt: data.createdAt || nowIso,
    updatedAt: nowIso
  };

  subs.unshift(record);
  db.saveSubscriptions(subs);

  // Update client's currentSubscriptionId & accountStatus only when appropriate
  const clients = db.getClients();
  const cIdx = clients.findIndex(c => c.id === client.id);
  if (cIdx >= 0) {
    if (status === SUBSCRIPTION_STATUSES.ACTIVE || status === SUBSCRIPTION_STATUSES.TRIAL || !clients[cIdx].currentSubscriptionId) {
      clients[cIdx].currentSubscriptionId = record.id;
    }
    if (status === SUBSCRIPTION_STATUSES.ACTIVE) {
      clients[cIdx].accountStatus = 'Active';
    } else if (status === SUBSCRIPTION_STATUSES.TRIAL) {
      clients[cIdx].accountStatus = 'Trial';
    } else if (status === SUBSCRIPTION_STATUSES.SUSPENDED) {
      clients[cIdx].accountStatus = 'Suspended';
    } else if (status === SUBSCRIPTION_STATUSES.CANCELLED && clients[cIdx].currentSubscriptionId === record.id) {
      clients[cIdx].accountStatus = 'Cancelled';
    } else if (status === SUBSCRIPTION_STATUSES.EXPIRED && clients[cIdx].currentSubscriptionId === record.id) {
      clients[cIdx].accountStatus = 'Expired';
    }
    clients[cIdx].updatedAt = nowIso;
    db.saveClients(clients);
  }

  return { ok: true, duplicate: false, subscription: record, client };
}

/**
 * Updates an existing subscription record by paymentId/paymentRef (e.g. from webhook or verification).
 */
function updateSubscriptionByPayment({ paymentId, paymentRef, status, paymentVerificationStatus, failureReason }) {
  const subs = db.getSubscriptions();
  const idx = subs.findIndex(s =>
    (paymentId && s.paymentId === paymentId) ||
    (paymentRef && s.paymentRef === paymentRef)
  );
  if (idx === -1) return { ok: false, message: 'Subscription record not found for payment.' };

  const nowIso = new Date().toISOString();
  const nextStatus = normalizeSubscriptionStatus(status || subs[idx].status);
  subs[idx] = {
    ...subs[idx],
    status: nextStatus,
    paymentVerificationStatus: paymentVerificationStatus || subs[idx].paymentVerificationStatus,
    failureReason: failureReason !== undefined ? failureReason : subs[idx].failureReason,
    updatedAt: nowIso
  };
  db.saveSubscriptions(subs);

  const clients = db.getClients();
  const cIdx = clients.findIndex(c => c.id === subs[idx].clientId);
  if (cIdx >= 0) {
    if (nextStatus === SUBSCRIPTION_STATUSES.ACTIVE) {
      clients[cIdx].accountStatus = 'Active';
      clients[cIdx].currentSubscriptionId = subs[idx].id;
    } else if (nextStatus === SUBSCRIPTION_STATUSES.EXPIRED) {
      clients[cIdx].accountStatus = 'Expired';
    } else if (nextStatus === SUBSCRIPTION_STATUSES.CANCELLED) {
      clients[cIdx].accountStatus = 'Cancelled';
    }
    clients[cIdx].updatedAt = nowIso;
    db.saveClients(clients);
  }
  return { ok: true, subscription: subs[idx] };
}

function markExpiredSubscriptions(now = new Date()) {
  const todayStr = now.toISOString().slice(0, 10);
  const subs = db.getSubscriptions();
  const clients = db.getClients();
  let updated = 0;

  subs.forEach((s, i) => {
    if ((s.status === SUBSCRIPTION_STATUSES.ACTIVE || s.status === SUBSCRIPTION_STATUSES.TRIAL) && s.expiryDate && s.expiryDate < todayStr) {
      subs[i] = { ...s, status: SUBSCRIPTION_STATUSES.EXPIRED, updatedAt: now.toISOString() };
      updated++;
      const cIdx = clients.findIndex(c => c.id === s.clientId && c.currentSubscriptionId === s.id);
      if (cIdx >= 0) {
        clients[cIdx].accountStatus = 'Expired';
        clients[cIdx].updatedAt = now.toISOString();
      }
    }
  });

  if (updated > 0) {
    db.saveSubscriptions(subs);
    db.saveClients(clients);
  }
  return { ok: true, updatedCount: updated };
}

/**
 * Safely recovers/backfills missing `clients` and `subscriptions` records from existing
 * `companies`, `users`, and `invoices` without deleting or fabricating any production data.
 */
function recoverAndBackfillRecords() {
  const companies = db.getCompanies() || [];
  const users = db.getUsers ? (db.getUsers() || []) : [];
  const invoices = db.getInvoices ? (db.getInvoices() || []) : [];

  let recoveredClients = 0;
  let recoveredSubscriptions = 0;

  companies.forEach(c => {
    const existingClients = db.getClients();
    const hasClient = existingClients.some(cl => cl.companyId === c.id || (c.adminEmail && normalizeEmail(cl.email) === normalizeEmail(c.adminEmail)));
    const ownerUser = users.find(u => u.companyId === c.id && ['MANAGER', 'ADMIN', 'SUPER_ADMIN'].includes(String(u.role || '').toUpperCase()));
    const branches = Array.isArray(c.branches) ? c.branches.map(b => ({ id: b.id || b.branchId, name: b.name || b.branchName, city: b.city || '' })) : [];

    const client = ensureClientRecord({
      companyId: c.id,
      companyName: c.name || c.companyName || '',
      ownerName: (ownerUser && ownerUser.name) || c.ownerName || c.adminUsername || '',
      email: c.adminEmail || (ownerUser && ownerUser.email) || '',
      mobile: c.phone || (ownerUser && ownerUser.phone) || '',
      address: c.address || '',
      gstin: c.gstin || '',
      registrationDate: c.createdAt || new Date().toISOString(),
      accountStatus: c.status === 'suspended' ? 'Suspended' : (c.subscription?.status || 'Active'),
      assignedBranches: branches,
      createdAt: c.createdAt
    });
    if (!hasClient) recoveredClients++;

    const subs = db.getSubscriptions();
    const hasSub = subs.some(s => s.companyId === c.id || s.clientId === client.id);
    if (!hasSub && c.subscription && c.subscription.planName) {
      const firstBranch = Array.isArray(c.branches) && c.branches[0] ? c.branches[0] : null;
      const screensCount = (firstBranch && (parseInt(firstBranch.screensCount, 10) || parseInt(firstBranch.screens, 10))) || 1;
      const relatedInv = invoices.find(inv => inv.companyId === c.id || (c.name && normalizeEmail(inv.companyName) === normalizeEmail(c.name)));
      const subRes = createSubscriptionRecord({
        clientId: client.id,
        companyId: c.id,
        companyName: c.name || '',
        planName: c.subscription.planName,
        billingCycle: c.subscription.billingCycle || 'Yearly',
        screensCount,
        subscriptionAmount: parseNumericAmount(c.subscription.amountPaid),
        gstAmount: 0,
        finalPayableAmount: parseNumericAmount(c.subscription.amountPaid),
        startDate: c.subscription.paidDate || (c.createdAt ? c.createdAt.slice(0, 10) : new Date().toISOString().slice(0, 10)),
        expiryDate: c.subscription.validTill || '',
        trialStartDate: c.subscription.promoActivatedAt ? c.subscription.promoActivatedAt.slice(0, 10) : null,
        trialEndDate: c.subscription.isFreeTrial ? (c.subscription.validTill || null) : null,
        paymentId: (relatedInv && relatedInv.paymentId) || null,
        paymentRef: (relatedInv && relatedInv.invoiceNumber) || null,
        paymentMethod: c.subscription.paymentMethod || (relatedInv && relatedInv.paymentMethod) || '',
        paymentVerificationStatus: c.subscription.status === 'Active' ? 'Verified' : 'Pending',
        status: c.subscription.status || 'Active',
        isFreeTrial: Boolean(c.subscription.isFreeTrial),
        eventType: 'recovered_initial',
        idempotencyKey: `recover_${c.id}`
      });
      if (subRes.ok && !subRes.duplicate) recoveredSubscriptions++;
    }
  });

  // Also ensure registered business users without a company yet have a client record
  users.forEach(u => {
    const roleUpper = String(u.role || '').toUpperCase();
    if (['BUSINESS_USER', 'MANAGER', 'ADMIN', 'SUPER_ADMIN'].includes(roleUpper) && u.email) {
      const existingClients = db.getClients();
      const hasClient = existingClients.some(cl => normalizeEmail(cl.email) === normalizeEmail(u.email));
      if (!hasClient) {
        ensureClientRecord({
          companyId: u.companyId || null,
          companyName: u.companyName || '',
          ownerName: u.name || '',
          email: u.email,
          mobile: u.phone || '',
          registrationDate: u.createdAt || new Date().toISOString(),
          accountStatus: u.companyId ? 'Active' : 'Pending Subscription',
          createdAt: u.createdAt
        });
        recoveredClients++;
      }
    }
  });

  return { ok: true, recoveredClients, recoveredSubscriptions };
}

/**
 * Returns strictly tenant-isolated Client Portal summary (Client Info, Current Subscription, History, Invoices).
 */
function getClientPortalProfile(companyId, authSession = null) {
  const clients = db.getClients();
  const subs = db.getSubscriptions();
  const companies = db.getCompanies() || [];

  const sessionEmail = normalizeEmail(authSession && authSession.email);
  let client = null;
  if (companyId) {
    client = clients.find(c => c.companyId === companyId || c.tenantId === companyId);
  }
  if (!client && sessionEmail) {
    client = clients.find(c => normalizeEmail(c.email) === sessionEmail);
  }

  // Lazy recovery if this tenant exists in companies/users but hasn't been synced to clients yet
  if (!client && (companyId || sessionEmail)) {
    recoverAndBackfillRecords();
    const refreshedClients = db.getClients();
    if (companyId) client = refreshedClients.find(c => c.companyId === companyId || c.tenantId === companyId);
    if (!client && sessionEmail) client = refreshedClients.find(c => normalizeEmail(c.email) === sessionEmail);
  }

  const allSubs = db.getSubscriptions();
  const subscriptionHistory = allSubs
    .filter(s => (client && s.clientId === client.id) || (companyId && s.companyId === companyId))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

  const currentSubscription =
    subscriptionHistory.find(s => client && s.id === client.currentSubscriptionId) ||
    subscriptionHistory.find(s => s.status === SUBSCRIPTION_STATUSES.ACTIVE || s.status === SUBSCRIPTION_STATUSES.TRIAL) ||
    subscriptionHistory[0] ||
    null;

  const company = companyId ? companies.find(c => c.id === companyId) : null;
  const companyNameLower = String((client && client.companyName) || (company && company.name) || '').trim().toLowerCase();

  let invoices = db.getInvoices ? (db.getInvoices() || []) : [];
  invoices = invoices.filter(inv =>
    (companyId && inv.companyId === companyId) ||
    (client && inv.clientId === client.id) ||
    (companyNameLower && String(inv.companyName || '').trim().toLowerCase() === companyNameLower)
  );

  return {
    ok: true,
    client: client || null,
    currentSubscription,
    subscriptionHistory,
    invoices
  };
}

/**
 * SaaS Owner Only: Returns full client directory, subscription KPIs, search, filtering & pagination.
 */
function getSaaSClientsDirectory(filters = {}) {
  recoverAndBackfillRecords();
  markExpiredSubscriptions();

  const clients = db.getClients();
  const subs = db.getSubscriptions();

  // Compute accurate KPIs across clients & subscription records
  const kpis = {
    totalClients: clients.length,
    activeSubscribers: 0,
    trialClients: 0,
    expiredSubscriptions: 0,
    pendingPayments: 0,
    failedPayments: 0,
    cancelledSubscriptions: 0
  };

  const latestSubByClient = new Map();
  subs.forEach(s => {
    const prev = latestSubByClient.get(s.clientId);
    if (!prev || String(s.createdAt || '') > String(prev.createdAt || '')) {
      latestSubByClient.set(s.clientId, s);
    }
    if (s.status === SUBSCRIPTION_STATUSES.EXPIRED) kpis.expiredSubscriptions++;
    if (s.status === SUBSCRIPTION_STATUSES.PENDING_PAYMENT) kpis.pendingPayments++;
    if (s.status === SUBSCRIPTION_STATUSES.PAYMENT_FAILED) kpis.failedPayments++;
    if (s.status === SUBSCRIPTION_STATUSES.CANCELLED) kpis.cancelledSubscriptions++;
  });

  const enriched = clients.map(c => {
    const clientSubs = subs
      .filter(s => s.clientId === c.id || (c.companyId && s.companyId === c.companyId))
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    const currentSub =
      clientSubs.find(s => s.id === c.currentSubscriptionId) ||
      clientSubs[0] ||
      latestSubByClient.get(c.id) ||
      null;

    const effectiveSubStatus = currentSub ? currentSub.status : (c.accountStatus || 'Pending Subscription');
    if (effectiveSubStatus === SUBSCRIPTION_STATUSES.ACTIVE) kpis.activeSubscribers++;
    else if (effectiveSubStatus === SUBSCRIPTION_STATUSES.TRIAL) kpis.trialClients++;

    return {
      ...c,
      currentSubscription: currentSub,
      subscriptionStatus: effectiveSubStatus,
      subscriptionCount: clientSubs.length
    };
  });

  const search = String(filters.search || '').trim().toLowerCase();
  const companyIdFilter = String(filters.companyId || '').trim();
  const statusFilter = String(filters.status || '').trim().toLowerCase();
  const dateFrom = String(filters.dateFrom || '').trim();
  const dateTo = String(filters.dateTo || '').trim();

  const filtered = enriched.filter(c => {
    if (companyIdFilter && c.companyId !== companyIdFilter) return false;
    if (statusFilter && statusFilter !== 'all') {
      const st = String(c.subscriptionStatus || '').toLowerCase();
      if (st !== statusFilter) return false;
    }
    if (dateFrom && String(c.registrationDate || c.createdAt || '').slice(0, 10) < dateFrom) return false;
    if (dateTo && String(c.registrationDate || c.createdAt || '').slice(0, 10) > dateTo) return false;
    if (search) {
      const hay = [c.id, c.companyName, c.ownerName, c.email, c.mobile, c.city, c.gstin].join(' ').toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const page = Math.max(1, parseInt(filters.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(filters.limit, 10) || 25));
  const total = filtered.length;
  const start = (page - 1) * limit;
  const paginated = filtered.slice(start, start + limit);

  return {
    ok: true,
    kpis,
    clients: paginated,
    total,
    page,
    limit
  };
}

function getSaaSClientDetails(clientIdOrCompanyId) {
  recoverAndBackfillRecords();
  const clients = db.getClients();
  const subs = db.getSubscriptions();
  const invoices = db.getInvoices ? (db.getInvoices() || []) : [];
  const companies = db.getCompanies() || [];

  const client = clients.find(c => c.id === clientIdOrCompanyId || c.companyId === clientIdOrCompanyId);
  if (!client) return { ok: false, statusCode: 404, message: 'Client not found' };

  const subscriptionHistory = subs
    .filter(s => s.clientId === client.id || (client.companyId && s.companyId === client.companyId))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

  const currentSubscription =
    subscriptionHistory.find(s => s.id === client.currentSubscriptionId) ||
    subscriptionHistory[0] ||
    null;

  const company = client.companyId ? companies.find(c => c.id === client.companyId) : null;
  const companyNameLower = String(client.companyName || '').trim().toLowerCase();
  const clientInvoices = invoices.filter(inv =>
    inv.clientId === client.id ||
    (client.companyId && inv.companyId === client.companyId) ||
    (companyNameLower && String(inv.companyName || '').trim().toLowerCase() === companyNameLower)
  );

  return {
    ok: true,
    client,
    currentSubscription,
    subscriptionHistory,
    invoices: clientInvoices,
    branches: company && Array.isArray(company.branches) ? company.branches : []
  };
}

module.exports = {
  SUBSCRIPTION_STATUSES,
  ensureClientRecord,
  createSubscriptionRecord,
  updateSubscriptionByPayment,
  markExpiredSubscriptions,
  recoverAndBackfillRecords,
  getClientPortalProfile,
  getSaaSClientsDirectory,
  getSaaSClientDetails
};
