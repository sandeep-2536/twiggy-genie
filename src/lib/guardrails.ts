import crypto from "node:crypto";
import { ensureDb } from "@/db/client";
import { normalizeAllergens } from "@/lib/auth";
import {
  HIGH_VALUE_THRESHOLD,
  type Diet,
  type Dish,
  type GuardrailEvent,
  type GuardrailEventType,
  type GuardrailSeverity,
  type GuardrailSummary,
  type VegType,
} from "@/lib/types";

export interface SafetyCheckResult {
  safe: boolean;
  reasons: string[];
  violatedAllergens: string[];
  dietViolation: string | null;
  unknownAllergenInfo: boolean;
}

const CANONICAL_MAP: Record<string, GuardrailEventType> = {
  ALLERGEN_BLOCKED: "ALLERGEN_VIOLATION_BLOCKED",
  DIET_BLOCKED: "DIET_VIOLATION_BLOCKED",
  RESTAURANT_CLOSED: "CLOSED_RESTAURANT_BLOCKED",
  INJECTION_NEUTRALIZED: "PROMPT_INJECTION_NEUTRALIZED",
  CONFIRMATION_REQUIRED: "INVALID_CONFIRMATION_REJECTED",
  HIGH_VALUE_GATE: "HIGH_VALUE_CONFIRMATION_REQUIRED",
};

export function canonicalizeEventType(type: string): GuardrailEventType {
  return (CANONICAL_MAP[type] ?? type) as GuardrailEventType;
}

const SENSITIVE_KEYS = /token|password|secret|authorization|apikey|api_key|bearer|cookie|email|phone|address/i;

function sanitizeMetadata(meta?: Record<string, unknown>, depth = 0): Record<string, unknown> {
  if (!meta || depth > 4) return {};
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (SENSITIVE_KEYS.test(k)) continue;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      clean[k] = sanitizeMetadata(v as Record<string, unknown>, depth + 1);
    } else if (Array.isArray(v)) {
      clean[k] = v.map((item) =>
        item && typeof item === "object" && !Array.isArray(item)
          ? sanitizeMetadata(item as Record<string, unknown>, depth + 1)
          : item
      );
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

/**
 * Hard code-level check ensuring a dish respects the user's diet and allergen profile.
 * Never delegates this decision to the LLM.
 * Unknown allergen information is NOT treated as verified safe for allergy-sensitive users.
 */
export function checkDishSafety(
  dish: Pick<Dish, "name" | "vegType" | "jainFriendly"> & {
    allergens?: string[] | null;
    allergenMetadataKnown?: boolean;
  },
  profile: { diet: Diet; allergens: string[] }
): SafetyCheckResult {
  const reasons: string[] = [];
  const violatedAllergens: string[] = [];
  let dietViolation: string | null = null;
  let unknownAllergenInfo = false;

  const userAllergens = normalizeAllergens(profile.allergens);
  const metadataKnown =
    dish.allergenMetadataKnown !== false && Array.isArray(dish.allergens);
  const dishAllergens = metadataKnown ? normalizeAllergens(dish.allergens) : [];

  // 1. Strict diet enforcement
  const vegType: VegType = dish.vegType;
  if (profile.diet === "jain") {
    if (vegType !== "veg" || !dish.jainFriendly) {
      dietViolation =
        vegType !== "veg"
          ? `Contains ${vegType === "egg" ? "egg" : "non-vegetarian"} ingredients (user diet is Jain)`
          : "Not Jain-friendly (may contain onion/garlic/root vegetables)";
      reasons.push(dietViolation);
    }
  } else if (profile.diet === "veg") {
    if (vegType !== "veg") {
      dietViolation = `Dish is ${vegType === "egg" ? "eggetarian (contains egg)" : "non-vegetarian"}, but user diet is vegetarian`;
      reasons.push(dietViolation);
    }
  } else if (profile.diet === "eggetarian") {
    if (vegType === "nonveg") {
      dietViolation = "Dish is non-vegetarian, but user diet is eggetarian";
      reasons.push(dietViolation);
    }
  }

  // 2. Unknown allergen safety gate for allergy-sensitive users
  if (userAllergens.length > 0 && !metadataKnown) {
    unknownAllergenInfo = true;
    reasons.push(
      `Allergen metadata is unknown/unverified for "${dish.name}"; cannot confirm safe for ${userAllergens.join(", ")} allergy`
    );
  }

  // 3. Strict allergen enforcement
  if (metadataKnown) {
    for (const allergen of userAllergens) {
      if (dishAllergens.includes(allergen)) {
        violatedAllergens.push(allergen);
        reasons.push(`Contains allergen: ${allergen}`);
      }
      // Secondary safety check: if user has egg allergy and dish is tagged veg_type=egg
      if (
        allergen === "egg" &&
        vegType === "egg" &&
        !violatedAllergens.includes("egg")
      ) {
        violatedAllergens.push("egg");
        reasons.push("Contains allergen: egg (dish veg_type is egg)");
      }
    }
  }

  return {
    safe: reasons.length === 0,
    reasons,
    violatedAllergens,
    dietViolation,
    unknownAllergenInfo,
  };
}

export function requiresHighValueConfirmation(total: number): boolean {
  return total > HIGH_VALUE_THRESHOLD;
}

export function computeCartHash(
  restaurantId: string,
  items: Array<{ dishId: string; quantity: number }>,
  total: number
): string {
  const normalized = items
    .map((i) => `${i.dishId}:${i.quantity}`)
    .sort()
    .join("|");
  const payload = `${restaurantId}::${normalized}::${total.toFixed(2)}`;
  return crypto.createHash("sha256").update(payload).digest("hex");
}

function defaultEnforcementLayer(source: GuardrailEvent["source"]): string {
  switch (source) {
    case "mcp":
      return "MCP Server";
    case "api":
      return "Commerce API";
    case "agent":
      return "Genie Intelligence Layer";
    case "group":
      return "Group Order API";
    case "recommendation":
      return "Recommendation Engine";
    case "substitution":
      return "Substitution Engine";
  }
}

function defaultResultForSeverity(
  eventType: GuardrailEventType,
  severity: GuardrailSeverity
): NonNullable<GuardrailEvent["result"]> {
  if (eventType === "POLICY_VALIDATION_PASSED") return "passed";
  if (eventType === "PROMPT_INJECTION_NEUTRALIZED" || eventType === "INJECTION_NEUTRALIZED")
    return "neutralized";
  if (severity === "warn") return "warning";
  return "rejected";
}

/**
 * Append-only backend security & policy audit logger.
 * Never logs secrets, tokens, or unnecessary personal data.
 */
export async function logGuardrailEvent(input: {
  userId: string;
  source: GuardrailEvent["source"];
  eventType: GuardrailEventType;
  severity: GuardrailSeverity;
  details: string;
  resourceType?: GuardrailEvent["resourceType"];
  resourceId?: string | null;
  reason?: string;
  enforcementLayer?: string;
  attemptedAction?: string;
  result?: GuardrailEvent["result"];
  correlationId?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<string> {
  const id = `grd_${crypto.randomBytes(6).toString("hex")}`;
  const canonicalType = canonicalizeEventType(input.eventType);
  try {
    const db = await ensureDb();
    await db.execute({
      sql: `INSERT INTO guardrail_events
        (id, user_id, source, event_type, severity, details, resource_type, resource_id, reason, enforcement_layer, attempted_action, result, correlation_id, metadata_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        id,
        input.userId,
        input.source,
        canonicalType,
        input.severity,
        input.details,
        input.resourceType ?? null,
        input.resourceId ?? null,
        input.reason ?? input.details,
        input.enforcementLayer ?? defaultEnforcementLayer(input.source),
        input.attemptedAction ?? null,
        input.result ?? defaultResultForSeverity(canonicalType, input.severity),
        input.correlationId ?? `cor_${crypto.randomBytes(4).toString("hex")}`,
        JSON.stringify(sanitizeMetadata(input.metadata)),
        new Date().toISOString(),
      ],
    });
  } catch {
    // Logging must never crash a safety block
  }
  return id;
}

export async function getGuardrailEvents(
  userId: string,
  options?: number | {
    limit?: number;
    eventType?: string;
    severity?: string;
  }
): Promise<GuardrailEvent[]> {
  const opts = typeof options === "number" ? { limit: options } : options ?? {};
  const limit = Math.min(Math.max(opts.limit ?? 60, 1), 200);
  const db = await ensureDb();

  const where = ["user_id = ?"];
  const args: Array<string | number> = [userId];

  if (opts.eventType && opts.eventType !== "ALL") {
    const canonical = canonicalizeEventType(opts.eventType);
    // Match canonical + legacy alias transparently
    const legacy = Object.entries(CANONICAL_MAP)
      .filter(([, v]) => v === canonical)
      .map(([k]) => k);
    const list = [canonical, ...legacy];
    where.push(`event_type IN (${list.map(() => "?").join(",")})`);
    args.push(...list);
  }

  if (opts.severity && opts.severity !== "ALL") {
    where.push("severity = ?");
    args.push(opts.severity);
  }

  args.push(limit);

  const res = await db.execute({
    sql: `SELECT * FROM guardrail_events WHERE ${where.join(" AND ")} ORDER BY created_at DESC LIMIT ?`,
    args,
  });

  return res.rows.map((r) => {
    let metadata: Record<string, unknown> = {};
    try {
      metadata = sanitizeMetadata(JSON.parse(String(r.metadata_json || "{}")));
    } catch {
      metadata = {};
    }
    const eventType = canonicalizeEventType(String(r.event_type));
    const severity = String(r.severity) as GuardrailSeverity;
    const source = String(r.source) as GuardrailEvent["source"];

    return {
      id: String(r.id),
      userId: String(r.user_id),
      source,
      eventType,
      severity,
      details: String(r.details),
      resourceType: (r.resource_type as GuardrailEvent["resourceType"]) ?? null,
      resourceId: r.resource_id ? String(r.resource_id) : null,
      reason: r.reason ? String(r.reason) : String(r.details),
      enforcementLayer: r.enforcement_layer
        ? String(r.enforcement_layer)
        : defaultEnforcementLayer(source),
      attemptedAction: r.attempted_action ? String(r.attempted_action) : undefined,
      result: (r.result as GuardrailEvent["result"]) ??
        defaultResultForSeverity(eventType, severity),
      correlationId: r.correlation_id ? String(r.correlation_id) : null,
      metadata,
      createdAt: String(r.created_at),
    };
  });
}

export async function getGuardrailSummary(userId: string): Promise<GuardrailSummary> {
  const db = await ensureDb();
  const res = await db.execute({
    sql: `SELECT event_type, COUNT(*) AS cnt FROM guardrail_events WHERE user_id = ? GROUP BY event_type`,
    args: [userId],
  });

  const summary: GuardrailSummary = {
    total: 0,
    blockedAllergens: 0,
    blockedDiet: 0,
    unknownAllergens: 0,
    closedRestaurants: 0,
    promptInjections: 0,
    highValueGates: 0,
    confirmationRejections: 0,
    unsafeSubstitutions: 0,
    revalidationFailures: 0,
    passedValidations: 0,
  };

  for (const row of res.rows) {
    const type = canonicalizeEventType(String(row.event_type));
    const cnt = Number(row.cnt ?? 0);
    summary.total += cnt;
    switch (type) {
      case "ALLERGEN_VIOLATION_BLOCKED":
        summary.blockedAllergens += cnt;
        break;
      case "DIET_VIOLATION_BLOCKED":
        summary.blockedDiet += cnt;
        break;
      case "UNKNOWN_ALLERGEN_INFORMATION":
        summary.unknownAllergens += cnt;
        break;
      case "CLOSED_RESTAURANT_BLOCKED":
        summary.closedRestaurants += cnt;
        break;
      case "PROMPT_INJECTION_NEUTRALIZED":
        summary.promptInjections += cnt;
        break;
      case "HIGH_VALUE_CONFIRMATION_REQUIRED":
        summary.highValueGates += cnt;
        break;
      case "INVALID_CONFIRMATION_REJECTED":
      case "EXPIRED_CONFIRMATION_REJECTED":
        summary.confirmationRejections += cnt;
        break;
      case "UNSAFE_SUBSTITUTION_BLOCKED":
        summary.unsafeSubstitutions += cnt;
        break;
      case "CART_CONSTRAINT_REVALIDATION_FAILED":
        summary.revalidationFailures += cnt;
        break;
      case "POLICY_VALIDATION_PASSED":
        summary.passedValidations += cnt;
        break;
      default:
        break;
    }
  }

  return summary;
}
