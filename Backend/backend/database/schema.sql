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

CREATE INDEX IF NOT EXISTS idx_users_company ON users(company_id);
CREATE INDEX IF NOT EXISTS idx_ebills_company_date ON ebills(company_id, billing_date);
CREATE INDEX IF NOT EXISTS idx_bookings_show ON bookings(show_id);
CREATE INDEX IF NOT EXISTS idx_food_orders_status ON food_orders(status);
CREATE INDEX IF NOT EXISTS idx_food_products_category ON food_products(category);
