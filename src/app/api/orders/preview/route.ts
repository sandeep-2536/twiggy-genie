import { NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/auth";
import { CommerceError, previewOrder } from "@/lib/commerce";

export async function POST(req: Request) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  try {
    const preview = await previewOrder(user, "api");
    return NextResponse.json(preview);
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
