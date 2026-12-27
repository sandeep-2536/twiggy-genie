"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Copy, ExternalLink, Plus, Users } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { AppShell } from "@/components/AppShell";
import { Button, Card, Input, Select } from "@/components/ui/primitives";
import type { Restaurant } from "@/lib/types";

export default function GroupOrdersIndexPage() {
  const { user, authHeaders, toast } = useApp();
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [restaurantId, setRestaurantId] = useState("");
  const [title, setTitle] = useState("Team Lunch Order");
  const [creating, setCreating] = useState(false);
  const [createdLink, setCreatedLink] = useState<{ code: string; url: string } | null>(null);
  const [joinCode, setJoinCode] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!user) return;
    fetch(`/api/restaurants?city=${encodeURIComponent(user.city)}&openOnly=true&limit=25`, {
      headers: authHeaders(),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        const list = d.restaurants ?? [];
        setRestaurants(list);
        if (list[0]) setRestaurantId(list[0].id);
      })
      .catch(() => {});
  }, [user, authHeaders]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restaurantId) return;
    setCreating(true);
    try {
      const res = await fetch("/api/group", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ restaurantId, title }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Could not create group order.");
      setCreatedLink({
        code: data.code,
        url: `${window.location.origin}${data.sharePath}`,
      });
      toast(`Group order ${data.code} created.`, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to create group order.", "error");
    } finally {
      setCreating(false);
    }
  };

  return (
    <AppShell>
      <div className="max-w-3xl mx-auto px-4 lg:px-8 py-8 space-y-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#18181B]">
            Group Orders
          </h1>
          <p className="text-sm text-[#78716C] mt-1">
            Share a single link with friends or teammates. Every member&apos;s dish is validated against their own diet and allergens.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <Card className="p-6 space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-[#18181B]">
              <Plus className="w-4 h-4 text-[#EA580C]" />
              Start a Group Order
            </div>
            <form onSubmit={handleCreate} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#57534E] mb-1">
                  Order title
                </label>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} required />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#57534E] mb-1">
                  Open restaurant ({user?.city})
                </label>
                <Select
                  value={restaurantId}
                  onChange={(e) => setRestaurantId(e.target.value)}
                  className="w-full"
                >
                  {restaurants.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} · {r.cuisine}
                    </option>
                  ))}
                </Select>
              </div>
              <Button type="submit" disabled={creating || !restaurantId} className="w-full">
                {creating ? "Creating..." : "Create Shareable Link"}
              </Button>
            </form>

            {createdLink && (
              <div className="rounded-xl bg-[#FAF9F6] border border-[#EAE6DF] p-3 space-y-2">
                <div className="text-[11px] font-bold text-[#143D2B]">
                  Group Code: {createdLink.code}
                </div>
                <div className="flex items-center gap-2">
                  <Input readOnly value={createdLink.url} className="text-xs font-mono" />
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label="Copy link"
                    onClick={() => {
                      navigator.clipboard.writeText(createdLink.url);
                      setCopied(true);
                      toast("Copied share link.", "success");
                      setTimeout(() => setCopied(false), 1800);
                    }}
                  >
                    {copied ? <Check className="w-4 h-4 text-[#143D2B]" /> : <Copy className="w-4 h-4" />}
                  </Button>
                </div>
                <Link href={`/group/${createdLink.code}`}>
                  <Button variant="forest" size="sm" className="w-full mt-1">
                    Open Group Basket
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Button>
                </Link>
              </div>
            )}
          </Card>

          <Card className="p-6 space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-[#18181B]">
              <Users className="w-4 h-4 text-[#143D2B]" />
              Join with a Code
            </div>
            <p className="text-xs text-[#78716C] leading-relaxed">
              Received a 6-character code from a friend? Enter it below to add your dishes with your personal dietary and allergen guardrails.
            </p>
            <div className="space-y-3">
              <Input
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="e.g. A1B2C3"
                className="font-mono uppercase"
              />
              <Link href={joinCode.trim() ? `/group/${joinCode.trim()}` : "#"}>
                <Button variant="outline" className="w-full" disabled={!joinCode.trim()}>
                  Join Group Order
                </Button>
              </Link>
            </div>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
