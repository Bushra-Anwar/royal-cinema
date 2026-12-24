const path = require('node:path');
const mongoStore = require('./mongoStore');
const { PRESERVED_FOOD_PRODUCTS } = require('./foodCatalogSeed');
const {
  getDataDir,
  getCompaniesFile,
  getUsersFile,
  getBookingsFile,
  getDemoEnquiriesFile,
  getContactEnquiriesFile,
  getTicketsFile,
  getCallRequestsFile,
  getChatMessagesFile,
  getInvoicesFile,
  getEBillsFile,
  getDevicesFile,
  getReleasesFile
} = require('../config/paths');

function readJson(filePath) {
  if (!mongoStore.isMongoActive()) {
    throw new Error('MongoDB Atlas store is not initialized. Call await db.initStorage() first.');
  }
  return mongoStore.getCollection(filePath);
}

function writeJson(filePath, data) {
  if (!mongoStore.isMongoActive()) {
    throw new Error('MongoDB Atlas store is not initialized. Call await db.initStorage() first.');
  }
  return mongoStore.saveCollection(filePath, data);
}

function getCompanies() {
  const list = readJson(getCompaniesFile()) || [];
  // Ensure every company has a branches array
  let updated = false;
  list.forEach(c => {
    if (!Array.isArray(c.branches) || c.branches.length === 0) {
      c.branches = [
        {
          id: 'br-' + c.id + '-01',
          name: c.name + ' — Ahmedabad Main',
          city: 'Ahmedabad',
          state: 'Gujarat',
          screensCount: 4,
          screens: ['Audi 1 (Dolby Atmos)', 'Audi 2 (4K Laser)', 'Audi 3 (VIP)', 'Audi 4 (IMAX)'],
          branchAdmin: c.adminUsername,
          status: 'active',
          subscription: {
            planName: 'Enterprise',
            billingCycle: 'Yearly',
            amountPaid: '₹24,999',
            paidDate: '2026-11-15',
            validTill: '2027-11-15',
            status: 'Active',
            devicesLimit: 8
          },
          devices: [
            { id: 'dev-01', name: 'Box Office Counter 01', lastActive: 'Today · 18:40', status: 'Active' },
            { id: 'dev-02', name: 'Concessions POS 01', lastActive: 'Today · 18:35', status: 'Active' }
          ]
        },
        {
          id: 'br-' + c.id + '-02',
          name: c.name + ' — Gandhinagar Twin',
          city: 'Gandhinagar',
          state: 'Gujarat',
          screensCount: 2,
          screens: ['Audi 1 (Dolby Atmos)', 'Audi 2 (Digital 2K)'],
          branchAdmin: 'gandhinagar_mgr@royalcinema.in',
          status: 'active',
          subscription: {
            planName: 'Professional',
            billingCycle: 'Yearly',
            amountPaid: '₹16,999',
            paidDate: '2026-11-15',
            validTill: '2027-11-15',
            status: 'Active',
            devicesLimit: 4
          },
          devices: [
            { id: 'dev-03', name: 'Box Office Counter 01', lastActive: 'Today · 18:20', status: 'Active' }
          ]
        },
        {
          id: 'br-' + c.id + '-03',
          name: c.name + ' — Surat Heritage',
          city: 'Surat',
          state: 'Gujarat',
          screensCount: 1,
          screens: ['Audi 1 (Heritage Single Screen)'],
          branchAdmin: 'surat_mgr@royalcinema.in',
          status: 'expired',
          subscription: {
            planName: 'Starter',
            billingCycle: 'Monthly',
            amountPaid: '₹999',
            paidDate: '2026-10-15',
            validTill: '2026-11-15', // Expired!
            status: 'Expired',
            devicesLimit: 2
          },
          devices: [
            { id: 'dev-04', name: 'Box Office Counter 01', lastActive: '2026-11-15 22:00', status: 'Restricted' }
          ]
        }
      ];
      updated = true;
    }
  });
  if (updated) saveCompanies(list);
  return list;
}

function saveCompanies(companies) {
  return writeJson(getCompaniesFile(), companies);
}

function getClients() {
  const list = readJson(path.join(getDataDir(), 'clients.json'));
  return Array.isArray(list) ? list : [];
}

function saveClients(clients) {
  return writeJson(path.join(getDataDir(), 'clients.json'), Array.isArray(clients) ? clients : []);
}

function getSubscriptions() {
  const list = readJson(path.join(getDataDir(), 'subscriptions.json'));
  return Array.isArray(list) ? list : [];
}

function saveSubscriptions(subscriptions) {
  return writeJson(path.join(getDataDir(), 'subscriptions.json'), Array.isArray(subscriptions) ? subscriptions : []);
}

function getCancellationRequests() {
  const list = readJson(path.join(getDataDir(), 'cancellation_requests.json'));
  return Array.isArray(list) ? list : [];
}

function saveCancellationRequests(requests) {
  return writeJson(path.join(getDataDir(), 'cancellation_requests.json'), Array.isArray(requests) ? requests : []);
}

function getDeviceApprovalRequests() {
  const list = readJson(path.join(getDataDir(), 'device_approval_requests.json'));
  return Array.isArray(list) ? list : [];
}

function saveDeviceApprovalRequests(requests) {
  return writeJson(path.join(getDataDir(), 'device_approval_requests.json'), Array.isArray(requests) ? requests : []);
}

function getUsers() {
  return readJson(getUsersFile()) || [];
}

function saveUsers(users) {
  return writeJson(getUsersFile(), users);
}

function getBookings() {
  return readJson(getBookingsFile()) || [];
}

function saveBookings(bookings) {
  return writeJson(getBookingsFile(), bookings);
}

function getDemoEnquiries() {
  return readJson(getDemoEnquiriesFile()) || [];
}

function saveDemoEnquiries(enquiries) {
  return writeJson(getDemoEnquiriesFile(), enquiries);
}

function getContactEnquiries() {
  return readJson(getContactEnquiriesFile()) || [];
}

function saveContactEnquiries(enquiries) {
  return writeJson(getContactEnquiriesFile(), enquiries);
}

function isDemoSeedDisabled() {
  return String(process.env.RC_ENABLE_DEMO_SEED || '').toLowerCase() !== 'true';
}

function getTickets() {
  let list = readJson(getTicketsFile());
  if ((!list || !list.length) && isDemoSeedDisabled()) {
    return Array.isArray(list) ? list : [];
  }
  if (!list || !list.length) {
    list = [
      {
        id: 'RCERP-00124',
        companyName: 'Royal Cinema Palanpur',
        branchName: 'Ahmedabad Main',
        branchId: 'br-ahm-01',
        category: 'POS & Booking',
        subcategory: 'Seat booking / Counter issue',
        subject: 'Booking module showing latency during evening weekend rush',
        description: 'Ticket booking screen is showing an error or slight delay after selecting multiple seats on Audi 1. Please inspect.',
        priority: 'Critical',
        status: 'Open',
        assignedTo: 'Ananya Sharma (Senior Tech Lead)',
        slaTarget: '15 minutes',
        createdAt: new Date(Date.now() - 25 * 60 * 1000).toISOString(),
        messages: [
          { author: 'Rajesh Sharma (Owner)', role: 'client', time: '25 mins ago', text: 'Ticket booking screen is showing an error after selecting seats on Screen 1.' },
          { author: 'Ananya Sharma (Support)', role: 'agent', time: '12 mins ago', text: 'Hi Rajesh, our engineering team has detected the temporary lock latency and is running memory garbage collection on counter node. You will receive an update in 5 mins.' }
        ]
      },
      {
        id: 'RCERP-00125',
        companyName: 'Galaxy Cinemas',
        branchName: 'Gandhinagar Twin',
        branchId: 'br-gan-02',
        category: 'Billing',
        subcategory: 'Invoice download issue',
        subject: 'Need annual GST tax invoice PDF with SAC code 999632',
        description: 'Accountant needs the consolidated GST breakdown invoice for Q3 return filing.',
        priority: 'Medium',
        status: 'In Progress',
        assignedTo: 'Vikram Mehta (Billing Operations)',
        slaTarget: '4 business hours',
        createdAt: new Date(Date.now() - 90 * 60 * 1000).toISOString(),
        messages: [
          { author: 'Galaxy Manager', role: 'client', time: '1.5 hrs ago', text: 'Please email the tax invoice PDF for Gandhinagar branch renewal.' }
        ]
      },
      {
        id: 'RCERP-00126',
        companyName: 'City Lite Cinema',
        branchName: 'Surat Heritage',
        branchId: 'br-sur-03',
        category: 'Hardware',
        subcategory: '80mm Thermal Printer',
        subject: 'Epson TM-T82III cutter alignment query',
        description: 'Configuring auto paper cut after printing 80mm concession receipt.',
        priority: 'Low',
        status: 'Resolved',
        assignedTo: 'Pooja Patel',
        slaTarget: '1 business day',
        createdAt: new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
        messages: [
          { author: 'Surat Cashier', role: 'client', time: 'Yesterday', text: 'Is ESC/POS paper cutting code 0x1D 0x56 enabled?' },
          { author: 'Pooja Patel', role: 'agent', time: 'Yesterday', text: 'Yes, paper cut signal is transmitted automatically after EOF. Tested and resolved.' }
        ]
      }
    ];
    writeJson(getTicketsFile(), list);
  }
  return list;
}

function saveTickets(tickets) {
  return writeJson(getTicketsFile(), tickets);
}

function getCallRequests() {
  let list = readJson(getCallRequestsFile());
  if ((!list || !list.length) && isDemoSeedDisabled()) {
    return Array.isArray(list) ? list : [];
  }
  if (!list || !list.length) {
    list = [
      {
        id: 'CALL-9041',
        name: 'Suresh Patel',
        phone: '+91 98250 12345',
        branch: 'Royal Cinema Ahmedabad',
        reason: 'Adding 2 new screens and upgrading to Enterprise plan',
        preferredDateTime: 'Tomorrow · 14:00 IST',
        urgency: 'High',
        status: 'Pending',
        createdAt: new Date().toISOString()
      }
    ];
    writeJson(getCallRequestsFile(), list);
  }
  return list;
}

function saveCallRequests(calls) {
  return writeJson(getCallRequestsFile(), calls);
}

function getInvoices() {
  let list = readJson(getInvoicesFile());
  if ((!list || !list.length) && isDemoSeedDisabled()) {
    return Array.isArray(list) ? list : [];
  }
  if (!list || !list.length) {
    list = [
      {
        invoiceNumber: 'RC-INV-2026-0084',
        companyName: 'Royal Cinema Palanpur',
        branchName: 'Ahmedabad Main',
        branchId: 'br-ahm-01',
        date: '15 Nov 2026',
        dueDate: '15 Nov 2027',
        plan: 'Enterprise (4 Screens)',
        cycle: 'Yearly',
        subtotal: 21185.59,
        cgst: 1906.70,
        sgst: 1906.70,
        total: 24999.00,
        status: 'Paid',
        paymentMethod: 'UPI / Bank Transfer (Ref: RC-99421)',
        sacCode: '999632',
        gstin: '24AAAPC1234H1ZV'
      },
      {
        invoiceNumber: 'RC-INV-2026-0085',
        companyName: 'Royal Cinema Palanpur',
        branchName: 'Gandhinagar Twin',
        branchId: 'br-gan-02',
        date: '15 Nov 2026',
        dueDate: '15 Nov 2027',
        plan: 'Professional (2 Screens)',
        cycle: 'Yearly',
        subtotal: 14405.93,
        cgst: 1296.53,
        sgst: 1296.53,
        total: 16999.00,
        status: 'Paid',
        paymentMethod: 'UPI / Instant Webhook',
        sacCode: '999632',
        gstin: '24AAAPC1234H1ZV'
      },
      {
        invoiceNumber: 'RC-INV-2026-0052',
        companyName: 'Royal Cinema Palanpur',
        branchName: 'Surat Heritage',
        branchId: 'br-sur-03',
        date: '15 Oct 2026',
        dueDate: '15 Nov 2026',
        plan: 'Starter (1 Screen)',
        cycle: 'Monthly',
        subtotal: 846.61,
        cgst: 76.20,
        sgst: 76.20,
        total: 999.00,
        status: 'Expired (Renewal Due)',
        paymentMethod: 'UPI Pending',
        sacCode: '999632',
        gstin: '24AAAPC1234H1ZV'
      }
    ];
    writeJson(getInvoicesFile(), list);
  }
  return list;
}

function saveInvoices(invoices) {
  return writeJson(getInvoicesFile(), invoices);
}

function getEBills() {
  let list = readJson(getEBillsFile());
  if ((!list || !list.length) && isDemoSeedDisabled()) {
    return Array.isArray(list) ? list : [];
  }
  if (!list || !list.length) {
    list = [
      {
        id: 'eb-1001',
        billNumber: 'EB-20261129-001',
        invoiceNumber: 'RC-INV-2026-1001',
        customerName: 'Aarav Patel',
        mobileNumber: '9876543210',
        billingDate: '2026-11-29',
        items: [
          { name: 'VIP Auditorium Private Screening (Audi 1)', qty: 1, price: 12000 },
          { name: 'Blockbuster Combo Pack (20 Pax)', qty: 2, price: 3800 }
        ],
        gstRate: 18,
        discountType: 'flat',
        discountValue: 600,
        discountAmount: 600,
        subtotal: 19600,
        taxableAmount: 19000,
        cgst: 1710,
        sgst: 1710,
        totalTax: 3420,
        grandTotal: 22420,
        paymentStatus: 'Paid',
        paidAmount: 22420,
        balanceDue: 0,
        notes: 'Corporate Diwali Screening & F&B Package',
        createdAt: '2026-11-29T10:15:00.000Z'
      },
      {
        id: 'eb-1002',
        billNumber: 'EB-20261128-002',
        invoiceNumber: 'RC-INV-2026-1002',
        customerName: 'Priya Sharma',
        mobileNumber: '9825011223',
        billingDate: '2026-11-28',
        items: [
          { name: 'On-Screen Brand Advertisement (30s · 14 Days)', qty: 1, price: 8500 }
        ],
        gstRate: 18,
        discountType: 'percent',
        discountValue: 10,
        discountAmount: 850,
        subtotal: 8500,
        taxableAmount: 7650,
        cgst: 688.5,
        sgst: 688.5,
        totalTax: 1377,
        grandTotal: 9027,
        paymentStatus: 'Partially Paid',
        paidAmount: 5000,
        balanceDue: 4027,
        notes: 'Advance ₹5,000 received via UPI; balance on campaign completion',
        createdAt: '2026-11-28T15:40:00.000Z'
      }
    ];
    writeJson(getEBillsFile(), list);
  }
  return list;
}

function saveEBills(ebills) {
  return writeJson(getEBillsFile(), ebills);
}

const LATEST_DESKTOP_RELEASE = {
  version: 'v0.3.1',
  channel: 'Stable',
  releaseDate: '24 Dec 2026',
  platform: 'Windows (x64)',
  size: '151.4 MB',
  fileSize: '151.4 MB',
  fileName: 'Arteyssa-IT-Solutions-Desktop-v0.3.1.zip',
  downloadUrl: 'https://github.com/Bushra-Anwar/royal-cinema/releases/download/v0.3.1/Arteyssa-IT-Solutions-Desktop-v0.3.1.zip',
  sha256: '58edddd57c6b908d0e370c27f6021d82b38be1c6de5bf3e163c0ee4dc8fc210e',
  status: 'Active',
  minSupportedVersion: 'v0.2.0',
  mandatoryUpdate: false,
  releaseNotes: [
    'Arteyssa IT Solutions desktop branding & terminal rules',
    'Unified login (removed Ticket/Manager workspace toggle)',
    'Forgot Password via 6-digit email OTP & Continue with Google',
    'Dynamic subscribed company name display after login'
  ]
};

function getReleases() {
  let list = readJson(getReleasesFile());
  if (!Array.isArray(list) || !list.length) {
    list = [
      LATEST_DESKTOP_RELEASE,
      {
        version: 'v0.3.0',
        channel: 'Legacy',
        releaseDate: '15 Nov 2026',
        platform: 'Windows (x64)',
        fileSize: '142 MB',
        fileName: 'Royal-Cinema-ERP-Setup-0.3.0.exe',
        sha256: '9f8e7d6c5b4a392817263544fedcba0918273645e5d4c3b2a10987654321abcd',
        status: 'Active',
        minSupportedVersion: 'v0.2.0',
        mandatoryUpdate: false,
        releaseNotes: [
          'High-throughput 80mm ESC/POS thermal receipt printing integration',
          'Multi-branch independent subscription licensing & branch selector',
          'Itemized 5% GST F&B concessions billing & automated KOT tokens',
          'Distributor settlement ledger (50/50 net gross automated split)',
          'High-resolution PNG admission ticket export'
        ]
      }
    ];
    writeJson(getReleasesFile(), list);
  } else if (!list.some(r => r && r.version === LATEST_DESKTOP_RELEASE.version)) {
    list = [LATEST_DESKTOP_RELEASE, ...list];
    writeJson(getReleasesFile(), list);
  }
  return list;
}

function saveReleases(releases) {
  return writeJson(getReleasesFile(), releases);
}

function getFoodOrdersFile() {
  return path.join(getDataDir(), 'qr_food_orders.json');
}

function getFoodOrders() {
  return readJson(getFoodOrdersFile()) || [];
}

function saveFoodOrders(orders) {
  return writeJson(getFoodOrdersFile(), orders);
}

function getFoodProducts() {
  const file = path.join(getDataDir(), 'food_products.json');
  const stored = readJson(file);
  if (Array.isArray(stored) && stored.length > 0) return stored;
  return PRESERVED_FOOD_PRODUCTS.map(p => ({ ...p }));
}

function saveFoodProducts(products) {
  return writeJson(path.join(getDataDir(), 'food_products.json'), products);
}

function getQrSeats() {
  return readJson(path.join(getDataDir(), 'qr_seats.json')) || [];
}

function saveQrSeats(seats) {
  return writeJson(path.join(getDataDir(), 'qr_seats.json'), seats);
}

function getFoodPayments() {
  return readJson(path.join(getDataDir(), 'food_payments.json')) || [];
}

function saveFoodPayments(payments) {
  return writeJson(path.join(getDataDir(), 'food_payments.json'), payments);
}

function getCinemaScreens() {
  return readJson(path.join(getDataDir(), 'cinema_screens.json')) || [];
}

function saveCinemaScreens(screens) {
  return writeJson(path.join(getDataDir(), 'cinema_screens.json'), screens);
}

function getMovieSchedules() {
  return readJson(path.join(getDataDir(), 'cinema_movie_schedules.json')) || [];
}

function saveMovieSchedules(schedules) {
  return writeJson(path.join(getDataDir(), 'cinema_movie_schedules.json'), schedules);
}

function getEmailOtps() {
  return readJson(path.join(getDataDir(), 'email_otps.json')) || [];
}

function saveEmailOtps(otps) {
  return writeJson(path.join(getDataDir(), 'email_otps.json'), otps);
}

function getSupportTickets() {
  return readJson(path.join(getDataDir(), 'support_tickets.json')) || [];
}

function saveSupportTickets(tickets) {
  return writeJson(path.join(getDataDir(), 'support_tickets.json'), tickets);
}

function getSupportAttachments() {
  return readJson(path.join(getDataDir(), 'support_attachments.json')) || [];
}

function saveSupportAttachments(items) {
  return writeJson(path.join(getDataDir(), 'support_attachments.json'), items);
}

function getRevokedTokens() {
  return readJson(path.join(getDataDir(), 'revoked_tokens.json')) || [];
}

function saveRevokedTokens(list) {
  return writeJson(path.join(getDataDir(), 'revoked_tokens.json'), list);
}

function getLegalDocuments() {
  return readJson(path.join(getDataDir(), 'legal_documents.json')) || [];
}

function saveLegalDocuments(docs) {
  return writeJson(path.join(getDataDir(), 'legal_documents.json'), docs);
}

function getLegalConsents() {
  return readJson(path.join(getDataDir(), 'legal_consents.json')) || [];
}

function saveLegalConsents(consents) {
  return writeJson(path.join(getDataDir(), 'legal_consents.json'), consents);
}

function getLegalGrievances() {
  return readJson(path.join(getDataDir(), 'legal_grievances.json')) || [];
}

function saveLegalGrievances(list) {
  return writeJson(path.join(getDataDir(), 'legal_grievances.json'), list);
}

function getLegalComplianceMatrix() {
  return readJson(path.join(getDataDir(), 'legal_compliance_matrix.json')) || [];
}

function saveLegalComplianceMatrix(list) {
  return writeJson(path.join(getDataDir(), 'legal_compliance_matrix.json'), list);
}

function getLegalSettings() {
  return readJson(path.join(getDataDir(), 'legal_settings.json')) || null;
}

function saveLegalSettings(settings) {
  return writeJson(path.join(getDataDir(), 'legal_settings.json'), settings);
}

module.exports = {
  initStorage: (forceRefresh = false) => mongoStore.initMongoStore(forceRefresh),
  flushWrites: () => mongoStore.flushPendingWrites(),
  async: {
    getCollection: mongoStore.getCollectionAsync,
    saveCollection: mongoStore.saveCollectionAsync,
    insertBooking: mongoStore.insertBooking,
    updateBooking: mongoStore.updateBooking
  },
  readJson,
  writeJson,
  writeJsonAsync: (filePath, data) => mongoStore.saveCollectionAsync(filePath, data),
  getCompanies,
  saveCompanies,
  getClients,
  saveClients,
  getSubscriptions,
  saveSubscriptions,
  getCancellationRequests,
  saveCancellationRequests,
  getDeviceApprovalRequests,
  saveDeviceApprovalRequests,
  getUsers,
  saveUsers,
  getBookings,
  saveBookings,
  getDemoEnquiries,
  saveDemoEnquiries,
  getContactEnquiries,
  saveContactEnquiries,
  getTickets,
  saveTickets,
  getSupportTickets,
  saveSupportTickets,
  getSupportAttachments,
  saveSupportAttachments,
  getCallRequests,
  saveCallRequests,
  getInvoices,
  saveInvoices,
  getEBills,
  saveEBills,
  getReleases,
  saveReleases,
  getFoodOrders,
  saveFoodOrders,
  getFoodProducts,
  saveFoodProducts,
  getQrSeats,
  saveQrSeats,
  getFoodPayments,
  saveFoodPayments,
  getCinemaScreens,
  saveCinemaScreens,
  getMovieSchedules,
  saveMovieSchedules,
  getEmailOtps,
  saveEmailOtps,
  getRevokedTokens,
  saveRevokedTokens,
  getLegalDocuments,
  saveLegalDocuments,
  getLegalConsents,
  saveLegalConsents,
  getLegalGrievances,
  saveLegalGrievances,
  getLegalComplianceMatrix,
  saveLegalComplianceMatrix,
  getLegalSettings,
  saveLegalSettings
};
