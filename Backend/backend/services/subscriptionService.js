const { getCompanies, saveCompanies, getSubscriptions, saveSubscriptions, getClients, saveClients } = require('../database/db');
const clientSubscriptionService = require('./clientSubscriptionService');

function getSubscription(companyId) {
  const companies = getCompanies();
  const company = companyId
    ? companies.find(c => c.id === companyId)
    : companies[0];

  if (!company) {
    return {
      planName: 'No Active Subscription',
      amountPaid: '₹0',
      paidDate: '—',
      validTill: '—',
      nextDueDate: '—',
      billingCycle: '—',
      paymentMethod: '—',
      status: 'Inactive'
    };
  }

  return company.subscription || {
    planName: 'No Active Subscription',
    amountPaid: '₹0',
    paidDate: '—',
    validTill: '—',
    nextDueDate: '—',
    billingCycle: '—',
    paymentMethod: '—',
    status: 'Inactive'
  };
}

function updateSubscription(companyId, updateData) {
  const companies = getCompanies();
  const resolvedCompanyId = companyId || (updateData && updateData.companyId) || null;
  const targetIdx = resolvedCompanyId
    ? companies.findIndex(c => c.id === resolvedCompanyId)
    : 0;

  if (targetIdx === -1 || !companies[targetIdx]) {
    return { ok: false, message: 'Company not found' };
  }

  const cleanUpdate = { ...(updateData || {}) };
  delete cleanUpdate.companyId;

  companies[targetIdx].subscription = {
    ...(companies[targetIdx].subscription || {}),
    ...cleanUpdate
  };

  saveCompanies(companies);

  try {
    const cmp = companies[targetIdx];
    const sub = cmp.subscription;
    clientSubscriptionService.createSubscriptionRecord({
      companyId: cmp.id,
      companyName: cmp.name || '',
      ownerName: cmp.ownerName || cmp.adminUsername || '',
      email: cmp.adminEmail || '',
      mobile: cmp.phone || '',
      address: cmp.address || '',
      gstin: cmp.gstin || '',
      planName: sub.planName,
      billingCycle: sub.billingCycle,
      screensCount: (Array.isArray(cmp.branches) && cmp.branches[0] && (cmp.branches[0].screensCount || cmp.branches[0].screens)) || 1,
      subscriptionAmount: 0,
      gstAmount: 0,
      finalPayableAmount: 0,
      startDate: todayStr,
      expiryDate: expiryStr,
      trialStartDate: todayStr,
      trialEndDate: expiryStr,
      paymentMethod: sub.paymentMethod,
      paymentVerificationStatus: 'Verified',
      status: 'Trial',
      isFreeTrial: true,
      eventType: 'trial',
      idempotencyKey: `trial_${cmp.id}_${todayStr}`
    });
  } catch (_) {}

  return { ok: true, subscription: companies[targetIdx].subscription };
}

function activateFreeTrial(companyId, options = {}) {
  const companies = getCompanies();
  const targetIdx = companyId
    ? companies.findIndex(c => c.id === companyId)
    : 0;

  if (targetIdx === -1 || !companies[targetIdx]) {
    return { ok: false, statusCode: 404, message: 'Company not found' };
  }

  const existing = companies[targetIdx].subscription || {};
  if (existing.promoOfferActive || existing.isFreeTrial) {
    return { ok: false, statusCode: 409, message: 'The 2 Months Free promotional offer is already active on this account.' };
  }
  if (existing.promoUsed) {
    return { ok: false, statusCode: 409, message: 'The 2 Months Free promotional offer has already been used for this account.' };
  }

  const now = new Date();
  const expiry = new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000);
  const todayStr = now.toISOString().slice(0, 10);
  const expiryStr = expiry.toISOString().slice(0, 10);

  companies[targetIdx].subscription = {
    ...existing,
    planName: options.planName || existing.planName || '4 Screen Multiplex Pro (2 Months Free)',
    amountPaid: existing.amountPaid && existing.amountPaid !== '₹0' ? existing.amountPaid : '₹0',
    paidDate: existing.paidDate && existing.paidDate !== '—' ? existing.paidDate : todayStr,
    validTill: expiryStr,
    nextDueDate: expiryStr,
    billingCycle: existing.amountPaid && existing.amountPaid !== '₹0' ? existing.billingCycle : '2 Months Free Trial',
    paymentMethod: existing.paymentMethod && existing.paymentMethod !== '—' ? existing.paymentMethod : 'Promotional Trial (2 Months Free)',
    status: 'Active',
    isFreeTrial: !(existing.amountPaid && existing.amountPaid !== '₹0'),
    promoOfferActive: true,
    promoOfferLabel: '2 Months Free',
    promoStatus: 'Active',
    promoUsed: true,
    promoActivatedAt: now.toISOString(),
    promoCancelledAt: null
  };

  saveCompanies(companies);

  try {
    const cmp = companies[targetIdx];
    const sub = cmp.subscription;
    clientSubscriptionService.createSubscriptionRecord({
      companyId: cmp.id,
      companyName: cmp.name || '',
      ownerName: cmp.ownerName || cmp.adminUsername || '',
      email: cmp.adminEmail || '',
      mobile: cmp.phone || '',
      address: cmp.address || '',
      gstin: cmp.gstin || '',
      planName: sub.planName,
      billingCycle: sub.billingCycle,
      screensCount: (Array.isArray(cmp.branches) && cmp.branches[0] && (cmp.branches[0].screensCount || cmp.branches[0].screens)) || 1,
      subscriptionAmount: 0,
      gstAmount: 0,
      finalPayableAmount: 0,
      startDate: todayStr,
      expiryDate: expiryStr,
      trialStartDate: todayStr,
      trialEndDate: expiryStr,
      paymentMethod: sub.paymentMethod,
      paymentVerificationStatus: 'Verified',
      status: 'Trial',
      isFreeTrial: true,
      eventType: 'trial',
      idempotencyKey: `trial_${cmp.id}_${todayStr}`
    });
  } catch (_) {}

  return { ok: true, subscription: companies[targetIdx].subscription };
}

function cancelSubscription(companyId, options = {}) {
  const companies = getCompanies();
  const targetIdx = companyId
    ? companies.findIndex(c => c.id === companyId)
    : 0;

  if (targetIdx === -1 || !companies[targetIdx]) {
    return { ok: false, statusCode: 404, message: 'Company not found' };
  }

  const existing = companies[targetIdx].subscription || {};
  const mode = String(options.mode || 'promo').toLowerCase();
  const nowIso = new Date().toISOString();
  const reason = String(options.reason || '').trim();

  if (mode === 'promo') {
    const hasPromo = Boolean(
      existing.promoOfferActive ||
      existing.isFreeTrial ||
      String(existing.billingCycle || '').toLowerCase().includes('free') ||
      String(existing.planName || '').toLowerCase().includes('free') ||
      existing.amountPaid === '₹0'
    );
    if (!hasPromo || existing.promoStatus === 'Cancelled') {
      return { ok: false, statusCode: 400, message: 'No active 2 Months Free offer found to cancel.' };
    }
    const isStandaloneFree = Boolean(existing.isFreeTrial || existing.amountPaid === '₹0');
    companies[targetIdx].subscription = {
      ...existing,
      promoOfferActive: false,
      promoStatus: 'Cancelled',
      promoCancelledAt: nowIso,
      isFreeTrial: false,
      cancellationReason: reason || 'Cancelled 2 Months Free promotional offer',
      status: isStandaloneFree ? 'Cancelled' : (existing.status || 'Active')
    };
    saveCompanies(companies);
    return {
      ok: true,
      message: isStandaloneFree
        ? '2 Months Free trial cancelled and subscription deactivated.'
        : '2 Months Free promotional offer deactivated. Paid billing records preserved.',
      subscription: companies[targetIdx].subscription
    };
  }

  if (existing.status === 'Cancelled' || existing.status === 'Inactive') {
    return { ok: false, statusCode: 409, message: 'Subscription is already cancelled or inactive.' };
  }

  companies[targetIdx].subscription = {
    ...existing,
    status: 'Cancelled',
    promoOfferActive: false,
    promoStatus: existing.promoOfferActive ? 'Cancelled' : (existing.promoStatus || 'None'),
    cancelledAt: nowIso,
    cancellationReason: reason || 'Deactivated by account owner'
  };

  saveCompanies(companies);

  try {
    const cmp = companies[targetIdx];
    const subs = getSubscriptions();
    const sIdx = subs.findIndex(s => s.companyId === cmp.id && (s.status === 'Active' || s.status === 'Trial'));
    if (sIdx >= 0) {
      subs[sIdx] = {
        ...subs[sIdx],
        status: 'Cancelled',
        updatedAt: nowIso
      };
      saveSubscriptions(subs);
      const clients = getClients();
      const cIdx = clients.findIndex(c => c.companyId === cmp.id);
      if (cIdx >= 0) {
        clients[cIdx].accountStatus = 'Cancelled';
        clients[cIdx].updatedAt = nowIso;
        saveClients(clients);
      }
    }
  } catch (_) {}

  return {
    ok: true,
    message: 'Subscription deactivated. Historical payment & invoice records have been preserved.',
    subscription: companies[targetIdx].subscription
  };
}

module.exports = {
  getSubscription,
  updateSubscription,
  activateFreeTrial,
  cancelSubscription
};
