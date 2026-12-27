"use client";

import React, { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Flame,
  Plus,
  Star,
} from "lucide-react";
import { Badge, Button, Skeleton, VegDot } from "@/components/ui/primitives";
import { getCuisineImage } from "@/lib/ui-assets";
import type {
  PriorityPreset,
  ScoredDishRecommendation,
} from "@/lib/types";

const PRIORITIES: Array<{ id: PriorityPreset; label: string }> = [
  { id: "balanced", label: "Balanced" },
  { id: "cheapest", label: "Cheapest" },
  { id: "fastest", label: "Fastest" },
  { id: "top_rated", label: "Top Rated" },
  { id: "spice_match", label: "Spice Match" },
];

export function RecommendationPanel({
  recommendations,
  priorityPreset,
  loading,
  onChangePriority,
  onAddToCart,
}: {
  recommendations: ScoredDishRecommendation[];
  priorityPreset: PriorityPreset;
  loading?: boolean;
  onChangePriority?: (preset: PriorityPreset) => void;
  onAddToCart: (dishId: string) => Promise<void>;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);

  if (!loading && recommendations.length === 0) return null;

  return (
    <div className="mt-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-[#18181B]">
          Recommended for you
        </span>
        {onChangePriority && (
          <div className="flex flex-wrap gap-1">
            {PRIORITIES.map((p) => (
              <button
                key={p.id}
                type="button"
                disabled={loading}
                onClick={() => onChangePriority(p.id)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-medium border transition cursor-pointer ${
                  priorityPreset === p.id
                    ? "bg-[#143D2B] text-white border-[#143D2B]"
                    : "bg-white text-[#57534E] border-[#EAE6DF] hover:border-[#D8D2C7]"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[1, 2].map((i) => (
            <Skeleton key={i} className="h-64 w-full" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {recommendations.map((rec) => {
            const expanded = expandedId === rec.dishId;
            const img = getCuisineImage(rec.cuisine);

            const factorRows = [
              { label: "Preference Match", val: rec.factors.preferenceMatch, w: rec.weights.preferenceMatch },
              { label: "ETA Fit", val: rec.factors.etaFit, w: rec.weights.etaFit },
              { label: "Rating", val: rec.factors.rating, w: rec.weights.rating },
              { label: "Attributes", val: rec.factors.foodAttributeMatch, w: rec.weights.foodAttributeMatch },
              { label: "Cost Fit", val: rec.factors.costSuitability, w: rec.weights.costSuitability },
            ];

            return (
              <div
                key={rec.dishId}
                className="rounded-2xl border border-[#EAE6DF] bg-white overflow-hidden flex flex-col hover:border-[#D8D2C7] transition"
              >
                <div className="relative h-32 w-full bg-[#F4F1EC] overflow-hidden">
                  <img
                    src={img}
                    alt={`${rec.name} — ${rec.cuisine}`}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute top-2.5 right-2.5 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-bold text-[#143D2B] shadow-xs border border-[#EAE6DF]">
                    {rec.score.toFixed(0)}% match
                  </div>
                </div>

                <div className="p-3.5 space-y-2.5 flex-1 flex flex-col">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <VegDot vegType={rec.vegType} />
                        <h4 className="font-display font-bold text-sm text-[#18181B] truncate">
                          {rec.name}
                        </h4>
                      </div>
                      <span className="font-bold text-sm text-[#18181B] shrink-0">
                        ₹{rec.price}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#78716C] flex flex-wrap items-center gap-1.5 mt-1">
                      <span className="truncate max-w-[130px]">{rec.restaurantName}</span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-0.5 text-[#143D2B] font-semibold">
                        <Star className="w-3 h-3 fill-[#143D2B]" />
                        {rec.rating.toFixed(1)}
                      </span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-0.5">
                        <Clock className="w-3 h-3" />
                        {rec.etaMinutes}m
                      </span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-0.5">
                        <Flame className="w-3 h-3 text-[#EA580C]" />
                        {rec.spiceLevel}/5
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1">
                    {rec.jainFriendly && <Badge tone="forest">Jain</Badge>}
                    {rec.positiveFactors.slice(0, 2).map((pf) => (
                      <Badge key={pf} tone="neutral" className="text-[10px]">
                        {pf}
                      </Badge>
                    ))}
                  </div>

                  <p className="text-xs text-[#57534E] leading-relaxed flex-1">
                    {rec.explanation}
                  </p>

                  {expanded && (
                    <div className="rounded-xl bg-[#FAF9F6] border border-[#EAE6DF] p-3 space-y-2">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#78716C]">
                        Score Breakdown (0–100)
                      </div>
                      {factorRows.map((f) => (
                        <div key={f.label} className="space-y-1">
                          <div className="flex justify-between text-[11px] text-[#57534E]">
                            <span>
                              {f.label}{" "}
                              <span className="text-[#A8A29E]">
                                ({Math.round(f.w * 100)}%)
                              </span>
                            </span>
                            <span className="font-semibold text-[#18181B]">{f.val}</span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-[#EAE6DF] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#143D2B]"
                              style={{ width: `${f.val}%` }}
                            />
                          </div>
                        </div>
                      ))}
                      {rec.tradeOffs.length > 0 && (
                        <p className="pt-1.5 border-t border-[#EAE6DF] text-[11px] text-[#B45309]">
                          <strong>Trade-off:</strong> {rec.tradeOffs.join("; ")}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      size="sm"
                      disabled={addingId === rec.dishId}
                      onClick={async () => {
                        setAddingId(rec.dishId);
                        try {
                          await onAddToCart(rec.dishId);
                        } finally {
                          setAddingId(null);
                        }
                      }}
                      className="flex-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {addingId === rec.dishId ? "Adding..." : "Add to Cart"}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setExpandedId(expanded ? null : rec.dishId)}
                    >
                      Why
                      {expanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
