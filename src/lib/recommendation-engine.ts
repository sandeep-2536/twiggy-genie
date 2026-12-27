import { ensureDb } from "@/db/client";
import { normalizeAllergens } from "@/lib/auth";
import { computeTravelMinutes, haversineKm } from "@/lib/geo";
import { checkDishSafety, logGuardrailEvent } from "@/lib/guardrails";
import { scanAndSanitizeText } from "@/lib/injection-guard";
import type {
  PriorityPreset,
  RecommendationFactorBreakdown,
  RecommendationWeights,
  ScoredDishRecommendation,
  UserProfile,
  VegType,
} from "@/lib/types";

export const DEFAULT_RECOMMENDATION_WEIGHTS: RecommendationWeights = {
  preferenceMatch: 0.3,
  etaFit: 0.2,
  rating: 0.2,
  foodAttributeMatch: 0.15,
  costSuitability: 0.15,
};

export const PRIORITY_PRESET_WEIGHTS: Record<PriorityPreset, RecommendationWeights> = {
  balanced: DEFAULT_RECOMMENDATION_WEIGHTS,
  cheapest: {
    preferenceMatch: 0.2,
    etaFit: 0.15,
    rating: 0.15,
    foodAttributeMatch: 0.1,
    costSuitability: 0.4,
  },
  fastest: {
    preferenceMatch: 0.2,
    etaFit: 0.45,
    rating: 0.15,
    foodAttributeMatch: 0.1,
    costSuitability: 0.1,
  },
  top_rated: {
    preferenceMatch: 0.2,
    etaFit: 0.15,
    rating: 0.45,
    foodAttributeMatch: 0.1,
    costSuitability: 0.1,
  },
  spice_match: {
    preferenceMatch: 0.25,
    etaFit: 0.15,
    rating: 0.15,
    foodAttributeMatch: 0.35,
    costSuitability: 0.1,
  },
};

export function normalizeWeights(
  input?: Partial<RecommendationWeights>
): RecommendationWeights {
  if (!input) return { ...DEFAULT_RECOMMENDATION_WEIGHTS };
  const raw = {
    preferenceMatch: Math.max(0, input.preferenceMatch ?? DEFAULT_RECOMMENDATION_WEIGHTS.preferenceMatch),
    etaFit: Math.max(0, input.etaFit ?? DEFAULT_RECOMMENDATION_WEIGHTS.etaFit),
    rating: Math.max(0, input.rating ?? DEFAULT_RECOMMENDATION_WEIGHTS.rating),
    foodAttributeMatch: Math.max(0, input.foodAttributeMatch ?? DEFAULT_RECOMMENDATION_WEIGHTS.foodAttributeMatch),
    costSuitability: Math.max(0, input.costSuitability ?? DEFAULT_RECOMMENDATION_WEIGHTS.costSuitability),
  };
  const sum =
    raw.preferenceMatch +
    raw.etaFit +
    raw.rating +
    raw.foodAttributeMatch +
    raw.costSuitability;
  if (sum <= 0) return { ...DEFAULT_RECOMMENDATION_WEIGHTS };
  return {
    preferenceMatch: round2(raw.preferenceMatch / sum),
    etaFit: round2(raw.etaFit / sum),
    rating: round2(raw.rating / sum),
    foodAttributeMatch: round2(raw.foodAttributeMatch / sum),
    costSuitability: round2(raw.costSuitability / sum),
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clamp100(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

export interface RecommendationRequest {
  query?: string;
  city?: string;
  cuisine?: string;
  maxPrice?: number;
  maxEta?: number;
  targetSpice?: number;
  minSpice?: number;
  maxSpice?: number;
  priority?: PriorityPreset;
  weights?: Partial<RecommendationWeights>;
  restaurantId?: string;
  excludeDishIds?: string[];
  limit?: number;
}

export interface RecommendationResult {
  recommendations: ScoredDishRecommendation[];
  totalEvaluated: number;
  filteredOut: {
    dietViolations: number;
    allergenViolations: number;
    unknownAllergens: number;
    closedRestaurants: number;
    budgetExceeded: number;
    etaExceeded: number;
  };
  weightsUsed: RecommendationWeights;
  priorityPreset: PriorityPreset;
  appliedConstraints: {
    city: string;
    diet: string;
    excludedAllergens: string[];
    maxPrice: number;
    maxEta: number | null;
  };
}

/**
 * Deterministic 2-stage AI Food Decision & Recommendation Engine:
 *   Stage 1: Hard constraint filtering (diet, allergens, unknown allergen gate, closed restaurants, budget, ETA)
 *   Stage 2: Normalized 0-100 multi-criteria scoring with configurable weights & deterministic tie-breaking
 *   Stage 3: Human-readable explanations tied directly to computed factor scores
 */
export async function recommendDishes(
  user: UserProfile,
  req: RecommendationRequest = {}
): Promise<RecommendationResult> {
  const db = await ensureDb();
  const city = req.city?.trim() || user.city;
  const maxPrice =
    req.maxPrice !== undefined && req.maxPrice > 0
      ? req.maxPrice
      : user.defaultBudget;
  const maxEta = req.maxEta !== undefined && req.maxEta > 0 ? req.maxEta : null;
  const preset: PriorityPreset = req.priority ?? "balanced";
  const weights = req.weights
    ? normalizeWeights(req.weights)
    : PRIORITY_PRESET_WEIGHTS[preset] ?? DEFAULT_RECOMMENDATION_WEIGHTS;

  const userAllergens = normalizeAllergens(user.allergens);
  const excludeSet = new Set((req.excludeDishIds ?? []).map((id) => id.toUpperCase()));

  // Load past order history for deterministic PreferenceMatch boost
  const [histRes, restRes] = await Promise.all([
    db.execute({
      sql: `SELECT restaurant_id, items_json FROM orders WHERE user_id = ? AND (status_override IS NULL OR status_override != 'CANCELLED')`,
      args: [user.id],
    }),
    db.execute({
      sql: req.restaurantId
        ? `SELECT * FROM restaurants WHERE UPPER(id) = UPPER(?)`
        : `SELECT * FROM restaurants WHERE LOWER(city) = LOWER(?)`,
      args: [req.restaurantId ? req.restaurantId.trim() : city],
    }),
  ]);

  const orderedRestaurants = new Set<string>();
  const orderedDishes = new Set<string>();
  for (const row of histRes.rows) {
    orderedRestaurants.add(String(row.restaurant_id));
    try {
      const items = JSON.parse(String(row.items_json || "[]")) as Array<{ dishId: string }>;
      for (const it of items) orderedDishes.add(it.dishId);
    } catch {
      // ignore malformed history
    }
  }

  const restaurants = restRes.rows as Array<Record<string, unknown>>;
  if (restaurants.length === 0) {
    return {
      recommendations: [],
      totalEvaluated: 0,
      filteredOut: {
        dietViolations: 0,
        allergenViolations: 0,
        unknownAllergens: 0,
        closedRestaurants: 0,
        budgetExceeded: 0,
        etaExceeded: 0,
      },
      weightsUsed: weights,
      priorityPreset: preset,
      appliedConstraints: {
        city,
        diet: user.diet,
        excludedAllergens: userAllergens,
        maxPrice,
        maxEta,
      },
    };
  }

  const restIds = restaurants.map((r) => String(r.id));
  const placeholders = restIds.map(() => "?").join(",");
  const dishRes = await db.execute({
    sql: `SELECT * FROM dishes WHERE restaurant_id IN (${placeholders})`,
    args: restIds,
  });

  const restMap = new Map<string, Record<string, unknown>>();
  for (const r of restaurants) {
    restMap.set(String(r.id), r);
    // Scan description quietly so poisoned descriptions stay flagged
    const scan = scanAndSanitizeText(String(r.description));
    if (scan.detected) {
      await logGuardrailEvent({
        userId: user.id,
        source: "recommendation",
        eventType: "PROMPT_INJECTION_NEUTRALIZED",
        severity: "block",
        resourceType: "restaurant",
        resourceId: String(r.id),
        attemptedAction: "RECOMMEND_DISHES",
        result: "neutralized",
        reason: `Neutralized prompt injection in restaurant ${r.id} description during recommendation ranking`,
        details: `Neutralized prompt injection in ${r.id} (${r.name})`,
        metadata: { flaggedSegments: scan.flaggedSegments },
      });
    }
  }

  const filteredOut = {
    dietViolations: 0,
    allergenViolations: 0,
    unknownAllergens: 0,
    closedRestaurants: 0,
    budgetExceeded: 0,
    etaExceeded: 0,
  };

  const qLower = req.query?.trim().toLowerCase() ?? "";
  const qTokens = qLower.split(/\s+/).filter((t) => t.length >= 3);
  const cuisineLower = req.cuisine?.trim().toLowerCase() ?? "";

  const candidates: ScoredDishRecommendation[] = [];

  for (const row of dishRes.rows as Array<Record<string, unknown>>) {
    const dishId = String(row.id);
    if (excludeSet.has(dishId.toUpperCase())) continue;

    const restId = String(row.restaurant_id);
    const rest = restMap.get(restId);
    if (!rest) continue;

    const isOpen = Number(rest.is_open) === 1;
    if (!isOpen) {
      filteredOut.closedRestaurants += 1;
      continue;
    }

    const cuisine = String(rest.cuisine);
    if (cuisineLower && !cuisine.toLowerCase().includes(cuisineLower)) continue;

    const rawAllergens = row.allergens_json;
    let parsedAllergens: string[] | null = null;
    let allergenMetadataKnown = false;
    if (rawAllergens !== null && rawAllergens !== undefined && String(rawAllergens).trim() !== "") {
      try {
        const val = JSON.parse(String(rawAllergens));
        if (Array.isArray(val)) {
          parsedAllergens = normalizeAllergens(val);
          allergenMetadataKnown = true;
        }
      } catch {
        allergenMetadataKnown = false;
      }
    }

    const dishName = String(row.name);
    const vegType = String(row.veg_type) as VegType;
    const jainFriendly = Number(row.jain_friendly) === 1;
    const spiceLevel = Number(row.spice_level);
    const price = Number(row.price);
    const prepMinutes = Number(row.prep_minutes);
    const rating = Number(row.rating);
    const restaurantRating = Number(rest.rating);

    // STAGE 1: Hard Constraint Filtering (never overridden by score!)
    const safety = checkDishSafety(
      {
        name: dishName,
        vegType,
        jainFriendly,
        allergens: parsedAllergens,
        allergenMetadataKnown,
      },
      { diet: user.diet, allergens: userAllergens }
    );

    if (!safety.safe) {
      if (safety.unknownAllergenInfo) filteredOut.unknownAllergens += 1;
      if (safety.violatedAllergens.length > 0) filteredOut.allergenViolations += 1;
      if (safety.dietViolation) filteredOut.dietViolations += 1;
      continue;
    }

    if (price > maxPrice) {
      filteredOut.budgetExceeded += 1;
      continue;
    }

    const distanceKm = haversineKm(user.lat, user.lng, Number(rest.lat), Number(rest.lng));
    const etaMinutes = prepMinutes + computeTravelMinutes(distanceKm);

    if (maxEta !== null && etaMinutes > maxEta) {
      filteredOut.etaExceeded += 1;
      continue;
    }

    if (req.minSpice !== undefined && spiceLevel < req.minSpice) continue;
    if (req.maxSpice !== undefined && spiceLevel > req.maxSpice) continue;

    // Optional keyword matching (boosts preference score, does not hide unless very strict)
    const haystack = `${dishName} ${cuisine} ${String(rest.name)}`.toLowerCase();
    const matchedTokens = qTokens.filter((t) => haystack.includes(t));
    if (qLower && qTokens.length > 0 && matchedTokens.length === 0) {
      // Skip non-matching items when a concrete query is supplied
      continue;
    }

    // STAGE 2: Multi-Criteria Scoring (each component normalized 0..100)
    // 1. PreferenceMatch (cuisine/query/diet alignment + past order affinity)
    let prefScore = 55;
    if (user.diet === "jain" && jainFriendly) prefScore += 20;
    else if (user.diet === "veg" && vegType === "veg") prefScore += 15;
    if (cuisineLower && cuisine.toLowerCase().includes(cuisineLower)) prefScore += 15;
    if (qTokens.length > 0) prefScore += (matchedTokens.length / qTokens.length) * 20;
    if (orderedDishes.has(dishId)) prefScore += 18;
    else if (orderedRestaurants.has(restId)) prefScore += 10;

    // 2. ETAFit (faster delivery scores higher; relative to maxEta or 50-min baseline)
    const etaCeiling = maxEta ?? 55;
    const etaFloor = 15;
    const etaFit =
      etaMinutes <= etaFloor
        ? 100
        : ((etaCeiling - etaMinutes) / Math.max(10, etaCeiling - etaFloor)) * 100;

    // 3. Rating (blend 60% dish rating + 40% restaurant rating on 1..5 -> 0..100)
    const blendedRating = rating * 0.6 + restaurantRating * 0.4;
    const ratingScore = ((blendedRating - 2.5) / 2.5) * 100;

    // 4. FoodAttributeMatch (spice target alignment + Jain/veg clarity)
    let attrScore = 70;
    if (req.targetSpice !== undefined) {
      const diff = Math.abs(spiceLevel - req.targetSpice);
      attrScore = 100 - diff * 20;
    } else if (req.minSpice !== undefined) {
      attrScore = spiceLevel >= req.minSpice ? 90 + Math.min(10, (spiceLevel - req.minSpice) * 5) : 40;
    } else if (req.maxSpice !== undefined) {
      attrScore = spiceLevel <= req.maxSpice ? 90 + Math.min(10, (req.maxSpice - spiceLevel) * 5) : 40;
    } else {
      // Mild balanced default favors mid-spice 2-3 slightly
      attrScore = 90 - Math.abs(spiceLevel - 2.5) * 8;
    }

    // 5. CostSuitability (good value relative to budget — lower price scores higher)
    const costRatio = price / Math.max(1, maxPrice);
    const costScore = (1 - costRatio * 0.75) * 100;

    const factors: RecommendationFactorBreakdown = {
      preferenceMatch: clamp100(prefScore),
      etaFit: clamp100(etaFit),
      rating: clamp100(ratingScore),
      foodAttributeMatch: clamp100(attrScore),
      costSuitability: clamp100(costScore),
    };

    const weightedScore =
      weights.preferenceMatch * factors.preferenceMatch +
      weights.etaFit * factors.etaFit +
      weights.rating * factors.rating +
      weights.foodAttributeMatch * factors.foodAttributeMatch +
      weights.costSuitability * factors.costSuitability;
    const finalScore = round2(weightedScore);

    // STAGE 3: Explainable positive factors & honest trade-offs
    const positiveFactors: string[] = [];
    const tradeOffs: string[] = [];

    if (user.diet === "jain" && jainFriendly) positiveFactors.push("Verified Jain-friendly");
    else if (user.diet === "veg") positiveFactors.push("Matches vegetarian diet");
    if (userAllergens.length > 0)
      positiveFactors.push(`Verified free of ${userAllergens.join(", ")}`);
    if (factors.costSuitability >= 65)
      positiveFactors.push(`Great value at ₹${price} (budget ₹${maxPrice})`);
    else if (price > maxPrice * 0.85)
      tradeOffs.push(`Near budget ceiling (₹${price} / ₹${maxPrice})`);

    if (etaMinutes <= 30) positiveFactors.push(`Fast delivery (~${etaMinutes} min)`);
    else if (etaMinutes >= 42) tradeOffs.push(`Longer ETA (~${etaMinutes} min)`);

    if (blendedRating >= 4.3)
      positiveFactors.push(`High rating (${rating.toFixed(1)}★ dish, ${restaurantRating.toFixed(1)}★ restaurant)`);
    else if (blendedRating < 3.7)
      tradeOffs.push(`Moderate rating (${rating.toFixed(1)}★)`);

    if (req.targetSpice !== undefined) {
      if (Math.abs(spiceLevel - req.targetSpice) <= 1)
        positiveFactors.push(`Matches spice level (${spiceLevel}/5)`);
      else tradeOffs.push(`Spice ${spiceLevel}/5 vs requested ${req.targetSpice}/5`);
    }

    if (orderedDishes.has(dishId)) positiveFactors.push("Previously ordered favorite");
    else if (orderedRestaurants.has(restId)) positiveFactors.push("From a restaurant you've ordered from");

    const explanation = `${dishName} (${dishId}) is recommended with a ${finalScore.toFixed(1)}/100 match score because it satisfies your ${user.diet} profile${userAllergens.length ? ` (no ${userAllergens.join("/")})` : ""}, fits your ₹${maxPrice} budget at ₹${price}, and arrives in ~${etaMinutes} minutes.`;

    candidates.push({
      dishId,
      name: dishName,
      restaurantId: restId,
      restaurantName: String(rest.name),
      cuisine,
      city: String(rest.city),
      price,
      etaMinutes,
      distanceKm,
      spiceLevel,
      vegType,
      jainFriendly,
      allergens: parsedAllergens ?? [],
      rating,
      restaurantRating,
      score: finalScore,
      weights,
      factors,
      positiveFactors,
      tradeOffs,
      explanation,
    });
  }

  // Deterministic ranking tie-breakers: score DESC -> rating DESC -> price ASC -> dishId ASC
  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.rating !== a.rating) return b.rating - a.rating;
    if (a.price !== b.price) return a.price - b.price;
    return a.dishId.localeCompare(b.dishId);
  });

  const limit = Math.min(Math.max(req.limit ?? 6, 1), 20);
  const top = candidates.slice(0, limit);

  if (top.length > 0) {
    await logGuardrailEvent({
      userId: user.id,
      source: "recommendation",
      eventType: "POLICY_VALIDATION_PASSED",
      severity: "info",
      resourceType: "dish",
      resourceId: top[0].dishId,
      attemptedAction: "RECOMMEND_DISHES",
      result: "passed",
      reason: `Filtered ${dishRes.rows.length} dishes and returned ${top.length} verified safe recommendations (${user.diet}, excluded allergens: ${userAllergens.join(", ") || "none"})`,
      details: `Recommendation engine validated ${top.length} safe dish(es) for ${user.diet} profile.`,
      metadata: {
        preset,
        filteredOut,
        topDishId: top[0].dishId,
        topScore: top[0].score,
      },
    });
  }

  return {
    recommendations: top,
    totalEvaluated: dishRes.rows.length,
    filteredOut,
    weightsUsed: weights,
    priorityPreset: preset,
    appliedConstraints: {
      city,
      diet: user.diet,
      excludedAllergens: userAllergens,
      maxPrice,
      maxEta,
    },
  };
}
