/**
 * Central helpers for public store URLs.
 *
 * Two canonical forms exist:
 *   path-style:  sellup.ng/{slug}[/...]
 *   subdomain:   {slug}.sellup.ng[/...]
 *
 * NEXT_PUBLIC_STORE_SUBDOMAINS switches every consumer at once:
 *   1. proxy.ts      — serves {slug}.<base> and 301s path-style URLs
 *   2. storeHref()   — links shown in dashboards / emails
 *   3. display copy  — "share your store" URLs
 * Keep it false until wildcard DNS + wildcard TLS are live for *.<base>.
 */

export function getBaseDomain(): string {
  return (process.env.NEXT_PUBLIC_BASE_DOMAIN || "sellup.ng").toLowerCase();
}

export function getSiteUrl(): string {
  const raw =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    `https://${getBaseDomain()}`;
  return raw.replace(/\/+$/, "");
}

export function storeSubdomainsEnabled(): boolean {
  const v = (process.env.NEXT_PUBLIC_STORE_SUBDOMAINS || "").toLowerCase();
  return v === "true" || v === "1" || v === "enabled";
}

export interface StoreHrefOptions {
  /** Force an absolute URL (emails, copy-to-clipboard). */
  absolute?: boolean;
  /** Origin for absolute path-style URLs. Defaults to https://<base>. */
  origin?: string;
}

/**
 * Canonical href for a public store page.
 *
 * - Subdomains on  -> always absolute `https://{slug}.{base}[/path]`
 *   (a subdomain is a different host, so relative hrefs can't work).
 * - Subdomains off -> relative `/{slug}[/path]` unless `absolute` is set,
 *   which produces `{origin}/{slug}[/path]`.
 */
export function storeHref(
  slug: string,
  path = "",
  options: StoreHrefOptions = {}
): string {
  const cleanPath = path
    ? path.startsWith("/")
      ? path
      : `/${path}`
    : "";

  if (storeSubdomainsEnabled()) {
    return `https://${slug}.${getBaseDomain()}${cleanPath || "/"}`;
  }

  const pathStyle = `/${slug}${cleanPath}`;
  if (!options.absolute) return pathStyle;

  const origin = (options.origin || `https://${getBaseDomain()}`).replace(
    /\/+$/,
    ""
  );
  return `${origin}${pathStyle}`;
}

/**
 * Path for a link INSIDE a store's own pages (header, product cards, cart).
 *
 * With subdomains on, the visitor is already on {slug}.<base>, so the path is
 * clean: /products/christian-dior. With subdomains off (local dev, path-style
 * stores) it keeps the /{slug} prefix. Works for custom domains too, which
 * map clean paths the same way.
 */
export function storePath(storeSlug: string, path = ""): string {
  const clean = path ? (path.startsWith("/") ? path : `/${path}`) : "";
  if (storeSubdomainsEnabled()) return clean || "/";
  return `/${storeSlug}${clean}`;
}

/** Public product URL path: /products/<product-slug> (falls back to the id). */
export function productPath(storeSlug: string, product: { id: string; slug?: string | null }): string {
  return storePath(storeSlug, `/products/${encodeURIComponent(product.slug || product.id)}`);
}
