import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { auditLogs, plans, stores, subscriptions } from "@/db/schema";
import { requireAdmin } from "@/lib/admin-auth";
import { getClientInfo } from "@/lib/admin-audit";
import { normalizePlan } from "@/lib/entitlements";

/**
 * Admin: activate (or change) a store's plan so it takes effect immediately.
 *
 * Plan features are gated on `stores.plan`, so activation must update BOTH the
 * subscription row (period, status) and the store. Stores on the free plan
 * often have no subscription row yet; one is created.
 *
 * GET  ?search=  -> find stores to activate (subscriptions.read)
 * POST           -> activate                 (subscriptions.manage)
 */

const activateSchema = z.object({
  storeId: z.string().uuid(),
  plan: z.string().min(1).max(50),
  /** Length of the paid period. 0 = no end date (complimentary / lifetime). */
  months: z.number().int().min(0).max(36),
  reason: z.string().trim().min(3).max(500),
}).strict();

export async function GET(request: NextRequest) {
  const { error } = await requireAdmin(request);
  if (error) return error;
  const raw = new URL(request.url).searchParams.get("search") || "";
  const search = raw.replace(/[%_\\]/g, "").trim().toLowerCase().slice(0, 100);
  if (search.length < 2) return NextResponse.json({ stores: [] });
  try {
    const rows = await db.select({
      id: stores.id,
      storeName: stores.storeName,
      storeSlug: stores.storeSlug,
      plan: stores.plan,
    }).from(stores)
      .where(sql`lower(${stores.storeName}) LIKE ${`%${search}%`} OR lower(${stores.storeSlug}) LIKE ${`%${search}%`}`)
      .orderBy(stores.storeName)
      .limit(15);
    return NextResponse.json({ stores: rows });
  } catch (err) {
    console.error("Admin store search error:", err);
    return NextResponse.json({ error: "Search failed" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const { user, error } = await requireAdmin(request);
  if (error) return error;
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = activateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid activation", details: parsed.error.flatten() }, { status: 400 });
  }
  const { storeId, months, reason } = parsed.data;

  const [activePlan] = await db.select({ slug: plans.slug, name: plans.name }).from(plans)
    .where(and(eq(plans.slug, parsed.data.plan), eq(plans.isActive, true))).limit(1);
  if (!activePlan) return NextResponse.json({ error: "Unknown or inactive plan" }, { status: 400 });
  const plan = normalizePlan(activePlan.slug);
  if (plan !== activePlan.slug.toLowerCase()) {
    // The entitlement system only knows freemium/starter/business/pro.
    return NextResponse.json({ error: `Plan "${activePlan.slug}" is not mapped to features` }, { status: 400 });
  }

  const now = new Date();
  const periodEnd = months > 0 ? new Date(now) : null;
  if (periodEnd) periodEnd.setMonth(periodEnd.getMonth() + months);
  const { ipAddress, userAgent } = getClientInfo(request);

  try {
    const result = await db.transaction(async (tx) => {
      const [store] = await tx.select({ id: stores.id, plan: stores.plan, storeName: stores.storeName })
        .from(stores).where(eq(stores.id, storeId)).limit(1);
      if (!store) return null;

      const [existing] = await tx.select().from(subscriptions)
        .where(eq(subscriptions.storeId, storeId))
        .orderBy(desc(subscriptions.createdAt)).limit(1);

      const values = {
        plan,
        status: "active",
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: false,
        gateway: "admin",
        gatewaySubscriptionId: null,
        dunningAttempts: 0,
        dunningNextAttemptAt: null,
        dunningLockedAt: null,
        dunningLastError: null,
        updatedAt: now,
      };
      const [saved] = existing
        ? await tx.update(subscriptions).set(values).where(eq(subscriptions.id, existing.id)).returning()
        : await tx.insert(subscriptions).values({ storeId, ...values }).returning();

      await tx.update(stores).set({ plan, updatedAt: now }).where(eq(stores.id, storeId));

      await tx.insert(auditLogs).values({
        actorId: user.id,
        actorRole: user.role,
        action: "admin.subscription.activated",
        resourceType: "subscription",
        resourceId: saved.id,
        storeId,
        previousValue: { storePlan: store.plan, subscription: existing ?? null },
        newValue: { storePlan: plan, subscription: saved, months, reason },
        ipAddress,
        userAgent,
      });
      return { subscription: saved, storeName: store.storeName };
    });

    if (!result) return NextResponse.json({ error: "Store not found" }, { status: 404 });
    return NextResponse.json({
      ...result,
      message: `${result.storeName} is now on ${activePlan.name}${periodEnd ? ` until ${periodEnd.toDateString()}` : " (no end date)"}.`,
    });
  } catch (err) {
    console.error("Admin plan activation error:", err);
    return NextResponse.json({ error: "Failed to activate plan" }, { status: 500 });
  }
}
