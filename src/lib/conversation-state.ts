import { ensureDb } from "@/db/client";
import type {
  CartSummary,
  ConversationState,
  PriorityPreset,
  ScoredDishRecommendation,
  UserProfile,
} from "@/lib/types";

export function createInitialConversationState(
  user: UserProfile
): ConversationState {
  return {
    userId: user.id,
    activeIntent: null,
    selectedRestaurantId: null,
    selectedDishIds: [],
    lastCartDishIds: [],
    diet: user.diet,
    allergens: user.allergens,
    budget: user.defaultBudget,
    maxEta: null,
    preferredCuisine: null,
    preferredSpice: null,
    priorityPreset: "balanced",
    previousRecommendations: [],
    pendingClarification: null,
    pendingApproval: null,
    updatedAt: new Date().toISOString(),
  };
}

export async function getConversationState(
  user: UserProfile
): Promise<ConversationState> {
  const db = await ensureDb();
  const res = await db.execute({
    sql: `SELECT state_json FROM conversation_states WHERE user_id = ? LIMIT 1`,
    args: [user.id],
  });
  const raw = res.rows[0]?.state_json;
  if (!raw) return createInitialConversationState(user);
  try {
    const parsed = JSON.parse(String(raw)) as Partial<ConversationState>;
    return {
      ...createInitialConversationState(user),
      ...parsed,
      userId: user.id,
      // Always keep profile diet/allergens synced from authoritative user profile
      diet: user.diet,
      allergens: user.allergens,
    };
  } catch {
    return createInitialConversationState(user);
  }
}

export async function saveConversationState(
  state: ConversationState
): Promise<ConversationState> {
  const next: ConversationState = {
    ...state,
    updatedAt: new Date().toISOString(),
  };
  const db = await ensureDb();
  await db.execute({
    sql: `INSERT INTO conversation_states (user_id, state_json, updated_at)
          VALUES (?, ?, ?)
          ON CONFLICT(user_id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`,
    args: [next.userId, JSON.stringify(next), next.updatedAt],
  });
  return next;
}

export async function clearConversationState(user: UserProfile): Promise<void> {
  const db = await ensureDb();
  await db.execute({
    sql: `DELETE FROM conversation_states WHERE user_id = ?`,
    args: [user.id],
  });
}

export function syncStateWithCart(
  state: ConversationState,
  cart: CartSummary
): ConversationState {
  return {
    ...state,
    selectedRestaurantId: cart.restaurant?.id ?? state.selectedRestaurantId,
    lastCartDishIds: cart.items.map((i) => i.dishId),
    selectedDishIds: cart.items.map((i) => i.dishId),
  };
}

export function syncStateWithRecommendations(
  state: ConversationState,
  recs: ScoredDishRecommendation[],
  priorityPreset?: PriorityPreset
): ConversationState {
  return {
    ...state,
    priorityPreset: priorityPreset ?? state.priorityPreset,
    previousRecommendations: recs.map((r, idx) => ({
      index: idx + 1,
      dishId: r.dishId,
      name: r.name,
      restaurantId: r.restaurantId,
      restaurantName: r.restaurantName,
      price: r.price,
      spiceLevel: r.spiceLevel,
      etaMinutes: r.etaMinutes,
    })),
  };
}

/**
 * Resolves positional or contextual references ("the first one", "second dish",
 * "that", "it", "the plain one") against the live cart or previous recommendations.
 */
export function resolveDishReference(
  text: string,
  cart: CartSummary,
  state: ConversationState
): {
  dishId: string | null;
  source: "cart" | "recommendation" | null;
  ambiguous: boolean;
  reason?: string;
} {
  const lower = text.toLowerCase();

  const ordinalIndex =
    /\b(first|1st|pehla|pahla|modala|ಒಂದನೇ|पहला)\b/i.test(lower)
      ? 0
      : /\b(second|2nd|dusra|doosra|eradaneya|ಎರಡನೇ|दूसरा)\b/i.test(lower)
      ? 1
      : /\b(third|3rd|teesra|mooraneya|ಮೂರನೇ|तीसरा)\b/i.test(lower)
      ? 2
      : null;

  if (ordinalIndex !== null) {
    if (cart.items[ordinalIndex]) {
      return {
        dishId: cart.items[ordinalIndex].dishId,
        source: "cart",
        ambiguous: false,
      };
    }
    if (state.previousRecommendations[ordinalIndex]) {
      return {
        dishId: state.previousRecommendations[ordinalIndex].dishId,
        source: "recommendation",
        ambiguous: false,
      };
    }
    return {
      dishId: null,
      source: null,
      ambiguous: true,
      reason: `There is no item #${ordinalIndex + 1} in your cart or recent recommendations.`,
    };
  }

  // Named partial match inside cart (e.g. "remove the plain one", "make masala two")
  const words = lower
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(
      (w) =>
        w.length >= 3 &&
        ![
          "the",
          "one",
          "dish",
          "item",
          "that",
          "this",
          "make",
          "remove",
          "delete",
          "replace",
          "swap",
          "with",
          "something",
          "less",
          "more",
          "spicy",
          "cheaper",
          "faster",
          "cart",
          "from",
          "please",
          "add",
          "two",
          "kar",
          "hata",
          "nikal",
          "badal",
        ].includes(w)
    );

  if (words.length > 0 && cart.items.length > 0) {
    const matches = cart.items.filter((it) => {
      const nameL = it.name.toLowerCase();
      return words.some((w) => nameL.includes(w));
    });
    if (matches.length === 1) {
      return { dishId: matches[0].dishId, source: "cart", ambiguous: false };
    }
    if (matches.length > 1) {
      return {
        dishId: null,
        source: "cart",
        ambiguous: true,
        reason: `Multiple cart items matched (${matches.map((m) => m.name).join(", ")}). Which one did you mean?`,
      };
    }
  }

  // Pronoun reference ("it", "that", "this")
  if (/\b(it|that|this|last|latest|ye|yeh|wo|woh|idu|ಇದು|यह|वो)\b/i.test(lower)) {
    if (cart.items.length === 1) {
      return { dishId: cart.items[0].dishId, source: "cart", ambiguous: false };
    }
    if (cart.items.length > 1) {
      // Most recently added item is unambiguous only for "last"/"latest"
      if (/\b(last|latest)\b/i.test(lower)) {
        return {
          dishId: cart.items[cart.items.length - 1].dishId,
          source: "cart",
          ambiguous: false,
        };
      }
      return {
        dishId: null,
        source: "cart",
        ambiguous: true,
        reason: `You have ${cart.items.length} items in your cart (${cart.items
          .map((i, idx) => `${idx + 1}. ${i.name}`)
          .join(", ")}). Which one would you like to update?`,
      };
    }
    if (state.previousRecommendations.length > 0) {
      return {
        dishId: state.previousRecommendations[0].dishId,
        source: "recommendation",
        ambiguous: false,
      };
    }
  }

  return {
    dishId: null,
    source: null,
    ambiguous: cart.items.length > 1,
    reason:
      cart.items.length > 1
        ? `Please specify which item (${cart.items.map((i, idx) => `${idx + 1}. ${i.name}`).join(", ")}).`
        : undefined,
  };
}
