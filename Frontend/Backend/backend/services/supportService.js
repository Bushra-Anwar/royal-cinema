const crypto = require('node:crypto');
const path = require('node:path');
const db = require('../database/db');
const { getDataDir } = require('../config/paths');

const CHANNELS_CONFIG_FILE = path.join(getDataDir(), 'support_channels_config.json');

const SLA_MINUTES = {
  Critical: 15,
  High: 60,
  Medium: 240,
  Low: 1440
};

const SLA_TARGETS = {
  Critical: '15 minutes',
  High: '1 hour',
  Medium: '4 business hours',
  Low: '1 business day'
};

const DEFAULT_TERMINALS = [
  'Box Office Counter 1',
  'Box Office Counter 2',
  'F&B Concession Counter 1',
  'Self-Service Kiosk',
  'Server / Projection Room'
];

const DEFAULT_CHANNELS_CONFIG = {
  whatsappNumber: '+91 98250 88990',
  whatsappLabel: 'WhatsApp Cinema Hotline',
  whatsappDesc: 'Instant replies for operational counter emergencies:',
  phoneHotline: '1800 200 4880 / +91 79 4000 8900',
  phoneDial: '18002004880',
  phoneLabel: 'Priority Cinema Tech Desk',
  phoneDesc: 'Toll-free priority voice line for subscribed branches:',
  supportEmail: 'support@royalcinema.in',
  slaBanner: 'Critical SLA: 15 Mins • WhatsApp • Priority Phone Hotline'
};

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB

function sanitizeText(str) {
  if (!str) return '';
  return String(str)
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<[^>]*>?/gm, '')
    .trim();
}

function validateIndianPhone(rawPhone) {
  const cleaned = String(rawPhone || '').replace(/[\s\-()]/g, '');
  if (!/^\+91\d{10}$/.test(cleaned)) {
    return {
      valid: false,
      error: 'Please enter a valid Indian phone number (+91 followed by 10 digits, e.g. +91 9876543210).'
    };
  }
  return {
    valid: true,
    formatted: `${cleaned.slice(0, 3)} ${cleaned.slice(3, 8)} ${cleaned.slice(8)}`
  };
}

function getSupportChannelsConfig() {
  try {
    const stored = db.readJson(CHANNELS_CONFIG_FILE);
    if (stored && typeof stored === 'object') {
      return { ...DEFAULT_CHANNELS_CONFIG, ...stored };
    }
  } catch (_) {}
  return { ...DEFAULT_CHANNELS_CONFIG };
}

function updateSupportChannelsConfig(updates = {}) {
  const current = getSupportChannelsConfig();
  const next = {
    ...current,
    whatsappNumber: sanitizeText(updates.whatsappNumber || current.whatsappNumber),
    phoneHotline: sanitizeText(updates.phoneHotline || current.phoneHotline),
    phoneDial: sanitizeText(updates.phoneDial || current.phoneDial),
    supportEmail: sanitizeText(updates.supportEmail || current.supportEmail),
    slaBanner: sanitizeText(updates.slaBanner || current.slaBanner),
    updatedAt: new Date().toISOString()
  };
  db.writeJson(CHANNELS_CONFIG_FILE, next);
  return next;
}

function extractBranchTerminals(branch) {
  const list = [];
  if (branch && Array.isArray(branch.terminals) && branch.terminals.length) {
    for (const t of branch.terminals) {
      if (typeof t === 'string' && t.trim()) list.push(t.trim());
      else if (t && t.name) list.push(String(t.name).trim());
    }
  }
  if (branch && Array.isArray(branch.devices) && branch.devices.length) {
    for (const d of branch.devices) {
      if (d && d.name && !list.includes(d.name)) list.push(String(d.name).trim());
    }
  }
  return list.length > 0 ? list : [...DEFAULT_TERMINALS];
}

function getSupportContext(session = null) {
  const companies = db.getCompanies() || [];
  const users = db.getUsers() || [];

  const userCompanyId = session?.companyId || null;
  let targetCompanies = companies;
  if (userCompanyId && userCompanyId !== 'provider-root') {
    const matched = companies.filter((c) => c && c.id === userCompanyId);
    if (matched.length > 0) targetCompanies = matched;
  }

  const branches = [];
  for (const c of targetCompanies) {
    if (!c) continue;
    for (const b of (c.branches || [])) {
      if (!b || !b.id) continue;
      branches.push({
        id: b.id,
        name: b.name || 'Cinema Branch',
        city: b.city || c.city || '',
        status: b.status || b.subscription?.status || 'active',
        companyId: c.id,
        companyName: c.name || 'Cinema',
        terminals: extractBranchTerminals(b)
      });
    }
  }

  let userPhone = '';
  const sessionEmail = String(session?.email || '').trim().toLowerCase();
  const sessionUserId = String(session?.userId || '').trim();
  const matchedUser = users.find(
    (u) => (sessionUserId && u.id === sessionUserId) || (sessionEmail && String(u.email || '').toLowerCase() === sessionEmail)
  );
  if (matchedUser && matchedUser.phone) {
    userPhone = String(matchedUser.phone);
  } else if (targetCompanies[0] && targetCompanies[0].phone) {
    userPhone = String(targetCompanies[0].phone);
  }

  return {
    ok: true,
    branches,
    activeBranchId: branches[0]?.id || '',
    defaultTerminals: [...DEFAULT_TERMINALS],
    userPhone,
    channels: getSupportChannelsConfig()
  };
}

function saveAttachment({ fileName = 'attachment.png', mimeType = '', dataUrl = '' }, session = null) {
  const rawUrl = String(dataUrl || '').trim();
  const match = rawUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return { ok: false, statusCode: 400, error: 'Invalid image format. Please upload a PNG, JPG, or WebP screenshot.' };
  }
  const detectedMime = String(mimeType || match[1]).toLowerCase();
  if (!ALLOWED_IMAGE_MIMES.has(detectedMime)) {
    return { ok: false, statusCode: 400, error: 'Only PNG, JPG, and WebP images are supported.' };
  }
  const base64Data = match[2];
  const rawBuf = Buffer.from(base64Data, 'base64');
  const byteSize = rawBuf.length;
  if (byteSize <= 0 || byteSize > MAX_ATTACHMENT_BYTES) {
    return { ok: false, statusCode: 400, error: 'Attachment size must be 5 MB or less.' };
  }
  const isPng = rawBuf.length >= 8 && rawBuf[0] === 0x89 && rawBuf[1] === 0x50 && rawBuf[2] === 0x4E && rawBuf[3] === 0x47 && rawBuf[4] === 0x0D && rawBuf[5] === 0x0A && rawBuf[6] === 0x1A && rawBuf[7] === 0x0A;
  const isJpg = rawBuf.length >= 3 && rawBuf[0] === 0xFF && rawBuf[1] === 0xD8 && rawBuf[2] === 0xFF;
  const isWebp = rawBuf.length >= 12 && rawBuf.subarray(0, 4).toString('ascii') === 'RIFF' && rawBuf.subarray(8, 12).toString('ascii') === 'WEBP';
  const magicOk =
    (detectedMime === 'image/png' && isPng) ||
    ((detectedMime === 'image/jpeg' || detectedMime === 'image/jpg') && isJpg) ||
    (detectedMime === 'image/webp' && isWebp);
  if (!magicOk) {
    return { ok: false, statusCode: 400, error: 'Invalid or corrupted image file signature. Upload a genuine PNG, JPG, or WebP image.' };
  }

  const attachmentId = 'att_' + crypto.randomBytes(8).toString('hex');
  const attachments = db.getSupportAttachments();
  attachments.unshift({
    id: attachmentId,
    fileName: sanitizeText(fileName).slice(0, 120) || 'evidence.png',
    mimeType: detectedMime === 'image/jpg' ? 'image/jpeg' : detectedMime,
    byteSize,
    base64Data,
    uploadedBy: session?.userId || session?.email || 'cinema-user',
    createdAt: new Date().toISOString()
  });
  db.saveSupportAttachments(attachments.slice(0, 100));

  return {
    ok: true,
    attachmentId,
    attachmentUrl: `/api/support/attachment/${attachmentId}`,
    byteSize
  };
}

function getAttachmentById(attachmentId) {
  const cleanId = String(attachmentId || '').trim();
  if (!cleanId) return null;
  const list = db.getSupportAttachments();
  return list.find((a) => a && a.id === cleanId) || null;
}

function computeSlaInfo(t) {
  const prio = t.priority || 'Medium';
  const mins = SLA_MINUTES[prio] || 240;
  const createdMs = new Date(t.reopenedAt || t.createdAt || Date.now()).getTime();
  const deadlineMs = t.slaDeadlineAt ? new Date(t.slaDeadlineAt).getTime() : (createdMs + mins * 60 * 1000);
  const st = String(t.status || 'OPEN').toUpperCase();
  const isClosed = st === 'RESOLVED' || st === 'CLOSED';
  const remainingMs = deadlineMs - Date.now();
  const isSlaBreached = !isClosed && remainingMs < 0;
  return {
    slaDeadlineAt: new Date(deadlineMs).toISOString(),
    slaRemainingMs: remainingMs,
    isSlaBreached
  };
}

function generateUniqueTicketNumber(existingList) {
  const year = new Date().getFullYear();
  const existingSet = new Set((existingList || []).map((t) => String(t.ticketNumber || t.id)));
  for (let i = 0; i < 10; i++) {
    const num = crypto.randomInt(1000, 10000);
    const candidate = `TKT-${year}-${num}`;
    if (!existingSet.has(candidate)) return candidate;
  }
  return `TKT-${year}-${Date.now().toString().slice(-4)}`;
}

function listTickets(companyName, companyId = null, options = {}) {
  const { includeInternal = false, sortSla = true } = options;
  const supportTickets = db.getSupportTickets();
  const legacyTickets = db.getTickets();
  const seen = new Set();
  const merged = [];
  for (const t of [...supportTickets, ...legacyTickets]) {
    if (!t) continue;
    const key = t.ticketNumber || t.id;
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    const sla = computeSlaInfo(t);
    const enriched = {
      ...t,
      ...sla
    };
    if (!includeInternal) {
      delete enriched.internalNotes;
      if (Array.isArray(enriched.messages)) {
        enriched.messages = enriched.messages.filter((m) => !m.isInternal);
      }
    }
    merged.push(enriched);
  }

  const filtered = merged.filter((t) => {
    if (companyId && companyId !== 'provider-root' && t.companyId && t.companyId !== companyId) return false;
    if (companyName && t.companyName && !t.companyName.toLowerCase().includes(String(companyName).toLowerCase())) return false;
    return true;
  });

  if (sortSla) {
    const prioWeight = { Critical: 4, High: 3, Medium: 2, Low: 1 };
    filtered.sort((a, b) => {
      if (Boolean(a.isSlaBreached) !== Boolean(b.isSlaBreached)) {
        return a.isSlaBreached ? -1 : 1;
      }
      const stA = String(a.status || '').toUpperCase();
      const stB = String(b.status || '').toUpperCase();
      const openA = stA !== 'RESOLVED' && stA !== 'CLOSED';
      const openB = stB !== 'RESOLVED' && stB !== 'CLOSED';
      if (openA !== openB) return openA ? -1 : 1;
      const pwDiff = (prioWeight[b.priority] || 0) - (prioWeight[a.priority] || 0);
      if (pwDiff !== 0) return pwDiff;
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });
  }

  return filtered;
}

function createTicket(data = {}, session = null) {
  const branchId = sanitizeText(data.branchId);
  const branchName = sanitizeText(data.branchName);
  const counterId = sanitizeText(data.counterId || data.terminalName || 'Box Office Counter 1');
  const category = sanitizeText(data.category) || 'POS Hardware & Printers';
  const priority = sanitizeText(data.priority) || 'Medium';
  const rawPhone = data.contactPhone || data.requesterPhone || '';
  const cleanSubject = sanitizeText(data.subject);
  const cleanDescription = sanitizeText(data.description);
  const attachmentUrl = sanitizeText(data.attachmentUrl || '');

  if (!branchId && !branchName) {
    return { ok: false, statusCode: 400, error: 'Please select an active cinema branch.', message: 'Please select an active cinema branch.' };
  }

  const phoneCheck = validateIndianPhone(rawPhone);
  if (!phoneCheck.valid) {
    return { ok: false, statusCode: 400, error: phoneCheck.error, message: phoneCheck.error };
  }

  if (cleanSubject.length < 5) {
    const msg = 'Issue subject must be at least 5 characters.';
    return { ok: false, statusCode: 400, error: msg, message: msg };
  }

  if (cleanDescription.length < 15) {
    const msg = 'Detailed description must be at least 15 characters.';
    return { ok: false, statusCode: 400, error: msg, message: msg };
  }

  const supportTickets = db.getSupportTickets();
  const ticketNumber = generateUniqueTicketNumber(supportTickets);

  const subMeta = data.submittedBy && typeof data.submittedBy === 'object' ? data.submittedBy : {};
  const submittedBy = {
    userId: sanitizeText(subMeta.userId || data.userId || session?.userId || 'unknown'),
    name: sanitizeText(subMeta.name || data.userName || data.requesterName || session?.name || 'Counter Staff'),
    role: sanitizeText(subMeta.role || data.userRole || session?.role || 'STAFF'),
    email: sanitizeText(subMeta.email || session?.email || '')
  };

  const devRaw = data.deviceContext && typeof data.deviceContext === 'object' ? data.deviceContext : {};
  const deviceContext = {
    browser: sanitizeText(devRaw.browser || 'Unknown').slice(0, 80),
    os: sanitizeText(devRaw.os || 'Unknown').slice(0, 50),
    screenResolution: sanitizeText(devRaw.screenResolution || '').slice(0, 30),
    currentRoute: sanitizeText(devRaw.currentRoute || '/').slice(0, 120),
    appVersion: sanitizeText(devRaw.appVersion || 'v0.3.0').slice(0, 20)
  };

  const cinemaId = sanitizeText(data.cinemaId || data.companyId || session?.companyId || '');
  const now = Date.now();
  const slaMins = SLA_MINUTES[priority] || 240;

  const newTicket = {
    id: ticketNumber,
    ticketNumber,
    cinemaId: cinemaId || null,
    companyId: cinemaId || null,
    companyName: sanitizeText(data.companyName) || 'Royal Cinema',
    branchId: branchId || branchName,
    branchName: branchName || branchId,
    counterId,
    category,
    subcategory: sanitizeText(data.subcategory) || category,
    contactPhone: phoneCheck.formatted,
    subject: cleanSubject,
    description: cleanDescription,
    attachmentUrl: attachmentUrl || null,
    priority,
    status: 'OPEN',
    assignedTo: 'Support Engineering Queue',
    slaTarget: SLA_TARGETS[priority] || '4 business hours',
    slaDeadlineAt: new Date(now + slaMins * 60 * 1000).toISOString(),
    submittedBy,
    createdBy: {
      userId: submittedBy.userId,
      userName: submittedBy.name,
      userRole: submittedBy.role,
      cinemaId
    },
    deviceContext,
    createdAt: new Date(now).toISOString(),
    internalNotes: [],
    messages: [
      {
        id: 'msg_' + crypto.randomBytes(4).toString('hex'),
        author: submittedBy.name,
        role: 'client',
        isInternal: false,
        timestamp: new Date(now).toISOString(),
        text: cleanDescription
      }
    ]
  };

  supportTickets.unshift(newTicket);
  db.saveSupportTickets(supportTickets);

  return {
    ok: true,
    ticketId: ticketNumber,
    ticketNumber,
    message: `Ticket #${ticketNumber} created successfully! Target SLA: ${newTicket.slaTarget}.`,
    ticket: newTicket
  };
}

function replyToTicket(ticketId, messageText, author = 'Support Specialist', role = 'agent', isInternal = false) {
  const cleanMsg = sanitizeText(messageText);
  if (!cleanMsg) return { ok: false, statusCode: 400, message: 'Message text required' };

  const supportTickets = db.getSupportTickets();
  let t = supportTickets.find((x) => x.id === ticketId || x.ticketNumber === ticketId);
  let targetList = supportTickets;
  let saveFn = db.saveSupportTickets;

  if (!t) {
    const legacy = db.getTickets();
    t = legacy.find((x) => x.id === ticketId);
    targetList = legacy;
    saveFn = db.saveTickets;
  }
  if (!t) return { ok: false, statusCode: 404, message: 'Ticket not found' };

  const entry = {
    id: 'msg_' + crypto.randomBytes(4).toString('hex'),
    author: sanitizeText(author) || 'Support Specialist',
    role,
    isInternal: Boolean(isInternal),
    timestamp: new Date().toISOString(),
    time: 'Just now',
    text: cleanMsg
  };

  if (isInternal) {
    if (!Array.isArray(t.internalNotes)) t.internalNotes = [];
    t.internalNotes.push(entry);
  } else {
    if (!Array.isArray(t.messages)) t.messages = [];
    t.messages.push(entry);
    const st = String(t.status || '').toUpperCase();
    if (role === 'agent' && st === 'OPEN') {
      t.status = 'IN_PROGRESS';
    }
  }

  saveFn(targetList);
  return { ok: true, ticket: t };
}

function reopenTicket(ticketId, reason = '', session = null) {
  const supportTickets = db.getSupportTickets();
  const t = supportTickets.find((x) => x.id === ticketId || x.ticketNumber === ticketId);
  if (!t) return { ok: false, statusCode: 404, error: 'Ticket not found.' };

  if (session && session.role !== 'SERVICE_PROVIDER' && session.companyId && t.companyId && t.companyId !== session.companyId) {
    return { ok: false, statusCode: 403, error: 'Forbidden: You cannot reopen another cinema ticket.' };
  }

  const now = Date.now();
  const slaMins = SLA_MINUTES[t.priority] || 240;
  t.status = 'OPEN';
  t.reopenedAt = new Date(now).toISOString();
  t.slaDeadlineAt = new Date(now + slaMins * 60 * 1000).toISOString();
  if (!Array.isArray(t.messages)) t.messages = [];
  t.messages.push({
    id: 'msg_' + crypto.randomBytes(4).toString('hex'),
    author: sanitizeText(session?.name || t.submittedBy?.name || 'Cinema Staff'),
    role: 'client',
    isInternal: false,
    timestamp: new Date(now).toISOString(),
    text: sanitizeText(reason) || 'Ticket reopened by cinema operator — issue still persists.'
  });

  db.saveSupportTickets(supportTickets);
  return { ok: true, ticket: t, message: `Ticket #${t.ticketNumber || t.id} reopened.` };
}

function updateTicketStatus(ticketId, status, priority, assignedTo) {
  const supportTickets = db.getSupportTickets();
  let t = supportTickets.find((x) => x.id === ticketId || x.ticketNumber === ticketId);
  let targetList = supportTickets;
  let saveFn = db.saveSupportTickets;

  if (!t) {
    const legacy = db.getTickets();
    t = legacy.find((x) => x.id === ticketId);
    targetList = legacy;
    saveFn = db.saveTickets;
  }
  if (!t) return { ok: false, statusCode: 404, message: 'Ticket not found' };

  if (status) {
    t.status = String(status).trim().toUpperCase().replace(/\s+/g, '_');
    if (t.status === 'RESOLVED') t.resolvedAt = new Date().toISOString();
  }
  if (priority) {
    t.priority = priority;
    t.slaTarget = SLA_TARGETS[priority] || t.slaTarget;
  }
  if (assignedTo) t.assignedTo = assignedTo;

  saveFn(targetList);
  return { ok: true, ticket: t };
}

function requestCall(data = {}, session = null) {
  const name = sanitizeText(data.userName || data.name || session?.name);
  const rawPhone = data.phone || data.contactPhone || '';
  const branchId = sanitizeText(data.branchId || data.branchName);
  const branchName = sanitizeText(data.branchName || data.branch || branchId);
  const preferredTime = sanitizeText(data.preferredTime || data.preferredDateTime || 'Immediately (Within 15 mins)');
  const urgency = sanitizeText(data.urgency || 'Immediate');
  const userId = sanitizeText(data.userId || session?.userId || 'unknown');
  const userRole = sanitizeText(data.userRole || session?.role || 'STAFF');
  const cinemaId = sanitizeText(data.cinemaId || session?.companyId || '');

  if (!name) {
    return { ok: false, statusCode: 400, error: 'Your name is required for a callback.', message: 'Your name is required for a callback.' };
  }

  const phoneCheck = validateIndianPhone(rawPhone);
  if (!phoneCheck.valid) {
    return { ok: false, statusCode: 400, error: phoneCheck.error, message: phoneCheck.error };
  }

  const calls = db.getCallRequests();
  const callId = `CALL-${new Date().getFullYear()}-${crypto.randomInt(1000, 10000)}`;
  const newCall = {
    id: callId,
    callId,
    branchId: branchId || 'default',
    branchName: branchName || 'Main Branch',
    userId,
    userName: name,
    userRole,
    cinemaId: cinemaId || null,
    phone: phoneCheck.formatted,
    preferredTime,
    urgency,
    status: 'PENDING',
    createdAt: new Date().toISOString()
  };

  calls.unshift(newCall);
  db.saveCallRequests(calls);

  return {
    ok: true,
    callId,
    callRequest: newCall,
    message: `Callback #${callId} scheduled (${preferredTime}). Our specialist will call ${phoneCheck.formatted}.`
  };
}

function listCallRequests() {
  return db.getCallRequests();
}

module.exports = {
  getSupportContext,
  getSupportChannelsConfig,
  updateSupportChannelsConfig,
  saveAttachment,
  getAttachmentById,
  listTickets,
  createTicket,
  replyToTicket,
  reopenTicket,
  updateTicketStatus,
  requestCall,
  listCallRequests
};
