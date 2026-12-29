import { resolveLegacyMeRedirectPath } from "./dashboard-routes"

const PLACEHOLDER_ORIGIN = "https://give.invalid"

function isBlockedNormalizedPath(pathname: string): boolean {
  return !pathname.startsWith("/") || pathname.startsWith("//") || pathname === "/auth" || pathname.startsWith("/auth/")
}

/**
 * Keeps post-login redirects on this site: only same-origin absolute paths
 * are allowed. Anything else (other hosts, protocol-relative "//evil",
 * dot-segment normalization into "//evil", backslash tricks, auth routes that
 * would loop) falls back to "/".
 *
 * Legacy `/me` and `/me/*` paths are canonicalized to Vietnamese `/quan-ly/*`
 * directly so OAuth login avoids an extra 308 redirect hop (DOS/Give#1006).
 */
export function safeReturnPath(value: string | null | undefined): string {
  if (!value || typeof value !== "string") return "/"
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/"
  if (/[\u0000-\u001f\u007f]/.test(value)) return "/"
  let url: URL
  try {
    url = new URL(value, PLACEHOLDER_ORIGIN)
  } catch {
    return "/"
  }
  if (url.origin !== PLACEHOLDER_ORIGIN) return "/"
  if (isBlockedNormalizedPath(url.pathname)) return "/"
  const canonicalPathname = resolveLegacyMeRedirectPath(url.pathname) ?? url.pathname
  if (isBlockedNormalizedPath(canonicalPathname)) return "/"
  const result = `${canonicalPathname}${url.search}`
  try {
    const resolved = new URL(result, PLACEHOLDER_ORIGIN)
    if (resolved.origin !== PLACEHOLDER_ORIGIN || isBlockedNormalizedPath(resolved.pathname)) {
      return "/"
    }
  } catch {
    return "/"
  }
  return result
}
