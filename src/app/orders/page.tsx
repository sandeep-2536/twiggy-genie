"use client";

import React from "react";
import Link from "next/link";
import { Receipt, RotateCcw } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { AppShell } from "@/components/AppShell";
import { LiveOrderCard } from "@/components/LiveOrderCard";
import { Badge, Button, Card, EmptyState } from "@/components/ui/primitives";

export default function OrdersPage() {
  const { orders, token, authHeaders, setCart, refreshAll, toast } = useApp();

  const activeOrders = orders.filter(
    (o) => o.status !== "DELIVERED" && o.status !== "CANCELLED"
  );
  const pastOrders = orders.filter(
    (o) => o.status === "DELIVERED" || o.status === "CANCELLED"
  );

  const handleReorder = async (order: (typeof orders)[number]) => {
    let added = 0;
    for (const item of order.items) {
      const res = await fetch("/api/cart", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          dishId: item.dishId,
          quantity: item.quantity,
          replaceCart: added === 0,
        }),
      });
      if (res.ok) {
        setCart((await res.json()).cart);
        added += 1;
      }
    }
    if (added > 0) {
      toast(`Added ${order.restaurantName} items to cart. Head to Genie to preview & confirm.`, "success");
      await refreshAll();
    } else {
      toast("Could not reorder — items may now violate your safety profile or be closed.", "error");
    }
  };

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto px-4 lg:px-8 py-8 space-y-8">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#18181B]">
            My Orders
          </h1>
          <p className="text-sm text-[#78716C] mt-1">
            Live order lifecycle powered by SSE: PLACED → ACCEPTED → PREPARING → OUT FOR DELIVERY → DELIVERED.
          </p>
        </div>

        {orders.length === 0 ? (
          <EmptyState
            icon={<Receipt className="w-5 h-5" />}
            title="No orders yet"
            description="Start a conversation with Genie or explore restaurants to place your first order."
            action={
              <Link href="/">
                <Button size="sm">Ask Genie</Button>
              </Link>
            }
          />
        ) : (
          <>
            {activeOrders.length > 0 && (
              <section className="space-y-3">
                <h2 className="font-display font-bold text-base text-[#18181B]">
                  Active Orders ({activeOrders.length})
                </h2>
                <div className="space-y-4">
                  {activeOrders.map((o) => (
                    <LiveOrderCard
                      key={o.id}
                      orderId={o.id}
                      initialOrder={o}
                      token={token}
                      onStatusChange={() => refreshAll()}
                    />
                  ))}
                </div>
              </section>
            )}

            <section className="space-y-3">
              <h2 className="font-display font-bold text-base text-[#18181B]">
                Order History ({pastOrders.length})
              </h2>
              <div className="space-y-3">
                {pastOrders.map((o) => (
                  <Card
                    key={o.id}
                    className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display font-bold text-sm text-[#18181B]">
                          {o.restaurantName}
                        </span>
                        <Badge tone={o.status === "DELIVERED" ? "forest" : "danger"}>
                          {o.status}
                        </Badge>
                        <code className="font-mono text-[10px] text-[#A8A29E]">{o.id}</code>
                      </div>
                      <p className="text-xs text-[#57534E]">
                        {o.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}
                      </p>
                      <p className="text-[11px] text-[#78716C]">
                        {new Date(o.placedAt).toLocaleString()} · {o.deliveryAddress}
                      </p>
                    </div>
                    <div className="flex sm:flex-col items-center sm:items-end gap-2 shrink-0">
                      <span className="font-display font-bold text-base text-[#18181B]">
                        ₹{o.total.toFixed(2)}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleReorder(o)}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reorder
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
