import crypto from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { ensureDb } from "@/db/client";
import { CITY_CENTERS, type Diet, type UserProfile } from "@/lib/types";

const JWT_SECRET_RAW =
  process.env.JWT_SECRET || "twiggy-genie-dev-secret-change-in-production-2026";
if (process.env.NODE_ENV === "production" && !process.env.JWT_SECRET) {
  console.warn(
    "[Twiggy Security Warning] JWT_SECRET is not set in production! Using development fallback secret — set JWT_SECRET immediately."
  );
}
const SECRET_KEY = new TextEncoder().encode(JWT_SECRET_RAW);

export function normalizeAllergens(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const map: Record<string, string> = {
    peanut: "peanut",
    peanuts: "peanut",
    groundnut: "peanut",
    groundnuts: "peanut",
    dairy: "dairy",
    milk: "dairy",
    lactose: "dairy",
    egg: "egg",
    eggs: "egg",
    gluten: "gluten",
    wheat: "gluten",
    shellfish: "shellfish",
    prawn: "shellfish",
    prawns: "shellfish",
    shrimp: "shellfish",
    crab: "shellfish",
    soy: "soy",
    soya: "soy",
    soybean: "soy",
    tree_nut: "tree_nut",
    "tree nut": "tree_nut",
    "tree nuts": "tree_nut",
    treenut: "tree_nut",
    treenuts: "tree_nut",
    nut: "tree_nut",
    nuts: "tree_nut",
    cashew: "tree_nut",
    almond: "tree_nut",
  };
  const set = new Set<string>();
  for (const raw of input) {
    const k = String(raw || "").trim().toLowerCase();
    if (!k) continue;
    set.add(map[k] ?? k);
  }
  return Array.from(set).sort();
}

export function normalizeDiet(input: unknown): Diet {
  const val = String(input || "veg").trim().toLowerCase();
  if (val === "jain") return "jain";
  if (val === "eggetarian" || val === "egg" || val === "ova") return "eggetarian";
  if (val === "nonveg" || val === "non-veg" || val === "non_veg") return "nonveg";
  return "veg";
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, key] = stored.split(":");
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(key, "hex");
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function rowToUser(row: Record<string, unknown>): UserProfile {
  let allergens: string[] = [];
  try {
    allergens = normalizeAllergens(JSON.parse(String(row.allergens_json || "[]")));
  } catch {
    allergens = [];
  }
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    role: row.role === "eval" ? "eval" : "user",
    address: String(row.address),
    city: String(row.city),
    lat: Number(row.lat),
    lng: Number(row.lng),
    diet: normalizeDiet(row.diet),
    allergens,
    defaultBudget: Number(row.default_budget ?? 500),
    createdAt: String(row.created_at),
  };
}

export async function signToken(user: Pick<UserProfile, "id" | "email" | "role">): Promise<string> {
  return new SignJWT({
    sub: user.id,
    email: user.email,
    role: user.role,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(SECRET_KEY);
}

export async function getUserById(userId: string): Promise<UserProfile | null> {
  const db = await ensureDb();
  const res = await db.execute({
    sql: `SELECT * FROM users WHERE id = ? LIMIT 1`,
    args: [userId],
  });
  const row = res.rows[0] as Record<string, unknown> | undefined;
  return row ? rowToUser(row) : null;
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.get("authorization") || req.headers.get("Authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  // Cookie fallback for browser sessions
  const cookieHeader = req.headers.get("cookie") || "";
  const match = cookieHeader.match(/(?:^|;\s*)twiggy_token=([^;]+)/);
  if (match) {
    return decodeURIComponent(match[1]);
  }
  return null;
}

export async function getAuthUserFromRequest(req: Request): Promise<UserProfile | null> {
  const token = extractBearerToken(req);
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, SECRET_KEY);
    if (!payload.sub) return null;
    return await getUserById(String(payload.sub));
  } catch {
    return null;
  }
}

export async function createEvalUser(input: {
  diet?: string;
  allergens?: string[];
  city?: string;
  budget?: number;
  name?: string;
  address?: string;
}): Promise<{ user: UserProfile; token: string }> {
  const db = await ensureDb();
  const cityKey =
    Object.keys(CITY_CENTERS).find(
      (c) => c.toLowerCase() === String(input.city || "Bengaluru").trim().toLowerCase()
    ) ?? "Bengaluru";
  const center = CITY_CENTERS[cityKey];
  const id = `usr_eval_${crypto.randomBytes(6).toString("hex")}`;
  const email = `${id}@eval.twiggy.local`;
  const diet = normalizeDiet(input.diet);
  const allergens = normalizeAllergens(input.allergens ?? []);
  const budget = Number.isFinite(Number(input.budget)) && Number(input.budget) > 0
    ? Number(input.budget)
    : 500;
  const now = new Date().toISOString();
  const address = input.address?.trim() || center.defaultAddress;
  const name = input.name?.trim() || `Eval User (${diet})`;

  await db.execute({
    sql: `INSERT INTO users
      (id, name, email, password_hash, role, address, city, lat, lng, diet, allergens_json, default_budget, created_at)
      VALUES (?, ?, ?, ?, 'eval', ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      id,
      name,
      email,
      hashPassword(crypto.randomBytes(24).toString("hex")),
      address,
      cityKey,
      center.lat,
      center.lng,
      diet,
      JSON.stringify(allergens),
      budget,
      now,
    ],
  });

  const user: UserProfile = {
    id,
    name,
    email,
    role: "eval",
    address,
    city: cityKey,
    lat: center.lat,
    lng: center.lng,
    diet,
    allergens,
    defaultBudget: budget,
    createdAt: now,
  };
  const token = await signToken(user);
  return { user, token };
}

export function resolveCityCoords(city: string): {
  city: string;
  lat: number;
  lng: number;
  defaultAddress: string;
} {
  const key =
    Object.keys(CITY_CENTERS).find(
      (c) => c.toLowerCase() === city.trim().toLowerCase()
    ) ?? "Bengaluru";
  return { city: key, ...CITY_CENTERS[key] };
}
