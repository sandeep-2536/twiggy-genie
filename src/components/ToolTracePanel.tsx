"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ShieldAlert,
  Wrench,
  XCircle,
} from "lucide-react";
import type { ToolTraceEntry } from "@/lib/types";

export function ToolTracePanel({ trace }: { trace: ToolTraceEntry[] }) {
  const [open, setOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (!trace || trace.length === 0) return null;
  const hasGuardrail = trace.some((t) => t.guardrailTriggered);
  const totalMs = trace.reduce((s, t) => s + (t.durationMs ?? 0), 0);

  return (
    <div className="mt-3 rounded-xl border border-[#EAE6DF] bg-[#FAF9F6] text-xs overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between px-3 py-2 hover:bg-[#F4F1EC] transition text-left cursor-pointer"
      >
        <div className="flex items-center gap-2 font-medium text-[#57534E]">
          {open ? (
            <ChevronDown className="w-3.5 h-3.5" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5" />
          )}
          <Wrench className="w-3.5 h-3.5 text-[#78716C]" />
          <span>
            MCP activity · {trace.length} {trace.length === 1 ? "tool" : "tools"}
          </span>
          <span className="font-mono text-[10px] text-[#A8A29E]">{totalMs}ms</span>
        </div>
        {hasGuardrail && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] px-2 py-0.5 text-[10px] font-semibold">
            <ShieldAlert className="w-3 h-3" />
            Guardrail Triggered
          </span>
        )}
      </button>

      {open && (
        <div className="border-t border-[#EAE6DF] divide-y divide-[#EAE6DF]">
          {trace.map((entry) => {
            const isExp = expandedId === entry.id;
            return (
              <div key={entry.id} className="bg-white">
                <button
                  type="button"
                  onClick={() => setExpandedId(isExp ? null : entry.id)}
                  className="w-full flex items-center justify-between px-3 py-2 hover:bg-[#FAF9F6] text-left gap-2 cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {entry.isError ? (
                      <XCircle className="w-3.5 h-3.5 text-[#B91C1C] shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#143D2B] shrink-0" />
                    )}
                    <code className="font-mono text-[11px] font-semibold text-[#18181B] truncate">
                      {entry.toolName}
                    </code>
                    {entry.guardrailTriggered && (
                      <span className="rounded-full bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A] px-1.5 py-0 text-[9px] font-semibold shrink-0">
                        shielded
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[10px] text-[#A8A29E] shrink-0">
                    {entry.durationMs ?? 0}ms
                  </span>
                </button>
                {isExp && (
                  <div className="px-3 pb-3 space-y-2 bg-[#FAF9F6]">
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[#78716C] mb-1">
                        Arguments
                      </div>
                      <pre className="font-mono text-[10px] bg-[#18181B] text-[#F4F1EC] rounded-lg p-2.5 overflow-x-auto max-h-32">
                        {JSON.stringify(entry.args ?? {}, null, 2)}
                      </pre>
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[#78716C] mb-1">
                        Response
                      </div>
                      <pre className="font-mono text-[10px] bg-white text-[#18181B] rounded-lg p-2.5 overflow-x-auto max-h-44 border border-[#EAE6DF]">
                        {JSON.stringify(entry.result ?? {}, null, 2)}
                      </pre>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
