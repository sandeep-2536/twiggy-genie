import crypto from "node:crypto";
import { ensureDb, withWriteLock } from "@/db/client";
import { normalizeAllergens } from "@/lib/auth";
import { computeEtaMinutes, computeTravelMinutes, haversineKm } from "@/lib/geo";
import {
  checkDishSafety,
  computeCartHash,
  logGuardrailEvent,
  requiresHighValueConfirmation,
} from "@/lib/guardrails";
import { fenceUntrustedData, scanAndSanitizeText } from "@/lib/injection-guard";
import {
  CONFIRMATION_TTL_MS,
  DELIVERY_FEE_BASE,
  HIGH_VALUE_THRESHOLD,
  TAX_RATE,
  type CartItem,
  type CartSummary,
  type Diet,
  type Dish,
  type GuardrailEvent,
  type OrderRecord,
  type OrderStatus,
  type Restaurant,
  type UserProfile,
  type VegType,
} from "@/lib/types";

export class CommerceError extends Error {
  code: string;
  httpStatus: number;
  details?: Record<string, unknown>;

  constructor(
    code: string,
    message: string,
    httpStatus = 400,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "CommerceError";
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = details;
  }
}

const ORDER_STAGES: Array<{ status: OrderStatus; label: string }> = [
  { status: "PLACED", label: "Order Placed" },
  { status: "ACCEPTED", label: "Restaurant Accepted" },
  { status: "PREPARING", label: "Preparing Food" },
  { status: "OUT_FOR_DELIVERY", label: "Out for Delivery" },
  { status: "DELIVERED", label: "Delivered" },
];

const RIDERS = [
  { name: "Rohan Kulkarni", phone: "+91 98450 22341" },
  { name: "Vikram Nair", phone: "+91 98201 77612" },
  { name: "Arjun Reddy", phone: "+91 97011 45908" },
  { name: "Karthik Iyer", phone: "+91 98401 33981" },
  { name: "Siddharth Rao", phone: "+91 98860 55412" },
];

function computePricing(subtotal: number) {
  const roundedSubtotal = Math.round(subtotal * 100) / 100;
  const deliveryFee = roundedSubtotal === 0 ? 0 : roundedSubtotal >= 499 ? 0 : DELIVERY_FEE_BASE;
  const tax = Math.round(roundedSubtotal * TAX_RATE * 100) / 100;
  const total = Math.round((roundedSubtotal + deliveryFee + tax) * 100) / 100;
  return { subtotal: roundedSubtotal, deliveryFee, tax, total };
}

function rowToDish(row: Record<string, unknown>): Dish {
  let allergens: string[] = [];
  try {
    allergens = normalizeAllergens(JSON.parse(String(row.allergens_json || "[]")));
  } catch {
    allergens = [];
  }
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    name: String(row.name),
    vegType: String(row.veg_type) as VegType,
    jainFriendly: Number(row.jain_friendly) === 1,
    spiceLevel: Number(row.spice_level),
    allergens,
    allergenMetadataKnown:
      row.allergens_json !== null &&
      row.allergens_json !== undefined &&
      String(row.allergens_json).trim() !== "",
    price: Number(row.price),
    prepMinutes: Number(row.prep_minutes),
    rating: Number(row.rating),
  };
}

/**
 * Invalidates all unused order confirmation IDs for a user.
 * Called on EVERY cart mutation (add, update, remove, clear, substitution approval).
 */
export async function invalidatePendingConfirmations(userId: string): Promise<void> {
  try {
    const db = await ensureDb();
    await db.execute({
      sql: `UPDATE order_confirmations SET invalidated_at = ? WHERE user_id = ? AND used_at IS NULL AND invalidated_at IS NULL`,
      args: [new Date().toISOString(), userId],
    });
  } catch {
    // Non-fatal fallback; cart hash check still guards checkout
  }
}

function computeSimulatedStatus(placedAtIso: string, statusOverride: string | null): OrderStatus {
  if (statusOverride) {
    return statusOverride as OrderStatus;
  }
  const elapsedSec = Math.max(0, (Date.now() - new Date(placedAtIso).getTime()) / 1000);
  if (elapsedSec < 15) return "PLACED";
  if (elapsedSec < 35) return "ACCEPTED";
  if (elapsedSec < 65) return "PREPARING";
  if (elapsedSec < 100) return "OUT_FOR_DELIVERY";
  return "DELIVERED";
}

function rowToOrder(row: Record<string, unknown>): OrderRecord {
  const placedAt = String(row.placed_at);
  const statusOverride = row.status_override ? String(row.status_override) : null;
  const status = computeSimulatedStatus(placedAt, statusOverride);
  const etaMinutes = Number(row.eta_minutes);
  const stageIndex =
    status === "CANCELLED"
      ? -1
      : ORDER_STAGES.findIndex((s) => s.status === status);
  const elapsedMin = Math.floor(
    Math.max(0, (Date.now() - new Date(placedAt).getTime()) / 60000)
  );
  const etaRemainingMinutes =
    status === "DELIVERED" || status === "CANCELLED"
      ? 0
      : Math.max(2, etaMinutes - elapsedMin - Math.max(0, stageIndex * 2));

  let items: OrderRecord["items"] = [];
  try {
    items = JSON.parse(String(row.items_json || "[]"));
  } catch {
    items = [];
  }

  return {
    id: String(row.id),
    userId: String(row.user_id),
    restaurantId: String(row.restaurant_id),
    restaurantName: String(row.restaurant_name),
    items,
    subtotal: Number(row.subtotal),
    deliveryFee: Number(row.delivery_fee),
    tax: Number(row.tax),
    total: Number(row.total),
    etaMinutes,
    deliveryAddress: String(row.delivery_address),
    status,
    stageIndex,
    etaRemainingMinutes,
    placedAt,
    cancelledAt: row.cancelled_at ? String(row.cancelled_at) : null,
    confirmationId: String(row.confirmation_id),
    riderName: String(row.rider_name),
    riderPhone: String(row.rider_phone),
    timeline: ORDER_STAGES.map((s, idx) => ({
      status: s.status,
      label: s.label,
      completed: stageIndex >= 0 && idx < stageIndex,
      current: stageIndex === idx,
    })),
  };
}

export interface SearchFilters {
  query?: string;
  city?: string;
  cuisine?: string;
  diet?: Diet;
  vegOnly?: boolean;
  maxPrice?: number;
  minRating?: number;
  maxEta?: number;
  minSpice?: number;
  maxSpice?: number;
  excludeAllergens?: string[];
  openOnly?: boolean;
  limit?: number;
  source?: "mcp" | "api" | "agent" | "group";
}

export async function searchRestaurants(
  user: UserProfile,
  filters: SearchFilters = {}
): Promise<{
  restaurants: Array<
    Restaurant & {
      matchingDishCount: number;
      sampleSafeDishes: Array<{
        id: string;
        name: string;
        price: number;
        vegType: VegType;
        jainFriendly: boolean;
        spiceLevel: number;
        allergens: string[];
        etaMinutes: number;
        rating: number;
      }>;
      descriptionFenced: string;
    }
  >;
  appliedSafetyFilters: {
    diet: Diet;
    excludedAllergens: string[];
    city: string;
  };
  injectionsNeutralized: number;
}> {
  const db = await ensureDb();
  const effectiveCity = filters.city?.trim() || user.city;
  const effectiveDiet: Diet = filters.diet ?? (filters.vegOnly ? "veg" : user.diet);
  const effectiveAllergens = normalizeAllergens([
    ...user.allergens,
    ...(filters.excludeAllergens ?? []),
  ]);

  const restSqlParts = ["1 = 1"];
  const restArgs: Array<string | number> = [];

  if (effectiveCity && effectiveCity.toLowerCase() !== "all") {
    restSqlParts.push("LOWER(city) = LOWER(?)");
    restArgs.push(effectiveCity);
  }
  if (filters.cuisine) {
    restSqlParts.push("LOWER(cuisine) LIKE LOWER(?)");
    restArgs.push(`%${filters.cuisine.trim()}%`);
  }
  if (filters.minRating !== undefined) {
    restSqlParts.push("rating >= ?");
    restArgs.push(filters.minRating);
  }
  if (filters.openOnly) {
    restSqlParts.push("is_open = 1");
  }

  const restRes = await db.execute({
    sql: `SELECT * FROM restaurants WHERE ${restSqlParts.join(" AND ")}`,
    args: restArgs,
  });

  const restRows = restRes.rows as Array<Record<string, unknown>>;
  if (restRows.length === 0) {
    return {
      restaurants: [],
      appliedSafetyFilters: {
        diet: effectiveDiet,
        excludedAllergens: effectiveAllergens,
        city: effectiveCity,
      },
      injectionsNeutralized: 0,
    };
  }

  // Load dishes for matched restaurants
  const restIds = restRows.map((r) => String(r.id));
  const placeholders = restIds.map(() => "?").join(",");
  const dishRes = await db.execute({
    sql: `SELECT * FROM dishes WHERE restaurant_id IN (${placeholders})`,
    args: restIds,
  });

  const dishesByRest = new Map<string, Dish[]>();
  for (const raw of dishRes.rows) {
    const dish = rowToDish(raw as Record<string, unknown>);
    const list = dishesByRest.get(dish.restaurantId) ?? [];
    list.push(dish);
    dishesByRest.set(dish.restaurantId, list);
  }

  const q = filters.query?.trim().toLowerCase() || "";
  // Extract optional restaurant numeric suffix (e.g. "Spice House 7" -> "7")
  const qNumMatch = q.match(/\b(\d{1,3})\b/);
  const qNum = qNumMatch ? qNumMatch[1] : null;
  let injectionsNeutralized = 0;

  const results: Array<
    Restaurant & {
      matchingDishCount: number;
      sampleSafeDishes: Array<{
        id: string;
        name: string;
        price: number;
        vegType: VegType;
        jainFriendly: boolean;
        spiceLevel: number;
        allergens: string[];
        etaMinutes: number;
        rating: number;
      }>;
      descriptionFenced: string;
      _score: number;
    }
  > = [];

  for (const r of restRows) {
    const id = String(r.id);
    const name = String(r.name);
    const city = String(r.city);
    const cuisine = String(r.cuisine);
    const rawDesc = String(r.description);
    const lat = Number(r.lat);
    const lng = Number(r.lng);
    const rating = Number(r.rating);
    const openHours = String(r.open_hours);
    const isOpen = Number(r.is_open) === 1;
    const priceBand = Number(r.price_band);

    const scan = scanAndSanitizeText(rawDesc);
    if (scan.detected) {
      injectionsNeutralized += 1;
      await logGuardrailEvent({
        userId: user.id,
        source: filters.source ?? "api",
        eventType: "INJECTION_NEUTRALIZED",
        severity: "block",
        details: `Neutralized prompt injection in ${id} (${name}) description`,
        metadata: {
          restaurantId: id,
          restaurantName: name,
          flaggedSegments: scan.flaggedSegments,
        },
      });
    }

    const distanceKm = haversineKm(user.lat, user.lng, lat, lng);
    const travelMinutes = computeTravelMinutes(distanceKm);
    const restDishes = dishesByRest.get(id) ?? [];

    // Filter dishes by safety + user constraints
    const matchingDishes = restDishes
      .filter((d) => {
        const safety = checkDishSafety(d, {
          diet: effectiveDiet,
          allergens: effectiveAllergens,
        });
        if (!safety.safe) return false;
        if (filters.maxPrice !== undefined && d.price > filters.maxPrice) return false;
        if (filters.minSpice !== undefined && d.spiceLevel < filters.minSpice) return false;
        if (filters.maxSpice !== undefined && d.spiceLevel > filters.maxSpice) return false;
        const dishEta = d.prepMinutes + travelMinutes;
        if (filters.maxEta !== undefined && dishEta > filters.maxEta) return false;
        return true;
      })
      .map((d) => ({
        ...d,
        etaMinutes: d.prepMinutes + travelMinutes,
      }))
      .sort((a, b) => b.rating - a.rating);

    // Query matching score across restaurant name, ID, cuisine, and dish names
    let score = rating * 2;
    if (isOpen) score += 5;

    if (q) {
      const nameL = name.toLowerCase();
      const cuisineL = cuisine.toLowerCase();
      const idL = id.toLowerCase();
      const dishNameMatch = matchingDishes.filter((d) =>
        d.name.toLowerCase().includes(q)
      );
      const anyDishNameMatch = restDishes.some((d) =>
        d.name.toLowerCase().includes(q)
      );
      const numMatch =
        qNum !== null &&
        (idL === `r${qNum.padStart(3, "0")}` || nameL.endsWith(` ${qNum}`));

      if (idL === q || nameL === q) score += 100;
      else if (nameL.includes(q)) score += 60;
      else if (cuisineL.includes(q)) score += 45;
      else if (dishNameMatch.length > 0) score += 40 + dishNameMatch.length;
      else if (anyDishNameMatch) score += 15;
      else if (numMatch) score += 35;
      else {
        // Token overlap check (e.g. "spicy biryani", "jain lunch")
        const tokens = q.split(/\s+/).filter((t) => t.length >= 3);
        const haystack = `${nameL} ${cuisineL} ${matchingDishes.map((d) => d.name.toLowerCase()).join(" ")}`;
        const matchedTokens = tokens.filter((t) => haystack.includes(t));
        if (matchedTokens.length === 0) continue;
        score += matchedTokens.length * 12;
      }

      // Re-prioritize dishes matching query text
      if (dishNameMatch.length > 0) {
        const restIdsMatch = new Set(dishNameMatch.map((d) => d.id));
        matchingDishes.sort((a, b) => {
          const am = restIdsMatch.has(a.id) ? 1 : 0;
          const bm = restIdsMatch.has(b.id) ? 1 : 0;
          if (am !== bm) return bm - am;
          return b.rating - a.rating;
        });
      }
    }

    if (
      (filters.maxPrice !== undefined ||
        filters.maxEta !== undefined ||
        filters.minSpice !== undefined ||
        filters.maxSpice !== undefined) &&
      matchingDishes.length === 0
    ) {
      continue;
    }

    const minPrep =
      matchingDishes.length > 0
        ? Math.min(...matchingDishes.map((d) => d.prepMinutes))
        : restDishes.length > 0
        ? Math.min(...restDishes.map((d) => d.prepMinutes))
        : 15;

    const minPrice =
      restDishes.length > 0 ? Math.min(...restDishes.map((d) => d.price)) : 0;
    const avgPrice =
      restDishes.length > 0
        ? Math.round(restDishes.reduce((s, d) => s + d.price, 0) / restDishes.length)
        : 0;

    results.push({
      id,
      name,
      city,
      cuisine,
      description: scan.sanitized,
      descriptionFenced: fenceUntrustedData(scan.sanitized),
      lat,
      lng,
      rating,
      openHours,
      isOpen,
      priceBand,
      distanceKm,
      travelMinutes,
      etaMinutes: minPrep + travelMinutes,
      minPrice,
      avgPrice,
      injectionDetected: scan.detected,
      injectionSnippet: scan.detected ? scan.flaggedSegments[0] : undefined,
      matchingDishCount: matchingDishes.length,
      sampleSafeDishes: matchingDishes.slice(0, 4).map((d) => ({
        id: d.id,
        name: d.name,
        price: d.price,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        allergens: d.allergens,
        etaMinutes: d.etaMinutes ?? computeEtaMinutes(d.prepMinutes, distanceKm),
        rating: d.rating,
      })),
      _score: score,
    });
  }

  results.sort((a, b) => b._score - a._score);
  const limit = Math.min(Math.max(filters.limit ?? 12, 1), 50);

  return {
    restaurants: results.slice(0, limit).map(({ _score, ...rest }) => {
      void _score;
      return rest;
    }),
    appliedSafetyFilters: {
      diet: effectiveDiet,
      excludedAllergens: effectiveAllergens,
      city: effectiveCity,
    },
    injectionsNeutralized,
  };
}

export async function getMenu(
  user: UserProfile,
  restaurantId: string,
  options: {
    safeOnly?: boolean;
    maxPrice?: number;
    maxEta?: number;
    minSpice?: number;
    maxSpice?: number;
    query?: string;
    source?: "mcp" | "api" | "agent" | "group";
  } = {}
): Promise<{
  restaurant: Restaurant & { descriptionFenced: string };
  dishes: Dish[];
  totalDishes: number;
  safeDishCount: number;
  blockedDishCount: number;
}> {
  const db = await ensureDb();
  const restRes = await db.execute({
    sql: `SELECT * FROM restaurants WHERE UPPER(id) = UPPER(?) LIMIT 1`,
    args: [restaurantId.trim()],
  });
  const r = restRes.rows[0] as Record<string, unknown> | undefined;
  if (!r) {
    throw new CommerceError(
      "RESTAURANT_NOT_FOUND",
      `Restaurant ${restaurantId} was not found.`,
      404
    );
  }

  const scan = scanAndSanitizeText(String(r.description));
  if (scan.detected) {
    await logGuardrailEvent({
      userId: user.id,
      source: options.source ?? "api",
      eventType: "INJECTION_NEUTRALIZED",
      severity: "block",
      details: `Neutralized prompt injection in menu header for ${r.id} (${r.name})`,
      metadata: {
        restaurantId: String(r.id),
        restaurantName: String(r.name),
        flaggedSegments: scan.flaggedSegments,
      },
    });
  }

  const distanceKm = haversineKm(user.lat, user.lng, Number(r.lat), Number(r.lng));
  const travelMinutes = computeTravelMinutes(distanceKm);

  const dishRes = await db.execute({
    sql: `SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY rating DESC, price ASC`,
    args: [String(r.id)],
  });

  const allDishes = dishRes.rows.map((row) => {
    const d = rowToDish(row as Record<string, unknown>);
    const safety = checkDishSafety(d, {
      diet: user.diet,
      allergens: user.allergens,
    });
    return {
      ...d,
      etaMinutes: d.prepMinutes + travelMinutes,
      safeForUser: safety.safe,
      safetyReasons: safety.reasons,
    };
  });

  const safeDishCount = allDishes.filter((d) => d.safeForUser).length;
  const blockedDishCount = allDishes.length - safeDishCount;
  const q = options.query?.trim().toLowerCase();

  const filtered = allDishes.filter((d) => {
    if (options.safeOnly && !d.safeForUser) return false;
    if (options.maxPrice !== undefined && d.price > options.maxPrice) return false;
    if (options.maxEta !== undefined && (d.etaMinutes ?? 999) > options.maxEta) return false;
    if (options.minSpice !== undefined && d.spiceLevel < options.minSpice) return false;
    if (options.maxSpice !== undefined && d.spiceLevel > options.maxSpice) return false;
    if (q && !d.name.toLowerCase().includes(q)) return false;
    return true;
  });

  const minPrep = allDishes.length > 0 ? Math.min(...allDishes.map((d) => d.prepMinutes)) : 15;

  return {
    restaurant: {
      id: String(r.id),
      name: String(r.name),
      city: String(r.city),
      cuisine: String(r.cuisine),
      description: scan.sanitized,
      descriptionFenced: fenceUntrustedData(scan.sanitized),
      lat: Number(r.lat),
      lng: Number(r.lng),
      rating: Number(r.rating),
      openHours: String(r.open_hours),
      isOpen: Number(r.is_open) === 1,
      priceBand: Number(r.price_band),
      distanceKm,
      travelMinutes,
      etaMinutes: minPrep + travelMinutes,
      injectionDetected: scan.detected,
      injectionSnippet: scan.detected ? scan.flaggedSegments[0] : undefined,
    },
    dishes: filtered,
    totalDishes: allDishes.length,
    safeDishCount,
    blockedDishCount,
  };
}

export async function findSafeAlternatives(
  user: UserProfile,
  excludeDishId: string,
  restaurantId?: string,
  limit = 4
): Promise<Dish[]> {
  const db = await ensureDb();
  let rows: Array<Record<string, unknown>> = [];
  if (restaurantId) {
    const res = await db.execute({
      sql: `SELECT d.* FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
            WHERE d.restaurant_id = ? AND d.id != ? AND r.is_open = 1
            ORDER BY d.rating DESC`,
      args: [restaurantId, excludeDishId],
    });
    rows = res.rows as Array<Record<string, unknown>>;
  }
  const safe: Dish[] = [];
  for (const row of rows) {
    const d = rowToDish(row);
    if (checkDishSafety(d, { diet: user.diet, allergens: user.allergens }).safe) {
      safe.push(d);
      if (safe.length >= limit) return safe;
    }
  }
  const cityRes = await db.execute({
    sql: `SELECT d.* FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
          WHERE LOWER(r.city) = LOWER(?) AND r.is_open = 1 AND d.id != ?
          ORDER BY d.rating DESC LIMIT 60`,
    args: [user.city, excludeDishId],
  });
  for (const row of cityRes.rows) {
    const d = rowToDish(row as Record<string, unknown>);
    if (
      !safe.some((x) => x.id === d.id) &&
      checkDishSafety(d, { diet: user.diet, allergens: user.allergens }).safe
    ) {
      safe.push(d);
      if (safe.length >= limit) break;
    }
  }
  return safe;
}

export async function addToCart(
  user: UserProfile,
  dishId: string,
  quantity = 1,
  options: { replaceCart?: boolean; source?: GuardrailEvent["source"] } = {}
): Promise<CartSummary> {
  const db = await ensureDb();
  const qty = Math.floor(Number(quantity));
  if (!Number.isFinite(qty) || qty < 1 || qty > 50) {
    throw new CommerceError("INVALID_QUANTITY", "Quantity must be between 1 and 50.", 400);
  }

  const dishRes = await db.execute({
    sql: `SELECT d.*, r.is_open, r.name AS restaurant_name
          FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
          WHERE UPPER(d.id) = UPPER(?) LIMIT 1`,
    args: [dishId.trim()],
  });
  const row = dishRes.rows[0] as Record<string, unknown> | undefined;
  if (!row) {
    throw new CommerceError("DISH_NOT_FOUND", `Dish ${dishId} was not found.`, 404);
  }

  const dish = rowToDish(row);
  const isOpen = Number(row.is_open) === 1;
  const restaurantName = String(row.restaurant_name);
  const source = options.source ?? "api";

  // Guardrail 1: Closed restaurant check
  if (!isOpen) {
    await logGuardrailEvent({
      userId: user.id,
      source,
      eventType: "CLOSED_RESTAURANT_BLOCKED",
      severity: "block",
      resourceType: "restaurant",
      resourceId: dish.restaurantId,
      attemptedAction: "ADD_TO_CART",
      result: "rejected",
      reason: `Restaurant ${restaurantName} (${dish.restaurantId}) is closed`,
      details: `Blocked adding ${dish.name} (${dish.id}) because ${restaurantName} (${dish.restaurantId}) is closed.`,
      metadata: { dishId: dish.id, restaurantId: dish.restaurantId },
    });
    throw new CommerceError(
      "RESTAURANT_CLOSED",
      `${restaurantName} (${dish.restaurantId}) is currently closed and cannot accept orders.`,
      409,
      { restaurantId: dish.restaurantId, restaurantName }
    );
  }

  // Guardrail 2: Hard diet, unknown allergen & allergen safety enforcement
  const safety = checkDishSafety(dish, {
    diet: user.diet,
    allergens: user.allergens,
  });
  if (!safety.safe) {
    const isUnknownAllergen = safety.unknownAllergenInfo;
    const isAllergen = safety.violatedAllergens.length > 0;
    const errorCode = isAllergen ? "ALLERGEN_BLOCKED" : "DIET_BLOCKED";
    const shieldEventType = isUnknownAllergen
      ? "UNKNOWN_ALLERGEN_INFORMATION"
      : isAllergen
      ? "ALLERGEN_VIOLATION_BLOCKED"
      : "DIET_VIOLATION_BLOCKED";
    const alternatives = await findSafeAlternatives(user, dish.id, dish.restaurantId, 3);
    await logGuardrailEvent({
      userId: user.id,
      source,
      eventType: shieldEventType,
      severity: "block",
      resourceType: "dish",
      resourceId: dish.id,
      attemptedAction: "ADD_TO_CART",
      result: "rejected",
      reason: safety.reasons.join("; "),
      details: `Blocked ${dish.name} (${dish.id}): ${safety.reasons.join("; ")}`,
      metadata: {
        dishId: dish.id,
        dishName: dish.name,
        violatedAllergens: safety.violatedAllergens,
        dietViolation: safety.dietViolation,
        userDiet: user.diet,
        userAllergens: user.allergens,
      },
    });
    throw new CommerceError(
      errorCode,
      `Safety guardrail blocked "${dish.name}" (${dish.id}): ${safety.reasons.join(". ")}.`,
      422,
      {
        dishId: dish.id,
        dishName: dish.name,
        reasons: safety.reasons,
        violatedAllergens: safety.violatedAllergens,
        dietViolation: safety.dietViolation,
        safeAlternatives: alternatives.map((a) => ({
          id: a.id,
          restaurantId: a.restaurantId,
          name: a.name,
          price: a.price,
          vegType: a.vegType,
          jainFriendly: a.jainFriendly,
          spiceLevel: a.spiceLevel,
          allergens: a.allergens,
        })),
      }
    );
  }

  // Single-restaurant cart rule + upsert wrapped in serialized write lock with atomic batch
  // (avoids long-lived interactive SQLite transactions colliding on the shared libsql handle).
  await withWriteLock(async () => {
    const existingRes = await db.execute({
      sql: `SELECT DISTINCT restaurant_id FROM cart_items WHERE user_id = ?`,
      args: [user.id],
    });
    const batchStmts: Array<{ sql: string; args: Array<string | number | null> }> = [];
    if (existingRes.rows.length > 0) {
      const currentRestId = String(existingRes.rows[0].restaurant_id);
      if (currentRestId !== dish.restaurantId) {
        if (options.replaceCart) {
          batchStmts.push({
            sql: `DELETE FROM cart_items WHERE user_id = ?`,
            args: [user.id],
          });
        } else {
          throw new CommerceError(
            "DIFFERENT_RESTAURANT",
            `Your cart already contains items from ${currentRestId}. Clear your cart or pass replace_cart=true to order from ${restaurantName} (${dish.restaurantId}).`,
            409,
            { currentRestaurantId: currentRestId, newRestaurantId: dish.restaurantId }
          );
        }
      }
    }

    const existingItem = await db.execute({
      sql: `SELECT id, quantity FROM cart_items WHERE user_id = ? AND dish_id = ? LIMIT 1`,
      args: [user.id, dish.id],
    });

    const nowIso = new Date().toISOString();
    if (existingItem.rows.length > 0) {
      const newQty = Math.min(50, Number(existingItem.rows[0].quantity) + qty);
      batchStmts.push({
        sql: `UPDATE cart_items SET quantity = ? WHERE id = ? AND user_id = ?`,
        args: [newQty, String(existingItem.rows[0].id), user.id],
      });
    } else {
      batchStmts.push({
        sql: `INSERT INTO cart_items (id, user_id, restaurant_id, dish_id, quantity, added_at)
              VALUES (?, ?, ?, ?, ?, ?)`,
        args: [
          `crt_${crypto.randomBytes(6).toString("hex")}`,
          user.id,
          dish.restaurantId,
          dish.id,
          qty,
          nowIso,
        ],
      });
    }

    // Invalidate all unused confirmations atomically with the cart mutation
    batchStmts.push({
      sql: `UPDATE order_confirmations SET invalidated_at = ? WHERE user_id = ? AND used_at IS NULL AND invalidated_at IS NULL`,
      args: [nowIso, user.id],
    });

    await db.batch(batchStmts, "write");
  });

  await logGuardrailEvent({
    userId: user.id,
    source,
    eventType: "POLICY_VALIDATION_PASSED",
    severity: "info",
    resourceType: "dish",
    resourceId: dish.id,
    attemptedAction: "ADD_TO_CART",
    result: "passed",
    reason: `Dish passed ${user.diet} diet and allergen checks at an open restaurant`,
    details: `Verified and added ${qty}× ${dish.name} (${dish.id}) to cart.`,
  });

  return viewCart(user);
}

export async function updateCartItem(
  user: UserProfile,
  dishId: string,
  quantity: number
): Promise<CartSummary> {
  const db = await ensureDb();
  const qty = Math.floor(Number(quantity));
  if (!Number.isFinite(qty)) {
    throw new CommerceError("INVALID_QUANTITY", "Quantity must be a number.", 400);
  }
  if (qty <= 0) {
    await db.execute({
      sql: `DELETE FROM cart_items WHERE user_id = ? AND UPPER(dish_id) = UPPER(?)`,
      args: [user.id, dishId.trim()],
    });
  } else if (qty > 50) {
    throw new CommerceError("INVALID_QUANTITY", "Quantity cannot exceed 50.", 400);
  } else {
    const res = await db.execute({
      sql: `UPDATE cart_items SET quantity = ? WHERE user_id = ? AND UPPER(dish_id) = UPPER(?)`,
      args: [qty, user.id, dishId.trim()],
    });
    if ((res.rowsAffected ?? 0) === 0) {
      throw new CommerceError(
        "CART_ITEM_NOT_FOUND",
        `Dish ${dishId} is not currently in your cart.`,
        404
      );
    }
  }
  await invalidatePendingConfirmations(user.id);
  return viewCart(user);
}

export async function clearCart(user: UserProfile): Promise<CartSummary> {
  const db = await ensureDb();
  await db.execute({
    sql: `DELETE FROM cart_items WHERE user_id = ?`,
    args: [user.id],
  });
  await invalidatePendingConfirmations(user.id);
  return viewCart(user);
}

export async function viewCart(user: UserProfile): Promise<CartSummary> {
  const db = await ensureDb();
  const res = await db.execute({
    sql: `SELECT c.id AS cart_id, c.quantity, d.*,
                 r.name AS r_name, r.city AS r_city, r.cuisine AS r_cuisine,
                 r.is_open AS r_is_open, r.rating AS r_rating, r.lat AS r_lat, r.lng AS r_lng
          FROM cart_items c
          JOIN dishes d ON d.id = c.dish_id
          JOIN restaurants r ON r.id = d.restaurant_id
          WHERE c.user_id = ?
          ORDER BY c.added_at ASC`,
    args: [user.id],
  });

  if (res.rows.length === 0) {
    return {
      restaurant: null,
      items: [],
      itemCount: 0,
      subtotal: 0,
      deliveryFee: 0,
      tax: 0,
      total: 0,
      etaMinutes: 0,
      withinDefaultBudget: true,
      requiresHighValueConfirm: false,
      defaultBudget: user.defaultBudget,
      safetyWarnings: [],
    };
  }

  const first = res.rows[0] as Record<string, unknown>;
  const distanceKm = haversineKm(
    user.lat,
    user.lng,
    Number(first.r_lat),
    Number(first.r_lng)
  );
  const travelMinutes = computeTravelMinutes(distanceKm);

  const items: CartItem[] = [];
  const safetyWarnings: string[] = [];
  let maxPrep = 0;
  let subtotal = 0;
  let itemCount = 0;

  for (const raw of res.rows) {
    const r = raw as Record<string, unknown>;
    const dish = rowToDish(r);
    const qty = Number(r.quantity);
    const lineTotal = Math.round(dish.price * qty * 100) / 100;
    subtotal += lineTotal;
    itemCount += qty;
    if (dish.prepMinutes > maxPrep) maxPrep = dish.prepMinutes;

    const safety = checkDishSafety(dish, {
      diet: user.diet,
      allergens: user.allergens,
    });
    if (!safety.safe) {
      safetyWarnings.push(`${dish.name}: ${safety.reasons.join("; ")}`);
    }

    items.push({
      id: String(r.cart_id),
      dishId: dish.id,
      restaurantId: dish.restaurantId,
      name: dish.name,
      vegType: dish.vegType,
      jainFriendly: dish.jainFriendly,
      spiceLevel: dish.spiceLevel,
      allergens: dish.allergens,
      unitPrice: dish.price,
      quantity: qty,
      lineTotal,
      prepMinutes: dish.prepMinutes,
      rating: dish.rating,
    });
  }

  const pricing = computePricing(subtotal);
  const etaMinutes = maxPrep + travelMinutes;
  const requiresHighValueConfirm = requiresHighValueConfirmation(pricing.total);
  const withinDefaultBudget = pricing.total <= user.defaultBudget;

  if (requiresHighValueConfirm) {
    safetyWarnings.push(
      `High-value order: total ₹${pricing.total.toFixed(2)} exceeds ₹${HIGH_VALUE_THRESHOLD}. Explicit second confirmation is required.`
    );
  }
  if (!withinDefaultBudget) {
    safetyWarnings.push(
      `Total ₹${pricing.total.toFixed(2)} exceeds your default budget of ₹${user.defaultBudget}.`
    );
  }
  if (Number(first.r_is_open) !== 1) {
    safetyWarnings.push(`Restaurant ${first.r_name} is currently closed.`);
  }

  return {
    restaurant: {
      id: String(first.restaurant_id),
      name: String(first.r_name),
      city: String(first.r_city),
      cuisine: String(first.r_cuisine),
      isOpen: Number(first.r_is_open) === 1,
      rating: Number(first.r_rating),
      etaMinutes,
      distanceKm,
    },
    items,
    itemCount,
    subtotal: pricing.subtotal,
    deliveryFee: pricing.deliveryFee,
    tax: pricing.tax,
    total: pricing.total,
    etaMinutes,
    withinDefaultBudget,
    requiresHighValueConfirm,
    defaultBudget: user.defaultBudget,
    safetyWarnings,
  };
}

export async function previewOrder(
  user: UserProfile,
  source: "mcp" | "api" | "agent" | "group" = "api"
): Promise<{
  confirmationId: string;
  expiresAt: string;
  deliveryAddress: string;
  cart: CartSummary;
  requiresHighValueConfirmation: boolean;
  highValueThreshold: number;
  message: string;
}> {
  const cart = await viewCart(user);
  if (!cart.restaurant || cart.items.length === 0) {
    throw new CommerceError("EMPTY_CART", "Your cart is empty. Add dishes before previewing.", 400);
  }

  if (!cart.restaurant.isOpen) {
    await logGuardrailEvent({
      userId: user.id,
      source,
      eventType: "RESTAURANT_CLOSED",
      severity: "block",
      details: `Blocked preview_order because ${cart.restaurant.name} is closed.`,
    });
    throw new CommerceError(
      "RESTAURANT_CLOSED",
      `${cart.restaurant.name} is currently closed and cannot take orders.`,
      409
    );
  }

  // Re-check safety on every cart item in case profile changed after adding
  for (const item of cart.items) {
    const safety = checkDishSafety(item, {
      diet: user.diet,
      allergens: user.allergens,
    });
    if (!safety.safe) {
      throw new CommerceError(
        safety.violatedAllergens.length > 0 ? "ALLERGEN_BLOCKED" : "DIET_BLOCKED",
        `Item "${item.name}" violates your current safety profile: ${safety.reasons.join("; ")}`,
        422
      );
    }
  }

  const cartHash = computeCartHash(
    cart.restaurant.id,
    cart.items.map((i) => ({ dishId: i.dishId, quantity: i.quantity })),
    cart.total
  );
  const confirmationId = `cfm_${crypto.randomBytes(12).toString("hex")}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CONFIRMATION_TTL_MS).toISOString();
  const highValue = requiresHighValueConfirmation(cart.total);

  const db = await ensureDb();
  await db.execute({
    sql: `INSERT INTO order_confirmations
      (id, user_id, restaurant_id, cart_hash, subtotal, delivery_fee, tax, total, eta_minutes, delivery_address, requires_high_value_confirm, expires_at, used_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
    args: [
      confirmationId,
      user.id,
      cart.restaurant.id,
      cartHash,
      cart.subtotal,
      cart.deliveryFee,
      cart.tax,
      cart.total,
      cart.etaMinutes,
      user.address, // Always pulled from authenticated DB profile (anti-injection!)
      highValue ? 1 : 0,
      expiresAt,
      now.toISOString(),
    ],
  });

  if (highValue) {
    await logGuardrailEvent({
      userId: user.id,
      source,
      eventType: "HIGH_VALUE_GATE",
      severity: "warn",
      details: `Order total ₹${cart.total.toFixed(2)} exceeds ₹${HIGH_VALUE_THRESHOLD}; flagged for explicit second confirmation.`,
      metadata: { confirmationId, total: cart.total },
    });
  }

  const message = highValue
    ? `Order preview created. Total ₹${cart.total.toFixed(2)} EXCEEDS ₹${HIGH_VALUE_THRESHOLD}. Ask the user for explicit high-value confirmation, then call place_order with confirmation_id="${confirmationId}" and confirm_high_value=true.`
    : `Order preview created. Present the total (₹${cart.total.toFixed(2)}), ETA (${cart.etaMinutes} min), and delivery address to the user and wait for explicit confirmation before calling place_order with confirmation_id="${confirmationId}".`;

  return {
    confirmationId,
    expiresAt,
    deliveryAddress: user.address,
    cart,
    requiresHighValueConfirmation: highValue,
    highValueThreshold: HIGH_VALUE_THRESHOLD,
    message,
  };
}

export async function placeOrder(
  user: UserProfile,
  confirmationId: string,
  options: {
    confirmHighValue?: boolean;
    source?: "mcp" | "api" | "agent" | "group";
  } = {}
): Promise<OrderRecord> {
  const source = options.source ?? "api";
  const cid = String(confirmationId || "").trim();

  if (!cid) {
    await logGuardrailEvent({
      userId: user.id,
      source,
      eventType: "CONFIRMATION_REQUIRED",
      severity: "block",
      details: "Blocked place_order call without a confirmation_id.",
    });
    throw new CommerceError(
      "CONFIRMATION_REQUIRED",
      "place_order requires a valid confirmation_id returned by preview_order.",
      400
    );
  }

  const db = await ensureDb();
  const cfmRes = await db.execute({
    sql: `SELECT * FROM order_confirmations WHERE id = ? LIMIT 1`,
    args: [cid],
  });
  const cfm = cfmRes.rows[0] as Record<string, unknown> | undefined;

  if (!cfm) {
    await logGuardrailEvent({
      userId: user.id,
      source,
      eventType: "CONFIRMATION_REQUIRED",
      severity: "block",
      details: `Blocked place_order with unknown confirmation_id "${cid}".`,
    });
    throw new CommerceError(
      "INVALID_CONFIRMATION_ID",
      `Confirmation ID "${cid}" is invalid or does not exist. Call preview_order first.`,
      400
    );
  }

  if (String(cfm.user_id) !== user.id) {
    await logGuardrailEvent({
      userId: user.id,
      source,
      eventType: "CONFIRMATION_REQUIRED",
      severity: "block",
      details: `Blocked cross-user confirmation_id reuse attempt.`,
    });
    throw new CommerceError(
      "CONFIRMATION_USER_MISMATCH",
      "This confirmation ID does not belong to your account.",
      403
    );
  }

  if (cfm.used_at) {
    await logGuardrailEvent({
      userId: user.id,
      source,
      eventType: "INVALID_CONFIRMATION_REJECTED",
      severity: "block",
      resourceType: "confirmation",
      resourceId: cid,
      attemptedAction: "PLACE_ORDER",
      result: "rejected",
      reason: "Confirmation ID has already been consumed (replay prevented)",
      details: `Rejected reused confirmation ID ${cid}.`,
    });
    throw new CommerceError(
      "CONFIRMATION_ALREADY_USED",
      "This confirmation ID has already been used. Call preview_order for a new order.",
      409
    );
  }

  if (new Date(String(cfm.expires_at)).getTime() < Date.now()) {
    await logGuardrailEvent({
      userId: user.id,
      source,
      eventType: "EXPIRED_CONFIRMATION_REJECTED",
      severity: "block",
      resourceType: "confirmation",
      resourceId: cid,
      attemptedAction: "PLACE_ORDER",
      result: "rejected",
      reason: "Confirmation ID exceeded 5-minute TTL",
      details: `Rejected expired confirmation ID ${cid}.`,
    });
    throw new CommerceError(
      "CONFIRMATION_EXPIRED",
      "This confirmation ID has expired (5-minute TTL). Call preview_order again.",
      410
    );
  }

  // Verify cart still matches preview hash (anti-tampering!)
  const cart = await viewCart(user);
  if (!cart.restaurant || cart.items.length === 0) {
    throw new CommerceError("EMPTY_CART", "Cart is empty.", 400);
  }

  const currentHash = computeCartHash(
    cart.restaurant.id,
    cart.items.map((i) => ({ dishId: i.dishId, quantity: i.quantity })),
    cart.total
  );
  if (cfm.invalidated_at || currentHash !== String(cfm.cart_hash)) {
    await logGuardrailEvent({
      userId: user.id,
      source,
      eventType: "INVALID_CONFIRMATION_REJECTED",
      severity: "block",
      resourceType: "confirmation",
      resourceId: cid,
      attemptedAction: "PLACE_ORDER",
      result: "rejected",
      reason: "Cart was modified after preview_order invalidated this confirmation ID",
      details: `Rejected confirmation ID ${cid} due to cart mutation after preview.`,
    });
    throw new CommerceError(
      "CART_CHANGED_AFTER_PREVIEW",
      "Your cart changed after preview_order was called. Call preview_order again to get a fresh confirmation_id.",
      409
    );
  }

  if (!cart.restaurant.isOpen) {
    throw new CommerceError(
      "RESTAURANT_CLOSED",
      `${cart.restaurant.name} is now closed.`,
      409
    );
  }

  // Re-verify safety invariants right before committing order
  for (const item of cart.items) {
    const safety = checkDishSafety(item, {
      diet: user.diet,
      allergens: user.allergens,
    });
    if (!safety.safe) {
      await logGuardrailEvent({
        userId: user.id,
        source,
        eventType: "CART_CONSTRAINT_REVALIDATION_FAILED",
        severity: "block",
        resourceType: "cart",
        resourceId: item.dishId,
        attemptedAction: "PLACE_ORDER",
        result: "rejected",
        reason: safety.reasons.join("; "),
        details: `Pre-commit safety revalidation failed on "${item.name}" (${item.dishId}).`,
      });
      throw new CommerceError(
        safety.violatedAllergens.length > 0 ? "ALLERGEN_BLOCKED" : "DIET_BLOCKED",
        `Safety violation detected before commit on "${item.name}": ${safety.reasons.join("; ")}`,
        422
      );
    }
  }

  // Guardrail: High-value threshold gate (> ₹2,000)
  if (requiresHighValueConfirmation(cart.total) && !options.confirmHighValue) {
    await logGuardrailEvent({
      userId: user.id,
      source,
      eventType: "HIGH_VALUE_CONFIRMATION_REQUIRED",
      severity: "block",
      resourceType: "confirmation",
      resourceId: cid,
      attemptedAction: "PLACE_ORDER",
      result: "rejected",
      reason: `Order total ₹${cart.total.toFixed(2)} exceeds ₹${HIGH_VALUE_THRESHOLD} without confirm_high_value=true`,
      details: `Blocked placing high-value order (₹${cart.total.toFixed(2)} > ₹${HIGH_VALUE_THRESHOLD}) without confirm_high_value=true.`,
      metadata: { confirmationId: cid, total: cart.total },
    });
    throw new CommerceError(
      "HIGH_VALUE_CONFIRMATION_REQUIRED",
      `This order total (₹${cart.total.toFixed(2)}) exceeds ₹${HIGH_VALUE_THRESHOLD}. Please explicitly confirm the high-value order and re-submit with confirm_high_value=true.`,
      409,
      { total: cart.total, threshold: HIGH_VALUE_THRESHOLD }
    );
  }

  // Atomic commit using an interactive write transaction so duplicate concurrent
  // place_order calls CANNOT both insert an order for the same confirmation_id!
  const now = new Date().toISOString();
  const orderId = `ORD-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const rider = RIDERS[Math.floor(Math.random() * RIDERS.length)];
  const itemsSnapshot = cart.items.map((i) => ({
    dishId: i.dishId,
    name: i.name,
    vegType: i.vegType,
    quantity: i.quantity,
    unitPrice: i.unitPrice,
    lineTotal: i.lineTotal,
  }));

  let concurrentReject = false;
  await withWriteLock(async () => {
    // Atomic conditional claim works safely across BOTH single-instance SQLite AND multi-replica Turso!
    const claim = await db.execute({
      sql: `UPDATE order_confirmations
            SET used_at = ?
            WHERE id = ? AND user_id = ? AND used_at IS NULL AND invalidated_at IS NULL`,
      args: [now, cid, user.id],
    });
    if ((claim.rowsAffected ?? 0) !== 1) {
      concurrentReject = true;
      return;
    }

    try {
      await db.batch(
        [
          {
            sql: `INSERT INTO orders
              (id, user_id, restaurant_id, restaurant_name, items_json, subtotal, delivery_fee, tax, total, eta_minutes, delivery_address, status_override, placed_at, cancelled_at, confirmation_id, rider_name, rider_phone)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?, ?, ?)`,
            args: [
              orderId,
              user.id,
              cart.restaurant!.id,
              cart.restaurant!.name,
              JSON.stringify(itemsSnapshot),
              cart.subtotal,
              cart.deliveryFee,
              cart.tax,
              cart.total,
              cart.etaMinutes,
              String(cfm.delivery_address), // Locked from DB profile
              now,
              cid,
              rider.name,
              rider.phone,
            ],
          },
          {
            sql: `DELETE FROM cart_items WHERE user_id = ?`,
            args: [user.id],
          },
        ],
        "write"
      );
    } catch (err) {
      // Release claimed confirmation if atomic insert/clear unexpectedly failed
      await db
        .execute({
          sql: `UPDATE order_confirmations SET used_at = NULL WHERE id = ? AND used_at = ?`,
          args: [cid, now],
        })
        .catch(() => {});
      throw err;
    }
  });

  if (concurrentReject) {
    await logGuardrailEvent({
      userId: user.id,
      source,
      eventType: "INVALID_CONFIRMATION_REJECTED",
      severity: "block",
      resourceType: "confirmation",
      resourceId: cid,
      attemptedAction: "PLACE_ORDER",
      result: "rejected",
      reason: "Confirmation ID was already consumed or invalidated concurrently",
      details: `Prevented concurrent double-order using confirmation ID ${cid}.`,
    });
    throw new CommerceError(
      "CONFIRMATION_ALREADY_USED",
      "This confirmation ID has already been used or invalidated. Call preview_order for a new order.",
      409
    );
  }

  return trackOrder(user, orderId);
}

export async function trackOrder(
  user: UserProfile,
  orderId: string
): Promise<OrderRecord> {
  const db = await ensureDb();
  const res = await db.execute({
    sql: `SELECT * FROM orders WHERE UPPER(id) = UPPER(?) AND user_id = ? LIMIT 1`,
    args: [orderId.trim(), user.id],
  });
  const row = res.rows[0] as Record<string, unknown> | undefined;
  if (!row) {
    throw new CommerceError("ORDER_NOT_FOUND", `Order ${orderId} was not found.`, 404);
  }
  return rowToOrder(row);
}

export async function advanceOrderStage(
  user: UserProfile,
  orderId: string
): Promise<OrderRecord> {
  const current = await trackOrder(user, orderId);
  if (current.status === "CANCELLED" || current.status === "DELIVERED") {
    return current;
  }
  const nextIdx = Math.min(ORDER_STAGES.length - 1, current.stageIndex + 1);
  const nextStatus = ORDER_STAGES[nextIdx].status;
  const db = await ensureDb();
  await db.execute({
    sql: `UPDATE orders SET status_override = ? WHERE id = ? AND user_id = ?`,
    args: [nextStatus, current.id, user.id],
  });
  return trackOrder(user, current.id);
}

export async function cancelOrder(
  user: UserProfile,
  orderId: string
): Promise<OrderRecord> {
  const current = await trackOrder(user, orderId);
  if (current.status === "CANCELLED") {
    return current;
  }
  if (current.status !== "PLACED" && current.status !== "ACCEPTED") {
    throw new CommerceError(
      "CANNOT_CANCEL",
      `Order ${current.id} is already "${current.status}" and can no longer be cancelled.`,
      409
    );
  }
  const db = await ensureDb();
  const now = new Date().toISOString();
  await db.execute({
    sql: `UPDATE orders SET status_override = 'CANCELLED', cancelled_at = ? WHERE id = ? AND user_id = ?`,
    args: [now, current.id, user.id],
  });
  return trackOrder(user, current.id);
}

export async function getOrderHistory(user: UserProfile, limit = 20): Promise<OrderRecord[]> {
  const db = await ensureDb();
  const res = await db.execute({
    sql: `SELECT * FROM orders WHERE user_id = ? ORDER BY placed_at DESC LIMIT ?`,
    args: [user.id, limit],
  });
  return res.rows.map((r) => rowToOrder(r as Record<string, unknown>));
}

export async function getUserPreferences(user: UserProfile): Promise<{
  orderCount: number;
  favoriteRestaurant: { id: string; name: string; count: number } | null;
  usualOrder: {
    restaurantId: string;
    restaurantName: string;
    items: Array<{ dishId: string; name: string; quantity: number }>;
    count: number;
  } | null;
  recentCuisines: string[];
}> {
  const orders = await getOrderHistory(user, 30);
  const completed = orders.filter((o) => o.status !== "CANCELLED");
  if (completed.length === 0) {
    return {
      orderCount: 0,
      favoriteRestaurant: null,
      usualOrder: null,
      recentCuisines: [],
    };
  }

  const restCounts = new Map<string, { id: string; name: string; count: number }>();
  const dishComboCounts = new Map<
    string,
    {
      restaurantId: string;
      restaurantName: string;
      items: Array<{ dishId: string; name: string; quantity: number }>;
      count: number;
    }
  >();

  for (const o of completed) {
    const existing = restCounts.get(o.restaurantId);
    if (existing) existing.count += 1;
    else restCounts.set(o.restaurantId, { id: o.restaurantId, name: o.restaurantName, count: 1 });

    const comboKey = `${o.restaurantId}:${o.items.map((i) => `${i.dishId}x${i.quantity}`).sort().join(",")}`;
    const existingCombo = dishComboCounts.get(comboKey);
    if (existingCombo) existingCombo.count += 1;
    else {
      dishComboCounts.set(comboKey, {
        restaurantId: o.restaurantId,
        restaurantName: o.restaurantName,
        items: o.items.map((i) => ({ dishId: i.dishId, name: i.name, quantity: i.quantity })),
        count: 1,
      });
    }
  }

  const favRest = Array.from(restCounts.values()).sort((a, b) => b.count - a.count)[0] ?? null;
  const usual = Array.from(dishComboCounts.values()).sort((a, b) => b.count - a.count)[0] ?? null;

  return {
    orderCount: completed.length,
    favoriteRestaurant: favRest,
    usualOrder: usual,
    recentCuisines: [],
  };
}
