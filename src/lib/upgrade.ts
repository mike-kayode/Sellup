/**
 * Upgrade prompts: which plan unlocks what, and where the merchant goes to buy it.
 * Client-safe (no server imports). Feature truth still lives in entitlements.ts.
 */
import { FEATURE_MATRIX, type FeatureKey, type PlanId } from "@/lib/entitlements";

export const PLAN_NAMES: Record<PlanId, string> = {
  freemium: "Free",
  starter: "Starter",
  business: "Business",
  pro: "Pro",
};

const ORDER: PlanId[] = ["freemium", "starter", "business", "pro"];

/** Cheapest plan that includes a feature. */
export function minPlanFor(feature: FeatureKey): PlanId {
  const allowed = FEATURE_MATRIX[feature] || [];
  return ORDER.find((p) => allowed.includes(p)) ?? "pro";
}

/** Where every "Upgrade" button points. The settings page highlights `plan`. */
export function upgradeHref(plan?: PlanId): string {
  return plan && plan !== "freemium"
    ? `/dashboard/settings?upgrade=${plan}#plans`
    : "/dashboard/settings#plans";
}

/** What each paid plan adds, used as selling points in upgrade prompts. */
export const PLAN_HIGHLIGHTS: Record<Exclude<PlanId, "freemium">, string[]> = {
  starter: [
    "Up to 20 products (Free allows 5)",
    "Card payments with Paystack at checkout",
    "Your own logo, colours and Showcase template",
    "Product categories and SEO settings",
    "No Sell Up branding on your store",
  ],
  business: [
    "Unlimited products",
    "Inventory tracking with low-stock alerts",
    "Coupons, product variants and customer list",
    "Connect your own domain (yourbrand.com)",
    "Up to 5 staff accounts",
  ],
  pro: [
    "Everything in Business",
    "AI product descriptions",
    "Advanced sales reports and exports",
    "API access and WhatsApp automation",
    "Unlimited staff and white label",
  ],
};

export interface GatedModule {
  feature: FeatureKey;
  title: string;
  pitch: string;
}

/** Dashboard modules that need a paid plan, keyed by path. */
export const GATED_MODULES: Record<string, GatedModule> = {
  "/dashboard/seo": {
    feature: "SEO_SETTINGS",
    title: "SEO settings",
    pitch: "Control how your store appears on Google and when links are shared on WhatsApp.",
  },
  "/dashboard/domain": {
    feature: "CUSTOM_DOMAIN",
    title: "Custom domain",
    pitch: "Use your own web address, like yourbrand.com, so customers remember and trust your store.",
  },
  "/dashboard/staff": {
    feature: "MULTIPLE_STAFF",
    title: "Staff accounts",
    pitch: "Let your team manage orders and products without sharing your password.",
  },
  "/dashboard/integrations": {
    feature: "INTEGRATIONS",
    title: "Integrations",
    pitch: "Connect the tools you already use to your store.",
  },
  "/dashboard/developers": {
    feature: "WEBHOOKS",
    title: "Developer tools",
    pitch: "API keys and tools to build on top of your store.",
  },
  "/dashboard/webhooks": {
    feature: "WEBHOOKS",
    title: "Webhooks",
    pitch: "Send new orders to your own systems the moment they happen.",
  },
  "/dashboard/activity": {
    feature: "ACTIVITY_LOG",
    title: "Activity log",
    pitch: "See who changed what in your store, and when.",
  },
};

export function gatedModuleFor(pathname: string): (GatedModule & { path: string }) | null {
  for (const [path, mod] of Object.entries(GATED_MODULES)) {
    if (pathname === path || pathname.startsWith(`${path}/`)) return { ...mod, path };
  }
  return null;
}
