import { NextResponse } from "next/server";
import { z } from "zod";
import { ensureDb } from "@/db/client";
import {
  getAuthUserFromRequest,
  getUserById,
  normalizeAllergens,
  normalizeDiet,
  resolveCityCoords,
  signToken,
} from "@/lib/auth";
import { getUserPreferences, invalidatePendingConfirmations } from "@/lib/commerce";
import { getGuardrailEvents } from "@/lib/guardrails";

const UpdateProfileSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  address: z.string().min(3).max(240).optional(),
  city: z.string().min(2).max(60).optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  allergens: z.array(z.string()).optional(),
  defaultBudget: z.number().positive().max(100000).optional(),
});

export async function GET(req: Request) {
  const user = await getAuthUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  const [preferences, guardrailEvents, freshToken] = await Promise.all([
    getUserPreferences(user),
    getGuardrailEvents(user.id, 30),
    signToken(user),
  ]);
  return NextResponse.json({
    user,
    token: freshToken,
    preferences,
    guardrailEvents,
  });
}

export async function PUT(req: Request) {
  const user = await getAuthUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const parsed = UpdateProfileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "INVALID_INPUT", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const db = await ensureDb();
  const nextCityInfo = parsed.data.city
    ? resolveCityCoords(parsed.data.city)
    : { city: user.city, lat: user.lat, lng: user.lng, defaultAddress: user.address };
  const nextAddress = parsed.data.address?.trim() ?? (parsed.data.city && parsed.data.city !== user.city ? nextCityInfo.defaultAddress : user.address);
  const nextDiet = parsed.data.diet ? normalizeDiet(parsed.data.diet) : user.diet;
  const nextAllergens = parsed.data.allergens
    ? normalizeAllergens(parsed.data.allergens)
    : user.allergens;
  const nextBudget = parsed.data.defaultBudget ?? user.defaultBudget;
  const nextName = parsed.data.name?.trim() ?? user.name;

  await db.execute({
    sql: `UPDATE users
          SET name = ?, address = ?, city = ?, lat = ?, lng = ?, diet = ?, allergens_json = ?, default_budget = ?
          WHERE id = ?`,
    args: [
      nextName,
      nextAddress,
      nextCityInfo.city,
      nextCityInfo.lat,
      nextCityInfo.lng,
      nextDiet,
      JSON.stringify(nextAllergens),
      nextBudget,
      user.id,
    ],
  });

  await invalidatePendingConfirmations(user.id);
  const updated = await getUserById(user.id);
  return NextResponse.json({ user: updated });
}
