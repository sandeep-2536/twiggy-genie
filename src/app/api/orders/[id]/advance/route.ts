import { NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/auth";
import { CommerceError, advanceOrderStage } from "@/lib/commerce";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  try {
    const { id } = await context.params;
    const order = await advanceOrderStage(user, id);
    return NextResponse.json({ order });
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json({ error: err.code, message: err.message }, { status: err.httpStatus });
    }
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
