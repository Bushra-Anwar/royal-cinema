const { getCompanies, saveCompanies, getInvoices, saveInvoices } = require('../database/db');

function calculateDaysRemaining(validTillStr) {
  if (!validTillStr) return 0;
  const target = new Date(validTillStr).getTime();
  const diffDays = Math.ceil((target - Date.now()) / (1000 * 60 * 60 * 24));
  return diffDays;
}

function getCompanyBranches(companyId) {
  const companies = getCompanies();
  const c = companyId ? companies.find(x => x.id === companyId) : companies[0];
  if (!c) return { ok: false, message: 'Company not found', branches: [] };

  const branches = (c.branches || []).map(b => {
    const daysLeft = calculateDaysRemaining(b.subscription?.validTill);
    const isExpired = daysLeft <= 0;
    return {
      ...b,
      daysRemaining: daysLeft,
      isExpired,
      effectiveStatus: isExpired ? 'Expired' : (b.status || 'Active')
    };
  });

  return {
    ok: true,
    companyId: c.id,
    companyName: c.name,
    branches
  };
}

function resolveCompanyScreenLimit(c) {
  if (!c) return 1;
  const explicit = Number(
    c.screenLimit ??
    c.maxScreens ??
    c.subscription?.screenLimit ??
    c.subscription?.maxScreens ??
    c.subscription?.screenCount ??
    c.screens
  );
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  const pn = String(c.subscription?.planName || c.planName || '').toLowerCase();
  if (pn.includes('single') || pn.includes('starter') || pn.includes('1 screen')) return 1;
  if (pn.includes('twin') || pn.includes('2 screen') || pn.includes('professional')) return 2;
  if (pn.includes('4 screen') || pn.includes('four')) return 4;
  return 1;
}

function addBranch(companyId, branchData) {
  const name = String(branchData.name || branchData.branchName || '').trim();
  const { city, state, screensCount, planName, billingCycle } = branchData;
  if (!name || !city) {
    return { ok: false, statusCode: 400, message: 'Branch name and city are required.' };
  }

  const companies = getCompanies();
  const c = companyId ? companies.find(x => x.id === companyId) : companies[0];
  if (!c) return { ok: false, message: 'Company not found' };

  if (!Array.isArray(c.branches)) c.branches = [];
  const dup = c.branches.find(b => String(b.name || '').trim().toLowerCase() === name.trim().toLowerCase());
  if (dup) {
    return { ok: false, message: `Branch "${name.trim()}" already exists for this cinema.` };
  }

  const branchId = 'br-' + Date.now().toString().slice(-6);
  const selectedPlan = planName || 'Single Screen';
  const cycle = billingCycle || 'Yearly';

  const priceMap = {
    'Starter': { Monthly: '₹2,999', Yearly: '₹35,000', screens: 1, devices: 2 },
    'Single Screen': { Monthly: '₹2,999', Yearly: '₹35,000', screens: 1, devices: 2 },
    'Professional': { Monthly: '₹5,000', Yearly: '₹60,000', screens: 2, devices: 4 },
    'Twin Multiplex': { Monthly: '₹5,000', Yearly: '₹60,000', screens: 2, devices: 4 },
    'Enterprise': { Monthly: 'Custom', Yearly: 'Custom', screens: 4, devices: 8 }
  };

  const numScreens = Math.max(1, Math.min(30, parseInt(screensCount, 10) || (priceMap[selectedPlan]?.screens || 1)));
  const purchasedLimit = resolveCompanyScreenLimit(c);
  const currentScreens = c.branches.reduce((sum, b) => sum + Number(b.screensCount || b.screens || 1), 0);
  if (currentScreens + numScreens > purchasedLimit) {
    return {
      ok: false,
      statusCode: 403,
      code: 'SCREEN_LIMIT_EXCEEDED',
      limit: purchasedLimit,
      currentScreens,
      message: `Your current subscription allows only ${purchasedLimit} screen(s). Upgrade your plan to add more screens and continue.`
    };
  }
  const planInfo = priceMap[selectedPlan] || {
    Monthly: `₹${(numScreens * 850).toLocaleString('en-IN')}`,
    Yearly: `₹${(numScreens * 8500).toLocaleString('en-IN')}`,
    screens: numScreens,
    devices: numScreens * 2
  };
  const amount = planInfo[cycle] || planInfo.Yearly;
  const validDurationMs = cycle === 'Yearly' ? 365 * 24 * 3600 * 1000 : 30 * 24 * 3600 * 1000;
  const validTill = new Date(Date.now() + validDurationMs).toISOString().slice(0, 10);
  const newBranch = {
    id: branchId,
    branchId,
    name: name.trim(),
    branchName: name.trim(),
    city: city.trim(),
    state: (state || 'Gujarat').trim(),
    screensCount: numScreens,
    screens: numScreens,
    screenNames: Array.from({ length: numScreens }, (_, i) => `Screen ${i + 1}`),
    branchAdmin: `${name.toLowerCase().replace(/[^a-z0-9]/g, '')}_admin@${c.name.toLowerCase().replace(/[^a-z0-9]/g, '')}.in`,
    status: 'active',
    subscription: {
      planName: selectedPlan === 'Custom' ? `Custom (${numScreens} Screens)` : selectedPlan,
      billingCycle: cycle,
      amountPaid: amount,
      paidDate: new Date().toISOString().slice(0, 10),
      validTill: validTill,
      status: 'Active',
      devicesLimit: planInfo.devices || (numScreens * 2)
    },
    devices: [
      { id: 'dev-' + Date.now().toString().slice(-4), name: 'Box Office Counter 01', lastActive: 'Just registered', status: 'Active' }
    ]
  };

  c.branches.push(newBranch);
  c.screens = c.branches.reduce((sum, b) => sum + Number(b.screensCount || 1), 0);
  saveCompanies(companies);

  try {
    if (typeof db.getCinemaScreens === 'function' && typeof db.saveCinemaScreens === 'function') {
      const allScreens = db.getCinemaScreens() || [];
      const existingForBranch = allScreens.filter(s => s && s.companyId === c.id && s.branchId === newBranch.id);
      if (existingForBranch.length < numScreens) {
        const nowIso = new Date().toISOString();
        for (let i = existingForBranch.length + 1; i <= numScreens; i++) {
          allScreens.push({
            id: `scr_${Date.now().toString(36)}_${i}_${Math.random().toString(36).slice(2, 5)}`,
            companyId: c.id,
            branchId: newBranch.id,
            branchName: newBranch.name,
            name: `Screen ${i}`,
            screenNumber: i,
            auditoriumType: 'Standard',
            technology: '4K Laser',
            totalCapacity: 100,
            description: `Screen ${i} at ${newBranch.name}`,
            status: 'PUBLISHED',
            layout: { rows: [], categoryPrices: { Recliner: 450, Gold: 300, Silver: 200, Premium: 350, Standard: 180 }, aisleGap: 18 },
            createdAt: nowIso,
            updatedAt: nowIso
          });
        }
        db.saveCinemaScreens(allScreens);
      }
    }
  } catch (_) {}

  // Generate automated invoice for new branch
  const invoices = getInvoices();
  const subtotalVal = cycle === 'Yearly' ? (selectedPlan === 'Enterprise' ? 21185.59 : selectedPlan === 'Professional' ? 14405.93 : 8473.73) : (parseFloat(amount.replace(/[^0-9.]/g, '')) * 0.82);
  const gstVal = subtotalVal * 0.09;
  invoices.unshift({
    invoiceNumber: 'RC-INV-' + Date.now().toString().slice(-6),
    companyName: c.name,
    branchName: newBranch.name,
    branchId: newBranch.id,
    date: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
    dueDate: validTill,
    plan: `${selectedPlan} (${newBranch.screensCount} Screens)`,
    cycle,
    subtotal: subtotalVal,
    cgst: gstVal,
    sgst: gstVal,
    total: parseFloat(amount.replace(/[^0-9.]/g, '')),
    status: 'Paid',
    paymentMethod: 'UPI / Online Checkout',
    sacCode: '999632',
    gstin: '24AAAPC1234H1ZV'
  });
  saveInvoices(invoices);

  return {
    ok: true,
    message: `Branch "${newBranch.name}" created successfully with ${newBranch.screensCount} Screens under ${selectedPlan} plan!`,
    branch: newBranch
  };
}

function renewBranchSubscription(companyId, branchId, renewData = {}) {
  const companies = getCompanies();
  const c = companyId ? companies.find(x => x.id === companyId) : companies[0];
  if (!c) return { ok: false, message: 'Company not found' };

  const b = (c.branches || []).find(x => x.id === branchId);
  if (!b) return { ok: false, message: 'Branch not found' };

  const cycle = renewData.billingCycle || b.subscription?.billingCycle || 'Yearly';
  const durationMs = cycle === 'Yearly' ? 365 * 24 * 3600 * 1000 : 30 * 24 * 3600 * 1000;

  const currentValid = b.subscription?.validTill ? new Date(b.subscription.validTill).getTime() : 0;
  const baseTime = (currentValid > Date.now()) ? currentValid : Date.now();
  const newValidTill = new Date(baseTime + durationMs).toISOString().slice(0, 10);

  b.subscription = {
    ...(b.subscription || {}),
    billingCycle: cycle,
    paidDate: new Date().toISOString().slice(0, 10),
    validTill: newValidTill,
    status: 'Active'
  };
  b.status = 'active';

  // Reactivate devices
  (b.devices || []).forEach(d => { d.status = 'Active'; });

  saveCompanies(companies);

  // Generate Renewal Invoice
  const invoiceNum = 'RC-INV-' + Date.now().toString().slice(-6);
  const invoices = getInvoices();
  invoices.unshift({
    invoiceNumber: invoiceNum,
    companyId: c.id,
    companyName: c.name,
    branchName: b.name,
    branchId: b.id,
    date: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
    dueDate: newValidTill,
    plan: `${b.subscription.planName} (${b.screensCount} Screens)`,
    cycle,
    total: parseFloat((b.subscription.amountPaid || '35000').replace(/[^0-9.]/g, '')),
    status: 'Paid',
    paymentMethod: 'Instant Renewal (UPI / Card)',
    sacCode: '999632',
    gstin: c.gstin || ''
  });
  saveInvoices(invoices);

  try {
    const clientSubscriptionService = require('./clientSubscriptionService');
    clientSubscriptionService.createSubscriptionRecord({
      companyId: c.id,
      companyName: c.name,
      email: c.adminEmail || '',
      branchId: b.id,
      branchName: b.name,
      planName: b.subscription.planName,
      billingCycle: cycle,
      screensCount: parseInt(b.screensCount, 10) || 1,
      subscriptionAmount: b.subscription.amountPaid || '35000',
      gstAmount: 0,
      finalPayableAmount: b.subscription.amountPaid || '35000',
      startDate: b.subscription.paidDate,
      expiryDate: newValidTill,
      paymentId: renewData.paymentId || null,
      paymentRef: invoiceNum,
      paymentMethod: 'Instant Renewal (UPI / Card)',
      paymentVerificationStatus: 'Verified',
      status: 'Active',
      eventType: 'renewal'
    });
  } catch (_) {}

  return {
    ok: true,
    message: `Subscription for branch "${b.name}" renewed successfully! Valid till ${newValidTill}.`,
    branch: b
  };
}

function upgradeBranchPlan(companyId, branchId, newPlanName) {
  const companies = getCompanies();
  const c = companyId ? companies.find(x => x.id === companyId) : companies[0];
  if (!c) return { ok: false, message: 'Company not found' };

  const b = (c.branches || []).find(x => x.id === branchId);
  if (!b) return { ok: false, message: 'Branch not found' };

  const saasPricingService = require('./saasPricingService');
  const fourScreenPlan = saasPricingService.resolvePlan('four_screens');
  const fourScreenAmt = (fourScreenPlan && !fourScreenPlan.contactForPricing && Number(fourScreenPlan.annualPrice) > 60000)
    ? `₹${Number(fourScreenPlan.annualPrice).toLocaleString('en-IN')}`
    : null;
  if ((newPlanName === 'Enterprise' || newPlanName === 'Four Screens') && !fourScreenAmt) {
    return { ok: false, message: '4-Screen Enterprise pricing requires SaaS Owner approval (Contact for Pricing).' };
  }
  const planMap = {
    'Starter': { screens: 1, amountYearly: '₹35,000', devices: 2 },
    'Single Screen': { screens: 1, amountYearly: '₹35,000', devices: 2 },
    'Professional': { screens: 2, amountYearly: '₹60,000', devices: 4 },
    'Twin Multiplex': { screens: 2, amountYearly: '₹60,000', devices: 4 },
    'Enterprise': { screens: 4, amountYearly: fourScreenAmt || 'Contact for Pricing', devices: 8 },
    'Four Screens': { screens: 4, amountYearly: fourScreenAmt || 'Contact for Pricing', devices: 8 }
  };

  const target = planMap[newPlanName] || planMap['Enterprise'];
  b.subscription.planName = newPlanName;
  b.subscription.amountPaid = target.amountYearly;
  b.subscription.devicesLimit = target.devices;
  b.screensCount = target.screens;
  b.screens = Array.from({ length: target.screens }, (_, i) => `Audi ${i + 1}`);

  saveCompanies(companies);

  try {
    const clientSubscriptionService = require('./clientSubscriptionService');
    clientSubscriptionService.createSubscriptionRecord({
      companyId: c.id,
      companyName: c.name,
      email: c.adminEmail || '',
      branchId: b.id,
      branchName: b.name,
      planName: newPlanName,
      billingCycle: b.subscription?.billingCycle || 'Yearly',
      screensCount: target.screens,
      subscriptionAmount: target.amountYearly,
      gstAmount: 0,
      finalPayableAmount: target.amountYearly,
      startDate: new Date().toISOString().slice(0, 10),
      expiryDate: b.subscription?.validTill || new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString().slice(0, 10),
      paymentMethod: 'Plan Upgrade',
      paymentVerificationStatus: 'Verified',
      status: 'Active',
      eventType: 'upgrade'
    });
  } catch (_) {}

  return {
    ok: true,
    message: `Branch "${b.name}" successfully upgraded to ${newPlanName} (${target.screens} Screens, ${target.devices} Devices)!`,
    branch: b
  };
}

function registerCompanyWithBranch(data = {}) {
  const companies = getCompanies();
  const cName = data.companyName || 'Royal Cinema Group';
  let company = companies.find(c => String(c.name || '').toLowerCase() === cName.toLowerCase());

  if (!company) {
    company = {
      id: 'cmp-' + Math.random().toString(36).substr(2, 8),
      name: cName,
      status: 'active',
      adminEmail: data.ownerEmail || 'admin@royalcinema.in',
      adminPhone: data.ownerPhone || '+91 98765 43210',
      branches: []
    };
    companies.push(company);
  }

  if (!Array.isArray(company.branches)) company.branches = [];

  const bName = data.branchName || `${cName} — Flagship`;
  let branch = company.branches.find(b => String(b.name || '').toLowerCase() === bName.toLowerCase());

  const nextYear = new Date();
  nextYear.setFullYear(nextYear.getFullYear() + 1);
  const validTillStr = nextYear.toISOString().slice(0, 10);

  if (!branch) {
    branch = {
      id: 'br-' + Math.random().toString(36).substr(2, 8),
      name: bName,
      city: data.city || 'Ahmedabad',
      status: 'Active',
      subscription: {
        planName: data.planName || 'Professional Multiplex',
        billingCycle: data.billingCycle || 'Yearly',
        validTill: validTillStr,
        amountPaid: '₹60,000',
        screensAllowed: 4,
        devicesLimit: 4
      },
      screensCount: 4,
      screens: ['Screen 1 (Gold)', 'Screen 2 (Silver)', 'Screen 3 (IMAX)', 'Screen 4 (Executive)']
    };
    company.branches.push(branch);
  } else {
    branch.status = 'Active';
    branch.subscription = {
      ...(branch.subscription || {}),
      planName: data.planName || branch.subscription?.planName || 'Professional Multiplex',
      billingCycle: data.billingCycle || branch.subscription?.billingCycle || 'Yearly',
      validTill: validTillStr,
      status: 'Active'
    };
  }

  saveCompanies(companies);
  return { ok: true, company, branch };
}

function checkBranchAccess(companyId, branchId) {
  const companies = getCompanies();
  let c = companyId ? companies.find(x => x.id === companyId) : null;
  let b = null;

  if (c) {
    b = (c.branches || []).find(x => x.id === branchId || x.name === branchId);
  }

  if (!b) {
    // Search across all companies
    for (const comp of companies) {
      const found = (comp.branches || []).find(x => x.id === branchId || x.name === branchId);
      if (found) {
        c = comp;
        b = found;
        break;
      }
    }
  }

  if (!c || !b) {
    // Fallback to first company and its first branch if branchId was default
    c = c || companies[0];
    b = (c && c.branches && c.branches[0]) ? c.branches[0] : null;
  }

  if (!b) return { ok: false, allowed: false, message: 'Branch not found' };

  const daysLeft = calculateDaysRemaining(b.subscription?.validTill);
  const isExpired = daysLeft <= 0;

  if (isExpired || b.status === 'expired' || b.status === 'suspended') {
    return {
      ok: true,
      allowed: false,
      isExpired: true,
      branchId: b.id,
      branchName: b.name,
      validTill: b.subscription?.validTill,
      message: `Access Restricted: Subscription for "${b.name}" expired on ${b.subscription?.validTill || 'yesterday'}. Other branches remain active. Please renew in Client Portal.`
    };
  }

  return {
    ok: true,
    allowed: true,
    branchId: b.id,
    branchName: b.name,
    screensCount: b.screensCount,
    planName: b.subscription?.planName,
    daysRemaining: daysLeft
  };
}

function toggleBranchDevice(companyId, branchId, deviceId, options = {}) {
  const companies = getCompanies();
  const c = companies.find(x => x.id === companyId);
  if (!c) return { ok: false, statusCode: 404, message: 'Company not found.' };

  const b = (c.branches || []).find(br => br.id === branchId);
  if (!b) return { ok: false, statusCode: 404, message: 'Branch not found.' };

  const devices = Array.isArray(b.devices) ? b.devices : [];
  const d = devices.find(dev => dev.id === deviceId);
  if (!d) return { ok: false, statusCode: 404, message: 'Device not found in this branch.' };

  const currentStatus = String(d.status || 'Active');
  const requestedAction = String(options.action || '').toLowerCase();
  const targetStatus = requestedAction === 'activate'
    ? 'Active'
    : requestedAction === 'deactivate'
      ? 'Inactive'
      : (currentStatus === 'Active' ? 'Inactive' : 'Active');

  if (currentStatus === targetStatus) {
    return {
      ok: false,
      statusCode: 409,
      message: `Device "${d.name || d.id}" is already ${targetStatus}.`
    };
  }

  const devicesLimit = Number(b.subscription?.devicesLimit || 8);
  const activeCount = devices.filter(dev => String(dev.status || 'Active') === 'Active').length;
  if (targetStatus === 'Active' && activeCount >= devicesLimit) {
    return {
      ok: false,
      statusCode: 400,
      message: `Device seat limit reached (${activeCount}/${devicesLimit} active). Deactivate another device or upgrade your branch plan first.`
    };
  }

  const nowIso = new Date().toISOString();
  d.status = targetStatus;
  d.updatedAt = nowIso;
  if (targetStatus === 'Inactive') {
    d.deactivatedAt = nowIso;
    d.deactivatedBy = options.actorName || 'Admin';
  } else {
    d.lastActive = 'Reactivated just now';
    d.deactivatedAt = null;
  }

  saveCompanies(companies);

  const newActiveCount = devices.filter(dev => String(dev.status || 'Active') === 'Active').length;
  return {
    ok: true,
    message: `Device "${d.name || d.id}" is now ${targetStatus}.`,
    branchId: b.id,
    device: { ...d },
    activeDevicesCount: newActiveCount,
    devicesLimit
  };
}

function requestDeviceStatusChange(companyId, branchId, deviceId, options = {}) {
  const db = require('../database/db');
  const companies = getCompanies();
  const c = companies.find(x => x.id === companyId);
  if (!c) return { ok: false, statusCode: 404, message: 'Company not found.' };

  const b = (c.branches || []).find(br => br.id === branchId);
  if (!b) return { ok: false, statusCode: 404, message: 'Branch not found.' };

  const devices = Array.isArray(b.devices) ? b.devices : [];
  const d = devices.find(dev => dev.id === deviceId);
  if (!d) return { ok: false, statusCode: 404, message: 'Device not found in this branch.' };

  const currentStatus = String(d.status || 'Active');
  const requestedAction = String(options.action || '').toLowerCase() === 'activate'
    ? 'activate'
    : (String(options.action || '').toLowerCase() === 'deactivate'
      ? 'deactivate'
      : (currentStatus === 'Active' ? 'deactivate' : 'activate'));
  const targetStatus = requestedAction === 'activate' ? 'Active' : 'Inactive';

  if (currentStatus === targetStatus) {
    return { ok: false, statusCode: 409, message: `Device "${d.name || d.id}" is already ${targetStatus}.` };
  }

  const requests = db.getDeviceApprovalRequests ? (db.getDeviceApprovalRequests() || []) : [];
  const existingPending = requests.find(r =>
    r.companyId === companyId &&
    r.branchId === branchId &&
    r.deviceId === deviceId &&
    r.status === 'Pending Approval'
  );
  if (existingPending) {
    return {
      ok: true,
      pendingApproval: true,
      duplicate: true,
      message: `An approval request is already pending with the SaaS Owner for "${d.name || d.id}".`,
      request: existingPending,
      device: { ...d }
    };
  }

  const nowIso = new Date().toISOString();
  const reqId = 'devreq-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const reqRecord = {
    id: reqId,
    companyId: c.id,
    companyName: c.name || '',
    branchId: b.id,
    branchName: b.name || '',
    deviceId: d.id,
    deviceName: d.name || d.id,
    currentStatus,
    requestedAction,
    targetStatus,
    reason: String(options.reason || '').trim(),
    requestedBy: options.actorName || 'Client Manager',
    status: 'Pending Approval',
    adminNotes: '',
    processedBy: null,
    processedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso
  };

  requests.unshift(reqRecord);
  db.saveDeviceApprovalRequests(requests);

  // Mark pending approval metadata on device WITHOUT changing d.status
  d.pendingApprovalRequest = {
    requestId: reqId,
    requestedAction,
    targetStatus,
    status: 'Pending Approval',
    requestedAt: nowIso
  };
  d.lastRequestRejection = null;
  saveCompanies(companies);

  return {
    ok: true,
    pendingApproval: true,
    message: `Approval request (${requestedAction}) sent to SaaS Owner for "${d.name || d.id}". Device remains ${currentStatus} until approved.`,
    request: reqRecord,
    device: { ...d }
  };
}

function listDeviceApprovalRequests({ companyId = null, status = '' } = {}) {
  const db = require('../database/db');
  let list = db.getDeviceApprovalRequests ? (db.getDeviceApprovalRequests() || []) : [];
  if (companyId) {
    list = list.filter(r => r.companyId === companyId);
  }
  if (status && status !== 'all') {
    list = list.filter(r => String(r.status || '').toLowerCase() === String(status).toLowerCase());
  }
  return list.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

function processDeviceApprovalRequest(requestId, { decision, adminNotes = '', actor = 'SaaS Owner' } = {}) {
  const db = require('../database/db');
  const requests = db.getDeviceApprovalRequests ? (db.getDeviceApprovalRequests() || []) : [];
  const rIdx = requests.findIndex(r => r.id === requestId);
  if (rIdx === -1) return { ok: false, statusCode: 404, message: 'Device approval request not found.' };

  const reqRec = requests[rIdx];
  if (reqRec.status !== 'Pending Approval') {
    return { ok: false, statusCode: 409, message: `Request is already ${reqRec.status}.` };
  }

  const dec = String(decision || '').toLowerCase();
  if (!['approve', 'reject'].includes(dec)) {
    return { ok: false, statusCode: 400, message: 'Decision must be approve or reject.' };
  }

  const nowIso = new Date().toISOString();

  if (dec === 'approve') {
    const toggleRes = toggleBranchDevice(reqRec.companyId, reqRec.branchId, reqRec.deviceId, {
      action: reqRec.requestedAction,
      actorName: actor
    });
    if (!toggleRes || !toggleRes.ok) {
      return toggleRes || { ok: false, statusCode: 400, message: 'Failed to update device status.' };
    }
    const companies = getCompanies();
    const c = companies.find(x => x.id === reqRec.companyId);
    const b = c && (c.branches || []).find(br => br.id === reqRec.branchId);
    const d = b && (b.devices || []).find(dev => dev.id === reqRec.deviceId);
    if (d) {
      d.pendingApprovalRequest = null;
      d.lastRequestRejection = null;
      saveCompanies(companies);
    }

    requests[rIdx] = {
      ...reqRec,
      status: 'Approved',
      adminNotes: String(adminNotes || '').trim(),
      processedBy: actor,
      processedAt: nowIso,
      updatedAt: nowIso
    };
    db.saveDeviceApprovalRequests(requests);

    return {
      ok: true,
      message: `Approved ${reqRec.requestedAction} for "${reqRec.deviceName}". Device is now ${toggleRes.device.status}.`,
      request: requests[rIdx],
      device: toggleRes.device
    };
  }

  // Reject: keep device status unchanged, clear pending state, record rejection
  const companies = getCompanies();
  const c = companies.find(x => x.id === reqRec.companyId);
  const b = c && (c.branches || []).find(br => br.id === reqRec.branchId);
  const d = b && (b.devices || []).find(dev => dev.id === reqRec.deviceId);
  if (d) {
    d.pendingApprovalRequest = null;
    d.lastRequestRejection = {
      requestId: reqRec.id,
      requestedAction: reqRec.requestedAction,
      reason: String(adminNotes || 'Rejected by SaaS Owner').trim(),
      rejectedAt: nowIso
    };
    saveCompanies(companies);
  }

  requests[rIdx] = {
    ...reqRec,
    status: 'Rejected',
    adminNotes: String(adminNotes || '').trim(),
    processedBy: actor,
    processedAt: nowIso,
    updatedAt: nowIso
  };
  db.saveDeviceApprovalRequests(requests);

  return {
    ok: true,
    message: `Rejected ${reqRec.requestedAction} request for "${reqRec.deviceName}". Device remains ${d ? d.status : reqRec.currentStatus}.`,
    request: requests[rIdx],
    device: d ? { ...d } : null
  };
}

module.exports = {
  getCompanyBranches,
  addBranch,
  renewBranchSubscription,
  upgradeBranchPlan,
  checkBranchAccess,
  registerCompanyWithBranch,
  toggleBranchDevice,
  requestDeviceStatusChange,
  listDeviceApprovalRequests,
  processDeviceApprovalRequest
};
