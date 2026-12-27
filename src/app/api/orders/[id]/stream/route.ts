import { getAuthUserFromRequest } from "@/lib/auth";
import { trackOrder } from "@/lib/commerce";

export const dynamic = "force-dynamic";

/**
 * Server-Sent Events (SSE) endpoint pushing live order status transitions into Genie chat (G3).
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUserFromRequest(req);
  if (!user) {
    return new Response("Unauthorized", { status: 401 });
  }
  const { id } = await context.params;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let lastStatus = "";
      let closed = false;

      const send = (payload: unknown) => {
        if (closed) return;
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };

      const check = async (): Promise<boolean> => {
        try {
          const order = await trackOrder(user, id);
          if (order.status !== lastStatus) {
            lastStatus = order.status;
            send({ type: "order_update", order });
          } else {
            send({ type: "heartbeat", status: order.status, etaRemainingMinutes: order.etaRemainingMinutes });
          }
          if (order.status === "DELIVERED" || order.status === "CANCELLED") {
            send({ type: "done", status: order.status });
            return true;
          }
          return false;
        } catch {
          send({ type: "error", message: "Order not found" });
          return true;
        }
      };

      const doneNow = await check();
      if (doneNow) {
        closed = true;
        controller.close();
        return;
      }

      let ticks = 0;
      const timer = setInterval(async () => {
        ticks += 1;
        if (closed || req.signal.aborted || ticks > 60) {
          clearInterval(timer);
          if (!closed) {
            closed = true;
            controller.close();
          }
          return;
        }
        const finished = await check();
        if (finished) {
          clearInterval(timer);
          if (!closed) {
            closed = true;
            controller.close();
          }
        }
      }, 2500);

      req.signal.addEventListener("abort", () => {
        clearInterval(timer);
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // already closed
          }
        }
      });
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
