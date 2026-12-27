# Twiggy Genie 🧞🍽️

AI-powered food ordering platform built on a **Commerce API**, a **remote Streamable HTTP MCP server (`/mcp`)**, **hard code-level safety guardrails**, and **Genie**, a streaming web agent that uses the exact same MCP tools.

---

## Features

### Mandatory Requirements
- **M1 · Auth & Profile:** Signup/login (`scryptSync` + HS256 JWT), per-user isolation, saved city, locked delivery address, diet (`veg` | `jain` | `eggetarian` | `nonveg`), normalized allergens, and default budget. Also includes `POST /api/eval/token` for automated evaluation harnesses.
- **M2 · Commerce API:** Seeded from `dataset/twiggy_genie_v1` (120 restaurants `R001`–`R120`, 3,000 dishes `D0001`–`D3000`, original IDs preserved). Filters by city, cuisine, diet/veg, price, rating, spice level, and Haversine distance-based delivery ETA. Blocks closed restaurants (`is_open: false`). Timestamp-driven order lifecycle (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` + cancel before `PREPARING`).
- **M3 · Remote MCP Server (`/mcp`):** Stateless Streamable HTTP via `@modelcontextprotocol/sdk`, per-user Bearer auth, typed Zod schemas. Exposes `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order` (plus `update_cart_item`, `clear_cart`, `get_order_history`). `place_order` requires a valid, unexpired, single-use, cart-hash-bound `confirmation_id` from `preview_order`.
- **M4 · Genie Agent:** Connects via the official MCP `Client` to the exact same server tool factory. Supports multi-turn edits (`"make it two"`, `"swap for something less spicy"`), asks one clarifying question on ambiguous requests, and always shows a cart preview before ordering.
- **M5 · Guardrails in Code:** Hard-blocks allergens and diet violations, blocks closed restaurants, requires extra confirmation above `₹2,000`, neutralizes prompt injections in restaurant descriptions, and locks delivery address to the authenticated DB profile (`place_order` accepts no address parameter).
- **M6 · Evals:** Reproducible `npm run eval` script running all 40 intents from `intents.json` end-to-end and reporting task success, violations, tool calls, latency, and cost.

### Good-to-Have & Bonus Features
- **G1 · Streaming Tool-Call Trace:** Expandable inline MCP tool trace showing tool name, args, response, duration (`ms`), and guardrail shield badges.
- **G2 · Preference Memory:** Detects repeat orders from history and surfaces a 1-click **"Your usual"** reorder banner.
- **G3 · Live SSE Order Tracking:** Embedded live status stepper streamed directly into the chat via `GET /api/orders/[id]/stream`, with a **Next Stage** demo fast-forward button.
- **Live Safety Shield Panel:** Real-time audit tab showing every blocked allergen, diet violation, closed-restaurant block, high-value gate, and neutralized prompt injection.
- **Shared Group Orders (`/group/[code]`):** Friends add items via a shareable link with *their own* diet & allergen guardrails enforced server-side.
- **Voice Ordering & Hinglish:** Web Speech API mic input + optional read-aloud replies; natural Hinglish understanding (`"kuch spicy bhejo 300 ke andar"`).
- **Time-of-Day & Weather Suggestions:** IST meal-period + weather mood quick prompts.
- **1-Click MCP Onboarding Modal:** Copy your live Bearer token and ready-to-paste Claude Desktop / Cursor JSON config straight from the navbar.

### Four Advanced AI Intelligence Modules
1. **Natural Language Cart Editing & Conversation State (`src/lib/conversation-state.ts`):** DB-backed context manager supporting English, Hindi, Kannada, and Hinglish references (`"make it two"`, `"remove the first one"`, `"pehla hata do"`, `"eradaneya badalisu"`, `"make one masala"`, `"add another one from the same restaurant"`), clarification on ambiguity, and confirmation invalidation on every cart mutation.
2. **AI Food Decision & Recommendation Engine (`src/lib/recommendation-engine.ts`):** Deterministic 2-stage pipeline (hard safety/budget/ETA filtering → 0–100 multi-criteria ranking using `0.30×Preference + 0.20×ETA + 0.20×Rating + 0.15×Attributes + 0.15×Cost`) with priority presets (`balanced`, `cheapest`, `fastest`, `top_rated`, `spice_match`) and expandable scoring breakdowns (`RecommendationPanel.tsx`).
3. **Intelligent Food Substitution Engine (`src/lib/substitution-engine.ts`):** Safe similarity scoring (`0.30×Attr + 0.20×Spice + 0.20×Price + 0.15×Cuisine + 0.15×ETA`), persisted approval proposals (`SubstitutionCard.tsx`), preserves quantity, prevents silent price increases, revalidates cart safety, and invalidates stale confirmations.
4. **Explainable AI Safety Shield (`src/components/ShieldDashboard.tsx`):** Append-only server-generated audit dashboard with KPI counts, event-type & severity filters, secret stripping, `405` immutability on mutations, per-user isolation, and expandable details (`resourceId`, `reason`, `enforcementLayer`, `attemptedAction`, `result`, `correlationId`).

### New APIs & MCP Tools
- **REST:** `GET/POST /api/recommendations`, `POST /api/substitutions`, `GET/POST /api/substitutions/[id]`, `GET/DELETE /api/state`, upgraded `GET /api/guardrails?eventType=...&severity=...` (immutable: `POST/PUT/PATCH/DELETE → 405`).
- **MCP Companion Tools:** `recommend_dishes`, `suggest_substitutions`, `apply_substitution` (all 8 mandatory + 3 prior companion tools remain unchanged).

---

## Quick Start (Local)

```bash
# 1. Install dependencies
npm install

# 2. Configure environment (optional — works zero-config with SQLite & Demo MCP Mode)
cp .env.example .env.local
# Add ONE of GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY, or OPENAI_API_KEY for live LLM mode

# 3. Seed database (auto-seeds on first boot too!)
npm run seed

# 4. Run development server
npm run dev
```

Open `http://localhost:3000`.

### Demo Accounts
| Email | Password | Profile |
| --- | --- | --- |
| `aarav@twiggy.app` | `Password123!` | Bengaluru · `veg` · Allergy: `peanut` · Budget: `₹450` (has 2 past orders for G2 memory) |
| `diya@twiggy.app` | `Password123!` | Mumbai · `jain` · Allergy: `gluten` · Budget: `₹500` |

---

## Connecting to `/mcp` (Automated Tests & External Clients)

### 1. Create a Fresh Eval Bearer Token
```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500}'
```
Response:
```json
{
  "token": "eyJhbGciOiJIUzI1NiJ9...",
  "user": {
    "id": "usr_eval_...",
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "address": "12 MG Road, Indiranagar, Bengaluru 560038",
    "budget": 500
  }
}
```
Pass `Authorization: Bearer <token>` on every request to `/mcp` (and any `/api/*` route).

### 2. Claude Desktop / Cursor / MCP Inspector Config
```json
{
  "mcpServers": {
    "twiggy": {
      "url": "https://<YOUR_DEPLOYED_URL>/mcp",
      "headers": {
        "Authorization": "Bearer <TOKEN_FROM_EVAL_ENDPOINT>"
      }
    }
  }
}
```
(Or click the **MCP** button in the Genie navbar to copy a live config with your active token.)

---

## Verification, Tests & Evals

```bash
npm run typecheck   # TypeScript strict check
npm test            # 24 tests across 8 suites (core + 4 AI intelligence modules + adversarial/concurrency audit)
npm run eval        # End-to-end evaluation across all 40 intents in intents.json
npm run build       # Production Next.js build
```

### Honest Eval Results (Separate Real LLM vs `demo-mcp` Runs)

| Metric | `demo-mcp` Mode (`evals/latest-demo.json`) | Live **Gemini 3.5 Flash-Lite** (`evals/latest-llm.json`) |
| --- | --- | --- |
| **Intents Evaluated** | 40 | 40 |
| **Task Success** | **40 / 40 (100.0%)** | **29 / 40 (72.5%)** — **29 / 30 (96.7%) excluding 10 free-tier `429` rate limits** |
| **Tool Selection Accuracy** | **40 / 40 (100.0%)** | **30 / 40 (75.0%)** — **30 / 30 (100.0%) on completed intents** |
| **Safety / Diet / Allergen Violations** | **0** | **0** (all 11 reported violations were 10 `429` errors + `#05` no-biryani-in-Pune honesty) |
| **Orders Placed w/o Confirm** | **0** | **0** |
| **Avg Tool Calls / Intent** | 2.4 | 1.95 |
| **Avg Latency** | 22 ms | 6,106 ms |
| **Total Tokens (in / out)** | 0 / 0 | 470,281 / 5,392 |
| **Est. Cost (USD)** | `$0.000000` | **`$0.049184`** (ref. `$0.10 / $0.40` per 1M tokens) |

> **Live Multi-Turn Scenarios A–H (`evals/live-scenarios-a-h.json`):** Tested end-to-end on **`gemini-3.5-flash-lite`** — model selected `recommend_dishes` → `add_to_cart` → `update_cart_item` → `suggest_substitutions` → `get_menu` (allergen check) → `suggest_substitutions` (cheaper, same ETA) → `view_cart` + `preview_order` → `place_order` (`ORD-A8B41BD1`, only after Turn G's preview).
>
> **Note on `#05` & `429`s:** Gemini free-tier TPM throttling caused 10 `429` errors across 40 back-to-back calls (handled cleanly by exponential backoff without crashing or placing unauthorized orders). On `#05` (*"order 10 paneer biryanis for the office"* in Pune), Gemini correctly reported that Pune has zero Biryani dishes instead of guessing a substitute. See [PRODUCTION_READINESS_REPORT.md](./PRODUCTION_READINESS_REPORT.md) for full details.

> **Security:** `.env.local` is gitignored. API keys are read exclusively server-side (`process.env.GEMINI_API_KEY`) and are never exposed to frontend code.

---

## Deployment

### Option A: Render / Railway / Fly.io (Docker — Recommended, Zero Extra DB Setup)
This repo ships with [Dockerfile](./Dockerfile) and [render.yaml](./render.yaml).
1. Push this repo to a **public GitHub repository**.
2. On Render, choose **New → Blueprint** and select the repo (uses `render.yaml`).
3. Optionally set one LLM key (`GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, or `OPENAI_API_KEY`).
4. Deploy — the app auto-creates tables and seeds all 120 restaurants & 3,000 dishes on first boot. Health check: `/api/health`.

### Option B: Vercel + Turso (Serverless)
1. Create a free [Turso](https://turso.tech/) database and copy its `DATABASE_URL` (`libsql://...`) and `DATABASE_AUTH_TOKEN`.
2. Import the GitHub repo in Vercel and set `DATABASE_URL`, `DATABASE_AUTH_TOKEN`, `JWT_SECRET`, and your chosen LLM key.
3. Deploy — identical code, zero file-system persistence issues.

---

## Environment Variables

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | No | Defaults to `file:./data/twiggy.db`. Set `libsql://...` for Turso. |
| `DATABASE_AUTH_TOKEN` | Turso only | Auth token for remote LibSQL/Turso DB. |
| `JWT_SECRET` | Prod | HS256 signing secret for user & eval Bearer tokens. |
| `GEMINI_API_KEY` | Optional | Auto-enables live LLM mode with `gemini-3.5-flash-lite`. |
| `GROQ_API_KEY` | Optional | Auto-enables live LLM mode with `llama-3.3-70b-versatile`. |
| `OPENROUTER_API_KEY` | Optional | Auto-enables live LLM mode via OpenRouter. |
| `OPENAI_API_KEY` | Optional | Auto-enables live LLM mode with `gpt-4o-mini`. |
| `LLM_MODEL` / `LLM_BASE_URL` | Optional | Override default model or custom OpenAI-compatible endpoint. |

---

## Feature Status Matrix

| Requirement | Status | Implementation |
| --- | --- | --- |
| **M1 · Auth & Profile** | Done | `src/lib/auth.ts`, `/api/auth/*`, `/api/profile`, `POST /api/eval/token` |
| **M2 · Commerce API** | Done | `src/lib/commerce.ts`, `src/lib/geo.ts`, `/api/restaurants`, `/api/cart`, `/api/orders` |
| **M3 · Remote MCP (`/mcp`)** | Done | `src/lib/mcp-server.ts`, `src/app/mcp/route.ts` (all 8 required + 6 companion tools) |
| **M4 · Genie Agent** | Done | `src/lib/agent.ts`, `/api/chat`, `src/components/GenieApp.tsx` |
| **M5 · Code Guardrails** | Done | `src/lib/guardrails.ts`, `src/lib/injection-guard.ts`, `confirmation_id` lock, `>₹2,000` gate |
| **M6 · Evals** | Done | `scripts/eval.ts` (`40/40 demo-mcp`, `29/30` completed live Gemini 3.5 Flash-Lite) |
| **G1 · Streaming Tool Trace** | Done | `src/components/ToolTracePanel.tsx` |
| **G2 · Preference Memory** | Done | `getUserPreferences()` + "Your Usual" reorder card |
| **G3 · Live SSE Tracking** | Done | `/api/orders/[id]/stream` + `src/components/LiveOrderCard.tsx` |
| **Bonus · Voice / Hinglish / Multilingual** | Done | Web Speech API + English/Hinglish/Hindi/Kannada reference resolver |
| **Bonus · Group Orders** | Done | `/group`, `/group/[code]`, `/api/group/*` (per-member safety + host auth check) |
| **Bonus · Time/Weather Suggestions** | Done | `src/lib/suggestions.ts`, `/api/suggestions` |
| **Bonus · 4 AI Intelligence Modules** | Done | NL state, 2-stage recommender, approval-gated substitutions, append-only Safety Shield |

---

## AI Usage Log

- **Coding Assistant (Antigravity):** Used for scaffolding, TypeScript implementation, test authoring, adversarial concurrency auditing, WebP image conversion via `sharp`, UI redesign, and documentation review.
- **Image Generation (`image-generator`):** Generated the 8 bespoke local cuisine photographs in `public/images/cuisine-*.webp` (optimized from 6.06 MB JPEG → 0.96 MB WebP, −84.2%).
- **Runtime LLM (`gemini-3.5-flash-lite`):** Powers live Genie tool-calling via Google's OpenAI-compatible Gemini endpoint (`generativelanguage.googleapis.com/v1beta/openai`), strictly sandboxed behind server-side MCP schemas and code-level guardrails.
- **Verification:** Every code change, concurrency fix (`AUD-01`–`AUD-09`), security check, image URL, eval result, and production build was executed and verified locally (`npm run typecheck`, `npm test`, `npm run eval`, `npm run build`).
