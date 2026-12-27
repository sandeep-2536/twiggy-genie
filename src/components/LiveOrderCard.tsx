"use client";

import React, { useEffect, useState } from "react";
import {
  Bike,
  CheckCircle2,
  Clock,
  FastForward,
  MapPin,
  Radio,
  XCircle,
} from "lucide-react";
import { Badge, Button, Card, ConfirmDialog } from "@/components/ui/primitives";
import type { OrderRecord } from "@/lib/types";

export function LiveOrderCard({
  orderId,
  initialOrder,
  token,
  onStatusChange,
}: {
  orderId: string;
  initialOrder?: OrderRecord | null;
  token: string;
  onStatusChange?: (order: OrderRecord) => void;
}) {
  const [order, setOrder] = useState<OrderRecord | null>(initialOrder ?? null);
  const [advancing, setAdvancing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    let aborted = false;
    const ctrl = new AbortController();

    async function connectSse() {
      try {
        const res = await fetch(
          `/api/orders/${encodeURIComponent(orderId)}/stream`,
          {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            signal: ctrl.signal,
          }
        );
        if (!res.ok || !res.body) return;
        setConnected(true);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (!aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split("\n\n");
          buffer = parts.pop() ?? "";
          for (const part of parts) {
            const line = part.trim();
            if (!line.startsWith("data:")) continue;
            try {
              const payload = JSON.parse(line.slice(5).trim());
              if (payload.type === "order_update" && payload.order) {
                setOrder(payload.order);
                onStatusChange?.(payload.order);
              } else if (payload.type === "heartbeat") {
                setOrder((prev) =>
                  prev
                    ? { ...prev, etaRemainingMinutes: payload.etaRemainingMinutes }
                    : prev
                );
              }
            } catch {
              // skip malformed chunk
            }
          }
        }
      } catch {
        // stream closed
      } finally {
        if (!aborted) setConnected(false);
      }
    }

    connectSse();
    return () => {
      aborted = true;
      ctrl.abort();
    };
  }, [orderId, token, onStatusChange]);

  const handleAdvance = async () => {
    setAdvancing(true);
    try {
      const res = await fetch(
        `/api/orders/${encodeURIComponent(orderId)}/advance`,
        {
          method: "POST",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        }
      );
      if (res.ok) {
        const data = await res.json();
        setOrder(data.order);
        onStatusChange?.(data.order);
      }
    } finally {
      setAdvancing(false);
    }
  };

  const handleCancel = async () => {
    setConfirmCancel(false);
    setCancelling(true);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}`, {
        method: "DELETE",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        const data = await res.json();
        setOrder(data.order);
        onStatusChange?.(data.order);
      }
    } finally {
      setCancelling(false);
    }
  };

  if (!order) {
    return (
      <Card className="mt-3 p-4 text-xs text-[#78716C] animate-pulse">
        Connecting to live tracker for {orderId}...
      </Card>
    );
  }

  const canCancel = order.status === "PLACED" || order.status === "ACCEPTED";
  const isFinished =
    order.status === "DELIVERED" || order.status === "CANCELLED";

  return (
    <>
      <Card className="mt-3 p-4 space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-bold text-[#18181B]">
                {order.id}
              </span>
              <Badge
                tone={
                  order.status === "CANCELLED"
                    ? "danger"
                    : order.status === "DELIVERED"
                    ? "forest"
                    : "brand"
                }
              >
                {connected && !isFinished && (
                  <Radio className="w-3 h-3 animate-pulse" />
                )}
                {order.status.replace(/_/g, " ")}
              </Badge>
            </div>
            <p className="text-sm font-semibold text-[#18181B] mt-1">
              {order.restaurantName}{" "}
              <span className="text-[#78716C] font-normal">
                · ₹{order.total.toFixed(2)}
              </span>
            </p>
          </div>
          {!isFinished && (
            <div className="text-right">
              <div className="flex items-center justify-end gap-1 text-sm font-bold text-[#EA580C]">
                <Clock className="w-3.5 h-3.5" />
                {order.etaRemainingMinutes} min
              </div>
              <div className="text-[10px] text-[#78716C]">estimated arrival</div>
            </div>
          )}
        </div>

        {order.status !== "CANCELLED" ? (
          <div className="grid grid-cols-5 gap-2">
            {order.timeline.map((step) => (
              <div key={step.status} className="flex flex-col gap-1.5">
                <div
                  className={`h-1.5 w-full rounded-full transition-colors ${
                    step.completed || step.current
                      ? "bg-[#143D2B]"
                      : "bg-[#EAE6DF]"
                  }`}
                />
                <span
                  className={`text-[10px] leading-tight ${
                    step.current
                      ? "text-[#143D2B] font-bold"
                      : step.completed
                      ? "text-[#57534E] font-medium"
                      : "text-[#A8A29E]"
                  }`}
                >
                  {step.label.replace("Restaurant ", "").replace("Out for ", "")}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 text-xs text-[#B91C1C]">
            <XCircle className="w-4 h-4 shrink-0" />
            This order was cancelled.
          </div>
        )}

        <div className="text-xs text-[#57534E] bg-[#FAF9F6] rounded-xl px-3 py-2 border border-[#EAE6DF]">
          {order.items.map((i) => `${i.quantity}× ${i.name}`).join(" · ")}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EAE6DF] text-xs text-[#57534E]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <Bike className="w-3.5 h-3.5 text-[#143D2B]" />
              {order.riderName}
            </span>
            <span className="inline-flex items-center gap-1 truncate max-w-[220px]">
              <MapPin className="w-3.5 h-3.5 text-[#78716C] shrink-0" />
              <span className="truncate">{order.deliveryAddress}</span>
            </span>
          </div>

          <div className="flex items-center gap-2">
            {!isFinished && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleAdvance}
                disabled={advancing}
              >
                <FastForward className="w-3.5 h-3.5" />
                Next Stage
              </Button>
            )}
            {canCancel && (
              <Button
                variant="danger"
                size="sm"
                onClick={() => setConfirmCancel(true)}
                disabled={cancelling}
              >
                Cancel
              </Button>
            )}
            {order.status === "DELIVERED" && (
              <span className="inline-flex items-center gap-1 text-[#143D2B] font-semibold">
                <CheckCircle2 className="w-4 h-4" />
                Delivered
              </span>
            )}
          </div>
        </div>
      </Card>

      <ConfirmDialog
        open={confirmCancel}
        title="Cancel this order?"
        description={`Order ${order.id} from ${order.restaurantName} will be cancelled. This action cannot be undone.`}
        confirmLabel="Cancel Order"
        danger
        onConfirm={handleCancel}
        onCancel={() => setConfirmCancel(false)}
      />
    </>
  );
}
