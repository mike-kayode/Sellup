/**
 * Stock alerts for merchants.
 *
 *   out  -> stock hit 0: an "Important: sold out" email.
 *   low  -> stock at/below the merchant's threshold: a reminder email.
 *   ok   -> restocked: state resets so the next drop alerts again.
 *
 * products.stock_alert_state remembers the last alert, and the state change is
 * a conditional UPDATE, so each drop sends exactly one email even when several
 * orders land at the same moment.
 *
 * Call after the stock change has committed. Never throws.
 */
import { restockReplyTemplates } from "@/lib/enquiry-templates";
import { and, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/db";
import { businesses, products, users } from "@/db/schema";
import { EmailTemplate, sendEmail } from "@/lib/email";
import { getSiteUrl, storeHref } from "@/lib/urls";

export type StockAlertState = "ok" | "low" | "out";

export function stockStateFor(stock: number | null, threshold: number): StockAlertState {
  if (stock === null) return "ok"; // untracked stock
  if (stock <= 0) return "out";
  if (threshold > 0 && stock <= threshold) return "low";
  return "ok";
}

interface Options {
  /** false = only sync the state (e.g. the merchant edited stock by hand). */
  notify?: boolean;
}

export async function checkStockAlerts(productIds: string[], options: Options = {}): Promise<void> {
  const notify = options.notify ?? true;
  const ids = [...new Set(productIds)].filter(Boolean);
  if (ids.length === 0) return;

  try {
    const rows = await db
      .select({
        id: products.id,
        name: products.name,
        slug: products.slug,
        sku: products.sku,
        stock: products.stock,
        productThreshold: products.lowStockThreshold,
        state: products.stockAlertState,
        storeId: businesses.id,
        storeName: businesses.storeName,
        storeSlug: businesses.storeSlug,
        storeEmail: businesses.email,
        storeThreshold: businesses.lowStockThreshold,
        lowStockAlerts: businesses.lowStockAlerts,
        ownerEmail: users.email,
        ownerName: users.fullName,
      })
      .from(products)
      .innerJoin(businesses, eq(products.storeId, businesses.id))
      .leftJoin(users, eq(businesses.userId, users.id))
      .where(inArray(products.id, ids));

    for (const row of rows) {
      const threshold = row.productThreshold ?? row.storeThreshold ?? 5;
      const next = stockStateFor(row.stock, threshold);
      if (next === row.state) continue;

      // Claim the transition; a concurrent check that already moved it wins.
      const claimed = await db
        .update(products)
        .set({ stockAlertState: next })
        .where(and(eq(products.id, row.id), ne(products.stockAlertState, next)))
        .returning({ id: products.id });
      if (claimed.length === 0 || !notify || next === "ok") continue;
      // Going from out -> low (partial restock) needs no reminder.
      if (next === "low" && (row.state === "out" || !row.lowStockAlerts)) continue;

      const to = row.ownerEmail || row.storeEmail;
      if (!to) continue;
      const site = getSiteUrl();
      const data = {
        merchantName: row.ownerName?.split(" ")[0] || null,
        storeName: row.storeName,
        productName: row.name,
        sku: row.sku,
        stock: row.stock,
        threshold,
        manageUrl: `${site}/dashboard/products`,
        productUrl: storeHref(row.storeSlug, `/products/${encodeURIComponent(row.slug || row.id)}`, {
          absolute: true,
        }),
        replyTemplates: [] as Array<{ label: string; text: string }>,
      };
      data.replyTemplates = restockReplyTemplates(row.name, data.productUrl).map(({ label, text }) => ({ label, text }));
      const sent = await sendEmail(
        next === "out"
          ? {
              to,
              subject: `Important: "${row.name}" is sold out`,
              template: EmailTemplate.STOCK_OUT,
              data,
            }
          : {
              to,
              subject: `Low stock: only ${row.stock} "${row.name}" left`,
              template: EmailTemplate.LOW_STOCK,
              data,
            }
      );
      if (!sent) console.error(`[stock-alerts] email failed for product ${row.id} (${next})`);
    }
  } catch (error) {
    console.error("[stock-alerts] check failed:", error);
  }
}
