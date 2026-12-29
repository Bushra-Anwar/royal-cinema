const nodemailer = require('nodemailer');
const env = require('../config/env');

let cachedTransporter = null;
let cachedConfigSig = '';

function getGmailConfig() {
  const user = String(process.env.GMAIL_USER || env.GMAIL_USER || '').trim();
  const pass = String(process.env.GMAIL_APP_PASSWORD || env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
  const mailFrom = String(process.env.MAIL_FROM || env.MAIL_FROM || user).trim();
  return { user, pass, mailFrom };
}

function isGmailConfigured() {
  const { user, pass } = getGmailConfig();
  return Boolean(user && pass);
}

function getTransporter() {
  const { user, pass } = getGmailConfig();
  if (!user || !pass) {
    throw new Error('Gmail SMTP is not configured. Set GMAIL_USER and GMAIL_APP_PASSWORD.');
  }
  const sig = `${user}:${pass.length}`;
  if (!cachedTransporter || cachedConfigSig !== sig) {
    cachedTransporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user, pass }
    });
    cachedConfigSig = sig;
  }
  return cachedTransporter;
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function sendEmail({ to, subject, text, html }) {
  const recipient = String(to || '').trim();
  if (!isValidEmail(recipient)) {
    return { ok: false, statusCode: 400, error: 'Valid recipient email address is required.' };
  }
  if (!isGmailConfigured()) {
    return { ok: false, statusCode: 503, error: 'Email service is not configured on this server.' };
  }

  try {
    const { user, mailFrom } = getGmailConfig();
    const transporter = getTransporter();
    const info = await transporter.sendMail({
      from: mailFrom,
      replyTo: user,
      to: recipient,
      subject: String(subject || 'Royal Cinema Notification'),
      text: String(text || ''),
      html: html ? String(html) : undefined,
      headers: {
        'X-Auto-Response-Suppress': 'All'
      }
    });
    return {
      ok: true,
      messageId: info && info.messageId ? info.messageId : null
    };
  } catch (err) {
    console.error('[EmailService] Gmail SMTP error:', err.message);
    return {
      ok: false,
      statusCode: 502,
      error: 'Failed to send email via Gmail SMTP. Please verify Gmail SMTP configuration.'
    };
  }
}

async function sendOtpEmail({ to, otp, name = 'Guest', purpose = 'email_verification', expiresMinutes = 5 }) {
  const safeName = escapeHtml(name || 'Guest');
  const safeOtp = escapeHtml(otp);
  const purposeLabel = purpose === 'password_reset'
    ? 'Password Reset'
    : (purpose === 'login' ? 'Login Verification' : 'Email Verification');

  const subject = `Royal Cinema — Your ${purposeLabel} Code`;
  const text = [
    `Hello ${name || 'Guest'},`,
    '',
    `Your Royal Cinema ${purposeLabel} OTP is: ${otp}`,
    `This 6-digit code expires in ${expiresMinutes} minutes.`,
    '',
    'If you did not request this code, please ignore this email.'
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:16px;background:#faf8f5;font-family:Arial,Helvetica,sans-serif;color:#1c1917;">
  <div style="max-width:560px;margin:0 auto;padding:24px;border:1px solid #ece4dc;border-radius:12px;background:#ffffff;">
    <div style="font-size:12px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:#ea580c;margin-bottom:8px;">Arteyssa IT Solutions · Royal Cinema</div>
    <h2 style="margin:0 0 12px;font-size:20px;color:#1c1917;">${escapeHtml(purposeLabel)} Code</h2>
    <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#44403c;">
      Hello ${safeName}, use the 6-digit verification code below to verify your email address:
    </p>
    <div style="margin:20px 0;padding:16px;background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;text-align:center;">
      <span style="font-family:'Courier New',monospace;font-size:32px;font-weight:800;letter-spacing:8px;color:#c2410c;">${safeOtp}</span>
    </div>
    <p style="margin:0 0 8px;font-size:13px;color:#57534e;">
      This code expires in <strong>${Number(expiresMinutes) || 5} minutes</strong>. Do not share this code with anyone.
    </p>
    <hr style="border:none;border-top:1px solid #f0e8e0;margin:18px 0;">
    <p style="margin:0;font-size:12px;color:#78716c;">
      If you did not request this verification, you can safely ignore this email.
    </p>
  </div>
</body>
</html>`;

  return sendEmail({ to, subject, text, html });
}

module.exports = {
  isGmailConfigured,
  isValidEmail,
  sendEmail,
  sendOtpEmail
};
