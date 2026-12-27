"use client";

import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Lock,
  Search,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { Badge, Card, EmptyState, Input, Select } from "@/components/ui/primitives";
import type { GuardrailEvent, GuardrailSummary } from "@/lib/types";

const EVENT_TYPE_OPTIONS = [
  "ALL",
  "ALLERGEN_VIOLATION_BLOCKED",
  "DIET_VIOLATION_BLOCKED",
  "UNKNOWN_ALLERGEN_INFORMATION",
  "CLOSED_RESTAURANT_BLOCKED",
  "HIGH_VALUE_CONFIRMATION_REQUIRED",
  "INVALID_CONFIRMATION_REJECTED",
  "EXPIRED_CONFIRMATION_REJECTED",
  "PROMPT_INJECTION_NEUTRALIZED",
  "UNSAFE_SUBSTITUTION_BLOCKED",
  "CART_CONSTRAINT_REVALIDATION_FAILED",
  "POLICY_VALIDATION_PASSED",
];

export function ShieldDashboard({
  events,
  summary,
}: {
  events: GuardrailEvent[];
  summary: GuardrailSummary | null;
}) {
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [severityFilter, setSeverityFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((ev) => {
      if (typeFilter !== "ALL" && ev.eventType !== typeFilter) return false;
      if (severityFilter !== "ALL" && ev.severity !== severityFilter) return false;
      if (q) {
        const hay = `${ev.eventType} ${ev.reason ?? ""} ${ev.details} ${ev.resourceId ?? ""} ${ev.enforcementLayer ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [events, typeFilter, severityFilter, search]);

  const kpis = [
    { label: "Total Events", value: summary?.total ?? events.length, tone: "text-[#18181B]" },
    { label: "Allergen Blocks", value: summary?.blockedAllergens ?? 0, tone: "text-[#B91C1C]" },
    { label: "Diet Blocks", value: summary?.blockedDiet ?? 0, tone: "text-[#B91C1C]" },
    { label: "Injections Stopped", value: summary?.promptInjections ?? 0, tone: "text-[#B45309]" },
    { label: "High-Value Gates", value: summary?.highValueGates ?? 0, tone: "text-[#B45309]" },
    { label: "Invalid Confirmations", value: summary?.confirmationRejections ?? 0, tone: "text-[#B91C1C]" },
    { label: "Unsafe Substitutions", value: summary?.unsafeSubstitutions ?? 0, tone: "text-[#EA580C]" },
    { label: "Passed Checks", value: summary?.passedValidations ?? 0, tone: "text-[#143D2B]" },
  ];

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {kpis.map((k) => (
          <Card key={k.label} className="p-4">
            <div className={`font-display text-2xl font-extrabold ${k.tone}`}>
              {k.value}
            </div>
            <div className="text-xs font-medium text-[#78716C] mt-1">{k.label}</div>
          </Card>
        ))}
      </div>

      {/* Filters Toolbar */}
      <Card className="p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-[#A8A29E] absolute left-3 top-2.5" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search event type, dish ID, reason, layer..."
            className="pl-9"
          />
        </div>
        <Select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          aria-label="Filter by event type"
        >
          {EVENT_TYPE_OPTIONS.map((t) => (
            <option key={t} value={t}>
              {t === "ALL" ? "All categories" : t.replace(/_/g, " ")}
            </option>
          ))}
        </Select>
        <Select
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value)}
          aria-label="Filter by severity"
        >
          <option value="ALL">All severities</option>
          <option value="block">Blocked</option>
          <option value="warn">Warnings</option>
          <option value="info">Passed</option>
        </Select>
        <Badge tone="forest" className="ml-auto">
          <Lock className="w-3 h-3" />
          Append-Only
        </Badge>
      </Card>

      {/* Event Table */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck className="w-5 h-5" />}
          title="No matching safety events"
          description="Try clearing filters, or trigger a safety check in Genie (e.g., request an allergenic dish or search Dosa Junction 7)."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="hidden md:grid grid-cols-12 gap-3 px-5 py-3 bg-[#FAF9F6] border-b border-[#EAE6DF] text-[11px] font-bold uppercase tracking-wider text-[#78716C]">
            <div className="col-span-4">Event Category</div>
            <div className="col-span-2">Severity</div>
            <div className="col-span-3">Enforcement Layer</div>
            <div className="col-span-2">Time</div>
            <div className="col-span-1 text-right">Info</div>
          </div>

          <div className="divide-y divide-[#EAE6DF]">
            {filtered.map((ev) => {
              const expanded = expandedId === ev.id;
              const isPass =
                ev.severity === "info" || ev.eventType === "POLICY_VALIDATION_PASSED";
              const isBlock = ev.severity === "block";

              return (
                <div key={ev.id}>
                  <button
                    type="button"
                    onClick={() => setExpandedId(expanded ? null : ev.id)}
                    className="w-full text-left px-5 py-3.5 hover:bg-[#FAF9F6] transition grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-3 items-center cursor-pointer"
                  >
                    <div className="md:col-span-4 flex items-center gap-2.5 min-w-0">
                      {isPass ? (
                        <CheckCircle2 className="w-4 h-4 text-[#143D2B] shrink-0" />
                      ) : (
                        <ShieldAlert
                          className={`w-4 h-4 shrink-0 ${
                            isBlock ? "text-[#B91C1C]" : "text-[#B45309]"
                          }`}
                        />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#18181B] truncate">
                          {ev.eventType.replace(/_/g, " ")}
                        </div>
                        <div className="text-[11px] text-[#78716C] truncate md:hidden">
                          {ev.reason || ev.details}
                        </div>
                      </div>
                    </div>

                    <div className="md:col-span-2">
                      <Badge
                        tone={isPass ? "forest" : isBlock ? "danger" : "warn"}
                        className="capitalize"
                      >
                        {ev.result || ev.severity}
                      </Badge>
                    </div>

                    <div className="md:col-span-3 text-xs text-[#57534E] truncate">
                      {ev.enforcementLayer || ev.source}
                    </div>

                    <div className="md:col-span-2 font-mono text-[11px] text-[#78716C]">
                      {new Date(ev.createdAt).toLocaleTimeString()}
                    </div>

                    <div className="hidden md:flex md:col-span-1 justify-end text-[#78716C]">
                      {expanded ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </div>
                  </button>

                  {expanded && (
                    <div className="px-5 pb-4 pt-3 bg-[#FAF9F6] border-t border-[#EAE6DF] grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                      <div className="space-y-1.5">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#78716C]">
                          Explanation
                        </div>
                        <p className="text-[#18181B] leading-relaxed">
                          {ev.reason || ev.details}
                        </p>
                      </div>
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[11px]">
                        <div>
                          <dt className="text-[#78716C] font-medium">Attempted Action</dt>
                          <dd className="font-mono text-[#18181B] mt-0.5">
                            {ev.attemptedAction || "—"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#78716C] font-medium">
                            {ev.resourceType ? ev.resourceType.toUpperCase() : "Resource"}
                          </dt>
                          <dd className="font-mono text-[#18181B] mt-0.5">
                            {ev.resourceId || "—"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#78716C] font-medium">Correlation ID</dt>
                          <dd className="font-mono text-[#57534E] mt-0.5">
                            {ev.correlationId || "—"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#78716C] font-medium">Recorded At</dt>
                          <dd className="font-mono text-[#57534E] mt-0.5">
                            {new Date(ev.createdAt).toLocaleString()}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
}
