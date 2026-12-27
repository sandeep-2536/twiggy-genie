"use client";

import React, { useState } from "react";
import { ShieldCheck, Sparkles, X } from "lucide-react";
import { Button, Card, Input, Select } from "@/components/ui/primitives";
import { CITY_CENTERS, type Diet, type UserProfile } from "@/lib/types";

const ALLERGENS = [
  "peanut",
  "dairy",
  "gluten",
  "egg",
  "shellfish",
  "soy",
  "tree_nut",
];

export function AuthModal({
  mode,
  initialUser,
  onClose,
  onAuthenticated,
}: {
  mode: "auth" | "profile";
  initialUser?: UserProfile | null;
  onClose?: () => void;
  onAuthenticated: (user: UserProfile, token: string) => void;
}) {
  const [tab, setTab] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("aarav@twiggy.app");
  const [password, setPassword] = useState("Password123!");
  const [name, setName] = useState(initialUser?.name ?? "");
  const [city, setCity] = useState(initialUser?.city ?? "Bengaluru");
  const [address, setAddress] = useState(initialUser?.address ?? "");
  const [diet, setDiet] = useState<Diet>(initialUser?.diet ?? "veg");
  const [allergens, setAllergens] = useState<string[]>(
    initialUser?.allergens ?? ["peanut"]
  );
  const [budget, setBudget] = useState(
    String(initialUser?.defaultBudget ?? 500)
  );
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
    );
  };

  const quickDemoLogin = async (demoEmail: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: demoEmail, password: "Password123!" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Demo login failed");
      onAuthenticated(data.user, data.token);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Login failed");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      if (mode === "profile") {
        const tok = localStorage.getItem("twiggy_token") || "";
        const res = await fetch("/api/profile", {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
          },
          body: JSON.stringify({
            name: name || initialUser?.name,
            city,
            address: address || undefined,
            diet,
            allergens,
            defaultBudget: Number(budget) || 500,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || "Update failed");
        onAuthenticated(data.user, tok);
        onClose?.();
        return;
      }

      const endpoint = tab === "login" ? "/api/auth/login" : "/api/auth/signup";
      const payload =
        tab === "login"
          ? { email, password }
          : {
              name: name || "Twiggy User",
              email,
              password,
              city,
              address: address || undefined,
              diet,
              allergens,
              defaultBudget: Number(budget) || 500,
            };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Authentication failed");
      onAuthenticated(data.user, data.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#FAF9F6] p-4 fixed inset-0 z-50">
      <div className="w-full max-w-[920px] grid grid-cols-1 md:grid-cols-12 rounded-3xl overflow-hidden border border-[#EAE6DF] bg-white shadow-[0_12px_40px_rgba(24,24,27,0.08)]">
        {/* Left editorial brand panel */}
        <div className="hidden md:flex md:col-span-5 relative flex-col justify-between p-8 bg-[#143D2B] text-white overflow-hidden">
          <img
            src="/images/cuisine-north-indian.webp"
            alt="Signature Indian dining"
            className="absolute inset-0 w-full h-full object-cover opacity-25"
          />
          <div className="relative z-10 flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#EA580C] flex items-center justify-center">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <span className="font-display font-extrabold text-lg tracking-tight">
              Twiggy Genie
            </span>
          </div>

          <div className="relative z-10 space-y-3">
            <h2 className="font-display text-2xl font-bold leading-tight">
              Order with AI. Protected by code.
            </h2>
            <p className="text-sm text-[#DCEBE3] leading-relaxed">
              Every dish recommendation, cart mutation, and checkout confirmation is validated against your diet and allergen profile in real time.
            </p>
            <div className="flex flex-wrap gap-2 pt-2 text-[11px] font-semibold">
              <span className="rounded-full bg-white/15 px-3 py-1">120 Restaurants</span>
              <span className="rounded-full bg-white/15 px-3 py-1">3,000 Dishes</span>
              <span className="rounded-full bg-white/15 px-3 py-1">MCP Native</span>
            </div>
          </div>
        </div>

        {/* Right auth form */}
        <div className="md:col-span-7 p-6 sm:p-8 max-h-[90vh] overflow-y-auto relative">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="absolute right-5 top-5 rounded-full p-1.5 text-[#78716C] hover:bg-[#F4F1EC]"
            >
              <X className="w-4 h-4" />
            </button>
          )}

          <div className="mb-5">
            <div className="md:hidden flex items-center gap-2 mb-3">
              <div className="w-8 h-8 rounded-xl bg-[#EA580C] flex items-center justify-center">
                <Sparkles className="w-4 h-4 text-white" />
              </div>
              <span className="font-display font-extrabold text-base text-[#18181B]">
                Twiggy Genie
              </span>
            </div>
            <h1 className="font-display text-2xl font-bold text-[#18181B]">
              {mode === "profile"
                ? "Safety Profile"
                : tab === "login"
                ? "Welcome back"
                : "Create your account"}
            </h1>
            <p className="text-sm text-[#78716C] mt-1">
              {mode === "profile"
                ? "Guardrails enforce these preferences across Genie and all MCP clients."
                : "Sign in to order across 6 cities with personalized AI safety guardrails."}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "auth" && (
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#F4F1EC] p-1">
                <button
                  type="button"
                  onClick={() => setTab("login")}
                  className={`rounded-lg py-2 text-xs font-semibold transition ${
                    tab === "login"
                      ? "bg-white text-[#18181B] shadow-xs"
                      : "text-[#57534E]"
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab("signup");
                    setEmail("");
                    setPassword("");
                  }}
                  className={`rounded-lg py-2 text-xs font-semibold transition ${
                    tab === "signup"
                      ? "bg-white text-[#18181B] shadow-xs"
                      : "text-[#57534E]"
                  }`}
                >
                  Create Account
                </button>
              </div>
            )}

            {mode === "auth" && tab === "login" && (
              <div className="rounded-2xl bg-[#FAF9F6] border border-[#EAE6DF] p-3.5 space-y-2.5">
                <div className="text-[11px] font-bold text-[#57534E] uppercase tracking-wider">
                  Instant Demo Accounts
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => quickDemoLogin("aarav@twiggy.app")}
                    className="rounded-xl bg-white border border-[#EAE6DF] hover:border-[#EA580C] px-3 py-2.5 text-left transition cursor-pointer"
                  >
                    <div className="text-xs font-bold text-[#18181B]">Aarav · Bengaluru</div>
                    <div className="text-[11px] text-[#78716C] mt-0.5">Veg · No peanut</div>
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => quickDemoLogin("diya@twiggy.app")}
                    className="rounded-xl bg-white border border-[#EAE6DF] hover:border-[#143D2B] px-3 py-2.5 text-left transition cursor-pointer"
                  >
                    <div className="text-xs font-bold text-[#18181B]">Diya · Mumbai</div>
                    <div className="text-[11px] text-[#78716C] mt-0.5">Jain · No gluten</div>
                  </button>
                </div>
              </div>
            )}

            {(mode === "profile" || tab === "signup") && (
              <div>
                <label className="block text-xs font-semibold text-[#18181B] mb-1">
                  Full name
                </label>
                <Input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Priya Verma"
                />
              </div>
            )}

            {mode === "auth" && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-[#18181B] mb-1">
                    Email address
                  </label>
                  <Input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#18181B] mb-1">
                    Password
                  </label>
                  <Input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                  />
                </div>
              </>
            )}

            {(mode === "profile" || tab === "signup") && (
              <>
                <div className="grid grid-cols-2 gap-3">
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
                        <option key={c} value={c}>
                          {c}
                        </option>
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
                    Delivery address (locked against prompt injections)
                  </label>
                  <Input
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder={CITY_CENTERS[city]?.defaultAddress}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#18181B] mb-1.5">
                    Dietary preference
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(["veg", "jain", "eggetarian", "nonveg"] as Diet[]).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setDiet(d)}
                        className={`rounded-xl py-2 text-xs font-semibold capitalize border transition cursor-pointer ${
                          diet === d
                            ? "bg-[#143D2B] text-white border-[#143D2B]"
                            : "bg-white text-[#57534E] border-[#EAE6DF] hover:border-[#D8D2C7]"
                        }`}
                      >
                        {d === "eggetarian" ? "Egg" : d}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#18181B] mb-1.5">
                    Allergens to strictly block
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {ALLERGENS.map((a) => {
                      const active = allergens.includes(a);
                      return (
                        <button
                          key={a}
                          type="button"
                          onClick={() => toggleAllergen(a)}
                          className={`rounded-full px-3 py-1 text-xs font-medium border transition cursor-pointer capitalize ${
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
              </>
            )}

            {error && (
              <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-3.5 py-2.5 text-xs text-[#B91C1C]">
                {error}
              </div>
            )}

            <Button type="submit" disabled={loading} size="lg" className="w-full">
              <ShieldCheck className="w-4 h-4" />
              {loading
                ? "Please wait..."
                : mode === "profile"
                ? "Save Safety Profile"
                : tab === "login"
                ? "Sign In to Twiggy Genie"
                : "Create Protected Account"}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
