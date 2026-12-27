import fs from "node:fs";
import path from "node:path";
import { createClient, type Client } from "@libsql/client";

let clientInstance: Client | null = null;
let initPromise: Promise<void> | null = null;

function resolveDbUrl(): string {
  const configured = process.env.DATABASE_URL?.trim();
  if (configured) {
    if (configured.startsWith("file:")) {
      const filePath = configured.slice("file:".length);
      const absPath = path.isAbsolute(filePath)
        ? filePath
        : path.resolve(process.cwd(), filePath);
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      return `file:${absPath}`;
    }
    return configured;
  }
  const defaultPath = path.resolve(process.cwd(), "data", "twiggy.db");
  fs.mkdirSync(path.dirname(defaultPath), { recursive: true });
  return `file:${defaultPath}`;
}

export function getDbClient(): Client {
  if (!clientInstance) {
    clientInstance = createClient({
      url: resolveDbUrl(),
      authToken: process.env.DATABASE_AUTH_TOKEN || undefined,
    });
  }
  return clientInstance;
}

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    address TEXT NOT NULL,
    city TEXT NOT NULL DEFAULT 'Bengaluru',
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    diet TEXT NOT NULL DEFAULT 'veg',
    allergens_json TEXT NOT NULL DEFAULT '[]',
    default_budget REAL NOT NULL DEFAULT 500,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS restaurants (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    city TEXT NOT NULL,
    cuisine TEXT NOT NULL,
    description TEXT NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    rating REAL NOT NULL,
    open_hours TEXT NOT NULL,
    is_open INTEGER NOT NULL,
    price_band INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_restaurants_city ON restaurants(city)`,
  `CREATE INDEX IF NOT EXISTS idx_restaurants_cuisine ON restaurants(cuisine)`,
  `CREATE TABLE IF NOT EXISTS dishes (
    id TEXT PRIMARY KEY,
    restaurant_id TEXT NOT NULL,
    name TEXT NOT NULL,
    veg_type TEXT NOT NULL,
    jain_friendly INTEGER NOT NULL,
    spice_level INTEGER NOT NULL,
    allergens_json TEXT NOT NULL,
    price REAL NOT NULL,
    prep_minutes INTEGER NOT NULL,
    rating REAL NOT NULL,
    FOREIGN KEY (restaurant_id) REFERENCES restaurants(id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_dishes_restaurant ON dishes(restaurant_id)`,
  `CREATE INDEX IF NOT EXISTS idx_dishes_veg ON dishes(veg_type)`,
  `CREATE INDEX IF NOT EXISTS idx_dishes_price ON dishes(price)`,
  `CREATE TABLE IF NOT EXISTS cart_items (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    restaurant_id TEXT NOT NULL,
    dish_id TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    added_at TEXT NOT NULL,
    UNIQUE(user_id, dish_id),
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (dish_id) REFERENCES dishes(id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_cart_user ON cart_items(user_id)`,
  `CREATE TABLE IF NOT EXISTS order_confirmations (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    restaurant_id TEXT NOT NULL,
    cart_hash TEXT NOT NULL,
    subtotal REAL NOT NULL,
    delivery_fee REAL NOT NULL,
    tax REAL NOT NULL,
    total REAL NOT NULL,
    eta_minutes INTEGER NOT NULL,
    delivery_address TEXT NOT NULL,
    requires_high_value_confirm INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    invalidated_at TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
  )`,
  `CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    restaurant_id TEXT NOT NULL,
    restaurant_name TEXT NOT NULL,
    items_json TEXT NOT NULL,
    subtotal REAL NOT NULL,
    delivery_fee REAL NOT NULL,
    tax REAL NOT NULL,
    total REAL NOT NULL,
    eta_minutes INTEGER NOT NULL,
    delivery_address TEXT NOT NULL,
    status_override TEXT,
    placed_at TEXT NOT NULL,
    cancelled_at TEXT,
    confirmation_id TEXT NOT NULL,
    rider_name TEXT NOT NULL,
    rider_phone TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id)`,
  `CREATE TABLE IF NOT EXISTS guardrail_events (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    source TEXT NOT NULL,
    event_type TEXT NOT NULL,
    severity TEXT NOT NULL,
    details TEXT NOT NULL,
    resource_type TEXT,
    resource_id TEXT,
    reason TEXT,
    enforcement_layer TEXT,
    attempted_action TEXT,
    result TEXT,
    correlation_id TEXT,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_guardrail_user ON guardrail_events(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_guardrail_type ON guardrail_events(event_type)`,
  `CREATE TABLE IF NOT EXISTS group_orders (
    code TEXT PRIMARY KEY,
    host_user_id TEXT NOT NULL,
    restaurant_id TEXT NOT NULL,
    title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'OPEN',
    created_at TEXT NOT NULL,
    FOREIGN KEY (host_user_id) REFERENCES users(id)
  )`,
  `CREATE TABLE IF NOT EXISTS group_order_items (
    id TEXT PRIMARY KEY,
    group_code TEXT NOT NULL,
    member_name TEXT NOT NULL,
    member_diet TEXT NOT NULL DEFAULT 'veg',
    member_allergens_json TEXT NOT NULL DEFAULT '[]',
    dish_id TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    added_at TEXT NOT NULL,
    FOREIGN KEY (group_code) REFERENCES group_orders(code),
    FOREIGN KEY (dish_id) REFERENCES dishes(id)
  )`,
  `CREATE TABLE IF NOT EXISTS chat_messages (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    trace_json TEXT,
    order_id TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_chat_user ON chat_messages(user_id)`,
  // Module 1: Structured conversation state persistence (per user, libSQL + Turso compatible)
  `CREATE TABLE IF NOT EXISTS conversation_states (
    user_id TEXT PRIMARY KEY,
    state_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
  )`,
  // Module 3: Server-persisted substitution proposals requiring explicit user approval
  `CREATE TABLE IF NOT EXISTS pending_substitutions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    trigger TEXT NOT NULL,
    requested_attribute TEXT NOT NULL,
    original_item_json TEXT NOT NULL,
    candidates_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    summary TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    resolved_at TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_substitutions_user ON pending_substitutions(user_id)`,
];

// Additive migrations safe for pre-existing local SQLite & Turso databases
const ADDITIVE_MIGRATIONS = [
  `ALTER TABLE order_confirmations ADD COLUMN invalidated_at TEXT`,
  `ALTER TABLE guardrail_events ADD COLUMN resource_type TEXT`,
  `ALTER TABLE guardrail_events ADD COLUMN resource_id TEXT`,
  `ALTER TABLE guardrail_events ADD COLUMN reason TEXT`,
  `ALTER TABLE guardrail_events ADD COLUMN enforcement_layer TEXT`,
  `ALTER TABLE guardrail_events ADD COLUMN attempted_action TEXT`,
  `ALTER TABLE guardrail_events ADD COLUMN result TEXT`,
  `ALTER TABLE guardrail_events ADD COLUMN correlation_id TEXT`,
];

async function runSchemaAndAutoSeed() {
  const db = getDbClient();
  // Enable WAL mode & busy timeout on local file SQLite for safe concurrent reads/writes
  const url = resolveDbUrl();
  if (url.startsWith("file:")) {
    await db.execute("PRAGMA journal_mode = WAL").catch(() => {});
    await db.execute("PRAGMA busy_timeout = 10000").catch(() => {});
    await db.execute("PRAGMA synchronous = NORMAL").catch(() => {});
  }
  for (const stmt of SCHEMA_STATEMENTS) {
    await db.execute(stmt);
  }
  for (const migration of ADDITIVE_MIGRATIONS) {
    try {
      await db.execute(migration);
    } catch {
      // Column already exists on fresh or previously migrated databases
    }
  }
  const countRes = await db.execute("SELECT COUNT(*) AS cnt FROM restaurants");
  const count = Number(countRes.rows[0]?.cnt ?? 0);
  if (count === 0) {
    const { seedDatabase } = await import("./seed-core");
    await seedDatabase(db);
  }
}

// In-process async write mutex so interactive SQLite transactions never collide
// with `SQLITE_BUSY: cannot commit transaction - SQL statements in progress`.
// SQL statements inside still enforce atomic conditional UPDATEs for multi-instance Turso safety.
let writeChain: Promise<unknown> = Promise.resolve();

export function withWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeChain.then(fn, fn);
  writeChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export async function ensureDb(): Promise<Client> {
  if (!initPromise) {
    initPromise = runSchemaAndAutoSeed().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  await initPromise;
  return getDbClient();
}
