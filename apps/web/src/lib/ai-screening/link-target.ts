/**
 * Pure, client-safe URL platform classifier and deterministic domain risk
 * heuristics for Give.vn's Smart Campaign Link & Scam Checker 2.0 (DOS/Give#1367).
 *
 * STRICT INVARIANTS:
 * - Zero `server-only`, `src/server/*`, `node:*`, `@/lib/supabase`, or `ai` imports.
 * - Zero runtime dependencies; safe to import from any `"use client"` component
 *   and Edge middleware.
 * - Strictly linear O(n) string/hostname processing (no ReDoS).
 */

export const LINK_PLATFORMS = [
  "give",
  "facebook",
  "threads",
  "x",
  "tiktok",
  "youtube",
  "telegram",
  "zalo",
  "shortener",
  "website",
] as const

export type LinkPlatform = (typeof LINK_PLATFORMS)[number]

export const LINK_PLATFORM_LABELS_VI: Readonly<Record<LinkPlatform, string>> = {
  give: "Give.vn",
  facebook: "Facebook",
  threads: "Threads",
  x: "X (Twitter)",
  tiktok: "TikTok",
  youtube: "YouTube",
  telegram: "Telegram",
  zalo: "Zalo",
  shortener: "Link rút gọn",
  website: "Trang web",
}

export const MAX_LINK_URL_CHARS = 2048

const MAX_FQDN_CHARS = 253
const MAX_LABEL_CHARS = 63
const DNS_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const PUBLIC_TLD_RE = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/
const GIVE_CAMPAIGN_SLUG_RE = /^\/chien-dich\/([a-z0-9][a-z0-9-]{0,127})(?:\/|$)/i

/** Generic third-party link shorteners that hide the destination domain. */
export const GENERIC_URL_SHORTENER_HOSTS: ReadonlySet<string> = new Set([
  "bit.ly",
  "bitly.com",
  "tinyurl.com",
  "s.net.vn",
  "rebrand.ly",
  "t.co",
  "cutt.ly",
  "rb.gy",
  "shorturl.at",
  "is.gd",
  "v.gd",
  "ow.ly",
  "buff.ly",
  "goo.gl",
  "lnkd.in",
  "s.id",
  "tiny.cc",
  "shrtco.de",
  "bom.so",
  "bom.to",
  "rutgon.com.vn",
  "l.facebook.com",
  "lm.facebook.com",
  "short.link",
  "bl.ink",
  "clck.ru",
  "t.ly",
  "by.com.vn",
  "rgl.mobi",
  "s.shopee.vn",
  "shp.ee",
])

/** Platform-owned short redirector hosts (known destination family, still redirect). */
export const PLATFORM_URL_SHORTENER_HOSTS: ReadonlySet<string> = new Set([
  "fb.watch",
  "fb.me",
  "vt.tiktok.com",
  "vm.tiktok.com",
])

/** High-abuse / low-reputation TLDs commonly used in charity & bank phishing. */
export const SUSPICIOUS_LINK_TLDS: ReadonlySet<string> = new Set([
  "xyz",
  "top",
  "click",
  "tk",
  "ml",
  "cf",
  "gq",
  "ga",
  "buzz",
  "work",
  "vip",
  "icu",
  "cyou",
  "cfd",
  "sbs",
  "quest",
  "rest",
  "monster",
  "loan",
  "win",
  "bid",
  "stream",
  "pw",
])

/** Official domains that MUST NEVER be flagged as brand lookalikes. */
const OFFICIAL_PROTECTED_ROOT_DOMAINS: ReadonlySet<string> = new Set([
  "give.vn",
  "mattran.org.vn",
  "redcross.org.vn",
  "vietcombank.com.vn",
  "vietinbank.vn",
  "vietinbank.com.vn",
  "bidv.com.vn",
  "agribank.com.vn",
  "techcombank.com",
  "techcombank.com.vn",
  "mbbank.com.vn",
  "acb.com.vn",
  "vpbank.com.vn",
  "vpbanks.com.vn",
  "tpb.vn",
  "tpbank.vn",
  "sacombank.com.vn",
  "hdbank.com.vn",
  "vib.com.vn",
  "shb.com.vn",
  "eximbank.com.vn",
  "msb.com.vn",
  "ocb.com.vn",
  "seabank.com.vn",
  "lpbank.com.vn",
  "lienvietpostbank.com.vn",
  "bvbank.net.vn",
  "scb.com.vn",
  "saigonbank.com.vn",
  "baca-bank.vn",
  "pvcombank.com.vn",
  "ncb-bank.vn",
  "abbank.vn",
  "vietabank.com.vn",
  "namabank.com.vn",
  "pgbank.com.vn",
  "vietbank.com.vn",
  "baovietbank.vn",
  "co-opbank.com.vn",
  "kienlongbank.com",
  "cbbank.vn",
  "gpbank.com.vn",
  "vrbank.com.vn",
  "indovinabank.com.vn",
  "shinhan.com.vn",
  "woori.com.vn",
  "publicbank.com.vn",
  "hlbank.com.vn",
  "sc.com",
  "hsbc.com.vn",
  "cimbbank.com.vn",
  "uob.com.vn",
  "kasikornbank.com.vn",
  "napas.com.vn",
  "momo.vn",
  "zalopay.vn",
])

interface BrandLookalikeRule {
  readonly brand: string
  readonly officialRoots: readonly string[]
  readonly hostPattern: RegExp
}

const BRAND_LOOKALIKE_RULES: readonly BrandLookalikeRule[] = [
  {
    brand: "Give.vn",
    officialRoots: ["give.vn"],
    hostPattern:
      /(?:^|\.)(?:give-?vn|g1ve(?:-?vn)?|give-?vietnam|give-?charity|give-?tuthien|give-?tu-?thien|quy-?give|give-?donate)(?:[.-]|$)|(?:^|\.)give\.vn[.-]|(?:^|\.)give\.(?:com\.vn|org\.vn|net\.vn|xyz|top|click|tk|ml|cf|gq|site|online|vip|icu|pw)$/,
  },
  {
    brand: "Mặt trận Tổ quốc Việt Nam (MTTQ)",
    officialRoots: ["mattran.org.vn"],
    hostPattern:
      /(?:^|[.-])(?:mttq|mat-?tran-?(?:to-?quoc|vn|cuu-?tro|tu-?thien|charity|donate|ung-?ho)|mattrantoquoc)(?:[.-]|$)|(?:^|\.)mattran\.org\.vn[.-]/,
  },
  {
    brand: "Hội Chữ thập đỏ Việt Nam",
    officialRoots: ["redcross.org.vn"],
    hostPattern:
      /(?:^|[.-])(?:chu-?thap-?do|chuthapdo|hoi-?chu-?thap-?do|redcross-?vn|red-?cross-?vn)(?:[.-]|$)|(?:^|\.)redcross\.org\.vn[.-]/,
  },
  {
    brand: "Vietcombank",
    officialRoots: ["vietcombank.com.vn"],
    hostPattern: /(?:^|[.-])(?:vietcombank|vcb-?digibank|vcbdigibank|vietcom-?bank)[a-z0-9-]*(?:[.-]|$)/,
  },
  {
    brand: "VietinBank",
    officialRoots: ["vietinbank.vn", "vietinbank.com.vn"],
    hostPattern: /(?:^|[.-])(?:vietinbank|vietin-?bank)[a-z0-9-]*(?:[.-]|$)/,
  },
  {
    brand: "BIDV",
    officialRoots: ["bidv.com.vn"],
    hostPattern: /(?:^|[.-])bidv(?:-[a-z0-9-]+)?\.[a-z]{2,}|(?:^|[.-])bidv-?(?:smartbanking|bank|vn|tuthien|charity)/,
  },
  {
    brand: "Agribank",
    officialRoots: ["agribank.com.vn"],
    hostPattern: /(?:^|[.-])(?:agribank|agri-?bank)[a-z0-9-]*(?:[.-]|$)/,
  },
  {
    brand: "Techcombank",
    officialRoots: ["techcombank.com", "techcombank.com.vn"],
    hostPattern: /(?:^|[.-])(?:techcombank|techcom-?bank)[a-z0-9-]*(?:[.-]|$)/,
  },
  {
    brand: "MBBank",
    officialRoots: ["mbbank.com.vn"],
    hostPattern: /(?:^|[.-])(?:mbbank|mb-?bank)[a-z0-9-]*(?:[.-]|$)/,
  },
  {
    brand: "VPBank",
    officialRoots: ["vpbank.com.vn", "vpbanks.com.vn"],
    hostPattern: /(?:^|[.-])(?:vpbank|vp-?bank)[a-z0-9-]*(?:[.-]|$)/,
  },
  {
    brand: "TPBank",
    officialRoots: ["tpb.vn", "tpbank.vn"],
    hostPattern: /(?:^|[.-])(?:tpbank|tp-?bank)[a-z0-9-]*(?:[.-]|$)/,
  },
  {
    brand: "Sacombank",
    officialRoots: ["sacombank.com.vn"],
    hostPattern: /(?:^|[.-])(?:sacombank|sacom-?bank)[a-z0-9-]*(?:[.-]|$)/,
  },
  {
    brand: "HDBank",
    officialRoots: ["hdbank.com.vn"],
    hostPattern: /(?:^|[.-])(?:hdbank|hd-?bank)[a-z0-9-]*(?:[.-]|$)/,
  },
  {
    brand: "Eximbank",
    officialRoots: ["eximbank.com.vn"],
    hostPattern: /(?:^|[.-])(?:eximbank|exim-?bank)[a-z0-9-]*(?:[.-]|$)/,
  },
  {
    brand: "SeABank",
    officialRoots: ["seabank.com.vn"],
    hostPattern: /(?:^|[.-])(?:seabank|sea-?bank)[a-z0-9-]*(?:[.-]|$)/,
  },
  {
    brand: "LPBank",
    officialRoots: ["lpbank.com.vn", "lienvietpostbank.com.vn"],
    hostPattern: /(?:^|[.-])(?:lpbank|lienvietpostbank)[a-z0-9-]*(?:[.-]|$)/,
  },
  {
    brand: "NAPAS",
    officialRoots: ["napas.com.vn"],
    hostPattern:
      /(?:^|[.-])napas-?(?:247|vn|bank|qr|pay|vietqr|verify|tuthien|charity)|(?:^|\.)napas\.com\.vn[.-]|(?:^|\.)napas\.(?:xyz|top|click|tk|ml|cf|gq|com|net)$/,
  },
  {
    brand: "MoMo",
    officialRoots: ["momo.vn"],
    hostPattern:
      /(?:^|[.-])(?:momo-?vn|momovn|vi-?momo|momo-?(?:charity|donate|tuthien|verify|support))(?:[.-]|$)|(?:^|\.)momo\.vn[.-]/,
  },
  {
    brand: "ZaloPay",
    officialRoots: ["zalopay.vn"],
    hostPattern: /(?:^|[.-])(?:zalopay|zalo-?pay)[a-z0-9-]*(?:[.-]|$)/,
  },
]

export interface LinkTargetInfo {
  /** Normalized URL string from `URL.toString()`. */
  url: string
  /** Scheme (`"https:"` or `"http:"`). */
  protocol: "https:" | "http:"
  /** Lowercase hostname without trailing dot. */
  hostname: string
  /** Clean display hostname (lowercase, without trailing dot or leading `www.`). */
  displayHostname: string
  /** Classified platform. */
  platform: LinkPlatform
  /** Vietnamese display label for `platform`. */
  platformLabelVi: string
  /** True when the hostname is a known URL shortener (generic or platform-owned). */
  isShortener: boolean
  /** True when protocol is `https:`. */
  isHttps: boolean
  /** True when protocol is `http:`. */
  isNonHttps: boolean
  /** True when the TLD is in `SUSPICIOUS_LINK_TLDS`. */
  hasSuspiciousTld: boolean
  /** Matched suspicious TLD (without leading dot), or `null`. */
  suspiciousTld: string | null
  /** Impersonated charity/bank/platform brand name when lookalike domain detected, else `null`. */
  lookalikeBrand: string | null
  /** True when `lookalikeBrand !== null`. */
  isLookalikeDomain: boolean
  /** True for platforms that commonly require login for server reads (Facebook, Threads). */
  mayRequireLoginWall: boolean
  /** Extracted Give.vn campaign slug when `platform === "give"` and path is `/chien-dich/<slug>`, else `null`. */
  giveCampaignSlug: string | null
}

function hasControlChars(raw: string): boolean {
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

function matchesDomainOrSubdomain(hostname: string, root: string): boolean {
  return hostname === root || hostname.endsWith(`.${root}`)
}

function stripTrailingDot(hostname: string): string {
  return hostname.endsWith(".") ? hostname.slice(0, -1) : hostname
}

/**
 * Normalizes a hostname for clean UI display: lowercase, strips single trailing
 * dot, and removes a leading `www.` prefix when followed by at least two labels.
 */
export function normalizeDisplayHostname(hostname: string): string {
  const lower = stripTrailingDot(hostname.trim().toLowerCase())
  if (lower.startsWith("www.")) {
    const stripped = lower.slice(4)
    if (stripped.includes(".")) return stripped
  }
  return lower
}

/** Returns the localized Vietnamese display label for a `LinkPlatform`. */
export function formatLinkPlatformLabelVi(platform: LinkPlatform): string {
  return Object.hasOwn(LINK_PLATFORM_LABELS_VI, platform) ? LINK_PLATFORM_LABELS_VI[platform] : "Trang web"
}

/** Returns true if the hostname is a known generic or platform URL shortener. */
export function isKnownUrlShortener(hostname: string): boolean {
  const lower = stripTrailingDot(hostname.trim().toLowerCase())
  if (!lower) return false
  const bare = normalizeDisplayHostname(lower)
  if (GENERIC_URL_SHORTENER_HOSTS.has(lower) || GENERIC_URL_SHORTENER_HOSTS.has(bare)) {
    return true
  }
  if (PLATFORM_URL_SHORTENER_HOSTS.has(lower) || PLATFORM_URL_SHORTENER_HOSTS.has(bare)) {
    return true
  }
  return false
}

function isGenericShortenerHost(hostname: string): boolean {
  const bare = normalizeDisplayHostname(hostname)
  return GENERIC_URL_SHORTENER_HOSTS.has(hostname) || GENERIC_URL_SHORTENER_HOSTS.has(bare)
}

/** Extracts the TLD if it is in `SUSPICIOUS_LINK_TLDS`, otherwise `null`. */
export function detectSuspiciousTld(hostname: string): string | null {
  const lower = stripTrailingDot(hostname.trim().toLowerCase())
  const labels = lower.split(".")
  if (labels.length < 2) return null
  const tld = labels[labels.length - 1]
  return SUSPICIOUS_LINK_TLDS.has(tld) ? tld : null
}

/**
 * Detects whether a hostname looks like a typosquatting/lookalike impersonation
 * of Give.vn, major Vietnamese charity institutions (MTTQ, Hội Chữ thập đỏ), or
 * Vietnamese banks/e-wallets. Never flags official domains, `.gov.vn`, or major
 * social media hosts.
 */
export function detectLookalikeDomainBrand(hostname: string): string | null {
  const lower = stripTrailingDot(hostname.trim().toLowerCase())
  if (!lower || !lower.includes(".")) return null

  if (lower.endsWith(".gov.vn")) return null
  for (const officialRoot of OFFICIAL_PROTECTED_ROOT_DOMAINS) {
    if (matchesDomainOrSubdomain(lower, officialRoot)) return null
  }

  // Never flag major social media platforms themselves as bank/charity lookalikes.
  const platform = classifyPlatformFromHostname(lower)
  if (platform !== "website" && platform !== "shortener") return null

  for (const rule of BRAND_LOOKALIKE_RULES) {
    if (rule.officialRoots.some((root) => matchesDomainOrSubdomain(lower, root))) {
      continue
    }
    if (rule.hostPattern.test(lower)) {
      return rule.brand
    }
  }
  return null
}

/** Classifies a normalized lowercase hostname into a `LinkPlatform`. */
export function classifyPlatformFromHostname(hostname: string): LinkPlatform {
  const lower = stripTrailingDot(hostname.trim().toLowerCase())
  if (!lower) return "website"

  if (matchesDomainOrSubdomain(lower, "give.vn")) return "give"
  if (isGenericShortenerHost(lower)) return "shortener"

  if (
    matchesDomainOrSubdomain(lower, "facebook.com") ||
    matchesDomainOrSubdomain(lower, "fb.com") ||
    matchesDomainOrSubdomain(lower, "fb.watch") ||
    matchesDomainOrSubdomain(lower, "fb.me")
  ) {
    return "facebook"
  }

  if (matchesDomainOrSubdomain(lower, "threads.net") || matchesDomainOrSubdomain(lower, "threads.com")) {
    return "threads"
  }

  if (matchesDomainOrSubdomain(lower, "x.com") || matchesDomainOrSubdomain(lower, "twitter.com")) {
    return "x"
  }

  if (matchesDomainOrSubdomain(lower, "tiktok.com")) {
    return "tiktok"
  }

  if (matchesDomainOrSubdomain(lower, "youtube.com") || matchesDomainOrSubdomain(lower, "youtu.be")) {
    return "youtube"
  }

  if (
    matchesDomainOrSubdomain(lower, "t.me") ||
    matchesDomainOrSubdomain(lower, "telegram.me") ||
    matchesDomainOrSubdomain(lower, "telegram.dog") ||
    matchesDomainOrSubdomain(lower, "telegram.org")
  ) {
    return "telegram"
  }

  if (
    matchesDomainOrSubdomain(lower, "zalo.me") ||
    matchesDomainOrSubdomain(lower, "zaloapp.com") ||
    matchesDomainOrSubdomain(lower, "zalo.vn")
  ) {
    return "zalo"
  }

  return "website"
}

function isValidSyntacticPublicHostname(hostname: string): boolean {
  if (!hostname || hostname.length > MAX_FQDN_CHARS) return false
  if (hostname.startsWith("[") || hostname.includes(":")) return false
  const labels = hostname.split(".")
  if (labels.length < 2) return false
  for (const label of labels) {
    if (!label || label.length > MAX_LABEL_CHARS) return false
    if (!DNS_LABEL_RE.test(label)) return false
  }
  const tld = labels[labels.length - 1]
  return PUBLIC_TLD_RE.test(tld)
}

function hasRawAuthorityAtSign(rawUrl: string): boolean {
  const schemeEnd = rawUrl.indexOf("://")
  if (schemeEnd === -1) return false
  const rest = rawUrl.slice(schemeEnd + 3)
  let authorityEnd = rest.length
  for (const sep of ["/", "?", "#", "\\"]) {
    const idx = rest.indexOf(sep)
    if (idx !== -1 && idx < authorityEnd) authorityEnd = idx
  }
  return rest.slice(0, authorityEnd).includes("@")
}

function extractGiveCampaignSlug(pathname: string): string | null {
  const match = GIVE_CAMPAIGN_SLUG_RE.exec(pathname)
  if (!match) return null
  const slug = match[1].toLowerCase()
  if (slug === "opengraph-image") return null
  return slug
}

/**
 * Classifies any valid `http:` or `https:` URL into a rich `LinkTargetInfo`.
 *
 * Returns `null` for non-`http(s)` schemes, URLs with embedded credentials,
 * control characters, oversized strings (> 2048 chars), or malformed/non-FQDN
 * hosts (such as IP literals or single-label hostnames).
 */
export function classifyLinkTarget(rawUrl: string | null | undefined): LinkTargetInfo | null {
  if (typeof rawUrl !== "string") return null
  if (hasControlChars(rawUrl)) return null
  const trimmed = rawUrl.trim()
  if (!trimmed || trimmed.length > MAX_LINK_URL_CHARS) return null
  if (hasRawAuthorityAtSign(trimmed)) return null

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null
  if (parsed.username !== "" || parsed.password !== "") return null

  const rawHost = parsed.hostname.toLowerCase()
  if (rawHost.endsWith("..")) return null
  const hostname = stripTrailingDot(rawHost)
  if (!isValidSyntacticPublicHostname(hostname)) return null

  const platform = classifyPlatformFromHostname(hostname)
  const displayHostname = normalizeDisplayHostname(hostname)
  const isShortener = isKnownUrlShortener(hostname)
  const isHttps = parsed.protocol === "https:"
  const suspiciousTld = detectSuspiciousTld(hostname)
  const lookalikeBrand = detectLookalikeDomainBrand(hostname)
  const giveCampaignSlug = platform === "give" ? extractGiveCampaignSlug(parsed.pathname) : null

  return {
    url: parsed.toString(),
    protocol: parsed.protocol,
    hostname,
    displayHostname,
    platform,
    platformLabelVi: formatLinkPlatformLabelVi(platform),
    isShortener,
    isHttps,
    isNonHttps: !isHttps,
    hasSuspiciousTld: suspiciousTld !== null,
    suspiciousTld,
    lookalikeBrand,
    isLookalikeDomain: lookalikeBrand !== null,
    mayRequireLoginWall: platform === "facebook" || platform === "threads",
    giveCampaignSlug,
  }
}
