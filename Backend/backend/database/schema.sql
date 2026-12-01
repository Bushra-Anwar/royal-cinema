-- Royal Cinema ERP — Managed PostgreSQL Schema (Neon / Supabase)
-- Run inside a transaction when initializing a fresh PostgreSQL database.

CREATE TABLE IF NOT EXISTS companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT,
  screens INTEGER DEFAULT 1,
  admin_name TEXT,
  admin_username TEXT UNIQUE NOT NULL,
  admin_email TEXT UNIQUE NOT NULL,
  status TEXT DEFAULT 'active',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subscriptions (
  company_id TEXT PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  plan_name TEXT NOT NULL,
  amount_paid TEXT,
  paid_date TEXT,
  valid_till TEXT,
  next_due_date TEXT,
  billing_cycle TEXT,
  payment_method TEXT,
  status TEXT DEFAULT 'Active',
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  username TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL,
  station TEXT,
  active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS branches (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  city TEXT,
  state TEXT,
  screens_count INTEGER DEFAULT 1,
  status TEXT DEFAULT 'active',
  plan_name TEXT,
  valid_till TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ebills (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES companies(id) ON DELETE SET NULL,
  bill_number TEXT UNIQUE NOT NULL,
  invoice_number TEXT UNIQUE NOT NULL,
  customer_name TEXT NOT NULL,
  mobile_number TEXT NOT NULL,
  billing_date TEXT NOT NULL,
  items_json JSONB NOT NULL,
  gst_rate NUMERIC(5,2) DEFAULT 18,
  discount_type TEXT DEFAULT 'flat',
  discount_value NUMERIC(12,2) DEFAULT 0,
  discount_amount NUMERIC(12,2) DEFAULT 0,
  subtotal NUMERIC(12,2) NOT NULL,
  taxable_amount NUMERIC(12,2) NOT NULL,
  cgst NUMERIC(12,2) DEFAULT 0,
  sgst NUMERIC(12,2) DEFAULT 0,
  total_tax NUMERIC(12,2) DEFAULT 0,
  grand_total NUMERIC(12,2) NOT NULL,
  payment_status TEXT NOT NULL CHECK (payment_status IN ('Paid', 'Unpaid', 'Partially Paid')),
  paid_amount NUMERIC(12,2) DEFAULT 0,
  balance_due NUMERIC(12,2) DEFAULT 0,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES companies(id) ON DELETE SET NULL,
  show_id TEXT NOT NULL,
  seat_code TEXT NOT NULL,
  customer_name TEXT,
  amount NUMERIC(12,2) NOT NULL,
  status TEXT DEFAULT 'CONFIRMED',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (show_id, seat_code)
);

CREATE TABLE IF NOT EXISTS food_orders (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES companies(id) ON DELETE SET NULL,
  kot_id TEXT NOT NULL,
  table_or_seat TEXT NOT NULL,
  customer_name TEXT,
  items_json JSONB NOT NULL,
  total_amt NUMERIC(12,2) NOT NULL,
  status TEXT DEFAULT 'NEW',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES companies(id) ON DELETE CASCADE,
  reference_id TEXT UNIQUE NOT NULL,
  amount NUMERIC(12,2) NOT NULL,
  provider TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS food_products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT,
  price NUMERIC(12,2) NOT NULL,
  stock INTEGER DEFAULT 0,
  gst_rate NUMERIC(5,2) DEFAULT 5,
  image_url TEXT,
  is_combo BOOLEAN DEFAULT FALSE,
  combo_items_json JSONB,
  available BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS erp_collections (
  collection_key TEXT PRIMARY KEY,
  payload_json JSONB NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- QR-Based In-Cinema Food Ordering, Payment, KDS & Pickup Verification
CREATE TABLE IF NOT EXISTS qr_seats (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  screen_id TEXT NOT NULL DEFAULT 'SCREEN_1',
  screen_name TEXT NOT NULL DEFAULT 'Screen 1 — Dolby Atmos 7.1',
  section_name TEXT NOT NULL DEFAULT 'Silver',
  row_label TEXT NOT NULL DEFAULT 'A',
  seat_number TEXT NOT NULL DEFAULT '1',
  seat_label TEXT NOT NULL,
  qr_type TEXT NOT NULL DEFAULT 'SEAT' CHECK (qr_type IN ('SEAT', 'TABLE')),
  qr_token TEXT UNIQUE NOT NULL,
  token_hash TEXT UNIQUE NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  scan_count INTEGER NOT NULL DEFAULT 0,
  last_scanned_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_by TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (branch_id, screen_id, seat_label)
);

CREATE TABLE IF NOT EXISTS seat_verifications (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES companies(id) ON DELETE CASCADE,
  branch_id TEXT REFERENCES branches(id) ON DELETE CASCADE,
  screen_id TEXT NOT NULL,
  section_name TEXT NOT NULL,
  row_label TEXT NOT NULL,
  seat_number TEXT NOT NULL,
  seat_label TEXT NOT NULL,
  identification_method TEXT NOT NULL CHECK (identification_method IN ('QR_SCAN', 'MANUAL_ENTRY', 'STAFF_ASSISTED')),
  booking_id TEXT,
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  reason TEXT,
  actor_id TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE food_orders ADD COLUMN IF NOT EXISTS branch_id TEXT REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE food_orders ADD COLUMN IF NOT EXISTS screen_id TEXT;
ALTER TABLE food_orders ADD COLUMN IF NOT EXISTS screen_name TEXT;
ALTER TABLE food_orders ADD COLUMN IF NOT EXISTS section_name TEXT;
ALTER TABLE food_orders ADD COLUMN IF NOT EXISTS row_label TEXT;
ALTER TABLE food_orders ADD COLUMN IF NOT EXISTS seat_number TEXT;
ALTER TABLE food_orders ADD COLUMN IF NOT EXISTS identification_method TEXT DEFAULT 'QR_SCAN';
ALTER TABLE food_orders ADD COLUMN IF NOT EXISTS booking_id TEXT;
ALTER TABLE food_orders ADD COLUMN IF NOT EXISTS qr_seat_id TEXT REFERENCES qr_seats(id) ON DELETE SET NULL;
ALTER TABLE food_orders ADD COLUMN IF NOT EXISTS subtotal NUMERIC(12,2) DEFAULT 0;
ALTER TABLE food_orders ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(12,2) DEFAULT 0;
ALTER TABLE food_orders ADD COLUMN IF NOT EXISTS special_instructions TEXT;
ALTER TABLE food_orders ADD COLUMN IF NOT EXISTS payment_status TEXT DEFAULT 'PENDING';
ALTER TABLE food_orders ADD COLUMN IF NOT EXISTS payment_order_id TEXT;
ALTER TABLE food_orders ADD COLUMN IF NOT EXISTS payment_id TEXT;
ALTER TABLE food_orders ADD COLUMN IF NOT EXISTS idempotency_key TEXT UNIQUE;
ALTER TABLE food_orders ADD COLUMN IF NOT EXISTS kds_status TEXT DEFAULT 'PENDING_PAYMENT';
ALTER TABLE food_orders ADD COLUMN IF NOT EXISTS stock_reserved BOOLEAN DEFAULT FALSE;
ALTER TABLE food_orders ADD COLUMN IF NOT EXISTS stock_deducted BOOLEAN DEFAULT FALSE;
ALTER TABLE food_orders ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

CREATE TABLE IF NOT EXISTS food_order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES food_orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  product_name TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  unit_price NUMERIC(12,2) NOT NULL,
  line_total NUMERIC(12,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS food_payments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES food_orders(id) ON DELETE CASCADE,
  company_id TEXT REFERENCES companies(id) ON DELETE SET NULL,
  branch_id TEXT REFERENCES branches(id) ON DELETE SET NULL,
  gateway TEXT NOT NULL DEFAULT 'razorpay',
  gateway_order_id TEXT UNIQUE NOT NULL,
  gateway_payment_id TEXT UNIQUE,
  idempotency_key TEXT UNIQUE NOT NULL,
  amount NUMERIC(12,2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  method TEXT,
  status TEXT NOT NULL DEFAULT 'CREATED',
  webhook_event_id TEXT UNIQUE,
  raw_payload_json JSONB,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS kitchen_tickets (
  id TEXT PRIMARY KEY,
  order_id TEXT UNIQUE NOT NULL REFERENCES food_orders(id) ON DELETE CASCADE,
  company_id TEXT REFERENCES companies(id) ON DELETE SET NULL,
  branch_id TEXT REFERENCES branches(id) ON DELETE SET NULL,
  kot_id TEXT NOT NULL,
  screen_name TEXT,
  seat_label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW', 'PREPARING', 'READY', 'DELIVERED', 'CANCELLED')),
  acknowledged_at TIMESTAMPTZ,
  acknowledged_by TEXT,
  ready_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pickup_verifications (
  id TEXT PRIMARY KEY,
  order_id TEXT UNIQUE NOT NULL REFERENCES food_orders(id) ON DELETE CASCADE,
  branch_id TEXT REFERENCES branches(id) ON DELETE SET NULL,
  code_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'USED', 'EXPIRED', 'REVOKED')),
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  verified_by_staff_id TEXT,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS food_order_status_history (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES food_orders(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_id TEXT,
  actor_role TEXT,
  note TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Client Self-Service Cinema Screens, Seat Layouts & Movie Schedules
CREATE TABLE IF NOT EXISTS cinema_screens (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  screen_number INTEGER NOT NULL DEFAULT 1,
  name TEXT NOT NULL,
  auditorium_type TEXT NOT NULL DEFAULT 'Standard',
  technology TEXT NOT NULL DEFAULT '4K Laser',
  total_capacity INTEGER NOT NULL DEFAULT 0,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED')),
  layout_json JSONB NOT NULL DEFAULT '{"sections":[]}'::jsonb,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (branch_id, screen_number)
);

CREATE TABLE IF NOT EXISTS cinema_movie_schedules (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  screen_id TEXT NOT NULL REFERENCES cinema_screens(id) ON DELETE CASCADE,
  movie_title TEXT NOT NULL,
  language TEXT DEFAULT 'Hindi',
  format TEXT DEFAULT '2D',
  show_date TEXT NOT NULL,
  show_time TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_company ON users(company_id);
CREATE INDEX IF NOT EXISTS idx_ebills_company_date ON ebills(company_id, billing_date);
CREATE INDEX IF NOT EXISTS idx_bookings_show ON bookings(show_id);
CREATE INDEX IF NOT EXISTS idx_food_orders_status ON food_orders(status);
CREATE INDEX IF NOT EXISTS idx_food_orders_branch_kds ON food_orders(branch_id, kds_status, payment_status);
CREATE INDEX IF NOT EXISTS idx_food_products_category ON food_products(category);
CREATE INDEX IF NOT EXISTS idx_qr_seats_branch ON qr_seats(branch_id, active);
CREATE INDEX IF NOT EXISTS idx_kitchen_tickets_branch_status ON kitchen_tickets(branch_id, status);
