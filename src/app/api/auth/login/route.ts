import { NextResponse } from "next/server";
import { z } from "zod";
import { ensureDb } from "@/db/client";
import { rowToUser, signToken, verifyPassword } from "@/lib/auth";

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = LoginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "INVALID_INPUT", message: "Email and password are required." },
        { status: 400 }
      );
    }

    const db = await ensureDb();
    const email = parsed.data.email.trim().toLowerCase();
    const res = await db.execute({
      sql: "SELECT * FROM users WHERE LOWER(email) = ? LIMIT 1",
      args: [email],
    });
    const row = res.rows[0] as Record<string, unknown> | undefined;
    if (!row || !verifyPassword(parsed.data.password, String(row.password_hash))) {
      return NextResponse.json(
        { error: "INVALID_CREDENTIALS", message: "Invalid email or password." },
        { status: 401 }
      );
    }

    const user = rowToUser(row);
    const token = await signToken(user);
    const response = NextResponse.json({ token, user });
    response.cookies.set("twiggy_token", token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return response;
  } catch (err) {
    console.error("login error:", err);
    return NextResponse.json(
      { error: "INTERNAL_ERROR", message: "Login failed." },
      { status: 500 }
    );
  }
}
