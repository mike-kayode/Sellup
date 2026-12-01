import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { stores } from "@/db/schema";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { normalizeBusinessSlug, validateStoreSlug } from "@/lib/slugs";
import { canUseFeature, normalizePlan } from "@/lib/entitlements";

const updateStoreSchema = z.object({
  id: z.string().uuid(),
  storeName: z.string().min(2).max(255).optional(),
  // Normalized + validated in the handler so merchant typos (spaces,
  // capitals) are canonicalised rather than rejected.
  storeSlug: z.string().max(60).optional(),
  businessType: z.enum(["product", "service", "both"]).optional(),
  description: z.string().optional(),
  whatsappNumber: z.string().min(10).max(20).optional(),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  // Store location is required for every store. null/"" are accepted by the
  // schema so the handler can return a clear message instead of a zod error.
  address: z.string().max(300).nullable().optional(),
  city: z.string().max(100).nullable().optional(),
  state: z.string().max(100).nullable().optional(),
  primaryColor: z.string().regex(/^#[0-9A-F]{6}$/i).optional(),
  accentColor: z.string().regex(/^#[0-9A-F]{6}$/i).optional(),
  // Merchant-supplied storefront logo (paid plans only — enforced below).
  logo: z.string().url().max(500).optional(),
  aboutText: z.string().optional(),
  isPublished: z.boolean().optional(),
  // Low-stock reminders: store-wide default figure + on/off.
  lowStockThreshold: z.number().int().min(0).max(100000).optional(),
  lowStockAlerts: z.boolean().optional(),
  // NOTE: `plan` is deliberately not accepted here. Only billing/verify and
  // the payment webhook may change a store's plan.
  // Product listing template for the public storefront.
  template: z.enum(["basic", "showcase"]).optional(),
});

export async function PUT(request: NextRequest) {
  try {
    // Resolve authenticated user
    const auth = request.headers.get("authorization");
    if (!auth?.startsWith("Bearer ")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const token = auth.slice(7);
    const supabase = getSupabaseAdmin();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser(token);

    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const validatedData = updateStoreSchema.parse(body);

    const { id, ...updateData } = validatedData;

    // Verify the user owns the store
    const storeResult = await db
      .select({
        id: stores.id,
        userId: stores.userId,
        plan: stores.plan,
        address: stores.address,
        city: stores.city,
        state: stores.state,
      })
      .from(stores)
      .where(eq(stores.id, id))
      .limit(1);

    if (storeResult.length === 0) {
      return NextResponse.json({ error: "Store not found" }, { status: 404 });
    }

    if (storeResult[0].userId !== user.id) {
      return NextResponse.json(
        { error: "You do not have access to this store" },
        { status: 403 }
      );
    }

    // Store location (address, city, state) is a required onboarding field.
    // It can be edited but never cleared, and a store can't go live without it.
    const LOCATION_LABELS = { address: "Store address", city: "City / area", state: "State" } as const;
    for (const field of ["address", "city", "state"] as const) {
      const value = updateData[field];
      if (value === undefined) continue;
      const trimmed = (value ?? "").trim();
      if (trimmed.length < (field === "address" ? 5 : 2)) {
        return NextResponse.json(
          { error: `${LOCATION_LABELS[field]} is required. Customers need to know where your store is.` },
          { status: 400 }
        );
      }
      updateData[field] = trimmed;
    }
    if (updateData.isPublished === true) {
      const finalLocation = {
        address: updateData.address ?? storeResult[0].address,
        city: updateData.city ?? storeResult[0].city,
        state: updateData.state ?? storeResult[0].state,
      };
      const missing = (Object.keys(finalLocation) as Array<keyof typeof finalLocation>).filter(
        (k) => !finalLocation[k]?.trim()
      );
      if (missing.length > 0) {
        return NextResponse.json(
          {
            error: `Add your store location before publishing (missing: ${missing
              .map((k) => LOCATION_LABELS[k].toLowerCase())
              .join(", ")}). You can set it under My Stores → Edit.`,
            code: "LOCATION_REQUIRED",
          },
          { status: 400 }
        );
      }
    }

    // Canonicalise and de-duplicate slug changes before writing.
    if (updateData.storeSlug !== undefined) {
      const requested = normalizeBusinessSlug(updateData.storeSlug);
      const slugError = validateStoreSlug(requested);
      if (!requested || slugError) {
        return NextResponse.json(
          { error: slugError || "Business URL cannot be empty" },
          { status: 400 }
        );
      }
      const taken = await db.select({ id: stores.id }).from(stores)
        .where(eq(stores.storeSlug, requested)).limit(1);
      if (taken.length > 0 && taken[0].id !== id) {
        return NextResponse.json(
          { error: `"${requested}" is already in use. Please choose another business URL.` },
          { status: 409 }
        );
      }
      updateData.storeSlug = requested;
    }

    // Custom merchant logos are a paid-plan perk (Starter and above).
    if (
      updateData.logo !== undefined &&
      !canUseFeature("CUSTOM_LOGO", normalizePlan(storeResult[0].plan))
    ) {
      return NextResponse.json(
        {
          error:
            "Custom store logos are available on paid plans (₦5,000/month and above).",
        },
        { status: 403 }
      );
    }

    // The Showcase product listing template requires the ₦5,000/month plan
    // (or any higher plan).
    if (
      updateData.template === "showcase" &&
      !canUseFeature(
        "PRODUCT_LISTING_TEMPLATE",
        normalizePlan(storeResult[0].plan)
      )
    ) {
      return NextResponse.json(
        {
          error:
            "The product listing template is available on the ₦5,000/month plan and above.",
        },
        { status: 403 }
      );
    }

    const updatedStore = await db
      .update(stores)
      .set({
        ...updateData,
        updatedAt: new Date(),
      })
      .where(eq(stores.id, id))
      .returning({
        id: stores.id,
        storeName: stores.storeName,
        storeSlug: stores.storeSlug,
        businessType: stores.businessType,
      });

    if (updatedStore.length === 0) {
      return NextResponse.json(
        { error: "Store not found" },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        message: "Store updated successfully",
        store: updatedStore[0],
      },
      { status: 200 }
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Invalid input", details: error.flatten() },
        { status: 400 }
      );
    }

    console.error("Store update error:", error);
    return NextResponse.json(
      { error: "Failed to update store" },
      { status: 500 }
    );
  }
}

export async function POST() {
  return NextResponse.json(
    { error: "Use PUT method" },
    { status: 405 }
  );
}

export async function GET() {
  return NextResponse.json(
    { error: "Method not allowed" },
    { status: 405 }
  );
}
