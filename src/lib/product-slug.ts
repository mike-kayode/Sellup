import { and, eq, like, ne } from "drizzle-orm";
import { db } from "@/db";
import { products } from "@/db/schema";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "Christian Dior — 100ml!" -> "christian-dior-100ml" */
export function productSlugBase(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
  // Never produce something that looks like a UUID (those are treated as ids).
  return base && !UUID_RE.test(base) ? base : "product";
}

/**
 * A slug for this product that is unique within the store:
 * christian-dior, christian-dior-2, christian-dior-3, ...
 */
export async function uniqueProductSlug(storeId: string, name: string, excludeProductId?: string): Promise<string> {
  const base = productSlugBase(name);
  const rows = await db
    .select({ slug: products.slug })
    .from(products)
    .where(and(
      eq(products.storeId, storeId),
      like(products.slug, `${base}%`),
      ...(excludeProductId ? [ne(products.id, excludeProductId)] : []),
    ));
  const taken = new Set(rows.map((r) => r.slug));
  if (!taken.has(base)) return base;
  for (let n = 2; n < 10_000; n++) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base}-${Date.now().toString(36)}`;
}

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}
