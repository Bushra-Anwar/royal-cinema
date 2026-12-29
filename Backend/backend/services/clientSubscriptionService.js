const crypto = require('node:crypto');
const db = require('../database/db');

const SUBSCRIPTION_STATUSES = {
  TRIAL: 'Trial',
  PENDING_PAYMENT: 'Pending Payment',
  ACTIVE: 'Active',
  CANCELLATION_REQUESTED: 'Cancellation Requested',
  CANCELLATION_SCHEDULED: 'Cancellation Scheduled',
  NON_RENEWING: 'Non-Renewing',
  PAYMENT_FAILED: 'Payment Failed',
  EXPIRED: 'Expired',
  CANCELLED: 'Cancelled',
  SUSPENDED: 'Suspended',
  DEACTIVATED: 'Deactivated',
  REACTIVATION_PENDING: 'Reactivation Pending'
};

function safeAudit(actorName, action, targetResource, details = {}) {
  try {
    const supportRbacService = require('./supportRbacService');
    if (supportRbacService && typeof supportRbacService.recordAuditLog === 'function') {
      supportRbacService.recordAuditLog({ actorName, action, targetResource, details });
    }
  } catch (_) {}
}

function safeNotify(eventType, title, message, recipient = {}, meta = {}) {
  try {
    const notificationService = require('./notificationService');
    if (notificationService && typeof notificationService.dispatchNotification === 'function') {
      Promise.resolve(notificationService.dispatchNotification({
        eventType,
        title,
        message,
        priority: 'high',
        recipient,
        meta
      })).catch(() => {});
    }
  } catch (_) {}
}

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
  if (s === 'cancellation requested' || s === 'cancellation_requested') return SUBSCRIPTION_STATUSES.CANCELLATION_REQUESTED;
  if (s === 'cancellation scheduled' || s === 'cancellation_scheduled') return SUBSCRIPTION_STATUSES.CANCELLATION_SCHEDULED;
  if (s === 'non-renewing' || s === 'non_renewing') return SUBSCRIPTION_STATUSES.NON_RENEWING;
  if (s === 'reactivation pending' || s === 'reactivation_pending') return SUBSCRIPTION_STATUSES.REACTIVATION_PENDING;
  if (s === 'deactivated') return SUBSCRIPTION_STATUSES.DEACTIVATED;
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

  const allCancelReqs = db.getCancellationRequests ? (db.getCancellationRequests() || []) : [];
  const cancellationRequests = allCancelReqs
    .filter(r => (client && r.clientId === client.id) || (companyId && r.companyId === companyId))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

  const companyRec = companyId ? companies.find(c => c && c.id === companyId) : null;
  const companyProfile = companyRec ? {
    id: companyRec.id,
    name: companyRec.name || companyRec.companyName || '',
    companyName: companyRec.companyName || companyRec.name || '',
    gstin: companyRec.gstin || '',
    ownerName: companyRec.ownerName || client?.ownerName || companyRec.name || '',
    adminEmail: companyRec.adminEmail || companyRec.email || client?.email || '',
    phone: companyRec.phone || companyRec.mobile || client?.phone || '',
    address: companyRec.address || client?.address || ''
  } : (client ? {
    id: client.companyId || '',
    name: client.companyName || '',
    companyName: client.companyName || '',
    gstin: client.gstin || '',
    ownerName: client.ownerName || '',
    adminEmail: client.email || '',
    phone: client.phone || '',
    address: client.address || ''
  } : null);

  return {
    ok: true,
    company: companyProfile,
    client: client || null,
    currentSubscription,
    subscriptionHistory,
    cancellationRequests,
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

  const allCancelReqs = db.getCancellationRequests ? (db.getCancellationRequests() || []) : [];
  const cancellationRequests = allCancelReqs
    .filter(r => r.clientId === client.id || (client.companyId && r.companyId === client.companyId))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

  return {
    ok: true,
    client,
    currentSubscription,
    subscriptionHistory,
    cancellationRequests,
    invoices: clientInvoices,
    branches: company && Array.isArray(company.branches) ? company.branches : []
  };
}

function submitCancellationRequest({ companyId, reason, requestedBy, idempotencyKey = null }) {
  if (!companyId) return { ok: false, statusCode: 400, message: 'Company ID is required.' };
  const cleanReason = String(reason || '').trim();
  if (!cleanReason || cleanReason.length < 5) {
    return { ok: false, statusCode: 400, message: 'Please provide a cancellation reason (minimum 5 characters).' };
  }

  recoverAndBackfillRecords();
  const clients = db.getClients();
  const subs = db.getSubscriptions();
  const companies = db.getCompanies() || [];
  const requests = db.getCancellationRequests ? (db.getCancellationRequests() || []) : [];

  const client = clients.find(c => c.companyId === companyId || c.tenantId === companyId);
  if (!client) return { ok: false, statusCode: 404, message: 'Client record not found.' };

  if (idempotencyKey) {
    const dup = requests.find(r => r.idempotencyKey === idempotencyKey);
    if (dup) return { ok: true, duplicate: true, request: dup };
  }

  const subIdx = subs.findIndex(s =>
    (s.id === client.currentSubscriptionId || s.companyId === companyId) &&
    [SUBSCRIPTION_STATUSES.ACTIVE, SUBSCRIPTION_STATUSES.TRIAL, SUBSCRIPTION_STATUSES.NON_RENEWING].includes(s.status)
  );
  if (subIdx === -1) {
    return { ok: false, statusCode: 409, message: 'No active or trial subscription found to cancel.' };
  }

  const targetSub = subs[subIdx];
  const existingOpen = requests.find(r =>
    r.subscriptionId === targetSub.id &&
    ['Cancellation Requested', 'Cancellation Scheduled'].includes(r.cancellationStatus)
  );
  if (existingOpen) {
    return { ok: true, duplicate: true, message: 'A cancellation request is already open for this subscription.', request: existingOpen };
  }

  const nowIso = new Date().toISOString();
  const effectiveDate = targetSub.expiryDate || nowIso.slice(0, 10);
  const reqRecord = {
    id: 'creq-' + crypto.randomBytes(5).toString('hex'),
    clientId: client.id,
    tenantId: companyId,
    companyId,
    companyName: client.companyName || '',
    subscriptionId: targetSub.id,
    planName: targetSub.planName,
    reason: cleanReason,
    requestedDate: nowIso,
    effectiveDate,
    cancellationStatus: SUBSCRIPTION_STATUSES.CANCELLATION_REQUESTED,
    refundStatus: targetSub.paymentId ? 'Eligible for Review' : 'Not Applicable',
    refundAmount: 0,
    refundRef: null,
    administrativeAction: null,
    adminNotes: '',
    actionPerformedBy: requestedBy || client.email || 'Cinema Owner',
    idempotencyKey: idempotencyKey || null,
    createdAt: nowIso,
    updatedAt: nowIso
  };

  requests.unshift(reqRecord);
  db.saveCancellationRequests(requests);

  subs[subIdx] = {
    ...targetSub,
    status: SUBSCRIPTION_STATUSES.CANCELLATION_REQUESTED,
    updatedAt: nowIso
  };
  db.saveSubscriptions(subs);

  const cmpIdx = companies.findIndex(c => c.id === companyId);
  if (cmpIdx >= 0) {
    companies[cmpIdx].subscription = {
      ...(companies[cmpIdx].subscription || {}),
      status: SUBSCRIPTION_STATUSES.CANCELLATION_REQUESTED
    };
    db.saveCompanies(companies);
  }

  safeAudit(reqRecord.actionPerformedBy, 'SUBSCRIPTION_CANCELLATION_REQUESTED', `${client.companyName} (${targetSub.id})`, {
    requestId: reqRecord.id,
    reason: cleanReason,
    effectiveDate
  });
  safeNotify(
    'subscription_cancellation_requested',
    `Cancellation Requested: ${client.companyName}`,
    `${client.ownerName || client.email} requested cancellation for ${targetSub.planName}. Reason: ${cleanReason}`,
    { email: client.email, companyId },
    { requestId: reqRecord.id, subscriptionId: targetSub.id }
  );

  return { ok: true, request: reqRecord, subscription: subs[subIdx] };
}

function disableAutoRenewal({ companyId, requestedBy, reason = '' }) {
  if (!companyId) return { ok: false, statusCode: 400, message: 'Company ID is required.' };
  recoverAndBackfillRecords();
  const subs = db.getSubscriptions();
  const clients = db.getClients();
  const companies = db.getCompanies() || [];

  const client = clients.find(c => c.companyId === companyId || c.tenantId === companyId);
  const subIdx = subs.findIndex(s =>
    ((client && s.id === client.currentSubscriptionId) || s.companyId === companyId) &&
    [SUBSCRIPTION_STATUSES.ACTIVE, SUBSCRIPTION_STATUSES.TRIAL].includes(s.status)
  );
  if (subIdx === -1) return { ok: false, statusCode: 409, message: 'No active subscription found.' };

  const nowIso = new Date().toISOString();
  subs[subIdx] = {
    ...subs[subIdx],
    autoRenew: false,
    status: SUBSCRIPTION_STATUSES.NON_RENEWING,
    updatedAt: nowIso
  };
  db.saveSubscriptions(subs);

  const cmpIdx = companies.findIndex(c => c.id === companyId);
  if (cmpIdx >= 0) {
    companies[cmpIdx].subscription = {
      ...(companies[cmpIdx].subscription || {}),
      autoRenew: false,
      status: SUBSCRIPTION_STATUSES.NON_RENEWING
    };
    db.saveCompanies(companies);
  }

  safeAudit(requestedBy || (client && client.email) || 'Cinema Owner', 'SUBSCRIPTION_AUTO_RENEWAL_DISABLED', `${companyId}/${subs[subIdx].id}`, {
    reason: String(reason || '').trim(),
    validTill: subs[subIdx].expiryDate
  });
  safeNotify(
    'subscription_non_renewing',
    `Auto-Renewal Disabled: ${subs[subIdx].companyName || companyId}`,
    `Auto-renewal disabled. Access remains active until ${subs[subIdx].expiryDate || 'end of paid period'}.`,
    { email: client && client.email, companyId },
    { subscriptionId: subs[subIdx].id }
  );

  return { ok: true, subscription: subs[subIdx], message: `Auto-renewal disabled. Access remains active until ${subs[subIdx].expiryDate || 'the end of your paid period'}.` };
}

function processCancellationRequest({ requestId, decision, effectiveDate, adminNotes = '', actor = 'SaaS Owner' }) {
  const requests = db.getCancellationRequests ? (db.getCancellationRequests() || []) : [];
  const idx = requests.findIndex(r => r.id === requestId);
  if (idx === -1) return { ok: false, statusCode: 404, message: 'Cancellation request not found.' };

  const reqRec = requests[idx];
  const dec = String(decision || '').toLowerCase();
  if (!['schedule', 'cancel_now', 'reject'].includes(dec)) {
    return { ok: false, statusCode: 400, message: 'Decision must be schedule, cancel_now, or reject.' };
  }

  const subs = db.getSubscriptions();
  const clients = db.getClients();
  const companies = db.getCompanies() || [];
  const nowIso = new Date().toISOString();

  const subIdx = subs.findIndex(s => s.id === reqRec.subscriptionId);
  const cIdx = clients.findIndex(c => c.id === reqRec.clientId);
  const cmpIdx = companies.findIndex(c => c.id === reqRec.companyId);

  let nextSubStatus = SUBSCRIPTION_STATUSES.ACTIVE;
  let nextCancelStatus = SUBSCRIPTION_STATUSES.CANCELLATION_SCHEDULED;
  let finalEffectiveDate = effectiveDate || reqRec.effectiveDate || (subIdx >= 0 ? subs[subIdx].expiryDate : nowIso.slice(0, 10));

  if (dec === 'schedule') {
    nextSubStatus = SUBSCRIPTION_STATUSES.CANCELLATION_SCHEDULED;
    nextCancelStatus = SUBSCRIPTION_STATUSES.CANCELLATION_SCHEDULED;
  } else if (dec === 'cancel_now') {
    nextSubStatus = SUBSCRIPTION_STATUSES.CANCELLED;
    nextCancelStatus = SUBSCRIPTION_STATUSES.CANCELLED;
    finalEffectiveDate = nowIso.slice(0, 10);
  } else if (dec === 'reject') {
    nextSubStatus = SUBSCRIPTION_STATUSES.ACTIVE;
    nextCancelStatus = 'Rejected';
  }

  requests[idx] = {
    ...reqRec,
    cancellationStatus: nextCancelStatus,
    effectiveDate: finalEffectiveDate,
    administrativeAction: dec,
    adminNotes: String(adminNotes || '').trim(),
    actionPerformedBy: actor,
    updatedAt: nowIso
  };
  db.saveCancellationRequests(requests);

  if (subIdx >= 0) {
    subs[subIdx] = {
      ...subs[subIdx],
      status: nextSubStatus,
      autoRenew: dec === 'reject' ? (subs[subIdx].autoRenew !== false) : false,
      updatedAt: nowIso
    };
    db.saveSubscriptions(subs);
  }

  if (cIdx >= 0) {
    clients[cIdx].accountStatus = dec === 'cancel_now' ? SUBSCRIPTION_STATUSES.CANCELLED : (dec === 'reject' ? 'Active' : clients[cIdx].accountStatus);
    clients[cIdx].updatedAt = nowIso;
    db.saveClients(clients);
  }

  if (cmpIdx >= 0) {
    companies[cmpIdx].subscription = {
      ...(companies[cmpIdx].subscription || {}),
      status: nextSubStatus,
      autoRenew: dec === 'reject'
    };
    db.saveCompanies(companies);
  }

  safeAudit(actor, `CANCELLATION_DECISION_${dec.toUpperCase()}`, `${reqRec.companyName} (${reqRec.id})`, {
    subscriptionId: reqRec.subscriptionId,
    effectiveDate: finalEffectiveDate,
    adminNotes
  });
  safeNotify(
    'subscription_cancellation_processed',
    `Cancellation ${nextCancelStatus}: ${reqRec.companyName}`,
    `Your cancellation request (${reqRec.id}) is now ${nextCancelStatus} (Effective: ${finalEffectiveDate}).`,
    { email: cIdx >= 0 ? clients[cIdx].email : '', companyId: reqRec.companyId },
    { requestId: reqRec.id, status: nextCancelStatus }
  );

  return { ok: true, request: requests[idx], subscription: subIdx >= 0 ? subs[subIdx] : null };
}

function processSubscriptionRefund({ requestId, subscriptionId, refundAmount, refundRef, actor = 'SaaS Owner', idempotencyKey = null }) {
  const requests = db.getCancellationRequests ? (db.getCancellationRequests() || []) : [];
  const subs = db.getSubscriptions();

  const rIdx = requestId ? requests.findIndex(r => r.id === requestId) : -1;
  const targetSubId = subscriptionId || (rIdx >= 0 ? requests[rIdx].subscriptionId : null);
  const sIdx = subs.findIndex(s => s.id === targetSubId);
  if (sIdx === -1) return { ok: false, statusCode: 404, message: 'Subscription record not found.' };

  const sub = subs[sIdx];
  if (rIdx >= 0 && requests[rIdx].refundStatus === 'Processed') {
    return { ok: true, duplicate: true, message: 'Refund already processed for this request.', request: requests[rIdx] };
  }
  if (idempotencyKey && sub.refundIdempotencyKey === idempotencyKey) {
    return { ok: true, duplicate: true, message: 'Duplicate refund request ignored.', subscription: sub };
  }

  const paidAmount = parseNumericAmount(sub.finalPayableAmount || sub.subscriptionAmount);
  const requestedAmt = parseNumericAmount(refundAmount);
  if (paidAmount <= 0 || requestedAmt <= 0 || requestedAmt > paidAmount) {
    return { ok: false, statusCode: 400, message: `Refund amount must be between ₹1 and verified paid amount (₹${paidAmount}).` };
  }
  const cleanRef = String(refundRef || '').trim();
  if (!cleanRef) {
    return { ok: false, statusCode: 400, message: 'Verified gateway or bank refund reference (refundRef) is required.' };
  }

  const nowIso = new Date().toISOString();
  subs[sIdx] = {
    ...sub,
    refundStatus: 'Processed',
    refundAmount: requestedAmt,
    refundRef: cleanRef,
    refundIdempotencyKey: idempotencyKey || null,
    updatedAt: nowIso
  };
  db.saveSubscriptions(subs);

  if (rIdx >= 0) {
    requests[rIdx] = {
      ...requests[rIdx],
      refundStatus: 'Processed',
      refundAmount: requestedAmt,
      refundRef: cleanRef,
      updatedAt: nowIso
    };
    db.saveCancellationRequests(requests);
  }

  safeAudit(actor, 'SUBSCRIPTION_REFUND_PROCESSED', `${sub.companyName} (${sub.id})`, {
    refundAmount: requestedAmt,
    refundRef: cleanRef,
    paymentId: sub.paymentId
  });
  safeNotify(
    'subscription_refund_processed',
    `Refund Processed: ₹${requestedAmt}`,
    `Refund of ₹${requestedAmt} (Ref: ${cleanRef}) has been recorded for ${sub.companyName}.`,
    { companyId: sub.companyId },
    { subscriptionId: sub.id, refundRef: cleanRef }
  );

  return { ok: true, subscription: subs[sIdx], request: rIdx >= 0 ? requests[rIdx] : null };
}

function setTenantLifecycleState({ companyId, action, reason = '', adminNotes = '', actor = 'SaaS Owner' }) {
  if (!companyId) return { ok: false, statusCode: 400, message: 'Company ID is required.' };
  const act = String(action || '').toLowerCase();
  if (!['suspend', 'deactivate', 'reactivate'].includes(act)) {
    return { ok: false, statusCode: 400, message: 'Action must be suspend, deactivate, or reactivate.' };
  }

  recoverAndBackfillRecords();
  const companies = db.getCompanies() || [];
  const clients = db.getClients();
  const subs = db.getSubscriptions();
  const cmpIdx = companies.findIndex(c => c.id === companyId);
  if (cmpIdx === -1) return { ok: false, statusCode: 404, message: 'Company / tenant not found.' };

  const nowIso = new Date().toISOString();
  const cIdx = clients.findIndex(c => c.companyId === companyId || c.tenantId === companyId);
  const sIdx = subs.findIndex(s => (cIdx >= 0 && s.id === clients[cIdx].currentSubscriptionId) || s.companyId === companyId);

  let cmpStatus = 'active';
  let clientStatus = 'Active';
  let subStatus = SUBSCRIPTION_STATUSES.ACTIVE;
  if (act === 'suspend') {
    cmpStatus = 'suspended';
    clientStatus = SUBSCRIPTION_STATUSES.SUSPENDED;
    subStatus = SUBSCRIPTION_STATUSES.SUSPENDED;
  } else if (act === 'deactivate') {
    cmpStatus = 'deactivated';
    clientStatus = SUBSCRIPTION_STATUSES.DEACTIVATED;
    subStatus = SUBSCRIPTION_STATUSES.CANCELLED;
  }

  companies[cmpIdx].status = cmpStatus;
  companies[cmpIdx].subscription = {
    ...(companies[cmpIdx].subscription || {}),
    status: subStatus
  };
  db.saveCompanies(companies);

  if (cIdx >= 0) {
    clients[cIdx].accountStatus = clientStatus;
    clients[cIdx].adminNotes = String(adminNotes || clients[cIdx].adminNotes || '').trim();
    clients[cIdx].updatedAt = nowIso;
    db.saveClients(clients);
  }
  if (sIdx >= 0) {
    subs[sIdx] = {
      ...subs[sIdx],
      status: subStatus,
      updatedAt: nowIso
    };
    db.saveSubscriptions(subs);
  }

  safeAudit(actor, `TENANT_${act.toUpperCase()}`, `${companies[cmpIdx].name} (${companyId})`, { reason, adminNotes });
  safeNotify(
    `tenant_${act}`,
    `Account ${clientStatus}: ${companies[cmpIdx].name}`,
    `Your cinema account status has been updated to ${clientStatus}${reason ? ' — ' + reason : ''}.`,
    { email: companies[cmpIdx].adminEmail, companyId },
    { companyId, status: clientStatus }
  );

  return {
    ok: true,
    companyStatus: cmpStatus,
    accountStatus: clientStatus,
    subscriptionStatus: subStatus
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
  getSaaSClientDetails,
  submitCancellationRequest,
  disableAutoRenewal,
  processCancellationRequest,
  processSubscriptionRefund,
  setTenantLifecycleState
};
