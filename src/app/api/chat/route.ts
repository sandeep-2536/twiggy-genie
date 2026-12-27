import crypto from "node:crypto";
import { z } from "zod";
import { ensureDb } from "@/db/client";
import { getAuthUserFromRequest } from "@/lib/auth";
import { runGenieAgent } from "@/lib/agent";

export const dynamic = "force-dynamic";

const ChatSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().min(1).max(2000),
      })
    )
    .min(1),
  pendingConfirmationId: z.string().nullable().optional(),
  confirmHighValue: z.boolean().optional(),
});

export async function POST(req: Request) {
  const user = await getAuthUserFromRequest(req);
  if (!user) {
    return new Response(JSON.stringify({ error: "UNAUTHORIZED" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = ChatSchema.safeParse(body);
  if (!parsed.success) {
    return new Response(
      JSON.stringify({ error: "INVALID_INPUT", details: parsed.error.flatten() }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const lastUserMsg = parsed.data.messages[parsed.data.messages.length - 1];
  const db = await ensureDb();
  if (lastUserMsg?.role === "user") {
    await db.execute({
      sql: `INSERT INTO chat_messages (id, user_id, role, content, trace_json, order_id, created_at)
            VALUES (?, ?, 'user', ?, NULL, NULL, ?)`,
      args: [
        `msg_${crypto.randomBytes(6).toString("hex")}`,
        user.id,
        lastUserMsg.content,
        new Date().toISOString(),
      ],
    });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: unknown) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };
      try {
        const result = await runGenieAgent({
          user,
          messages: parsed.data.messages,
          pendingConfirmationId: parsed.data.pendingConfirmationId,
          confirmHighValue: parsed.data.confirmHighValue,
          onEvent: send,
        });

        await db.execute({
          sql: `INSERT INTO chat_messages (id, user_id, role, content, trace_json, order_id, created_at)
                VALUES (?, ?, 'assistant', ?, ?, ?, ?)`,
          args: [
            `msg_${crypto.randomBytes(6).toString("hex")}`,
            user.id,
            result.reply,
            JSON.stringify(result.trace),
            result.placedOrder?.id ?? null,
            new Date().toISOString(),
          ],
        });
      } catch (err) {
        send({
          type: "error",
          data: {
            message:
              err instanceof Error ? err.message : "Something went wrong in Genie.",
          },
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
