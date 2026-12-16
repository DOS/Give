type OriginInput = string | null | undefined

function parseHttpOrigin(candidate: OriginInput): URL | undefined {
  if (!candidate) return undefined
  try {
    const url = new URL(candidate)
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined
    if (url.origin === "null") return undefined
    return url
  } catch {
    return undefined
  }
}

function isVercelPreviewHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return host === "vercel.app" || host.endsWith(".vercel.app")
}

/**
 * The origin the login flow runs on. When NEXT_PUBLIC_SITE_URL is set, it
 * wins over the request's Host header, so the OAuth redirect_uri never comes
 * from a header a proxy might pass through unchecked. Leave it unset (e.g. on
 * Vercel previews) to use the request origin.
 */
export function appOrigin(requestOrigin: string, siteUrl = process.env.NEXT_PUBLIC_SITE_URL): string {
  return siteOrigin(siteUrl) ?? requestOrigin
}

/** The configured site origin, or undefined when it is unset or not an http(s) URL. */
export function siteOrigin(siteUrl = process.env.NEXT_PUBLIC_SITE_URL): string | undefined {
  return parseHttpOrigin(siteUrl)?.origin
}

/**
 * Resolves the safe http(s) origin to display, print, or copy in client UI
 * (DOS/Give#785):
 * - Keeps `serverOrigin` when it is a valid non-`*.vercel.app` origin (so
 *   Production `https://give.vn` stays identical across SSR and hydration).
 * - Prefers a valid non-`*.vercel.app` `browserOrigin` (e.g. `https://beta.give.vn`)
 *   when `serverOrigin` is unset or points at a `*.vercel.app` preview alias.
 * - Otherwise falls back to the validated `serverOrigin ?? browserOrigin`.
 */
export function resolveDisplayOrigin(serverOrigin?: OriginInput, browserOrigin?: OriginInput): string | undefined {
  const server = parseHttpOrigin(serverOrigin)
  if (server && !isVercelPreviewHost(server.hostname)) {
    return server.origin
  }
  const browser = parseHttpOrigin(browserOrigin)
  if (browser && !isVercelPreviewHost(browser.hostname)) {
    return browser.origin
  }
  return server?.origin ?? browser?.origin
}
