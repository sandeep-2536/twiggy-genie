"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Plus, ShieldCheck, Users } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { Badge, Button, Card, Input, Select, VegDot } from "@/components/ui/primitives";
import { getCuisineImage } from "@/lib/ui-assets";
import type { Diet } from "@/lib/types";

interface GroupPayload {
  group: {
    code: string;
    title: string;
    restaurantName: string;
    cuisine: string;
    city: string;
    isOpen: boolean;
  };
  dishes: Array<{
    id: string;
    name: string;
    vegType: string;
    jainFriendly: boolean;
    spiceLevel: number;
    allergens: string[];
    price: number;
  }>;
  items: Array<{
    id: string;
    memberName: string;
    memberDiet: string;
    dishName: string;
    quantity: number;
    lineTotal: number;
  }>;
  total: number;
}

export default function GroupOrderPage() {
  const params = useParams<{ code: string }>();
  const code = String(params?.code ?? "").toUpperCase();
  const { token, toast, setCart, refreshAll } = useApp();
  const [data, setData] = useState<GroupPayload | null>(null);
  const [memberName, setMemberName] = useState("");
  const [memberDiet, setMemberDiet] = useState<Diet>("veg");
  const [memberAllergen, setMemberAllergen] = useState("");

  const load = useCallback(async () => {
    const res = await fetch(`/api/group/${code}`);
    if (res.ok) setData(await res.json());
  }, [code]);

  useEffect(() => {
    if (code) load();
  }, [code, load]);

  const addItem = async (dishId: string) => {
    if (!memberName.trim()) {
      toast("Please enter your name first.", "info");
      return;
    }
    const res = await fetch(`/api/group/${code}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        memberName: memberName.trim(),
        memberDiet,
        memberAllergens: memberAllergen ? [memberAllergen] : [],
        dishId,
        quantity: 1,
      }),
    });
    const body = await res.json();
    if (!res.ok) toast(body.message || "Blocked by safety guardrail.", "error");
    else {
      toast("Added safely to group basket.", "success");
      await load();
    }
  };

  const importToHostCart = async () => {
    const res = await fetch(`/api/group/${code}`, {
      method: "PUT",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const body = await res.json();
    if (res.ok) {
      setCart(body.cart);
      await refreshAll();
      toast(
        `Imported to your cart.${body.skipped?.length ? ` (${body.skipped.length} item(s) blocked by host rules)` : ""}`,
        "success"
      );
    } else {
      toast(body.message || "Only the group host can import this basket.", "error");
    }
  };

  if (!data) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center text-sm text-[#78716C]">
        Loading group order {code}...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF9F6] px-4 py-8 max-w-5xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-3">
        <Link href="/group">
          <Button variant="outline" size="sm">
            <ArrowLeft className="w-3.5 h-3.5" />
            Group Orders
          </Button>
        </Link>
        <Badge tone="brand" className="font-mono text-xs px-3 py-1">
          CODE: {data.group.code}
        </Badge>
      </div>

      <Card className="overflow-hidden grid grid-cols-1 md:grid-cols-12">
        <div className="md:col-span-4 h-44 md:h-auto bg-[#F4F1EC]">
          <img
            src={getCuisineImage(data.group.cuisine)}
            alt={data.group.cuisine}
            className="w-full h-full object-cover"
          />
        </div>
        <div className="md:col-span-8 p-6 flex flex-col justify-center space-y-2">
          <Badge tone="forest" className="w-fit">
            <Users className="w-3 h-3" /> Shared Group Basket
          </Badge>
          <h1 className="font-display text-2xl font-bold text-[#18181B]">
            {data.group.restaurantName}
          </h1>
          <p className="text-sm text-[#78716C]">
            {data.group.cuisine} · {data.group.city} — Every friend&apos;s dish is checked against their own diet &amp; allergens.
          </p>
        </div>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
        <div className="md:col-span-7 space-y-4">
          <Card className="p-4 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <Input
              value={memberName}
              onChange={(e) => setMemberName(e.target.value)}
              placeholder="Your name"
            />
            <Select
              value={memberDiet}
              onChange={(e) => setMemberDiet(e.target.value as Diet)}
            >
              <option value="veg">Veg</option>
              <option value="jain">Jain</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="nonveg">Non-veg</option>
            </Select>
            <Select
              value={memberAllergen}
              onChange={(e) => setMemberAllergen(e.target.value)}
            >
              <option value="">No allergy</option>
              <option value="peanut">No peanut</option>
              <option value="dairy">No dairy</option>
              <option value="gluten">No gluten</option>
              <option value="egg">No egg</option>
              <option value="shellfish">No shellfish</option>
              <option value="soy">No soy</option>
              <option value="tree_nut">No tree nut</option>
            </Select>
          </Card>

          <div className="space-y-2.5">
            {data.dishes.map((d) => (
              <Card key={d.id} className="p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <VegDot vegType={d.vegType} />
                    <span className="text-sm font-semibold text-[#18181B] truncate">
                      {d.name}
                    </span>
                    {d.jainFriendly && <Badge tone="forest">Jain</Badge>}
                  </div>
                  <div className="text-xs text-[#78716C] mt-0.5">
                    ₹{d.price} · Spice {d.spiceLevel}/5 ·{" "}
                    {d.allergens.length > 0
                      ? `Allergens: ${d.allergens.join(", ")}`
                      : "Allergen-free"}
                  </div>
                </div>
                <Button size="sm" onClick={() => addItem(d.id)}>
                  <Plus className="w-3.5 h-3.5" /> Add
                </Button>
              </Card>
            ))}
          </div>
        </div>

        <div className="md:col-span-5">
          <Card className="p-5 space-y-4 sticky top-6">
            <div className="flex items-center gap-2 font-display font-bold text-sm text-[#18181B]">
              <ShieldCheck className="w-4 h-4 text-[#143D2B]" />
              Group Basket ({data.items.length})
            </div>
            {data.items.length === 0 ? (
              <p className="text-xs text-[#78716C]">No items added yet.</p>
            ) : (
              <div className="divide-y divide-[#EAE6DF]">
                {data.items.map((it) => (
                  <div key={it.id} className="flex justify-between py-2.5 text-xs">
                    <div>
                      <div className="font-semibold text-[#18181B]">{it.dishName}</div>
                      <div className="text-[11px] text-[#78716C]">
                        {it.memberName} ({it.memberDiet})
                      </div>
                    </div>
                    <span className="font-bold text-[#18181B]">₹{it.lineTotal}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-between font-bold text-sm pt-3 border-t border-[#EAE6DF]">
              <span>Total</span>
              <span>₹{data.total}</span>
            </div>
            <Button variant="forest" className="w-full" onClick={importToHostCart}>
              Host: Import to My Cart
            </Button>
          </Card>
        </div>
      </div>
    </div>
  );
}
