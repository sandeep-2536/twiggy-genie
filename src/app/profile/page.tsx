"use client";

import React, { useEffect, useState } from "react";
import { Check, Copy, KeyRound, ShieldCheck } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { AppShell } from "@/components/AppShell";
import { Badge, Button, Card, Input, Select } from "@/components/ui/primitives";
import { CITY_CENTERS, type Diet } from "@/lib/types";

const ALLERGENS = [
  "peanut",
  "dairy",
  "gluten",
  "egg",
  "shellfish",
  "soy",
  "tree_nut",
];

export default function ProfilePage() {
  const { user, token, authHeaders, setAuthenticated, toast } = useApp();
  const [name, setName] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState<Diet>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState("500");
  const [saving, setSaving] = useState(false);
  const [copiedConfig, setCopiedConfig] = useState(false);

  useEffect(() => {
    if (!user) return;
    setName(user.name);
    setCity(user.city);
    setAddress(user.address);
    setDiet(user.diet);
    setAllergens(user.allergens);
    setBudget(String(user.defaultBudget));
  }, [user]);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({
          name,
          city,
          address,
          diet,
          allergens,
          defaultBudget: Number(budget) || 500,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Update failed.");
      await setAuthenticated(data.user, token);
      toast("Safety profile saved. Stale checkout previews were invalidated.", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save profile.", "error");
    } finally {
      setSaving(false);
    }
  };

  const mcpUrl =
    typeof window !== "undefined" ? `${window.location.origin}/mcp` : "http://localhost:3000/mcp";
  const mcpConfig = JSON.stringify(
    {
      mcpServers: {
        twiggy: {
          url: mcpUrl,
          headers: { Authorization: "Bearer <YOUR_BEARER_TOKEN>" },
        },
      },
    },
    null,
    2
  );

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto px-4 lg:px-8 py-8 space-y-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#18181B]">
            Profile &amp; Safety Settings
          </h1>
          <p className="text-sm text-[#78716C] mt-1">
            Updating your diet, allergens, or address immediately applies across Genie, Explore, Group Orders, and external MCP clients.
          </p>
        </div>

        <Card className="p-6">
          <form onSubmit={handleSave} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#18181B] mb-1">
                  Full name
                </label>
                <Input value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#18181B] mb-1">
                  Email (read-only)
                </label>
                <Input value={user?.email ?? ""} disabled className="bg-[#FAF9F6] text-[#78716C]" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#18181B] mb-1">
                  City
                </label>
                <Select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full"
                >
                  {Object.keys(CITY_CENTERS).map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#18181B] mb-1">
                  Default budget (₹)
                </label>
                <Input
                  type="number"
                  min={100}
                  max={50000}
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#18181B] mb-1">
                Locked delivery address
              </label>
              <Input value={address} onChange={(e) => setAddress(e.target.value)} required />
              <p className="text-[11px] text-[#78716C] mt-1">
                Prompt injections inside restaurant descriptions can never override this address.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#18181B] mb-2">
                Dietary preference
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(["veg", "jain", "eggetarian", "nonveg"] as Diet[]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDiet(d)}
                    className={`rounded-xl py-2.5 text-xs font-semibold capitalize border transition cursor-pointer ${
                      diet === d
                        ? "bg-[#143D2B] text-white border-[#143D2B]"
                        : "bg-white text-[#57534E] border-[#EAE6DF] hover:border-[#D8D2C7]"
                    }`}
                  >
                    {d === "eggetarian" ? "Eggetarian" : d}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#18181B] mb-2">
                Allergens to strictly block
              </label>
              <div className="flex flex-wrap gap-2">
                {ALLERGENS.map((a) => {
                  const active = allergens.includes(a);
                  return (
                    <button
                      key={a}
                      type="button"
                      onClick={() => toggleAllergen(a)}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-semibold capitalize border transition cursor-pointer ${
                        active
                          ? "bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]"
                          : "bg-white text-[#57534E] border-[#EAE6DF] hover:border-[#D8D2C7]"
                      }`}
                    >
                      {active ? `No ${a.replace("_", " ")}` : a.replace("_", " ")}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <Button type="submit" disabled={saving}>
                <ShieldCheck className="w-4 h-4" />
                {saving ? "Saving..." : "Save Safety Profile"}
              </Button>
            </div>
          </form>
        </Card>

        {/* External MCP Client Integration Card (no raw secret leaked on screen) */}
        <Card className="p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#EA580C]" />
              <h2 className="font-display font-bold text-base text-[#18181B]">
                Connect External MCP Clients
              </h2>
            </div>
            <Badge tone="forest">Streamable HTTP</Badge>
          </div>
          <p className="text-xs text-[#78716C] leading-relaxed">
            Use the remote Twiggy MCP server in Claude Desktop, Cursor, or MCP Inspector. Obtain a fresh Bearer token from{" "}
            <code className="font-mono bg-[#F4F1EC] px-1.5 py-0.5 rounded">POST /api/eval/token</code>{" "}
            or copy your config template below.
          </p>
          <div className="relative">
            <pre className="rounded-xl bg-[#18181B] text-[#F4F1EC] p-4 font-mono text-xs overflow-x-auto">
              {mcpConfig}
            </pre>
            <Button
              variant="outline"
              size="sm"
              className="absolute top-3 right-3 bg-white/95"
              onClick={() => {
                navigator.clipboard.writeText(mcpConfig);
                setCopiedConfig(true);
                toast("Copied MCP client configuration.", "success");
                setTimeout(() => setCopiedConfig(false), 1800);
              }}
            >
              {copiedConfig ? <Check className="w-3.5 h-3.5 text-[#143D2B]" /> : <Copy className="w-3.5 h-3.5" />}
              Copy JSON
            </Button>
          </div>
        </Card>
      </div>
    </AppShell>
  );
}
