import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { ensureDb } from "@/db/client";
import { getAuthUserFromRequest } from "@/lib/auth";
import { getMenu } from "@/lib/commerce";

const CreateGroupSchema = z.object({
  restaurantId: z.string().min(1),
  title: z.string().min(1).max(80).default("Twiggy Group Order"),
});

export async function POST(req: Request) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const parsed = CreateGroupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT", details: parsed.error.flatten() }, { status: 400 });
  }

  // Validate restaurant exists & is open
  const menu = await getMenu(user, parsed.data.restaurantId, { source: "group" });
  if (!menu.restaurant.isOpen) {
    return NextResponse.json(
      { error: "RESTAURANT_CLOSED", message: `${menu.restaurant.name} is currently closed.` },
      { status: 409 }
    );
  }

  const code = crypto.randomBytes(3).toString("hex").toUpperCase();
  const db = await ensureDb();
  await db.execute({
    sql: `INSERT INTO group_orders (code, host_user_id, restaurant_id, title, status, created_at)
          VALUES (?, ?, ?, ?, 'OPEN', ?)`,
    args: [code, user.id, menu.restaurant.id, parsed.data.title.trim(), new Date().toISOString()],
  });

  return NextResponse.json(
    {
      code,
      sharePath: `/group/${code}`,
      restaurant: menu.restaurant,
      title: parsed.data.title.trim(),
    },
    { status: 201 }
  );
}
