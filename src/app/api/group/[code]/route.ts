import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { ensureDb } from "@/db/client";
import { getAuthUserFromRequest, normalizeAllergens, normalizeDiet } from "@/lib/auth";
import { addToCart, viewCart } from "@/lib/commerce";
import { checkDishSafety, logGuardrailEvent } from "@/lib/guardrails";
import type { VegType } from "@/lib/types";

const AddGroupItemSchema = z.object({
  memberName: z.string().min(1).max(50),
  memberDiet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).default("veg"),
  memberAllergens: z.array(z.string()).default([]),
  dishId: z.string().min(1),
  quantity: z.number().int().min(1).max(20).default(1),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const db = await ensureDb();
  const gRes = await db.execute({
    sql: `SELECT g.*, r.name AS r_name, r.cuisine AS r_cuisine, r.city AS r_city, r.is_open AS r_is_open, r.rating AS r_rating
          FROM group_orders g
          JOIN restaurants r ON r.id = g.restaurant_id
          WHERE UPPER(g.code) = UPPER(?) LIMIT 1`,
    args: [code],
  });
  const g = gRes.rows[0] as Record<string, unknown> | undefined;
  if (!g) {
    return NextResponse.json({ error: "NOT_FOUND", message: "Group order not found." }, { status: 404 });
  }

  const [dishesRes, itemsRes] = await Promise.all([
    db.execute({
      sql: `SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY rating DESC`,
      args: [String(g.restaurant_id)],
    }),
    db.execute({
      sql: `SELECT gi.*, d.name AS dish_name, d.price AS dish_price, d.veg_type, d.jain_friendly
            FROM group_order_items gi
            JOIN dishes d ON d.id = gi.dish_id
            WHERE UPPER(gi.group_code) = UPPER(?)
            ORDER BY gi.added_at ASC`,
      args: [code],
    }),
  ]);

  const items = itemsRes.rows.map((r) => ({
    id: String(r.id),
    memberName: String(r.member_name),
    memberDiet: String(r.member_diet),
    memberAllergens: JSON.parse(String(r.member_allergens_json || "[]")),
    dishId: String(r.dish_id),
    dishName: String(r.dish_name),
    vegType: String(r.veg_type),
    unitPrice: Number(r.dish_price),
    quantity: Number(r.quantity),
    lineTotal: Number(r.dish_price) * Number(r.quantity),
  }));

  return NextResponse.json({
    group: {
      code: String(g.code),
      title: String(g.title),
      status: String(g.status),
      restaurantId: String(g.restaurant_id),
      restaurantName: String(g.r_name),
      cuisine: String(g.r_cuisine),
      city: String(g.r_city),
      isOpen: Number(g.r_is_open) === 1,
      rating: Number(g.r_rating),
      createdAt: String(g.created_at),
    },
    dishes: dishesRes.rows.map((d) => ({
      id: String(d.id),
      name: String(d.name),
      vegType: String(d.veg_type),
      jainFriendly: Number(d.jain_friendly) === 1,
      spiceLevel: Number(d.spice_level),
      allergens: JSON.parse(String(d.allergens_json || "[]")),
      price: Number(d.price),
      rating: Number(d.rating),
    })),
    items,
    total: items.reduce((s, i) => s + i.lineTotal, 0),
  });
}

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const db = await ensureDb();
  const gRes = await db.execute({
    sql: `SELECT g.*, r.is_open FROM group_orders g JOIN restaurants r ON r.id = g.restaurant_id WHERE UPPER(g.code) = UPPER(?) LIMIT 1`,
    args: [code],
  });
  const g = gRes.rows[0] as Record<string, unknown> | undefined;
  if (!g) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  if (Number(g.is_open) !== 1) {
    return NextResponse.json({ error: "RESTAURANT_CLOSED", message: "Restaurant is closed." }, { status: 409 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = AddGroupItemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT", details: parsed.error.flatten() }, { status: 400 });
  }

  const dishRes = await db.execute({
    sql: `SELECT * FROM dishes WHERE UPPER(id) = UPPER(?) AND restaurant_id = ? LIMIT 1`,
    args: [parsed.data.dishId, String(g.restaurant_id)],
  });
  const d = dishRes.rows[0] as Record<string, unknown> | undefined;
  if (!d) return NextResponse.json({ error: "DISH_NOT_FOUND" }, { status: 404 });

  const diet = normalizeDiet(parsed.data.memberDiet);
  const allergens = normalizeAllergens(parsed.data.memberAllergens);
  const safety = checkDishSafety(
    {
      name: String(d.name),
      vegType: String(d.veg_type) as VegType,
      jainFriendly: Number(d.jain_friendly) === 1,
      allergens: JSON.parse(String(d.allergens_json || "[]")),
    },
    { diet, allergens }
  );

  if (!safety.safe) {
    await logGuardrailEvent({
      userId: String(g.host_user_id),
      source: "group",
      eventType: safety.violatedAllergens.length > 0 ? "ALLERGEN_BLOCKED" : "DIET_BLOCKED",
      severity: "block",
      details: `Group member "${parsed.data.memberName}" blocked from adding ${d.name}: ${safety.reasons.join("; ")}`,
    });
    return NextResponse.json(
      {
        error: "SAFETY_BLOCKED",
        message: `Guardrail blocked "${d.name}" for ${parsed.data.memberName}: ${safety.reasons.join(". ")}`,
      },
      { status: 422 }
    );
  }

  await db.execute({
    sql: `INSERT INTO group_order_items (id, group_code, member_name, member_diet, member_allergens_json, dish_id, quantity, added_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      `gpi_${crypto.randomBytes(5).toString("hex")}`,
      String(g.code),
      parsed.data.memberName.trim(),
      diet,
      JSON.stringify(allergens),
      String(d.id),
      parsed.data.quantity,
      new Date().toISOString(),
    ],
  });

  return NextResponse.json({ ok: true });
}

/**
 * Host imports group items into their personal cart for preview & confirmation.
 */
export async function PUT(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  const { code } = await context.params;
  const db = await ensureDb();
  const gRes = await db.execute({
    sql: `SELECT host_user_id FROM group_orders WHERE UPPER(code) = UPPER(?) LIMIT 1`,
    args: [code],
  });
  const g = gRes.rows[0] as Record<string, unknown> | undefined;
  if (!g) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  if (String(g.host_user_id) !== user.id) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Only the group order host can import items into the checkout cart." },
      { status: 403 }
    );
  }
  const itemsRes = await db.execute({
    sql: `SELECT dish_id, quantity FROM group_order_items WHERE UPPER(group_code) = UPPER(?)`,
    args: [code],
  });
  const skipped: string[] = [];
  for (const row of itemsRes.rows) {
    try {
      await addToCart(user, String(row.dish_id), Number(row.quantity), {
        replaceCart: true,
        source: "group",
      });
    } catch (err) {
      skipped.push(err instanceof Error ? err.message : String(row.dish_id));
    }
  }
  const cart = await viewCart(user);
  return NextResponse.json({ cart, skipped });
}
