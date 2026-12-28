const path = require('node:path');
const mongoStore = require('../database/mongoStore');
const db = require('../database/db');
const { getDataDir } = require('../config/paths');

const PRICING_KEY = path.join(getDataDir(), 'saas_pricing_config.json');

const DEFAULT_PRICING_CONFIG = {
  currency: 'INR',
  billingCycle: 'Yearly',
  gst: {
    enabled: false,
    ratePercent: 0,
    gstin: '',
    label: 'GST'
  },
  plans: [
    {
      id: 'single_screen',
      planName: 'Single Screen',
      screenLimit: 1,
      annualPrice: 35000,
      monthlyPrice: null,
      contactForPricing: false,
      badge: '1 Screen',
      features: ['Box Office POS', 'Thermal Ticket Printing', 'Daily Cash Closing', '1 Screen Limit']
    },
    {
      id: 'two_screens',
      planName: 'Twin Multiplex',
      screenLimit: 2,
      annualPrice: 60000,
      monthlyPrice: null,
      contactForPricing: false,
      badge: '2 Screens',
      features: ['Everything in Single Screen', 'F&B Concessions POS', 'QR Seat Ordering & KDS', '2 Screens Limit']
    },
    {
      id: 'four_screens',
      planName: 'Four Screens',
      screenLimit: 4,
      annualPrice: null, // Must be > 60000 when configured by SaaS Owner; null => Contact for Pricing
      monthlyPrice: null,
      contactForPricing: true,
      badge: '4 Screens',
      features: ['Everything in Twin Multiplex', 'Multi-Counter Sync', 'Distributor & E-Bill Reports', '4 Screens Limit']
    }
  ],
  updatedAt: null,
  updatedBy: null
};

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function cloneDefault() {
  return JSON.parse(JSON.stringify(DEFAULT_PRICING_CONFIG));
}

function normalizeConfig(raw) {
  const base = cloneDefault();
  if (!raw || typeof raw !== 'object') return base;

  const gstRaw = raw.gst && typeof raw.gst === 'object' ? raw.gst : {};
  const gstEnabled = Boolean(gstRaw.enabled);
  const gstRate = gstEnabled ? Math.max(0, Math.min(28, Number(gstRaw.ratePercent || 0))) : 0;

  const savedPlans = Array.isArray(raw.plans) ? raw.plans : [];
  const plans = base.plans.map((defPlan) => {
    const match = savedPlans.find((p) => p && p.id === defPlan.id);
    if (!match) return defPlan;

    let annualPrice = defPlan.annualPrice;
    if (defPlan.id === 'four_screens') {
      const num = Number(match.annualPrice);
      annualPrice = Number.isFinite(num) && num > 60000 ? Math.round(num) : null;
    } else {
      const num = Number(match.annualPrice);
      annualPrice = Number.isFinite(num) && num > 0 ? Math.round(num) : defPlan.annualPrice;
    }

    const mNum = Number(match.monthlyPrice);
    const monthlyPrice = Number.isFinite(mNum) && mNum > 0 ? Math.round(mNum) : null;
    const yearlyDiscountPercent = (monthlyPrice && annualPrice && annualPrice < monthlyPrice * 12)
      ? Math.round((1 - (annualPrice / (monthlyPrice * 12))) * 100)
      : 0;

    return {
      ...defPlan,
      planName: String(match.planName || defPlan.planName).trim() || defPlan.planName,
      annualPrice,
      monthlyPrice,
      yearlyDiscountPercent,
      contactForPricing: annualPrice === null,
      features: Array.isArray(match.features) && match.features.length ? match.features : defPlan.features
    };
  });

  const hasMonthlyPricing = plans.some((p) => p.monthlyPrice !== null && p.monthlyPrice > 0);
  return {
    currency: 'INR',
    billingCycle: 'Yearly',
    hasMonthlyPricing,
    gst: {
      enabled: gstEnabled,
      ratePercent: gstRate,
      gstin: String(gstRaw.gstin || '').trim().toUpperCase(),
      label: String(gstRaw.label || 'GST').trim() || 'GST'
    },
    plans,
    updatedAt: raw.updatedAt || null,
    updatedBy: raw.updatedBy || null
  };
}

/**
 * Returns centralized SaaS subscription pricing configuration from MongoDB Atlas.
 */
function getPricingConfig() {
  const stored = mongoStore.isMongoActive() ? mongoStore.getCollection(PRICING_KEY) : null;
  return normalizeConfig(stored);
}

/**
 * Updates centralized SaaS pricing configuration (SaaS Owner only).
 */
async function updatePricingConfig(updates = {}, actor = 'SaaS Owner') {
  const current = getPricingConfig();
  const next = normalizeConfig({
    ...current,
    gst: updates.gst ? { ...current.gst, ...updates.gst } : current.gst,
    plans: Array.isArray(updates.plans) ? updates.plans : current.plans,
    updatedAt: new Date().toISOString(),
    updatedBy: actor
  });

  // Enforce business rule: Four Screens must be > 60000 if numeric price is provided
  if (Array.isArray(updates.plans)) {
    const four = updates.plans.find((p) => p && p.id === 'four_screens');
    if (four && four.annualPrice !== null && four.annualPrice !== '' && four.annualPrice !== undefined) {
      const val = Number(four.annualPrice);
      if (!Number.isFinite(val) || val <= 60000) {
        return { ok: false, statusCode: 400, message: 'Four Screens annual price must be greater than ₹60,000.' };
      }
    }
  }

  mongoStore.saveCollection(PRICING_KEY, next);
  if (db.flushWrites) await db.flushWrites();
  return { ok: true, config: next };
}

/**
 * Resolves a plan by ID, name, or legacy alias and calculates server-side payable totals.
 */
function resolvePlan(planInput) {
  const cfg = getPricingConfig();
  const raw = String(planInput || '').trim().toLowerCase();
  const match = cfg.plans.find((p) => {
    if (p.id === raw || p.planName.toLowerCase() === raw) return true;
    if (p.id === 'single_screen' && (raw.includes('1 screen') || raw.includes('single') || raw === 'starter')) return true;
    if (p.id === 'two_screens' && (raw.includes('2 screen') || raw.includes('two') || raw.includes('twin') || raw === 'professional')) return true;
    if (p.id === 'four_screens' && (raw.includes('4 screen') || raw.includes('four') || raw.includes('multiplex pro') || raw === 'enterprise')) return true;
    return false;
  });
  return { plan: match || null, config: cfg };
}

/**
 * Computes authoritative server-side quote; blocks checkout if Four Screens price is unconfigured.
 */
function calculatePlanQuote(planInput) {
  const { plan, config } = resolvePlan(planInput);
  if (!plan) {
    return { ok: false, statusCode: 400, message: 'Invalid subscription plan selected.' };
  }
  if (plan.annualPrice === null || !Number.isFinite(plan.annualPrice) || plan.annualPrice <= 0) {
    return {
      ok: false,
      statusCode: 400,
      contactForPricing: true,
      message: `${plan.planName} pricing is currently "Contact for Pricing". Please contact Arteyssa IT Solutions or wait for Owner pricing configuration.`
    };
  }
  const baseAmount = round2(plan.annualPrice);
  const taxRate = config.gst.enabled ? round2(config.gst.ratePercent) : 0;
  const taxAmount = taxRate > 0 ? round2((baseAmount * taxRate) / 100) : 0;
  const finalPayableAmount = round2(baseAmount + taxAmount);

  return {
    ok: true,
    planId: plan.id,
    planName: plan.planName,
    screenLimit: plan.screenLimit,
    billingCycle: 'Yearly',
    currency: 'INR',
    baseAmount,
    gstEnabled: config.gst.enabled,
    gstRatePercent: taxRate,
    gstAmount: taxAmount,
    gstin: config.gst.gstin || '',
    finalPayableAmount,
    features: plan.features
  };
}

module.exports = {
  getPricingConfig,
  updatePricingConfig,
  resolvePlan,
  calculatePlanQuote
};
