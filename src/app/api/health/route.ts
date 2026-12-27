import { NextResponse } from "next/server";
import { ensureDb } from "@/db/client";

export async function GET() {
  const db = await ensureDb();
  const [r, d] = await Promise.all([
    db.execute("SELECT COUNT(*) AS cnt FROM restaurants"),
    db.execute("SELECT COUNT(*) AS cnt FROM dishes"),
  ]);
  return NextResponse.json({
    ok: true,
    service: "twiggy-genie",
    restaurants: Number(r.rows[0]?.cnt ?? 0),
    dishes: Number(d.rows[0]?.cnt ?? 0),
    mcpEndpoint: "/mcp",
    evalTokenEndpoint: "/api/eval/token",
    timestamp: new Date().toISOString(),
  });
}
