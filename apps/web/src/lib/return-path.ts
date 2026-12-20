import { resolveLegacyMeRedirectPath } from "./dashboard-routes"

/**
 * Keeps post-login redirects on this site: only same-origin absolute paths
 * are allowed. Anything else (other hosts, protocol-relative "//evil",
 * backslash tricks, auth routes that would loop) falls back to "/".
 *
 * Legacy `/me` and `/me/*` paths are canonicalized to Vietnamese `/quan-ly/*`
 * directly so OAuth login avoids an extra 308 redirect hop (DOS/Give#1006).
 */
export function safeReturnPath(value: string | null | undefined): string {
  if (!value || typeof value !== "string") return "/"
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/"
  if (/[\u0000-\u001f]/.test(value)) return "/"
  let url: URL
  try {
    url = new URL(value, "https://give.invalid")
  } catch {
    return "/"
  }
  if (url.origin !== "https://give.invalid") return "/"
  if (url.pathname.startsWith("/auth/")) return "/"
  const canonicalPathname = resolveLegacyMeRedirectPath(url.pathname) ?? url.pathname
  return `${canonicalPathname}${url.search}`
}
