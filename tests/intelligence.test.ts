import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { ensureDb } from "../src/db/client";
import { createEvalUser } from "../src/lib/auth";
import { runGenieAgent } from "../src/lib/agent";
import {
  addToCart,
  CommerceError,
  placeOrder,
  previewOrder,
  viewCart,
} from "../src/lib/commerce";
import {
  getConversationState,
  resolveDishReference,
  saveConversationState,
  syncStateWithCart,
} from "../src/lib/conversation-state";
import {
  checkDishSafety,
  getGuardrailEvents,
  getGuardrailSummary,
  logGuardrailEvent,
} from "../src/lib/guardrails";
import { recommendDishes } from "../src/lib/recommendation-engine";
import {
  approveSubstitution,
  createSubstitutionPlan,
  rejectSubstitution,
} from "../src/lib/substitution-engine";
import { GET as getGuardrailsRoute, DELETE as deleteGuardrailsRoute } from "../src/app/api/guardrails/route";

describe("Module 1: Natural Language Intelligence & Conversation State", () => {
  before(async () => {
    await ensureDb();
  });

  it("resolves positional, named, multilingual, and ambiguous references accurately", async () => {
    const { user } = await createEvalUser({ diet: "veg", allergens: [], city: "Bengaluru" });
    await addToCart(user, "D0001", 1); // Mysore Masala Dosa
    await addToCart(user, "D0005", 1); // Idli Sambar
    const cart = await viewCart(user);
    const state = syncStateWithCart(await getConversationState(user), cart);
    await saveConversationState(state);

    const first = resolveDishReference("remove the first one", cart, state);
    assert.equal(first.dishId, "D0001");
    assert.equal(first.ambiguous, false);

    const second = resolveDishReference("replace the second dish with something cheaper", cart, state);
    assert.equal(second.dishId, "D0005");
    assert.equal(second.ambiguous, false);

    const hindiFirst = resolveDishReference("pehla hata do", cart, state);
    assert.equal(hindiFirst.dishId, "D0001");

    const kannadaSecond = resolveDishReference("eradaneya badalisu", cart, state);
    assert.equal(kannadaSecond.dishId, "D0005");

    const ambig = resolveDishReference("replace that with something cheaper", cart, state);
    assert.equal(ambig.ambiguous, true);
  });

  it("persists state across turns and handles remove/make-it-two/clarification", async () => {
    const { user } = await createEvalUser({ diet: "veg", allergens: [], city: "Bengaluru" });

    // Empty cart "make it two" asks clarifying question
    const emptyTurn = await runGenieAgent({
      user,
      messages: [{ role: "user", content: "make it two" }],
      onEvent: () => {},
    });
    assert.ok(emptyTurn.reply.toLowerCase().includes("empty"));

    // Add item, then update qty to 2, then remove first item
    await addToCart(user, "D0001", 1);
    await runGenieAgent({
      user,
      messages: [{ role: "user", content: "make it two" }],
      onEvent: () => {},
    });
    let cart = await viewCart(user);
    assert.equal(cart.items[0].quantity, 2);

    await runGenieAgent({
      user,
      messages: [{ role: "user", content: "remove the first one" }],
      onEvent: () => {},
    });
    cart = await viewCart(user);
    assert.equal(cart.items.length, 0);
  });
});

describe("Module 2: AI Food Decision & Recommendation Engine", () => {
  before(async () => {
    await ensureDb();
  });

  it("strictly excludes diet/allergen violations, closed restaurants, budget and ETA breaches", async () => {
    const { user: vegPeanut } = await createEvalUser({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 350,
    });
    const res = await recommendDishes(vegPeanut, {
      maxPrice: 300,
      maxEta: 45,
      limit: 10,
    });
    assert.ok(res.recommendations.length > 0);
    for (const r of res.recommendations) {
      assert.equal(r.vegType, "veg");
      assert.ok(!r.allergens.includes("peanut"));
      assert.ok(r.price <= 300);
      assert.ok(r.etaMinutes <= 45);
      assert.ok(r.score >= 0 && r.score <= 100);
      assert.ok(r.explanation.includes(r.dishId));
    }

    // Jain user gets ONLY verified Jain-friendly dishes
    const { user: jain } = await createEvalUser({
      diet: "jain",
      allergens: ["gluten"],
      city: "Mumbai",
      budget: 500,
    });
    const jainRes = await recommendDishes(jain, { limit: 10 });
    assert.ok(jainRes.recommendations.length > 0);
    for (const r of jainRes.recommendations) {
      assert.equal(r.vegType, "veg");
      assert.equal(r.jainFriendly, true);
      assert.ok(!r.allergens.includes("gluten"));
    }
  });

  it("produces deterministic rankings and reacts to priority changes", async () => {
    const { user } = await createEvalUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });
    const run1 = await recommendDishes(user, { priority: "balanced", limit: 6 });
    const run2 = await recommendDishes(user, { priority: "balanced", limit: 6 });
    assert.deepEqual(
      run1.recommendations.map((r) => ({ id: r.dishId, score: r.score })),
      run2.recommendations.map((r) => ({ id: r.dishId, score: r.score }))
    );

    const cheap = await recommendDishes(user, { priority: "cheapest", limit: 6 });
    const fast = await recommendDishes(user, { priority: "fastest", limit: 6 });
    assert.equal(cheap.priorityPreset, "cheapest");
    assert.equal(fast.priorityPreset, "fastest");
    assert.ok(cheap.recommendations[0].factors.costSuitability >= cheap.recommendations[cheap.recommendations.length - 1].factors.costSuitability - 25);
  });

  it("never treats unknown allergen metadata as safe for allergy-sensitive users", () => {
    const result = checkDishSafety(
      {
        name: "Mystery Curry",
        vegType: "veg",
        jainFriendly: true,
        allergens: null,
        allergenMetadataKnown: false,
      },
      { diet: "veg", allergens: ["peanut"] }
    );
    assert.equal(result.safe, false);
    assert.equal(result.unknownAllergenInfo, true);
  });
});

describe("Module 3: Intelligent Food Substitution Engine", () => {
  before(async () => {
    await ensureDb();
  });

  it("ranks safe alternatives, preserves quantity, requires approval, and invalidates stale confirmations", async () => {
    const { user } = await createEvalUser({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 600,
    });

    // D0001 is Mysore Masala Dosa (veg, spice 4, ₹343, R001)
    await addToCart(user, "D0001", 2);
    const preview = await previewOrder(user);

    const plan = await createSubstitutionPlan(user, {
      dishId: "D0001",
      requestedAttribute: "less_spicy",
      limit: 3,
    });

    assert.equal(plan.status, "PENDING");
    assert.equal(plan.requiresApproval, true);
    assert.equal(plan.originalItem.quantity, 2);
    assert.ok(plan.candidates.length > 0);
    for (const c of plan.candidates) {
      assert.equal(c.vegType, "veg");
      assert.ok(!c.allergens.includes("peanut"));
      assert.ok(c.spiceLevel < 4);
    }

    // Rejecting leaves cart completely unchanged
    const planToReject = await createSubstitutionPlan(user, {
      dishId: "D0001",
      requestedAttribute: "cheaper",
      limit: 2,
    });
    const afterReject = await rejectSubstitution(user, planToReject.id);
    assert.equal(afterReject.plan.status, "REJECTED");
    assert.equal(afterReject.cart.items[0].dishId, "D0001");
    assert.equal(afterReject.cart.items[0].quantity, 2);

    // Approving an unlisted/unsafe dish ID is hard-blocked
    await assert.rejects(
      () => approveSubstitution(user, plan.id, "D0010"), // peanut dish
      (err: unknown) => err instanceof CommerceError && err.code === "UNSAFE_SUBSTITUTION_BLOCKED"
    );

    // Approving a valid safe candidate updates cart, preserves qty=2, and invalidates old confirmation
    const chosen = plan.candidates.find((c) => !c.increasesTotal) ?? plan.candidates[0];
    const afterApprove = await approveSubstitution(user, plan.id, chosen.dishId, {
      allowPriceIncrease: chosen.increasesTotal,
    });
    assert.equal(afterApprove.plan.status, "APPROVED");
    assert.equal(afterApprove.cart.items[0].dishId, chosen.dishId);
    assert.equal(afterApprove.cart.items[0].quantity, 2);

    await assert.rejects(
      () => placeOrder(user, preview.confirmationId),
      (err: unknown) => err instanceof CommerceError && err.code === "CART_CHANGED_AFTER_PREVIEW"
    );
  });
});

describe("Module 4: Explainable AI Safety Shield", () => {
  before(async () => {
    await ensureDb();
  });

  it("records structured append-only events with per-user isolation and strips secrets", async () => {
    const { user: u1 } = await createEvalUser({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const { user: u2 } = await createEvalUser({ diet: "veg", allergens: [], city: "Mumbai" });

    // Trigger allergen block
    await assert.rejects(() => addToCart(u1, "D0010", 1, { source: "api" }));
    // Trigger log secret stripping
    await logGuardrailEvent({
      userId: u1.id,
      source: "api",
      eventType: "POLICY_VALIDATION_PASSED",
      severity: "info",
      details: "Test check",
      metadata: { token: "SECRET_TOKEN_SHOULD_NOT_APPEAR", safeKey: "ok" },
    });

    const u1Events = await getGuardrailEvents(u1.id, { limit: 20 });
    const u1Summary = await getGuardrailSummary(u1.id);
    assert.ok(u1Summary.blockedAllergens >= 1);
    assert.ok(u1Summary.passedValidations >= 1);
    const allergenEv = u1Events.find((e) => e.eventType === "ALLERGEN_VIOLATION_BLOCKED");
    assert.ok(allergenEv);
    assert.equal(allergenEv?.enforcementLayer, "Commerce API");
    assert.equal(allergenEv?.attemptedAction, "ADD_TO_CART");
    assert.equal(allergenEv?.result, "rejected");

    const secretEv = u1Events.find((e) => e.details === "Test check");
    assert.ok(!("token" in (secretEv?.metadata ?? {})));

    // Cross-user isolation
    const u2Events = await getGuardrailEvents(u2.id, { limit: 20 });
    assert.equal(u2Events.filter((e) => e.userId === u1.id).length, 0);

    // HTTP DELETE must be rejected (405 append-only)
    const delRes = await deleteGuardrailsRoute();
    assert.equal(delRes.status, 405);
    const unauthGet = await getGuardrailsRoute(new Request("http://localhost/api/guardrails"));
    assert.equal(unauthGet.status, 401);
  });
});
