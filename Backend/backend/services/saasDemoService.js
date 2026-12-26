const crypto = require('node:crypto');
const path = require('node:path');
const mongoStore = require('../database/mongoStore');
const { getDataDir } = require('../config/paths');
const { getDemoEnquiries, saveDemoEnquiries, getAuditLogs, saveAuditLogs, flushWrites } = require('../database/db');
const env = require('../config/env');

let nodemailer = null;
try { nodemailer = require('nodemailer'); } catch (_) {}

const AVAILABILITY_KEY = path.join(getDataDir(), 'saas_demo_availability.json');

const DEFAULT_AVAILABILITY = {
  timezone: 'Asia/Kolkata',
  weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  workingHoursStart: '10:00',
  workingHoursEnd: '19:00',
  standardDurationMin: 15,
  detailedDurationMin: 30,
  extendedDurationMin: 45,
  breakStart: '13:30',
  breakEnd: '14:30',
  holidays: [],
  unavailableDates: [],
  maxDemosPerDay: 8,
  minAdvanceHours: 2,
  updatedAt: null,
  updatedBy: null
};

const ALLOWED_STATUSES = [
  'New Request',
  'Pending Review',
  'Approved / Confirmed',
  'Reschedule Requested',
  'Completed',
  'Cancelled',
  'No Show'
];

const ALLOWED_OUTCOMES = [
  '',
  'Interested',
  'Follow-up Required',
  'Not Interested',
  'Subscription Requested'
];

function getAvailabilitySettings() {
  const stored = mongoStore.isMongoActive() ? mongoStore.getCollection(AVAILABILITY_KEY) : null;
  return { ...DEFAULT_AVAILABILITY, ...(stored && typeof stored === 'object' ? stored : {}) };
}

async function updateAvailabilitySettings(updates = {}, actor = 'SaaS Owner') {
  const current = getAvailabilitySettings();
  const next = {
    ...current,
    weekdays: Array.isArray(updates.weekdays) ? updates.weekdays : current.weekdays,
    workingHoursStart: String(updates.workingHoursStart || current.workingHoursStart).trim(),
    workingHoursEnd: String(updates.workingHoursEnd || current.workingHoursEnd).trim(),
    timezone: 'Asia/Kolkata',
    standardDurationMin: Math.max(10, parseInt(updates.standardDurationMin || current.standardDurationMin, 10) || 15),
    detailedDurationMin: Math.max(15, parseInt(updates.detailedDurationMin || current.detailedDurationMin, 10) || 30),
    extendedDurationMin: Math.max(30, parseInt(updates.extendedDurationMin || current.extendedDurationMin, 10) || 45),
    breakStart: String(updates.breakStart !== undefined ? updates.breakStart : current.breakStart).trim(),
    breakEnd: String(updates.breakEnd !== undefined ? updates.breakEnd : current.breakEnd).trim(),
    holidays: Array.isArray(updates.holidays) ? updates.holidays : current.holidays,
    unavailableDates: Array.isArray(updates.unavailableDates) ? updates.unavailableDates : current.unavailableDates,
    maxDemosPerDay: Math.max(1, parseInt(updates.maxDemosPerDay || current.maxDemosPerDay, 10) || 8),
    minAdvanceHours: Math.max(0, parseInt(updates.minAdvanceHours !== undefined ? updates.minAdvanceHours : current.minAdvanceHours, 10) || 0),
    updatedAt: new Date().toISOString(),
    updatedBy: actor
  };
  mongoStore.saveCollection(AVAILABILITY_KEY, next);
  if (flushWrites) await flushWrites();
  return { ok: true, availability: next };
}

function toMinutes(hhmm) {
  const parts = String(hhmm || '').split(':');
  if (parts.length !== 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

/**
 * Unified demo request submission for both Public SaaS Website and Login Page modal.
 */
async function submitDemoRequest(body = {}) {
  const source = String(body.source || 'website').trim().toLowerCase() === 'login_modal' ? 'login_modal' : 'website';
  const cinemaName = String(body.cinemaName || body.companyName || '').trim();
  const contactName = String(body.contactName || body.ownerName || '').trim();
  const email = String(body.email || body.businessEmail || '').trim().toLowerCase();
  const phone = String(body.phone || body.mobile || '').trim();
  const cityState = String(body.cityState || body.city || '').trim();
  const branchesCount = Math.max(1, parseInt(body.branchesCount || body.branches || 1, 10) || 1);
  const screensPerBranch = String(body.screensPerBranch || body.screens || '1 Screen').trim();
  const preferredDate = String(body.preferredDate || '').trim();
  const preferredTime = String(body.preferredTime || '').trim();
  const requirements = String(body.requirements || body.notes || '').trim();

  if (!cinemaName || !contactName || !phone || !cityState) {
    return { ok: false, statusCode: 400, message: 'Cinema name, contact name, phone/WhatsApp, and city are required.' };
  }
  if (source === 'website' && !email) {
    return { ok: false, statusCode: 400, message: 'Business email is required.' };
  }

  const list = getDemoEnquiries() || [];
  const nowMs = Date.now();
  const recentDup = list.find((d) => {
    const createdMs = new Date(d.createdAt || 0).getTime();
    if (nowMs - createdMs > 15 * 60 * 1000) return false;
    const samePhone = phone && String(d.phone || '').trim() === phone;
    const sameEmail = email && String(d.email || '').trim().toLowerCase() === email;
    return samePhone || sameEmail;
  });
  if (recentDup) {
    return { ok: false, statusCode: 429, message: 'A demo request from this contact was already submitted recently.' };
  }

  const requestId = 'DEMO-' + crypto.randomBytes(4).toString('hex').toUpperCase();
  const entry = {
    id: requestId,
    requestId,
    source,
    cinemaName,
    contactName,
    email,
    phone,
    cityState,
    branchesCount,
    screensPerBranch,
    preferredDate,
    preferredTime,
    confirmedDate: '',
    confirmedTime: '',
    durationMin: 15,
    meetingLink: '',
    status: 'New Request',
    outcome: '',
    assignedRep: '',
    internalNotes: '',
    followUpDate: '',
    nextAction: '',
    followUpHistory: [],
    requirements,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  list.unshift(entry);
  saveDemoEnquiries(list);
  if (flushWrites) await flushWrites();

  return {
    ok: true,
    requestId,
    enquiry: entry,
    message: 'Your demo request has been received. Our team will review your preferred schedule and confirm your appointment.'
  };
}

function listDemos(filters = {}) {
  let list = getDemoEnquiries() || [];
  const status = String(filters.status || '').trim();
  const q = String(filters.q || '').trim().toLowerCase();
  if (status && status !== 'ALL') {
    list = list.filter((d) => d.status === status);
  }
  if (q) {
    list = list.filter((d) =>
      String(d.requestId || d.id || '').toLowerCase().includes(q) ||
      String(d.cinemaName || '').toLowerCase().includes(q) ||
      String(d.contactName || '').toLowerCase().includes(q) ||
      String(d.phone || '').toLowerCase().includes(q) ||
      String(d.email || '').toLowerCase().includes(q)
    );
  }
  return list;
}

async function sendConfirmationEmail(demo) {
  if (!demo.email || !nodemailer || !env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
    return { sent: false, reason: 'Email service not configured or recipient email missing.' };
  }
  try {
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD }
    });
    const subject = `Royal Cinema ERP Demo Confirmed — ${demo.confirmedDate} ${demo.confirmedTime} IST`;
    const text = [
      `Hello ${demo.contactName},`,
      '',
      `Your Royal Cinema ERP demo for ${demo.cinemaName} is ${demo.status}.`,
      `Date: ${demo.confirmedDate}`,
      `Time: ${demo.confirmedTime} (Asia/Kolkata)`,
      `Duration: ${demo.durationMin} minutes`,
      `Representative: ${demo.assignedRep || 'Arteyssa Product Specialist'}`,
      `Meeting Link / Location: ${demo.meetingLink || 'Will be shared by your representative'}`,
      `Support: ${env.MAIL_FROM || env.GMAIL_USER}`,
      '',
      'Thank you,',
      'Arteyssa IT Solutions — Royal Cinema ERP'
    ].join('\n');
    await transporter.sendMail({
      from: env.MAIL_FROM || env.GMAIL_USER,
      to: demo.email,
      subject,
      text
    });
    return { sent: true };
  } catch (err) {
    return { sent: false, reason: err?.message || 'SMTP send failed' };
  }
}

/**
 * Confirms or reschedules a demo appointment with availability & rep-conflict validation.
 */
async function confirmOrRescheduleDemo(body = {}, actor = 'SaaS Owner') {
  const requestId = String(body.requestId || body.id || '').trim();
  const confirmedDate = String(body.confirmedDate || '').trim();
  const confirmedTime = String(body.confirmedTime || '').trim();
  const durationMin = parseInt(body.durationMin || 15, 10) || 15;
  const assignedRep = String(body.assignedRep || 'Primary Specialist').trim();
  const meetingLink = String(body.meetingLink || '').trim();
  const status = body.reschedule ? 'Reschedule Requested' : 'Approved / Confirmed';

  if (!requestId || !confirmedDate || !confirmedTime) {
    return { ok: false, statusCode: 400, message: 'requestId, confirmedDate, and confirmedTime are required.' };
  }
  if (![15, 30, 45].includes(durationMin)) {
    return { ok: false, statusCode: 400, message: 'Demo duration must be 15, 30, or 45 minutes.' };
  }

  const avail = getAvailabilitySettings();
  if (avail.holidays.includes(confirmedDate) || avail.unavailableDates.includes(confirmedDate)) {
    return { ok: false, statusCode: 400, message: `Selected date ${confirmedDate} is marked unavailable/holiday.` };
  }

  const reqStart = toMinutes(confirmedTime);
  const workStart = toMinutes(avail.workingHoursStart);
  const workEnd = toMinutes(avail.workingHoursEnd);
  if (reqStart === null || (workStart !== null && reqStart < workStart) || (workEnd !== null && reqStart + durationMin > workEnd)) {
    return { ok: false, statusCode: 400, message: `Time must be within working hours (${avail.workingHoursStart}–${avail.workingHoursEnd} ${avail.timezone}).` };
  }

  const list = getDemoEnquiries() || [];
  const idx = list.findIndex((d) => d.id === requestId || d.requestId === requestId);
  if (idx === -1) return { ok: false, statusCode: 404, message: 'Demo request not found.' };

  const sameDayConfirmed = list.filter((d) =>
    (d.id !== list[idx].id) &&
    d.confirmedDate === confirmedDate &&
    d.status === 'Approved / Confirmed'
  );
  if (sameDayConfirmed.length >= avail.maxDemosPerDay) {
    return { ok: false, statusCode: 409, message: `Maximum demos per day (${avail.maxDemosPerDay}) reached for ${confirmedDate}.` };
  }

  // Prevent overlapping appointments for the same representative
  const reqEnd = reqStart + durationMin;
  const conflict = sameDayConfirmed.find((d) => {
    if (String(d.assignedRep || '').toLowerCase() !== assignedRep.toLowerCase()) return false;
    const s = toMinutes(d.confirmedTime);
    if (s === null) return false;
    const e = s + (parseInt(d.durationMin || 15, 10) || 15);
    return reqStart < e && reqEnd > s;
  });
  if (conflict) {
    return {
      ok: false,
      statusCode: 409,
      message: `Scheduling conflict: ${assignedRep} already has a confirmed demo (${conflict.requestId || conflict.id}) at ${conflict.confirmedTime}.`
    };
  }

  const demo = list[idx];
  demo.confirmedDate = confirmedDate;
  demo.confirmedTime = confirmedTime;
  demo.durationMin = durationMin;
  demo.assignedRep = assignedRep;
  demo.meetingLink = meetingLink;
  demo.status = status;
  demo.updatedAt = new Date().toISOString();
  demo.followUpHistory = Array.isArray(demo.followUpHistory) ? demo.followUpHistory : [];
  demo.followUpHistory.unshift({
    at: demo.updatedAt,
    by: actor,
    action: `${status}: ${confirmedDate} ${confirmedTime} (${durationMin}m)`
  });

  saveDemoEnquiries(list);
  if (flushWrites) await flushWrites();

  const emailResult = await sendConfirmationEmail(demo);

  try {
    const logs = getAuditLogs() || [];
    logs.unshift({
      id: 'aud_' + crypto.randomBytes(5).toString('hex'),
      action: 'DEMO_APPOINTMENT_UPDATED',
      actor,
      targetId: requestId,
      details: { status, confirmedDate, confirmedTime, emailSent: emailResult.sent },
      createdAt: new Date().toISOString()
    });
    saveAuditLogs(logs.slice(0, 1000));
  } catch (_) {}

  return { ok: true, demo, emailSent: emailResult.sent, emailNote: emailResult.reason || '' };
}

async function updateDemoWorkflow(body = {}, actor = 'SaaS Owner') {
  const requestId = String(body.requestId || body.id || '').trim();
  const list = getDemoEnquiries() || [];
  const idx = list.findIndex((d) => d.id === requestId || d.requestId === requestId);
  if (idx === -1) return { ok: false, statusCode: 404, message: 'Demo request not found.' };

  const demo = list[idx];
  if (body.status !== undefined) {
    if (!ALLOWED_STATUSES.includes(body.status)) {
      return { ok: false, statusCode: 400, message: 'Invalid demo status.' };
    }
    demo.status = body.status;
  }
  if (body.outcome !== undefined) {
    if (!ALLOWED_OUTCOMES.includes(body.outcome)) {
      return { ok: false, statusCode: 400, message: 'Invalid demo outcome.' };
    }
    demo.outcome = body.outcome;
  }
  if (body.assignedRep !== undefined) demo.assignedRep = String(body.assignedRep || '').trim();
  if (body.internalNotes !== undefined) demo.internalNotes = String(body.internalNotes || '').trim();
  if (body.followUpDate !== undefined) demo.followUpDate = String(body.followUpDate || '').trim();
  if (body.nextAction !== undefined) demo.nextAction = String(body.nextAction || '').trim();
  demo.updatedAt = new Date().toISOString();
  demo.followUpHistory = Array.isArray(demo.followUpHistory) ? demo.followUpHistory : [];
  demo.followUpHistory.unshift({
    at: demo.updatedAt,
    by: actor,
    action: `Status=${demo.status}${demo.outcome ? ` · Outcome=${demo.outcome}` : ''}`
  });

  saveDemoEnquiries(list);
  if (flushWrites) await flushWrites();
  return { ok: true, demo };
}

module.exports = {
  getAvailabilitySettings,
  updateAvailabilitySettings,
  submitDemoRequest,
  listDemos,
  confirmOrRescheduleDemo,
  updateDemoWorkflow
};
