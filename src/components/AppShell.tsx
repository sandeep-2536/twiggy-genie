"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Compass,
  LogOut,
  Receipt,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  User,
  Users,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { AuthModal } from "@/components/AuthModal";
import { Badge, Skeleton } from "@/components/ui/primitives";

const NAV_ITEMS = [
  { href: "/", label: "Genie", icon: Sparkles },
  { href: "/explore", label: "Explore", icon: Compass },
  { href: "/orders", label: "My Orders", icon: Receipt },
  { href: "/group", label: "Group Orders", icon: Users },
  { href: "/shield", label: "Safety Shield", icon: ShieldCheck },
  { href: "/profile", label: "Profile", icon: User },
];

export function AppShell({
  children,
  onCartClick,
  fullHeight = false,
}: {
  children: React.ReactNode;
  onCartClick?: () => void;
  fullHeight?: boolean;
}) {
  const pathname = usePathname();
  const { user, booting, cart, guardrailSummary, setAuthenticated, logout } = useApp();

  if (booting) {
    return (
      <div className="min-h-screen flex bg-[#FAF9F6]">
        <aside className="hidden lg:flex w-64 border-r border-[#EAE6DF] bg-white p-5 flex-col gap-4">
          <Skeleton className="h-9 w-36" />
          <div className="space-y-2 mt-4">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        </aside>
        <main className="flex-1 p-8 space-y-4">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-48 w-full" />
        </main>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthModal
        mode="auth"
        onAuthenticated={async (u, t) => {
          await setAuthenticated(u, t);
        }}
      />
    );
  }

  const cartCount = cart?.itemCount ?? 0;
  const blockedCount =
    (guardrailSummary?.blockedAllergens ?? 0) +
    (guardrailSummary?.blockedDiet ?? 0) +
    (guardrailSummary?.promptInjections ?? 0) +
    (guardrailSummary?.unsafeSubstitutions ?? 0);

  return (
    <div
      className={`flex bg-[#FAF9F6] text-[#18181B] ${
        fullHeight ? "h-screen overflow-hidden" : "min-h-screen"
      }`}
    >
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-[248px] shrink-0 flex-col border-r border-[#EAE6DF] bg-white">
        {/* Brand */}
        <Link
          href="/"
          className="h-16 px-5 flex items-center gap-2.5 border-b border-[#EAE6DF]"
        >
          <div className="w-8 h-8 rounded-xl bg-[#EA580C] flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4 text-white" />
          </div>
          <div className="leading-tight">
            <div className="font-display font-extrabold text-[15px] text-[#18181B]">
              Twiggy <span className="text-[#EA580C]">Genie</span>
            </div>
            <div className="text-[10px] font-medium text-[#78716C]">
              AI Food Platform
            </div>
          </div>
        </Link>

        {/* Primary Nav */}
        <nav aria-label="Main navigation" className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? "bg-[#FFF2EB] text-[#C2410C] font-semibold"
                    : "text-[#57534E] hover:bg-[#FAF9F6] hover:text-[#18181B]"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon
                    className={`w-4 h-4 ${active ? "text-[#EA580C]" : "text-[#78716C]"}`}
                  />
                  {item.label}
                </span>
                {item.href === "/shield" && blockedCount > 0 && (
                  <span className="rounded-full bg-[#143D2B] text-white text-[10px] font-bold px-2 py-0.5 leading-none">
                    {blockedCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Live Cart Shortcut */}
        <div className="px-3 pb-3">
          {onCartClick ? (
            <button
              type="button"
              onClick={onCartClick}
              className="w-full flex items-center justify-between rounded-xl border border-[#EAE6DF] bg-[#FAF9F6] hover:border-[#EA580C] px-3.5 py-2.5 text-xs font-semibold text-[#18181B] transition cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-[#EA580C]" />
                Cart
              </span>
              <span className="rounded-full bg-[#EA580C] text-white text-[10px] font-bold px-2 py-0.5 leading-none">
                {cartCount}
              </span>
            </button>
          ) : (
            <Link
              href="/?cart=1"
              className="w-full flex items-center justify-between rounded-xl border border-[#EAE6DF] bg-[#FAF9F6] hover:border-[#EA580C] px-3.5 py-2.5 text-xs font-semibold text-[#18181B] transition"
            >
              <span className="flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-[#EA580C]" />
                Cart
              </span>
              <span className="rounded-full bg-[#EA580C] text-white text-[10px] font-bold px-2 py-0.5 leading-none">
                {cartCount}
              </span>
            </Link>
          )}
        </div>

        {/* User Footer */}
        <div className="p-3 border-t border-[#EAE6DF]">
          <div className="rounded-2xl bg-[#FAF9F6] border border-[#EAE6DF] p-3">
            <div className="flex items-center justify-between gap-2">
              <Link href="/profile" className="min-w-0 flex-1">
                <div className="text-xs font-bold text-[#18181B] truncate">
                  {user.name}
                </div>
                <div className="text-[11px] text-[#78716C] truncate">
                  {user.city}
                </div>
              </Link>
              <button
                type="button"
                onClick={logout}
                title="Sign out"
                aria-label="Sign out"
                className="p-1.5 rounded-lg text-[#78716C] hover:bg-white hover:text-[#B91C1C] transition cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex flex-wrap gap-1 mt-2">
              <Badge tone="forest" className="text-[10px] py-0 px-2 uppercase">
                {user.diet}
              </Badge>
              {user.allergens.slice(0, 2).map((a) => (
                <Badge key={a} tone="danger" className="text-[10px] py-0 px-2">
                  No {a.replace("_", " ")}
                </Badge>
              ))}
              {user.allergens.length > 2 && (
                <Badge tone="neutral" className="text-[10px] py-0 px-2">
                  +{user.allergens.length - 2}
                </Badge>
              )}
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div
        className={`flex-1 flex flex-col min-w-0 ${
          fullHeight ? "h-screen overflow-hidden" : "min-h-screen pb-16 lg:pb-0"
        }`}
      >
        {/* Mobile Top Bar */}
        <header className="lg:hidden h-14 shrink-0 border-b border-[#EAE6DF] bg-white px-4 flex items-center justify-between z-20">
          <Link href="/" className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-[#EA580C] flex items-center justify-center">
              <Sparkles className="w-4 h-4 text-white" />
            </div>
            <span className="font-display font-extrabold text-sm">
              Twiggy <span className="text-[#EA580C]">Genie</span>
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <Badge tone="forest" className="text-[10px] uppercase">
              {user.diet}
            </Badge>
            {onCartClick ? (
              <button
                type="button"
                onClick={onCartClick}
                aria-label="Open cart"
                className="relative p-2 rounded-xl border border-[#EAE6DF] bg-[#FAF9F6]"
              >
                <ShoppingBag className="w-4 h-4 text-[#18181B]" />
                {cartCount > 0 && (
                  <span className="absolute -top-1 -right-1 rounded-full bg-[#EA580C] text-white text-[9px] font-bold w-4 h-4 flex items-center justify-center">
                    {cartCount}
                  </span>
                )}
              </button>
            ) : (
              <Link
                href="/?cart=1"
                aria-label="Open cart"
                className="relative p-2 rounded-xl border border-[#EAE6DF] bg-[#FAF9F6]"
              >
                <ShoppingBag className="w-4 h-4 text-[#18181B]" />
                {cartCount > 0 && (
                  <span className="absolute -top-1 -right-1 rounded-full bg-[#EA580C] text-white text-[9px] font-bold w-4 h-4 flex items-center justify-center">
                    {cartCount}
                  </span>
                )}
              </Link>
            )}
          </div>
        </header>

        <div className={fullHeight ? "flex-1 flex flex-col min-h-0 overflow-hidden" : "flex-1"}>
          {children}
        </div>
      </div>

      {/* Mobile Bottom Tab Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 bg-white border-t border-[#EAE6DF] grid grid-cols-6"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active =
            item.href === "/"
              ? pathname === "/"
              : pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center justify-center gap-0.5 text-[9px] font-semibold ${
                active ? "text-[#EA580C]" : "text-[#78716C]"
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="truncate max-w-[54px]">
                {item.label.replace("My ", "").replace("Safety ", "").replace(" Orders", "")}
              </span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
