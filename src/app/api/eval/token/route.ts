import { NextResponse } from "next/server";
import { z } from "zod";
import { createEvalUser } from "@/lib/auth";

const EvalTokenSchema = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).default("veg"),
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1).default("Bengaluru"),
  budget: z.number().positive().optional(),
  name: z.string().optional(),
  address: z.string().optional(),
});

/**
 * Automated evaluation token endpoint (per problem statement):
 * POST /api/eval/token
 * Body: { "diet": "veg" | "jain" | "eggetarian" | "nonveg", "allergens": [...], "city": "...", "budget": 500 }
 * Creates a fresh isolated user with that profile and returns { "token": "...", "user": { ... } }.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const parsed = EvalTokenSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "INVALID_PROFILE",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const { user, token } = await createEvalUser(parsed.data);
    return NextResponse.json(
      {
        token,
        user: {
          id: user.id,
          diet: user.diet,
          allergens: user.allergens,
          city: user.city,
          address: user.address,
          budget: user.defaultBudget,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("eval/token error:", err);
    return NextResponse.json(
      { error: "INTERNAL_ERROR", message: "Could not create eval user token." },
      { status: 500 }
    );
  }
}
