"use client";

/**
 * Upgrade call-to-action shown wherever the merchant's plan limits a feature.
 *
 *   <UpgradeCta feature="COUPONS" />                       full panel
 *   <UpgradeCta variant="inline" plan="starter" title=…/>  compact banner
 *
 * Prices come from /api/subscriptions/plans (admin-editable), cached per page load.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { Lock, Sparkles, Check, ArrowRight } from "lucide-react";
import type { FeatureKey, PlanId } from "@/lib/entitlements";
import { PLAN_HIGHLIGHTS, PLAN_NAMES, minPlanFor, upgradeHref } from "@/lib/upgrade";

interface PublicPlan {
  id: string;
  name: string;
  price: number;
  billingCycle?: "monthly" | "yearly";
  priceOnRequest?: boolean;
}

let plansPromise: Promise<PublicPlan[]> | null = null;
function loadPlans(): Promise<PublicPlan[]> {
  plansPromise ??= fetch("/api/subscriptions/plans")
    .then((r) => (r.ok ? r.json() : { plans: [] }))
    .then((d) => (Array.isArray(d.plans) ? d.plans : []))
    .catch(() => []);
  return plansPromise;
}

function usePlanPrice(plan: PlanId): string | null {
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    loadPlans().then((plans) => {
      const p = plans.find((x) => x.id === plan);
      if (!alive || !p || p.priceOnRequest || !p.price) return;
      setLabel(`₦${p.price.toLocaleString("en-NG")}/${p.billingCycle === "yearly" ? "year" : "month"}`);
    });
    return () => {
      alive = false;
    };
  }, [plan]);
  return label;
}

interface UpgradeCtaProps {
  /** The locked feature; its cheapest plan is offered. */
  feature?: FeatureKey;
  /** Or name the plan directly (e.g. for product limits). */
  plan?: PlanId;
  title?: string;
  message?: string;
  variant?: "panel" | "inline";
  className?: string;
}

export function UpgradeCta({ feature, plan, title, message, variant = "panel", className = "" }: UpgradeCtaProps) {
  const target: PlanId = plan ?? (feature ? minPlanFor(feature) : "starter");
  const paidTarget = (target === "freemium" ? "starter" : target) as Exclude<PlanId, "freemium">;
  const price = usePlanPrice(paidTarget);
  const name = PLAN_NAMES[paidTarget];
  const href = upgradeHref(paidTarget);
  const heading = title ?? `Unlock this with the ${name} plan`;

  if (variant === "inline") {
    return (
      <div
        className={`flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center ${className}`}
      >
        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
          <Lock size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-gray-900">{heading}</p>
          {message && <p className="text-sm text-gray-700">{message}</p>}
        </div>
        <Link
          href={href}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#25D366] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1ebe5a]"
        >
          Upgrade to {name}
          {price ? ` · ${price}` : ""}
          <ArrowRight size={16} />
        </Link>
      </div>
    );
  }

  return (
    <div className={`mx-auto max-w-xl rounded-2xl border border-gray-200 bg-white p-8 shadow-sm ${className}`}>
      <div className="mb-4 flex items-center gap-3">
        <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
          <Lock size={22} />
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-[#25D366]/10 px-3 py-1 text-xs font-semibold text-[#128C7E]">
          <Sparkles size={14} /> {name} plan feature
        </span>
      </div>
      <h1 className="mb-2 text-2xl font-bold text-gray-900">{heading}</h1>
      {message && <p className="mb-5 text-gray-600">{message}</p>}
      <p className="mb-2 text-sm font-semibold text-gray-900">
        The {name} plan also gives you:
      </p>
      <ul className="mb-6 space-y-2">
        {PLAN_HIGHLIGHTS[paidTarget].map((h) => (
          <li key={h} className="flex items-start gap-2 text-sm text-gray-700">
            <Check size={16} className="mt-0.5 shrink-0 text-[#25D366]" />
            {h}
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Link
          href={href}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#25D366] px-6 py-3 font-semibold text-white hover:bg-[#1ebe5a]"
        >
          Upgrade to {name}
          {price ? ` · ${price}` : ""}
          <ArrowRight size={18} />
        </Link>
        <Link href="/dashboard/settings#plans" className="text-sm font-medium text-gray-600 hover:text-gray-900">
          Compare all plans
        </Link>
      </div>
      <p className="mt-4 text-xs text-gray-500">Pay securely with Paystack. Your upgrade takes effect immediately.</p>
    </div>
  );
}
