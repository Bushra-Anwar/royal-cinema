/**
 * Royal Cinema ERP — Safe PostgreSQL Migration Runner
 * Usage: DATABASE_URL="postgres://..." node Backend/backend/database/migrate-postgres.js
 */
const fs = require('node:fs');
const path = require('node:path');
const db = require('./db');
const pathsCfg = require('../config/paths');

async function runMigration() {
  const connStr = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!connStr) {
    console.error('[MIGRATION BLOCKED] DATABASE_URL / POSTGRES_URL environment variable is not configured.');
    process.exitCode = 2;
    return;
  }

  let pg;
  try {
    pg = require('pg');
  } catch {
    console.error('[MIGRATION BLOCKED] "pg" package is not installed. Run npm install pg first.');
    process.exitCode = 2;
    return;
  }

  // 1. Create timestamped JSON backup before touching PostgreSQL
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(pathsCfg.getDataDir(), 'backups', ts);
  fs.mkdirSync(backupDir, { recursive: true });
  const snapshot = {
    companies: db.getCompanies(),
    users: db.getUsers(),
    ebills: db.getEBills(),
    bookings: db.getBookings(),
    invoices: db.getInvoices()
  };
  fs.writeFileSync(path.join(backupDir, 'backup.json'), JSON.stringify(snapshot, null, 2));
  console.log('[MIGRATION] Backup written to', backupDir);

  const client = new pg.Client({ connectionString: connStr, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    await client.query('BEGIN');
    const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    await client.query(schemaSql);

    for (const c of snapshot.companies) {
      await client.query(
        `INSERT INTO companies (id, name, city, screens, admin_name, admin_username, admin_email, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (id) DO NOTHING`,
        [c.id, c.name, c.city || '', Number(c.screens || 1), c.adminName || '', c.adminUsername, c.adminEmail, c.status || 'active']
      );
      if (c.subscription) {
        const s = c.subscription;
        await client.query(
          `INSERT INTO subscriptions (company_id, plan_name, amount_paid, paid_date, valid_till, next_due_date, billing_cycle, payment_method, status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
           ON CONFLICT (company_id) DO NOTHING`,
          [c.id, s.planName || 'Standard', s.amountPaid || '', s.paidDate || '', s.validTill || '', s.nextDueDate || '', s.billingCycle || '', s.paymentMethod || '', s.status || 'Active']
        );
      }
    }

    for (const u of snapshot.users) {
      await client.query(
        `INSERT INTO users (id, company_id, name, username, email, password_hash, role, station, active)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (id) DO NOTHING`,
        [u.id, u.companyId || null, u.name || u.username, u.username, u.email, u.password || u.passwordHash || '', u.role || 'CUSTOMER', u.station || null, u.active !== false]
      );
    }

    for (const b of snapshot.ebills) {
      await client.query(
        `INSERT INTO ebills (id, company_id, bill_number, invoice_number, customer_name, mobile_number, billing_date, items_json, gst_rate, discount_type, discount_value, discount_amount, subtotal, taxable_amount, cgst, sgst, total_tax, grand_total, payment_status, paid_amount, balance_due, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
         ON CONFLICT (id) DO NOTHING`,
        [b.id, b.companyId || null, b.billNumber, b.invoiceNumber, b.customerName, b.mobileNumber, b.billingDate, JSON.stringify(b.items || []), b.gstRate || 18, b.discountType || 'flat', b.discountValue || 0, b.discountAmount || 0, b.subtotal || 0, b.taxableAmount || 0, b.cgst || 0, b.sgst || 0, b.totalTax || 0, b.grandTotal || 0, b.paymentStatus || 'Paid', b.paidAmount || 0, b.balanceDue || 0, b.notes || '']
      );
    }

    await client.query('COMMIT');
    console.log('[MIGRATION] PostgreSQL migration committed successfully.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[MIGRATION FAILED] Rolled back:', err.message);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}

runMigration();
