import { NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/auth";
import { getUserPreferences } from "@/lib/commerce";
import { getTimeAndWeatherContext, type WeatherMood } from "@/lib/suggestions";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const w = url.searchParams.get("weather") as WeatherMood | null;
  const validWeather: WeatherMood | undefined =
    w && ["monsoon", "sunny", "cool", "clear"].includes(w) ? w : undefined;
  const context = getTimeAndWeatherContext(validWeather);

  const user = await getAuthUserFromRequest(req);
  const preferences = user ? await getUserPreferences(user) : null;

  return NextResponse.json({
    ...context,
    preferences,
  });
}
