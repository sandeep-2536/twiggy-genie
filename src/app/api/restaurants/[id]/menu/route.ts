import { NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/auth";
import { CommerceError, getMenu } from "@/lib/commerce";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  try {
    const { id } = await context.params;
    const url = new URL(req.url);
    const sp = url.searchParams;
    const data = await getMenu(user, id, {
      safeOnly: sp.get("safeOnly") === "true",
      maxPrice: sp.get("maxPrice") ? Number(sp.get("maxPrice")) : undefined,
      maxEta: sp.get("maxEta") ? Number(sp.get("maxEta")) : undefined,
      minSpice: sp.get("minSpice") ? Number(sp.get("minSpice")) : undefined,
      maxSpice: sp.get("maxSpice") ? Number(sp.get("maxSpice")) : undefined,
      query: sp.get("q") || undefined,
      source: "api",
    });
    return NextResponse.json(data);
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json({ error: err.code, message: err.message, ...err.details }, { status: err.httpStatus });
    }
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
