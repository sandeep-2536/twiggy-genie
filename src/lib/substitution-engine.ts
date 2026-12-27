import crypto from "node:crypto";
import { ensureDb } from "@/db/client";
import { normalizeAllergens } from "@/lib/auth";
import {
  addToCart,
  CommerceError,
  invalidatePendingConfirmations,
  updateCartItem,
  viewCart,
} from "@/lib/commerce";
import { computeTravelMinutes, haversineKm } from "@/lib/geo";
import { checkDishSafety, logGuardrailEvent } from "@/lib/guardrails";
import {
  SUBSTITUTION_TTL_MS,
  type CartSummary,
  type SubstitutionAttribute,
  type SubstitutionCandidate,
  type SubstitutionPlan,
  type SubstitutionTrigger,
  type UserProfile,
  type VegType,
} from "@/lib/types";

function clamp100(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Substitution similarity scoring weights:
 *   - Requested attribute match: 30%
 *   - Spice similarity:          20%
 *   - Price similarity:          20%
 *   - Cuisine similarity:        15%
 *   - Delivery suitability:      15%
 * Diet, allergen (incl. unknown metadata), availability & budget are HARD constraints.
 */
export const SUBSTITUTION_WEIGHTS = {
  attributeMatch: 0.3,
  spiceSimilarity: 0.2,
  priceSimilarity: 0.2,
  cuisineSimilarity: 0.15,
  deliverySuitability: 0.15,
};

function rowToPlan(row: Record<string, unknown>): SubstitutionPlan {
  const expired = new Date(String(row.expires_at)).getTime() < Date.now();
  const rawStatus = String(row.status) as SubstitutionPlan["status"];
  return {
    id: String(row.id),
    trigger: String(row.trigger) as SubstitutionTrigger,
    requestedAttribute: String(row.requested_attribute) as SubstitutionAttribute,
    originalItem: JSON.parse(String(row.original_item_json)),
    candidates: JSON.parse(String(row.candidates_json)),
    status: rawStatus === "PENDING" && expired ? "EXPIRED" : rawStatus,
    requiresApproval: true,
    expiresAt: String(row.expires_at),
    summary: String(row.summary),
  };
}

export async function createSubstitutionPlan(
  user: UserProfile,
  input: {
    dishId: string;
    trigger?: SubstitutionTrigger;
    requestedAttribute?: SubstitutionAttribute;
    maxPrice?: number;
    maxEta?: number;
    sameRestaurantOnly?: boolean;
    limit?: number;
  }
): Promise<SubstitutionPlan> {
  const db = await ensureDb();
  const correlationId = `sub_${crypto.randomBytes(4).toString("hex")}`;
  const trigger: SubstitutionTrigger = input.trigger ?? "USER_REQUEST";
  const attr: SubstitutionAttribute = input.requestedAttribute ?? "similar";
  const userAllergens = normalizeAllergens(user.allergens);

  // Load original dish + restaurant + current cart quantity (preserve original quantity!)
  const origRes = await db.execute({
    sql: `SELECT d.*, r.name AS r_name, r.cuisine AS r_cuisine, r.lat AS r_lat, r.lng AS r_lng, r.is_open AS r_is_open
          FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
          WHERE UPPER(d.id) = UPPER(?) LIMIT 1`,
    args: [input.dishId.trim()],
  });
  const orig = origRes.rows[0] as Record<string, unknown> | undefined;
  if (!orig) {
    throw new CommerceError("DISH_NOT_FOUND", `Original dish ${input.dishId} not found.`, 404);
  }

  const cartItemRes = await db.execute({
    sql: `SELECT quantity FROM cart_items WHERE user_id = ? AND UPPER(dish_id) = UPPER(?) LIMIT 1`,
    args: [user.id, String(orig.id)],
  });
  const quantity = cartItemRes.rows.length > 0 ? Number(cartItemRes.rows[0].quantity) : 1;

  const origDist = haversineKm(user.lat, user.lng, Number(orig.r_lat), Number(orig.r_lng));
  const origEta = Number(orig.prep_minutes) + computeTravelMinutes(origDist);
  const origPrice = Number(orig.price);
  const origSpice = Number(orig.spice_level);
  const origCuisine = String(orig.r_cuisine);
  const origRestId = String(orig.restaurant_id);
  const origAllergens = (() => {
    try {
      return normalizeAllergens(JSON.parse(String(orig.allergens_json || "[]")));
    } catch {
      return [];
    }
  })();

  // Retrieve candidate pool: prefer same restaurant first (if open), then same city open restaurants
  const origIsOpen = Number(orig.r_is_open) === 1;
  const sameRestOnly = input.sameRestaurantOnly ?? false;
  const restSql = sameRestOnly
    ? `SELECT * FROM restaurants WHERE id = ? AND is_open = 1`
    : `SELECT * FROM restaurants WHERE LOWER(city) = LOWER(?) AND is_open = 1`;
  const restRes = await db.execute({
    sql: restSql,
    args: [sameRestOnly ? origRestId : user.city],
  });

  if (restRes.rows.length === 0) {
    throw new CommerceError(
      "NO_ALTERNATIVES",
      sameRestOnly && !origIsOpen
        ? `${orig.r_name} is closed. Try searching alternatives across ${user.city}.`
        : "No open restaurants available for substitutions right now.",
      404
    );
  }

  const restMap = new Map<string, Record<string, unknown>>();
  for (const r of restRes.rows as Array<Record<string, unknown>>) {
    restMap.set(String(r.id), r);
  }
  const restIds = Array.from(restMap.keys());
  const placeholders = restIds.map(() => "?").join(",");
  const dishRes = await db.execute({
    sql: `SELECT * FROM dishes WHERE restaurant_id IN (${placeholders}) AND UPPER(id) != UPPER(?)`,
    args: [...restIds, String(orig.id)],
  });

  const maxAllowedPrice = input.maxPrice ?? Math.max(origPrice * 1.15, user.defaultBudget);
  const candidates: SubstitutionCandidate[] = [];

  for (const row of dishRes.rows as Array<Record<string, unknown>>) {
    const rest = restMap.get(String(row.restaurant_id));
    if (!rest) continue;

    let parsedAllergens: string[] | null = null;
    let allergenMetadataKnown = false;
    try {
      const raw = JSON.parse(String(row.allergens_json ?? "null"));
      if (Array.isArray(raw)) {
        parsedAllergens = normalizeAllergens(raw);
        allergenMetadataKnown = true;
      }
    } catch {
      allergenMetadataKnown = false;
    }

    const candName = String(row.name);
    const candVegType = String(row.veg_type) as VegType;
    const candJain = Number(row.jain_friendly) === 1;
    const candPrice = Number(row.price);
    const candSpice = Number(row.spice_level);
    const candPrep = Number(row.prep_minutes);
    const candRating = Number(row.rating);

    // HARD constraints: diet, allergen, unknown allergen metadata, availability, explicit budget
    const safety = checkDishSafety(
      {
        name: candName,
        vegType: candVegType,
        jainFriendly: candJain,
        allergens: parsedAllergens,
        allergenMetadataKnown,
      },
      { diet: user.diet, allergens: userAllergens }
    );
    if (!safety.safe) continue;
    if (candPrice > maxAllowedPrice) continue;
    if (attr === "jain" && !candJain) continue;
    if (attr === "cheaper" && candPrice >= origPrice) continue;
    if (attr === "less_spicy" && candSpice >= origSpice && origSpice > 0) continue;
    if (attr === "spicier" && candSpice <= origSpice && origSpice < 5) continue;

    const candDist = haversineKm(user.lat, user.lng, Number(rest.lat), Number(rest.lng));
    const candEta = candPrep + computeTravelMinutes(candDist);
    if (input.maxEta !== undefined && candEta > input.maxEta) continue;
    if (attr === "faster" && candEta >= origEta) continue;

    // Similarity scoring components (0..100)
    const priceDiff = round2(candPrice - origPrice);
    const spiceDiff = candSpice - origSpice;
    const etaDiff = candEta - origEta;
    const candCuisine = String(rest.cuisine);
    const sameRest = String(row.restaurant_id) === origRestId;

    // 1. Requested attribute match (30%)
    let attrMatch = 70;
    if (attr === "cheaper") {
      attrMatch = 65 + Math.min(35, ((origPrice - candPrice) / Math.max(1, origPrice)) * 100);
    } else if (attr === "less_spicy") {
      attrMatch = 65 + Math.min(35, (origSpice - candSpice) * 18);
    } else if (attr === "spicier") {
      attrMatch = 65 + Math.min(35, (candSpice - origSpice) * 18);
    } else if (attr === "faster") {
      attrMatch = 65 + Math.min(35, (origEta - candEta) * 3);
    } else if (attr === "higher_rated") {
      attrMatch = ((candRating - 2.5) / 2.5) * 100;
    } else if (attr === "jain") {
      attrMatch = candJain ? 100 : 0;
    } else if (attr === "allergen_safe") {
      attrMatch = 95;
    } else {
      // "similar": share name tokens or restaurant
      const origTokens = String(orig.name).toLowerCase().split(/\s+/).filter((t) => t.length >= 3);
      const matchCnt = origTokens.filter((t) => candName.toLowerCase().includes(t)).length;
      attrMatch = 55 + (origTokens.length ? (matchCnt / origTokens.length) * 35 : 0) + (sameRest ? 10 : 0);
    }

    // 2. Spice similarity (20%)
    const spiceSimilarity =
      attr === "less_spicy" || attr === "spicier"
        ? 100 - Math.abs(Math.abs(spiceDiff) - 1.5) * 20
        : 100 - Math.abs(spiceDiff) * 20;

    // 3. Price similarity (20%)
    const priceGapRatio = Math.abs(priceDiff) / Math.max(1, origPrice);
    const priceSimilarity = (1 - Math.min(1, priceGapRatio)) * 100;

    // 4. Cuisine similarity (15%)
    const cuisineSimilarity = sameRest
      ? 100
      : candCuisine.toLowerCase() === origCuisine.toLowerCase()
      ? 85
      : 45;

    // 5. Delivery suitability (15%)
    const deliverySuitability =
      candEta <= origEta
        ? Math.min(100, 80 + (origEta - candEta) * 2)
        : Math.max(20, 80 - (candEta - origEta) * 4);

    const factors = {
      attributeMatch: clamp100(attrMatch),
      spiceSimilarity: clamp100(spiceSimilarity),
      priceSimilarity: clamp100(priceSimilarity),
      cuisineSimilarity: clamp100(cuisineSimilarity),
      deliverySuitability: clamp100(deliverySuitability),
    };

    const similarityScore = round2(
      SUBSTITUTION_WEIGHTS.attributeMatch * factors.attributeMatch +
        SUBSTITUTION_WEIGHTS.spiceSimilarity * factors.spiceSimilarity +
        SUBSTITUTION_WEIGHTS.priceSimilarity * factors.priceSimilarity +
        SUBSTITUTION_WEIGHTS.cuisineSimilarity * factors.cuisineSimilarity +
        SUBSTITUTION_WEIGHTS.deliverySuitability * factors.deliverySuitability
    );

    const parts: string[] = [];
    if (sameRest) parts.push("same restaurant");
    else if (candCuisine === origCuisine) parts.push(`same cuisine (${candCuisine})`);
    if (priceDiff < 0) parts.push(`₹${Math.abs(priceDiff)} cheaper`);
    else if (priceDiff > 0) parts.push(`+₹${priceDiff} more`);
    else parts.push("same price");
    if (spiceDiff < 0) parts.push(`${Math.abs(spiceDiff)} level milder`);
    else if (spiceDiff > 0) parts.push(`${spiceDiff} level spicier`);
    if (etaDiff < 0) parts.push(`${Math.abs(etaDiff)}m faster`);
    else if (etaDiff > 0) parts.push(`+${etaDiff}m slower`);
    parts.push(`safe for ${user.diet}${userAllergens.length ? ` (no ${userAllergens.join("/")})` : ""}`);

    candidates.push({
      dishId: String(row.id),
      name: candName,
      restaurantId: String(row.restaurant_id),
      restaurantName: String(rest.name),
      cuisine: candCuisine,
      price: candPrice,
      priceDiff,
      spiceLevel: candSpice,
      spiceDiff,
      etaMinutes: candEta,
      etaDiff,
      vegType: candVegType,
      jainFriendly: candJain,
      allergens: parsedAllergens ?? [],
      rating: candRating,
      similarityScore,
      factors,
      compatibilityExplanation: `Compatible alternative: ${parts.join(", ")}.`,
      increasesTotal: priceDiff > 0,
    });
  }

  // Deterministic ranking: same restaurant bonus already in score -> similarity DESC -> price ASC -> dishId ASC
  candidates.sort((a, b) => {
    if (b.similarityScore !== a.similarityScore) return b.similarityScore - a.similarityScore;
    if (a.price !== b.price) return a.price - b.price;
    return a.dishId.localeCompare(b.dishId);
  });

  const top = candidates.slice(0, Math.min(Math.max(input.limit ?? 3, 1), 6));
  const id = `sub_${crypto.randomBytes(6).toString("hex")}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SUBSTITUTION_TTL_MS).toISOString();

  const originalItem = {
    dishId: String(orig.id),
    name: String(orig.name),
    restaurantId: origRestId,
    restaurantName: String(orig.r_name),
    cuisine: origCuisine,
    price: origPrice,
    spiceLevel: origSpice,
    etaMinutes: origEta,
    quantity,
    vegType: String(orig.veg_type) as VegType,
    allergens: origAllergens,
  };

  const summary =
    top.length > 0
      ? `Found ${top.length} safe ${attr.replace("_", " ")} alternative(s) for ${quantity}× ${originalItem.name} (₹${origPrice}, spice ${origSpice}/5). Approval required before modifying your cart.`
      : `No safe ${attr.replace("_", " ")} alternatives found for ${originalItem.name} under your current constraints.`;

  await db.execute({
    sql: `INSERT INTO pending_substitutions
      (id, user_id, trigger, requested_attribute, original_item_json, candidates_json, status, summary, expires_at, resolved_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, NULL, ?)`,
    args: [
      id,
      user.id,
      trigger,
      attr,
      JSON.stringify(originalItem),
      JSON.stringify(top),
      summary,
      expiresAt,
      now.toISOString(),
    ],
  });

  await logGuardrailEvent({
    userId: user.id,
    source: "substitution",
    eventType: "POLICY_VALIDATION_PASSED",
    severity: "info",
    resourceType: "substitution",
    resourceId: id,
    attemptedAction: "PROPOSE_SUBSTITUTION",
    result: "passed",
    correlationId,
    reason: `Generated ${top.length} safe substitution(s) for ${originalItem.dishId} preserving diet=${user.diet} and allergen rules`,
    details: summary,
    metadata: { originalDishId: originalItem.dishId, trigger, requestedAttribute: attr },
  });

  return {
    id,
    trigger,
    requestedAttribute: attr,
    originalItem,
    candidates: top,
    status: "PENDING",
    requiresApproval: true,
    expiresAt,
    summary,
  };
}

export async function getSubstitutionPlan(
  user: UserProfile,
  planId: string
): Promise<SubstitutionPlan> {
  const db = await ensureDb();
  const res = await db.execute({
    sql: `SELECT * FROM pending_substitutions WHERE id = ? AND user_id = ? LIMIT 1`,
    args: [planId, user.id],
  });
  const row = res.rows[0] as Record<string, unknown> | undefined;
  if (!row) {
    throw new CommerceError("SUBSTITUTION_NOT_FOUND", `Substitution proposal ${planId} was not found.`, 404);
  }
  return rowToPlan(row);
}

/**
 * Explicitly approves a substitution proposal, re-validates candidate & entire cart safety,
 * preserves original quantity, updates cart via existing Commerce API services,
 * and invalidates any previous confirmation IDs.
 */
export async function approveSubstitution(
  user: UserProfile,
  planId: string,
  candidateDishId: string,
  options?: { allowPriceIncrease?: boolean }
): Promise<{ plan: SubstitutionPlan; cart: CartSummary }> {
  const plan = await getSubstitutionPlan(user, planId);
  if (plan.status === "EXPIRED") {
    throw new CommerceError("SUBSTITUTION_EXPIRED", "This substitution proposal has expired.", 410);
  }
  if (plan.status !== "PENDING") {
    throw new CommerceError(
      "SUBSTITUTION_ALREADY_RESOLVED",
      `Substitution proposal is already ${plan.status}.`,
      409
    );
  }

  const candidate = plan.candidates.find(
    (c) => c.dishId.toUpperCase() === candidateDishId.trim().toUpperCase()
  );
  if (!candidate) {
    await logGuardrailEvent({
      userId: user.id,
      source: "substitution",
      eventType: "UNSAFE_SUBSTITUTION_BLOCKED",
      severity: "block",
      resourceType: "substitution",
      resourceId: planId,
      attemptedAction: "APPLY_SUBSTITUTION",
      result: "rejected",
      reason: `Dish ${candidateDishId} is not an approved safe candidate in proposal ${planId}`,
      details: `Blocked unverified substitution candidate ${candidateDishId}`,
    });
    throw new CommerceError(
      "UNSAFE_SUBSTITUTION_BLOCKED",
      `Dish ${candidateDishId} is not in the verified safe candidates for this substitution.`,
      422
    );
  }

  if (candidate.increasesTotal && !options?.allowPriceIncrease) {
    await logGuardrailEvent({
      userId: user.id,
      source: "substitution",
      eventType: "UNSAFE_SUBSTITUTION_BLOCKED",
      severity: "warn",
      resourceType: "dish",
      resourceId: candidate.dishId,
      attemptedAction: "APPLY_SUBSTITUTION",
      result: "warning",
      reason: `Candidate ${candidate.name} increases item price by ₹${candidate.priceDiff}; explicit approval required`,
      details: `Prevented silent cart total increase for ${candidate.name}`,
    });
    throw new CommerceError(
      "PRICE_INCREASE_CONFIRMATION_REQUIRED",
      `Replacing with "${candidate.name}" increases the item price by ₹${candidate.priceDiff}. Confirm explicitly to allow the price increase.`,
      409,
      { priceDiff: candidate.priceDiff }
    );
  }

  // Live catalogue revalidation BEFORE mutating cart (prevents losing original item
  // if candidate changed after proposal creation: allergens, diet, closed restaurant, or price hike!)
  const db = await ensureDb();
  const liveCandRes = await db.execute({
    sql: `SELECT d.*, r.is_open, r.name AS r_name
          FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
          WHERE UPPER(d.id) = UPPER(?) LIMIT 1`,
    args: [candidate.dishId],
  });
  const liveCand = liveCandRes.rows[0] as Record<string, unknown> | undefined;
  if (!liveCand) {
    throw new CommerceError("DISH_NOT_FOUND", `Candidate dish ${candidate.dishId} is no longer available.`, 404);
  }
  if (Number(liveCand.is_open) !== 1) {
    await logGuardrailEvent({
      userId: user.id,
      source: "substitution",
      eventType: "CLOSED_RESTAURANT_BLOCKED",
      severity: "block",
      resourceType: "restaurant",
      resourceId: String(liveCand.restaurant_id),
      attemptedAction: "APPLY_SUBSTITUTION",
      result: "rejected",
      reason: `${liveCand.r_name} closed before substitution approval`,
      details: `Blocked substitution because ${liveCand.r_name} is now closed.`,
    });
    throw new CommerceError("RESTAURANT_CLOSED", `${liveCand.r_name} is currently closed.`, 409);
  }

  let liveAllergens: string[] | null = null;
  let liveMetaKnown = false;
  try {
    const raw = JSON.parse(String(liveCand.allergens_json ?? "null"));
    if (Array.isArray(raw)) {
      liveAllergens = normalizeAllergens(raw);
      liveMetaKnown = true;
    }
  } catch {
    liveMetaKnown = false;
  }

  const liveSafety = checkDishSafety(
    {
      name: String(liveCand.name),
      vegType: String(liveCand.veg_type) as VegType,
      jainFriendly: Number(liveCand.jain_friendly) === 1,
      allergens: liveAllergens,
      allergenMetadataKnown: liveMetaKnown,
    },
    { diet: user.diet, allergens: user.allergens }
  );
  if (!liveSafety.safe) {
    await logGuardrailEvent({
      userId: user.id,
      source: "substitution",
      eventType: "UNSAFE_SUBSTITUTION_BLOCKED",
      severity: "block",
      resourceType: "dish",
      resourceId: candidate.dishId,
      attemptedAction: "APPLY_SUBSTITUTION",
      result: "rejected",
      reason: `Live catalogue revalidation failed: ${liveSafety.reasons.join("; ")}`,
      details: `Blocked unsafe substitution to ${candidate.name} (${candidate.dishId}) after catalogue change.`,
    });
    throw new CommerceError(
      "UNSAFE_SUBSTITUTION_BLOCKED",
      `Substitution blocked during live safety check: ${liveSafety.reasons.join(". ")}`,
      422
    );
  }

  const livePrice = Number(liveCand.price);
  if (livePrice > plan.originalItem.price && !options?.allowPriceIncrease) {
    await logGuardrailEvent({
      userId: user.id,
      source: "substitution",
      eventType: "UNSAFE_SUBSTITUTION_BLOCKED",
      severity: "warn",
      resourceType: "dish",
      resourceId: candidate.dishId,
      attemptedAction: "APPLY_SUBSTITUTION",
      result: "warning",
      reason: `Live dish price ₹${livePrice} exceeds original price ₹${plan.originalItem.price}`,
      details: `Prevented price increase during substitution approval for ${candidate.name}.`,
    });
    throw new CommerceError(
      "PRICE_INCREASE_CONFIRMATION_REQUIRED",
      `Live price of "${candidate.name}" is now ₹${livePrice} (higher than ₹${plan.originalItem.price}). Confirm explicitly to proceed.`,
      409,
      { livePrice, originalPrice: plan.originalItem.price }
    );
  }

  // Atomically claim the pending substitution so simultaneous approvals cannot race
  const claimSub = await db.execute({
    sql: `UPDATE pending_substitutions SET status = 'APPROVED', resolved_at = ?
          WHERE id = ? AND user_id = ? AND status = 'PENDING'`,
    args: [new Date().toISOString(), planId, user.id],
  });
  if ((claimSub.rowsAffected ?? 0) !== 1) {
    throw new CommerceError(
      "SUBSTITUTION_ALREADY_RESOLVED",
      "This substitution proposal was already approved or rejected.",
      409
    );
  }

  // Apply substitution with rollback safeguard preserving original item on failure
  const switchingRestaurant = candidate.restaurantId !== plan.originalItem.restaurantId;
  const origCartItemRes = await db.execute({
    sql: `SELECT quantity FROM cart_items WHERE user_id = ? AND UPPER(dish_id) = UPPER(?) LIMIT 1`,
    args: [user.id, plan.originalItem.dishId],
  });
  const hadOriginal = origCartItemRes.rows.length > 0;

  try {
    if (!switchingRestaurant && hadOriginal) {
      await updateCartItem(user, plan.originalItem.dishId, 0);
    }
    await addToCart(user, candidate.dishId, plan.originalItem.quantity, {
      replaceCart: switchingRestaurant,
      source: "substitution",
    });
  } catch (err) {
    // Revert proposal status & restore original item if unexpectedly failed
    await db.execute({
      sql: `UPDATE pending_substitutions SET status = 'PENDING', resolved_at = NULL WHERE id = ? AND user_id = ?`,
      args: [planId, user.id],
    });
    if (!switchingRestaurant && hadOriginal) {
      await addToCart(user, plan.originalItem.dishId, plan.originalItem.quantity, {
        source: "substitution",
      }).catch(() => {});
    }
    await logGuardrailEvent({
      userId: user.id,
      source: "substitution",
      eventType: "UNSAFE_SUBSTITUTION_BLOCKED",
      severity: "block",
      resourceType: "dish",
      resourceId: candidate.dishId,
      attemptedAction: "APPLY_SUBSTITUTION",
      result: "rejected",
      reason: err instanceof Error ? err.message : "Candidate failed live safety validation",
      details: `Blocked substitution to ${candidate.name} (${candidate.dishId}) during live revalidation`,
    });
    throw err;
  }

  // Always invalidate any stale order confirmation IDs
  await invalidatePendingConfirmations(user.id);

  // Revalidate entire cart after substitution
  const updatedCart = await viewCart(user);
  if (updatedCart.safetyWarnings.some((w) => /allergen|diet|closed/i.test(w))) {
    await logGuardrailEvent({
      userId: user.id,
      source: "substitution",
      eventType: "CART_CONSTRAINT_REVALIDATION_FAILED",
      severity: "block",
      resourceType: "cart",
      resourceId: user.id,
      attemptedAction: "REVALIDATE_CART",
      result: "warning",
      reason: updatedCart.safetyWarnings.join("; "),
      details: "Post-substitution cart revalidation detected warnings.",
    });
  } else {
    await logGuardrailEvent({
      userId: user.id,
      source: "substitution",
      eventType: "POLICY_VALIDATION_PASSED",
      severity: "info",
      resourceType: "substitution",
      resourceId: planId,
      attemptedAction: "APPLY_SUBSTITUTION",
      result: "passed",
      reason: `Approved replacement of ${plan.originalItem.quantity}× ${plan.originalItem.name} → ${plan.originalItem.quantity}× ${candidate.name}; prior confirmation IDs invalidated`,
      details: `Applied safe substitution to ${candidate.name} (${candidate.dishId}).`,
    });
  }

  return {
    plan: { ...plan, status: "APPROVED" },
    cart: updatedCart,
  };
}

/**
 * Rejects a substitution proposal, leaving the original cart completely untouched.
 */
export async function rejectSubstitution(
  user: UserProfile,
  planId: string
): Promise<{ plan: SubstitutionPlan; cart: CartSummary }> {
  const plan = await getSubstitutionPlan(user, planId);
  if (plan.status === "PENDING") {
    const db = await ensureDb();
    await db.execute({
      sql: `UPDATE pending_substitutions SET status = 'REJECTED', resolved_at = ? WHERE id = ? AND user_id = ?`,
      args: [new Date().toISOString(), planId, user.id],
    });
  }
  const cart = await viewCart(user);
  return {
    plan: { ...plan, status: "REJECTED" },
    cart,
  };
}
