"use client";

import React from "react";
import { useApp } from "@/components/AppProvider";
import { AppShell } from "@/components/AppShell";
import { ShieldDashboard } from "@/components/ShieldDashboard";

export default function ShieldPage() {
  const { guardrailEvents, guardrailSummary } = useApp();

  return (
    <AppShell>
      <div className="max-w-6xl mx-auto px-4 lg:px-8 py-8 space-y-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#18181B]">
            Safety Shield
          </h1>
          <p className="text-sm text-[#78716C] mt-1">
            Immutable, server-generated audit trail of every allergen block, diet enforcement, prompt injection neutralized, and checkout gate for your account.
          </p>
        </div>
        <ShieldDashboard events={guardrailEvents} summary={guardrailSummary} />
      </div>
    </AppShell>
  );
}
