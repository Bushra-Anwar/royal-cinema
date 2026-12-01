const { getCompanies, saveCompanies } = require('../database/db');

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
  return { ok: true, subscription: companies[targetIdx].subscription };
}

module.exports = {
  getSubscription,
  updateSubscription
};
