import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthUserFromRequest } from "@/lib/auth";
import { CommerceError } from "@/lib/commerce";
import {
  getConversationState,
  saveConversationState,
  syncStateWithCart,
} from "@/lib/conversation-state";
import {
  approveSubstitution,
  getSubstitutionPlan,
  rejectSubstitution,
} from "@/lib/substitution-engine";

const ActionSchema = z.object({
  action: z.enum(["approve", "reject"]),
  candidateDishId: z.string().optional(),
  allowPriceIncrease: z.boolean().optional(),
});

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  try {
    const { id } = await context.params;
    const plan = await getSubstitutionPlan(user, id);
    return NextResponse.json({ plan });
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json({ error: err.code, message: err.message }, { status: err.httpStatus });
    }
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  try {
    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));
    const parsed = ActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "INVALID_INPUT", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    if (parsed.data.action === "reject") {
      const result = await rejectSubstitution(user, id);
      const state = await getConversationState(user);
      await saveConversationState({ ...state, pendingApproval: null });
      return NextResponse.json(result);
    }

    if (!parsed.data.candidateDishId) {
      return NextResponse.json(
        { error: "CANDIDATE_REQUIRED", message: "candidateDishId is required to approve a substitution." },
        { status: 400 }
      );
    }

    const result = await approveSubstitution(user, id, parsed.data.candidateDishId, {
      allowPriceIncrease: parsed.data.allowPriceIncrease,
    });
    const state = await getConversationState(user);
    await saveConversationState({
      ...syncStateWithCart(state, result.cart),
      pendingApproval: null,
    });
    return NextResponse.json(result);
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
