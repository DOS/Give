/**
 * Lightweight, zero-dependency canonical Vietnamese dashboard route catalog &
 * legacy `/me/*` → `/quan-ly/*` redirect resolver shared between Edge `proxy.ts`
 * (HTTP 308 Permanent Redirects), `return-path.ts`, and dashboard navigation
 * (DOS/Give#1006).
 *
 * Security invariants:
 * - Zero heavy imports (safe for Edge middleware / proxy bundle).
 * - Closed allowlist with `Object.hasOwn` lookups (immune to prototype keys
 *   like `__proto__`, `constructor`, `toString`).
 * - Strictly rejects `..`, `.`, `//`, `\`, `?`, `#`, control chars, and
 *   non-allowlisted dynamic IDs (open-redirect-safe).
 * - Never matches `/api/me/*`, `/media/*`, or unknown `/me/*` paths.
 */

export const DASHBOARD_BASE = "/quan-ly" as const

export const DASHBOARD_ROUTES = {
  root: "/quan-ly",
  accounts: "/quan-ly/tai-khoan",
  accountsExport: "/quan-ly/tai-khoan/export",
  ambassadors: "/quan-ly/dai-su",
  ambassadorsCertificate: "/quan-ly/dai-su/chung-nhan",
  ambassadorsExport: "/quan-ly/dai-su/export",
  campaigns: "/quan-ly/chien-dich",
  campaignsExport: "/quan-ly/chien-dich/export",
  contributions: "/quan-ly/dong-gop",
  contributionsExport: "/quan-ly/dong-gop/export",
  contributionsReport: "/quan-ly/dong-gop/bao-cao",
  following: "/quan-ly/theo-doi",
  followingExport: "/quan-ly/theo-doi/export",
  notices: "/quan-ly/thong-bao",
  noticesExport: "/quan-ly/thong-bao/export",
  plans: "/quan-ly/dinh-ky",
  plansExport: "/quan-ly/dinh-ky/export",
  pledges: "/quan-ly/ung-ho",
  pledgesExport: "/quan-ly/ung-ho/export",
  statements: "/quan-ly/sao-ke",
} as const

/** Strict allowlist for dynamic route ID/code segments (`[id]`, `[code]`, `[batchId]`). */
const SAFE_DYNAMIC_SEGMENT_RE = /^[A-Za-z0-9_-]{1,64}$/

const LEGACY_TOP_LEVEL_MAP: Readonly<Record<string, string>> = {
  accounts: "tai-khoan",
  ambassadors: "dai-su",
  campaigns: "chien-dich",
  contributions: "dong-gop",
  following: "theo-doi",
  notices: "thong-bao",
  plans: "dinh-ky",
  pledges: "ung-ho",
  statements: "sao-ke",
}

const LEGACY_SECOND_SEGMENT_MAP: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  accounts: {
    export: "export",
  },
  ambassadors: {
    certificate: "chung-nhan",
    export: "export",
  },
  campaigns: {
    export: "export",
  },
  contributions: {
    export: "export",
    report: "bao-cao",
  },
  following: {
    export: "export",
  },
  notices: {
    export: "export",
  },
  plans: {
    export: "export",
  },
  pledges: {
    export: "export",
  },
}

/** Valid `/me/campaigns/[id]/<subroute>` pages that have a canonical `/quan-ly/chien-dich/[id]/...` page. */
const LEGACY_CAMPAIGN_SUBROUTE_MAP: Readonly<Record<string, string>> = {
  disbursements: "giai-ngan",
  fulfillment: "giao-qua",
  supporters: "nguoi-ung-ho",
  unmatched: "chua-khop",
}

/** Segment translations for `/me/campaigns/[id]/<subroute>/<leaf>` routes (including `/analytics/export`). */
const LEGACY_CAMPAIGN_SUBROUTE_SEGMENTS: Readonly<Record<string, string>> = {
  analytics: "phan-tich",
  ...LEGACY_CAMPAIGN_SUBROUTE_MAP,
}

const LEGACY_CAMPAIGN_LEAF_MAP: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  analytics: {
    export: "export",
  },
  disbursements: {
    export: "export",
  },
  fulfillment: {
    export: "export",
    "packing-slips": "phieu-dong-goi",
    survey: "khao-sat",
  },
  supporters: {
    export: "export",
  },
  unmatched: {
    export: "export",
  },
}

function isSafeDynamicSegment(segment: string): boolean {
  return segment !== "export" && SAFE_DYNAMIC_SEGMENT_RE.test(segment)
}

/**
 * Resolves a legacy `/me` or `/me/*` pathname strictly to its canonical
 * Vietnamese `/quan-ly` or `/quan-ly/*` pathname, returning `null` for
 * non-legacy paths, `/api/me/*`, unknown subpaths, or unsafe inputs.
 */
export function resolveLegacyMeRedirectPath(pathname: string): string | null {
  if (typeof pathname !== "string") return null
  if (pathname !== "/me" && !pathname.startsWith("/me/")) return null
  if (
    pathname.includes("//") ||
    pathname.includes("\\") ||
    pathname.includes("?") ||
    pathname.includes("#") ||
    /[\u0000-\u001f\u007f]/.test(pathname)
  ) {
    return null
  }

  const trimmed = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname
  if (trimmed === "/me") return DASHBOARD_BASE

  const segments = trimmed.slice("/me/".length).split("/")
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    return null
  }

  const [top, second, third, fourth] = segments
  if (!top || !Object.hasOwn(LEGACY_TOP_LEVEL_MAP, top)) return null
  const canonicalTop = LEGACY_TOP_LEVEL_MAP[top]

  if (segments.length === 1) {
    return `${DASHBOARD_BASE}/${canonicalTop}`
  }

  if (segments.length === 2 && second) {
    if (Object.hasOwn(LEGACY_SECOND_SEGMENT_MAP, top)) {
      const staticMap = LEGACY_SECOND_SEGMENT_MAP[top]
      if (Object.hasOwn(staticMap, second)) {
        return `${DASHBOARD_BASE}/${canonicalTop}/${staticMap[second]}`
      }
    }
    if ((top === "campaigns" || top === "pledges" || top === "statements") && isSafeDynamicSegment(second)) {
      return `${DASHBOARD_BASE}/${canonicalTop}/${second}`
    }
    return null
  }

  if (segments.length === 3 && second && third) {
    if (!isSafeDynamicSegment(second)) return null
    if (top === "statements" && third === "export") {
      return `${DASHBOARD_BASE}/sao-ke/${second}/export`
    }
    if (top === "campaigns" && Object.hasOwn(LEGACY_CAMPAIGN_SUBROUTE_MAP, third)) {
      return `${DASHBOARD_BASE}/chien-dich/${second}/${LEGACY_CAMPAIGN_SUBROUTE_MAP[third]}`
    }
    return null
  }

  if (segments.length === 4 && second && third && fourth) {
    if (top !== "campaigns" || !isSafeDynamicSegment(second)) return null
    if (!Object.hasOwn(LEGACY_CAMPAIGN_LEAF_MAP, third) || !Object.hasOwn(LEGACY_CAMPAIGN_SUBROUTE_SEGMENTS, third)) {
      return null
    }
    const leafMap = LEGACY_CAMPAIGN_LEAF_MAP[third]
    if (!Object.hasOwn(leafMap, fourth)) return null
    return `${DASHBOARD_BASE}/chien-dich/${second}/${LEGACY_CAMPAIGN_SUBROUTE_SEGMENTS[third]}/${leafMap[fourth]}`
  }

  return null
}
