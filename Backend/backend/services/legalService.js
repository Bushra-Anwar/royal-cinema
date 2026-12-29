const crypto = require('node:crypto');
const db = require('../database/db');
const supportRbacService = require('./supportRbacService');

const DEFAULT_LEGAL_SETTINGS = {
  entityName: '[TO BE VERIFIED: Registered Legal Entity Name, e.g. Royal Cinema Technologies Pvt. Ltd.]',
  brandName: 'Royal Cinema ERP',
  websiteUrl: 'https://royalcinema.in',
  cinOrRegistrationNo: '[TO BE VERIFIED: CIN / LLPIN / Udyam Registration No.]',
  gstin: '[TO BE VERIFIED: Company GSTIN]',
  registeredAddress: '[TO BE VERIFIED: Registered Office Address, Gujarat, India]',
  grievanceOfficerName: '[TO BE VERIFIED: Designated Grievance Officer / DPO Name]',
  grievanceOfficerEmail: '[TO BE VERIFIED: grievance@royalcinema.in]',
  grievanceOfficerPhone: '[TO BE VERIFIED: +91-XXXXXXXXXX]',
  legalContactEmail: '[TO BE VERIFIED: legal@royalcinema.in]',
  jurisdictionCity: 'Ahmedabad / Palanpur, Gujarat, India',
  lastVerifiedAt: '2026-12-14'
};

function buildInitialDocuments() {
  const nowDate = '2026-12-14';
  const docs = [
    {
      slug: 'saas-terms',
      title: 'SaaS Terms & Conditions',
      category: 'SaaS & B2B',
      audienceRole: 'Cinema Owner',
      version: '1.0.0',
      effectiveDate: nowDate,
      lastUpdated: nowDate,
      published: true,
      requiresReacceptance: true,
      summary: 'Master B2B subscription agreement governing cinema owners and multi-branch tenants using Royal Cinema ERP.',
      relatedSlugs: ['subscription-trial-policy', 'dpa', 'sla', 'acceptable-use-policy'],
      contentHtml: `
        <h3>1. Scope & Parties</h3>
        <p>These SaaS Terms & Conditions govern access to the <strong>Royal Cinema ERP</strong> cloud platform and Windows desktop companion operated at <code>royalcinema.in</code> ("Platform"). By activating a tenant account or purchasing a subscription plan, the Cinema Owner / Business Entity ("Tenant") agrees to be bound by these terms.</p>
        <h3>2. Tenant Account, Roles & Authority</h3>
        <ul>
          <li><strong>SaaS Owner:</strong> Retains platform-level administration, tenant provisioning, plan enforcement, and security governance.</li>
          <li><strong>Cinema Owner / Manager:</strong> Receives workspace access (Customer Kiosk, Food POS, Food Menu, Box Office, E-Bill & Client Portal) strictly according to the active subscription tier.</li>
          <li><strong>Cinema Staff:</strong> Branch Managers, Cashiers, and Food Staff receive role-scoped credentials provisioned by the Tenant.</li>
        </ul>
        <h3>3. Screen-Based Plans & Acceptable Use</h3>
        <p>Plan entitlements (Starter: 1 Screen, Professional: 2 Screens, Enterprise: 4 Screens) and device limits are enforced server-side. Tenants must not circumvent RBAC, tenant isolation, or device limits.</p>
        <h3>4. Governing Law & Jurisdiction</h3>
        <p>Governed by the laws of India, subject to the competent courts in <code>Gujarat, India</code> [jurisdiction details subject to legal entity verification].</p>
      `
    },
    {
      slug: 'privacy-policy',
      title: 'Privacy Policy',
      category: 'Privacy & Data',
      audienceRole: 'All Users',
      version: '1.0.0',
      effectiveDate: nowDate,
      lastUpdated: nowDate,
      published: true,
      requiresReacceptance: true,
      summary: 'Explains personal data collection, Data Fiduciary vs Data Processor roles, DPDP Act 2023 rights, and Google Limited Use compliance.',
      relatedSlugs: ['cookie-policy', 'dpa', 'data-retention-deletion', 'grievance-redressal-policy'],
      contentHtml: `
        <h3>1. Role Distinction: Data Fiduciary vs. Data Processor</h3>
        <ul>
          <li><strong>Data Fiduciary:</strong> Royal Cinema acts as Data Fiduciary for Cinema Owner registration, SaaS billing, support tickets, and direct customer platform accounts created on <code>royalcinema.in</code>.</li>
          <li><strong>Data Processor:</strong> When a Cinema Tenant uses Box Office POS, Food POS, or E-Billing to process its patrons' ticket bookings and food orders, the Cinema Tenant acts as Data Fiduciary and Royal Cinema processes such data as a Data Processor on the Tenant's behalf.</li>
        </ul>
        <h3>2. Personal Data Collected</h3>
        <p>Depending on your role: Name, Email address, Mobile number, Password hash (salted scrypt — never plaintext), Booking IDs, Seat & Show details, Food Orders, KOTs, GST invoices, and Payment Gateway transaction references.</p>
        <p><strong>Sensitive Payment Rule:</strong> Royal Cinema <strong>never stores</strong> card CVV, ATM/UPI PIN, or OTPs.</p>
        <h3>3. Google OAuth 2.0 & API Services User Data Policy</h3>
        <p>If you choose Google Sign-In, Royal Cinema requests only basic identity scopes (profile name and email) solely for authentication. Royal Cinema's use of information received from Google APIs adheres to the Google API Services User Data Policy, including Limited Use requirements: we never sell Google user data, never use it for targeted advertising, and never train generalized AI/ML models on it. Note: Inclusion of this policy does not constitute Google verification or approval unless formally granted in Google Cloud Console.</p>
        <h3>4. Your Rights (DPDP Act, 2023 & Rules, 2025)</h3>
        <p>You may request access, correction, erasure of personal data, or withdrawal of optional consent through the Legal & Compliance Centre or by contacting our Grievance Officer.</p>
      `
    },
    {
      slug: 'cookie-policy',
      title: 'Cookie Policy',
      category: 'Privacy & Data',
      audienceRole: 'All Users',
      version: '1.0.0',
      effectiveDate: nowDate,
      lastUpdated: nowDate,
      published: true,
      requiresReacceptance: false,
      summary: 'Details strictly necessary authentication cookies (`rc_session`) and optional analytics consent.',
      relatedSlugs: ['privacy-policy', 'third-party-integrations-policy'],
      contentHtml: `
        <h3>1. Strictly Necessary Cookies & Storage</h3>
        <p>Royal Cinema uses <code>HttpOnly; SameSite=Lax</code> session cookies (<code>rc_session</code>) and essential browser storage (<code>sessionStorage</code> for Seat QR context preservation during login) required for security, CSRF prevention, and authentication.</p>
        <h3>2. Optional Analytics & Marketing</h3>
        <p>Optional analytics or marketing preferences are never pre-selected and require explicit opt-in consent, which can be withdrawn at any time in your account's Legal Preferences.</p>
      `
    },
    {
      slug: 'subscription-trial-policy',
      title: 'Subscription & Free Trial Policy',
      category: 'SaaS & B2B',
      audienceRole: 'Cinema Owner',
      version: '1.0.0',
      effectiveDate: nowDate,
      lastUpdated: nowDate,
      published: true,
      requiresReacceptance: true,
      summary: 'Covers screen-based pricing, 15-day free trial, 3-day & 1-day expiry reminders, suspension, and post-expiry retention.',
      relatedSlugs: ['saas-terms', 'payment-terms', 'refund-cancellation-policy'],
      contentHtml: `
        <h3>1. Screen-Based Subscription Plans</h3>
        <ul>
          <li><strong>Single Screen (1 Screen):</strong> ₹35,000/year (up to 2 devices).</li>
          <li><strong>Twin Multiplex (2 Screens):</strong> ₹60,000/year (up to 4 devices).</li>
          <li><strong>Multiplex Pro / Enterprise (4 Screens):</strong> Contact for Pricing (custom Owner-configured pricing above ₹60,000/year, up to 8 devices).</li>
        </ul>
        <h3>2. 15-Day Free Trial & Expiry Reminders</h3>
        <p>Eligible new cinema tenants may receive a <strong>15-day free trial</strong>. Automated reminders are triggered <strong>3 days</strong> and <strong>1 day</strong> before trial or plan expiry.</p>
        <h3>3. Renewal, Failed Payments & Suspension</h3>
        <p>If payment fails or a subscription expires or is cancelled, ERP operational workspaces are restricted server-side until renewed. <strong>Historical tenant bookings, tickets, food orders, and GST invoices are preserved</strong> and never deleted upon expiry.</p>
      `
    },
    {
      slug: 'payment-terms',
      title: 'Payment Terms & Conditions',
      category: 'Billing & GST',
      audienceRole: 'All Users',
      version: '1.0.0',
      effectiveDate: nowDate,
      lastUpdated: nowDate,
      published: true,
      requiresReacceptance: false,
      summary: 'Payment gateway verification, GST disclosures (CGST/SGST & SAC 999632), idempotency, and settlement rules.',
      relatedSlugs: ['subscription-trial-policy', 'refund-cancellation-policy'],
      contentHtml: `
        <h3>1. Verified Payment Processing</h3>
        <p>Online SaaS subscriptions, ticket bookings, and Seat Delivery food orders are processed through configured payment gateways (Razorpay) or counter/UPI QR methods. Access or kitchen preparation is triggered only after server-side signature or payment verification.</p>
        <h3>2. GST & Statutory Disclosures</h3>
        <p>Applicable Indian GST (CGST + SGST) is itemized on SaaS invoices (SAC 999632) and cinema F&B bills (5% GST on food & beverage concessions where applicable). Final GST classification should be verified by the Tenant's Chartered Accountant.</p>
      `
    },
    {
      slug: 'refund-cancellation-policy',
      title: 'Refund & Cancellation Policy',
      category: 'Billing & GST',
      audienceRole: 'All Users',
      version: '1.0.0',
      effectiveDate: nowDate,
      lastUpdated: nowDate,
      published: true,
      requiresReacceptance: false,
      summary: 'Separate cancellation and refund rules for SaaS subscriptions, movie tickets, and F&B kitchen orders.',
      relatedSlugs: ['subscription-trial-policy', 'ticket-booking-terms', 'food-ordering-terms'],
      contentHtml: `
        <h3>1. SaaS Subscriptions</h3>
        <p>Tenants may cancel non-renewal at any time; access remains active until the end of the paid billing cycle. Duplicate or erroneous charges verified by payment logs are eligible for reversal.</p>
        <h3>2. Movie Tickets & Food Orders</h3>
        <p>Movie ticket cancellations follow the respective Cinema's showtime cutoff rules. Concession F&B orders are custom-prepared upon Kitchen KDS acceptance and generally cannot be cancelled once preparation begins, unless an item is unavailable or payment failed.</p>
      `
    },
    {
      slug: 'acceptable-use-policy',
      title: 'Acceptable Use Policy',
      category: 'SaaS & B2B',
      audienceRole: 'Cinema Owner',
      version: '1.0.0',
      effectiveDate: nowDate,
      lastUpdated: nowDate,
      published: true,
      requiresReacceptance: false,
      summary: 'Prohibited conduct including unauthorized scraping, token tampering, cross-tenant probing, and credential sharing.',
      relatedSlugs: ['saas-terms', 'information-security-policy'],
      contentHtml: `
        <p>Users must not attempt to bypass authentication, tamper with Seat QR HMAC signatures, probe cross-tenant APIs, automate bulk seat locking without payment intent, or upload unlawful content.</p>
      `
    },
    {
      slug: 'dpa',
      title: 'Data Processing Agreement (DPA)',
      category: 'Privacy & Data',
      audienceRole: 'Cinema Owner',
      version: '1.0.0',
      effectiveDate: nowDate,
      lastUpdated: nowDate,
      published: true,
      requiresReacceptance: true,
      summary: 'B2B Data Processing terms defining Royal Cinema as Data Processor and Cinema Tenant as Data Fiduciary under DPDP Act 2023.',
      relatedSlugs: ['privacy-policy', 'saas-terms', 'information-security-policy'],
      contentHtml: `
        <h3>1. Processing Scope</h3>
        <p>Royal Cinema processes patron booking, seat, food order, and billing records strictly on documented instructions of the Cinema Tenant (Data Fiduciary) to deliver Box Office, F&B POS, KDS, and E-Bill services.</p>
        <h3>2. Sub-Processors & Security</h3>
        <p>Primary storage is hosted on MongoDB Atlas with tenant isolation, role-based access controls, encrypted transport (HTTPS/TLS), and audit logging.</p>
      `
    },
    {
      slug: 'data-retention-deletion',
      title: 'Data Retention & Data Deletion Policy',
      category: 'Privacy & Data',
      audienceRole: 'All Users',
      version: '1.0.0',
      effectiveDate: nowDate,
      lastUpdated: nowDate,
      published: true,
      requiresReacceptance: false,
      summary: 'Retention schedules for active accounts, GST/tax records, audit logs, and DPDP data erasure workflows.',
      relatedSlugs: ['privacy-policy', 'grievance-redressal-policy'],
      contentHtml: `
        <h3>1. Retention Windows</h3>
        <ul>
          <li><strong>Invoices & GST Records:</strong> Retained for statutory tax compliance periods under Indian GST law (subject to CA/legal review).</li>
          <li><strong>Session & OTP Tokens:</strong> Short-lived TTLs (5-minute OTPs; 24-hour sessions).</li>
          <li><strong>Account Deletion Requests:</strong> Users may submit a Data Deletion Request via the Legal Centre. Personal identifiers are anonymized/erased unless retention is legally mandated.</li>
        </ul>
      `
    },
    {
      slug: 'information-security-policy',
      title: 'Information Security Policy',
      category: 'Security & Compliance',
      audienceRole: 'All Users',
      version: '1.0.0',
      effectiveDate: nowDate,
      lastUpdated: nowDate,
      published: true,
      requiresReacceptance: false,
      summary: 'Technical and organizational safeguards including password hashing, RBAC, rate limiting, and CERT-In incident readiness.',
      relatedSlugs: ['acceptable-use-policy', 'dpa'],
      contentHtml: `
        <h3>1. Controls Implemented</h3>
        <p>Salted scrypt password hashing, HMAC-signed session tokens, strict tenant isolation, role-based endpoint authorization, API rate limiting, HTTP security headers (<code>X-Content-Type-Options</code>, <code>X-Frame-Options</code>), and audit logging.</p>
        <h3>2. Incident Response</h3>
        <p>Security incidents are logged and escalated in accordance with applicable Indian CERT-In Directions, 2022 and DPDP breach notification obligations (where applicable).</p>
      `
    },
    {
      slug: 'sla',
      title: 'Service Level Agreement (SLA)',
      category: 'SaaS & B2B',
      audienceRole: 'Cinema Owner',
      version: '1.0.0',
      effectiveDate: nowDate,
      lastUpdated: nowDate,
      published: true,
      requiresReacceptance: false,
      summary: 'Service availability targets, scheduled maintenance, and WhatsApp/email support response commitments.',
      relatedSlugs: ['saas-terms', 'subscription-trial-policy'],
      contentHtml: `
        <p>Royal Cinema targets high cloud availability across web and Electron desktop counters with offline queue resilience for supported POS workflows. Scheduled maintenance windows and incident notices are communicated to active tenants.</p>
      `
    },
    {
      slug: 'customer-terms',
      title: 'Customer Terms & Conditions',
      category: 'Customer Terms',
      audienceRole: 'Movie & Food Customers',
      version: '1.0.0',
      effectiveDate: nowDate,
      lastUpdated: nowDate,
      published: true,
      requiresReacceptance: true,
      summary: 'General terms for cinema patrons using Royal Cinema booking portals, My Tickets, and Royal Concessions.',
      relatedSlugs: ['ticket-booking-terms', 'food-ordering-terms', 'privacy-policy'],
      contentHtml: `
        <p>These terms govern individual cinema patrons creating accounts, booking movie tickets, scanning Seat QR codes, and tracking food orders at participating Royal Cinema ERP partner theatres.</p>
      `
    },
    {
      slug: 'ticket-booking-terms',
      title: 'Movie Ticket Booking Terms',
      category: 'Customer Terms',
      audienceRole: 'Movie Customers',
      version: '1.0.0',
      effectiveDate: nowDate,
      lastUpdated: nowDate,
      published: true,
      requiresReacceptance: true,
      summary: 'Rules for seat selection, temporary seat locks, booking confirmation, Gate QR entry validation, and showtime policies.',
      relatedSlugs: ['customer-terms', 'refund-cancellation-policy'],
      contentHtml: `
        <p>Movie tickets are valid only for the specified cinema branch, screen, show date, time, and seat(s). Entry is subject to Gate QR verification and cinema house rules.</p>
      `
    },
    {
      slug: 'food-ordering-terms',
      title: 'Food Ordering & Seat Delivery Terms',
      category: 'Customer Terms',
      audienceRole: 'Food Customers',
      version: '1.0.0',
      effectiveDate: nowDate,
      lastUpdated: nowDate,
      published: true,
      requiresReacceptance: true,
      summary: 'Rules for Seat QR verification, Booking ID auto-fill, 5% GST billing, Kitchen KDS dispatch, and pickup code handover.',
      relatedSlugs: ['customer-terms', 'refund-cancellation-policy', 'payment-terms'],
      contentHtml: `
        <p>Seat Delivery orders require valid seat or booking verification. Upon payment confirmation, orders route directly to the Kitchen Display System (KDS) with a unique KOT number and 6-character secret pickup verification code.</p>
      `
    },
    {
      slug: 'staff-access-policy',
      title: 'Employee & Staff Access Policy',
      category: 'Security & Compliance',
      audienceRole: 'Cinema Staff',
      version: '1.0.0',
      effectiveDate: nowDate,
      lastUpdated: nowDate,
      published: true,
      requiresReacceptance: true,
      summary: 'Confidentiality, least-privilege RBAC rules, and auditability for Branch Managers, Cashiers, and Food Staff.',
      relatedSlugs: ['acceptable-use-policy', 'information-security-policy'],
      contentHtml: `
        <p>Cinema Staff accounts are strictly scoped (Cashier: Box Office; Food Staff: F&B POS & KDS; Branch Manager: assigned branch operations). Staff must protect patron personal data, never share credentials, and acknowledge that all POS/KDS actions are audit-logged.</p>
      `
    },
    {
      slug: 'ip-copyright-policy',
      title: 'Intellectual Property & Copyright Policy',
      category: 'Governance & IP',
      audienceRole: 'All Users',
      version: '1.0.0',
      effectiveDate: nowDate,
      lastUpdated: nowDate,
      published: true,
      requiresReacceptance: false,
      summary: 'Ownership of Royal Cinema ERP software, 3D food visuals, trademarks, and third-party movie/brand assets.',
      relatedSlugs: ['saas-terms', 'third-party-integrations-policy'],
      contentHtml: `
        <p>All Royal Cinema ERP software, UI designs, workflows, and original assets are protected under Indian copyright and intellectual property laws. Partner cinema names and movie posters belong to their respective owners/distributors.</p>
      `
    },
    {
      slug: 'grievance-redressal-policy',
      title: 'Grievance Redressal Policy',
      category: 'Governance & IP',
      audienceRole: 'All Users',
      version: '1.0.0',
      effectiveDate: nowDate,
      lastUpdated: nowDate,
      published: true,
      requiresReacceptance: false,
      summary: 'Dedicated Indian Grievance Officer contact, complaint reference tracking, and DPDP/Consumer Protection escalation.',
      relatedSlugs: ['privacy-policy', 'data-retention-deletion'],
      contentHtml: `
        <p>In accordance with the Information Technology Act, 2000, Consumer Protection (E-Commerce) Rules, 2020, and DPDP Act, 2023, users may submit complaints or data rights requests through the Grievance Form in the Legal & Compliance Centre and track resolution using their assigned Reference Number.</p>
      `
    },
    {
      slug: 'third-party-integrations-policy',
      title: 'Third-Party Services & Integrations Policy',
      category: 'Governance & IP',
      audienceRole: 'All Users',
      version: '1.0.0',
      effectiveDate: nowDate,
      lastUpdated: nowDate,
      published: true,
      requiresReacceptance: false,
      summary: 'Discloses active integrations (Google OAuth 2.0, Google Fonts, Razorpay, MongoDB Atlas, Gmail SMTP) and excludes unintegrated services.',
      relatedSlugs: ['privacy-policy', 'cookie-policy'],
      contentHtml: `
        <h3>Currently Integrated Services</h3>
        <ul>
          <li><strong>Google OAuth 2.0 / Sign-In:</strong> Used strictly for user authentication when chosen by the user. Subject to Google API Services User Data Policy & Limited Use.</li>
          <li><strong>Google Fonts:</strong> Loaded for web typography.</li>
          <li><strong>Razorpay:</strong> Online payment processing for subscriptions, bookings, and F&B orders.</li>
          <li><strong>MongoDB Atlas:</strong> Cloud database persistence.</li>
          <li><strong>Gmail SMTP / Nodemailer:</strong> Transactional OTP and booking/invoice email delivery.</li>
        </ul>
        <p>Google Maps Platform, Google Analytics, Google Tag Manager, and YouTube Data APIs are not active in the current build unless explicitly enabled with user consent.</p>
      `
    }
  ];

  return docs.map((d, i) => ({
    id: `ldoc_${String(i + 1).padStart(2, '0')}`,
    ...d,
    versionHistory: [
      { version: d.version, effectiveDate: d.effectiveDate, summary: 'Initial structured release in Legal & Compliance Centre' }
    ]
  }));
}

function buildInitialComplianceMatrix() {
  const verifiedDate = '2026-12-14';
  return [
    {
      id: 'cmp_dpdp_2023',
      lawOrPolicy: 'Digital Personal Data Protection Act, 2023 & DPDP Rules, 2025',
      clause: 'Sections 4–14 (Consent, Notice, Data Principal Rights, Erasure, Fiduciary/Processor)',
      sourceUrl: 'https://www.meity.gov.in',
      applicability: 'Applies to collection/processing of customer & tenant personal data in India; subject to phased commencement notifications.',
      productChange: 'Consent capture, optional consent separation, withdrawal, and data access/deletion request workflow in Legal Centre.',
      status: 'Implemented (Pending Legal Review)',
      legalReviewRequired: true,
      lastVerified: verifiedDate
    },
    {
      id: 'cmp_it_act_2000',
      lawOrPolicy: 'Information Technology Act, 2000 & SPDI Rules, 2011',
      clause: 'Sections 43A, 72A & Grievance Officer disclosure',
      sourceUrl: 'https://www.indiacode.nic.in',
      applicability: 'Applies to reasonable security practices, password hashing, and grievance redressal.',
      productChange: 'Salted scrypt hashing, HTTPS headers, configurable Grievance Officer & complaint tracker.',
      status: 'Requires Company Details',
      legalReviewRequired: true,
      lastVerified: verifiedDate
    },
    {
      id: 'cmp_certin_2022',
      lawOrPolicy: 'CERT-In Directions, 2022',
      clause: 'Cyber Security Incident Reporting & Log Retention (180 days)',
      sourceUrl: 'https://www.cert-in.org.in',
      applicability: 'Applies to SaaS infrastructure & security incident reporting in India.',
      productChange: 'Structured audit logs & security incident section in Information Security Policy.',
      status: 'Operational Process Required',
      legalReviewRequired: true,
      lastVerified: verifiedDate
    },
    {
      id: 'cmp_cpa_2019',
      lawOrPolicy: 'Consumer Protection Act, 2019 & E-Commerce Rules, 2020',
      clause: 'Rule 4–6 (Grievance Officer, Transparent Pricing, No Pre-Ticked Consent)',
      sourceUrl: 'https://consumeraffairs.nic.in',
      applicability: 'Applies to consumer movie ticket bookings and Seat Delivery food orders.',
      productChange: 'Clear GST/subtotal breakdown, un-checked optional consents, Grievance reference tracking.',
      status: 'Implemented (Requires Entity Details)',
      legalReviewRequired: true,
      lastVerified: verifiedDate
    },
    {
      id: 'cmp_cgst_2017',
      lawOrPolicy: 'CGST Act, 2017 & GST Rules',
      clause: 'Tax Invoice, SAC 999632 (Cinema/SaaS), 5% F&B GST',
      sourceUrl: 'https://www.cbic.gov.in',
      applicability: 'Applies to SaaS subscription invoicing, ticket fees, and F&B concession billing.',
      productChange: 'Itemized CGST/SGST calculation on E-Bills, Food POS, and SaaS Invoices.',
      status: 'Pending CA / GST Review',
      legalReviewRequired: true,
      lastVerified: verifiedDate
    },
    {
      id: 'cmp_rbi_payments',
      lawOrPolicy: 'RBI Payment Aggregator & Card Tokenization Guidelines',
      clause: 'Prohibition on storing card CVV/PIN/OTP by merchants/SaaS',
      sourceUrl: 'https://www.rbi.org.in',
      applicability: 'Applies to online payments via Razorpay & UPI.',
      productChange: 'Zero card CVV/PIN/OTP storage; server-side Razorpay signature verification.',
      status: 'Implemented',
      legalReviewRequired: false,
      lastVerified: verifiedDate
    },
    {
      id: 'cmp_google_oauth',
      lawOrPolicy: 'Google API Services User Data Policy & OAuth 2.0 Policies',
      clause: 'Transparency, Minimization, Limited Use, Privacy Policy Disclosure',
      sourceUrl: 'https://developers.google.com/terms/api-services-user-data-policy',
      applicability: 'Applies to Google OAuth 2.0 Sign-In integration in oauthService.js.',
      productChange: 'Disclosed in Privacy Policy & Third-Party Policy; limited to auth scopes; no Google approval claimed.',
      status: 'Implemented (Console Verification Needed for Prod)',
      legalReviewRequired: false,
      lastVerified: verifiedDate
    }
  ];
}

function ensureSeeded() {
  let docs = db.getLegalDocuments();
  if (!Array.isArray(docs) || docs.length === 0) {
    docs = buildInitialDocuments();
    db.saveLegalDocuments(docs);
  } else {
    const subIdx = docs.findIndex(d => d && d.slug === 'subscription-trial-policy');
    if (subIdx !== -1 && /9,999|16,999|24,999/.test(String(docs[subIdx].contentHtml || ''))) {
      const freshSub = buildInitialDocuments().find(d => d.slug === 'subscription-trial-policy');
      if (freshSub) {
        docs[subIdx] = { ...docs[subIdx], contentHtml: freshSub.contentHtml, lastUpdated: freshSub.lastUpdated };
        db.saveLegalDocuments(docs);
      }
    }
  }
  let matrix = db.getLegalComplianceMatrix();
  if (!Array.isArray(matrix) || matrix.length === 0) {
    matrix = buildInitialComplianceMatrix();
    db.saveLegalComplianceMatrix(matrix);
  }
  let settings = db.getLegalSettings();
  if (!settings || typeof settings !== 'object') {
    settings = { ...DEFAULT_LEGAL_SETTINGS };
    db.saveLegalSettings(settings);
  }
  return { docs, matrix, settings };
}

function listPublishedDocuments({ role = '', q = '' } = {}) {
  const { docs } = ensureSeeded();
  const rFilter = String(role || '').trim().toLowerCase();
  const query = String(q || '').trim().toLowerCase();
  return docs
    .filter(d => d.published !== false)
    .filter(d => !rFilter || rFilter === 'all' || String(d.audienceRole || '').toLowerCase().includes(rFilter))
    .filter(d => !query || `${d.title} ${d.category} ${d.summary} ${d.audienceRole}`.toLowerCase().includes(query))
    .map(({ contentHtml, ...meta }) => meta);
}

function getDocumentBySlug(slug) {
  const clean = String(slug || '').trim().toLowerCase();
  if (!clean) return null;
  const { docs } = ensureSeeded();
  return docs.find(d => d.slug === clean && d.published !== false) || null;
}

function getPublicLegalSettings() {
  const { settings } = ensureSeeded();
  return settings;
}

function getComplianceMatrix() {
  const { matrix } = ensureSeeded();
  return matrix;
}

async function recordConsent({ authSession, consents = [], context = 'registration', ipAddress = '', userAgent = '' }) {
  if (!authSession || !(authSession.userId || authSession.id)) {
    return { ok: false, statusCode: 401, error: 'Authentication required to record legal consent.' };
  }
  const cleanConsents = Array.isArray(consents) ? consents : [];
  if (!cleanConsents.length) {
    return { ok: false, statusCode: 400, error: 'At least one consent item is required.' };
  }
  const { docs } = ensureSeeded();
  const existing = db.getLegalConsents();
  const now = new Date().toISOString();
  const userId = String(authSession.userId || authSession.id);
  const tenantId = authSession.companyId || null;
  const created = [];

  for (const item of cleanConsents) {
    const slug = String(item.documentSlug || item.slug || '').trim().toLowerCase();
    const consentType = String(item.consentType || 'mandatory_terms').trim();
    const accepted = Boolean(item.accepted);
    const doc = docs.find(d => d.slug === slug);
    const rec = {
      id: 'lcon_' + crypto.randomBytes(6).toString('hex'),
      userId,
      userEmail: authSession.email || null,
      tenantId,
      documentSlug: slug || 'general',
      documentVersion: doc ? doc.version : String(item.documentVersion || '1.0.0'),
      consentType,
      accepted,
      withdrawnAt: accepted ? null : now,
      context: String(context || 'account'),
      ipAddress: String(ipAddress || '').slice(0, 64),
      userAgent: String(userAgent || '').slice(0, 180),
      createdAt: now
    };
    existing.unshift(rec);
    created.push(rec);
  }

  db.saveLegalConsents(existing);
  await db.flushWrites();
  return { ok: true, recorded: created };
}

function getMyConsents(authSession) {
  if (!authSession || !(authSession.userId || authSession.id)) {
    return { ok: false, statusCode: 401, error: 'Authentication required.' };
  }
  const userId = String(authSession.userId || authSession.id);
  const all = db.getLegalConsents();
  const mine = all.filter(c => String(c.userId) === userId);
  return { ok: true, consents: mine };
}

async function withdrawOptionalConsent({ authSession, consentType }) {
  if (!authSession || !(authSession.userId || authSession.id)) {
    return { ok: false, statusCode: 401, error: 'Authentication required.' };
  }
  const cleanType = String(consentType || '').trim();
  if (!['optional_marketing', 'optional_analytics'].includes(cleanType)) {
    return { ok: false, statusCode: 400, error: 'Only optional_marketing or optional_analytics consents can be withdrawn here.' };
  }
  return recordConsent({
    authSession,
    consents: [{ documentSlug: 'privacy-policy', consentType: cleanType, accepted: false }],
    context: 'withdrawal'
  });
}

async function submitGrievanceOrDataRequest({ authSession = null, payload = {} }) {
  const type = ['grievance', 'data_access', 'data_correction', 'data_deletion', 'consent_withdrawal'].includes(payload.type)
    ? payload.type
    : 'grievance';
  const requesterName = String(payload.name || authSession?.name || '').trim();
  const requesterEmail = String(payload.email || authSession?.email || '').trim().toLowerCase();
  const subject = String(payload.subject || '').trim();
  const description = String(payload.description || '').trim();
  if (!requesterName || !requesterEmail || !subject || !description) {
    return { ok: false, statusCode: 400, error: 'Name, email, subject, and description are required.' };
  }
  const now = new Date().toISOString();
  const refNum = 'RC-GRV-' + Date.now().toString().slice(-6) + '-' + crypto.randomBytes(2).toString('hex').toUpperCase();
  const record = {
    id: 'grv_' + crypto.randomBytes(6).toString('hex'),
    referenceNumber: refNum,
    type,
    userId: authSession ? String(authSession.userId || authSession.id || '') : null,
    tenantId: authSession?.companyId || null,
    requesterName: requesterName.slice(0, 100),
    requesterEmail: requesterEmail.slice(0, 120),
    requesterPhone: String(payload.phone || '').trim().slice(0, 24),
    subject: subject.slice(0, 160),
    description: description.slice(0, 2000),
    status: 'Submitted',
    resolutionNote: '',
    createdAt: now,
    updatedAt: now
  };
  const list = db.getLegalGrievances();
  list.unshift(record);
  db.saveLegalGrievances(list);
  await db.flushWrites();
  return { ok: true, grievance: record };
}

function getMyGrievances(authSession, referenceNumber = '') {
  const list = db.getLegalGrievances();
  if (referenceNumber) {
    const cleanRef = String(referenceNumber).trim().toUpperCase();
    const match = list.find(g => String(g.referenceNumber).toUpperCase() === cleanRef);
    if (!match) return { ok: false, statusCode: 404, error: 'Reference number not found.' };
    if (match.userId && (!authSession || String(authSession.userId || authSession.id) !== String(match.userId))) {
      return { ok: false, statusCode: 403, error: 'Sign in with the submitting account to view this request.' };
    }
    return { ok: true, grievances: [match] };
  }
  if (!authSession) {
    return { ok: false, statusCode: 401, error: 'Authentication or reference number required.' };
  }
  const uid = String(authSession.userId || authSession.id || '');
  const uEmail = String(authSession.email || '').toLowerCase();
  return {
    ok: true,
    grievances: list.filter(g => (uid && g.userId === uid) || (uEmail && g.requesterEmail === uEmail))
  };
}

// SaaS Owner Admin Operations
function adminListDocuments() {
  const { docs } = ensureSeeded();
  return docs;
}

async function adminSaveDocument({ actor, doc }) {
  const slug = String(doc?.slug || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
  const title = String(doc?.title || '').trim();
  const contentHtml = String(doc?.contentHtml || '').trim();
  if (!slug || !title || !contentHtml) {
    return { ok: false, statusCode: 400, error: 'Slug, title, and contentHtml are required.' };
  }
  const { docs } = ensureSeeded();
  const idx = docs.findIndex(d => d.slug === slug);
  const nowDate = new Date().toISOString().slice(0, 10);
  const nextVer = String(doc.version || (idx >= 0 ? docs[idx].version : '1.0.0')).trim();

  if (idx >= 0) {
    const prev = docs[idx];
    const history = Array.isArray(prev.versionHistory) ? [...prev.versionHistory] : [];
    if (nextVer !== prev.version) {
      history.unshift({ version: nextVer, effectiveDate: doc.effectiveDate || nowDate, summary: doc.changeNote || 'Updated by SaaS Owner' });
    }
    docs[idx] = {
      ...prev,
      title,
      category: doc.category || prev.category,
      audienceRole: doc.audienceRole || prev.audienceRole,
      version: nextVer,
      effectiveDate: doc.effectiveDate || nowDate,
      lastUpdated: nowDate,
      published: doc.published !== undefined ? Boolean(doc.published) : prev.published,
      requiresReacceptance: doc.requiresReacceptance !== undefined ? Boolean(doc.requiresReacceptance) : prev.requiresReacceptance,
      summary: doc.summary || prev.summary,
      contentHtml,
      versionHistory: history
    };
  } else {
    docs.push({
      id: 'ldoc_' + crypto.randomBytes(4).toString('hex'),
      slug,
      title,
      category: doc.category || 'General',
      audienceRole: doc.audienceRole || 'All Users',
      version: nextVer,
      effectiveDate: doc.effectiveDate || nowDate,
      lastUpdated: nowDate,
      published: doc.published !== false,
      requiresReacceptance: Boolean(doc.requiresReacceptance),
      summary: doc.summary || '',
      relatedSlugs: Array.isArray(doc.relatedSlugs) ? doc.relatedSlugs : [],
      contentHtml,
      versionHistory: [{ version: nextVer, effectiveDate: doc.effectiveDate || nowDate, summary: 'Created by SaaS Owner' }]
    });
  }

  db.saveLegalDocuments(docs);
  supportRbacService.recordAuditLog({
    actorName: actor?.name || actor?.email || 'SaaS Owner',
    action: 'LEGAL_DOCUMENT_SAVED',
    targetResource: slug,
    details: { version: nextVer }
  });
  await db.flushWrites();
  return { ok: true, document: docs.find(d => d.slug === slug) };
}

async function adminTogglePublish({ actor, slug, published }) {
  const { docs } = ensureSeeded();
  const idx = docs.findIndex(d => d.slug === String(slug || '').trim().toLowerCase());
  if (idx === -1) return { ok: false, statusCode: 404, error: 'Document not found.' };
  docs[idx].published = Boolean(published);
  docs[idx].lastUpdated = new Date().toISOString().slice(0, 10);
  db.saveLegalDocuments(docs);
  supportRbacService.recordAuditLog({
    actorName: actor?.name || 'SaaS Owner',
    action: docs[idx].published ? 'LEGAL_DOCUMENT_PUBLISHED' : 'LEGAL_DOCUMENT_UNPUBLISHED',
    targetResource: docs[idx].slug
  });
  await db.flushWrites();
  return { ok: true, document: docs[idx] };
}

function adminGetConsentLogs() {
  return db.getLegalConsents();
}

function adminGetGrievances() {
  return db.getLegalGrievances();
}

async function adminUpdateGrievance({ actor, id, status, resolutionNote = '' }) {
  const list = db.getLegalGrievances();
  const idx = list.findIndex(g => g.id === id || g.referenceNumber === id);
  if (idx === -1) return { ok: false, statusCode: 404, error: 'Grievance not found.' };
  list[idx].status = ['Submitted', 'Under Review', 'Resolved', 'Rejected'].includes(status) ? status : list[idx].status;
  list[idx].resolutionNote = String(resolutionNote || list[idx].resolutionNote || '').slice(0, 1000);
  list[idx].updatedAt = new Date().toISOString();
  db.saveLegalGrievances(list);
  supportRbacService.recordAuditLog({
    actorName: actor?.name || 'SaaS Owner',
    action: 'LEGAL_GRIEVANCE_UPDATED',
    targetResource: list[idx].referenceNumber,
    details: { status: list[idx].status }
  });
  await db.flushWrites();
  return { ok: true, grievance: list[idx] };
}

async function adminUpdateLegalSettings({ actor, settings }) {
  const { settings: current } = ensureSeeded();
  const updated = { ...current, ...settings, lastVerifiedAt: new Date().toISOString().slice(0, 10) };
  db.saveLegalSettings(updated);
  supportRbacService.recordAuditLog({
    actorName: actor?.name || 'SaaS Owner',
    action: 'LEGAL_SETTINGS_UPDATED',
    targetResource: 'legal_settings'
  });
  await db.flushWrites();
  return { ok: true, settings: updated };
}

function getOutstandingReacceptance(authSession) {
  if (!authSession || !(authSession.userId || authSession.id)) {
    return { ok: false, statusCode: 401, error: 'Authentication required.' };
  }
  const { docs } = ensureSeeded();
  const userId = String(authSession.userId || authSession.id);
  const userConsents = (db.getLegalConsents() || []).filter(c => String(c.userId) === userId && c.accepted === true);
  const outstanding = docs
    .filter(d => d.published !== false && d.requiresReacceptance === true)
    .filter(d => !userConsents.some(c => c.documentSlug === d.slug && c.documentVersion === d.version))
    .map(({ contentHtml, ...meta }) => meta);
  return { ok: true, outstanding };
}

module.exports = {
  DEFAULT_LEGAL_SETTINGS,
  listPublishedDocuments,
  getDocumentBySlug,
  getPublicLegalSettings,
  getComplianceMatrix,
  recordConsent,
  getMyConsents,
  withdrawOptionalConsent,
  getOutstandingReacceptance,
  submitGrievanceOrDataRequest,
  getMyGrievances,
  adminListDocuments,
  adminSaveDocument,
  adminTogglePublish,
  adminGetConsentLogs,
  adminGetGrievances,
  adminUpdateGrievance,
  adminUpdateLegalSettings
};
