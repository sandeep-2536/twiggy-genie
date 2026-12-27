"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  ShoppingBag,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { AppShell } from "@/components/AppShell";
import { CartSidebar } from "@/components/CartSidebar";
import { LiveOrderCard } from "@/components/LiveOrderCard";
import { RecommendationPanel } from "@/components/RecommendationPanel";
import { SubstitutionCard } from "@/components/SubstitutionCard";
import { ToolTracePanel } from "@/components/ToolTracePanel";
import { Badge, Button, Card } from "@/components/ui/primitives";
import type {
  CartSummary,
  OrderRecord,
  PriorityPreset,
  ScoredDishRecommendation,
  SubstitutionPlan,
  ToolTraceEntry,
} from "@/lib/types";

interface UiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  trace?: ToolTraceEntry[];
  orderId?: string | null;
  orderObj?: OrderRecord | null;
  recommendations?: ScoredDishRecommendation[];
  recommendationPriority?: PriorityPreset;
  substitutionPlan?: SubstitutionPlan | null;
}

interface PreviewState {
  confirmationId: string;
  total: number;
  etaMinutes: number;
  deliveryAddress: string;
  requiresHighValueConfirmation: boolean;
  expiresAt: string;
}

const SUGGESTED_PROMPTS = [
  {
    title: "Spicy vegetarian under ₹300",
    prompt: "Find spicy vegetarian food under ₹300.",
    tag: "Budget",
  },
  {
    title: "Show Jain-friendly restaurants",
    prompt: "Show Jain-friendly restaurants.",
    tag: "Diet",
  },
  {
    title: "Find the fastest available meal",
    prompt: "Find the fastest available meal.",
    tag: "Fast ETA",
  },
  {
    title: "Recommend high-protein dishes",
    prompt: "Recommend top-rated high-protein dishes matching my profile.",
    tag: "Smart Pick",
  },
];

function renderFormattedText(text: string) {
  const lines = text.split("\n");
  return lines.map((line, i) => {
    const trimmed = line.trim();
    if (!trimmed) return <div key={i} className="h-1.5" />;

    const isBullet = trimmed.startsWith("- ");
    const isQuote = trimmed.startsWith("> ");
    const clean = isBullet ? trimmed.slice(2) : isQuote ? trimmed.slice(2) : trimmed;

    const parts = clean.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    const rendered = parts.map((p, idx) => {
      if (p.startsWith("**") && p.endsWith("**")) {
        return (
          <strong key={idx} className="font-semibold text-[#18181B]">
            {p.slice(2, -2)}
          </strong>
        );
      }
      if (p.startsWith("`") && p.endsWith("`")) {
        return (
          <code
            key={idx}
            className="font-mono text-[11px] rounded bg-[#F4F1EC] px-1.5 py-0.5 text-[#18181B]"
          >
            {p.slice(1, -1)}
          </code>
        );
      }
      return <span key={idx}>{p}</span>;
    });

    if (isQuote) {
      return (
        <div
          key={i}
          className="mt-2 rounded-xl border-l-2 border-[#B45309] bg-[#FFFBEB] px-3 py-2 text-xs text-[#92400E]"
        >
          {rendered}
        </div>
      );
    }
    if (isBullet) {
      return (
        <div key={i} className="flex items-start gap-2 pl-1">
          <span className="mt-2 h-1.5 w-1.5 rounded-full bg-[#EA580C] shrink-0" />
          <span>{rendered}</span>
        </div>
      );
    }
    return <p key={i}>{rendered}</p>;
  });
}

export function GenieApp() {
  const { user, token, cart, setCart, authHeaders, refreshAll, toast } = useApp();

  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [agentMode, setAgentMode] = useState<string>("");
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [highValueChecked, setHighValueChecked] = useState(false);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [usualLabel, setUsualLabel] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [voiceOutput, setVoiceOutput] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, preview]);

  // Load chat history & preference memory once authenticated
  useEffect(() => {
    if (!user) return;
    let active = true;
    async function load() {
      const [histRes, sugRes] = await Promise.all([
        fetch("/api/chat/history", { headers: authHeaders() }),
        fetch("/api/suggestions", { headers: authHeaders() }),
      ]);
      if (histRes.ok && active) {
        const hd = await histRes.json();
        setMessages(hd.messages ?? []);
      }
      if (sugRes.ok && active) {
        const s = await sugRes.json();
        const u = s.preferences?.usualOrder;
        if (u) {
          setUsualLabel(
            `${u.items.map((i: { name: string }) => i.name).join(", ")} from ${u.restaurantName}`
          );
        }
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [user, authHeaders]);

  const speakText = useCallback(
    (text: string) => {
      if (!voiceOutput || typeof window === "undefined" || !("speechSynthesis" in window))
        return;
      const clean = text.replace(/[*`>#]/g, "").slice(0, 260);
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = "en-IN";
      utter.rate = 1.05;
      window.speechSynthesis.speak(utter);
    },
    [voiceOutput]
  );

  const sendMessage = useCallback(
    async (textOverride?: string, opts?: { confirmHighValue?: boolean }) => {
      const content = (textOverride ?? input).trim();
      if (!content || streaming || !user) return;

      setInput("");
      setStreaming(true);
      const userMsg: UiMessage = {
        id: `u_${Date.now()}`,
        role: "user",
        content,
      };
      const assistantId = `a_${Date.now()}`;
      const nextHistory = [...messages, userMsg];
      setMessages([
        ...nextHistory,
        { id: assistantId, role: "assistant", content: "", trace: [] },
      ]);

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({
            messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
            pendingConfirmationId: preview?.confirmationId ?? null,
            confirmHighValue: opts?.confirmHighValue ?? false,
          }),
        });

        if (!res.ok || !res.body) throw new Error("Unable to reach Genie.");

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let fullText = "";
        const traceList: ToolTraceEntry[] = [];

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split("\n\n");
          buffer = parts.pop() ?? "";

          for (const part of parts) {
            const line = part.trim();
            if (!line.startsWith("data:")) continue;
            const evt = JSON.parse(line.slice(5).trim()) as {
              type: string;
              data: unknown;
            };

            if (evt.type === "meta") {
              const m = evt.data as { mode: string; provider: string; model: string };
              setAgentMode(m.mode === "llm" ? `${m.provider} · ${m.model}` : "Demo MCP");
            } else if (evt.type === "tool_start") {
              const td = evt.data as ToolTraceEntry;
              traceList.push({ ...td });
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, trace: [...traceList] } : m
                )
              );
            } else if (evt.type === "tool_end") {
              const td = evt.data as ToolTraceEntry;
              const idx = traceList.findIndex((x) => x.id === td.id);
              if (idx >= 0) traceList[idx] = td;
              else traceList.push(td);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, trace: [...traceList] } : m
                )
              );
            } else if (evt.type === "text") {
              fullText += String(evt.data);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, content: fullText } : m
                )
              );
            } else if (evt.type === "cart") {
              setCart(evt.data as CartSummary);
            } else if (evt.type === "preview") {
              setPreview(evt.data as PreviewState);
              setHighValueChecked(false);
            } else if (evt.type === "recommendations") {
              const rd = evt.data as {
                recommendations: ScoredDishRecommendation[];
                priorityPreset: PriorityPreset;
              };
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        recommendations: rd.recommendations,
                        recommendationPriority: rd.priorityPreset,
                      }
                    : m
                )
              );
            } else if (evt.type === "substitution") {
              const plan = evt.data as SubstitutionPlan;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, substitutionPlan: plan } : m
                )
              );
            } else if (evt.type === "order") {
              const ord = evt.data as OrderRecord;
              setPreview(null);
              setHighValueChecked(false);
              toast(`Order ${ord.id} placed successfully.`, "success");
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, orderId: ord.id, orderObj: ord } : m
                )
              );
            } else if (evt.type === "error") {
              const errMsg = (evt.data as { message?: string }).message ?? "Error";
              toast(errMsg, "error");
              fullText += `\n\nError: ${errMsg}`;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, content: fullText } : m
                )
              );
            }
          }
        }

        if (fullText) speakText(fullText);
        await refreshAll();
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Something went wrong.";
        toast(msg, "error");
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, content: msg } : m))
        );
      } finally {
        setStreaming(false);
      }
    },
    [input, streaming, user, messages, authHeaders, preview, refreshAll, setCart, speakText, toast]
  );

  const handleVoiceInput = () => {
    if (typeof window === "undefined") return;
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => { lang: string; interimResults: boolean; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; start: () => void } }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => { lang: string; interimResults: boolean; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; start: () => void } }).webkitSpeechRecognition;

    if (!SpeechRec) {
      toast("Voice input requires Chrome or Edge (Web Speech API).", "info");
      return;
    }
    const rec = new SpeechRec();
    rec.lang = "en-IN";
    rec.interimResults = false;
    setListening(true);
    rec.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript;
      if (transcript) setInput(transcript);
    };
    rec.onend = () => setListening(false);
    rec.start();
  };

  const handleUpdateQty = async (dishId: string, qty: number) => {
    const res = await fetch("/api/cart", {
      method: "PATCH",
      headers: authHeaders(),
      body: JSON.stringify({ dishId, quantity: qty }),
    });
    if (res.ok) {
      setCart((await res.json()).cart);
      setPreview(null);
      toast("Cart updated.", "info");
    } else {
      const err = await res.json().catch(() => ({}));
      toast(err.message || "Could not update cart.", "error");
    }
  };

  const handleClearCart = async () => {
    const res = await fetch("/api/cart", { method: "DELETE", headers: authHeaders() });
    if (res.ok) {
      setCart((await res.json()).cart);
      setPreview(null);
      toast("Cart cleared.", "info");
    }
  };

  const handleAddRecommendedDish = async (dishId: string) => {
    const res = await fetch("/api/cart", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ dishId, quantity: 1 }),
    });
    const data = await res.json();
    if (res.ok) {
      setCart(data.cart);
      setPreview(null);
      toast("Added dish to your cart.", "success");
      await refreshAll();
    } else {
      toast(data.message || "Blocked by safety guardrail.", "error");
      await refreshAll();
    }
  };

  const handleChangePriority = async (msgId: string, preset: PriorityPreset) => {
    const res = await fetch(`/api/recommendations?priority=${preset}&limit=5`, {
      headers: authHeaders(),
    });
    if (res.ok) {
      const data = await res.json();
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                recommendations: data.recommendations,
                recommendationPriority: data.priorityPreset,
              }
            : m
        )
      );
      await refreshAll();
    }
  };

  const handleApproveSubstitution = async (
    msgId: string,
    planId: string,
    candidateDishId: string,
    allowPriceIncrease: boolean
  ) => {
    const res = await fetch(`/api/substitutions/${planId}`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ action: "approve", candidateDishId, allowPriceIncrease }),
    });
    const data = await res.json();
    if (res.ok) {
      setCart(data.cart);
      setPreview(null);
      toast("Substitution applied. Please preview again before ordering.", "success");
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, substitutionPlan: data.plan } : m))
      );
      await refreshAll();
    } else {
      toast(data.message || "Substitution blocked.", "error");
      await refreshAll();
    }
  };

  const handleRejectSubstitution = async (msgId: string, planId: string) => {
    const res = await fetch(`/api/substitutions/${planId}`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ action: "reject" }),
    });
    const data = await res.json();
    if (res.ok) {
      toast("Kept original dish in your cart.", "info");
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, substitutionPlan: data.plan } : m))
      );
      await refreshAll();
    }
  };

  const handlePreviewOrderFromCart = async () => {
    const res = await fetch("/api/orders/preview", {
      method: "POST",
      headers: authHeaders(),
    });
    const data = await res.json();
    if (res.ok) {
      setPreview({
        confirmationId: data.confirmationId,
        total: data.cart.total,
        etaMinutes: data.cart.etaMinutes,
        deliveryAddress: data.deliveryAddress,
        requiresHighValueConfirmation: data.requiresHighValueConfirmation,
        expiresAt: data.expiresAt,
      });
      setHighValueChecked(false);
      setCartDrawerOpen(false);
      toast("Order preview ready. Please confirm in chat.", "success");
      await refreshAll();
    } else {
      toast(data.message || "Could not preview order.", "error");
    }
  };

  const handleResetChat = async () => {
    await Promise.all([
      fetch("/api/chat/history", { method: "DELETE", headers: authHeaders() }),
      fetch("/api/state", { method: "DELETE", headers: authHeaders() }),
    ]);
    setMessages([]);
    setPreview(null);
    toast("Started a new conversation.", "info");
  };

  return (
    <AppShell fullHeight onCartClick={() => setCartDrawerOpen(true)}>
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Chat Column */}
        <section className="flex-1 flex flex-col min-w-0 min-h-0">
          {/* Sub-header */}
          <div className="h-16 px-4 lg:px-7 border-b border-[#EAE6DF] bg-white/90 flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-display font-bold text-base text-[#18181B]">
                  Genie Assistant
                </h1>
                {agentMode && (
                  <Badge tone="neutral" className="font-mono text-[10px]">
                    {agentMode}
                  </Badge>
                )}
              </div>
              <p className="text-[11px] text-[#78716C] truncate">
                {user?.diet.toUpperCase()} diet
                {user?.allergens.length
                  ? ` · Excluding ${user.allergens.join(", ")}`
                  : ""}{" "}
                · {user?.city}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="icon"
                title={voiceOutput ? "Mute read-aloud" : "Enable read-aloud"}
                aria-label={voiceOutput ? "Mute read-aloud" : "Enable read-aloud"}
                onClick={() => setVoiceOutput((v) => !v)}
              >
                {voiceOutput ? (
                  <Volume2 className="w-4 h-4 text-[#EA580C]" />
                ) : (
                  <VolumeX className="w-4 h-4 text-[#78716C]" />
                )}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleResetChat}
                disabled={streaming}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">New Chat</span>
              </Button>
            </div>
          </div>

          {/* Messages Scroll Area */}
          <div className="flex-1 overflow-y-auto px-4 lg:px-8 py-6">
            {messages.length === 0 ? (
              <div className="max-w-2xl mx-auto pt-4 sm:pt-10 space-y-6">
                <div className="space-y-2 text-center">
                  <div className="w-12 h-12 rounded-2xl bg-[#FFF2EB] border border-[#FED7AA] text-[#EA580C] flex items-center justify-center mx-auto">
                    <Sparkles className="w-6 h-6" />
                  </div>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#18181B]">
                    What can I order for you today, {user?.name.split(" ")[0]}?
                  </h2>
                  <p className="text-sm text-[#78716C] max-w-md mx-auto leading-relaxed">
                    Chat naturally in English, Hinglish, Hindi, or Kannada. Every suggestion and cart action is verified against your safety profile.
                  </p>
                </div>

                {usualLabel && (
                  <Card className="p-4 flex items-center justify-between gap-4 border-[#C7DFD2] bg-[#F6FBF8]">
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[#143D2B]">
                        Your Usual
                      </div>
                      <p className="text-sm font-semibold text-[#18181B] truncate mt-0.5">
                        {usualLabel}
                      </p>
                    </div>
                    <Button
                      variant="forest"
                      size="sm"
                      onClick={() => sendMessage("Order my usual please")}
                    >
                      Reorder
                    </Button>
                  </Card>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {SUGGESTED_PROMPTS.map((sp) => (
                    <button
                      key={sp.title}
                      type="button"
                      onClick={() => sendMessage(sp.prompt)}
                      className="text-left rounded-2xl border border-[#EAE6DF] bg-white p-4 hover:border-[#EA580C] transition cursor-pointer group"
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="text-sm font-bold text-[#18181B] group-hover:text-[#EA580C] transition">
                          {sp.title}
                        </span>
                        <Badge tone="neutral">{sp.tag}</Badge>
                      </div>
                      <p className="text-xs text-[#78716C]">{sp.prompt}</p>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="max-w-3xl mx-auto space-y-5">
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex gap-3 ${
                      m.role === "user" ? "justify-end" : "justify-start"
                    }`}
                  >
                    {m.role === "assistant" && (
                      <div className="w-8 h-8 rounded-xl bg-[#143D2B] flex items-center justify-center shrink-0 mt-0.5">
                        <Bot className="w-4 h-4 text-white" />
                      </div>
                    )}
                    <div
                      className={
                        m.role === "user"
                          ? "max-w-[80%] rounded-2xl rounded-tr-sm bg-[#18181B] text-white px-4 py-2.5 text-sm leading-relaxed"
                          : "flex-1 min-w-0"
                      }
                    >
                      {m.role === "user" ? (
                        <p>{m.content}</p>
                      ) : (
                        <Card className="p-4 text-sm text-[#3F3F46] leading-relaxed space-y-1">
                          {m.content ? (
                            renderFormattedText(m.content)
                          ) : (
                            <div className="flex items-center gap-2 text-xs text-[#78716C] py-1">
                              <span className="w-2 h-2 rounded-full bg-[#EA580C] animate-pulse" />
                              Thinking &amp; calling Twiggy MCP tools...
                            </div>
                          )}

                          {m.recommendations && m.recommendations.length > 0 && (
                            <RecommendationPanel
                              recommendations={m.recommendations}
                              priorityPreset={m.recommendationPriority ?? "balanced"}
                              onChangePriority={(preset) =>
                                handleChangePriority(m.id, preset)
                              }
                              onAddToCart={handleAddRecommendedDish}
                            />
                          )}

                          {m.substitutionPlan && (
                            <SubstitutionCard
                              plan={m.substitutionPlan}
                              onApprove={(planId, candId, allowInc) =>
                                handleApproveSubstitution(m.id, planId, candId, allowInc)
                              }
                              onReject={(planId) =>
                                handleRejectSubstitution(m.id, planId)
                              }
                            />
                          )}

                          {m.trace && m.trace.length > 0 && (
                            <ToolTracePanel trace={m.trace} />
                          )}

                          {m.orderId && (
                            <LiveOrderCard
                              orderId={m.orderId}
                              initialOrder={m.orderObj}
                              token={token}
                              onStatusChange={() => refreshAll()}
                            />
                          )}
                        </Card>
                      )}
                    </div>
                  </div>
                ))}

                {/* Explicit Confirmation Card */}
                {preview && !streaming && (
                  <Card className="ml-11 max-w-xl p-5 border-2 border-[#EA580C] bg-[#FFFCFA] space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[11px] font-bold uppercase tracking-wider text-[#EA580C]">
                          Confirm Your Order
                        </div>
                        <div className="font-display text-xl font-bold text-[#18181B] mt-0.5">
                          ₹{preview.total.toFixed(2)}{" "}
                          <span className="text-xs font-normal text-[#78716C]">
                            · ~{preview.etaMinutes} min ETA
                          </span>
                        </div>
                      </div>
                      <code className="font-mono text-[10px] rounded-lg bg-[#FAF9F6] border border-[#EAE6DF] px-2 py-1 text-[#57534E]">
                        {preview.confirmationId.slice(0, 14)}…
                      </code>
                    </div>
                    <p className="text-xs text-[#57534E]">
                      Delivering to locked address:{" "}
                      <strong className="text-[#18181B]">{preview.deliveryAddress}</strong>
                    </p>

                    {preview.requiresHighValueConfirmation && (
                      <label className="flex items-start gap-2 rounded-xl bg-[#FEF2F2] border border-[#FECACA] p-3 text-xs text-[#B91C1C] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={highValueChecked}
                          onChange={(e) => setHighValueChecked(e.target.checked)}
                          className="mt-0.5 accent-[#B91C1C]"
                        />
                        <span>
                          <AlertTriangle className="inline w-3.5 h-3.5 mr-1" />
                          <strong>High-value confirmation:</strong> I confirm this order exceeds ₹2,000.
                        </span>
                      </label>
                    )}

                    <div className="flex items-center gap-2 pt-1">
                      <Button
                        className="flex-1"
                        disabled={
                          preview.requiresHighValueConfirmation && !highValueChecked
                        }
                        onClick={() =>
                          sendMessage(
                            preview.requiresHighValueConfirmation
                              ? "confirm high value order"
                              : "Place the order.",
                            { confirmHighValue: highValueChecked }
                          )
                        }
                      >
                        {preview.requiresHighValueConfirmation
                          ? "Confirm High-Value Order"
                          : "Place Order"}
                      </Button>
                      <Button variant="outline" onClick={() => setPreview(null)}>
                        Keep Editing
                      </Button>
                    </div>
                  </Card>
                )}

                <div ref={chatEndRef} />
              </div>
            )}
          </div>

          {/* Composer */}
          <div className="shrink-0 border-t border-[#EAE6DF] bg-white px-4 lg:px-8 py-3.5">
            <div className="max-w-3xl mx-auto">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendMessage();
                }}
                className="flex items-center gap-2 rounded-2xl border border-[#D8D2C7] bg-[#FAF9F6] p-1.5 focus-within:border-[#EA580C] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#EA580C]/15 transition"
              >
                <button
                  type="button"
                  onClick={handleVoiceInput}
                  aria-label="Voice input"
                  title="Voice input"
                  className={`p-2.5 rounded-xl transition cursor-pointer shrink-0 ${
                    listening
                      ? "bg-[#B91C1C] text-white"
                      : "text-[#57534E] hover:bg-[#EAE6DF]/70"
                  }`}
                >
                  {listening ? (
                    <MicOff className="w-4 h-4" />
                  ) : (
                    <Mic className="w-4 h-4" />
                  )}
                </button>
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  disabled={streaming}
                  placeholder="Ask Genie anything — e.g. 'Find spicy veg food under ₹300'"
                  className="flex-1 bg-transparent text-sm px-1 text-[#18181B] placeholder:text-[#A8A29E] focus:outline-none"
                />
                <Button
                  type="submit"
                  size="sm"
                  disabled={streaming || !input.trim()}
                  className="py-2.5 px-4"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Send</span>
                </Button>
              </form>
            </div>
          </div>
        </section>

        {/* Desktop Docked Cart */}
        <div className="hidden lg:flex h-full">
          <CartSidebar
            cart={cart}
            deliveryAddress={user?.address}
            onUpdateQty={handleUpdateQty}
            onClearCart={handleClearCart}
            onPreviewOrder={handlePreviewOrderFromCart}
            onSubstituteItem={(name, idx) =>
              sendMessage(`Replace item #${idx} (${name}) with something cheaper or less spicy`)
            }
          />
        </div>

        {/* Mobile Cart Slide-Over Drawer */}
        {cartDrawerOpen && (
          <div className="lg:hidden fixed inset-0 z-50 flex justify-end bg-[#18181B]/40">
            <div className="w-full max-w-sm h-full bg-white shadow-xl">
              <CartSidebar
                cart={cart}
                deliveryAddress={user?.address}
                onUpdateQty={handleUpdateQty}
                onClearCart={handleClearCart}
                onPreviewOrder={handlePreviewOrderFromCart}
                onSubstituteItem={(name, idx) => {
                  setCartDrawerOpen(false);
                  sendMessage(`Replace item #${idx} (${name}) with something cheaper`);
                }}
                onCloseMobile={() => setCartDrawerOpen(false)}
              />
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
