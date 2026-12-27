"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";
import type {
  CartSummary,
  GuardrailEvent,
  GuardrailSummary,
  OrderRecord,
  UserProfile,
} from "@/lib/types";

interface ToastItem {
  id: string;
  tone: "success" | "error" | "info";
  message: string;
}

interface AppContextValue {
  user: UserProfile | null;
  token: string;
  booting: boolean;
  cart: CartSummary | null;
  orders: OrderRecord[];
  guardrailEvents: GuardrailEvent[];
  guardrailSummary: GuardrailSummary | null;
  authHeaders: (tokenOverride?: string) => HeadersInit;
  refreshAll: (tokenOverride?: string) => Promise<void>;
  setCart: React.Dispatch<React.SetStateAction<CartSummary | null>>;
  setAuthenticated: (user: UserProfile, token: string) => Promise<void>;
  logout: () => Promise<void>;
  toast: (message: string, tone?: ToastItem["tone"]) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string>("");
  const [booting, setBooting] = useState(true);
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [guardrailEvents, setGuardrailEvents] = useState<GuardrailEvent[]>([]);
  const [guardrailSummary, setGuardrailSummary] =
    useState<GuardrailSummary | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const toast = useCallback(
    (message: string, tone: ToastItem["tone"] = "info") => {
      const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3400);
    },
    []
  );

  const authHeaders = useCallback(
    (tokenOverride?: string): HeadersInit => {
      const tok = tokenOverride ?? token;
      return tok
        ? { Authorization: `Bearer ${tok}`, "Content-Type": "application/json" }
        : { "Content-Type": "application/json" };
    },
    [token]
  );

  const refreshAll = useCallback(
    async (tokenOverride?: string) => {
      const headers = authHeaders(tokenOverride);
      const [cartRes, ordRes, grdRes] = await Promise.all([
        fetch("/api/cart", { headers }),
        fetch("/api/orders", { headers }),
        fetch("/api/guardrails?limit=80", { headers }),
      ]);
      if (cartRes.ok) setCart((await cartRes.json()).cart);
      if (ordRes.ok) setOrders((await ordRes.json()).orders ?? []);
      if (grdRes.ok) {
        const gd = await grdRes.json();
        setGuardrailEvents(gd.events ?? []);
        setGuardrailSummary(gd.summary ?? null);
      }
    },
    [authHeaders]
  );

  const setAuthenticated = useCallback(
    async (u: UserProfile, t: string) => {
      setUser(u);
      if (t) {
        setToken(t);
        localStorage.setItem("twiggy_token", t);
      }
      await refreshAll(t || token);
    },
    [refreshAll, token]
  );

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    localStorage.removeItem("twiggy_token");
    setUser(null);
    setToken("");
    setCart(null);
    setOrders([]);
    setGuardrailEvents([]);
    setGuardrailSummary(null);
    toast("Signed out safely.", "info");
  }, [toast]);

  useEffect(() => {
    let active = true;
    async function init() {
      const saved = localStorage.getItem("twiggy_token") || "";
      try {
        const res = await fetch("/api/profile", {
          headers: saved ? { Authorization: `Bearer ${saved}` } : {},
        });
        if (res.ok && active) {
          const data = await res.json();
          const tok = data.token || saved;
          setUser(data.user);
          setToken(tok);
          if (tok) localStorage.setItem("twiggy_token", tok);
          await refreshAll(tok);
        }
      } finally {
        if (active) setBooting(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, []);

  return (
    <AppContext.Provider
      value={{
        user,
        token,
        booting,
        cart,
        orders,
        guardrailEvents,
        guardrailSummary,
        authHeaders,
        refreshAll,
        setCart,
        setAuthenticated,
        logout,
        toast,
      }}
    >
      {children}

      {/* Toast Notification Stack */}
      <div
        aria-live="polite"
        className="fixed bottom-20 lg:bottom-5 right-4 z-[80] flex flex-col gap-2 max-w-sm w-[calc(100%-2rem)] pointer-events-none"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-2.5 rounded-2xl border px-4 py-3 shadow-lg text-xs font-medium bg-white ${
              t.tone === "success"
                ? "border-[#C7DFD2] text-[#143D2B]"
                : t.tone === "error"
                ? "border-[#FECACA] text-[#B91C1C]"
                : "border-[#EAE6DF] text-[#18181B]"
            }`}
          >
            {t.tone === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-[#143D2B] shrink-0 mt-0.5" />
            ) : t.tone === "error" ? (
              <AlertCircle className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" />
            ) : (
              <Info className="w-4 h-4 text-[#EA580C] shrink-0 mt-0.5" />
            )}
            <span className="flex-1 leading-snug">{t.message}</span>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
              className="text-[#78716C] hover:text-[#18181B]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error("useApp must be used inside <AppProvider>");
  }
  return ctx;
}
