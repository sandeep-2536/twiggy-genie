"use client";

import React, { useState } from "react";
import { AlertTriangle, Check, RefreshCw, ShieldCheck, X } from "lucide-react";
import { Badge, Button, Card } from "@/components/ui/primitives";
import type { SubstitutionPlan } from "@/lib/types";

export function SubstitutionCard({
  plan,
  onApprove,
  onReject,
}: {
  plan: SubstitutionPlan;
  onApprove: (
    planId: string,
    candidateDishId: string,
    allowPriceIncrease: boolean
  ) => Promise<void>;
  onReject: (planId: string) => Promise<void>;
}) {
  const [selectedId, setSelectedId] = useState<string>(
    plan.candidates[0]?.dishId ?? ""
  );
  const [allowIncrease, setAllowIncrease] = useState(false);
  const [busy, setBusy] = useState(false);

  const selected = plan.candidates.find((c) => c.dishId === selectedId);
  const resolved = plan.status !== "PENDING";

  return (
    <Card className="mt-4 p-4 border-[#FDE68A] bg-[#FFFDFA] space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#B45309]">
            <RefreshCw className="w-3.5 h-3.5" />
            Substitution Proposal · Approval Required
          </div>
          <p className="text-xs font-semibold text-[#18181B] mt-1">
            Replacing {plan.originalItem.quantity}× {plan.originalItem.name} (₹
            {plan.originalItem.price}, spice {plan.originalItem.spiceLevel}/5, ~
            {plan.originalItem.etaMinutes}m)
          </p>
        </div>
        <Badge
          tone={
            plan.status === "APPROVED"
              ? "forest"
              : plan.status === "REJECTED"
              ? "neutral"
              : "warn"
          }
        >
          {plan.status}
        </Badge>
      </div>

      {plan.candidates.length === 0 ? (
        <p className="text-xs text-[#57534E]">
          No eligible safe alternatives matched your restrictions. Your original cart item is unchanged.
        </p>
      ) : (
        <div className="space-y-2">
          {plan.candidates.map((c) => {
            const isSel = c.dishId === selectedId;
            return (
              <button
                key={c.dishId}
                type="button"
                disabled={resolved}
                onClick={() => {
                  setSelectedId(c.dishId);
                  setAllowIncrease(false);
                }}
                className={`w-full text-left rounded-xl border p-3 transition cursor-pointer ${
                  isSel
                    ? "border-[#EA580C] bg-white ring-1 ring-[#EA580C]/20"
                    : "border-[#EAE6DF] bg-white hover:border-[#D8D2C7]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-[#18181B]">
                      {c.name}{" "}
                      <span className="text-[11px] font-semibold text-[#143D2B]">
                        · {c.similarityScore.toFixed(0)}% match
                      </span>
                    </div>
                    <div className="text-[11px] text-[#78716C] mt-0.5">
                      {c.restaurantName} · {c.cuisine}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-bold text-[#18181B]">₹{c.price}</div>
                    <div
                      className={`text-[10px] font-semibold ${
                        c.priceDiff < 0
                          ? "text-[#143D2B]"
                          : c.priceDiff > 0
                          ? "text-[#B91C1C]"
                          : "text-[#78716C]"
                      }`}
                    >
                      {c.priceDiff < 0
                        ? `Saves ₹${Math.abs(c.priceDiff)}`
                        : c.priceDiff > 0
                        ? `+₹${c.priceDiff}`
                        : "Same price"}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                  <Badge tone="neutral">
                    Spice {c.spiceLevel}/5 ({c.spiceDiff > 0 ? `+${c.spiceDiff}` : c.spiceDiff})
                  </Badge>
                  <Badge tone="neutral">
                    ETA ~{c.etaMinutes}m ({c.etaDiff > 0 ? `+${c.etaDiff}` : c.etaDiff}m)
                  </Badge>
                  <Badge tone="forest">
                    <ShieldCheck className="w-3 h-3" /> Safe
                  </Badge>
                </div>
                <p className="text-[11px] text-[#57534E] mt-1.5">
                  {c.compatibilityExplanation}
                </p>
              </button>
            );
          })}
        </div>
      )}

      {!resolved && selected?.increasesTotal && (
        <label className="flex items-start gap-2 rounded-xl bg-[#FEF2F2] border border-[#FECACA] p-2.5 text-xs text-[#B91C1C] cursor-pointer">
          <input
            type="checkbox"
            checked={allowIncrease}
            onChange={(e) => setAllowIncrease(e.target.checked)}
            className="mt-0.5 accent-[#B91C1C]"
          />
          <span>
            <AlertTriangle className="inline w-3.5 h-3.5 mr-1" />
            I approve increasing the item price by +₹{selected.priceDiff}.
          </span>
        </label>
      )}

      {!resolved && (
        <div className="flex items-center gap-2 pt-1">
          {plan.candidates.length > 0 && (
            <Button
              variant="forest"
              size="sm"
              className="flex-1"
              disabled={busy || !selected || (selected.increasesTotal && !allowIncrease)}
              onClick={async () => {
                if (!selected) return;
                setBusy(true);
                try {
                  await onApprove(plan.id, selected.dishId, allowIncrease);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Check className="w-3.5 h-3.5" />
              Approve Replacement
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onReject(plan.id);
              } finally {
                setBusy(false);
              }
            }}
          >
            <X className="w-3.5 h-3.5" />
            Keep Original
          </Button>
        </div>
      )}
    </Card>
  );
}
