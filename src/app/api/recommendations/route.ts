import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthUserFromRequest } from "@/lib/auth";
import {
  getConversationState,
  saveConversationState,
  syncStateWithRecommendations,
} from "@/lib/conversation-state";
import { recommendDishes } from "@/lib/recommendation-engine";
import type { PriorityPreset } from "@/lib/types";

const RecommendSchema = z.object({
  query: z.string().optional(),
  city: z.string().optional(),
  cuisine: z.string().optional(),
  maxPrice: z.number().positive().optional(),
  maxEta: z.number().positive().optional(),
  targetSpice: z.number().min(0).max(5).optional(),
  minSpice: z.number().min(0).max(5).optional(),
  maxSpice: z.number().min(0).max(5).optional(),
  priority: z
    .enum(["balanced", "cheapest", "fastest", "top_rated", "spice_match"])
    .optional(),
  weights: z
    .object({
      preferenceMatch: z.number().min(0).optional(),
      etaFit: z.number().min(0).optional(),
      rating: z.number().min(0).optional(),
      foodAttributeMatch: z.number().min(0).optional(),
      costSuitability: z.number().min(0).optional(),
    })
    .optional(),
  restaurantId: z.string().optional(),
  limit: z.number().int().min(1).max(20).optional(),
});

export async function GET(req: Request) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const sp = new URL(req.url).searchParams;
  const priority = (sp.get("priority") as PriorityPreset) || "balanced";
  const data = await recommendDishes(user, {
    query: sp.get("q") || sp.get("query") || undefined,
    city: sp.get("city") || undefined,
    cuisine: sp.get("cuisine") || undefined,
    maxPrice: sp.get("maxPrice") ? Number(sp.get("maxPrice")) : undefined,
    maxEta: sp.get("maxEta") ? Number(sp.get("maxEta")) : undefined,
    targetSpice: sp.get("targetSpice") ? Number(sp.get("targetSpice")) : undefined,
    priority,
    limit: sp.get("limit") ? Number(sp.get("limit")) : 6,
  });

  const state = await getConversationState(user);
  await saveConversationState(
    syncStateWithRecommendations(state, data.recommendations, data.priorityPreset)
  );

  return NextResponse.json(data);
}

export async function POST(req: Request) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const parsed = RecommendSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "INVALID_INPUT", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const data = await recommendDishes(user, parsed.data);
  const state = await getConversationState(user);
  await saveConversationState(
    syncStateWithRecommendations(state, data.recommendations, data.priorityPreset)
  );

  return NextResponse.json(data);
}
