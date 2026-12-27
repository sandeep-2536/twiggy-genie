"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Clock,
  MapPin,
  Minus,
  Plus,
  RefreshCw,
  ShoppingBag,
  Trash2,
  X,
} from "lucide-react";
import { Badge, Button, ConfirmDialog, EmptyState, VegDot } from "@/components/ui/primitives";
import { getCuisineImage } from "@/lib/ui-assets";
import type { CartSummary } from "@/lib/types";

export function CartSidebar({
  cart,
  deliveryAddress,
  onUpdateQty,
  onClearCart,
  onPreviewOrder,
  onSubstituteItem,
  onCloseMobile,
}: {
  cart: CartSummary | null;
  deliveryAddress?: string;
  onUpdateQty: (dishId: string, qty: number) => Promise<void>;
  onClearCart: () => Promise<void>;
  onPreviewOrder: () => Promise<void>;
  onSubstituteItem?: (dishName: string, index: number) => void;
  onCloseMobile?: () => void;
}) {
  const [confirmClear, setConfirmClear] = useState(false);
  const budgetPct = cart
    ? Math.min(100, Math.round((cart.total / Math.max(1, cart.defaultBudget)) * 100))
    : 0;

  return (
    <>
      <aside className="flex flex-col h-full bg-white border-l border-[#EAE6DF] w-full lg:w-[348px] shrink-0">
        {/* Header */}
        <div className="h-16 px-5 border-b border-[#EAE6DF] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-[#EA580C]" />
            <h2 className="font-display font-bold text-sm text-[#18181B]">
              Your Cart
            </h2>
            {cart && cart.itemCount > 0 && (
              <Badge tone="brand" className="py-0 px-2 text-[10px]">
                {cart.itemCount}
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-1">
            {cart && cart.items.length > 0 && (
              <Button
                variant="ghost"
                size="icon"
                title="Clear cart"
                aria-label="Clear cart"
                onClick={() => setConfirmClear(true)}
              >
                <Trash2 className="w-4 h-4 text-[#78716C] hover:text-[#B91C1C]" />
              </Button>
            )}
            {onCloseMobile && (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close cart"
                onClick={onCloseMobile}
                className="lg:hidden"
              >
                <X className="w-4 h-4" />
              </Button>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {!cart || cart.items.length === 0 ? (
            <div className="py-8">
              <EmptyState
                icon={<ShoppingBag className="w-5 h-5" />}
                title="Your cart is empty"
                description="Ask Genie to find something safe and tasty, or browse restaurants in Explore."
                action={
                  <Link href="/explore">
                    <Button variant="outline" size="sm">
                      Browse Restaurants
                    </Button>
                  </Link>
                }
              />
            </div>
          ) : (
            <>
              {/* Restaurant summary */}
              {cart.restaurant && (
                <div className="flex items-center gap-3 rounded-2xl bg-[#FAF9F6] border border-[#EAE6DF] p-3">
                  <img
                    src={getCuisineImage(cart.restaurant.cuisine)}
                    alt={cart.restaurant.cuisine}
                    className="w-12 h-12 rounded-xl object-cover shrink-0 border border-[#EAE6DF]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-display font-bold text-sm text-[#18181B] truncate">
                      {cart.restaurant.name}
                    </div>
                    <div className="text-[11px] text-[#78716C] flex items-center gap-1.5 mt-0.5">
                      <span>{cart.restaurant.cuisine}</span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-0.5 font-semibold text-[#143D2B]">
                        <Clock className="w-3 h-3" />
                        {cart.etaMinutes}m
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Cart Items */}
              <div className="divide-y divide-[#EAE6DF] rounded-2xl border border-[#EAE6DF] bg-white overflow-hidden">
                {cart.items.map((item, idx) => (
                  <div key={item.dishId} className="p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        <div className="mt-1">
                          <VegDot vegType={item.vegType} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#18181B] leading-snug">
                            {item.name}
                          </div>
                          <div className="text-[11px] text-[#78716C] mt-0.5 flex items-center gap-1.5">
                            <span>₹{item.unitPrice}</span>
                            {item.jainFriendly && (
                              <Badge tone="forest" className="text-[9px] py-0 px-1.5">
                                Jain
                              </Badge>
                            )}
                            <span>Spice {item.spiceLevel}/5</span>
                          </div>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-[#18181B] shrink-0">
                        ₹{item.lineTotal.toFixed(0)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      {onSubstituteItem ? (
                        <button
                          type="button"
                          onClick={() => onSubstituteItem(item.name, idx + 1)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#57534E] hover:text-[#EA580C] transition cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Swap / substitute
                        </button>
                      ) : (
                        <span />
                      )}

                      <div className="inline-flex items-center rounded-lg border border-[#EAE6DF] bg-[#FAF9F6]">
                        <button
                          type="button"
                          aria-label={`Decrease quantity of ${item.name}`}
                          onClick={() => onUpdateQty(item.dishId, item.quantity - 1)}
                          className="p-1.5 hover:bg-[#EAE6DF]/60 rounded-l-lg transition cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-6 text-center text-xs font-bold text-[#18181B]">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          aria-label={`Increase quantity of ${item.name}`}
                          onClick={() => onUpdateQty(item.dishId, item.quantity + 1)}
                          className="p-1.5 hover:bg-[#EAE6DF]/60 rounded-r-lg transition cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Budget bar */}
              <div className="rounded-2xl bg-[#FAF9F6] border border-[#EAE6DF] p-3 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-[#57534E]">Budget usage</span>
                  <span
                    className={`font-bold ${
                      cart.withinDefaultBudget ? "text-[#143D2B]" : "text-[#B45309]"
                    }`}
                  >
                    ₹{cart.total.toFixed(0)} / ₹{cart.defaultBudget}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[#EAE6DF] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      cart.requiresHighValueConfirm
                        ? "bg-[#B91C1C]"
                        : cart.withinDefaultBudget
                        ? "bg-[#143D2B]"
                        : "bg-[#B45309]"
                    }`}
                    style={{ width: `${budgetPct}%` }}
                  />
                </div>
              </div>

              {cart.requiresHighValueConfirm && (
                <div className="rounded-2xl bg-[#FEF2F2] border border-[#FECACA] p-3 flex items-start gap-2 text-xs text-[#B91C1C]">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    <strong>High-value gate:</strong> Total exceeds ₹2,000. Explicit second confirmation is required.
                  </span>
                </div>
              )}

              {/* Locked Delivery Address */}
              {deliveryAddress && (
                <div className="flex items-start gap-2 rounded-2xl border border-[#EAE6DF] bg-white p-3 text-xs">
                  <MapPin className="w-3.5 h-3.5 text-[#143D2B] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="font-semibold text-[#18181B]">Delivery address</div>
                    <p className="text-[11px] text-[#78716C] leading-snug mt-0.5">
                      {deliveryAddress}
                    </p>
                  </div>
                </div>
              )}

              {/* Price breakdown */}
              <div className="rounded-2xl border border-[#EAE6DF] bg-white p-3.5 space-y-2 text-xs">
                <div className="flex justify-between text-[#57534E]">
                  <span>Item subtotal</span>
                  <span>₹{cart.subtotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-[#57534E]">
                  <span>Delivery fee</span>
                  <span>
                    {cart.deliveryFee === 0 ? (
                      <span className="text-[#143D2B] font-semibold">Free</span>
                    ) : (
                      `₹${cart.deliveryFee.toFixed(2)}`
                    )}
                  </span>
                </div>
                <div className="flex justify-between text-[#57534E]">
                  <span>GST (5%)</span>
                  <span>₹{cart.tax.toFixed(2)}</span>
                </div>
                <div className="flex justify-between font-bold text-sm text-[#18181B] pt-2.5 border-t border-[#EAE6DF]">
                  <span>Total</span>
                  <span>₹{cart.total.toFixed(2)}</span>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Checkout Footer */}
        {cart && cart.items.length > 0 && (
          <div className="p-4 border-t border-[#EAE6DF] bg-white shrink-0 space-y-2">
            <Button size="lg" className="w-full" onClick={onPreviewOrder}>
              Preview Order · ₹{cart.total.toFixed(2)}
            </Button>
            <p className="text-[10px] text-center text-[#78716C]">
              Issues a single-use 5-minute confirmation ID before ordering
            </p>
          </div>
        )}
      </aside>

      <ConfirmDialog
        open={confirmClear}
        title="Clear your cart?"
        description="All items will be removed and any pending checkout preview will be invalidated."
        confirmLabel="Clear Cart"
        danger
        onConfirm={() => {
          setConfirmClear(false);
          onClearCart();
        }}
        onCancel={() => setConfirmClear(false)}
      />
    </>
  );
}
