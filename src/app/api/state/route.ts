import { NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/auth";
import {
  clearConversationState,
  getConversationState,
} from "@/lib/conversation-state";

export async function GET(req: Request) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  const state = await getConversationState(user);
  return NextResponse.json({ state });
}

export async function DELETE(req: Request) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  await clearConversationState(user);
  return NextResponse.json({ ok: true });
}
