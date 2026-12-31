import { detectTextPiiKinds } from "./pii-guard"

/**
 * Shared, client-safe `GV…` code patterns and strict `*.give.vn` origin
 * sanitizer for shareable text builders (Give v109A, DOS/Give#1482): campaign
 * and donor invite captions, organizer committee pitches, organizer trust badges, and
 * CSR proposals.
 */

export const CANONICAL_GIVE_SHARE_ORIGIN = "https://give.vn"

/** Longest hostname DNS allows, in ASCII characters. */
const MAX_HOSTNAME_LENGTH = 253
const GIVE_SUBDOMAIN_SUFFIX = ".give.vn"
const SUBDOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

/** `GV-DEMO-…` sample codes, including typographic-dash variants such as `GV–DEMO–204`. Lookbehind-free (Safari `< 16.4` safe): group 1 captures the preceding boundary char. */
export const GV_DEMO_CODE_RE =
  /(^|[^\p{L}0-9])(GV[-\u2010-\u2015\u2212]DEMO[-\u2010-\u2015\u2212][A-Z0-9]{2,12})(?![\p{L}0-9])/giu
export const GV_RECEIPT_CODE_RE = /(^|[^\p{L}0-9])(GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,10})(?![\p{L}0-9])/giu

// Non-global copies: `.test()` on a `/g` regex keeps `lastIndex` between calls.
const GV_DEMO_CODE_TEST_RE = new RegExp(GV_DEMO_CODE_RE.source, "iu")
const GV_RECEIPT_CODE_TEST_RE = new RegExp(GV_RECEIPT_CODE_RE.source, "iu")

/** Replaces `GV-DEMO-…` and `GV…` receipt codes while preserving the preceding boundary character. */
export function replaceGvCodes(text: string, replacement: string): string {
  return text
    .replace(
      new RegExp(GV_DEMO_CODE_RE.source, GV_DEMO_CODE_RE.flags),
      (_match, prefix: string) => `${prefix}${replacement}`
    )
    .replace(
      new RegExp(GV_RECEIPT_CODE_RE.source, GV_RECEIPT_CODE_RE.flags),
      (_match, prefix: string) => `${prefix}${replacement}`
    )
}

export function containsGvCode(text: string): boolean {
  return GV_DEMO_CODE_TEST_RE.test(text) || GV_RECEIPT_CODE_TEST_RE.test(text)
}

function isSafeSubdomain(subPart: string): boolean {
  // Punycode labels can render as lookalike characters; Give.vn issues none.
  if (!subPart.split(".").every((label) => SUBDOMAIN_LABEL_RE.test(label) && !label.startsWith("xn--"))) return false
  // Count digits across all labels so a phone or account number cannot be split (`0901.234567.give.vn`).
  if (subPart.replace(/\D/g, "").length >= 8) return false
  if (containsGvCode(subPart)) return false
  return detectTextPiiKinds(`https://${subPart}${GIVE_SUBDOMAIN_SUFFIX}`).length === 0
}

/**
 * Sanitizes an origin strictly to `https://give.vn` (canonicalizing
 * `https://www.give.vn`) or a safe `https://<subdomain>.give.vn`.
 *
 * Falls back to `https://give.vn` for non-HTTPS, credentials, custom ports,
 * localhost, Vercel preview aliases, third-party hosts, malformed values, and
 * subdomains that are punycode, over-long, phone/account-like (8+ digits in
 * total), or embed a `GV…` code.
 */
export function sanitizeGiveShareOrigin(origin?: string | null): string {
  if (typeof origin !== "string") return CANONICAL_GIVE_SHARE_ORIGIN
  const candidate = origin.trim()
  if (!candidate) return CANONICAL_GIVE_SHARE_ORIGIN
  try {
    const parsed = new URL(candidate)
    if (parsed.protocol !== "https:") return CANONICAL_GIVE_SHARE_ORIGIN
    if (parsed.username !== "" || parsed.password !== "" || parsed.port !== "") return CANONICAL_GIVE_SHARE_ORIGIN
    const host = parsed.hostname.toLowerCase()
    if (host === "www.give.vn" || !host.endsWith(GIVE_SUBDOMAIN_SUFFIX) || host.length > MAX_HOSTNAME_LENGTH) {
      return CANONICAL_GIVE_SHARE_ORIGIN
    }
    return isSafeSubdomain(host.slice(0, -GIVE_SUBDOMAIN_SUFFIX.length))
      ? `https://${host}`
      : CANONICAL_GIVE_SHARE_ORIGIN
  } catch {
    return CANONICAL_GIVE_SHARE_ORIGIN
  }
}
