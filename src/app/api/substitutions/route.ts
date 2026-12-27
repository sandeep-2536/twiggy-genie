import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthUserFromRequest } from "@/lib/auth";
import { CommerceError } from "@/lib/commerce";
import { getConversationState, saveConversationState } from "@/lib/conversation-state";
import { createSubstitutionPlan } from "@/lib/substitution-engine";

const CreateSubSchema = z.object({
  dishId: z.string().min(1),
  trigger: z
    .enum(["USER_REQUEST", "DISH_UNAVAILABLE", "RESTAURANT_UNAVAILABLE", "CONSTRAINT_CHANGE"])
    .optional(),
  requestedAttribute: z
    .enum([
      "cheaper",
      "less_spicy",
      "spicier",
      "faster",
      "higher_rated",
      "similar",
      "jain",
      "allergen_safe",
    ])
    .optional(),
  maxPrice: z.number().positive().optional(),
  maxEta: z.number().positive().optional(),
  sameRestaurantOnly: z.boolean().optional(),
  limit: z.number().int().min(1).max(6).optional(),
});

export async function POST(req: Request) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  try {
    const body = await req.json().catch(() => ({}));
    const parsed = CreateSubSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "INVALID_INPUT", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const plan = await createSubstitutionPlan(user, parsed.data);
    const state = await getConversationState(user);
    await saveConversationState({
      ...state,
      pendingApproval: {
        type: "substitution",
        id: plan.id,
        summary: plan.summary,
      },
    });

    return NextResponse.json({ plan }, { status: 201 });
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json(
        { error: err.code, message: err.message, ...err.details },
        { status: err.httpStatus }
      );
    }
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
