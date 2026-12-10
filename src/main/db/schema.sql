PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA temp_store = MEMORY;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  plan TEXT NOT NULL DEFAULT 'business',
  license_key TEXT,
  license_status TEXT NOT NULL DEFAULT 'active',
  license_expires_at TEXT,
  allowed_modules TEXT,
  max_users INTEGER NOT NULL DEFAULT 5,
  max_warehouses INTEGER NOT NULL DEFAULT 3,
  supabase_sync_status TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  settings TEXT,
  external_id TEXT UNIQUE,
  meta TEXT
);

CREATE TABLE IF NOT EXISTS licenses (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  license_key TEXT NOT NULL UNIQUE,
  plan TEXT NOT NULL DEFAULT 'business',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'suspended', 'trial')),
  allowed_modules TEXT NOT NULL,
  max_users INTEGER NOT NULL DEFAULT 5,
  max_warehouses INTEGER NOT NULL DEFAULT 3,
  valid_from TEXT NOT NULL,
  valid_until TEXT,
  last_verified_at TEXT,
  supabase_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS warehouses (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  role_type TEXT NOT NULL CHECK (role_type IN ('warehouse','pos','mixed')),
  is_default INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  address TEXT,
  phone TEXT,
  email TEXT,
  external_id TEXT,
  meta TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT uq_warehouses_tenant_code UNIQUE (tenant_id, code)
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  sku TEXT NOT NULL,
  barcode TEXT,
  name TEXT NOT NULL,
  description TEXT,
  category_id TEXT,
  brand_id TEXT,
  unit_of_measure TEXT DEFAULT 'unidad',
  cost_price REAL NOT NULL DEFAULT 0,
  sale_price REAL NOT NULL DEFAULT 0,
  tax_rate REAL NOT NULL DEFAULT 0,
  track_inventory INTEGER NOT NULL DEFAULT 1,
  is_serialized INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  has_variants INTEGER NOT NULL DEFAULT 0,
  image_url TEXT,
  label_line TEXT,
  label_subline TEXT,
  style_code TEXT,
  size_range TEXT,
  material_upper TEXT,
  material_lining TEXT,
  material_sole TEXT,
  model_code TEXT,
  internal_code TEXT,
  is_clearance INTEGER NOT NULL DEFAULT 0,
  clearance_price REAL,
  external_id TEXT,
  external_type TEXT,
  meta TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT uq_products_tenant_sku UNIQUE (tenant_id, sku)
);

CREATE TABLE IF NOT EXISTS product_variants (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  size TEXT,
  color TEXT,
  sku TEXT NOT NULL,
  price_override REAL,
  image_url TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_variants_prod_size_color
  ON product_variants(product_id, IFNULL(size,''), IFNULL(color,''));
CREATE INDEX IF NOT EXISTS idx_variants_product ON product_variants(tenant_id, product_id, is_active);

CREATE TABLE IF NOT EXISTS inventory (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  warehouse_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  variant_id TEXT NOT NULL DEFAULT '',
  quantity_on_hand REAL NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0),
  quantity_reserved REAL NOT NULL DEFAULT 0 CHECK (quantity_reserved >= 0),
  quantity_available REAL NOT NULL DEFAULT 0,
  min_stock REAL NOT NULL DEFAULT 0,
  max_stock REAL NOT NULL DEFAULT 0,
  reorder_point REAL NOT NULL DEFAULT 0,
  location TEXT,
  lot_number TEXT,
  expiry_date TEXT,
  last_movement_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (warehouse_id) REFERENCES warehouses(id) ON DELETE RESTRICT,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT,
  CONSTRAINT uq_inventory_tenant_wh_product UNIQUE (tenant_id, warehouse_id, product_id, variant_id)
);

CREATE TABLE IF NOT EXISTS sales (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  warehouse_id TEXT NOT NULL,
  pos_session_id TEXT,
  sale_number TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','open','paid','partial','refunded','void','cancelled')),
  payment_method TEXT,
  currency TEXT NOT NULL DEFAULT 'MXN',
  subtotal REAL NOT NULL DEFAULT 0,
  discount_percent REAL NOT NULL DEFAULT 0,
  discount_amount REAL NOT NULL DEFAULT 0,
  tax_amount REAL NOT NULL DEFAULT 0,
  total_amount REAL NOT NULL DEFAULT 0,
  cash_received REAL DEFAULT 0,
  change_amount REAL DEFAULT 0,
  is_credit INTEGER NOT NULL DEFAULT 0,
  credit_days INTEGER NOT NULL DEFAULT 0,
  due_at TEXT,
  paid_amount REAL NOT NULL DEFAULT 0,
  balance_due REAL NOT NULL DEFAULT 0,
  customer_id TEXT,
  cashier_user_id TEXT,
  notes TEXT,
  sold_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  voided_at TEXT,
  void_reason TEXT,
  sync_status TEXT NOT NULL DEFAULT 'local' CHECK (sync_status IN ('local','pending','synced','failed','retry')),
  external_id TEXT,
  external_type TEXT,
  sync_error TEXT,
  last_sync_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (warehouse_id) REFERENCES warehouses(id) ON DELETE RESTRICT,
  CONSTRAINT uq_sales_tenant_sale_number UNIQUE (tenant_id, sale_number)
);

CREATE TABLE IF NOT EXISTS sale_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  sale_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  variant_id TEXT,
  line_number INTEGER NOT NULL DEFAULT 1,
  quantity REAL NOT NULL CHECK (quantity > 0),
  price_unit REAL NOT NULL DEFAULT 0,
  cost_unit REAL NOT NULL DEFAULT 0,
  discount_amount REAL NOT NULL DEFAULT 0,
  tax_rate REAL NOT NULL DEFAULT 0,
  tax_amount REAL NOT NULL DEFAULT 0,
  line_subtotal REAL NOT NULL DEFAULT 0,
  line_total REAL NOT NULL DEFAULT 0,
  is_clearance INTEGER NOT NULL DEFAULT 0,
  bundle_id TEXT,
  serial_numbers TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT,
  CONSTRAINT uq_sale_items_sale_line UNIQUE (sale_id, line_number)
);

CREATE TABLE IF NOT EXISTS sync_queue (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 10,
  next_attempt_at TEXT,
  last_attempt_at TEXT,
  processed_at TEXT,
  last_error TEXT,
  correlation_id TEXT,
  external_id TEXT,
  external_type TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS stock_transfers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  transfer_number TEXT NOT NULL,
  from_warehouse_id TEXT NOT NULL,
  to_warehouse_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('transit','received','cancelled')),
  notes TEXT,
  created_by TEXT,
  received_at TEXT,
  cancelled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (from_warehouse_id) REFERENCES warehouses(id) ON DELETE RESTRICT,
  FOREIGN KEY (to_warehouse_id) REFERENCES warehouses(id) ON DELETE RESTRICT,
  CONSTRAINT uq_transfers_tenant_number UNIQUE (tenant_id, transfer_number),
  CONSTRAINT ck_transfers_different CHECK (from_warehouse_id <> to_warehouse_id)
);

CREATE TABLE IF NOT EXISTS transfer_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  transfer_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  variant_id TEXT,
  quantity REAL NOT NULL CHECK (quantity > 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (transfer_id) REFERENCES stock_transfers(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS sales_channels (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('shopify','woocommerce','facebook','mercadolibre','tiktok_shop','amazon','custom')),
  name TEXT NOT NULL,
  store_url TEXT,
  access_token TEXT,
  api_key TEXT,
  api_secret TEXT,
  refresh_token TEXT,
  seller_id TEXT,
  warehouse_id TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_sync_at TEXT,
  last_sync_error TEXT,
  last_sync_stats TEXT,
  meta TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (warehouse_id) REFERENCES warehouses(id) ON DELETE SET NULL,
  CONSTRAINT uq_channels_tenant_platform_name UNIQUE (tenant_id, platform, name)
);

CREATE TABLE IF NOT EXISTS pos_sessions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  warehouse_id TEXT NOT NULL,
  cashier_name TEXT,
  status TEXT NOT NULL CHECK (status IN ('open','closed')),
  opening_float REAL NOT NULL DEFAULT 0,
  cash_total REAL NOT NULL DEFAULT 0,
  card_total REAL NOT NULL DEFAULT 0,
  transfer_total REAL NOT NULL DEFAULT 0,
  other_total REAL NOT NULL DEFAULT 0,
  sales_count INTEGER NOT NULL DEFAULT 0,
  sales_total REAL NOT NULL DEFAULT 0,
  expected_cash REAL NOT NULL DEFAULT 0,
  counted_cash REAL,
  difference REAL,
  notes TEXT,
  opened_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  closed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (warehouse_id) REFERENCES warehouses(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  username TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  display_name TEXT,
  role TEXT NOT NULL CHECK (role IN ('superadmin','admin','supervisor','cashier','viewer')),
  is_active INTEGER NOT NULL DEFAULT 1,
  allowed_modules TEXT,
  custom_permissions TEXT,
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT uq_users_tenant_username UNIQUE (tenant_id, username)
);

CREATE INDEX IF NOT EXISTS idx_inv_tenant_wh ON inventory(tenant_id, warehouse_id);
CREATE INDEX IF NOT EXISTS idx_inv_tenant_prod ON inventory(tenant_id, product_id);
CREATE INDEX IF NOT EXISTS idx_prod_tenant_active ON products(tenant_id, is_active);
CREATE INDEX IF NOT EXISTS idx_sync_tenant_status ON sync_queue(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_sync_pending_next ON sync_queue(status, next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_transfers_tenant_status ON stock_transfers(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_sessions_tenant_wh ON pos_sessions(tenant_id, warehouse_id, status);
CREATE INDEX IF NOT EXISTS idx_channels_tenant ON sales_channels(tenant_id, is_active);

/* Formas de pago de una venta. Permite cobros compuestos (efectivo + tarjeta, etc.).
   Una venta con una sola forma de pago guarda una fila igual; sales.payment_method
   queda como resumen ('cash', 'card'... o 'mixed' cuando son varias). */
CREATE TABLE IF NOT EXISTS sale_payments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  sale_id TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('cash','card','transfer','deposit','other','codi')),
  amount REAL NOT NULL DEFAULT 0,
  reference TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sale_payments_sale ON sale_payments(sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_payments_tenant ON sale_payments(tenant_id, method);

/* Clientes: personas o empresas a las que se les vende. Se pueden vincular a
   las ventas mediante sales.customer_id y agrupar reportes por cliente. */
CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  code TEXT,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'individual' CHECK (type IN ('individual','business')),
  customer_tier TEXT NOT NULL DEFAULT 'general' CHECK (customer_tier IN ('general','wholesale')),
  discount_percent REAL NOT NULL DEFAULT 0,
  tax_id TEXT,
  email TEXT,
  phone TEXT,
  address TEXT,
  city TEXT,
  credit_limit REAL NOT NULL DEFAULT 0,
  credit_days INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  external_id TEXT,
  external_type TEXT,
  meta TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_customers_tenant ON customers(tenant_id, is_active);

/* Proveedores: origen de las compras (pedidos) que ingresan mercancía. */
CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  code TEXT,
  name TEXT NOT NULL,
  contact_name TEXT,
  tax_id TEXT,
  email TEXT,
  phone TEXT,
  address TEXT,
  city TEXT,
  website TEXT,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  external_id TEXT,
  external_type TEXT,
  meta TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_suppliers_tenant ON suppliers(tenant_id, is_active);

/* Pedidos de compra a proveedor. Al "recibir" el pedido la mercancía ingresa
   al inventario del almacén destino (entrada de stock). */
CREATE TABLE IF NOT EXISTS purchase_orders (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  order_number TEXT NOT NULL,
  supplier_id TEXT,
  warehouse_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','ordered','partial','received','cancelled')),
  currency TEXT NOT NULL DEFAULT 'MXN',
  subtotal REAL NOT NULL DEFAULT 0,
  discount_amount REAL NOT NULL DEFAULT 0,
  tax_amount REAL NOT NULL DEFAULT 0,
  total_amount REAL NOT NULL DEFAULT 0,
  expected_at TEXT,
  received_at TEXT,
  cancelled_at TEXT,
  notes TEXT,
  created_by TEXT,
  sync_status TEXT NOT NULL DEFAULT 'local' CHECK (sync_status IN ('local','pending','synced','failed','retry')),
  external_id TEXT,
  external_type TEXT,
  meta TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL,
  FOREIGN KEY (warehouse_id) REFERENCES warehouses(id) ON DELETE RESTRICT,
  CONSTRAINT uq_purchases_tenant_number UNIQUE (tenant_id, order_number)
);

CREATE TABLE IF NOT EXISTS purchase_order_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  purchase_order_id TEXT NOT NULL,
  product_id TEXT,
  variant_id TEXT,
  line_number INTEGER NOT NULL DEFAULT 1,
  description TEXT,
  pack_size REAL,
  quantity REAL NOT NULL CHECK (quantity > 0),
  quantity_received REAL NOT NULL DEFAULT 0,
  unit_cost REAL NOT NULL DEFAULT 0,
  discount_amount REAL NOT NULL DEFAULT 0,
  tax_rate REAL NOT NULL DEFAULT 0,
  tax_amount REAL NOT NULL DEFAULT 0,
  line_subtotal REAL NOT NULL DEFAULT 0,
  line_total REAL NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL,
  CONSTRAINT uq_purchase_items_line UNIQUE (purchase_order_id, line_number)
);

CREATE INDEX IF NOT EXISTS idx_purchases_tenant_status ON purchase_orders(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_purchases_tenant_supplier ON purchase_orders(tenant_id, supplier_id);
CREATE INDEX IF NOT EXISTS idx_purchase_items_po ON purchase_order_items(purchase_order_id);
CREATE INDEX IF NOT EXISTS idx_sales_customer ON sales(tenant_id, customer_id);

CREATE TABLE IF NOT EXISTS label_templates (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  width_mm REAL NOT NULL DEFAULT 50,
  height_mm REAL NOT NULL DEFAULT 30,
  orientation TEXT NOT NULL DEFAULT 'landscape',
  is_default INTEGER NOT NULL DEFAULT 0,
  elements_json TEXT NOT NULL,
  query_config_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_label_templates_tenant ON label_templates(tenant_id, name);

-- ============================================================================
-- MÓDULO LAVANDERÍAS Y RENTA DE LAVADORAS
-- ============================================================================

CREATE TABLE IF NOT EXISTS laundry_machines (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  code TEXT NOT NULL,
  brand TEXT NOT NULL,
  model TEXT,
  serial_number TEXT,
  capacity_kg REAL NOT NULL DEFAULT 16,
  machine_type TEXT NOT NULL DEFAULT 'lavadora' CHECK (machine_type IN ('lavadora','secadora','doble_tina','centro_lavado')),
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available','rented','maintenance','retired')),
  rental_price_cycle REAL NOT NULL DEFAULT 45,
  rental_price_hour REAL NOT NULL DEFAULT 60,
  rental_price_day REAL NOT NULL DEFAULT 150,
  rental_price_week REAL NOT NULL DEFAULT 450,
  rental_price_month REAL NOT NULL DEFAULT 1200,
  deposit_amount REAL NOT NULL DEFAULT 0,
  location_in_store TEXT,
  current_cycle_ends_at TEXT,
  current_customer_name TEXT,
  current_rental_id TEXT,
  purchase_date TEXT,
  last_maintenance_date TEXT,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT uq_laundry_machines_code UNIQUE (tenant_id, code)
);
CREATE INDEX IF NOT EXISTS idx_laundry_machines_tenant_status ON laundry_machines(tenant_id, status);

CREATE TABLE IF NOT EXISTS laundry_rentals (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  rental_number TEXT NOT NULL,
  machine_id TEXT NOT NULL,
  service_mode TEXT NOT NULL DEFAULT 'in_store' CHECK (service_mode IN ('in_store','delivery')),
  cycle_duration_minutes INTEGER DEFAULT 45,
  cycles_count INTEGER DEFAULT 1,
  customer_id TEXT,
  customer_name TEXT NOT NULL DEFAULT 'Cliente en Local',
  customer_phone TEXT,
  customer_address TEXT,
  customer_notes TEXT,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  returned_date TEXT,
  period_type TEXT NOT NULL DEFAULT 'cycle' CHECK (period_type IN ('cycle','hour','days','week','month','custom')),
  rental_amount REAL NOT NULL DEFAULT 0,
  deposit_amount REAL NOT NULL DEFAULT 0,
  deposit_returned REAL NOT NULL DEFAULT 0,
  delivery_fee REAL NOT NULL DEFAULT 0,
  supplies_amount REAL NOT NULL DEFAULT 0,
  total_amount REAL NOT NULL DEFAULT 0,
  paid_amount REAL NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('pending','partial','paid')),
  payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash','card','transfer','other','codi')),
  rental_status TEXT NOT NULL DEFAULT 'active' CHECK (rental_status IN ('active','completed','overdue','cancelled')),
  delivered_by TEXT,
  collected_by TEXT,
  accessories_json TEXT,
  inspection_notes TEXT,
  ticket_number TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (machine_id) REFERENCES laundry_machines(id) ON DELETE RESTRICT,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
  CONSTRAINT uq_laundry_rentals_number UNIQUE (tenant_id, rental_number)
);
CREATE INDEX IF NOT EXISTS idx_laundry_rentals_tenant_status ON laundry_rentals(tenant_id, rental_status);
CREATE INDEX IF NOT EXISTS idx_laundry_rentals_dates ON laundry_rentals(tenant_id, start_date, end_date);

-- ============================================================================
-- CATÁLOGO DE INSUMOS DE LAVANDERÍA (Ganchos, Bolsas, Jabón Oriental, etc.)
-- ============================================================================

CREATE TABLE IF NOT EXISTS laundry_supplies (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'detergente' CHECK (category IN ('detergente','bolsa','gancho','aditivo','otro')),
  unit TEXT NOT NULL DEFAULT 'pieza' CHECK (unit IN ('pieza','docena','paquete','porcion')),
  cost_price REAL NOT NULL DEFAULT 0,
  sale_price REAL NOT NULL DEFAULT 0,
  stock REAL NOT NULL DEFAULT 0,
  min_stock REAL NOT NULL DEFAULT 5,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT uq_laundry_supplies_code UNIQUE (tenant_id, code)
);
CREATE INDEX IF NOT EXISTS idx_laundry_supplies_tenant ON laundry_supplies(tenant_id, is_active);

CREATE TABLE IF NOT EXISTS laundry_supply_sales (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  sale_number TEXT NOT NULL,
  customer_name TEXT NOT NULL DEFAULT 'Venta de Mostrador',
  customer_phone TEXT,
  total_amount REAL NOT NULL DEFAULT 0,
  paid_amount REAL NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash','card','transfer','other','codi')),
  rental_id TEXT,
  order_id TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (rental_id) REFERENCES laundry_rentals(id) ON DELETE SET NULL,
  FOREIGN KEY (order_id) REFERENCES laundry_orders(id) ON DELETE SET NULL,
  CONSTRAINT uq_laundry_supply_sales_number UNIQUE (tenant_id, sale_number)
);
CREATE INDEX IF NOT EXISTS idx_laundry_supply_sales_tenant ON laundry_supply_sales(tenant_id, created_at);

CREATE TABLE IF NOT EXISTS laundry_supply_sale_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  sale_id TEXT NOT NULL,
  supply_id TEXT NOT NULL,
  description TEXT NOT NULL,
  quantity REAL NOT NULL DEFAULT 1,
  unit_price REAL NOT NULL DEFAULT 0,
  subtotal REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (sale_id) REFERENCES laundry_supply_sales(id) ON DELETE CASCADE,
  FOREIGN KEY (supply_id) REFERENCES laundry_supplies(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_laundry_supply_items_sale ON laundry_supply_sale_items(sale_id);

CREATE TABLE IF NOT EXISTS laundry_services_catalog (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  service_type TEXT DEFAULT 'lavado',
  unit TEXT NOT NULL DEFAULT 'kg' CHECK (unit IN ('kg','pieza','docena','servicio')),
  price REAL NOT NULL DEFAULT 0,
  estimated_hours REAL NOT NULL DEFAULT 24,
  description TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_laundry_services_tenant ON laundry_services_catalog(tenant_id, is_active);

CREATE TABLE IF NOT EXISTS laundry_orders (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  order_number TEXT NOT NULL,
  customer_id TEXT,
  customer_name TEXT NOT NULL,
  customer_phone TEXT,
  customer_address TEXT,
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received','washing','ironed','ready','delivered','cancelled')),
  payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending','partial','paid')),
  subtotal REAL NOT NULL DEFAULT 0,
  discount_amount REAL NOT NULL DEFAULT 0,
  total_amount REAL NOT NULL DEFAULT 0,
  paid_amount REAL NOT NULL DEFAULT 0,
  payment_method TEXT DEFAULT 'cash',
  promised_at TEXT,
  delivered_at TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
  CONSTRAINT uq_laundry_orders_number UNIQUE (tenant_id, order_number)
);
CREATE INDEX IF NOT EXISTS idx_laundry_orders_tenant_status ON laundry_orders(tenant_id, status);

CREATE TABLE IF NOT EXISTS laundry_order_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  service_id TEXT,
  description TEXT NOT NULL,
  quantity REAL NOT NULL DEFAULT 1,
  unit_price REAL NOT NULL DEFAULT 0,
  subtotal REAL NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (order_id) REFERENCES laundry_orders(id) ON DELETE CASCADE,
  FOREIGN KEY (service_id) REFERENCES laundry_services_catalog(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_laundry_items_order ON laundry_order_items(order_id);

CREATE TABLE IF NOT EXISTS laundry_cancellations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  ticket_number TEXT NOT NULL,
  cancellation_type TEXT NOT NULL CHECK (cancellation_type IN ('ticket', 'item')),
  item_id TEXT,
  concept TEXT NOT NULL,
  amount REAL NOT NULL DEFAULT 0,
  machine_id TEXT,
  machine_code TEXT,
  workstation_id TEXT,
  user_id TEXT,
  username TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_laundry_cancellations_tenant ON laundry_cancellations(tenant_id, created_at DESC);

-- ============================================================================
-- MÓDULO DE BIOMETRÍA Y CONTROL DE ACCESO HÍBRIDO (LFT ART. 132 XXXIV + OVERRIDES POS)
-- ============================================================================

/* 1. Perfiles biométricos de empleados/usuarios vinculados a plantillas cifradas */
CREATE TABLE IF NOT EXISTS biometric_profiles (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  employee_code TEXT NOT NULL,
  curp TEXT,
  nss TEXT,
  position_title TEXT NOT NULL DEFAULT 'Operador de Tienda',
  work_schedule TEXT NOT NULL DEFAULT '09:00-18:00',
  template_hash TEXT NOT NULL,
  encrypted_template TEXT NOT NULL,
  finger_index TEXT NOT NULL DEFAULT 'RIGHT_INDEX' CHECK (
    finger_index IN ('RIGHT_THUMB','RIGHT_INDEX','LEFT_THUMB','LEFT_INDEX','FACE_ID','BIOMETRIC_MOBILE')
  ),
  usb_sensor_id TEXT,
  can_override_pos INTEGER NOT NULL DEFAULT 0,
  max_discount_override REAL NOT NULL DEFAULT 25,
  is_active INTEGER NOT NULL DEFAULT 1,
  enrolled_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT uq_biometric_profiles_user UNIQUE (tenant_id, user_id),
  CONSTRAINT uq_biometric_profiles_emp_code UNIQUE (tenant_id, employee_code)
);
CREATE INDEX IF NOT EXISTS idx_biometric_profiles_tenant ON biometric_profiles(tenant_id, is_active);
CREATE INDEX IF NOT EXISTS idx_biometric_profiles_hash ON biometric_profiles(tenant_id, template_hash);

/* 2. Dispositivos móviles vinculados (WebSocket LAN) y lectores USB/Serial registrados */
CREATE TABLE IF NOT EXISTS biometric_devices (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  device_uuid TEXT NOT NULL,
  device_name TEXT NOT NULL,
  device_type TEXT NOT NULL DEFAULT 'MOBILE_DEVICE' CHECK (device_type IN ('USB_SCANNER','MOBILE_DEVICE')),
  platform TEXT NOT NULL DEFAULT 'android' CHECK (platform IN ('ios','android','usb_hid','serial')),
  assigned_user_id TEXT,
  session_token_hash TEXT NOT NULL,
  public_key_pem TEXT,
  last_ip TEXT,
  is_online INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  paired_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  last_seen_at TEXT,
  meta TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (assigned_user_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT uq_biometric_devices_uuid UNIQUE (tenant_id, device_uuid)
);
CREATE INDEX IF NOT EXISTS idx_biometric_devices_tenant ON biometric_devices(tenant_id, is_active);

/* 3. Bitácora de Asistencia Laboral (Art. 132 Fracc. XXXIV LFT) y Auditoría de Overrides POS */
CREATE TABLE IF NOT EXISTS biometric_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  warehouse_id TEXT NOT NULL DEFAULT 'main',
  user_id TEXT NOT NULL,
  device_id TEXT,
  device_type TEXT NOT NULL CHECK (device_type IN ('USB_SCANNER','MOBILE_DEVICE')),
  action_type TEXT NOT NULL CHECK (action_type IN ('ATTENDANCE_CHECKIN','POS_OVERRIDE')),
  attendance_stage TEXT CHECK (attendance_stage IN ('CHECK_IN','BREAK_START','BREAK_END','CHECK_OUT')),
  override_scope TEXT CHECK (
    override_scope IN (
      'SALE_VOID',
      'HIGH_DISCOUNT',
      'PRICE_CHANGE',
      'CASH_DRAWER_OPEN',
      'CART_CLEAR',
      'RETURN_REFUND',
      'GENERAL_AUTH'
    )
  ),
  override_reason TEXT,
  reference_entity_id TEXT,
  confidence_score REAL NOT NULL DEFAULT 99.4,
  digital_signature TEXT NOT NULL,
  metadata TEXT,
  sync_status TEXT NOT NULL DEFAULT 'local' CHECK (sync_status IN ('local','pending','synced','failed','retry')),
  event_timestamp TEXT NOT NULL DEFAULT (datetime('now','utc')),
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (device_id) REFERENCES biometric_devices(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_biometric_logs_tenant_action ON biometric_logs(tenant_id, action_type, event_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_biometric_logs_tenant_user ON biometric_logs(tenant_id, user_id, event_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_biometric_logs_sync ON biometric_logs(tenant_id, sync_status);

-- ============================================================================
-- MÓDULO ÁREA DE PRODUCCIÓN: PEDIDOS DE CLIENTE, PROGRAMACIÓN SEMANAL Y TARJETAS DE PRODUCCIÓN
-- ============================================================================

/* 1. Programaciones Semanales de Producción (Semanas Laborales) */
CREATE TABLE IF NOT EXISTS production_schedules (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  week_code TEXT NOT NULL,
  year INTEGER NOT NULL,
  week_number INTEGER NOT NULL,
  label TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  capacity_pairs INTEGER NOT NULL DEFAULT 1200,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','completed','closed')),
  supervisor_name TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT uq_prod_schedules_week UNIQUE (tenant_id, week_code)
);
CREATE INDEX IF NOT EXISTS idx_prod_schedules_tenant ON production_schedules(tenant_id, year DESC, week_number DESC);

/* 2. Pedidos de Producción de Clientes */
CREATE TABLE IF NOT EXISTS production_orders (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  order_folio TEXT NOT NULL,
  customer_id TEXT,
  customer_name TEXT NOT NULL,
  customer_city TEXT,
  customer_phone TEXT,
  schedule_id TEXT,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','alta','urgente')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','scheduled','in_production','completed','cancelled')),
  total_lotes INTEGER NOT NULL DEFAULT 0,
  total_pairs INTEGER NOT NULL DEFAULT 0,
  total_amount REAL NOT NULL DEFAULT 0,
  promised_date TEXT,
  notes TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
  FOREIGN KEY (schedule_id) REFERENCES production_schedules(id) ON DELETE SET NULL,
  CONSTRAINT uq_prod_orders_folio UNIQUE (tenant_id, order_folio)
);
CREATE INDEX IF NOT EXISTS idx_prod_orders_tenant_status ON production_orders(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_prod_orders_schedule ON production_orders(tenant_id, schedule_id);

/* 3. Partidas Matriciales de Pedido de Producción (Modelos, Materiales y Puntos 10..32) */
CREATE TABLE IF NOT EXISTS production_order_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  production_order_id TEXT NOT NULL,
  line_number INTEGER NOT NULL DEFAULT 1,
  product_id TEXT,
  marca TEXT NOT NULL DEFAULT 'Nova Kids',
  modelo TEXT NOT NULL,
  estilo TEXT NOT NULL,
  color TEXT NOT NULL,
  material_corte TEXT NOT NULL,
  material_forro TEXT NOT NULL DEFAULT 'Sintético',
  material_suela TEXT NOT NULL,
  horma TEXT DEFAULT 'Estándar',
  corrida TEXT NOT NULL DEFAULT '18 - 21',
  lotes_count INTEGER NOT NULL DEFAULT 1,
  tallas_json TEXT NOT NULL,
  pairs_per_lote INTEGER NOT NULL DEFAULT 12,
  total_pairs INTEGER NOT NULL DEFAULT 12,
  unit_price REAL NOT NULL DEFAULT 0,
  subtotal REAL NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (production_order_id) REFERENCES production_orders(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_prod_order_items_order ON production_order_items(production_order_id);

/* 4. Órdenes de Producción (Consolidan partidas de uno o varios Pedidos de Clientes en una Semana Laboral) */
CREATE TABLE IF NOT EXISTS production_work_orders (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  work_order_folio TEXT NOT NULL,
  schedule_id TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','in_production','completed','cancelled')),
  customers_count INTEGER NOT NULL DEFAULT 1,
  customers_summary TEXT NOT NULL DEFAULT '',
  source_orders_json TEXT NOT NULL DEFAULT '[]',
  models_count INTEGER NOT NULL DEFAULT 1,
  total_lotes INTEGER NOT NULL DEFAULT 0,
  total_pairs INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (schedule_id) REFERENCES production_schedules(id) ON DELETE CASCADE,
  CONSTRAINT uq_prod_work_orders_folio UNIQUE (tenant_id, work_order_folio)
);
CREATE INDEX IF NOT EXISTS idx_prod_work_orders_schedule ON production_work_orders(tenant_id, schedule_id);

/* 5. Tarjetas Viajeras de Producción con Folio por Línea de Modelo Consolidado
      - Una Orden de Producción tiene múltiples líneas de diferentes pedidos/clientes,
      - pero CADA línea de producción de un Modelo (con todos sus puntos sumados) tiene UNA SOLA Tarjeta de Producción. */
CREATE TABLE IF NOT EXISTS production_cards (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  folio TEXT NOT NULL,
  barcode TEXT NOT NULL,
  schedule_id TEXT NOT NULL,
  work_order_id TEXT,
  work_order_folio TEXT,
  production_order_id TEXT NOT NULL,
  order_item_id TEXT NOT NULL,
  model_key TEXT,
  customer_id TEXT,
  customer_name TEXT NOT NULL,
  customer_city TEXT,
  customers_breakdown_json TEXT NOT NULL DEFAULT '[]',
  source_orders_folios TEXT,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','alta','urgente')),
  marca TEXT NOT NULL,
  modelo TEXT NOT NULL,
  estilo TEXT NOT NULL,
  color TEXT NOT NULL,
  material_corte TEXT NOT NULL,
  material_forro TEXT NOT NULL,
  material_suela TEXT NOT NULL,
  horma TEXT,
  corrida TEXT NOT NULL,
  lotes_count INTEGER NOT NULL DEFAULT 1,
  tallas_json TEXT NOT NULL,
  total_pairs INTEGER NOT NULL DEFAULT 12,
  current_stage TEXT NOT NULL DEFAULT 'programado' CHECK (
    current_stage IN ('programado','corte','pespunte','montado','ensuelado','adorno_empaque','terminado')
  ),
  stage_history_json TEXT NOT NULL DEFAULT '[]',
  printed_count INTEGER NOT NULL DEFAULT 0,
  last_printed_at TEXT,
  promised_date TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (schedule_id) REFERENCES production_schedules(id) ON DELETE CASCADE,
  FOREIGN KEY (work_order_id) REFERENCES production_work_orders(id) ON DELETE CASCADE,
  FOREIGN KEY (production_order_id) REFERENCES production_orders(id) ON DELETE CASCADE,
  FOREIGN KEY (order_item_id) REFERENCES production_order_items(id) ON DELETE CASCADE,
  CONSTRAINT uq_prod_cards_schedule_folio UNIQUE (tenant_id, schedule_id, folio)
);
CREATE INDEX IF NOT EXISTS idx_prod_cards_schedule ON production_cards(tenant_id, schedule_id, current_stage);
CREATE INDEX IF NOT EXISTS idx_prod_cards_work_order ON production_cards(tenant_id, work_order_id);
CREATE INDEX IF NOT EXISTS idx_prod_cards_order ON production_cards(tenant_id, production_order_id);

-- ============================================================================
-- SUBSISTEMA INDEPENDIENTE: ALMACÉN DE INSUMOS DE PRODUCCIÓN (MATERIA PRIMA,
-- PROVEEDORES DE INSUMOS, ÓRDENES DE COMPRA Y RECEPCIÓN DE MATERIALES)
-- ============================================================================

/* 6. Catálogo Propio de Proveedores de Insumos / Materia Prima (Independiente de suppliers comerciales) */
CREATE TABLE IF NOT EXISTS production_material_suppliers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  specialty TEXT NOT NULL DEFAULT 'Pieles, Sintéticos y Suelas',
  contact_name TEXT,
  phone TEXT,
  email TEXT,
  address TEXT,
  city TEXT DEFAULT 'León, Gto.',
  lead_time_days INTEGER NOT NULL DEFAULT 3,
  payment_terms TEXT DEFAULT 'Contado / 15 días',
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT uq_prod_mat_suppliers_code UNIQUE (tenant_id, code)
);
CREATE INDEX IF NOT EXISTS idx_prod_mat_suppliers_tenant ON production_material_suppliers(tenant_id, is_active);

/* 7. Almacén Independiente de Insumos de Calzado (Cortes, Forros, Suelas, Pegamentos, Herrajes, Cajas) */
CREATE TABLE IF NOT EXISTS production_materials (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'corte' CHECK (
    category IN ('corte','forro','suela','planta','pegamento_quimico','herraje_adorno','empaque')
  ),
  unit TEXT NOT NULL DEFAULT 'dm2' CHECK (
    unit IN ('dm2','metro','par','litro','kg','pieza','paquete')
  ),
  color TEXT,
  size_range TEXT,
  stock_on_hand REAL NOT NULL DEFAULT 0,
  stock_reserved REAL NOT NULL DEFAULT 0,
  min_stock REAL NOT NULL DEFAULT 20,
  reorder_point REAL NOT NULL DEFAULT 50,
  cost_unit REAL NOT NULL DEFAULT 0,
  yield_per_pair REAL NOT NULL DEFAULT 1,
  default_supplier_id TEXT,
  warehouse_location TEXT DEFAULT 'Almacén Insumos · Pasillo A',
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (default_supplier_id) REFERENCES production_material_suppliers(id) ON DELETE SET NULL,
  CONSTRAINT uq_prod_materials_code UNIQUE (tenant_id, code)
);
CREATE INDEX IF NOT EXISTS idx_prod_materials_tenant_cat ON production_materials(tenant_id, category, is_active);

/* 8. Órdenes de Compra de Insumos y Recepción de Materiales al Almacén de Insumos */
CREATE TABLE IF NOT EXISTS production_material_purchases (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  po_folio TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  supplier_name TEXT NOT NULL,
  schedule_id TEXT,
  status TEXT NOT NULL DEFAULT 'ordered' CHECK (status IN ('draft','ordered','partial','received','cancelled')),
  subtotal REAL NOT NULL DEFAULT 0,
  tax_amount REAL NOT NULL DEFAULT 0,
  total_amount REAL NOT NULL DEFAULT 0,
  expected_date TEXT,
  received_at TEXT,
  received_by TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (supplier_id) REFERENCES production_material_suppliers(id) ON DELETE RESTRICT,
  FOREIGN KEY (schedule_id) REFERENCES production_schedules(id) ON DELETE SET NULL,
  CONSTRAINT uq_prod_mat_purchases_folio UNIQUE (tenant_id, po_folio)
);
CREATE INDEX IF NOT EXISTS idx_prod_mat_purchases_tenant ON production_material_purchases(tenant_id, status);

CREATE TABLE IF NOT EXISTS production_material_purchase_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  purchase_id TEXT NOT NULL,
  material_id TEXT NOT NULL,
  material_code TEXT NOT NULL,
  material_name TEXT NOT NULL,
  category TEXT NOT NULL,
  unit TEXT NOT NULL,
  quantity_ordered REAL NOT NULL CHECK (quantity_ordered > 0),
  quantity_received REAL NOT NULL DEFAULT 0,
  unit_cost REAL NOT NULL DEFAULT 0,
  line_total REAL NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (purchase_id) REFERENCES production_material_purchases(id) ON DELETE CASCADE,
  FOREIGN KEY (material_id) REFERENCES production_materials(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_prod_mat_purchase_items_po ON production_material_purchase_items(purchase_id);

/* 9. Vales y Salidas de Insumos / Materiales del Almacén con Partidas y Justificación */
CREATE TABLE IF NOT EXISTS production_material_dispatches (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  dispatch_folio TEXT NOT NULL,
  destination_area TEXT NOT NULL,
  reason TEXT NOT NULL,
  justification TEXT NOT NULL,
  requested_by TEXT,
  dispatched_by TEXT,
  schedule_id TEXT,
  work_order_folio TEXT,
  total_items INTEGER NOT NULL DEFAULT 0,
  total_quantity REAL NOT NULL DEFAULT 0,
  total_cost REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed','cancelled')),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT uq_prod_mat_dispatch_folio UNIQUE (tenant_id, dispatch_folio)
);
CREATE INDEX IF NOT EXISTS idx_prod_mat_dispatches_tenant ON production_material_dispatches(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS production_material_dispatch_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  dispatch_id TEXT NOT NULL,
  material_id TEXT NOT NULL,
  material_code TEXT NOT NULL,
  material_name TEXT NOT NULL,
  category TEXT NOT NULL,
  unit TEXT NOT NULL,
  quantity REAL NOT NULL CHECK (quantity > 0),
  unit_cost REAL NOT NULL DEFAULT 0,
  line_total REAL NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (dispatch_id) REFERENCES production_material_dispatches(id) ON DELETE CASCADE,
  FOREIGN KEY (material_id) REFERENCES production_materials(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_prod_mat_dispatch_items_dispatch ON production_material_dispatch_items(dispatch_id);

-- ============================================================================
-- MÓDULO FICHA TÉCNICA Y EXPLOSIÓN DE MATERIALES (BOM)
-- ============================================================================
CREATE TABLE IF NOT EXISTS product_technical_sheets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  product_id TEXT,
  model_name TEXT NOT NULL,
  folio TEXT NOT NULL,
  project_name TEXT,
  stage TEXT,
  design_id TEXT,
  customer_ref TEXT,
  color_name TEXT,
  line TEXT,
  last_code TEXT,
  gender TEXT,
  photos_json TEXT,
  specifications_json TEXT,
  bom_items_json TEXT,
  labor_items_json TEXT,
  indirect_cost_items_json TEXT,
  total_materials_cost_per_pair REAL NOT NULL DEFAULT 0,
  total_labor_cost_per_pair REAL NOT NULL DEFAULT 0,
  total_indirect_cost_per_pair REAL NOT NULL DEFAULT 0,
  realizo_name TEXT,
  recibio_name TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
CREATE INDEX IF NOT EXISTS idx_tech_sheets_tenant_model ON product_technical_sheets(tenant_id, model_name);
CREATE INDEX IF NOT EXISTS idx_tech_sheets_product ON product_technical_sheets(tenant_id, product_id);
CREATE INDEX IF NOT EXISTS idx_tech_sheets_folio ON product_technical_sheets(tenant_id, folio);

-- ============================================================================
-- MÓDULO RECURSOS HUMANOS (RRHH): DEPARTAMENTOS, EXPEDIENTES, INCIDENCIAS Y PRÉSTAMOS
-- ============================================================================

CREATE TABLE IF NOT EXISTS hr_departments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  manager_name TEXT,
  description TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT uq_hr_departments_code UNIQUE (tenant_id, code)
);
CREATE INDEX IF NOT EXISTS idx_hr_departments_tenant ON hr_departments(tenant_id, is_active);

CREATE TABLE IF NOT EXISTS hr_employees (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  employee_code TEXT NOT NULL,
  user_id TEXT,
  department_id TEXT,
  warehouse_id TEXT,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  full_name TEXT NOT NULL,
  curp TEXT,
  rfc TEXT,
  nss TEXT,
  phone TEXT,
  email TEXT,
  address TEXT,
  emergency_contact_name TEXT,
  emergency_contact_phone TEXT,
  position_title TEXT NOT NULL DEFAULT 'Operador General',
  contract_type TEXT NOT NULL DEFAULT 'indeterminado' CHECK (contract_type IN ('indeterminado','temporal','destajo','honorarios','freelance','mixto','prueba')),
  payment_period TEXT NOT NULL DEFAULT 'semanal' CHECK (payment_period IN ('semanal','quincenal','mensual','destajo','proyecto')),
  base_salary REAL NOT NULL DEFAULT 0,
  daily_salary REAL NOT NULL DEFAULT 0,
  piece_rate REAL NOT NULL DEFAULT 0,
  piece_unit TEXT DEFAULT 'par',
  work_schedule TEXT DEFAULT 'L-S 09:00 - 18:00',
  hire_date TEXT NOT NULL,
  termination_date TEXT,
  bank_name TEXT,
  bank_clabe TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','on_leave','suspended','terminated')),
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (department_id) REFERENCES hr_departments(id) ON DELETE SET NULL,
  FOREIGN KEY (warehouse_id) REFERENCES warehouses(id) ON DELETE SET NULL,
  CONSTRAINT uq_hr_employees_code UNIQUE (tenant_id, employee_code)
);
CREATE INDEX IF NOT EXISTS idx_hr_employees_tenant ON hr_employees(tenant_id, status, is_active);

CREATE TABLE IF NOT EXISTS hr_incidents (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  folio TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  incident_type TEXT NOT NULL CHECK (incident_type IN ('vacation','permission','incapacity','absence','bonus','deduction','overtime','administrative_act','piecework','freelance_fee')),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  days_count REAL NOT NULL DEFAULT 1,
  amount REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('pending','approved','rejected','applied')),
  reason TEXT NOT NULL,
  approved_by TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (employee_id) REFERENCES hr_employees(id) ON DELETE CASCADE,
  CONSTRAINT uq_hr_incidents_folio UNIQUE (tenant_id, folio)
);
CREATE INDEX IF NOT EXISTS idx_hr_incidents_tenant ON hr_incidents(tenant_id, employee_id, start_date DESC);

CREATE TABLE IF NOT EXISTS hr_payrolls (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  folio TEXT NOT NULL,
  period_label TEXT NOT NULL,
  period_type TEXT NOT NULL DEFAULT 'semanal' CHECK (period_type IN ('semanal','quincenal','mensual')),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  employees_count INTEGER NOT NULL DEFAULT 0,
  total_perceptions REAL NOT NULL DEFAULT 0,
  total_deductions REAL NOT NULL DEFAULT 0,
  total_net REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed','paid','cancelled')),
  items_json TEXT NOT NULL DEFAULT '[]',
  notes TEXT,
  created_by TEXT,
  paid_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT uq_hr_payrolls_folio UNIQUE (tenant_id, folio)
);
CREATE INDEX IF NOT EXISTS idx_hr_payrolls_tenant ON hr_payrolls(tenant_id, start_date DESC);

-- ============================================================================
-- MÓDULO DE TENERÍA E INTEGRACIÓN CON CORTE DE CALZADO (LOTES EN KG -> SALIDA EN DM2)
-- ============================================================================

/* 1. Catálogo de Químicos, Sales, Curtientes, Recurtientes, Anilinas y Acabados */
CREATE TABLE IF NOT EXISTS tannery_chemicals (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'curtiente_cromo' CHECK (
    category IN (
      'sal_conservacion',
      'cal_pelambre',
      'desencalante_rendido',
      'acido_piquel',
      'curtiente_cromo',
      'recurtiente_vegetal',
      'engrasante',
      'anilina_colorante',
      'acabado_laca',
      'otro'
    )
  ),
  unit TEXT NOT NULL DEFAULT 'kg' CHECK (unit IN ('kg','litro')),
  stock_on_hand REAL NOT NULL DEFAULT 0,
  min_stock REAL NOT NULL DEFAULT 50,
  unit_cost REAL NOT NULL DEFAULT 0,
  supplier_name TEXT,
  safety_sheet TEXT,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT uq_tannery_chemicals_code UNIQUE (tenant_id, code)
);
CREATE INDEX IF NOT EXISTS idx_tannery_chemicals_tenant ON tannery_chemicals(tenant_id, category, is_active);

/* 2. Recetas Maestras de Curtido y Acabado (Fórmulas vinculadas a los Kg de Piel) */
CREATE TABLE IF NOT EXISTS tannery_recipes (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  process_stage TEXT NOT NULL DEFAULT 'proceso_completo' CHECK (
    process_stage IN (
      'ribera_pelambre',
      'piquel_curtido',
      'recurtido_tenido_engrase',
      'acabado',
      'proceso_completo'
    )
  ),
  raw_type TEXT NOT NULL DEFAULT 'wet_blue' CHECK (
    raw_type IN ('piel_cruda_salada','piel_fresca','wet_blue','crust')
  ),
  target_leather_type TEXT NOT NULL DEFAULT 'Crazy Horse',
  target_calibre_mm TEXT NOT NULL DEFAULT '1.8 - 2.0 mm',
  expected_yield_dm2_per_kg REAL NOT NULL DEFAULT 16.5 CHECK (expected_yield_dm2_per_kg > 0),
  max_variance_pct REAL NOT NULL DEFAULT 5.0 CHECK (max_variance_pct >= 0),
  estimated_labor_cost_per_kg REAL NOT NULL DEFAULT 4.5,
  estimated_overhead_per_kg REAL NOT NULL DEFAULT 2.0,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT uq_tannery_recipes_code UNIQUE (tenant_id, code)
);
CREATE INDEX IF NOT EXISTS idx_tannery_recipes_tenant ON tannery_recipes(tenant_id, is_active);

/* 3. Ingredientes de la Receta Maestra (% Panadero sobre los Kg de Piel del Lote) */
CREATE TABLE IF NOT EXISTS tannery_recipe_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  recipe_id TEXT NOT NULL,
  chemical_id TEXT NOT NULL,
  chemical_code TEXT NOT NULL,
  chemical_name TEXT NOT NULL,
  stage_order INTEGER NOT NULL DEFAULT 1,
  stage_name TEXT NOT NULL DEFAULT 'Recurtido y Engrase',
  percentage_on_hide_weight REAL NOT NULL CHECK (percentage_on_hide_weight > 0),
  temperature_c REAL DEFAULT 40,
  duration_minutes INTEGER DEFAULT 60,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (recipe_id) REFERENCES tannery_recipes(id) ON DELETE CASCADE,
  FOREIGN KEY (chemical_id) REFERENCES tannery_chemicals(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_tannery_recipe_items_recipe ON tannery_recipe_items(recipe_id, stage_order);

/* 4. Lotes / Tambores de Producción de Tenería (Entrada en Kg, Costos de Conversión y Rendimiento en dm2) */
CREATE TABLE IF NOT EXISTS tannery_batches (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  batch_folio TEXT NOT NULL,
  raw_type TEXT NOT NULL DEFAULT 'wet_blue' CHECK (
    raw_type IN ('piel_cruda_salada','piel_fresca','wet_blue','crust')
  ),
  supplier_name TEXT NOT NULL,
  origin_rastro TEXT,
  hides_count INTEGER NOT NULL DEFAULT 50 CHECK (hides_count > 0),
  input_weight_kg REAL NOT NULL CHECK (input_weight_kg > 0),
  raw_cost_per_kg REAL NOT NULL DEFAULT 0,
  raw_total_cost REAL NOT NULL DEFAULT 0,
  recipe_id TEXT,
  recipe_code TEXT,
  recipe_name TEXT,
  drum_code TEXT NOT NULL DEFAULT 'TAMBOR-01',
  target_color TEXT DEFAULT 'Tabaco Crazy',
  target_calibre_mm TEXT DEFAULT '1.8 - 2.0 mm',
  target_finish TEXT DEFAULT 'Crazy Horse',
  current_stage TEXT NOT NULL DEFAULT 'recepcion_crudo' CHECK (
    current_stage IN (
      'recepcion_crudo',
      'ribera_pelambre',
      'piquel_curtido',
      'escurrido_dividido_rebajado',
      'recurtido_tenido_engrase',
      'secado_ablandado',
      'acabado_medicion',
      'bloqueado_variacion',
      'terminado_liberado'
    )
  ),
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (
    status IN ('in_progress','blocked_variance','completed','cancelled')
  ),
  theoretical_chemicals_cost REAL NOT NULL DEFAULT 0,
  actual_chemicals_cost REAL NOT NULL DEFAULT 0,
  labor_cost REAL NOT NULL DEFAULT 0,
  overhead_cost REAL NOT NULL DEFAULT 0,
  total_batch_cost REAL NOT NULL DEFAULT 0,
  expected_yield_dm2_per_kg REAL NOT NULL DEFAULT 16.5,
  expected_output_dm2 REAL NOT NULL DEFAULT 0,
  actual_output_dm2 REAL NOT NULL DEFAULT 0,
  yield_dm2_per_kg REAL NOT NULL DEFAULT 0,
  yield_efficiency_pct REAL NOT NULL DEFAULT 100,
  merma_dm2 REAL NOT NULL DEFAULT 0,
  merma_pct REAL NOT NULL DEFAULT 0,
  unit_cost_per_dm2 REAL NOT NULL DEFAULT 0,
  has_variance_alert INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  completed_at TEXT,
  notes TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (recipe_id) REFERENCES tannery_recipes(id) ON DELETE SET NULL,
  CONSTRAINT uq_tannery_batches_folio UNIQUE (tenant_id, batch_folio)
);
CREATE INDEX IF NOT EXISTS idx_tannery_batches_tenant_status ON tannery_batches(tenant_id, status, started_at DESC);

/* 5. Control de Consumo de Químicos por Lote (Teórico vs Real + Bloqueo/Autorización Remota en Supabase) */
CREATE TABLE IF NOT EXISTS tannery_batch_consumptions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  chemical_id TEXT NOT NULL,
  chemical_code TEXT NOT NULL,
  chemical_name TEXT NOT NULL,
  stage_name TEXT NOT NULL DEFAULT 'Recurtido y Engrase',
  unit TEXT NOT NULL DEFAULT 'kg',
  recipe_percentage REAL NOT NULL DEFAULT 0,
  theoretical_qty_kg REAL NOT NULL DEFAULT 0,
  actual_qty_kg REAL NOT NULL DEFAULT 0,
  variance_kg REAL NOT NULL DEFAULT 0,
  variance_pct REAL NOT NULL DEFAULT 0,
  max_allowed_variance_pct REAL NOT NULL DEFAULT 5.0,
  unit_cost REAL NOT NULL DEFAULT 0,
  theoretical_cost REAL NOT NULL DEFAULT 0,
  actual_cost REAL NOT NULL DEFAULT 0,
  requires_approval INTEGER NOT NULL DEFAULT 0,
  approval_status TEXT NOT NULL DEFAULT 'auto_approved' CHECK (
    approval_status IN ('auto_approved','pending_supabase_approval','approved_remote','rejected')
  ),
  approved_by TEXT,
  approved_at TEXT,
  approval_signature TEXT,
  justification TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (batch_id) REFERENCES tannery_batches(id) ON DELETE CASCADE,
  FOREIGN KEY (chemical_id) REFERENCES tannery_chemicals(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_tannery_consumptions_batch ON tannery_batch_consumptions(batch_id);
CREATE INDEX IF NOT EXISTS idx_tannery_consumptions_approval ON tannery_batch_consumptions(tenant_id, approval_status);

/* 6. Salidas de Tenería en dm2 (Clasificación por Calibre, Color, Acabado y Calidad -> Almacén Corte Calzado) */
CREATE TABLE IF NOT EXISTS tannery_outputs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  batch_folio TEXT NOT NULL,
  output_folio TEXT NOT NULL,
  leather_sku TEXT NOT NULL,
  leather_name TEXT NOT NULL,
  calibre_mm TEXT NOT NULL DEFAULT '1.8 - 2.0 mm',
  color TEXT NOT NULL,
  finish_type TEXT NOT NULL DEFAULT 'Crazy Horse',
  quality_grade TEXT NOT NULL DEFAULT 'primera' CHECK (
    quality_grade IN ('primera','segunda','tercera','retazo')
  ),
  hides_count INTEGER NOT NULL DEFAULT 1,
  output_dm2 REAL NOT NULL CHECK (output_dm2 > 0),
  allocated_cost_total REAL NOT NULL DEFAULT 0,
  unit_cost_per_dm2 REAL NOT NULL DEFAULT 0,
  production_material_id TEXT,
  synced_to_footwear_warehouse INTEGER NOT NULL DEFAULT 1,
  available_dm2 REAL NOT NULL DEFAULT 0,
  consumed_by_cutting_dm2 REAL NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (batch_id) REFERENCES tannery_batches(id) ON DELETE CASCADE,
  FOREIGN KEY (production_material_id) REFERENCES production_materials(id) ON DELETE SET NULL,
  CONSTRAINT uq_tannery_outputs_folio UNIQUE (tenant_id, output_folio)
);
CREATE INDEX IF NOT EXISTS idx_tannery_outputs_tenant ON tannery_outputs(tenant_id, quality_grade, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tannery_outputs_batch ON tannery_outputs(batch_id);

-- ============================================================================
-- AUDITORÍA DETALLADA DEL SISTEMA (EXCLUSIVO SUPERADMIN Y ADMIN)
-- ============================================================================

CREATE TABLE IF NOT EXISTS system_audit_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_id TEXT,
  username TEXT NOT NULL,
  user_role TEXT NOT NULL,
  action TEXT NOT NULL,
  module TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'INFO' CHECK (severity IN ('INFO','WARN','SECURITY','ERROR')),
  entity_type TEXT,
  entity_id TEXT,
  description TEXT NOT NULL,
  details_json TEXT,
  ip_address TEXT,
  status TEXT NOT NULL DEFAULT 'success' CHECK (status IN ('success','failed','blocked')),
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant ON system_audit_logs(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_module ON system_audit_logs(tenant_id, module, severity);
CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON system_audit_logs(tenant_id, username);

-- ============================================================================
-- REMISIONES Y FACTURAS DE PROVEEDORES (CUENTAS POR PAGAR & ABASTO DE PLANTA)
-- ============================================================================
CREATE TABLE IF NOT EXISTS production_supplier_invoices (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  entry_num INTEGER,
  receptor TEXT,
  method TEXT NOT NULL DEFAULT 'REMISION' CHECK (method IN ('FACTURA','REMISION')),
  status TEXT NOT NULL DEFAULT 'registrado',
  invoice_date TEXT NOT NULL,
  supplier_name TEXT NOT NULL,
  legal_name TEXT,
  folio TEXT,
  format TEXT,
  purchase_order_num TEXT,
  description TEXT NOT NULL,
  quantity REAL NOT NULL DEFAULT 0,
  unit TEXT,
  unit_cost REAL NOT NULL DEFAULT 0,
  subtotal REAL NOT NULL DEFAULT 0,
  tax_percent REAL NOT NULL DEFAULT 0,
  tax_amount REAL NOT NULL DEFAULT 0,
  total_amount REAL NOT NULL DEFAULT 0,
  paid_amount REAL NOT NULL DEFAULT 0,
  balance_due REAL NOT NULL DEFAULT 0,
  observations TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_supplier_invoices_tenant ON production_supplier_invoices(tenant_id, invoice_date DESC);
CREATE INDEX IF NOT EXISTS idx_supplier_invoices_prov ON production_supplier_invoices(tenant_id, supplier_name);
CREATE INDEX IF NOT EXISTS idx_supplier_invoices_folio ON production_supplier_invoices(tenant_id, folio);

-- ============================================================================
-- TABULADOR DE DESTAJOS POR FRACCIÓN (NÓMINA LFT MANUFACTURA)
-- ============================================================================
CREATE TABLE IF NOT EXISTS production_piecework_rates (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  department TEXT NOT NULL DEFAULT 'Pespunte',
  model_type TEXT NOT NULL,
  fraction_number INTEGER NOT NULL,
  fraction_name TEXT NOT NULL,
  price_per_pair REAL NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_piecework_rates_tenant ON production_piecework_rates(tenant_id, department, model_type);

-- ============================================================================
-- REGISTRO SEMANAL DE DESTAJOS POR OPERARIO
-- ============================================================================
CREATE TABLE IF NOT EXISTS production_piecework_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  employee_id TEXT,
  employee_name TEXT NOT NULL,
  week_number INTEGER NOT NULL,
  year INTEGER NOT NULL DEFAULT 2026,
  cedula TEXT,
  period_label TEXT,
  department TEXT NOT NULL,
  fraction_number INTEGER,
  fraction_name TEXT,
  model_name TEXT,
  lote_number TEXT,
  pairs_count REAL NOT NULL DEFAULT 0,
  rate_per_pair REAL NOT NULL DEFAULT 0,
  total_amount REAL NOT NULL DEFAULT 0,
  date_logged TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_piecework_logs_tenant ON production_piecework_logs(tenant_id, week_number, employee_name);

-- ============================================================================
-- AVANCES DIARIOS DE PRODUCCIÓN POR DEPARTAMENTO
-- ============================================================================
CREATE TABLE IF NOT EXISTS production_department_progress (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  department TEXT NOT NULL,
  week_number INTEGER,
  year INTEGER NOT NULL DEFAULT 2026,
  day_of_week TEXT,
  client_name TEXT,
  lote_number TEXT,
  pairs_count REAL NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_dept_progress_tenant ON production_department_progress(tenant_id, department, week_number);

-- ============================================================================
-- CONTROL DE PIOCHAS E INCIDENCIAS DE CALIDAD
-- ============================================================================
CREATE TABLE IF NOT EXISTS production_piochas (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  folio TEXT NOT NULL,
  date_reported TEXT,
  order_number TEXT,
  style_number TEXT,
  style_description TEXT,
  department TEXT NOT NULL DEFAULT 'Producción General',
  model TEXT,
  size TEXT,
  width TEXT,
  pairs_count REAL NOT NULL DEFAULT 1,
  lote_number TEXT,
  defect_reason TEXT,
  charge_amount REAL NOT NULL DEFAULT 0,
  responsible_person TEXT,
  status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente','revisado','descontado','cancelado')),
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_piochas_tenant ON production_piochas(tenant_id, order_number, status);

-- ============================================================================
-- SERVIDOR PUENTE LOCAL (SYNC HUB) Y CONFIGURACIÓN TAILSCALE / LAN
-- ============================================================================
CREATE TABLE IF NOT EXISTS sync_bridge_config (
  id TEXT PRIMARY KEY DEFAULT 'default',
  mode TEXT NOT NULL DEFAULT 'auto',
  hub_enabled INTEGER NOT NULL DEFAULT 0,
  hub_port INTEGER NOT NULL DEFAULT 4580,
  remote_hub_url TEXT NOT NULL DEFAULT '',
  fallback_hub_url TEXT NOT NULL DEFAULT '',
  shared_token TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc'))
);

CREATE TABLE IF NOT EXISTS sync_hub_docs (
  id TEXT PRIMARY KEY,
  doc_id TEXT NOT NULL UNIQUE,
  mensaje TEXT NOT NULL,
  activo INTEGER NOT NULL DEFAULT 0,
  orden INTEGER NOT NULL DEFAULT -9999,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc'))
);
CREATE INDEX IF NOT EXISTS idx_sync_hub_docs_orden ON sync_hub_docs(orden);





-- ============ Service Desk / Helpdesk (tickets) ============
CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  folio TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'incident',
  priority TEXT NOT NULL DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'open',
  title TEXT NOT NULL,
  description TEXT,
  module TEXT,
  created_by TEXT NOT NULL,
  created_by_name TEXT,
  assigned_to TEXT,
  assigned_to_name TEXT,
  resolution TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_support_tickets_tenant ON support_tickets(tenant_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_support_tickets_creator ON support_tickets(created_by);
CREATE TABLE IF NOT EXISTS support_ticket_comments (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'comment',
  author_id TEXT,
  author_name TEXT,
  body TEXT NOT NULL,
  is_internal INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_support_comments_ticket ON support_ticket_comments(ticket_id, created_at);

-- ============ Índices compuestos de rendimiento ============
CREATE INDEX IF NOT EXISTS idx_sales_tenant_sold_at ON sales(tenant_id, sold_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_tenant_wh_sold_at ON sales(tenant_id, warehouse_id, sold_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_tenant_status_sold_at ON sales(tenant_id, status, sold_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_tenant_session_status ON sales(tenant_id, pos_session_id, status);
CREATE INDEX IF NOT EXISTS idx_products_tenant_barcode ON products(tenant_id, barcode);
CREATE INDEX IF NOT EXISTS idx_products_tenant_active_name ON products(tenant_id, is_active, name);
CREATE INDEX IF NOT EXISTS idx_variants_tenant_sku ON product_variants(tenant_id, sku);
CREATE INDEX IF NOT EXISTS idx_sale_items_tenant_product ON sale_items(tenant_id, product_id);
CREATE INDEX IF NOT EXISTS idx_pos_sessions_tenant_opened ON pos_sessions(tenant_id, opened_at DESC);
CREATE INDEX IF NOT EXISTS idx_sync_queue_status_updated ON sync_queue(status, updated_at);
CREATE INDEX IF NOT EXISTS idx_sync_queue_tenant_status_created ON sync_queue(tenant_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_laundry_orders_tenant_created ON laundry_orders(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_laundry_orders_tenant_pay_created ON laundry_orders(tenant_id, payment_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_laundry_rentals_tenant_ticket ON laundry_rentals(tenant_id, ticket_number);
CREATE INDEX IF NOT EXISTS idx_laundry_rentals_tenant_machine_status ON laundry_rentals(tenant_id, machine_id, rental_status);
CREATE INDEX IF NOT EXISTS idx_prod_orders_tenant_created ON production_orders(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_prod_cards_tenant_barcode ON production_cards(tenant_id, barcode);
CREATE INDEX IF NOT EXISTS idx_prod_cards_tenant_stage ON production_cards(tenant_id, current_stage);
CREATE INDEX IF NOT EXISTS idx_biometric_logs_tenant_ts ON biometric_logs(tenant_id, event_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action_created ON system_audit_logs(action, created_at);

/* CobroDirecto (Hackatón México 2026): cobro CoDi vía API de pey.
   El QR se genera ANTES de crear la venta: la venta solo se registra cuando el
   pago está confirmado (ver codi.service). Un cobro paga como máximo una venta
   (sale_id único); los pagos extra del mismo QR (la spec permite pagar un QR
   más de una vez antes de expirar) se registran en codi_charge_payments. */
CREATE TABLE IF NOT EXISTS codi_charges (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  sale_id TEXT,
  laundry_order_id TEXT,
  codi_qr_id TEXT NOT NULL,
  qr_string TEXT NOT NULL,
  qr_image_base64 TEXT,
  amount REAL NOT NULL CHECK (amount > 0),
  concept TEXT NOT NULL,
  num_ref TEXT NOT NULL DEFAULT '0',
  status TEXT NOT NULL DEFAULT 'CREATED' CHECK (status IN ('CREATED','PAID','EXPIRED','ERROR')),
  mode TEXT NOT NULL DEFAULT 'demo' CHECK (mode IN ('demo','real')),
  transaction_id TEXT,
  sale_claim TEXT,
  date_paid INTEGER,
  error_message TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE SET NULL,
  FOREIGN KEY (laundry_order_id) REFERENCES laundry_orders(id) ON DELETE SET NULL,
  CONSTRAINT uq_codi_charges_tenant_qr UNIQUE (tenant_id, codi_qr_id),
  CONSTRAINT uq_codi_charges_tenant_sale UNIQUE (tenant_id, sale_id)
);
CREATE INDEX IF NOT EXISTS idx_codi_charges_tenant_status ON codi_charges(tenant_id, status, created_at);
/* CobroDirecto · Lavandería: como máximo un cobro vivo (CREATED/PAID) por
   orden de servicio. Al expirar el QR, la orden puede generar uno nuevo. */
CREATE UNIQUE INDEX IF NOT EXISTS uq_codi_charges_tenant_order_live
  ON codi_charges(tenant_id, laundry_order_id)
  WHERE laundry_order_id IS NOT NULL AND status IN ('CREATED', 'PAID');

/* Pagos recibidos por un QR CoDi. La primera fila es el pago que liquida la
   venta; las siguientes son pagos duplicados del mismo QR (no crean otra venta). */
CREATE TABLE IF NOT EXISTS codi_charge_payments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  charge_id TEXT NOT NULL,
  transaction_id TEXT NOT NULL,
  amount REAL NOT NULL,
  base_amount REAL,
  date_paid INTEGER,
  is_primary INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (charge_id) REFERENCES codi_charges(id) ON DELETE CASCADE,
  CONSTRAINT uq_codi_charge_payments_txn UNIQUE (tenant_id, transaction_id)
);
CREATE INDEX IF NOT EXISTS idx_codi_charge_payments_charge ON codi_charge_payments(tenant_id, charge_id, created_at);

/* Eventos de webhook de pey (fase 2: requiere URL pública HTTPS + túnel).
   Se guarda el evento crudo para deduplicar por webhook-id (pey puede
   entregar el mismo webhook dos veces). Sin endpoint HTTP en v1. */
CREATE TABLE IF NOT EXISTS codi_webhook_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  webhook_id TEXT NOT NULL,
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  processed INTEGER NOT NULL DEFAULT 0,
  transaction_id TEXT,
  received_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT uq_codi_webhook_events_tenant_wid UNIQUE (tenant_id, webhook_id)
);
CREATE INDEX IF NOT EXISTS idx_codi_webhook_events_tenant ON codi_webhook_events(tenant_id, received_at);
