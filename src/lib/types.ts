export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";
export type VegType = "veg" | "egg" | "nonveg";
export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: "user" | "eval";
  address: string;
  city: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  defaultBudget: number;
  createdAt: string;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
  distanceKm?: number;
  etaMinutes?: number;
  travelMinutes?: number;
  minPrice?: number;
  avgPrice?: number;
  injectionDetected?: boolean;
  injectionSnippet?: string;
}

export interface Dish {
  id: string;
  restaurantId: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  allergenMetadataKnown?: boolean;
  price: number;
  prepMinutes: number;
  rating: number;
  etaMinutes?: number;
  safeForUser?: boolean;
  safetyReasons?: string[];
}

export interface CartItem {
  id: string;
  dishId: string;
  restaurantId: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  prepMinutes: number;
  rating: number;
}

export interface CartSummary {
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isOpen: boolean;
    rating: number;
    etaMinutes: number;
    distanceKm: number;
  } | null;
  items: CartItem[];
  itemCount: number;
  subtotal: number;
  deliveryFee: number;
  tax: number;
  total: number;
  etaMinutes: number;
  withinDefaultBudget: boolean;
  requiresHighValueConfirm: boolean;
  defaultBudget: number;
  safetyWarnings: string[];
}

export interface OrderRecord {
  id: string;
  userId: string;
  restaurantId: string;
  restaurantName: string;
  items: Array<{
    dishId: string;
    name: string;
    vegType: VegType;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  subtotal: number;
  deliveryFee: number;
  tax: number;
  total: number;
  etaMinutes: number;
  deliveryAddress: string;
  status: OrderStatus;
  stageIndex: number;
  etaRemainingMinutes: number;
  placedAt: string;
  cancelledAt: string | null;
  confirmationId: string;
  riderName: string;
  riderPhone: string;
  timeline: Array<{
    status: OrderStatus;
    label: string;
    completed: boolean;
    current: boolean;
  }>;
}

export type GuardrailEventType =
  // Canonical Explainable Safety Shield events (Module 4)
  | "ALLERGEN_VIOLATION_BLOCKED"
  | "DIET_VIOLATION_BLOCKED"
  | "UNKNOWN_ALLERGEN_INFORMATION"
  | "CLOSED_RESTAURANT_BLOCKED"
  | "HIGH_VALUE_CONFIRMATION_REQUIRED"
  | "INVALID_CONFIRMATION_REJECTED"
  | "EXPIRED_CONFIRMATION_REJECTED"
  | "PROMPT_INJECTION_NEUTRALIZED"
  | "UNSAFE_SUBSTITUTION_BLOCKED"
  | "CART_CONSTRAINT_REVALIDATION_FAILED"
  | "POLICY_VALIDATION_PASSED"
  // Legacy aliases retained for backward compatibility with existing records
  | "ALLERGEN_BLOCKED"
  | "DIET_BLOCKED"
  | "RESTAURANT_CLOSED"
  | "INJECTION_NEUTRALIZED"
  | "CONFIRMATION_REQUIRED"
  | "HIGH_VALUE_GATE"
  | "ADDRESS_LOCKED";

export type GuardrailSeverity = "info" | "warn" | "block";

export interface GuardrailEvent {
  id: string;
  userId: string;
  source: "mcp" | "api" | "agent" | "group" | "recommendation" | "substitution";
  eventType: GuardrailEventType;
  severity: GuardrailSeverity;
  details: string;
  resourceType?: "dish" | "restaurant" | "cart" | "order" | "confirmation" | "substitution" | null;
  resourceId?: string | null;
  reason?: string;
  enforcementLayer?: string;
  attemptedAction?: string;
  result?: "rejected" | "warning" | "neutralized" | "passed";
  correlationId?: string | null;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface GuardrailSummary {
  total: number;
  blockedAllergens: number;
  blockedDiet: number;
  unknownAllergens: number;
  closedRestaurants: number;
  promptInjections: number;
  highValueGates: number;
  confirmationRejections: number;
  unsafeSubstitutions: number;
  revalidationFailures: number;
  passedValidations: number;
}

export type PriorityPreset =
  | "balanced"
  | "cheapest"
  | "fastest"
  | "top_rated"
  | "spice_match";

export interface RecommendationWeights {
  preferenceMatch: number;
  etaFit: number;
  rating: number;
  foodAttributeMatch: number;
  costSuitability: number;
}

export interface RecommendationFactorBreakdown {
  preferenceMatch: number;
  etaFit: number;
  rating: number;
  foodAttributeMatch: number;
  costSuitability: number;
}

export interface ScoredDishRecommendation {
  dishId: string;
  name: string;
  restaurantId: string;
  restaurantName: string;
  cuisine: string;
  city: string;
  price: number;
  etaMinutes: number;
  distanceKm: number;
  spiceLevel: number;
  vegType: VegType;
  jainFriendly: boolean;
  allergens: string[];
  rating: number;
  restaurantRating: number;
  score: number;
  weights: RecommendationWeights;
  factors: RecommendationFactorBreakdown;
  positiveFactors: string[];
  tradeOffs: string[];
  explanation: string;
}

export type SubstitutionTrigger =
  | "USER_REQUEST"
  | "DISH_UNAVAILABLE"
  | "RESTAURANT_UNAVAILABLE"
  | "CONSTRAINT_CHANGE";

export type SubstitutionAttribute =
  | "cheaper"
  | "less_spicy"
  | "spicier"
  | "faster"
  | "higher_rated"
  | "similar"
  | "jain"
  | "allergen_safe";

export interface SubstitutionCandidate {
  dishId: string;
  name: string;
  restaurantId: string;
  restaurantName: string;
  cuisine: string;
  price: number;
  priceDiff: number;
  spiceLevel: number;
  spiceDiff: number;
  etaMinutes: number;
  etaDiff: number;
  vegType: VegType;
  jainFriendly: boolean;
  allergens: string[];
  rating: number;
  similarityScore: number;
  factors: {
    attributeMatch: number;
    spiceSimilarity: number;
    priceSimilarity: number;
    cuisineSimilarity: number;
    deliverySuitability: number;
  };
  compatibilityExplanation: string;
  increasesTotal: boolean;
}

export interface SubstitutionPlan {
  id: string;
  trigger: SubstitutionTrigger;
  requestedAttribute: SubstitutionAttribute;
  originalItem: {
    dishId: string;
    name: string;
    restaurantId: string;
    restaurantName: string;
    cuisine: string;
    price: number;
    spiceLevel: number;
    etaMinutes: number;
    quantity: number;
    vegType: VegType;
    allergens: string[];
  };
  candidates: SubstitutionCandidate[];
  status: "PENDING" | "APPROVED" | "REJECTED" | "EXPIRED";
  requiresApproval: true;
  expiresAt: string;
  summary: string;
}

export interface ConversationState {
  userId: string;
  activeIntent: string | null;
  selectedRestaurantId: string | null;
  selectedDishIds: string[];
  lastCartDishIds: string[];
  diet: Diet;
  allergens: string[];
  budget: number;
  maxEta: number | null;
  preferredCuisine: string | null;
  preferredSpice: number | null;
  priorityPreset: PriorityPreset;
  previousRecommendations: Array<{
    index: number;
    dishId: string;
    name: string;
    restaurantId: string;
    restaurantName: string;
    price: number;
    spiceLevel: number;
    etaMinutes: number;
  }>;
  pendingClarification: {
    question: string;
    reason: string;
    options?: string[];
  } | null;
  pendingApproval: {
    type: "order" | "substitution" | "high_value_order";
    id: string;
    summary: string;
  } | null;
  updatedAt: string;
}

export interface ToolTraceEntry {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  result?: unknown;
  isError?: boolean;
  durationMs?: number;
  guardrailTriggered?: boolean;
}

export const CITY_CENTERS: Record<
  string,
  { lat: number; lng: number; defaultAddress: string }
> = {
  Bengaluru: {
    lat: 12.9716,
    lng: 77.5946,
    defaultAddress: "12 MG Road, Indiranagar, Bengaluru 560038",
  },
  Mumbai: {
    lat: 19.076,
    lng: 72.8777,
    defaultAddress: "44 Pali Hill, Bandra West, Mumbai 400050",
  },
  Delhi: {
    lat: 28.6139,
    lng: 77.209,
    defaultAddress: "18 Connaught Place, New Delhi 110001",
  },
  Hyderabad: {
    lat: 17.385,
    lng: 78.4867,
    defaultAddress: "27 Road No. 36, Jubilee Hills, Hyderabad 500033",
  },
  Chennai: {
    lat: 13.0827,
    lng: 80.2707,
    defaultAddress: "9 Khader Nawaz Khan Rd, Nungambakkam, Chennai 600006",
  },
  Pune: {
    lat: 18.5204,
    lng: 73.8567,
    defaultAddress: "14 Koregaon Park Lane 7, Pune 411001",
  },
};

export const HIGH_VALUE_THRESHOLD = 2000;
export const CONFIRMATION_TTL_MS = 5 * 60 * 1000;
export const SUBSTITUTION_TTL_MS = 10 * 60 * 1000;
export const DELIVERY_FEE_BASE = 29;
export const TAX_RATE = 0.05;
