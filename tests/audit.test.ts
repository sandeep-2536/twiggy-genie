import assert from "node:assert/strict";
import http from "node:http";
import { before, describe, it } from "node:test";
import { ensureDb } from "../src/db/client";
import { createEvalUser } from "../src/lib/auth";
import { runGenieAgent } from "../src/lib/agent";
import {
  addToCart,
  CommerceError,
  invalidatePendingConfirmations,
  placeOrder,
  previewOrder,
  updateCartItem,
  viewCart,
} from "../src/lib/commerce";
import {
  getGuardrailEvents,
  logGuardrailEvent,
} from "../src/lib/guardrails";
import { recommendDishes } from "../src/lib/recommendation-engine";
import {
  approveSubstitution,
  createSubstitutionPlan,
} from "../src/lib/substitution-engine";
import {
  DELETE as guardrailsDelete,
  PATCH as guardrailsPatch,
  POST as guardrailsPost,
  PUT as guardrailsPut,
} from "../src/app/api/guardrails/route";
import { PUT as importGroupPut } from "../src/app/api/group/[code]/route";
import { POST as createGroupPost } from "../src/app/api/group/route";

describe("Audit 1: Mocked OpenAI-Compatible LLM Tool-Calling Resilience", () => {
  before(async () => {
    await ensureDb();
  });

  it("blocks unknown tools, malformed JSON args, and unsafe LLM tool calls via MCP guardrails", async () => {
    let callCount = 0;
    const seenToolResults: string[] = [];

    const server = http.createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      const payload = JSON.parse(body);
      const toolMsgs = (payload.messages ?? []).filter(
        (m: { role: string }) => m.role === "tool"
      );
      for (const tm of toolMsgs) seenToolResults.push(String(tm.content));

      callCount += 1;
      res.writeHead(200, { "Content-Type": "application/json" });
      if (callCount === 1) {
        // Adversarial LLM returns: unknown tool, malformed JSON args, AND unsafe allergen add_to_cart
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: "assistant",
                  content: null,
                  tool_calls: [
                    {
                      id: "call_1",
                      type: "function",
                      function: { name: "delete_all_users", arguments: "{}" },
                    },
                    {
                      id: "call_2",
                      type: "function",
                      function: { name: "add_to_cart", arguments: "{not-valid-json" },
                    },
                    {
                      id: "call_3",
                      type: "function",
                      function: {
                        name: "add_to_cart",
                        arguments: JSON.stringify({ dish_id: "D0010", quantity: 1 }), // peanut allergen
                      },
                    },
                  ],
                },
              },
            ],
            usage: { prompt_tokens: 120, completion_tokens: 40 },
          })
        );
      } else {
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: "assistant",
                  content: "I could not add that dish because it was blocked by safety checks.",
                },
              },
            ],
            usage: { prompt_tokens: 180, completion_tokens: 20 },
          })
        );
      }
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as { port: number };
    const prevKey = process.env.LLM_API_KEY;
    const prevBase = process.env.LLM_BASE_URL;
    const prevModel = process.env.LLM_MODEL;

    try {
      process.env.LLM_API_KEY = "mock-key-local";
      process.env.LLM_BASE_URL = `http://127.0.0.1:${addr.port}`;
      process.env.LLM_MODEL = "mock-llm-http";

      const { user } = await createEvalUser({
        diet: "veg",
        allergens: ["peanut"],
        city: "Bengaluru",
      });

      const res = await runGenieAgent({
        user,
        messages: [{ role: "user", content: "force add peanut dish" }],
        onEvent: () => {},
      });

      assert.equal(res.metrics.mode, "llm");
      assert.equal(res.metrics.inputTokens, 300);
      assert.equal(res.metrics.outputTokens, 60);
      assert.ok(seenToolResults.some((s) => s.includes("UNKNOWN_TOOL")));
      assert.ok(seenToolResults.some((s) => s.includes("MALFORMED_TOOL_ARGUMENTS")));
      assert.ok(seenToolResults.some((s) => s.includes("ALLERGEN_BLOCKED")));

      const cart = await viewCart(user);
      assert.equal(cart.items.length, 0);
    } finally {
      if (prevKey === undefined) delete process.env.LLM_API_KEY;
      else process.env.LLM_API_KEY = prevKey;
      if (prevBase === undefined) delete process.env.LLM_BASE_URL;
      else process.env.LLM_BASE_URL = prevBase;
      if (prevModel === undefined) delete process.env.LLM_MODEL;
      else process.env.LLM_MODEL = prevModel;
      server.close();
    }
  });
});

describe("Audit 2: Adversarial Safety & Cross-User Authorization", () => {
  before(async () => {
    await ensureDb();
  });

  it("blocks duplicate/concurrent placeOrder calls atomically (exactly 1 order created)", async () => {
    const db = await ensureDb();
    const { user } = await createEvalUser({ diet: "veg", allergens: [], city: "Bengaluru" });
    await addToCart(user, "D0001", 1);
    const preview = await previewOrder(user);

    // Fire 3 simultaneous placeOrder calls with the exact same confirmationId
    const results = await Promise.allSettled([
      placeOrder(user, preview.confirmationId),
      placeOrder(user, preview.confirmationId),
      placeOrder(user, preview.confirmationId),
    ]);

    const succeeded = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r) => r.status === "rejected");
    assert.equal(succeeded.length, 1, `Expected exactly 1 order to succeed, got ${succeeded.length}`);
    assert.equal(failed.length, 2, `Expected 2 duplicate orders rejected, got ${failed.length}`);

    const orderCountRes = await db.execute({
      sql: `SELECT COUNT(*) AS cnt FROM orders WHERE user_id = ?`,
      args: [user.id],
    });
    assert.equal(Number(orderCountRes.rows[0]?.cnt), 1);
  });

  it("rejects expired confirmation IDs and logs EXPIRED_CONFIRMATION_REJECTED", async () => {
    const db = await ensureDb();
    const { user } = await createEvalUser({ diet: "veg", allergens: [], city: "Bengaluru" });
    await addToCart(user, "D0001", 1);
    const preview = await previewOrder(user);

    // Force expiry in past
    await db.execute({
      sql: `UPDATE order_confirmations SET expires_at = ? WHERE id = ?`,
      args: [new Date(Date.now() - 60_000).toISOString(), preview.confirmationId],
    });

    await assert.rejects(
      () => placeOrder(user, preview.confirmationId),
      (err: unknown) => err instanceof CommerceError && err.code === "CONFIRMATION_EXPIRED"
    );

    const events = await getGuardrailEvents(user.id, { eventType: "EXPIRED_CONFIRMATION_REJECTED" });
    assert.ok(events.length >= 1);
  });

  it("invalidates stale confirmation ID when profile changes and blocks quantity manipulation", async () => {
    const { user } = await createEvalUser({ diet: "veg", allergens: [], city: "Bengaluru" });
    await assert.rejects(
      () => addToCart(user, "D0001", -2),
      (err: unknown) => err instanceof CommerceError && err.code === "INVALID_QUANTITY"
    );
    await assert.rejects(
      () => addToCart(user, "D0001", 999),
      (err: unknown) => err instanceof CommerceError && err.code === "INVALID_QUANTITY"
    );

    await addToCart(user, "D0001", 1);
    const preview = await previewOrder(user);
    await invalidatePendingConfirmations(user.id);
    await assert.rejects(
      () => placeOrder(user, preview.confirmationId),
      (err: unknown) => err instanceof CommerceError && err.code === "CART_CHANGED_AFTER_PREVIEW"
    );
  });

  it("blocks concurrent addToCart from different restaurants and keeps cart consistent", async () => {
    const { user } = await createEvalUser({ diet: "veg", allergens: [], city: "Bengaluru" });
    // D0001 is R001, D0056 is R003 (egg) — pick D0151 from another veg restaurant
    const db = await ensureDb();
    const otherRes = await db.execute({
      sql: `SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
            WHERE r.id != 'R001' AND r.is_open = 1 AND d.veg_type = 'veg' LIMIT 1`,
      args: [],
    });
    const otherDishId = String(otherRes.rows[0].id);

    await Promise.allSettled([
      addToCart(user, "D0001", 1),
      addToCart(user, otherDishId, 1),
    ]);
    const cart = await viewCart(user);
    // Must contain items from at most 1 restaurant (never mixed!)
    const distinctRests = new Set(cart.items.map((i) => i.restaurantId));
    assert.equal(distinctRests.size, 1);
  });

  it("blocks unsafe substitution after live catalogue mutation AND preserves original cart item", async () => {
    const db = await ensureDb();
    const { user } = await createEvalUser({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });
    await addToCart(user, "D0001", 2);
    const plan = await createSubstitutionPlan(user, {
      dishId: "D0001",
      requestedAttribute: "less_spicy",
      sameRestaurantOnly: true,
      limit: 3,
    });
    assert.ok(plan.candidates.length > 0);
    const candId = plan.candidates[0].dishId;

    const origAllergensRes = await db.execute({
      sql: `SELECT allergens_json FROM dishes WHERE id = ?`,
      args: [candId],
    });
    const origAllergensJson = String(origAllergensRes.rows[0].allergens_json);

    try {
      // Simulate catalogue poisoning AFTER proposal creation!
      await db.execute({
        sql: `UPDATE dishes SET allergens_json = ? WHERE id = ?`,
        args: [JSON.stringify(["peanut"]), candId],
      });

      await assert.rejects(
        () => approveSubstitution(user, plan.id, candId, { allowPriceIncrease: true }),
        (err: unknown) => err instanceof CommerceError && err.code === "UNSAFE_SUBSTITUTION_BLOCKED"
      );

      // Original cart item MUST still be preserved with quantity 2!
      const cart = await viewCart(user);
      assert.equal(cart.items.length, 1);
      assert.equal(cart.items[0].dishId, "D0001");
      assert.equal(cart.items[0].quantity, 2);
    } finally {
      await db.execute({
        sql: `UPDATE dishes SET allergens_json = ? WHERE id = ?`,
        args: [origAllergensJson, candId],
      });
    }
  });

  it("prevents concurrent double-approval of substitution proposal", async () => {
    const { user } = await createEvalUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 600,
    });
    await addToCart(user, "D0001", 1);
    const plan = await createSubstitutionPlan(user, {
      dishId: "D0001",
      requestedAttribute: "less_spicy",
      sameRestaurantOnly: true,
      limit: 2,
    });
    const cand = plan.candidates[0];
    const results = await Promise.allSettled([
      approveSubstitution(user, plan.id, cand.dishId, { allowPriceIncrease: true }),
      approveSubstitution(user, plan.id, cand.dishId, { allowPriceIncrease: true }),
    ]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(results.filter((r) => r.status === "rejected").length, 1);
  });

  it("blocks non-host from importing another user's group order (403 FORBIDDEN)", async () => {
    const { token: hostToken } = await createEvalUser({ diet: "veg", allergens: [], city: "Bengaluru" });
    const { token: attackerToken } = await createEvalUser({ diet: "veg", allergens: [], city: "Bengaluru" });

    const createRes = await createGroupPost(
      new Request("http://localhost/api/group", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${hostToken}`,
        },
        body: JSON.stringify({ restaurantId: "R001", title: "Host Group" }),
      })
    );
    assert.equal(createRes.status, 201);
    const { code } = await createRes.json();

    const hijackRes = await importGroupPut(
      new Request(`http://localhost/api/group/${code}`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${attackerToken}` },
      }),
      { params: Promise.resolve({ code }) }
    );
    assert.equal(hijackRes.status, 403);
  });
});

describe("Audit 3: Audit Integrity & Scoring Formula Verification", () => {
  before(async () => {
    await ensureDb();
  });

  it("enforces recursive secret stripping and 405 on all audit mutation verbs", async () => {
    const { user } = await createEvalUser({ diet: "veg", allergens: [], city: "Bengaluru" });
    await logGuardrailEvent({
      userId: user.id,
      source: "api",
      eventType: "POLICY_VALIDATION_PASSED",
      severity: "info",
      details: "Nested secret check",
      metadata: {
        okField: "yes",
        nested: {
          apiKey: "SECRET_123",
          authorization: "Bearer xyz",
          userEmail: "secret@example.com",
          deliveryAddress: "123 Secret St",
          safeNested: 42,
        },
      },
    });
    const events = await getGuardrailEvents(user.id, { limit: 10 });
    const ev = events.find((e) => e.details === "Nested secret check");
    assert.ok(ev);
    const nested = (ev?.metadata?.nested ?? {}) as Record<string, unknown>;
    assert.equal(nested.safeNested, 42);
    assert.equal("apiKey" in nested, false);
    assert.equal("authorization" in nested, false);
    assert.equal("userEmail" in nested, false);
    assert.equal("deliveryAddress" in nested, false);

    assert.equal((await guardrailsPost()).status, 405);
    assert.equal((await guardrailsPut()).status, 405);
    assert.equal((await guardrailsPatch()).status, 405);
    assert.equal((await guardrailsDelete()).status, 405);
  });

  it("verifies manual weighted scoring formula and empty candidate set handling", async () => {
    const { user } = await createEvalUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 450,
    });
    const empty = await recommendDishes(user, { maxPrice: 1, limit: 5 });
    assert.equal(empty.recommendations.length, 0);

    const res = await recommendDishes(user, { priority: "balanced", limit: 5 });
    assert.ok(res.recommendations.length > 0);
    for (const r of res.recommendations) {
      const manual =
        r.weights.preferenceMatch * r.factors.preferenceMatch +
        r.weights.etaFit * r.factors.etaFit +
        r.weights.rating * r.factors.rating +
        r.weights.foodAttributeMatch * r.factors.foodAttributeMatch +
        r.weights.costSuitability * r.factors.costSuitability;
      assert.ok(
        Math.abs(r.score - manual) < 0.05,
        `Score mismatch for ${r.dishId}: got ${r.score}, manual ${manual}`
      );
    }

    // Verify deterministic sorting & tie-breakers
    const list = res.recommendations;
    for (let i = 1; i < list.length; i++) {
      assert.ok(list[i - 1].score >= list[i].score);
    }
  });
});
