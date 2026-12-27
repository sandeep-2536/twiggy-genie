"use client";

import React from "react";
import { clsx } from "clsx";

type ButtonVariant = "primary" | "secondary" | "forest" | "ghost" | "danger" | "outline";
type ButtonSize = "sm" | "md" | "lg" | "icon";

export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
}) {
  return (
    <button
      {...props}
      className={clsx(
        "inline-flex items-center justify-center gap-1.5 font-semibold rounded-xl transition-colors duration-150 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap",
        variant === "primary" &&
          "bg-[#EA580C] text-white hover:bg-[#C2410C] shadow-xs",
        variant === "forest" &&
          "bg-[#143D2B] text-white hover:bg-[#1D513A] shadow-xs",
        variant === "secondary" &&
          "bg-[#F4F1EC] text-[#18181B] hover:bg-[#E9E4DC]",
        variant === "outline" &&
          "bg-white text-[#18181B] border border-[#EAE6DF] hover:border-[#D8D2C7] hover:bg-[#FAF9F6]",
        variant === "ghost" &&
          "bg-transparent text-[#57534E] hover:bg-[#F4F1EC] hover:text-[#18181B]",
        variant === "danger" &&
          "bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] hover:bg-[#FEE2E2]",
        size === "sm" && "text-xs px-3 py-1.5",
        size === "md" && "text-sm px-4 py-2",
        size === "lg" && "text-sm px-5 py-2.5",
        size === "icon" && "p-2",
        className
      )}
    />
  );
}

export function Card({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      {...props}
      className={clsx(
        "bg-white rounded-2xl border border-[#EAE6DF] shadow-[0_1px_2px_rgba(24,24,27,0.03)]",
        className
      )}
    />
  );
}

export function Badge({
  tone = "neutral",
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & {
  tone?: "neutral" | "brand" | "forest" | "danger" | "warn";
}) {
  return (
    <span
      {...props}
      className={clsx(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-tight",
        tone === "neutral" && "bg-[#F4F1EC] text-[#57534E]",
        tone === "brand" && "bg-[#FFF2EB] text-[#C2410C] border border-[#FED7AA]",
        tone === "forest" && "bg-[#E9F2ED] text-[#143D2B] border border-[#C7DFD2]",
        tone === "danger" && "bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]",
        tone === "warn" && "bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]",
        className
      )}
    />
  );
}

export function Input({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={clsx(
        "w-full rounded-xl border border-[#EAE6DF] bg-white px-3.5 py-2 text-sm text-[#18181B] placeholder:text-[#A8A29E] focus:border-[#EA580C] focus:outline-none focus:ring-2 focus:ring-[#EA580C]/15 transition",
        className
      )}
    />
  );
}

export function Select({
  className,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={clsx(
        "rounded-xl border border-[#EAE6DF] bg-white px-3 py-2 text-sm text-[#18181B] focus:border-[#EA580C] focus:outline-none focus:ring-2 focus:ring-[#EA580C]/15 transition",
        className
      )}
    />
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={clsx("rounded-xl bg-[#EFEBE4] animate-pulse", className)}
    />
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-6 rounded-2xl border border-dashed border-[#D8D2C7] bg-white/70">
      <div className="w-12 h-12 rounded-2xl bg-[#F4F1EC] text-[#57534E] flex items-center justify-center mb-3">
        {icon}
      </div>
      <h3 className="text-sm font-bold text-[#18181B]">{title}</h3>
      <p className="text-xs text-[#78716C] mt-1 max-w-sm leading-relaxed">
        {description}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function VegDot({ vegType }: { vegType: string }) {
  const color =
    vegType === "veg"
      ? { border: "border-[#143D2B]", dot: "bg-[#143D2B]" }
      : vegType === "egg"
      ? { border: "border-[#B45309]", dot: "bg-[#B45309]" }
      : { border: "border-[#B91C1C]", dot: "bg-[#B91C1C]" };
  return (
    <span
      title={vegType}
      className={clsx(
        "inline-flex w-3.5 h-3.5 rounded-[4px] border-[1.5px] items-center justify-center shrink-0",
        color.border
      )}
    >
      <span className={clsx("w-1.5 h-1.5 rounded-full", color.dot)} />
    </span>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  danger = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#18181B]/45 backdrop-blur-[2px] p-4"
    >
      <Card className="w-full max-w-sm p-6 space-y-4 shadow-xl">
        <div>
          <h3 className="text-base font-bold text-[#18181B]">{title}</h3>
          <p className="text-sm text-[#57534E] mt-1 leading-relaxed">{description}</p>
        </div>
        <div className="flex items-center justify-end gap-2 pt-2">
          <Button variant="outline" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            variant={danger ? "danger" : "primary"}
            size="sm"
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </Card>
    </div>
  );
}
