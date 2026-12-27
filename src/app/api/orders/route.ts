import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthUserFromRequest } from "@/lib/auth";
import { CommerceError, getOrderHistory, placeOrder } from "@/lib/commerce";

const PlaceSchema = z.object({
  confirmationId: z.string().min(1),
  confirmHighValue: z.boolean().optional(),
});

export async function GET(req: Request) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  const orders = await getOrderHistory(user, 25);
  return NextResponse.json({ orders });
}

export async function POST(req: Request) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  try {
    const body = await req.json().catch(() => ({}));
    const parsed = PlaceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "CONFIRMATION_REQUIRED", message: "confirmationId from preview_order is required." },
        { status: 400 }
      );
    }
    const order = await placeOrder(user, parsed.data.confirmationId, {
      confirmHighValue: parsed.data.confirmHighValue,
      source: "api",
    });
    return NextResponse.json({ order }, { status: 201 });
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
