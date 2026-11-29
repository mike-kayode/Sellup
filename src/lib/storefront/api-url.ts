/**
 * URL for a public storefront API call.
 *
 * On a store subdomain ({slug}.sellup.ng) POST requests to the same host
 * reach the app as GETs and fail with 405, so the storefront talks to the
 * apex (https://sellup.ng/api/...) instead. Everywhere else (apex, custom
 * domains, localhost) a relative path is used.
 */
export function storefrontApiUrl(path: string): string {
  if (typeof window === "undefined") return path;
  const base = (process.env.NEXT_PUBLIC_BASE_DOMAIN || "sellup.ng").toLowerCase();
  const host = window.location.hostname.toLowerCase();
  if (host !== base && host.endsWith("." + base)) {
    return `https://${base}${path}`;
  }
  return path;
}
