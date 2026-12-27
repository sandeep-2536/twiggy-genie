import { NextResponse } from "next/server";
import { ensureDb } from "@/db/client";
import { getAuthUserFromRequest } from "@/lib/auth";

export async function GET(req: Request) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  const db = await ensureDb();
  const res = await db.execute({
    sql: `SELECT * FROM chat_messages WHERE user_id = ? ORDER BY created_at ASC LIMIT 60`,
    args: [user.id],
  });
  const messages = res.rows.map((r) => ({
    id: String(r.id),
    role: String(r.role) as "user" | "assistant",
    content: String(r.content),
    trace: r.trace_json ? JSON.parse(String(r.trace_json)) : [],
    orderId: r.order_id ? String(r.order_id) : null,
    createdAt: String(r.created_at),
  }));
  return NextResponse.json({ messages });
}

export async function DELETE(req: Request) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  const db = await ensureDb();
  await db.execute({
    sql: `DELETE FROM chat_messages WHERE user_id = ?`,
    args: [user.id],
  });
  return NextResponse.json({ ok: true });
}
