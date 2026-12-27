import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { ensureDb } from "@/db/client";
import {
  hashPassword,
  normalizeAllergens,
  normalizeDiet,
  resolveCityCoords,
  signToken,
} from "@/lib/auth";
import type { UserProfile } from "@/lib/types";

const SignupSchema = z.object({
  name: z.string().min(1).max(80),
  email: z.string().email(),
  password: z.string().min(6).max(128),
  city: z.string().default("Bengaluru"),
  address: z.string().optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).default("veg"),
  allergens: z.array(z.string()).default([]),
  defaultBudget: z.number().positive().max(100000).default(500),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = SignupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "INVALID_INPUT", message: "Please check your signup details.", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const db = await ensureDb();
    const email = parsed.data.email.trim().toLowerCase();
    const existing = await db.execute({
      sql: "SELECT id FROM users WHERE LOWER(email) = ? LIMIT 1",
      args: [email],
    });
    if (existing.rows.length > 0) {
      return NextResponse.json(
        { error: "EMAIL_EXISTS", message: "An account with this email already exists." },
        { status: 409 }
      );
    }

    const cityInfo = resolveCityCoords(parsed.data.city);
    const id = `usr_${crypto.randomBytes(6).toString("hex")}`;
    const diet = normalizeDiet(parsed.data.diet);
    const allergens = normalizeAllergens(parsed.data.allergens);
    const address = parsed.data.address?.trim() || cityInfo.defaultAddress;
    const now = new Date().toISOString();

    await db.execute({
      sql: `INSERT INTO users
        (id, name, email, password_hash, role, address, city, lat, lng, diet, allergens_json, default_budget, created_at)
        VALUES (?, ?, ?, ?, 'user', ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        id,
        parsed.data.name.trim(),
        email,
        hashPassword(parsed.data.password),
        address,
        cityInfo.city,
        cityInfo.lat,
        cityInfo.lng,
        diet,
        JSON.stringify(allergens),
        parsed.data.defaultBudget,
        now,
      ],
    });

    const user: UserProfile = {
      id,
      name: parsed.data.name.trim(),
      email,
      role: "user",
      address,
      city: cityInfo.city,
      lat: cityInfo.lat,
      lng: cityInfo.lng,
      diet,
      allergens,
      defaultBudget: parsed.data.defaultBudget,
      createdAt: now,
    };

    const token = await signToken(user);
    const res = NextResponse.json({ token, user }, { status: 201 });
    res.cookies.set("twiggy_token", token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return res;
  } catch (err) {
    console.error("signup error:", err);
    return NextResponse.json(
      { error: "INTERNAL_ERROR", message: "Signup failed." },
      { status: 500 }
    );
  }
}
