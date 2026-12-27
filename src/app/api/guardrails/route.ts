import { NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/auth";
import { getGuardrailEvents, getGuardrailSummary } from "@/lib/guardrails";

export async function GET(req: Request) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const url = new URL(req.url);
  const eventType = url.searchParams.get("eventType") || "ALL";
  const severity = url.searchParams.get("severity") || "ALL";
  const limit = url.searchParams.get("limit")
    ? Number(url.searchParams.get("limit"))
    : 60;

  const [events, summary] = await Promise.all([
    getGuardrailEvents(user.id, { eventType, severity, limit }),
    getGuardrailSummary(user.id),
  ]);

  return NextResponse.json({
    events,
    summary,
    appendOnly: true,
  });
}

// Explicit immutability: frontend cannot create, modify, or delete authoritative audit events
function methodNotAllowed() {
  return NextResponse.json(
    {
      error: "AUDIT_LOG_IMMUTABLE",
      message: "Safety Shield audit records are append-only and server-generated.",
    },
    { status: 405 }
  );
}

export const POST = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
