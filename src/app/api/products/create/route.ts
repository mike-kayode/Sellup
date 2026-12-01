import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { categories, products, stores } from "@/db/schema";
import { and, eq, count as countProducts } from "drizzle-orm";
import { z } from "zod";
import { uniqueProductSlug } from "@/lib/product-slug";
import { requireAuthenticatedUser } from "@/lib/auth-middleware";
import { canUseFeature, getProductLimit, normalizePlan } from "@/lib/entitlements";

const variantSchema = z.object({
  name: z.string().min(1).max(80),
  options: z.array(z.string().min(1).max(100)).min(1).max(30),
});

const createProductSchema = z.object({
  storeId: z.string().uuid(),
  categoryId: z.string().uuid().optional(),
  name: z.string().min(2).max(255),
  description: z.string().optional(),
  price: z.string().or(z.number()),
  comparePrice: z.string().or(z.number()).optional(),
  costPrice: z.string().or(z.number()).optional(),
  stock: z.number().optional(),
  lowStockThreshold: z.number().int().min(0).max(100000).nullable().optional(),
  sku: z.string().optional(),
  images: z.array(z.string()).optional(),
  variants: z.array(variantSchema).max(20).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const { user, error } = await requireAuthenticatedUser(request);
    if (error) return error;

    const body = await request.json();
    const validatedData = createProductSchema.parse(body);

    const storeResult = await db
      .select({ id: stores.id, userId: stores.userId, plan: stores.plan })
      .from(stores)
      .where(eq(stores.id, validatedData.storeId))
      .limit(1);

    if (storeResult.length === 0) {
      return NextResponse.json({ error: "Store not found" }, { status: 404 });
    }

    if (storeResult[0].userId !== user!.id) {
      return NextResponse.json(
        { error: "You do not have access to this store" },
        { status: 403 }
      );
    }

    const store = storeResult[0];
    const plan = normalizePlan(store.plan);
    const productLimit = getProductLimit(plan);

    if (productLimit !== -1) {
      const [{ count }] = await db
        .select({ count: countProducts() })
        .from(products)
        .where(eq(products.storeId, validatedData.storeId));

      if ((count || 0) >= productLimit) {
        return NextResponse.json(
          {
            error: `You've reached the ${productLimit}-product limit on your current plan. Upgrade to add more products.`,
            code: "PRODUCT_LIMIT",
            limit: productLimit,
            upgradeTo: plan === "freemium" ? "starter" : "business",
          },
          { status: 403 }
        );
      }
    }

    if (validatedData.categoryId) {
      const [category] = await db
        .select({ id: categories.id })
        .from(categories)
        .where(
          and(
            eq(categories.id, validatedData.categoryId),
            eq(categories.storeId, validatedData.storeId)
          )
        )
        .limit(1);
      if (!category) {
        return NextResponse.json(
          { error: "Category does not belong to this store" },
          { status: 400 }
        );
      }
    }

    if (!canUseFeature("CATEGORIES", plan) && validatedData.categoryId) {
      return NextResponse.json(
        { error: "Categories are not available on your current plan." },
        { status: 403 }
      );
    }

    const newProduct = await db
      .insert(products)
      .values({
        storeId: validatedData.storeId,
        categoryId: validatedData.categoryId,
        name: validatedData.name,
        slug: await uniqueProductSlug(validatedData.storeId, validatedData.name),
        description: validatedData.description,
        price: validatedData.price.toString(),
        comparePrice: validatedData.comparePrice?.toString(),
        costPrice: validatedData.costPrice?.toString(),
        stock: validatedData.stock || 0,
        lowStockThreshold: validatedData.lowStockThreshold ?? null,
        // A brand-new product doesn't trigger a "sold out" email.
        stockAlertState: (validatedData.stock || 0) <= 0 ? "out" : "ok",
        sku: validatedData.sku,
        images: validatedData.images || [],
        variants: validatedData.variants || [],
      })
      .returning({
        id: products.id,
        name: products.name,
        price: products.price,
      });

    return NextResponse.json(
      {
        message: "Product created successfully",
        product: newProduct[0],
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Invalid input", details: error.flatten() },
        { status: 400 }
      );
    }

    console.error("Product creation error:", error);
    return NextResponse.json(
      { error: "Failed to create product" },
      { status: 500 }
    );
  }
}

export async function GET() {
  return NextResponse.json(
    { error: "Method not allowed" },
    { status: 405 }
  );
}