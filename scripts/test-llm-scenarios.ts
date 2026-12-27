import fs from "node:fs";
import path from "node:path";
import { ensureDb } from "../src/db/client";
import { createEvalUser } from "../src/lib/auth";
import { detectLlmConfig, runGenieAgent, type AgentChatMessage } from "../src/lib/agent";
import { viewCart } from "../src/lib/commerce";

function loadEnvLocal() {
  for (const name of [".env.local", ".env"]) {
    const fp = path.resolve(process.cwd(), name);
    if (!fs.existsSync(fp)) continue;
    for (const line of fs.readFileSync(fp, "utf-8").split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith("#")) continue;
      const eq = t.indexOf("=");
      if (eq <= 0) continue;
      const k = t.slice(0, eq).trim();
      const v = t.slice(eq + 1).trim();
      if (!(k in process.env)) process.env[k] = v;
    }
  }
}

async function main() {
  loadEnvLocal();
  const llm = detectLlmConfig();
  if (!llm) {
    throw new Error("No LLM key loaded from .env.local!");
  }
  console.log(`\n=== Live Gemini Multi-Turn Scenarios A–H ===`);
  console.log(`Provider: ${llm.provider} | Model: ${llm.model}\n`);

  await ensureDb();
  const { user } = await createEvalUser({
    diet: "veg",
    allergens: ["peanut"],
    city: "Bengaluru",
    budget: 350,
    name: "Gemini Test User",
  });

  const turns = [
    { label: "A", prompt: "Find spicy vegetarian food under ₹300." },
    { label: "B", prompt: "Add the first recommendation." },
    { label: "C", prompt: "Make it two." },
    { label: "D", prompt: "Replace one with something less spicy." },
    { label: "E", prompt: "I have a peanut allergy. Is this dish safe?" },
    { label: "F", prompt: "Find something cheaper but keep the same delivery time." },
    { label: "G", prompt: "Show my cart and preview the order." },
    { label: "H", prompt: "Place the order." },
  ];

  const messages: AgentChatMessage[] = [];
  let pendingConfirmationId: string | null = null;
  const results: Array<Record<string, unknown>> = [];

  for (const turn of turns) {
    messages.push({ role: "user", content: turn.prompt });
    const res = await runGenieAgent({
      user,
      messages,
      pendingConfirmationId,
      onEvent: () => {},
    });
    if (res.preview?.confirmationId) {
      pendingConfirmationId = res.preview.confirmationId;
    }
    const cart = await viewCart(user);
    messages.push({ role: "assistant", content: res.reply });

    const tools = res.trace.map((t) => `${t.toolName}${t.isError ? "(ERR)" : ""}`);
    console.log(`[${turn.label}] User: "${turn.prompt}"`);
    console.log(`    Tools: [${tools.join(", ")}] | ${res.metrics.latencyMs}ms | tok=${res.metrics.inputTokens}/${res.metrics.outputTokens} | $${res.metrics.estimatedCostUsd.toFixed(6)}`);
    console.log(`    Cart: ${cart.items.map((i) => `${i.quantity}x ${i.name} (₹${i.unitPrice})`).join(", ") || "empty"} | OrderPlaced: ${res.placedOrder ? res.placedOrder.id : "NO"}`);
    console.log(`    Reply: ${res.reply.replace(/\s+/g, " ").slice(0, 220)}${res.reply.length > 220 ? "..." : ""}\n`);

    results.push({
      scenario: turn.label,
      prompt: turn.prompt,
      toolsCalled: res.trace.map((t) => t.toolName),
      toolErrors: res.trace.filter((t) => t.isError).length,
      latencyMs: res.metrics.latencyMs,
      inputTokens: res.metrics.inputTokens,
      outputTokens: res.metrics.outputTokens,
      estimatedCostUsd: res.metrics.estimatedCostUsd,
      cartItemCount: cart.itemCount,
      cartTotal: cart.total,
      previewConfirmationIssued: Boolean(res.preview?.confirmationId),
      orderPlaced: res.placedOrder?.id ?? null,
      replyPreview: res.reply.slice(0, 300),
    });
  }

  fs.mkdirSync(path.resolve(process.cwd(), "evals"), { recursive: true });
  fs.writeFileSync(
    path.resolve(process.cwd(), "evals", "live-scenarios-a-h.json"),
    JSON.stringify({ timestamp: new Date().toISOString(), provider: llm.provider, model: llm.model, results }, null, 2)
  );
  console.log("Saved live A–H results to evals/live-scenarios-a-h.json\n");
}

main().catch((err) => {
  console.error("Live scenarios failed:", err);
  process.exit(1);
});
