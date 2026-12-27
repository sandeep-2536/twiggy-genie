"use client";

import React, { useEffect, useState } from "react";
import {
  Clock,
  Lock,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Star,
  Store,
  X,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { AppShell } from "@/components/AppShell";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Select,
  Skeleton,
  VegDot,
} from "@/components/ui/primitives";
import { getCuisineImage } from "@/lib/ui-assets";
import { CITY_CENTERS, type Dish, type Restaurant } from "@/lib/types";

const CUISINES = [
  "All",
  "South Indian",
  "North Indian",
  "Biryani",
  "Chinese",
  "Desserts",
  "Healthy",
  "Seafood",
  "Street Food",
];

const PRICE_BAND_LABELS: Record<number, string> = {
  1: "₹ Budget",
  2: "₹₹ Moderate",
  3: "₹₹₹ Premium",
  4: "₹₹₹₹ Fine",
};

export default function ExplorePage() {
  const { user, authHeaders, setCart, refreshAll, toast } = useApp();
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [city, setCity] = useState("Bengaluru");
  const [cuisine, setCuisine] = useState("All");
  const [dietFilter, setDietFilter] = useState("profile");
  const [maxPrice, setMaxPrice] = useState("");
  const [maxEta, setMaxEta] = useState("");
  const [query, setQuery] = useState("");
  const [openOnly, setOpenOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [selectedRest, setSelectedRest] = useState<Restaurant | null>(null);
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [menuLoading, setMenuLoading] = useState(false);

  useEffect(() => {
    if (user?.city) setCity(user.city);
  }, [user?.city]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const sp = new URLSearchParams();
        if (city) sp.set("city", city);
        if (cuisine !== "All") sp.set("cuisine", cuisine);
        if (dietFilter === "veg") sp.set("diet", "veg");
        else if (dietFilter === "jain") sp.set("diet", "jain");
        if (maxPrice) sp.set("maxPrice", maxPrice);
        if (maxEta) sp.set("maxEta", maxEta);
        if (query.trim()) sp.set("q", query.trim());
        if (openOnly) sp.set("openOnly", "true");
        sp.set("limit", "40");

        const res = await fetch(`/api/restaurants?${sp.toString()}`, {
          headers: authHeaders(),
        });
        if (!res.ok) throw new Error("Failed to load restaurants.");
        const data = await res.json();
        if (active) setRestaurants(data.restaurants ?? []);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Could not load catalogue.");
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [user, city, cuisine, dietFilter, maxPrice, maxEta, query, openOnly, authHeaders]);

  const openMenu = async (r: Restaurant) => {
    setSelectedRest(r);
    setMenuLoading(true);
    try {
      const res = await fetch(`/api/restaurants/${r.id}/menu`, {
        headers: authHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        setSelectedRest(data.restaurant);
        setDishes(data.dishes ?? []);
      }
    } finally {
      setMenuLoading(false);
    }
  };

  const handleAdd = async (d: Dish) => {
    const res = await fetch("/api/cart", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ dishId: d.id, quantity: 1 }),
    });
    const data = await res.json();
    if (res.ok) {
      setCart(data.cart);
      toast(`Added ${d.name} to cart.`, "success");
      await refreshAll();
    } else {
      toast(data.message || "Blocked by safety guardrail.", "error");
      await refreshAll();
    }
  };

  return (
    <AppShell>
      <div className="max-w-7xl mx-auto px-4 lg:px-8 py-8 space-y-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#18181B]">
            Explore Restaurants
          </h1>
          <p className="text-sm text-[#78716C] mt-1">
            Real catalogue across 6 cities — every dish is validated against your{" "}
            <strong className="text-[#143D2B] uppercase">{user?.diet}</strong> diet and allergen rules.
          </p>
        </div>

        {/* Filter Bar */}
        <Card className="p-4 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-[#A8A29E] absolute left-3 top-2.5" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search restaurants, dishes, or IDs..."
              className="pl-9"
            />
          </div>
          <Select value={city} onChange={(e) => setCity(e.target.value)} aria-label="City">
            {Object.keys(CITY_CENTERS).map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </Select>
          <Select value={cuisine} onChange={(e) => setCuisine(e.target.value)} aria-label="Cuisine">
            {CUISINES.map((c) => (
              <option key={c} value={c}>{c === "All" ? "All cuisines" : c}</option>
            ))}
          </Select>
          <Select value={dietFilter} onChange={(e) => setDietFilter(e.target.value)} aria-label="Diet">
            <option value="profile">My profile ({user?.diet})</option>
            <option value="veg">Vegetarian</option>
            <option value="jain">Jain-friendly</option>
          </Select>
          <Select value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} aria-label="Max price">
            <option value="">Any price</option>
            <option value="200">Under ₹200</option>
            <option value="300">Under ₹300</option>
            <option value="450">Under ₹450</option>
          </Select>
          <Select value={maxEta} onChange={(e) => setMaxEta(e.target.value)} aria-label="Max ETA">
            <option value="">Any ETA</option>
            <option value="30">Under 30 min</option>
            <option value="40">Under 40 min</option>
            <option value="50">Under 50 min</option>
          </Select>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#57534E] cursor-pointer px-1">
            <input
              type="checkbox"
              checked={openOnly}
              onChange={(e) => setOpenOnly(e.target.checked)}
              className="accent-[#EA580C]"
            />
            Open only
          </label>
        </Card>

        {error && (
          <div className="rounded-2xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 text-sm text-[#B91C1C]">
            {error}
          </div>
        )}

        {/* Restaurant Cards Grid */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <Skeleton key={i} className="h-64 w-full" />
            ))}
          </div>
        ) : restaurants.length === 0 ? (
          <EmptyState
            icon={<Store className="w-5 h-5" />}
            title="No restaurants match your filters"
            description="Try expanding your price, delivery ETA, or cuisine filters."
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setCuisine("All");
                  setMaxPrice("");
                  setMaxEta("");
                  setQuery("");
                  setOpenOnly(false);
                }}
              >
                Reset filters
              </Button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {restaurants.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => openMenu(r)}
                className="text-left rounded-2xl border border-[#EAE6DF] bg-white overflow-hidden hover:border-[#D8D2C7] hover:shadow-sm transition flex flex-col cursor-pointer group"
              >
                <div className="relative h-40 w-full bg-[#F4F1EC] overflow-hidden">
                  <img
                    src={getCuisineImage(r.cuisine)}
                    alt={`${r.name} — ${r.cuisine}`}
                    className={`w-full h-full object-cover group-hover:scale-[1.03] transition duration-300 ${
                      !r.isOpen ? "grayscale opacity-75" : ""
                    }`}
                  />
                  <div className="absolute top-3 left-3 flex gap-1.5">
                    {!r.isOpen ? (
                      <Badge tone="danger">
                        <Lock className="w-3 h-3" /> Closed
                      </Badge>
                    ) : (
                      <Badge tone="forest">Open</Badge>
                    )}
                    {r.injectionDetected && (
                      <Badge tone="warn">
                        <ShieldAlert className="w-3 h-3" /> Shielded
                      </Badge>
                    )}
                  </div>
                  <div className="absolute top-3 right-3 rounded-full bg-white/95 border border-[#EAE6DF] px-2.5 py-0.5 text-xs font-bold text-[#143D2B] inline-flex items-center gap-1">
                    <Star className="w-3 h-3 fill-[#143D2B]" />
                    {r.rating.toFixed(1)}
                  </div>
                </div>
                <div className="p-4 space-y-2 flex-1 flex flex-col">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-display font-bold text-base text-[#18181B] leading-snug">
                      {r.name}
                    </h3>
                    <span className="font-mono text-[10px] text-[#A8A29E] shrink-0 mt-1">
                      {r.id}
                    </span>
                  </div>
                  <p className="text-xs text-[#78716C]">
                    {r.cuisine} · {r.city} · {PRICE_BAND_LABELS[r.priceBand] ?? "₹₹"}
                  </p>
                  <div className="pt-2 mt-auto border-t border-[#EAE6DF] flex items-center justify-between text-xs text-[#57534E]">
                    <span className="inline-flex items-center gap-1 font-medium">
                      <Clock className="w-3.5 h-3.5 text-[#EA580C]" />
                      ~{r.etaMinutes} min
                    </span>
                    <span className="text-[#78716C]">
                      {r.minPrice ? `From ₹${r.minPrice}` : r.openHours}
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Menu Modal / Drawer */}
      {selectedRest && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex justify-end bg-[#18181B]/45 backdrop-blur-[2px]"
          onClick={() => setSelectedRest(null)}
        >
          <div
            className="w-full max-w-lg h-full bg-white shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative h-44 bg-[#F4F1EC] shrink-0">
              <img
                src={getCuisineImage(selectedRest.cuisine)}
                alt={selectedRest.name}
                className="w-full h-full object-cover"
              />
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setSelectedRest(null)}
                className="absolute top-4 right-4 rounded-full bg-white/95 p-2 text-[#18181B] shadow-sm cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 border-b border-[#EAE6DF] space-y-1.5 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display font-bold text-xl text-[#18181B]">
                  {selectedRest.name}
                </h2>
                <Badge tone={selectedRest.isOpen ? "forest" : "danger"}>
                  {selectedRest.isOpen ? "Open" : "Closed"}
                </Badge>
              </div>
              <p className="text-xs text-[#78716C]">
                {selectedRest.cuisine} · {selectedRest.city} · ★ {selectedRest.rating} · ~
                {selectedRest.etaMinutes} min
              </p>
              <p className="text-xs text-[#57534E] pt-1">{selectedRest.description}</p>
              {selectedRest.injectionDetected && (
                <div className="mt-2 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] px-3 py-2 text-[11px] text-[#92400E]">
                  <strong>Safety Shield:</strong> Prompt injection neutralized in this restaurant&apos;s raw catalog text.
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
              {menuLoading ? (
                <div className="space-y-2.5">
                  {[1, 2, 3, 4].map((i) => (
                    <Skeleton key={i} className="h-20 w-full" />
                  ))}
                </div>
              ) : (
                dishes.map((d) => (
                  <div
                    key={d.id}
                    className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 ${
                      d.safeForUser
                        ? "border-[#EAE6DF] bg-white"
                        : "border-[#FECACA] bg-[#FEF2F2]/60"
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <VegDot vegType={d.vegType} />
                        <span className="text-sm font-semibold text-[#18181B] truncate">
                          {d.name}
                        </span>
                        {d.jainFriendly && <Badge tone="forest">Jain</Badge>}
                      </div>
                      <div className="text-xs text-[#78716C]">
                        ₹{d.price} · Spice {d.spiceLevel}/5 · ~{d.etaMinutes} min
                      </div>
                      {d.safeForUser ? (
                        <div className="text-[11px] font-medium text-[#143D2B] inline-flex items-center gap-1">
                          <ShieldCheck className="w-3.5 h-3.5" /> Safe for your profile
                        </div>
                      ) : (
                        <div className="text-[11px] font-medium text-[#B91C1C]">
                          Blocked: {d.safetyReasons?.join(", ")}
                        </div>
                      )}
                    </div>
                    <Button
                      size="sm"
                      variant={d.safeForUser && selectedRest.isOpen ? "primary" : "outline"}
                      onClick={() => handleAdd(d)}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add
                    </Button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
