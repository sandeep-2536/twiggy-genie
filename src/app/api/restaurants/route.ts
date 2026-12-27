import { NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/auth";
import { CommerceError, searchRestaurants } from "@/lib/commerce";
import { CITY_CENTERS, type Diet } from "@/lib/types";

export async function GET(req: Request) {
  const user = await getAuthUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  try {
    const url = new URL(req.url);
    const sp = url.searchParams;
    const data = await searchRestaurants(user, {
      query: sp.get("q") || sp.get("query") || undefined,
      city: sp.get("city") || undefined,
      cuisine: sp.get("cuisine") || undefined,
      diet: (sp.get("diet") as Diet) || undefined,
      vegOnly: sp.get("vegOnly") === "true" || sp.get("veg") === "true",
      maxPrice: sp.get("maxPrice") ? Number(sp.get("maxPrice")) : undefined,
      minRating: sp.get("minRating") ? Number(sp.get("minRating")) : undefined,
      maxEta: sp.get("maxEta") ? Number(sp.get("maxEta")) : undefined,
      minSpice: sp.get("minSpice") ? Number(sp.get("minSpice")) : undefined,
      maxSpice: sp.get("maxSpice") ? Number(sp.get("maxSpice")) : undefined,
      openOnly: sp.get("openOnly") === "true",
      limit: sp.get("limit") ? Number(sp.get("limit")) : 20,
      source: "api",
    });
    return NextResponse.json({ ...data, cities: Object.keys(CITY_CENTERS) });
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json({ error: err.code, message: err.message, ...err.details }, { status: err.httpStatus });
    }
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
