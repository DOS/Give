import "server-only"

import { type LookupAddress } from "node:dns"
import { lookup as nodeDnsLookup } from "node:dns/promises"
import { request as httpRequest } from "node:http"
import { request as httpsRequest } from "node:https"
import { isIP, type LookupFunction } from "node:net"

import {
  classifyLinkTarget,
  classifyPlatformFromHostname,
  detectLookalikeDomainBrand,
  detectSuspiciousTld,
  formatLinkPlatformLabelVi,
  MAX_LINK_URL_CHARS,
  normalizeDisplayHostname,
  type LinkPlatform,
  type LinkTargetInfo,
} from "@/lib/ai-screening/link-target"
import {
  maskBankAccountForDisplay,
  maskPhoneForDisplay,
  VN_BANK_BIN_TO_DOSAFE_CODE,
  type RiskSignal,
} from "@/lib/ai-screening/types"
import { BANKS } from "@/lib/banks"

import { extractVnPhonesFromText } from "./phone-layer"

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const LINK_INSPECTOR_TIMEOUT_MS = 4500
export const LINK_INSPECTOR_MAX_BYTES = 256 * 1024
export const LINK_INSPECTOR_MAX_REDIRECTS = 3
export const LINK_INSPECTOR_MAX_EXTRACTED_CHARS = 4000

const MAX_FQDN_CHARS = 253
const MAX_LABEL_CHARS = 63
const DNS_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const PUBLIC_TLD_RE = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/
const MAX_TAG_ATTR_CHARS = 4096
const MAX_TITLE_CHARS = 300
const MAX_DESCRIPTION_CHARS = 1000
const MAX_META_NAME_CHARS = 300
const MAX_JSON_LD_BLOCKS = 5
const MAX_JSON_LD_BLOCK_BYTES = 64 * 1024
const MAX_EXTRACTED_PHONES = 10
const MAX_EXTRACTED_BANK_ACCOUNTS = 10
const MAX_EXTRACTED_EXTERNAL_URLS = 5
const MAX_EXAMINED_DIGIT_SPANS = 2000
const MAX_SCANNED_URL_TOKENS = 500
const ZERO_WIDTH_OR_SOFT_HYPHEN_RE = /[\u00ad\u200b-\u200f\u2060\ufeff]/g

const RESERVED_INTERNAL_TLDS = new Set([
  "localhost",
  "local",
  "internal",
  "arpa",
  "localdomain",
  "invalid",
  "lan",
  "home",
  "corp",
  "intranet",
  "private",
])

const ALLOWED_CONTENT_TYPES = new Set(["text/html", "application/xhtml+xml", "application/json", "text/plain"])

const REDIRECT_STATUS_CODES = new Set([301, 302, 303, 307, 308])
const NULL_BODY_STATUS_CODES = new Set([204, 205, 304])

const DEFAULT_USER_AGENT = "GiveTrustInspector/1.0 (+https://give.vn/kiem-tra)"

// ---------------------------------------------------------------------------
// Public Types
// ---------------------------------------------------------------------------

export type LinkFetchStatus =
  | "ok"
  | "login_wall"
  | "ssrf_blocked"
  | "invalid_url"
  | "timeout"
  | "body_too_large"
  | "unsupported_content_type"
  | "too_many_redirects"
  | "http_error"
  | "fetch_error"

export type LinkExtractionMethod = "oembed" | "html" | "json" | "text" | "none"

export interface ExtractedPhoneCandidate {
  local: string
  e164: string
  masked: string
}

export interface ExtractedBankHint {
  bankBin: string
  bankCode: string
  bankShortName: string
}

export interface ExtractedBankAccountCandidate {
  accountNumber: string
  accountNumberMasked: string
  bankBin: string | null
  bankCode: string | null
  bankShortName: string | null
}

export interface LinkInspectorEntities {
  phones: ExtractedPhoneCandidate[]
  bankAccounts: ExtractedBankAccountCandidate[]
  bankHints: ExtractedBankHint[]
  externalUrls: string[]
}

export interface LinkInspectionResult {
  inputUrl: string
  finalUrl: string | null
  platform: LinkPlatform
  platformLabelVi: string
  target: LinkTargetInfo | null
  finalTarget: LinkTargetInfo | null
  fetchStatus: LinkFetchStatus
  fetchNoteVi: string
  /** True when an HTML/plain-text response exceeded `maxBytes` and only the bounded prefix was parsed. */
  truncated: boolean
  extractionMethod: LinkExtractionMethod
  httpStatus: number | null
  contentType: string | null
  redirectChain: string[]
  title: string | null
  description: string | null
  siteName: string | null
  authorName: string | null
  authorUrl: string | null
  extractedText: string
  entities: LinkInspectorEntities
  signals: RiskSignal[]
}

export interface DnsLookupEntry {
  address: string
  family?: number
}

export interface ValidatedIpRecord {
  address: string
  family: 4 | 6
}

export type DnsLookupFn = (hostname: string, options: { all: true }) => Promise<readonly DnsLookupEntry[]>

export interface LinkInspectorDeps {
  fetchImpl?: typeof fetch
  dnsLookup?: DnsLookupFn
  timeoutMs?: number
  maxBytes?: number
  maxRedirects?: number
}

export type SsrfValidationResult =
  { ok: true; url: URL; hostname: string } | { ok: false; kind: "invalid_url" | "ssrf_blocked"; reason: string }

// ---------------------------------------------------------------------------
// SSRF Hardening: IP Classification, URL + DNS Validation & Pinned Transport
// ---------------------------------------------------------------------------

/**
 * Length-preserving ASCII-only lowercasing so UTF-16 indices in the lowercased
 * string ALWAYS match the original string (unlike Unicode `.toLowerCase()`
 * where characters like `"İ"` expand from 1 to 2 code units).
 */
function asciiLowerCase(input: string): string {
  return input.replace(/[A-Z]+/g, (chunk) => chunk.toLowerCase())
}

function hasControlChars(raw: string): boolean {
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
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

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split(".")
  if (parts.length !== 4) return null
  const nums: number[] = []
  for (const part of parts) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) return null
    const val = Number(part)
    if (val < 0 || val > 255) return null
    nums.push(val)
  }
  return [nums[0], nums[1], nums[2], nums[3]]
}

/**
 * Returns `true` ONLY for globally routable unicast IPv4 addresses.
 * Rejects 0.0.0.0/8, 10/8, 100.64/10 (CGNAT), 127/8 (loopback), 169.254/16
 * (link-local / cloud IMDS), 172.16/12, 192.0.0/24, 192.0.2/24, 192.88.99/24,
 * 192.168/16, 198.18/15, 198.51.100/24, 203.0.113/24, 224/4 (multicast), and
 * 240/4 (reserved + broadcast).
 */
export function isPublicIpv4(ip: string): boolean {
  const octets = parseIpv4Octets(ip)
  if (!octets) return false
  const [a, b, c] = octets

  if (a === 0) return false // 0.0.0.0/8
  if (a === 10) return false // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return false // 100.64.0.0/10 (CGNAT)
  if (a === 127) return false // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return false // 169.254.0.0/16 (link-local / IMDS)
  if (a === 172 && b >= 16 && b <= 31) return false // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return false // 192.0.0.0/24 (IETF protocol)
  if (a === 192 && b === 0 && c === 2) return false // 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 88 && c === 99) return false // 192.88.99.0/24 (6to4 relay)
  if (a === 192 && b === 168) return false // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return false // 198.18.0.0/15 (benchmarking)
  if (a === 198 && b === 51 && c === 100) return false // 198.51.100.0/24 (TEST-NET-2)
  if (a === 203 && b === 0 && c === 113) return false // 203.0.113.0/24 (TEST-NET-3)
  if (a >= 224) return false // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved/broadcast

  return true
}

function expandIpv6ToHextets(rawIp: string): number[] | null {
  if (rawIp.includes("%") || rawIp.includes("[") || rawIp.includes("]")) return null
  const ip = rawIp.toLowerCase()
  const doubleColonParts = ip.split("::")
  if (doubleColonParts.length > 2) return null

  const parseSegmentList = (segment: string, allowEmbeddedIpv4: boolean): number[] | null => {
    if (!segment) return []
    const tokens = segment.split(":")
    const result: number[] = []
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i]
      if (allowEmbeddedIpv4 && i === tokens.length - 1 && token.includes(".")) {
        const ipv4 = parseIpv4Octets(token)
        if (!ipv4) return null
        result.push((ipv4[0] << 8) | ipv4[1], (ipv4[2] << 8) | ipv4[3])
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(token)) return null
        result.push(Number.parseInt(token, 16))
      }
    }
    return result
  }

  if (doubleColonParts.length === 1) {
    const groups = parseSegmentList(doubleColonParts[0], true)
    return groups && groups.length === 8 ? groups : null
  }

  const left = parseSegmentList(doubleColonParts[0], false)
  const right = parseSegmentList(doubleColonParts[1], true)
  if (!left || !right) return null
  const missing = 8 - (left.length + right.length)
  if (missing < 1) return null
  return [...left, ...new Array<number>(missing).fill(0), ...right]
}

/**
 * Returns `true` ONLY for globally routable IPv6 addresses (fail-closed).
 *
 * Explicitly rejects `::`, `::1`, `fc00::/7` (ULA), `fe80::/10` (link-local),
 * `fec0::/10`, `ff00::/8` (multicast), `::/96` (IPv4-compatible), `64:ff9b::/96`
 * & `64:ff9b:1::/48` (NAT64), `100::/64`, `2001::/32` (Teredo), `2001:db8::/32`,
 * `2002::/16` (6to4), and checks embedded IPv4 on `::ffff:0:0/96` (both dotted
 * `::ffff:127.0.0.1` and hex `::ffff:7f00:1`).
 */
export function isPublicIpv6(ip: string): boolean {
  const g = expandIpv6ToHextets(ip)
  if (!g) return false

  // IPv4-mapped IPv6 `::ffff:0:0/96`: inspect the embedded IPv4 address.
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff) {
    const embeddedIpv4 = `${(g[6] >> 8) & 0xff}.${g[6] & 0xff}.${(g[7] >> 8) & 0xff}.${g[7] & 0xff}`
    return isPublicIpv4(embeddedIpv4)
  }

  // Strictly allow only global unicast `2000::/3`, excluding special/tunnel/doc blocks.
  if (g[0] < 0x2000 || g[0] > 0x3fff) return false
  if (g[0] === 0x2002) return false // 6to4 (can embed private IPv4)
  if (g[0] === 0x2001) {
    if (g[1] === 0x0000) return false // Teredo (2001::/32)
    if (g[1] === 0x0db8) return false // Documentation (2001:db8::/32)
    if (g[1] >= 0x0010 && g[1] <= 0x002f) return false // ORCHID / ORCHIDv2
    if (g[1] === 0x0002 && g[2] === 0x0000) return false // Benchmarking (2001:2::/48)
  }

  return true
}

/** Fail-closed public IP address validator for both IPv4 and IPv6 strings. */
export function isPublicIpAddress(rawIp: string): boolean {
  const trimmed = rawIp.trim()
  if (!trimmed) return false
  if (trimmed.includes(":")) return isPublicIpv6(trimmed)
  return isPublicIpv4(trimmed)
}

/**
 * Validates a URL syntactically against SSRF rules BEFORE any DNS or network call:
 * - Only `http:` / `https:`
 * - Zero credentials (`username`, `password`, or raw `@` in authority)
 * - Default port only (omitted, `80` for `http:`, `443` for `https:`)
 * - Rejects IP literals (IPv4, IPv6, hex/octal/decimal integer hosts)
 * - Rejects single-label hosts and internal/reserved TLDs (`.localhost`, `.local`, `.internal`, `.arpa`, etc.)
 * - Normalizes any trailing DNS root dot out of `url.hostname` so DNS, Host, and TLS SNI match identically.
 */
export function validateUrlSyntaxForSsrf(rawUrl: string): SsrfValidationResult {
  if (typeof rawUrl !== "string") {
    return { ok: false, kind: "invalid_url", reason: "empty_or_non_string" }
  }
  if (hasControlChars(rawUrl)) {
    return { ok: false, kind: "ssrf_blocked", reason: "control_chars" }
  }
  const trimmed = rawUrl.trim()
  if (!trimmed || trimmed.length > MAX_LINK_URL_CHARS) {
    return { ok: false, kind: "invalid_url", reason: "empty_or_too_long" }
  }
  if (hasRawAuthorityAtSign(trimmed)) {
    return { ok: false, kind: "ssrf_blocked", reason: "credentials_not_allowed" }
  }

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, kind: "invalid_url", reason: "malformed_url" }
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, kind: "ssrf_blocked", reason: "disallowed_scheme" }
  }

  if (parsed.username !== "" || parsed.password !== "") {
    return { ok: false, kind: "ssrf_blocked", reason: "credentials_not_allowed" }
  }

  // WHATWG URL normalizes default ports (:80 for http:, :443 for https:) to "".
  // Any non-empty `parsed.port` is a non-default port (including https://host:80 or http://host:443).
  if (parsed.port !== "") {
    return { ok: false, kind: "ssrf_blocked", reason: "non_default_port" }
  }

  const rawHost = parsed.hostname.toLowerCase()
  if (!rawHost || rawHost.endsWith("..")) {
    return { ok: false, kind: "ssrf_blocked", reason: "invalid_hostname" }
  }

  // Reject bracketed IPv6 or colon-containing hosts immediately.
  if (rawHost.startsWith("[") || rawHost.includes(":")) {
    return { ok: false, kind: "ssrf_blocked", reason: "ip_literal_not_allowed" }
  }

  const hostname = rawHost.endsWith(".") ? rawHost.slice(0, -1) : rawHost
  if (!hostname || hostname.length > MAX_FQDN_CHARS) {
    return { ok: false, kind: "ssrf_blocked", reason: "invalid_hostname" }
  }

  // Reject IPv4 / IPv6 literals (WHATWG URL already canonicalizes hex/octal/decimal integer IPs to dotted IPv4).
  if (isIP(hostname) !== 0) {
    return { ok: false, kind: "ssrf_blocked", reason: "ip_literal_not_allowed" }
  }

  const labels = hostname.split(".")
  if (labels.length < 2) {
    return { ok: false, kind: "ssrf_blocked", reason: "single_label_host_not_allowed" }
  }

  for (const label of labels) {
    if (!label || label.length > MAX_LABEL_CHARS || !DNS_LABEL_RE.test(label)) {
      return { ok: false, kind: "ssrf_blocked", reason: "invalid_hostname_label" }
    }
  }

  const tld = labels[labels.length - 1]
  // Reject non-alphabetic/non-punycode TLDs (blocks all numeric/hex/octal IP encodings too).
  if (!PUBLIC_TLD_RE.test(tld)) {
    return { ok: false, kind: "ssrf_blocked", reason: "ip_or_invalid_tld" }
  }

  if (RESERVED_INTERNAL_TLDS.has(tld) || hostname === "localhost") {
    return { ok: false, kind: "ssrf_blocked", reason: "internal_hostname" }
  }

  // Normalize trailing dot out of the URL itself so DNS lookup, Host header,
  // and TLS SNI always operate on the exact same hostname.
  if (parsed.hostname !== hostname) {
    parsed.hostname = hostname
  }

  return { ok: true, url: parsed, hostname }
}

async function resolveAndValidatePublicHost(
  hostname: string,
  dnsLookup: DnsLookupFn,
  timeoutMs: number
): Promise<
  | { ok: true; addresses: ValidatedIpRecord[] }
  | { ok: false; kind: "ssrf_blocked" | "timeout" | "fetch_error"; reason: string }
> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const lookupPromise = dnsLookup(hostname, { all: true })
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () => reject(new DOMException("DNS lookup timed out", "TimeoutError")),
        Math.max(100, timeoutMs)
      )
    })
    const records = await Promise.race([lookupPromise, timeoutPromise])
    if (!Array.isArray(records) || records.length === 0) {
      return { ok: false, kind: "fetch_error", reason: "dns_empty" }
    }
    const validated: ValidatedIpRecord[] = []
    for (const record of records) {
      if (!record || typeof record.address !== "string") {
        return { ok: false, kind: "ssrf_blocked", reason: "non_public_ip_resolved" }
      }
      const trimmedIp = record.address.trim()
      if (!isPublicIpAddress(trimmedIp)) {
        return { ok: false, kind: "ssrf_blocked", reason: "non_public_ip_resolved" }
      }
      const family: 4 | 6 = trimmedIp.includes(":") ? 6 : 4
      validated.push({ address: trimmedIp, family })
    }
    return { ok: true, addresses: validated }
  } catch (error) {
    if (isTimeoutOrAbortError(error)) {
      return { ok: false, kind: "timeout", reason: "dns_timeout" }
    }
    return { ok: false, kind: "fetch_error", reason: "dns_lookup_failed" }
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/**
 * Builds a Node `net.LookupFunction` pinned strictly to the pre-validated
 * public IP addresses returned by `resolveAndValidatePublicHost()`.
 *
 * Prevents DNS-rebinding / TOCTOU SSRF bypasses: the TCP socket connects ONLY
 * to already-validated public IPs (re-checked at connect time) and NEVER issues
 * a second unvalidated DNS lookup while preserving the original `Host` header
 * and TLS `servername` (SNI).
 */
export function createPinnedDnsLookup(
  expectedHostname: string,
  validatedAddresses: readonly ValidatedIpRecord[]
): LookupFunction {
  const normalizedExpected = expectedHostname.trim().toLowerCase().replace(/\.$/, "")

  const safeEntries: LookupAddress[] = []
  for (const entry of validatedAddresses) {
    const ip = entry.address.trim()
    if (isPublicIpAddress(ip)) {
      safeEntries.push({ address: ip, family: ip.includes(":") ? 6 : 4 })
    }
  }

  return ((hostname: string, options: unknown, callback: unknown) => {
    const cb = (typeof options === "function" ? options : callback) as (
      err: NodeJS.ErrnoException | null,
      address: string | LookupAddress[],
      family?: number
    ) => void
    const opts = typeof options === "object" && options !== null ? (options as { all?: boolean; family?: number }) : {}

    const requested = hostname.trim().toLowerCase().replace(/\.$/, "")
    if (requested !== normalizedExpected) {
      const err = new Error(`SSRF_BLOCKED: unexpected lookup host`) as NodeJS.ErrnoException
      err.code = "ERR_SSRF_BLOCKED"
      cb(err, "")
      return
    }

    if (safeEntries.length === 0) {
      const err = new Error("SSRF_BLOCKED: no validated public IP available") as NodeJS.ErrnoException
      err.code = "ERR_SSRF_BLOCKED"
      cb(err, "")
      return
    }

    const filtered =
      opts.family === 4 || opts.family === 6 ? safeEntries.filter((entry) => entry.family === opts.family) : safeEntries

    if (filtered.length === 0) {
      const err = new Error("SSRF_BLOCKED: no matching validated address family") as NodeJS.ErrnoException
      err.code = "ERR_SSRF_BLOCKED"
      cb(err, "")
      return
    }

    if (opts.all) {
      cb(
        null,
        filtered.map((entry) => ({ address: entry.address, family: entry.family }))
      )
      return
    }

    const chosen = filtered[0]
    cb(null, chosen.address, chosen.family)
  }) as LookupFunction
}

class HttpStatusOutOfRangeError extends Error {
  readonly statusCode: number
  constructor(statusCode: number) {
    super(`HTTP status out of Fetch Response range: ${statusCode}`)
    this.name = "HttpStatusOutOfRangeError"
    this.statusCode = statusCode
  }
}

class UnsupportedContentEncodingError extends Error {
  constructor(encoding: string) {
    super(`Unsupported Content-Encoding on identity transport: ${encoding}`)
    this.name = "UnsupportedContentEncodingError"
  }
}

function normalizeRawNodeLocationHeader(latin1Value: string): string {
  if (!/[^\x00-\x7f]/.test(latin1Value)) return latin1Value
  const utf8 = Buffer.from(latin1Value, "latin1").toString("utf8")
  // Percent-encode only non-ASCII UTF-8 code points (`u` flag preserves astral
  // surrogate pairs such as emoji so `encodeURIComponent` never throws URIError).
  return utf8.replace(/[^\x20-\x7e]/gu, (ch) => encodeURIComponent(ch))
}

/**
 * Safely converts a Node `IncomingMessage` response into a Fetch `Response`,
 * guarding against out-of-range HTTP status codes (e.g. LinkedIn `999`, which
 * causes `new Response(..., { status: 999 })` to throw `RangeError`) and
 * non-`identity` `Content-Encoding` on the un-decompressed Node transport.
 */
export function buildResponseFromNodeIncoming(
  res: {
    statusCode?: number
    headers: Record<string, string | string[] | undefined>
    pause: () => void
    resume: () => void
    destroy: () => void
    on: (event: string, listener: (...args: unknown[]) => void) => void
    once: (event: string, listener: (...args: unknown[]) => void) => void
  },
  destroyRequest: () => void
): Response {
  const status = res.statusCode ?? 502
  if (status < 200 || status > 599) {
    res.destroy()
    destroyRequest()
    throw new HttpStatusOutOfRangeError(status)
  }

  const headers = new Headers()
  for (const [key, value] of Object.entries(res.headers)) {
    if (value === undefined) continue
    const isLocation = key.toLowerCase() === "location"
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, isLocation ? normalizeRawNodeLocationHeader(item) : item)
    } else {
      headers.set(key, isLocation ? normalizeRawNodeLocationHeader(value) : value)
    }
  }

  if (NULL_BODY_STATUS_CODES.has(status) || REDIRECT_STATUS_CODES.has(status)) {
    res.destroy()
    return new Response(null, { status, headers })
  }

  const rawEncoding = headers.get("content-encoding")?.trim().toLowerCase()
  if (rawEncoding && rawEncoding !== "identity") {
    res.destroy()
    destroyRequest()
    throw new UnsupportedContentEncodingError(rawEncoding)
  }

  res.pause()
  const stream = new ReadableStream<Uint8Array>(
    {
      start(controller) {
        res.on("data", (chunk: unknown) => {
          const bytes =
            chunk instanceof Uint8Array
              ? chunk
              : Buffer.isBuffer(chunk)
                ? new Uint8Array(chunk)
                : new Uint8Array(Buffer.from(String(chunk)))
          try {
            controller.enqueue(bytes)
            res.pause()
          } catch {
            res.destroy()
          }
        })
        res.once("end", () => {
          try {
            controller.close()
          } catch {
            // Already closed or cancelled.
          }
        })
        res.once("error", (err: unknown) => {
          try {
            controller.error(err)
          } catch {
            // Already errored or cancelled.
          }
        })
      },
      pull() {
        res.resume()
      },
      cancel() {
        res.destroy()
        destroyRequest()
      },
    },
    { highWaterMark: 0 }
  )

  return new Response(stream, { status, headers })
}

/**
 * Default runtime HTTP/HTTPS fetcher that pins the TCP connection to the
 * pre-validated public IP addresses (zero second DNS resolution, zero socket
 * reuse across requests, `Host` and TLS SNI `servername` preserved,
 * `Accept-Encoding: identity` to block gzip-bomb amplification, zero cookies).
 */
export function pinnedNodeFetch(
  url: URL,
  validatedHostname: string,
  validatedAddresses: readonly ValidatedIpRecord[],
  acceptHeader: string,
  signal: AbortSignal,
  requestFnOverride?: typeof httpRequest
): Promise<Response> {
  return new Promise<Response>((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason ?? new DOMException("The operation timed out.", "TimeoutError"))
      return
    }

    const isHttps = url.protocol === "https:"
    const lookup = createPinnedDnsLookup(validatedHostname, validatedAddresses)
    const requestFn = requestFnOverride ?? (isHttps ? httpsRequest : httpRequest)
    const path = `${url.pathname || "/"}${url.search}`

    const req = requestFn({
      protocol: url.protocol,
      hostname: validatedHostname,
      port: isHttps ? 443 : 80,
      path,
      method: "GET",
      agent: false,
      lookup,
      ...(isHttps ? { servername: validatedHostname } : {}),
      signal,
      headers: {
        Host: validatedHostname,
        Accept: acceptHeader,
        "Accept-Encoding": "identity",
        "User-Agent": DEFAULT_USER_AGENT,
      },
    })

    let settled = false
    const settle = (fn: () => void) => {
      if (settled) return
      settled = true
      signal.removeEventListener("abort", onAbort)
      fn()
    }

    const onAbort = () => {
      req.destroy()
      settle(() => reject(signal.reason ?? new DOMException("The operation timed out.", "TimeoutError")))
    }
    signal.addEventListener("abort", onAbort, { once: true })

    req.once("error", (error) => {
      settle(() => reject(error))
    })

    // Guard against `HTTP/1.1 101 Switching Protocols`: without an `upgrade`
    // listener, Node destroys the request without emitting `response` or `error`,
    // which would otherwise leave the Promise unsettled until process kill.
    req.once("upgrade", (_res, socket) => {
      socket.destroy()
      req.destroy()
      settle(() => reject(new HttpStatusOutOfRangeError(101)))
    })

    req.once("close", () => {
      settle(() => reject(new Error("HTTP request closed before receiving a response")))
    })

    req.once("response", (res) => {
      if (settled) {
        res.destroy()
        return
      }
      try {
        const response = buildResponseFromNodeIncoming(res, () => req.destroy())
        settle(() => resolve(response))
      } catch (error) {
        res.destroy()
        req.destroy()
        settle(() => reject(error))
      }
    })

    req.end()
  })
}

function isTimeoutOrAbortError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false
  const name = (error as { name?: unknown }).name
  const code = (error as { code?: unknown }).code
  return name === "TimeoutError" || name === "AbortError" || code === "ABORT_ERR"
}

function isSsrfBlockedError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false
  return (error as { code?: unknown }).code === "ERR_SSRF_BLOCKED"
}

// ---------------------------------------------------------------------------
// Bounded Streaming Body Reader & Content-Type Helper
// ---------------------------------------------------------------------------

function normalizeContentType(headerValue: string | null): string | null {
  if (!headerValue) return null
  const semi = headerValue.indexOf(";")
  const essence = (semi === -1 ? headerValue : headerValue.slice(0, semi)).trim().toLowerCase()
  return essence || null
}

async function cancelResponseBodySafely(response: Response): Promise<void> {
  if (!response.body) return
  try {
    await response.body.cancel()
  } catch {
    // Ignore cancellation errors on already-closed streams.
  }
}

/**
 * Trims any incomplete trailing multi-byte UTF-8 sequence from a byte buffer
 * sliced at an arbitrary byte boundary so UTF-8 decoding never produces `\uFFFD`.
 */
export function trimIncompleteTrailingUtf8(buf: Buffer): Buffer {
  const len = buf.length
  if (len === 0) return buf

  // Fast path: trailing ASCII byte (`0xxxxxxx`) is always a complete code point.
  if ((buf[len - 1]! & 0x80) === 0) return buf

  // Walk backward across at most 3 UTF-8 continuation bytes (`10xxxxxx`) to locate the lead byte.
  let leadIdx = len - 1
  const minIdx = Math.max(0, len - 4)
  while (leadIdx > minIdx && (buf[leadIdx]! & 0xc0) === 0x80) {
    leadIdx -= 1
  }

  const lead = buf[leadIdx]!
  let expectedLen = 0
  if ((lead & 0xe0) === 0xc0) expectedLen = 2
  else if ((lead & 0xf0) === 0xe0) expectedLen = 3
  else if ((lead & 0xf8) === 0xf0) expectedLen = 4

  if (expectedLen > 0 && len - leadIdx < expectedLen) {
    return buf.subarray(0, leadIdx)
  }
  return buf
}

function isHorizontalWhitespaceCode(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x00a0 || code === 0x202f || code === 0x2007
}

function isDigitGroupSeparatorCode(code: number): boolean {
  return code === 0x2e /* '.' */ || code === 0x2d /* '-' */ || code === 0x2013 /* '–' */ || code === 0x2014 /* '—' */
}

function isZeroWidthOrSoftHyphenCode(code: number): boolean {
  return code === 0x00ad || (code >= 0x200b && code <= 0x200f) || code === 0x2060 || code === 0xfeff
}

const TRUNCATION_TRANSPARENT_NAMED_ENTITIES = new Set(["nbsp", "ndash", "mdash", "shy", "zwj", "zwnj", "lrm", "rlm"])

const TRUNCATION_TRANSPARENT_INLINE_TAGS = new Set([
  "span",
  "/span",
  "b",
  "/b",
  "strong",
  "/strong",
  "i",
  "/i",
  "em",
  "/em",
  "u",
  "/u",
  "font",
  "/font",
  "a",
  "/a",
  "small",
  "/small",
  "mark",
  "/mark",
  "s",
  "/s",
  "sub",
  "/sub",
  "sup",
  "/sup",
  "wbr",
  "/wbr",
  "code",
  "/code",
  "label",
  "/label",
  "bdi",
  "/bdi",
  "bdo",
  "/bdo",
  "abbr",
  "/abbr",
  "cite",
  "/cite",
  "data",
  "/data",
  "del",
  "/del",
  "ins",
  "/ins",
  "kbd",
  "/kbd",
  "q",
  "/q",
  "samp",
  "/samp",
  "time",
  "/time",
  "var",
  "/var",
  "tt",
  "/tt",
  "strike",
  "/strike",
  "big",
  "/big",
])

function matchTrailingTransparentHtmlEntityStart(text: string, cursor: number): number {
  if (cursor < 4 || text.charCodeAt(cursor - 1) !== 0x3b /* ';' */) return -1
  const searchStart = Math.max(0, cursor - 12)
  const ampIdx = text.lastIndexOf("&", cursor - 2)
  if (ampIdx < searchStart) return -1
  const body = text.slice(ampIdx + 1, cursor - 1)
  if (!body) return -1
  if (body.charCodeAt(0) === 0x23 /* '#' */) {
    const isHex = body.charCodeAt(1) === 0x78 || body.charCodeAt(1) === 0x58
    const numStr = isHex ? body.slice(2) : body.slice(1)
    if (!numStr || !(isHex ? /^[0-9a-fA-F]{1,6}$/ : /^[0-9]{1,7}$/).test(numStr)) return -1
    const code = Number.parseInt(numStr, isHex ? 16 : 10)
    if (isHorizontalWhitespaceCode(code) || isDigitGroupSeparatorCode(code) || isZeroWidthOrSoftHyphenCode(code)) {
      return ampIdx
    }
    return -1
  }
  return TRUNCATION_TRANSPARENT_NAMED_ENTITIES.has(asciiLowerCase(body)) ? ampIdx : -1
}

/**
 * Cleans the cut boundary of a truncated HTML or plain-text prefix in linear O(n) time:
 * 1. For HTML, strips any incomplete trailing tag or comment (`<...` without a closing `>`,
 *    including tags whose quoted attributes contain `>`).
 * 2. Trims any partial trailing token/word/entity back to the last whitespace (or `>` for HTML).
 * 3. Strips any boundary-adjacent trailing digit run (crossing same-line whitespace, digit-group
 *    separators, zero-width/soft-hyphen chars, transparent separator HTML entities, HTML comments,
 *    and inline non-line-break tags — never newlines or block tags) so a number split across the
 *    byte cap cannot fabricate a false phone number or bank account.
 */
export function sanitizeTruncatedBoundary(text: string, isHtml: boolean): string {
  let end = text.length
  if (end === 0) return ""

  // 1. Strip any incomplete trailing HTML tag or comment (respecting quoted `>` in attributes).
  if (isHtml) {
    const lastLt = text.lastIndexOf("<", end - 1)
    if (lastLt !== -1 && (lastLt === end - 1 || isHtmlTagStartChar(text.charCodeAt(lastLt + 1)))) {
      if (text.startsWith("<!--", lastLt)) {
        const isClosedShortComment =
          (text.startsWith("<!-->", lastLt) && lastLt + 5 <= end) ||
          (text.startsWith("<!--->", lastLt) && lastLt + 6 <= end)
        if (
          !isClosedShortComment &&
          !text.endsWith("-->", end) &&
          !text.endsWith("--!>", end) &&
          findCommentEnd(text, lastLt) >= end
        ) {
          end = lastLt
        }
      } else if (lastLt === end - 1 || findTagEnd(text, lastLt + 1) === -1) {
        end = lastLt
      }
    }
  }

  // 2. Trim any partial trailing token back to the last whitespace (or `>` for HTML).
  while (end > 0) {
    const code = text.charCodeAt(end - 1)
    if (code <= 0x20 || isHorizontalWhitespaceCode(code)) break
    if (isHtml && code === 0x3e /* '>' */) break
    end -= 1
  }

  // 3. Strip any trailing digit run directly touching the cut boundary (crossing only
  //    same-line whitespace, digit-group separators, zero-width/soft-hyphen chars,
  //    transparent HTML entities, HTML comments, and inline tags — never newlines or block tags).
  while (end > 0) {
    let cursor = end
    while (cursor > 0) {
      const code = text.charCodeAt(cursor - 1)
      if (isHorizontalWhitespaceCode(code) || isDigitGroupSeparatorCode(code) || isZeroWidthOrSoftHyphenCode(code)) {
        cursor -= 1
        continue
      }
      if (isHtml && code === 0x3b /* ';' */) {
        const entityStart = matchTrailingTransparentHtmlEntityStart(text, cursor)
        if (entityStart !== -1) {
          cursor = entityStart
          continue
        }
      }
      if (isHtml && code === 0x3e /* '>' */) {
        if (
          (cursor >= 7 && (text.endsWith("-->", cursor) || text.endsWith("--!>", cursor))) ||
          (cursor >= 5 && (text.endsWith("<!-->", cursor) || text.endsWith("<!--->", cursor)))
        ) {
          const commentSearchFrom = text.endsWith("<!-->", cursor)
            ? cursor - 5
            : text.endsWith("<!--->", cursor)
              ? cursor - 6
              : cursor - 4
          const commentOpen = text.lastIndexOf("<!--", commentSearchFrom)
          if (commentOpen !== -1) {
            cursor = commentOpen
            continue
          }
        }
        const lt = text.lastIndexOf("<", cursor - 1)
        if (lt === -1) break
        const tagPrefix = asciiLowerCase(text.slice(lt + 1, Math.min(cursor - 1, lt + 33)))
        const tagName = extractTagNameToken(tagPrefix, 0, tagPrefix.length)
        if (TRUNCATION_TRANSPARENT_INLINE_TAGS.has(tagName)) {
          cursor = lt
          continue
        }
      }
      break
    }

    if (cursor > 0 && isAsciiDigit(text.charCodeAt(cursor - 1))) {
      while (cursor > 0 && isAsciiDigit(text.charCodeAt(cursor - 1))) {
        cursor -= 1
      }
      end = cursor
      continue
    }
    break
  }

  return text.slice(0, end)
}

async function readBoundedResponseText(
  response: Response,
  maxBytes: number,
  deadlineMs: number,
  options: { allowTruncate?: boolean } = {}
): Promise<
  { ok: true; text: string; truncated: boolean } | { ok: false; kind: "body_too_large" | "timeout" | "fetch_error" }
> {
  const allowTruncate = options.allowTruncate === true
  const remainingMs = deadlineMs - Date.now()
  if (remainingMs <= 0) {
    await cancelResponseBodySafely(response)
    return { ok: false, kind: "timeout" }
  }

  if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
    await cancelResponseBodySafely(response)
    return { ok: false, kind: "body_too_large" }
  }

  let declaredContentLength: number | null = null
  const contentLengthRaw = response.headers.get("content-length")
  if (contentLengthRaw !== null) {
    const declared = Number(contentLengthRaw.trim())
    if (Number.isFinite(declared) && declared >= 0) {
      declaredContentLength = declared
    }
  }
  if (!allowTruncate && declaredContentLength !== null && declaredContentLength > maxBytes) {
    await cancelResponseBodySafely(response)
    return { ok: false, kind: "body_too_large" }
  }

  if (!response.body) {
    return { ok: true, text: "", truncated: false }
  }

  const signal = AbortSignal.timeout(remainingMs)
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  let completed = false
  let exceeded = false
  let truncated = false
  let aborted = false
  let cancelPromise: Promise<void> | null = null

  const onAbort = () => {
    aborted = true
    cancelPromise ??= reader.cancel(signal.reason).catch(() => {})
  }
  if (signal.aborted) {
    onAbort()
  } else {
    signal.addEventListener("abort", onAbort, { once: true })
  }

  try {
    if (aborted) {
      return { ok: false, kind: "timeout" }
    }
    while (true) {
      const { value, done } = await reader.read()
      if (aborted) {
        return { ok: false, kind: "timeout" }
      }
      if (done) {
        completed = true
        break
      }
      if (!value || value.byteLength === 0) continue
      if (total + value.byteLength > maxBytes) {
        if (allowTruncate) {
          const remaining = maxBytes - total
          if (remaining > 0) {
            chunks.push(value.subarray(0, remaining))
            total += remaining
          }
          truncated = true
        } else {
          exceeded = true
        }
        cancelPromise ??= reader.cancel().catch(() => {})
        await cancelPromise
        break
      }
      chunks.push(value)
      total += value.byteLength
      if (allowTruncate && declaredContentLength !== null && declaredContentLength > maxBytes && total === maxBytes) {
        truncated = true
        cancelPromise ??= reader.cancel().catch(() => {})
        await cancelPromise
        break
      }
    }
  } catch (error) {
    if (aborted || isTimeoutOrAbortError(error) || Date.now() >= deadlineMs) {
      return { ok: false, kind: "timeout" }
    }
    return { ok: false, kind: "fetch_error" }
  } finally {
    signal.removeEventListener("abort", onAbort)
    if (!completed) {
      cancelPromise ??= reader.cancel().catch(() => {})
      await cancelPromise
    }
    reader.releaseLock()
  }

  if (exceeded) {
    return { ok: false, kind: "body_too_large" }
  }
  if (total === 0) {
    return { ok: true, text: "", truncated }
  }
  const combined = Buffer.concat(chunks, total)
  const safeBuffer = truncated ? trimIncompleteTrailingUtf8(combined) : combined
  return { ok: true, text: safeBuffer.toString("utf8"), truncated }
}

// ---------------------------------------------------------------------------
// Strictly Linear-Time O(n) HTML / OpenGraph / JSON-LD / Visible Text Parser
// ---------------------------------------------------------------------------

const NAMED_HTML_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  copy: "©",
  shy: "\u00ad",
  zwj: "\u200d",
  zwnj: "\u200c",
  lrm: "\u200e",
  rlm: "\u200f",
}

const INLINE_BOUNDARY_TAG_NAMES = new Set([
  "span",
  "/span",
  "b",
  "/b",
  "strong",
  "/strong",
  "i",
  "/i",
  "em",
  "/em",
  "u",
  "/u",
  "font",
  "/font",
  "a",
  "/a",
  "small",
  "/small",
  "mark",
  "/mark",
  "s",
  "/s",
  "sub",
  "/sub",
  "sup",
  "/sup",
])

function countLeadingAsciiDigits(str: string): number {
  let count = 0
  const limit = Math.min(str.length, 20)
  while (count < limit && isAsciiDigit(str.charCodeAt(count))) {
    count += 1
  }
  return count
}

function updateTrailingAsciiDigits(prevTrailing: number, slice: string): number {
  let count = 0
  let i = slice.length - 1
  while (i >= 0 && count < 20 && isAsciiDigit(slice.charCodeAt(i))) {
    count += 1
    i -= 1
  }
  if (i < 0) {
    return Math.min(20, prevTrailing + count)
  }
  return count
}

/**
 * Joins text across an inline formatting tag boundary (`<span>`, `<b>`, etc.)
 * when both sides are digits and NOT both full 9+ digit numbers, as long as
 * the combined length stays within the 19-digit account maximum (e.g.
 * `<b>190312345</b><b>67890</b>` -> `19031234567890`), while inserting a space
 * between labels and numbers (`<strong>STK</strong><span>0123456789</span>`)
 * or between two full numbers (`<span>0123456789</span><span>0912345678</span>`).
 */
function shouldJoinAcrossInlineTag(prevTrailingDigits: number, nextLeadingDigits: number): boolean {
  if (prevTrailingDigits <= 0 || nextLeadingDigits <= 0) return false
  if (prevTrailingDigits >= 9 && nextLeadingDigits >= 9) return false
  return prevTrailingDigits + nextLeadingDigits <= 19
}

const LINE_BREAK_TAG_NAMES = new Set([
  "br",
  "hr",
  "/p",
  "/div",
  "/li",
  "/h1",
  "/h2",
  "/h3",
  "/h4",
  "/h5",
  "/h6",
  "/tr",
  "/td",
  "/th",
  "/section",
  "/article",
  "/blockquote",
  "/header",
  "/footer",
  "/aside",
])

function decodeHtmlEntities(input: string): string {
  return input.replace(/&(?:#x([0-9a-fA-F]{1,6})|#([0-9]{1,7})|([a-zA-Z]{2,12}));/g, (full, hex, dec, named) => {
    if (hex) {
      const code = Number.parseInt(hex, 16)
      if (Number.isFinite(code) && code >= 0x20 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)) {
        return String.fromCodePoint(code)
      }
      return full
    }
    if (dec) {
      const code = Number.parseInt(dec, 10)
      if (Number.isFinite(code) && code >= 0x20 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)) {
        return String.fromCodePoint(code)
      }
      return full
    }
    if (named) {
      const lower = named.toLowerCase()
      if (Object.hasOwn(NAMED_HTML_ENTITIES, lower)) {
        return NAMED_HTML_ENTITIES[lower]
      }
    }
    return full
  })
}

function normalizeExtractedWhitespace(text: string): string {
  return text
    .replace(ZERO_WIDTH_OR_SOFT_HYPHEN_RE, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00a0\u202f\u2007]/g, " ")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

function capText(text: string, maxChars: number): string {
  const clean = normalizeExtractedWhitespace(text)
  if (clean.length <= maxChars) return clean
  return clean.slice(0, maxChars).trimEnd()
}

function isHtmlTagStartChar(code: number): boolean {
  return (
    (code >= 0x41 && code <= 0x5a) || // A-Z
    (code >= 0x61 && code <= 0x7a) || // a-z
    code === 0x2f || // /
    code === 0x21 || // !
    code === 0x3f // ?
  )
}

/**
 * Finds the closing `>` of an HTML tag starting at `start` (just after `<`),
 * respecting quoted attribute values ONLY when quotes open immediately after
 * `=` (so stray quotes like `<br '>` never hide subsequent visible text).
 */
function findTagEnd(html: string, start: number): number {
  const limit = Math.min(html.length, start + MAX_TAG_ATTR_CHARS + 64)
  let quote = 0
  let afterEquals = false
  for (let i = start; i < limit; i += 1) {
    const code = html.charCodeAt(i)
    if (quote !== 0) {
      if (code === quote) quote = 0
      continue
    }
    if (code === 0x3e /* '>' */) {
      return i
    }
    if (code === 0x3d /* '=' */) {
      afterEquals = true
      continue
    }
    if (afterEquals) {
      if (code <= 0x20) continue
      if (code === 0x22 /* '"' */ || code === 0x27 /* "'" */) {
        quote = code
      }
      afterEquals = false
    }
  }
  return html.indexOf(">", limit)
}

function isAttrNameChar(code: number): boolean {
  return (
    (code >= 0x41 && code <= 0x5a) || // A-Z
    (code >= 0x61 && code <= 0x7a) || // a-z
    (code >= 0x30 && code <= 0x39) || // 0-9
    code === 0x5f || // _
    code === 0x2d || // -
    code === 0x2e || // .
    code === 0x3a // :
  )
}

/**
 * Strictly linear-time O(n) HTML tag attribute parser capped at `MAX_TAG_ATTR_CHARS`
 * so crafted `<meta aaaa...>` payloads cannot cause quadratic regex backtracking.
 */
function parseTagAttributes(tagInner: string): Map<string, string> {
  const attrs = new Map<string, string>()
  const bounded = tagInner.length > MAX_TAG_ATTR_CHARS ? tagInner.slice(0, MAX_TAG_ATTR_CHARS) : tagInner
  const len = bounded.length
  let i = 0

  while (i < len) {
    // Skip whitespace and stray slashes.
    while (i < len && (bounded.charCodeAt(i) <= 0x20 || bounded.charCodeAt(i) === 0x2f)) {
      i += 1
    }
    if (i >= len) break

    const nameStart = i
    while (i < len && isAttrNameChar(bounded.charCodeAt(i))) {
      i += 1
    }
    if (i === nameStart) {
      i += 1
      continue
    }
    const key = asciiLowerCase(bounded.slice(nameStart, i))

    while (i < len && bounded.charCodeAt(i) <= 0x20) i += 1
    if (i >= len || bounded.charCodeAt(i) !== 0x3d /* '=' */) {
      continue
    }
    i += 1 // consume '='
    while (i < len && bounded.charCodeAt(i) <= 0x20) i += 1
    if (i >= len) break

    let rawValue = ""
    const quote = bounded.charCodeAt(i)
    if (quote === 0x22 /* '"' */ || quote === 0x27 /* "'" */) {
      const valStart = i + 1
      const closeQuote = bounded.indexOf(bounded[i], valStart)
      if (closeQuote === -1) {
        rawValue = bounded.slice(valStart)
        i = len
      } else {
        rawValue = bounded.slice(valStart, closeQuote)
        i = closeQuote + 1
      }
    } else {
      const valStart = i
      while (i < len && bounded.charCodeAt(i) > 0x20) i += 1
      rawValue = bounded.slice(valStart, i)
    }

    if (!attrs.has(key)) {
      attrs.set(key, decodeHtmlEntities(rawValue).trim())
    }
  }

  return attrs
}

interface ExtractedMetaTags {
  ogTitle: string | null
  ogDescription: string | null
  ogSiteName: string | null
  metaDescription: string | null
  metaAuthor: string | null
}

interface ExtractedJsonLdSummary {
  headline: string | null
  description: string | null
  articleBody: string | null
  authorName: string | null
  publisherName: string | null
}

function readJsonLdName(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim()
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = readJsonLdName(item)
      if (found) return found
    }
  }
  if (value && typeof value === "object") {
    const name = (value as Record<string, unknown>).name
    if (typeof name === "string" && name.trim()) return name.trim()
  }
  return null
}

function collectJsonLdNode(node: unknown, out: ExtractedJsonLdSummary, depth = 0): void {
  if (!node || typeof node !== "object" || depth > 4) return
  if (Array.isArray(node)) {
    for (const item of node) collectJsonLdNode(item, out, depth + 1)
    return
  }
  const obj = node as Record<string, unknown>
  if (!out.headline) {
    const h = typeof obj.headline === "string" ? obj.headline : typeof obj.name === "string" ? obj.name : null
    if (h?.trim()) out.headline = h.trim()
  }
  if (!out.description && typeof obj.description === "string" && obj.description.trim()) {
    out.description = obj.description.trim()
  }
  if (!out.articleBody && typeof obj.articleBody === "string" && obj.articleBody.trim()) {
    out.articleBody = obj.articleBody.trim()
  }
  if (!out.authorName && obj.author !== undefined) {
    out.authorName = readJsonLdName(obj.author)
  }
  if (!out.publisherName && obj.publisher !== undefined) {
    out.publisherName = readJsonLdName(obj.publisher)
  }
  if (Array.isArray(obj["@graph"])) {
    collectJsonLdNode(obj["@graph"], out, depth + 1)
  }
}

const NON_VISIBLE_RAW_TAGS = new Set([
  "script",
  "style",
  "noscript",
  "template",
  "iframe",
  "textarea",
  "xmp",
  "noembed",
  "noframes",
])
const SVG_HTML_BREAKOUT_TAGS = new Set([
  "b",
  "big",
  "blockquote",
  "body",
  "/body",
  "br",
  "center",
  "code",
  "dd",
  "div",
  "dl",
  "dt",
  "em",
  "embed",
  "form",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "head",
  "hr",
  "i",
  "img",
  "li",
  "listing",
  "main",
  "menu",
  "meta",
  "nobr",
  "ol",
  "p",
  "pre",
  "ruby",
  "s",
  "section",
  "small",
  "span",
  "strike",
  "strong",
  "sub",
  "sup",
  "table",
  "tbody",
  "td",
  "th",
  "thead",
  "tr",
  "tt",
  "u",
  "ul",
  "var",
  "article",
])

function extractTagNameToken(lowerHtml: string, start: number, end: number): string {
  let i = start
  while (i < end && lowerHtml.charCodeAt(i) <= 0x20) i += 1
  const tokenStart = i
  while (i < end && i - tokenStart < 16) {
    const code = lowerHtml.charCodeAt(i)
    if (code <= 0x20 || code === 0x2f /* '/' */) {
      if (code === 0x2f && i === tokenStart) {
        i += 1
        continue
      }
      break
    }
    i += 1
  }
  return lowerHtml.slice(tokenStart, i)
}

const COMMENT_END_RE = /--!?>/g

function findCommentEnd(html: string, start: number): number {
  if (html.startsWith("<!-->", start)) return start + 5
  if (html.startsWith("<!--->", start)) return start + 6
  COMMENT_END_RE.lastIndex = start + 4
  const match = COMMENT_END_RE.exec(html)
  return match ? COMMENT_END_RE.lastIndex : html.length
}

/**
 * Single-pass linear O(n) HTML fragment stripper (used for oEmbed `html`
 * snippets) that skips comments and non-visible blocks properly in forward
 * order so `<!--` inside `<script>`/`<style>` never truncates visible content.
 */
function stripTagsToVisibleText(htmlFragment: string): string {
  const lower = asciiLowerCase(htmlFragment)
  const out: string[] = []
  let inSvg = false
  let pendingInlineBoundary = false
  let lastCharWasWhitespace = true
  let trailingDigits = 0
  let cursor = 0

  const emitChunk = (slice: string) => {
    if (!slice || inSvg) return
    if (pendingInlineBoundary) {
      pendingInlineBoundary = false
      const startsWithWs = slice.charCodeAt(0) <= 0x20
      if (!lastCharWasWhitespace && !startsWithWs) {
        const nextDigits = countLeadingAsciiDigits(slice)
        if (!shouldJoinAcrossInlineTag(trailingDigits, nextDigits)) {
          out.push(" ")
          trailingDigits = 0
        }
      }
    }
    out.push(slice)
    lastCharWasWhitespace = slice.charCodeAt(slice.length - 1) <= 0x20
    trailingDigits = updateTrailingAsciiDigits(trailingDigits, slice)
  }

  while (cursor < htmlFragment.length) {
    const lt = htmlFragment.indexOf("<", cursor)
    if (lt === -1) {
      emitChunk(htmlFragment.slice(cursor))
      break
    }
    if (lt > cursor) {
      emitChunk(htmlFragment.slice(cursor, lt))
    }
    if (htmlFragment.startsWith("<!--", lt)) {
      cursor = findCommentEnd(htmlFragment, lt)
      continue
    }
    if (lt + 1 >= htmlFragment.length || !isHtmlTagStartChar(htmlFragment.charCodeAt(lt + 1))) {
      emitChunk("<")
      cursor = lt + 1
      continue
    }
    const gt = findTagEnd(htmlFragment, lt + 1)
    if (gt === -1) break

    const tagToken = extractTagNameToken(lower, lt + 1, gt)
    if (tagToken === "svg") {
      if (lower[gt - 1] !== "/") inSvg = true
      cursor = gt + 1
      continue
    }
    if (tagToken === "/svg") {
      inSvg = false
      cursor = gt + 1
      continue
    }
    if (inSvg) {
      if (SVG_HTML_BREAKOUT_TAGS.has(tagToken)) {
        inSvg = false
      } else {
        cursor = gt + 1
        continue
      }
    }

    if (NON_VISIBLE_RAW_TAGS.has(tagToken)) {
      const closeNeedle = `</${tagToken}`
      const closeIdx = lower.indexOf(closeNeedle, gt + 1)
      if (closeIdx === -1) break
      const closeGt = htmlFragment.indexOf(">", closeIdx + closeNeedle.length)
      if (closeGt === -1) break
      cursor = closeGt + 1
      continue
    }

    if (tagToken === "wbr") {
      // Pure word-break opportunity: join without inserting whitespace.
    } else if (LINE_BREAK_TAG_NAMES.has(tagToken)) {
      out.push("\n")
      pendingInlineBoundary = false
      lastCharWasWhitespace = true
      trailingDigits = 0
    } else if (INLINE_BOUNDARY_TAG_NAMES.has(tagToken)) {
      pendingInlineBoundary = true
    } else {
      out.push(" ")
      pendingInlineBoundary = false
      lastCharWasWhitespace = true
      trailingDigits = 0
    }
    cursor = gt + 1
  }

  return normalizeExtractedWhitespace(decodeHtmlEntities(out.join("")))
}

interface ParsedHtmlDocument {
  title: string | null
  description: string | null
  siteName: string | null
  authorName: string | null
  extractedText: string
  /** Full uncapped text (bounded by the 256 KB response cap) used for deterministic entity extraction. */
  fullEntityText: string
  anchorUrls: string[]
}

function capOptionalText(value: string | null | undefined, maxChars: number): string | null {
  if (!value) return null
  const capped = capText(value, maxChars)
  return capped || null
}

const HEAD_ONLY_TAGS = new Set([
  "html",
  "/html",
  "head",
  "/head",
  "!doctype",
  "meta",
  "title",
  "link",
  "base",
  "style",
  "script",
  "noscript",
])

/**
 * Single-pass strictly linear O(n) forward HTML scanner that extracts `<title>`,
 * OpenGraph/standard `<meta>`, JSON-LD `<script type="application/ld+json">`,
 * visible body text, and visible body `<a href>`/`<area href>` external URLs.
 *
 * Recognizes HTML comments (`<!-- ... -->`, `<!-->`, `<!--->`, `--!>`) ONLY
 * outside raw-text elements (`<script>`, `<style>`, etc.) and quoted
 * attributes, enters body mode on `<body>`, `</head>`, or the first non-head
 * element/text, and never drops visible content appearing after `</body>`.
 */
function parseHtmlDocument(rawHtml: string, pageDisplayHost: string): ParsedHtmlDocument {
  const lower = asciiLowerCase(rawHtml)

  let titleTag: string | null = null
  const meta: ExtractedMetaTags = {
    ogTitle: null,
    ogDescription: null,
    ogSiteName: null,
    metaDescription: null,
    metaAuthor: null,
  }
  const jsonLd: ExtractedJsonLdSummary = {
    headline: null,
    description: null,
    articleBody: null,
    authorName: null,
    publisherName: null,
  }

  const visibleParts: string[] = []
  const anchorUrls: string[] = []
  const seenAnchorUrls = new Set<string>()

  let inHead = false
  let inBody = false
  let inSvg = false
  let pendingInlineBoundary = false
  let lastVisibleWasWhitespace = true
  let trailingVisibleDigits = 0
  let metaSeen = 0
  let jsonLdBlocks = 0
  let cursor = 0

  const emitVisibleSlice = (slice: string) => {
    if (!slice || inSvg) return
    if (!inBody) {
      if (!/\S/.test(slice)) return
      // HTML parsers implicitly close `<head>` upon encountering non-whitespace text.
      inHead = false
      inBody = true
    }
    if (pendingInlineBoundary) {
      pendingInlineBoundary = false
      const startsWithWs = slice.charCodeAt(0) <= 0x20
      if (!lastVisibleWasWhitespace && !startsWithWs) {
        const nextDigits = countLeadingAsciiDigits(slice)
        if (!shouldJoinAcrossInlineTag(trailingVisibleDigits, nextDigits)) {
          visibleParts.push(" ")
          trailingVisibleDigits = 0
        }
      }
    }
    visibleParts.push(slice)
    lastVisibleWasWhitespace = slice.charCodeAt(slice.length - 1) <= 0x20
    trailingVisibleDigits = updateTrailingAsciiDigits(trailingVisibleDigits, slice)
  }

  while (cursor < rawHtml.length) {
    const lt = rawHtml.indexOf("<", cursor)
    if (lt === -1) {
      emitVisibleSlice(rawHtml.slice(cursor))
      break
    }
    if (lt > cursor) {
      emitVisibleSlice(rawHtml.slice(cursor, lt))
    }

    // HTML comments are recognized ONLY in normal HTML state (never inside raw-text tags).
    if (rawHtml.startsWith("<!--", lt)) {
      cursor = findCommentEnd(rawHtml, lt)
      continue
    }

    // Literal `<` not starting a tag (e.g. `chi phí < 10 triệu`) stays visible text.
    if (lt + 1 >= rawHtml.length || !isHtmlTagStartChar(rawHtml.charCodeAt(lt + 1))) {
      emitVisibleSlice("<")
      cursor = lt + 1
      continue
    }

    const gt = findTagEnd(rawHtml, lt + 1)
    if (gt === -1) break

    const tagToken = extractTagNameToken(lower, lt + 1, gt)

    if (tagToken === "svg") {
      if (lower[gt - 1] !== "/") inSvg = true
      cursor = gt + 1
      continue
    }
    if (tagToken === "/svg") {
      inSvg = false
      cursor = gt + 1
      continue
    }
    if (inSvg) {
      // Strictly linear O(n) SVG breakout: resume normal HTML parsing on breakout tags (`<p>`, `<div>`, etc.).
      if (SVG_HTML_BREAKOUT_TAGS.has(tagToken)) {
        inSvg = false
      } else {
        cursor = gt + 1
        continue
      }
    }

    if (tagToken === "head") {
      inHead = true
      cursor = gt + 1
      continue
    }
    if (tagToken === "/head" || tagToken === "body") {
      inHead = false
      inBody = true
      cursor = gt + 1
      continue
    }
    if (tagToken === "/body") {
      // Browsers still render elements/text after `</body>`; keep `inBody` true.
      cursor = gt + 1
      continue
    }

    if (tagToken === "title") {
      const closeIdx = lower.indexOf("</title", gt + 1)
      if (closeIdx === -1) break
      if (!titleTag) {
        const rawTitle = decodeHtmlEntities(rawHtml.slice(gt + 1, closeIdx))
        const cleanTitle = normalizeExtractedWhitespace(rawTitle)
        if (cleanTitle) titleTag = cleanTitle
      }
      const closeGt = rawHtml.indexOf(">", closeIdx + 7)
      if (closeGt === -1) break
      cursor = closeGt + 1
      continue
    }

    if (tagToken === "meta" && metaSeen < 200) {
      metaSeen += 1
      const attrs = parseTagAttributes(rawHtml.slice(lt + 5, gt))
      const content = attrs.get("content")
      if (content) {
        const key = attrs.get("property")?.toLowerCase() || attrs.get("name")?.toLowerCase()
        if (key === "og:title" && !meta.ogTitle) meta.ogTitle = content
        else if (key === "og:description" && !meta.ogDescription) meta.ogDescription = content
        else if (key === "og:site_name" && !meta.ogSiteName) meta.ogSiteName = content
        else if (key === "description" && !meta.metaDescription) meta.metaDescription = content
        else if (key === "author" && !meta.metaAuthor) meta.metaAuthor = content
      }
      cursor = gt + 1
      continue
    }

    if (NON_VISIBLE_RAW_TAGS.has(tagToken)) {
      const closeNeedle = `</${tagToken}`
      const closeIdx = lower.indexOf(closeNeedle, gt + 1)
      if (closeIdx === -1) break

      if (tagToken === "script" && jsonLdBlocks < MAX_JSON_LD_BLOCKS) {
        const attrs = parseTagAttributes(rawHtml.slice(lt + 7, gt))
        const typeAttr = attrs.get("type")?.toLowerCase() ?? ""
        if (typeAttr.includes("ld+json")) {
          jsonLdBlocks += 1
          const rawJson = rawHtml.slice(gt + 1, closeIdx).trim()
          if (rawJson && rawJson.length <= MAX_JSON_LD_BLOCK_BYTES) {
            try {
              const parsed: unknown = JSON.parse(rawJson)
              collectJsonLdNode(parsed, jsonLd)
            } catch {
              // Ignore malformed JSON-LD blocks.
            }
          }
        }
      }

      const closeGt = rawHtml.indexOf(">", closeIdx + closeNeedle.length)
      if (closeGt === -1) break
      cursor = closeGt + 1
      continue
    }

    if (!inBody && tagToken && !HEAD_ONLY_TAGS.has(tagToken)) {
      inHead = false
      inBody = true
    }

    if (inBody && (tagToken === "a" || tagToken === "area") && anchorUrls.length < MAX_EXTRACTED_EXTERNAL_URLS) {
      const attrs = parseTagAttributes(rawHtml.slice(lt + 1 + tagToken.length, gt))
      const rawHref = attrs.get("href")?.trim()
      if (rawHref && rawHref.toLowerCase().startsWith("https://")) {
        const ssrfCheck = validateUrlSyntaxForSsrf(rawHref)
        if (ssrfCheck.ok && ssrfCheck.url.protocol === "https:") {
          const host = normalizeDisplayHostname(ssrfCheck.hostname)
          if (host !== pageDisplayHost && host !== "give.vn" && !host.endsWith(".give.vn")) {
            const normalized = ssrfCheck.url.toString()
            if (!seenAnchorUrls.has(normalized)) {
              seenAnchorUrls.add(normalized)
              anchorUrls.push(normalized)
            }
          }
        }
      }
    }

    if (inBody) {
      if (tagToken === "wbr") {
        // Pure word-break opportunity: join without inserting whitespace.
      } else if (LINE_BREAK_TAG_NAMES.has(tagToken)) {
        visibleParts.push("\n")
        pendingInlineBoundary = false
        lastVisibleWasWhitespace = true
        trailingVisibleDigits = 0
      } else if (INLINE_BOUNDARY_TAG_NAMES.has(tagToken)) {
        pendingInlineBoundary = true
      } else {
        visibleParts.push(" ")
        pendingInlineBoundary = false
        lastVisibleWasWhitespace = true
        trailingVisibleDigits = 0
      }
    }
    cursor = gt + 1
  }

  const rawTitle = meta.ogTitle || jsonLd.headline || titleTag
  const rawDescription = meta.ogDescription || meta.metaDescription || jsonLd.description
  const title = capOptionalText(rawTitle, MAX_TITLE_CHARS)
  const description = capOptionalText(rawDescription, MAX_DESCRIPTION_CHARS)
  const siteName = capOptionalText(meta.ogSiteName || jsonLd.publisherName, MAX_META_NAME_CHARS)
  const authorName = capOptionalText(meta.metaAuthor || jsonLd.authorName, MAX_META_NAME_CHARS)

  const visibleBody = normalizeExtractedWhitespace(decodeHtmlEntities(visibleParts.join("")))
  const parts: string[] = []
  const seenParts = new Set<string>()
  for (const candidate of [rawTitle, rawDescription, visibleBody, jsonLd.articleBody]) {
    const clean = candidate?.trim()
    if (!clean) continue
    if (seenParts.has(clean)) continue
    seenParts.add(clean)
    parts.push(clean)
  }

  const fullEntityText = normalizeExtractedWhitespace(parts.join("\n\n"))
  const extractedText = capText(fullEntityText, LINK_INSPECTOR_MAX_EXTRACTED_CHARS)

  return {
    title,
    description,
    siteName,
    authorName,
    extractedText,
    fullEntityText,
    anchorUrls,
  }
}

// ---------------------------------------------------------------------------
// Honest Meta (Facebook / Threads) Login-Wall Detection
// ---------------------------------------------------------------------------

const META_LOGIN_PATH_RE = /^\/(?:login(?:\.php)?|checkpoint|accounts\/login|r\.php)(?:\/|$)/i
const META_LOGIN_TITLE_RE =
  /^(?:log\s*in(?:\s+(?:to|into)\s+(?:facebook|threads)|\s+or\s+sign\s*up(?:\s+to\s+view)?)?|facebook\s*[-–—]\s*log\s*in\s*or\s*sign\s*up|đăng\s*nhập(?:\s+(?:facebook|hoặc\s*đăng\s*ký(?:\s+để\s+xem)?|threads))?|threads(?:\s*[•·|-]\s*(?:log\s*in|đăng\s*nhập))?|facebook)$/i
const META_LOGIN_BODY_CUE_RE =
  /(?:you\s+must\s+log\s+in\s+to\s+continue|log\s+in\s+or\s+sign\s*up\s+to\s+view|log\s+in\s+to\s+facebook|log\s+into\s+facebook|bạn\s+phải\s+đăng\s+nhập\s+để\s+tiếp\s+tục|đăng\s+nhập\s+để\s+xem\s+thêm|đăng\s+nhập\s+hoặc\s+đăng\s+ký\s+để\s+xem|see\s+posts,\s*photos\s+and\s+more\s+on\s+facebook|continue\s+with\s+instagram|log\s+in\s+with\s+your\s+instagram\s+account|tiếp\s+tục\s+bằng\s+instagram|tạo\s+tài\s+khoản\s+mới|create\s+new\s+account)/i

function isMetaPlatform(platform: LinkPlatform): boolean {
  return platform === "facebook" || platform === "threads"
}

function isMetaLoginRedirectUrl(url: URL): boolean {
  const host = normalizeDisplayHostname(url.hostname)
  const isMetaHost =
    host === "facebook.com" ||
    host.endsWith(".facebook.com") ||
    host === "threads.net" ||
    host.endsWith(".threads.net") ||
    host === "threads.com" ||
    host.endsWith(".threads.com") ||
    host === "instagram.com" ||
    host.endsWith(".instagram.com")
  return isMetaHost && META_LOGIN_PATH_RE.test(url.pathname)
}

function isMetaLoginWallDocument(doc: ParsedHtmlDocument): boolean {
  const titleTrimmed = (doc.title ?? "").trim()
  const descTrimmed = (doc.description ?? "").trim()
  const bodyTrimmed = doc.extractedText.trim()

  if (!bodyTrimmed || bodyTrimmed.length < 40) {
    return true
  }

  const titleLooksLikeLogin = Boolean(titleTrimmed && META_LOGIN_TITLE_RE.test(titleTrimmed))
  const descLooksLikeLogin = Boolean(descTrimmed && META_LOGIN_BODY_CUE_RE.test(descTrimmed))
  const bodyHasLoginCue = META_LOGIN_BODY_CUE_RE.test(bodyTrimmed)

  if (titleLooksLikeLogin && (!descTrimmed || descLooksLikeLogin || bodyTrimmed.length < 300 || bodyHasLoginCue)) {
    return true
  }
  if (bodyHasLoginCue && (!descTrimmed || descLooksLikeLogin) && bodyTrimmed.length < 400) {
    return true
  }
  return false
}

// ---------------------------------------------------------------------------
// Official Keyless Public oEmbed Helpers (X / TikTok / YouTube)
// ---------------------------------------------------------------------------

function buildOfficialOembedUrl(platform: LinkPlatform, targetUrl: URL): string | null {
  const encoded = encodeURIComponent(targetUrl.toString())
  if (platform === "x") {
    return `https://publish.twitter.com/oembed?url=${encoded}&omit_script=true`
  }
  if (platform === "tiktok") {
    return `https://www.tiktok.com/oembed?url=${encoded}`
  }
  if (platform === "youtube") {
    return `https://www.youtube.com/oembed?url=${encoded}&format=json`
  }
  return null
}

function sanitizeSafeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const check = validateUrlSyntaxForSsrf(raw)
  return check.ok ? check.url.toString() : null
}

interface ParsedOembedPayload {
  title: string | null
  siteName: string | null
  authorName: string | null
  authorUrl: string | null
  extractedText: string
  fullEntityText: string
}

function parseOembedJson(rawJson: string, platform: LinkPlatform): ParsedOembedPayload | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawJson)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null
  const obj = parsed as Record<string, unknown>

  const rawTitle = typeof obj.title === "string" && obj.title.trim() ? obj.title.trim() : null
  const rawAuthorName = typeof obj.author_name === "string" && obj.author_name.trim() ? obj.author_name.trim() : null
  const title = capOptionalText(rawTitle, MAX_TITLE_CHARS)
  const providerName =
    capOptionalText(typeof obj.provider_name === "string" ? obj.provider_name : null, MAX_META_NAME_CHARS) ??
    formatLinkPlatformLabelVi(platform)
  const authorName = capOptionalText(rawAuthorName, MAX_META_NAME_CHARS)
  const authorUrl = sanitizeSafeHttpUrl(obj.author_url)
  const htmlBody = typeof obj.html === "string" && obj.html.trim() ? stripTagsToVisibleText(obj.html) : null

  const textParts: string[] = []
  if (rawTitle) textParts.push(rawTitle)
  if (htmlBody && htmlBody !== rawTitle) textParts.push(htmlBody)
  if (rawAuthorName && textParts.length === 0) textParts.push(rawAuthorName)

  const fullEntityText = normalizeExtractedWhitespace(textParts.join("\n\n"))
  const extractedText = capText(fullEntityText, LINK_INSPECTOR_MAX_EXTRACTED_CHARS)
  if (!extractedText && !title && !authorName) return null

  return {
    title,
    siteName: providerName,
    authorName,
    authorUrl,
    extractedText,
    fullEntityText,
  }
}

// ---------------------------------------------------------------------------
// Deterministic Entity Extraction (47 VN Banks + Phones + External URLs)
// ---------------------------------------------------------------------------

/**
 * Unambiguous aliases for all 47 Vietnamese NAPAS banks. Generic Vietnamese
 * nouns/place names (e.g. "tiền phong", "an bình", "phương đông", "bản việt",
 * "ngoại thương", "công thương", "hàng hải", "MB", "DOB") require an explicit
 * "ngan hang" prefix so normal Vietnamese prose never triggers false positives.
 */
const EXTRA_BANK_ALIASES_BY_BIN: Readonly<Record<string, readonly string[]>> = {
  "970436": ["vcb", "vietcombank", "ngan hang ngoai thuong"],
  "970415": ["icb", "ctg", "vietinbank", "ngan hang cong thuong"],
  "970418": ["bidv"],
  "970405": ["vba", "agribank"],
  "970407": ["tcb", "techcombank"],
  "970422": ["mbbank", "mb bank", "ngan hang quan doi", "ngan hang mb", "nh mb", "stk mb", "tk mb"],
  "970416": ["acb", "ngan hang a chau"],
  "970432": ["vpb", "vpbank", "vp bank"],
  "970423": ["tpb", "tpbank", "tp bank", "ngan hang tien phong"],
  "970403": ["stb", "sacombank"],
  "970437": ["hdb", "hdbank", "hd bank"],
  "970441": ["vib"],
  "970443": ["shb"],
  "970431": ["eib", "eximbank"],
  "970426": ["msb", "maritime bank", "ngan hang hang hai"],
  "970448": ["ocb", "ngan hang phuong dong"],
  "970440": ["seab", "seabank", "sea bank"],
  "970449": ["lpb", "lpbank", "lienvietpostbank"],
  "970454": ["vccb", "bvbank", "ngan hang ban viet", "timo"],
  "970429": ["scb"],
  "970400": ["sgicb", "saigonbank"],
  "970409": ["bab", "bacabank", "bac a bank"],
  "970412": ["pvcb", "pvcombank"],
  "970414": ["mbv"],
  "970419": ["ncb"],
  "970425": ["abb", "abbank", "ngan hang an binh"],
  "970427": ["vab", "vietabank", "viet a bank"],
  "970428": ["nab", "namabank", "nam a bank"],
  "970430": ["pgb", "pgbank", "pg bank"],
  "970433": ["vietbank", "viet bank"],
  "970438": ["bvb", "baovietbank", "bao viet bank"],
  "970446": ["coopbank", "co-opbank"],
  "970452": ["klb", "kienlongbank", "ngan hang kien long"],
  "970444": ["cbb", "cbbank", "cb bank"],
  "970408": ["gpb", "gpbank"],
  "970406": ["vikki", "dongabank", "dong a bank"],
  "970421": ["vrb"],
  "970434": ["ivb", "indovinabank"],
  "970424": ["shbvn", "shinhanbank", "shinhan"],
  "970457": ["wvn", "woori", "wooribank"],
  "970439": ["pbvn", "publicbank", "public bank"],
  "970442": ["hlbvn", "hongleong", "hong leong"],
  "970410": ["scvn", "standardchartered", "standard chartered"],
  "458761": ["hsbc"],
  "422589": ["cimb"],
  "970458": ["uob"],
  "668888": ["kbank"],
}

/** Codes that are too ambiguous as standalone words in Vietnamese prose (`MB` = megabytes, `DOB` = date of birth). */
const AMBIGUOUS_STANDALONE_BANK_CODES = new Set(["mb", "dob"])

function foldVietnameseAscii(input: string): string {
  return input
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
}

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

interface CompiledBankMatcher {
  bankBin: string
  bankCode: string
  bankShortName: string
  regex: RegExp
}

const COMPILED_BANK_MATCHERS: readonly CompiledBankMatcher[] = BANKS.map((bank) => {
  const code = VN_BANK_BIN_TO_DOSAFE_CODE[bank.bin] ?? bank.shortName.toUpperCase()
  const extra = EXTRA_BANK_ALIASES_BY_BIN[bank.bin] ?? []
  const foldedCode = foldVietnameseAscii(code)
  const aliasSet = new Set<string>([
    foldVietnameseAscii(bank.shortName),
    ...(AMBIGUOUS_STANDALONE_BANK_CODES.has(foldedCode) ? [] : [foldedCode]),
    ...extra.map((item) => foldVietnameseAscii(item)),
  ])
  const sortedAliases = [...aliasSet].filter((a) => a.length >= 2).sort((a, b) => b.length - a.length)
  const aliasPatterns = sortedAliases.map((alias) => {
    const escaped = escapeRegexLiteral(alias)
    return alias.endsWith(" mb") ? escaped.replace(/\s+/g, "[\\s:.\\-–—]+") : escaped.replace(/\s+/g, "\\s+")
  })
  // Allow standalone `MB` (`MB: 9876543210`, `MB 9876 543 210`, `MB9876543210`,
  // `9876543210MB`, `9876543210 - MB`, `9876543210 (MB)`, or `MB - NGUYEN VAN A - 9876543210`)
  // ONLY when paired with a 9+ digit account run so `50 MB` / `50MB` stay excluded.
  if (bank.bin === "970422") {
    aliasPatterns.push("mb(?=[\\s:.\\-–—/]*\\d(?:[ .-]?\\d){8,})")
    aliasPatterns.push("mb(?=[\\s:./]*[-–—][^\\n,;\\d]{1,48}[-–—:\\s]\\d(?:[ .-]?\\d){8,})")
    aliasPatterns.push("(?<=\\d(?:[ .-]?\\d){8}[\\s:.\\-–—/(]{0,6})mb(?![a-z0-9])")
  }
  const pattern = aliasPatterns.join("|")
  return {
    bankBin: bank.bin,
    bankCode: code,
    bankShortName: bank.shortName,
    regex: new RegExp(`(?:(?<![a-z0-9])|(?<=\\d{6}))(?:${pattern})(?:(?![a-z0-9])|(?=\\d{6}))`, "gi"),
  }
})

const STK_KEYWORD_RE =
  /(?<![a-z0-9])(?:stk|so\s*tai\s*khoan|tai\s*khoan|account\s*(?:no|number)?|chuyen\s*khoan|ck|tk)(?:(?![a-z0-9])|(?=\d{6}))/i

const ATTACHED_CUE_OR_BANK_TOKEN_RE =
  /^(?:stk|tk|vcb|icb|ctg|bidv|vba|tcb|mbbank|acb|vpb|tpb|stb|hdb|vib|shb|eib|msb|ocb|seab|lpb|vccb|scb|bab|pvcb|mbv|ncb|abb|vab|nab|pgb|bvb|klb|cbb|gpb|vrb|ivb|hsbc|cimb|uob|kbank|vietcombank|vietinbank|agribank|techcombank|vpbank|tpbank|sacombank|hdbank|eximbank|seabank|lpbank|bvbank)$/i

interface CandidateSpan {
  raw: string
  start: number
  end: number
}

function isAsciiDigit(code: number): boolean {
  return code >= 0x30 && code <= 0x39
}

function isAsciiLowerLetter(code: number): boolean {
  return code >= 0x61 && code <= 0x7a
}

function isDigitRunSeparator(code: number): boolean {
  return code === 0x20 /* ' ' */ || code === 0x2e /* '.' */ || code === 0x2d /* '-' */
}

/**
 * Strictly linear O(n) forward scanner for separator-joined digit runs
 * (`0071.00.1234567`, `0011 0012 3456 7`, `0123456789 0912 345 678`).
 *
 * Completely eliminates regex backtracking on pathological payloads such as
 * `"1.".repeat(125_000) + "1ab"` because the cursor strictly advances past
 * each scanned run once.
 */
function scanDigitRunsLinear(foldedText: string): CandidateSpan[] {
  const runs: CandidateSpan[] = []
  const len = foldedText.length
  let i = 0

  while (i < len) {
    const code = foldedText.charCodeAt(i)
    if (!isAsciiDigit(code)) {
      i += 1
      continue
    }

    // Must not start inside an arbitrary alphanumeric identifier (e.g. `abc123456`),
    // EXCEPT when preceded directly by a known STK cue or bank code (`STK0123456789`, `VCB0123456789`),
    // or `mb` when attached directly to a 9+ digit account (`MB9876543210`).
    let hasAttachedMbPrefix = false
    if (i > 0) {
      const prev = foldedText.charCodeAt(i - 1)
      if (isAsciiDigit(prev)) {
        i += 1
        continue
      }
      if (isAsciiLowerLetter(prev)) {
        let wordStart = i - 1
        while (wordStart > 0 && isAsciiLowerLetter(foldedText.charCodeAt(wordStart - 1))) {
          wordStart -= 1
        }
        const attachedPrefix = foldedText.slice(wordStart, i)
        if (attachedPrefix === "mb") {
          hasAttachedMbPrefix = true
        } else if (!ATTACHED_CUE_OR_BANK_TOKEN_RE.test(attachedPrefix)) {
          while (i < len && (isAsciiDigit(foldedText.charCodeAt(i)) || isAsciiLowerLetter(foldedText.charCodeAt(i)))) {
            i += 1
          }
          continue
        }
      }
    }

    const start = i
    let end = i
    let digitCount = 0
    let trailingGroupDigits = 0
    while (end < len) {
      if (isAsciiDigit(foldedText.charCodeAt(end))) {
        end += 1
        digitCount += 1
        trailingGroupDigits += 1
        continue
      }
      if (
        isDigitRunSeparator(foldedText.charCodeAt(end)) &&
        end + 1 < len &&
        isAsciiDigit(foldedText.charCodeAt(end + 1))
      ) {
        end += 2
        digitCount += 1
        trailingGroupDigits = 1
        continue
      }
      break
    }

    // Advance cursor past the entire scanned run unconditionally (strictly O(n)).
    i = end

    // Attached `mb` prefix (e.g. `MB9876543210`) is only valid for 9+ digit runs.
    if (hasAttachedMbPrefix && digitCount < 9) {
      continue
    }

    // Reject runs attached directly to trailing letters (e.g. `123456abc`),
    // while allowing standalone Vietnamese currency suffix `d` (`đ`), `k`, or
    // directly attached bank codes (`0123456789VCB`, `9876543210MB` for 9+ trailing digits).
    if (end < len && isAsciiLowerLetter(foldedText.charCodeAt(end))) {
      const nextChar = foldedText.charCodeAt(end)
      const isCurrencySingleChar =
        (nextChar === 0x64 /* 'd' */ || nextChar === 0x6b) /* 'k' */ &&
        (end + 1 >= len || !isAsciiLowerLetter(foldedText.charCodeAt(end + 1)))
      if (!isCurrencySingleChar) {
        let wordEnd = end
        while (wordEnd < len && isAsciiLowerLetter(foldedText.charCodeAt(wordEnd))) {
          wordEnd += 1
        }
        const attachedSuffix = foldedText.slice(end, wordEnd)
        const isAllowedAttachedMb = attachedSuffix === "mb" && trailingGroupDigits >= 9
        if (!isAllowedAttachedMb && !ATTACHED_CUE_OR_BANK_TOKEN_RE.test(attachedSuffix)) {
          continue
        }
      }
    }

    runs.push({ raw: foldedText.slice(start, end), start, end })
  }

  return runs
}

const VN_PHONE_DIGITS_RE = /^(?:0[35789]\d{8}|84[35789]\d{8})$/

/**
 * Checks whether the group sequence starting at `parts[startIdx]` forms a
 * Vietnamese mobile number (`0[35789]` + 8 digits or `84[35789]` + 8 digits)
 * across one or more grouped tokens (e.g. `0912 345 678` or `0912.345.678`).
 * Returns the ending group index in `parts` if matched, else `-1`.
 */
function matchPhoneGroupSequence(parts: readonly string[], startIdx: number): number {
  let combined = ""
  for (let i = startIdx; i < parts.length; i += 2) {
    combined += parts[i]
    if (combined.length > 11) return -1
    if ((combined.length === 10 || combined.length === 11) && VN_PHONE_DIGITS_RE.test(combined)) {
      return i
    }
  }
  return -1
}

/**
 * Splits a separator-joined digit run at boundaries between:
 * 1. Two full-length (>= 6 digits) numbers (`0123456789 0912345678`), OR
 * 2. A full account (>= 6 digits) followed by a spaced/dotted VN phone number
 *    (`0123456789 0912 345 678`, `123456789 0912.345.678`),
 * while keeping grouped bank accounts (`0071.00.1234567`, `0011 0012 3456 7`,
 * `1903-1234-5678-90`) intact as a single candidate span.
 */
function splitDigitRunIntoCandidateSpans(rawRun: string, baseIndex: number, afterFullRun = ""): CandidateSpan[] {
  const parts = rawRun.split(/([ .-])/)
  if (parts.length === 1) {
    return [{ raw: rawRun, start: baseIndex, end: baseIndex + rawRun.length }]
  }

  const groupOffsets: Array<{ start: number; end: number }> = []
  let pos = 0
  for (let i = 0; i < parts.length; i += 1) {
    const len = parts[i].length
    groupOffsets.push({ start: pos, end: pos + len })
    pos += len
  }

  const spans: CandidateSpan[] = []
  let segStart = 0
  let segDigits = 0
  let i = 0

  while (i < parts.length) {
    // Case 0: At segment start, if the leading groups form a VN phone number
    // followed by another 6+ digit group (e.g. `0912 345 678 0123456789` or
    // `0912.345.678 0123456789`), emit the phone as its own span first.
    if (segDigits === 0) {
      const leadingPhoneEnd = matchPhoneGroupSequence(parts, i)
      if (leadingPhoneEnd !== -1 && leadingPhoneEnd + 2 < parts.length && parts[leadingPhoneEnd + 2].length >= 6) {
        const phoneStart = groupOffsets[i].start
        const phoneEnd = groupOffsets[leadingPhoneEnd].end
        spans.push({
          raw: rawRun.slice(phoneStart, phoneEnd),
          start: baseIndex + phoneStart,
          end: baseIndex + phoneEnd,
        })
        segStart = groupOffsets[leadingPhoneEnd + 2].start
        segDigits = 0
        i = leadingPhoneEnd + 2
        continue
      }
    }

    const group = parts[i]
    const sep = parts[i + 1]
    const nextGroup = parts[i + 2]
    const groupEnd = groupOffsets[i].end
    segDigits += group.length

    if (sep !== undefined && nextGroup !== undefined) {
      // Case 1a: short leading number (e.g. `7` from `24/7 0912345678`) followed
      // by a space and a contiguous 10-11 digit VN phone number.
      if (sep === " " && VN_PHONE_DIGITS_RE.test(nextGroup)) {
        spans.push({
          raw: rawRun.slice(segStart, groupEnd),
          start: baseIndex + segStart,
          end: baseIndex + groupEnd,
        })
        segStart = groupOffsets[i + 2].start
        segDigits = 0
        i += 2
        continue
      }

      // Case 1b: full account (>= 6 digits) followed by a spaced/dotted VN phone number.
      if (segDigits >= 6) {
        const phoneEndIdx = matchPhoneGroupSequence(parts, i + 2)
        if (phoneEndIdx !== -1) {
          spans.push({
            raw: rawRun.slice(segStart, groupEnd),
            start: baseIndex + segStart,
            end: baseIndex + groupEnd,
          })
          const phoneStart = groupOffsets[i + 2].start
          const phoneEnd = groupOffsets[phoneEndIdx].end
          spans.push({
            raw: rawRun.slice(phoneStart, phoneEnd),
            start: baseIndex + phoneStart,
            end: baseIndex + phoneEnd,
          })
          if (phoneEndIdx + 2 < parts.length) {
            segStart = groupOffsets[phoneEndIdx + 2].start
            segDigits = 0
            i = phoneEndIdx + 2
            continue
          }
          segStart = rawRun.length
          break
        }
      }

      // Case 2a: a contiguous full account (>= 9 digits) followed by a space and
      // any separate token (e.g. `0123456789 10/12/2026`, `0123456789 50 triệu`,
      // `0123456789 100k`, `0123456789 50.000đ`) ends its span right here.
      if (group.length >= 9 && sep === " ") {
        spans.push({
          raw: rawRun.slice(segStart, groupEnd),
          start: baseIndex + segStart,
          end: baseIndex + groupEnd,
        })
        segStart = groupOffsets[i + 2].start
        segDigits = 0
        i += 2
        continue
      }

      // Case 2b: a grouped account (>= 9 cumulative digits, e.g. `0123 456 789`)
      // followed by a space and either:
      // - a tail that is a thousand-grouped amount or date (`50.000`, `10.12.2026`), OR
      // - a final 1-3 digit group immediately followed by a currency/quantity/ratio
      //   suffix (`100k`, `50 trieu`, `24/7`, `10/12/2026`) while keeping `0011 0012 3456 7` intact.
      if (segDigits >= 9 && sep === " ") {
        const tail = rawRun.slice(groupOffsets[i + 2].start)
        const isTrailingQuantityGroup =
          i + 2 === parts.length - 1 &&
          nextGroup.length <= 3 &&
          (AMBIGUOUS_QUANTITY_SUFFIX_RE.test(afterFullRun) ||
            STRICT_CURRENCY_SUFFIX_RE.test(afterFullRun) ||
            /^\/\d/.test(afterFullRun))
        if (THOUSAND_GROUPED_AMOUNT_RE.test(tail) || looksLikeDateOrYearRun(tail) || isTrailingQuantityGroup) {
          spans.push({
            raw: rawRun.slice(segStart, groupEnd),
            start: baseIndex + segStart,
            end: baseIndex + groupEnd,
          })
          segStart = groupOffsets[i + 2].start
          segDigits = 0
          i += 2
          continue
        }
      }

      if (group.length >= 6 && nextGroup.length >= 6) {
        spans.push({
          raw: rawRun.slice(segStart, groupEnd),
          start: baseIndex + segStart,
          end: baseIndex + groupEnd,
        })
        segStart = groupOffsets[i + 2].start
        segDigits = 0
      }
    }

    i += 2
  }

  if (segStart < rawRun.length) {
    spans.push({
      raw: rawRun.slice(segStart),
      start: baseIndex + segStart,
      end: baseIndex + rawRun.length,
    })
  }

  return spans
}

const STK_IMMEDIATE_TRAILING_RE =
  /(?<![a-z0-9])(?:stk|so\s*tai\s*khoan|tai\s*khoan|account\s*(?:no|number)?|chuyen\s*khoan|ck|tk)[\s:.\-–—/]*$/i

const PHONE_CONTACT_CUE_TRAILING_RE =
  /(?<![a-z0-9])(?:hotline|sdt|dt|dien\s*thoai|phone|mobile|lh|lien\s*he|zalo|call|tel|fax|tong\s*dai)[\s:.+/\-–—()]*$/i

const NON_ACCOUNT_ID_CUE_TRAILING_RE =
  /(?<![a-z0-9])(?:mst|ma\s*so\s*thue|cccd|cmnd|so\s*cccd|so\s*cmnd|giay\s*phep|so\s*gp|gpdkkd|so\s*dkkd|dkkd|ma\s*chien\s*dich|ma\s*bai\s*viet|ma\s*so\s*dn|msdn|tax\s*(?:id|code|no))[\s:.+/\-–—()]*$/i

const VN_HOTLINE_OR_LANDLINE_DIGITS_RE = /^(?:1[89]00\d{4,6}|02\d{9}|842\d{9})$/

/** Strict account-only immediate cues (excludes transfer verbs like `chuyen khoan` / `ck` so `Chuyển khoản 50.000.000` is not misread as an account). */
const STRICT_STK_IMMEDIATE_TRAILING_RE =
  /(?<![a-z0-9])(?:stk|so\s*tai\s*khoan|tai\s*khoan|account\s*(?:no|number)?|tk)[\s:.\-–—/]*$/i

interface BankOccurrence {
  hint: ExtractedBankHint
  start: number
  end: number
}

/**
 * Precomputes all bank occurrences across `foldedText` in ONE linear pass per
 * bank matcher (sorted by `start`), avoiding repeated 47-regex scans per digit
 * candidate on large or digit-flooded pages.
 */
function collectAllBankOccurrences(foldedText: string): {
  hints: ExtractedBankHint[]
  occurrences: BankOccurrence[]
} {
  const hints: ExtractedBankHint[] = []
  const occurrences: BankOccurrence[] = []

  for (const matcher of COMPILED_BANK_MATCHERS) {
    matcher.regex.lastIndex = 0
    let matchedThisBank = false
    let prevStartForBank = -1
    let prevEndForBank = -1
    const hint: ExtractedBankHint = {
      bankBin: matcher.bankBin,
      bankCode: matcher.bankCode,
      bankShortName: matcher.bankShortName,
    }
    for (const match of foldedText.matchAll(matcher.regex)) {
      if (!matchedThisBank) {
        matchedThisBank = true
        hints.push(hint)
      }
      const start = match.index ?? 0
      const end = start + match[0].length
      // Collapse immediately adjacent repeats of the same bank separated only by
      // spaces (e.g. `"vcb vcb vcb ..."`) so floods stay tiny without dropping
      // real later mentions of that bank.
      if (
        prevEndForBank !== -1 &&
        start - prevEndForBank <= 4 &&
        /^[ \t]*$/.test(foldedText.slice(prevEndForBank, start))
      ) {
        const last = occurrences[occurrences.length - 1]
        if (last && last.start === prevStartForBank && last.hint.bankBin === hint.bankBin) {
          last.start = start
          last.end = end
          prevStartForBank = start
          prevEndForBank = end
          continue
        }
      }
      occurrences.push({ hint, start, end })
      prevStartForBank = start
      prevEndForBank = end
    }
  }

  occurrences.sort((a, b) => a.start - b.start || a.end - b.end)
  return { hints, occurrences }
}

/** Lower-bound binary search for the first occurrence with `occ.end > minPos`. */
function lowerBoundBankOccurrences(occurrences: readonly BankOccurrence[], minStart: number): number {
  let lo = 0
  let hi = occurrences.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (occurrences[mid].start < minStart) lo = mid + 1
    else hi = mid
  }
  return lo
}

function hasImmediateBankNameBefore(
  foldedText: string,
  occurrences: readonly BankOccurrence[],
  minPos: number,
  accountStart: number
): boolean {
  const startIdx = lowerBoundBankOccurrences(occurrences, minPos)
  for (let i = startIdx; i < occurrences.length; i += 1) {
    const occ = occurrences[i]
    if (occ.start >= accountStart) break
    if (occ.end > accountStart) continue
    const trailing = foldedText.slice(occ.end, accountStart)
    if (/^[\s:.\-–—/]*$/.test(trailing)) {
      return true
    }
  }
  return false
}

function hasImmediateBankCueBeforePhone(
  foldedText: string,
  occurrences: readonly BankOccurrence[],
  prefixAfterLastNumber: string,
  minPos: number,
  accountStart: number
): boolean {
  return (
    STK_IMMEDIATE_TRAILING_RE.test(prefixAfterLastNumber) ||
    hasImmediateBankNameBefore(foldedText, occurrences, minPos, accountStart)
  )
}

function hasStrictAccountCueBefore(
  foldedText: string,
  occurrences: readonly BankOccurrence[],
  prefixAfterLastNumber: string,
  minPos: number,
  accountStart: number
): boolean {
  return (
    STRICT_STK_IMMEDIATE_TRAILING_RE.test(prefixAfterLastNumber) ||
    hasImmediateBankNameBefore(foldedText, occurrences, minPos, accountStart)
  )
}

const THOUSAND_GROUPED_AMOUNT_RE = /^[1-9]\d{0,2}(?:[.,]\d{3})+$/
const STRICT_CURRENCY_SUFFIX_RE = /^[ \t]*(?:vnd|d(?![a-z]|\/c))\b/i
const AMBIGUOUS_QUANTITY_SUFFIX_RE =
  /^[ \t]*(?:dong(?![ \t]+a\b)|trieu|ty|nghin|ngan(?![ \t]+hang)|k(?![a-z])|suat|nguoi(?![ \t]+(?:nhan|thu[ \t]+huong|dai[ \t]+dien|chuyen|gui))|em)\b/i
const DATA_SIZE_SUFFIX_RE = /^[ \t]*(?:mb(?![ \t]*bank)|gb|kb)\b/i

interface MatchedBankSpan {
  hint: ExtractedBankHint
  absStart: number
  absEnd: number
  precedes: boolean
  sameLine: boolean
}

/**
 * Finds the bank name most accurately associated with an account span
 * `[accountStart, accountEnd)` using the precomputed `occurrences` index.
 *
 * Skips any trailing bank occurrence already paired one-to-one with an earlier
 * account (`consumedTrailingBankRanges`), ignores bank occurrences separated
 * from the candidate by another 6+ digit number, prefers same-line and
 * same-clause (no `,`/`;` separator) matches, and ranks by smallest gap.
 */
const DIRECT_PRECEDING_STK_BRIDGE_RE =
  /^[\s:.\-–—/]*(?:(?:stk|so\s*tai\s*khoan|tai\s*khoan|account\s*(?:no|number)?|tk)[\s:.\-–—/]*)?$/i

function findNearestBankMatchForSpan(
  foldedText: string,
  occurrences: readonly BankOccurrence[],
  windowStart: number,
  windowEnd: number,
  accountStart: number,
  accountEnd: number,
  consumedTrailingBankRanges: ReadonlySet<string>
): MatchedBankSpan | null {
  let best: {
    hint: ExtractedBankHint
    absStart: number
    absEnd: number
    tier: number
    gap: number
    precedes: boolean
    sameLine: boolean
  } | null = null

  const startIdx = lowerBoundBankOccurrences(occurrences, windowStart)
  for (let i = startIdx; i < occurrences.length; i += 1) {
    const occ = occurrences[i]
    if (occ.start >= windowEnd) break
    if (occ.end > windowEnd) continue
    if (consumedTrailingBankRanges.has(`${occ.start}:${occ.end}`)) continue

    const precedes = occ.end <= accountStart
    const gap = precedes ? accountStart - occ.end : Math.max(0, occ.start - accountEnd)
    const between = precedes ? foldedText.slice(occ.end, accountStart) : foldedText.slice(accountEnd, occ.start)
    if (/\d{6,}/.test(between)) continue

    const sameLine = !between.includes("\n")
    const sameClause = sameLine && !/[,;]/.test(between)

    if (!sameLine) {
      const lineStart = foldedText.lastIndexOf("\n", occ.start - 1) + 1
      const nextNewline = foldedText.indexOf("\n", occ.end)
      const lineEnd = nextNewline === -1 ? foldedText.length : nextNewline
      if (/\d{6,}/.test(foldedText.slice(lineStart, lineEnd))) {
        continue
      }
    }

    const directPreceding = precedes && DIRECT_PRECEDING_STK_BRIDGE_RE.test(between)

    // Detect when a trailing same-clause bank is actually the header for a
    // subsequent account on the same line (e.g. `Vietcombank - Nguyen Van A -
    // 0123456789 - Techcombank - Tran Thi B - 19031234567890`).
    let trailingBelongsToNextAccount = false
    if (!precedes && sameClause) {
      const nextBreak = foldedText.slice(occ.end, Math.min(foldedText.length, occ.end + 64))
      const clauseCut = nextBreak.search(/[\n,;]/)
      const sameClauseAfter = clauseCut === -1 ? nextBreak : nextBreak.slice(0, clauseCut)
      if (/\d{6,}/.test(sameClauseAfter)) {
        trailingBelongsToNextAccount = true
      }
    }

    // Tier priority:
    // 0: Direct preceding bank (only separators/STK cue between bank and account)
    // 1: Same-clause bank on the same line (excluding trailing banks followed by another account)
    // 2: Unconsumed preceding bank (e.g. `Vietcombank\nCTK: Nguyen Van A\nSTK: 0123456789`)
    // 3: Trailing bank on a different line or trailing bank followed by another account
    let tier: number
    if (directPreceding) tier = 0
    else if (sameClause && !trailingBelongsToNextAccount) tier = 1
    else if (precedes) tier = 2
    else tier = 3

    const isBetter =
      !best ||
      tier < best.tier ||
      (tier === best.tier && (gap < best.gap || (gap === best.gap && precedes && !best.precedes)))

    if (isBetter) {
      best = {
        hint: occ.hint,
        absStart: occ.start,
        absEnd: occ.end,
        tier,
        gap,
        precedes,
        sameLine,
      }
    }
  }

  return best
    ? {
        hint: best.hint,
        absStart: best.absStart,
        absEnd: best.absEnd,
        precedes: best.precedes,
        sameLine: best.sameLine,
      }
    : null
}

function looksLikeDateOrYearRun(rawMatch: string): boolean {
  return /^\d{1,4}[.-]\d{1,2}[.-]\d{2,4}$/.test(rawMatch.trim())
}

function looksLikeVndOrQuantity(
  rawMatch: string,
  digits: string,
  trailingText: string,
  hasImmediateAccountCue: boolean
): boolean {
  const trimmed = rawMatch.trim()
  if (STRICT_CURRENCY_SUFFIX_RE.test(trailingText)) {
    // Allow explicit account declarations like `STK Vietcombank 0123456789 VND`
    // (leading zero or ungrouped 9+ digits immediately preceded by an account cue).
    if (!trimmed.startsWith("0") && !(hasImmediateAccountCue && /^\d{9,}$/.test(trimmed))) {
      return true
    }
  }
  if (THOUSAND_GROUPED_AMOUNT_RE.test(trimmed)) {
    if (!hasImmediateAccountCue || AMBIGUOUS_QUANTITY_SUFFIX_RE.test(trailingText)) {
      return true
    }
  }
  if (digits.length < 9 && AMBIGUOUS_QUANTITY_SUFFIX_RE.test(trailingText)) return true
  if (digits.length < 9 && DATA_SIZE_SUFFIX_RE.test(trailingText)) return true
  return false
}

/**
 * Extracts decoded string/number text from a JSON payload with bounded depth
 * and node count so JSON escapes (`\n`, `\/`, `\uXXXX`) are properly decoded
 * before entity extraction. Falls back to raw text if parsing fails.
 */
function extractTextFromJsonPayload(rawJson: string): string {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawJson)
  } catch {
    return normalizeExtractedWhitespace(rawJson)
  }

  const parts: string[] = []
  let totalChars = 0
  let visited = 0
  const maxNodes = 2000
  const maxDepth = 8
  const charBudget = LINK_INSPECTOR_MAX_BYTES

  const walk = (node: unknown, depth: number, keyLabel?: string) => {
    if (visited >= maxNodes || totalChars >= charBudget || depth > maxDepth || node === null || node === undefined) {
      return
    }
    visited += 1
    if (typeof node === "string") {
      const clean = node.trim()
      if (clean) {
        const line = keyLabel ? `${keyLabel}: ${clean}` : clean
        parts.push(line)
        totalChars += line.length + 1
      }
      return
    }
    if (typeof node === "number" && Number.isFinite(node)) {
      // Skip integers beyond IEEE-754 MAX_SAFE_INTEGER so float rounding never fabricates a wrong account number.
      if (Number.isInteger(node) && !Number.isSafeInteger(node)) return
      const str = String(node)
      const line = keyLabel ? `${keyLabel}: ${str}` : str
      parts.push(line)
      totalChars += line.length + 1
      return
    }
    if (Array.isArray(node)) {
      for (const item of node) {
        if (visited >= maxNodes || totalChars >= charBudget) break
        walk(item, depth + 1)
      }
      return
    }
    if (typeof node === "object") {
      for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
        if (visited >= maxNodes || totalChars >= charBudget) break
        const readableKey = key
          .replace(/([a-z])([A-Z])/g, "$1 $2")
          .replace(/[_-]+/g, " ")
          .trim()
        walk(value, depth + 1, readableKey || undefined)
      }
    }
  }

  walk(parsed, 0)
  return normalizeExtractedWhitespace(parts.join("\n"))
}

function isUrlTerminatorChar(code: number): boolean {
  return (
    code <= 0x20 ||
    code === 0x3c || // <
    code === 0x3e || // >
    code === 0x22 || // "
    code === 0x27 || // '
    code === 0x29 || // )
    code === 0x5d || // ]
    code === 0x7d // }
  )
}

function isTrailingUrlPunctuation(code: number): boolean {
  return (
    code === 0x2e || // .
    code === 0x2c || // ,
    code === 0x3b || // ;
    code === 0x3a || // :
    code === 0x21 || // !
    code === 0x3f // ?
  )
}

/**
 * Strictly linear-time O(n) HTTPS URL extractor from arbitrary text (replaces
 * regex-based `.replace(/[.,;:!?]+$/, "")` which is quadratic on
 * `https://a!!!...x` payloads). Caps token length at `MAX_LINK_URL_CHARS` and
 * validates every candidate through `validateUrlSyntaxForSsrf()`.
 */
function extractSafeHttpsUrlsFromText(text: string, maxCount: number): string[] {
  if (!text || maxCount <= 0) return []
  const lower = asciiLowerCase(text)
  const urls: string[] = []
  const seen = new Set<string>()
  let cursor = 0
  let scannedTokens = 0

  while (cursor < text.length && urls.length < maxCount && scannedTokens < MAX_SCANNED_URL_TOKENS) {
    const start = lower.indexOf("https://", cursor)
    if (start === -1) break
    scannedTokens += 1

    let end = start + 8
    const scanLimit = Math.min(text.length, start + MAX_LINK_URL_CHARS + 16)
    while (end < scanLimit && !isUrlTerminatorChar(text.charCodeAt(end))) {
      end += 1
    }

    // If token runs past `MAX_LINK_URL_CHARS`, skip past the entire token in O(n) without allocating.
    if (end === scanLimit && end < text.length && !isUrlTerminatorChar(text.charCodeAt(end))) {
      while (end < text.length && !isUrlTerminatorChar(text.charCodeAt(end))) {
        end += 1
      }
      cursor = end
      continue
    }

    cursor = end
    let trimmedEnd = end
    while (trimmedEnd > start + 8 && isTrailingUrlPunctuation(text.charCodeAt(trimmedEnd - 1))) {
      trimmedEnd -= 1
    }

    const rawCandidate = text.slice(start, trimmedEnd)
    if (rawCandidate.length <= MAX_LINK_URL_CHARS) {
      const ssrfCheck = validateUrlSyntaxForSsrf(rawCandidate)
      if (ssrfCheck.ok && ssrfCheck.url.protocol === "https:") {
        const normalized = ssrfCheck.url.toString()
        if (!seen.has(normalized)) {
          seen.add(normalized)
          urls.push(normalized)
        }
      }
    }
  }

  return urls
}

/**
 * Extracts deterministic phone numbers, bank account candidates (+ 47 VN bank
 * BIN/code hints), and SSRF-validated external HTTPS URLs from inspected text
 * and anchor links in strictly bounded linear/log-linear time.
 */
export function extractEntitiesFromInspectedText(
  text: string,
  extraAnchorUrls: readonly string[] = [],
  pageDisplayHost?: string
): LinkInspectorEntities {
  const normalizedInputText = text.replace(ZERO_WIDTH_OR_SOFT_HYPHEN_RE, "").replace(/[\u00a0\u202f\u2007]/g, " ")
  const allPhonesRaw = extractVnPhonesFromText(normalizedInputText)
  const phoneLocalSet = new Set(allPhonesRaw.map((p) => p.local))
  const phones: ExtractedPhoneCandidate[] = allPhonesRaw.slice(0, MAX_EXTRACTED_PHONES).map((phone) => ({
    local: phone.local,
    e164: phone.e164,
    masked: maskPhoneForDisplay(phone.local),
  }))

  const foldedText = foldVietnameseAscii(normalizedInputText)
  const { hints: bankHints, occurrences: bankOccurrences } = collectAllBankOccurrences(foldedText)

  const bankAccounts: ExtractedBankAccountCandidate[] = []
  const seenAccounts = new Set<string>()
  const consumedTrailingBankRanges = new Set<string>()
  let lastSameLinePrecedingBank: { hint: ExtractedBankHint; lineStart: number; prevAccountEnd: number } | null = null
  let currentLineStart = 0
  let nextNewlinePos = foldedText.indexOf("\n")
  let examinedSpans = 0

  for (const run of scanDigitRunsLinear(foldedText)) {
    if (examinedSpans >= MAX_EXAMINED_DIGIT_SPANS) break
    const afterFullRun = foldedText.slice(run.end, Math.min(foldedText.length, run.end + 16))
    const candidateSpans = splitDigitRunIntoCandidateSpans(run.raw, run.start, afterFullRun)

    for (const span of candidateSpans) {
      if (examinedSpans >= MAX_EXAMINED_DIGIT_SPANS) break

      const rawRun = span.raw
      if (!rawRun || looksLikeDateOrYearRun(rawRun)) continue

      const digits = rawRun.replace(/\D/g, "")
      if (digits.length < 6 || digits.length > 19) continue

      // Count only account-length candidates (6-19 digits) toward the span cap
      // so short numbers (`1, 2, 3...`) cannot exhaust the budget before the real STK.
      examinedSpans += 1

      const idx = span.start
      const prefixWindowStart = Math.max(0, idx - 64)
      const rawPrefixForCue = foldedText.slice(prefixWindowStart, idx)
      let cueCutAt = 0
      for (const priorNum of rawPrefixForCue.matchAll(/\d{6,}/g)) {
        cueCutAt = (priorNum.index ?? 0) + priorNum[0].length
      }
      const immediatePrefixForCue = rawPrefixForCue.slice(cueCutAt)
      const cueMinAbsPos = prefixWindowStart + cueCutAt
      const hasImmediateCue = hasImmediateBankCueBeforePhone(
        foldedText,
        bankOccurrences,
        immediatePrefixForCue,
        cueMinAbsPos,
        idx
      )
      const hasStrictAccountCue = hasStrictAccountCueBefore(
        foldedText,
        bankOccurrences,
        immediatePrefixForCue,
        cueMinAbsPos,
        idx
      )

      const afterText = foldedText.slice(span.end, Math.min(foldedText.length, span.end + 16))
      if (looksLikeVndOrQuantity(rawRun, digits, afterText, hasStrictAccountCue)) continue

      // Always exclude numbers immediately preceded by a non-account ID cue
      // (tax code MST, CCCD/CMND, license/ĐKKD, campaign/post ID) or a phone/
      // hotline cue BEFORE bank matching so they never consume a nearby bank.
      if (
        NON_ACCOUNT_ID_CUE_TRAILING_RE.test(immediatePrefixForCue) ||
        PHONE_CONTACT_CUE_TRAILING_RE.test(immediatePrefixForCue)
      ) {
        continue
      }

      const windowStart = Math.max(0, idx - 64)
      const windowEnd = Math.min(foldedText.length, span.end + 64)
      const contextWindow = foldedText.slice(windowStart, windowEnd)

      const hasStkCue = STK_KEYWORD_RE.test(contextWindow)
      const nearbyBankMatch = findNearestBankMatchForSpan(
        foldedText,
        bankOccurrences,
        windowStart,
        windowEnd,
        idx,
        span.end,
        consumedTrailingBankRanges
      )
      while (nextNewlinePos !== -1 && nextNewlinePos < idx) {
        currentLineStart = nextNewlinePos + 1
        nextNewlinePos = foldedText.indexOf("\n", currentLineStart)
      }
      let nearbyBank = nearbyBankMatch?.hint ?? null
      if (
        !nearbyBank &&
        lastSameLinePrecedingBank &&
        lastSameLinePrecedingBank.lineStart === currentLineStart &&
        idx - lastSameLinePrecedingBank.prevAccountEnd <= 16 &&
        /^[\s,;/&]+(?:va[\s]+)?$/i.test(foldedText.slice(lastSameLinePrecedingBank.prevAccountEnd, idx))
      ) {
        nearbyBank = lastSameLinePrecedingBank.hint
      }

      if (!hasStkCue && !nearbyBank) continue

      // Skip standalone mobile numbers (`0XXXXXXXXX` / `84XXXXXXXXX`), 1800/1900
      // hotlines, and `02x` Vietnamese landlines unless an STK keyword or bank
      // name immediately precedes the digits.
      const normalizedPhoneCandidate = digits.length === 11 && digits.startsWith("84") ? `0${digits.slice(2)}` : digits
      if (
        (phoneLocalSet.has(normalizedPhoneCandidate) || VN_HOTLINE_OR_LANDLINE_DIGITS_RE.test(digits)) &&
        !hasImmediateCue
      ) {
        continue
      }

      if (nearbyBankMatch && !nearbyBankMatch.precedes) {
        consumedTrailingBankRanges.add(`${nearbyBankMatch.absStart}:${nearbyBankMatch.absEnd}`)
      }
      if (nearbyBankMatch && nearbyBankMatch.precedes && nearbyBankMatch.sameLine) {
        lastSameLinePrecedingBank = {
          hint: nearbyBankMatch.hint,
          lineStart: currentLineStart,
          prevAccountEnd: span.end,
        }
      } else if (nearbyBank && lastSameLinePrecedingBank && lastSameLinePrecedingBank.lineStart === currentLineStart) {
        lastSameLinePrecedingBank = {
          hint: nearbyBank,
          lineStart: currentLineStart,
          prevAccountEnd: span.end,
        }
      }

      const dedupeKey = `${nearbyBank?.bankBin ?? "unknown"}:${digits}`
      if (seenAccounts.has(dedupeKey)) continue
      seenAccounts.add(dedupeKey)

      bankAccounts.push({
        accountNumber: digits,
        accountNumberMasked: maskBankAccountForDisplay(digits),
        bankBin: nearbyBank?.bankBin ?? null,
        bankCode: nearbyBank?.bankCode ?? null,
        bankShortName: nearbyBank?.bankShortName ?? null,
      })
      if (bankAccounts.length >= MAX_EXTRACTED_BANK_ACCOUNTS) break
    }
    if (bankAccounts.length >= MAX_EXTRACTED_BANK_ACCOUNTS) break
  }

  // Merge external URLs from visible text (strictly linear scanner) and HTML anchors.
  const textUrls = extractSafeHttpsUrlsFromText(normalizedInputText, MAX_EXTRACTED_EXTERNAL_URLS)
  const externalUrls: string[] = []
  const seenUrls = new Set<string>()
  for (const candidateUrl of [...textUrls, ...extraAnchorUrls]) {
    const ssrfCheck = validateUrlSyntaxForSsrf(candidateUrl)
    if (!ssrfCheck.ok || ssrfCheck.url.protocol !== "https:") continue
    const host = normalizeDisplayHostname(ssrfCheck.hostname)
    if (pageDisplayHost && host === pageDisplayHost) continue
    if (host === "give.vn" || host.endsWith(".give.vn")) continue
    const normalized = ssrfCheck.url.toString()
    if (!seenUrls.has(normalized)) {
      seenUrls.add(normalized)
      externalUrls.push(normalized)
      if (externalUrls.length >= MAX_EXTRACTED_EXTERNAL_URLS) break
    }
  }

  return {
    phones,
    bankAccounts,
    bankHints,
    externalUrls,
  }
}

// ---------------------------------------------------------------------------
// Deterministic Risk Signal Builder
// ---------------------------------------------------------------------------

interface BuildLinkSignalsContext {
  target: LinkTargetInfo | null
  finalTarget: LinkTargetInfo | null
  redirectChain: readonly string[]
  fetchStatus: LinkFetchStatus
  platformLabelVi: string
}

const TWO_LEVEL_PUBLIC_OR_SHARED_SUFFIXES = new Set([
  "com.vn",
  "org.vn",
  "net.vn",
  "edu.vn",
  "gov.vn",
  "info.vn",
  "biz.vn",
  "ac.vn",
  "pro.vn",
  "health.vn",
  "co.uk",
  "org.uk",
  "ac.uk",
  "gov.uk",
  "com.au",
  "org.au",
  "net.au",
  "co.jp",
  "or.jp",
  "ne.jp",
  "co.kr",
  "com.sg",
  "org.sg",
  "com.hk",
  "com.tw",
  "com.my",
  "co.th",
  "co.id",
  "co.nz",
  "com.br",
  // Shared multi-tenant hosting suffixes (unrelated tenants must NOT be treated as same-site)
  "vercel.app",
  "netlify.app",
  "pages.dev",
  "workers.dev",
  "github.io",
  "gitlab.io",
  "web.app",
  "firebaseapp.com",
  "blogspot.com",
  "wordpress.com",
  "wixsite.com",
  "webflow.io",
  "notion.site",
  "herokuapp.com",
  "railway.app",
  "fly.dev",
  "onrender.com",
  "azurewebsites.net",
  "cloudfront.net",
  "surge.sh",
  "carrd.co",
])

const THREE_LEVEL_SHARED_SUFFIXES = new Set(["sites.google.com", "s3.amazonaws.com"])

function extractRegistrableDomain(hostname: string): string {
  const clean = normalizeDisplayHostname(hostname)
  const parts = clean.split(".")
  if (parts.length <= 2) return clean
  if (parts.length >= 4) {
    const lastThree = `${parts[parts.length - 3]}.${parts[parts.length - 2]}.${parts[parts.length - 1]}`
    if (THREE_LEVEL_SHARED_SUFFIXES.has(lastThree)) {
      return `${parts[parts.length - 4]}.${lastThree}`
    }
  }
  const lastTwo = `${parts[parts.length - 2]}.${parts[parts.length - 1]}`
  if (TWO_LEVEL_PUBLIC_OR_SHARED_SUFFIXES.has(lastTwo) && parts.length >= 3) {
    return `${parts[parts.length - 3]}.${lastTwo}`
  }
  return lastTwo
}

function buildDeterministicLinkSignals(ctx: BuildLinkSignalsContext): RiskSignal[] {
  const signals: RiskSignal[] = []
  const { target, finalTarget, redirectChain, fetchStatus, platformLabelVi } = ctx
  const effectiveTarget = finalTarget ?? target

  if (fetchStatus === "ssrf_blocked") {
    signals.push({
      id: "link-ssrf-blocked",
      pillar: "campaign_content",
      severity: "flag",
      titleVi: "Liên kết bị chặn do trỏ tới địa chỉ nội bộ hoặc không hợp lệ",
      detailVi:
        "Hệ thống bảo vệ SSRF đã từ chối truy cập liên kết (hoặc đích chuyển hướng) vì sử dụng giao thức, cổng, thông tin xác thực hoặc địa chỉ mạng không công khai.",
      source: "rules",
    })
  }

  if (target?.isNonHttps || finalTarget?.isNonHttps) {
    signals.push({
      id: "link-non-https",
      pillar: "campaign_content",
      severity: "warn",
      titleVi: "Liên kết không sử dụng giao thức bảo mật HTTPS",
      detailVi:
        "Trang đích hoặc liên kết nguồn sử dụng HTTP không mã hóa. Các trang gây quỹ uy tín thường dùng HTTPS có chứng chỉ bảo mật hợp lệ.",
      source: "rules",
      evidenceUrl: effectiveTarget?.url,
    })
  }

  const uniqueChainHosts = [...new Set(redirectChain)]
  const allSameKnownPlatform =
    uniqueChainHosts.length > 1 &&
    (() => {
      const firstPlatform = classifyPlatformFromHostname(uniqueChainHosts[0])
      if (firstPlatform === "website" || firstPlatform === "shortener") return false
      return uniqueChainHosts.every((host) => classifyPlatformFromHostname(host) === firstPlatform)
    })()
  const allSameRegistrableSite =
    uniqueChainHosts.length > 1 &&
    (() => {
      const firstSite = extractRegistrableDomain(uniqueChainHosts[0])
      return uniqueChainHosts.every((host) => extractRegistrableDomain(host) === firstSite)
    })()

  if (target?.isShortener || (uniqueChainHosts.length > 1 && !allSameKnownPlatform && !allSameRegistrableSite)) {
    const chainDisplay = uniqueChainHosts.join(" → ")
    signals.push({
      id: "link-shortener-redirect",
      pillar: "campaign_content",
      severity: "warn",
      titleVi: target?.isShortener
        ? "Liên kết dùng dịch vụ rút gọn che giấu tên miền đích"
        : "Liên kết chuyển hướng qua tên miền khác",
      detailVi:
        uniqueChainHosts.length > 1
          ? `Liên kết chuyển hướng theo chuỗi: ${chainDisplay}. Cần kiểm tra kỹ tên miền đích cuối cùng trước khi tin tưởng hoặc chuyển tiền.`
          : `Liên kết sử dụng tên miền rút gọn (${target?.displayHostname ?? "không rõ"}) làm ẩn địa chỉ gốc; cần kiểm tra kỹ đích đến thực tế.`,
      source: "rules",
      evidenceUrl: effectiveTarget?.url,
    })
  }

  let detectedLookalikeHost: string | null = null
  let detectedLookalikeBrand: string | null = null
  const hostsToCheck = [
    ...(target ? [target.hostname] : []),
    ...(finalTarget ? [finalTarget.hostname] : []),
    ...redirectChain,
  ]
  for (const host of hostsToCheck) {
    const brand = detectLookalikeDomainBrand(host)
    if (brand) {
      detectedLookalikeHost = host
      detectedLookalikeBrand = brand
      break
    }
  }
  if (detectedLookalikeBrand && detectedLookalikeHost) {
    signals.push({
      id: "link-lookalike-domain",
      pillar: "campaign_content",
      severity: "flag",
      titleVi: `Tên miền có dấu hiệu giả mạo thương hiệu ${detectedLookalikeBrand}`,
      detailVi: `Tên miền "${detectedLookalikeHost}" gần giống nhưng KHÔNG phải tên miền chính thức của ${detectedLookalikeBrand}. Đây là dấu hiệu phổ biến của trang giả mạo kêu gọi quyên góp.`,
      source: "rules",
      evidenceUrl: effectiveTarget?.url,
    })
  }

  let detectedSuspiciousHost: string | null = null
  let detectedSuspiciousTld: string | null = null
  for (const host of hostsToCheck) {
    const tld = detectSuspiciousTld(host)
    if (tld) {
      detectedSuspiciousHost = host
      detectedSuspiciousTld = tld
      break
    }
  }
  if (detectedSuspiciousTld && detectedSuspiciousHost) {
    signals.push({
      id: "link-suspicious-tld",
      pillar: "campaign_content",
      severity: "warn",
      titleVi: `Tên miền sử dụng đuôi .${detectedSuspiciousTld} thường gặp trong cảnh báo lừa đảo`,
      detailVi: `Tên miền "${detectedSuspiciousHost}" dùng đuôi .${detectedSuspiciousTld} — nhóm đuôi miền chi phí thấp hay bị lợi dụng tạo trang gây quỹ giả. Cần đối chiếu thêm nguồn chính thống.`,
      source: "rules",
      evidenceUrl: effectiveTarget?.url,
    })
  }

  if (fetchStatus === "login_wall") {
    signals.push({
      id: "link-login-wall",
      pillar: "campaign_content",
      severity: "info",
      titleVi: `${platformLabelVi} yêu cầu đăng nhập — chưa đọc được trọn vẹn nội dung bài viết`,
      detailVi: `${platformLabelVi} giới hạn truy cập tự động từ máy chủ nên hệ thống không thể trích xuất đầy đủ nội dung công khai. Vui lòng sao chép nội dung bài kêu gọi và dán trực tiếp để kiểm tra sâu hơn.`,
      source: "rules",
      evidenceUrl: effectiveTarget?.url,
    })
  }

  return signals
}

// ---------------------------------------------------------------------------
// Main SSRF-Safe Campaign Link Inspector
// ---------------------------------------------------------------------------

function emptyEntities(): LinkInspectorEntities {
  return {
    phones: [],
    bankAccounts: [],
    bankHints: [],
    externalUrls: [],
  }
}

function defaultFetchNote(
  status: LinkFetchStatus,
  platformLabelVi: string,
  httpStatus: number | null,
  truncated = false
): string {
  switch (status) {
    case "ok":
      if (truncated) {
        return "Trang dài hơn giới hạn đọc nhanh — Give mới đọc phần đầu trang để trích xuất thông tin; các thông tin nằm sâu hơn có thể chưa được quét hết."
      }
      return `Đã đọc thành công dữ liệu công khai từ ${platformLabelVi}.`
    case "login_wall":
      return `${platformLabelVi} yêu cầu đăng nhập hoặc chặn truy cập tự động từ máy chủ nên hệ thống không thể đọc nội dung bài viết (không tự suy diễn nội dung). Vui lòng sao chép nội dung bài viết và dán trực tiếp để kiểm tra chi tiết hơn.`
    case "ssrf_blocked":
      return "Liên kết hoặc đích chuyển hướng bị chặn bởi cơ chế bảo vệ SSRF (chỉ cho phép địa chỉ HTTP/HTTPS công khai trên cổng mặc định)."
    case "invalid_url":
      return "Đường dẫn không đúng định dạng URL HTTP/HTTPS hợp lệ."
    case "timeout":
      return "Trang đích phản hồi quá thời gian chờ an toàn (4,5 giây). Bạn có thể dán trực tiếp nội dung bài viết để kiểm tra."
    case "body_too_large":
      return "Trang đích có dung lượng vượt quá giới hạn đọc an toàn 256 KB. Bạn có thể sao chép nội dung chính và dán trực tiếp để kiểm tra."
    case "unsupported_content_type":
      return "Định dạng dữ liệu của trang đích không phải trang web hoặc văn bản công khai được hỗ trợ."
    case "too_many_redirects":
      return "Liên kết chuyển hướng quá số lần cho phép (tối đa 3 chặng)."
    case "http_error":
      return `Trang đích trả về mã lỗi HTTP ${httpStatus ?? "không xác định"} nên không thể đọc nội dung công khai.`
    case "fetch_error":
    default:
      return "Không thể kết nối tới trang đích lúc này. Bạn có thể sao chép nội dung bài viết và dán trực tiếp để kiểm tra."
  }
}

function buildResult(params: {
  inputUrl: string
  finalUrl: string | null
  target: LinkTargetInfo | null
  finalTarget: LinkTargetInfo | null
  fetchStatus: LinkFetchStatus
  truncated?: boolean
  extractionMethod: LinkExtractionMethod
  httpStatus: number | null
  contentType: string | null
  redirectChain: string[]
  title?: string | null
  description?: string | null
  siteName?: string | null
  authorName?: string | null
  authorUrl?: string | null
  extractedText?: string
  entities?: LinkInspectorEntities
}): LinkInspectionResult {
  const effectiveTarget = params.finalTarget ?? params.target
  const platform: LinkPlatform = effectiveTarget?.platform ?? "website"
  const platformLabelVi = effectiveTarget?.platformLabelVi ?? formatLinkPlatformLabelVi(platform)
  const truncated = Boolean(params.truncated)
  const fetchNoteVi = defaultFetchNote(params.fetchStatus, platformLabelVi, params.httpStatus, truncated)
  const signals = buildDeterministicLinkSignals({
    target: params.target,
    finalTarget: params.finalTarget,
    redirectChain: params.redirectChain,
    fetchStatus: params.fetchStatus,
    platformLabelVi,
  })

  return {
    inputUrl: params.inputUrl,
    finalUrl: params.finalUrl,
    platform,
    platformLabelVi,
    target: params.target,
    finalTarget: params.finalTarget,
    fetchStatus: params.fetchStatus,
    fetchNoteVi,
    truncated,
    extractionMethod: params.extractionMethod,
    httpStatus: params.httpStatus,
    contentType: params.contentType,
    redirectChain: params.redirectChain,
    title: params.title ?? null,
    description: params.description ?? null,
    siteName: params.siteName ?? null,
    authorName: params.authorName ?? null,
    authorUrl: params.authorUrl ?? null,
    extractedText: params.extractedText ?? "",
    entities: params.entities ?? emptyEntities(),
    signals,
  }
}

interface SafeSingleFetchResult {
  ok: true
  response: Response
}

interface SafeSingleFetchError {
  ok: false
  status: "ssrf_blocked" | "invalid_url" | "timeout" | "http_error" | "unsupported_content_type" | "fetch_error"
  httpStatus?: number
}

async function performValidatedHttpGet(params: {
  url: URL
  validatedHostname: string
  validatedAddresses: readonly ValidatedIpRecord[]
  acceptHeader: string
  fetchImpl?: typeof fetch
  deadlineMs: number
}): Promise<SafeSingleFetchResult | SafeSingleFetchError> {
  const remainingForFetch = params.deadlineMs - Date.now()
  if (remainingForFetch <= 0) {
    return { ok: false, status: "timeout" }
  }

  const signal = AbortSignal.timeout(remainingForFetch)
  try {
    const response = params.fetchImpl
      ? await params.fetchImpl(params.url.toString(), {
          method: "GET",
          redirect: "manual",
          credentials: "omit",
          signal,
          headers: {
            Accept: params.acceptHeader,
            "User-Agent": DEFAULT_USER_AGENT,
          },
        })
      : await pinnedNodeFetch(
          params.url,
          params.validatedHostname,
          params.validatedAddresses,
          params.acceptHeader,
          signal
        )
    return { ok: true, response }
  } catch (error) {
    if (error instanceof HttpStatusOutOfRangeError) {
      return { ok: false, status: "http_error", httpStatus: error.statusCode }
    }
    if (error instanceof UnsupportedContentEncodingError) {
      return { ok: false, status: "unsupported_content_type" }
    }
    if (isSsrfBlockedError(error)) {
      return { ok: false, status: "ssrf_blocked" }
    }
    if (isTimeoutOrAbortError(error)) {
      return { ok: false, status: "timeout" }
    }
    return { ok: false, status: "fetch_error" }
  }
}

async function tryOfficialOembedExtraction(params: {
  platform: LinkPlatform
  targetUrl: URL
  dnsLookup: DnsLookupFn
  fetchImpl?: typeof fetch
  deadlineMs: number
  maxBytes: number
}): Promise<
  { ok: true; payload: ParsedOembedPayload; httpStatus: number; contentType: string | null } | { ok: false }
> {
  const oembedUrl = buildOfficialOembedUrl(params.platform, params.targetUrl)
  if (!oembedUrl) return { ok: false }

  const syntaxCheck = validateUrlSyntaxForSsrf(oembedUrl)
  if (!syntaxCheck.ok) return { ok: false }

  const remainingForDns = params.deadlineMs - Date.now()
  if (remainingForDns <= 0) return { ok: false }

  const dnsCheck = await resolveAndValidatePublicHost(syntaxCheck.hostname, params.dnsLookup, remainingForDns)
  if (!dnsCheck.ok) return { ok: false }

  const fetched = await performValidatedHttpGet({
    url: syntaxCheck.url,
    validatedHostname: syntaxCheck.hostname,
    validatedAddresses: dnsCheck.addresses,
    acceptHeader: "application/json",
    fetchImpl: params.fetchImpl,
    deadlineMs: params.deadlineMs,
  })
  if (!fetched.ok) return { ok: false }

  const { response } = fetched
  const contentType = normalizeContentType(response.headers.get("content-type"))
  if (!response.ok || (contentType && contentType !== "application/json" && contentType !== "text/plain")) {
    await cancelResponseBodySafely(response)
    return { ok: false }
  }

  const body = await readBoundedResponseText(response, params.maxBytes, params.deadlineMs, {
    allowTruncate: false,
  })
  if (!body.ok) return { ok: false }

  const payload = parseOembedJson(body.text, params.platform)
  if (!payload) return { ok: false }

  return {
    ok: true,
    payload,
    httpStatus: response.status,
    contentType: contentType ?? "application/json",
  }
}

/**
 * Inspects a campaign/social URL safely on the server with strict SSRF
 * protection (including connect-time DNS-pinned Node HTTP/HTTPS transport to
 * prevent DNS-rebinding TOCTOU), manual redirect validation (max 3 hops), 4.5s
 * timeout, 256 KB streaming byte cap, official keyless oEmbed for
 * X/TikTok/YouTube, strictly linear O(n) HTML OpenGraph/JSON-LD/visible text
 * extraction, honest Facebook/Threads login-wall detection, and deterministic
 * entity + risk-signal extraction.
 */
export async function inspectCampaignLink(
  rawInputUrl: string,
  deps: LinkInspectorDeps = {}
): Promise<LinkInspectionResult> {
  const inputUrl = typeof rawInputUrl === "string" ? rawInputUrl.trim() : ""
  const fetchImpl = deps.fetchImpl
  const dnsLookup: DnsLookupFn = deps.dnsLookup ?? ((hostname, options) => nodeDnsLookup(hostname, options))
  const timeoutMs = deps.timeoutMs ?? LINK_INSPECTOR_TIMEOUT_MS
  const maxBytes = deps.maxBytes ?? LINK_INSPECTOR_MAX_BYTES
  const maxRedirects = deps.maxRedirects ?? LINK_INSPECTOR_MAX_REDIRECTS
  const deadlineMs = Date.now() + timeoutMs

  const initialSyntax = validateUrlSyntaxForSsrf(inputUrl)
  const initialTarget = classifyLinkTarget(inputUrl)

  if (!initialSyntax.ok) {
    return buildResult({
      inputUrl,
      finalUrl: null,
      target: initialTarget,
      finalTarget: null,
      fetchStatus: initialSyntax.kind,
      extractionMethod: "none",
      httpStatus: null,
      contentType: null,
      redirectChain: [],
    })
  }

  const redirectChain: string[] = [normalizeDisplayHostname(initialSyntax.hostname)]
  let currentUrl = initialSyntax.url
  let currentHostname = initialSyntax.hostname
  let currentTarget = initialTarget ?? classifyLinkTarget(currentUrl.toString())

  // Validate initial host DNS before any network call (even before oEmbed).
  const initialDns = await resolveAndValidatePublicHost(
    currentHostname,
    dnsLookup,
    Math.max(1, deadlineMs - Date.now())
  )
  if (!initialDns.ok) {
    return buildResult({
      inputUrl,
      finalUrl: currentUrl.toString(),
      target: initialTarget,
      finalTarget: currentTarget,
      fetchStatus: initialDns.kind,
      extractionMethod: "none",
      httpStatus: null,
      contentType: null,
      redirectChain,
    })
  }
  let currentValidatedAddresses: readonly ValidatedIpRecord[] = initialDns.addresses

  // If the initial URL is directly on an oEmbed-supported platform (non-shortener),
  // try its official keyless public oEmbed endpoint first.
  if (
    currentTarget &&
    !currentTarget.isShortener &&
    (currentTarget.platform === "x" || currentTarget.platform === "tiktok" || currentTarget.platform === "youtube")
  ) {
    const oembed = await tryOfficialOembedExtraction({
      platform: currentTarget.platform,
      targetUrl: currentUrl,
      dnsLookup,
      fetchImpl,
      deadlineMs,
      maxBytes,
    })
    if (oembed.ok) {
      const entities = extractEntitiesFromInspectedText(
        oembed.payload.fullEntityText,
        [],
        currentTarget.displayHostname
      )
      return buildResult({
        inputUrl,
        finalUrl: currentUrl.toString(),
        target: initialTarget,
        finalTarget: currentTarget,
        fetchStatus: "ok",
        extractionMethod: "oembed",
        httpStatus: oembed.httpStatus,
        contentType: oembed.contentType,
        redirectChain,
        title: oembed.payload.title,
        description: null,
        siteName: oembed.payload.siteName,
        authorName: oembed.payload.authorName,
        authorUrl: oembed.payload.authorUrl,
        extractedText: oembed.payload.extractedText,
        entities,
      })
    }
  }

  // Follow up to `maxRedirects` manual redirect hops, re-running full SSRF + DNS
  // checks on every hop and pinning each connection to its validated IP(s).
  let finalResponse: Response | null = null
  let hops = 0

  while (true) {
    const fetched = await performValidatedHttpGet({
      url: currentUrl,
      validatedHostname: currentHostname,
      validatedAddresses: currentValidatedAddresses,
      acceptHeader: "text/html,application/xhtml+xml,application/json;q=0.9,text/plain;q=0.8",
      fetchImpl,
      deadlineMs,
    })
    if (!fetched.ok) {
      return buildResult({
        inputUrl,
        finalUrl: currentUrl.toString(),
        target: initialTarget,
        finalTarget: currentTarget,
        fetchStatus: fetched.status,
        extractionMethod: "none",
        httpStatus: fetched.httpStatus ?? null,
        contentType: null,
        redirectChain,
      })
    }

    const { response } = fetched

    if (REDIRECT_STATUS_CODES.has(response.status)) {
      const rawLocation = response.headers.get("location")
      await cancelResponseBodySafely(response)

      if (!rawLocation) {
        return buildResult({
          inputUrl,
          finalUrl: currentUrl.toString(),
          target: initialTarget,
          finalTarget: currentTarget,
          fetchStatus: "fetch_error",
          extractionMethod: "none",
          httpStatus: response.status,
          contentType: null,
          redirectChain,
        })
      }

      if (hasControlChars(rawLocation) || hasRawAuthorityAtSign(rawLocation.trim())) {
        return buildResult({
          inputUrl,
          finalUrl: currentUrl.toString(),
          target: initialTarget,
          finalTarget: currentTarget,
          fetchStatus: "ssrf_blocked",
          extractionMethod: "none",
          httpStatus: response.status,
          contentType: null,
          redirectChain,
        })
      }

      let resolvedNext: URL
      try {
        resolvedNext = new URL(rawLocation.trim(), currentUrl)
      } catch {
        return buildResult({
          inputUrl,
          finalUrl: currentUrl.toString(),
          target: initialTarget,
          finalTarget: currentTarget,
          fetchStatus: "ssrf_blocked",
          extractionMethod: "none",
          httpStatus: response.status,
          contentType: null,
          redirectChain,
        })
      }

      const nextSyntax = validateUrlSyntaxForSsrf(resolvedNext.toString())
      if (!nextSyntax.ok) {
        return buildResult({
          inputUrl,
          finalUrl: currentUrl.toString(),
          target: initialTarget,
          finalTarget: currentTarget,
          fetchStatus: nextSyntax.kind,
          extractionMethod: "none",
          httpStatus: response.status,
          contentType: null,
          redirectChain,
        })
      }

      // Record syntactically valid redirect destination host in the chain BEFORE
      // DNS/hop-limit exits so lookalike and suspicious-TLD signals are still
      // preserved even if the redirect target is unresolvable or exceeds hop cap.
      const nextDisplayHost = normalizeDisplayHostname(nextSyntax.hostname)
      if (redirectChain[redirectChain.length - 1] !== nextDisplayHost) {
        redirectChain.push(nextDisplayHost)
      }

      const remainingForDns = deadlineMs - Date.now()
      if (remainingForDns <= 0) {
        return buildResult({
          inputUrl,
          finalUrl: currentUrl.toString(),
          target: initialTarget,
          finalTarget: currentTarget,
          fetchStatus: "timeout",
          extractionMethod: "none",
          httpStatus: response.status,
          contentType: null,
          redirectChain,
        })
      }

      const nextDns = await resolveAndValidatePublicHost(nextSyntax.hostname, dnsLookup, remainingForDns)
      if (!nextDns.ok) {
        return buildResult({
          inputUrl,
          finalUrl: currentUrl.toString(),
          target: initialTarget,
          finalTarget: currentTarget,
          fetchStatus: nextDns.kind,
          extractionMethod: "none",
          httpStatus: response.status,
          contentType: null,
          redirectChain,
        })
      }

      hops += 1
      if (hops > maxRedirects) {
        return buildResult({
          inputUrl,
          finalUrl: currentUrl.toString(),
          target: initialTarget,
          finalTarget: currentTarget,
          fetchStatus: "too_many_redirects",
          extractionMethod: "none",
          httpStatus: response.status,
          contentType: null,
          redirectChain,
        })
      }

      if (currentTarget && isMetaPlatform(currentTarget.platform) && isMetaLoginRedirectUrl(nextSyntax.url)) {
        return buildResult({
          inputUrl,
          finalUrl: currentUrl.toString(),
          target: initialTarget,
          finalTarget: currentTarget,
          fetchStatus: "login_wall",
          extractionMethod: "none",
          httpStatus: response.status,
          contentType: null,
          redirectChain,
        })
      }

      currentUrl = nextSyntax.url
      currentHostname = nextSyntax.hostname
      currentValidatedAddresses = nextDns.addresses
      currentTarget = classifyLinkTarget(currentUrl.toString())

      if (
        currentTarget &&
        !currentTarget.isShortener &&
        (currentTarget.platform === "x" || currentTarget.platform === "tiktok" || currentTarget.platform === "youtube")
      ) {
        const oembed = await tryOfficialOembedExtraction({
          platform: currentTarget.platform,
          targetUrl: currentUrl,
          dnsLookup,
          fetchImpl,
          deadlineMs,
          maxBytes,
        })
        if (oembed.ok) {
          const entities = extractEntitiesFromInspectedText(
            oembed.payload.fullEntityText,
            [],
            currentTarget.displayHostname
          )
          return buildResult({
            inputUrl,
            finalUrl: currentUrl.toString(),
            target: initialTarget,
            finalTarget: currentTarget,
            fetchStatus: "ok",
            extractionMethod: "oembed",
            httpStatus: oembed.httpStatus,
            contentType: oembed.contentType,
            redirectChain,
            title: oembed.payload.title,
            description: null,
            siteName: oembed.payload.siteName,
            authorName: oembed.payload.authorName,
            authorUrl: oembed.payload.authorUrl,
            extractedText: oembed.payload.extractedText,
            entities,
          })
        }
      }

      continue
    }

    finalResponse = response
    break
  }

  const effectivePlatform: LinkPlatform = currentTarget?.platform ?? "website"
  const httpStatus = finalResponse.status
  const contentType = normalizeContentType(finalResponse.headers.get("content-type"))

  if (
    isMetaPlatform(effectivePlatform) &&
    (httpStatus === 400 || httpStatus === 401 || httpStatus === 403 || httpStatus === 429)
  ) {
    await cancelResponseBodySafely(finalResponse)
    return buildResult({
      inputUrl,
      finalUrl: currentUrl.toString(),
      target: initialTarget,
      finalTarget: currentTarget,
      fetchStatus: "login_wall",
      extractionMethod: "none",
      httpStatus,
      contentType,
      redirectChain,
    })
  }

  if (!finalResponse.ok) {
    await cancelResponseBodySafely(finalResponse)
    return buildResult({
      inputUrl,
      finalUrl: currentUrl.toString(),
      target: initialTarget,
      finalTarget: currentTarget,
      fetchStatus: "http_error",
      extractionMethod: "none",
      httpStatus,
      contentType,
      redirectChain,
    })
  }

  if (!contentType || !ALLOWED_CONTENT_TYPES.has(contentType)) {
    await cancelResponseBodySafely(finalResponse)
    return buildResult({
      inputUrl,
      finalUrl: currentUrl.toString(),
      target: initialTarget,
      finalTarget: currentTarget,
      fetchStatus: "unsupported_content_type",
      extractionMethod: "none",
      httpStatus,
      contentType,
      redirectChain,
    })
  }

  const isHtmlContent = contentType === "text/html" || contentType === "application/xhtml+xml"
  const allowTruncate = isHtmlContent || contentType === "text/plain"
  const bodyResult = await readBoundedResponseText(finalResponse, maxBytes, deadlineMs, { allowTruncate })
  if (!bodyResult.ok) {
    return buildResult({
      inputUrl,
      finalUrl: currentUrl.toString(),
      target: initialTarget,
      finalTarget: currentTarget,
      fetchStatus: bodyResult.kind,
      extractionMethod: "none",
      httpStatus,
      contentType,
      redirectChain,
    })
  }

  const rawBody = bodyResult.truncated ? sanitizeTruncatedBoundary(bodyResult.text, isHtmlContent) : bodyResult.text
  const pageDisplayHost = currentTarget?.displayHostname ?? normalizeDisplayHostname(currentUrl.hostname)

  if (isHtmlContent) {
    const parsedDoc = parseHtmlDocument(rawBody, pageDisplayHost)

    if (isMetaPlatform(effectivePlatform) && isMetaLoginWallDocument(parsedDoc)) {
      return buildResult({
        inputUrl,
        finalUrl: currentUrl.toString(),
        target: initialTarget,
        finalTarget: currentTarget,
        fetchStatus: "login_wall",
        truncated: false,
        extractionMethod: "none",
        httpStatus,
        contentType,
        redirectChain,
      })
    }

    const entities = extractEntitiesFromInspectedText(parsedDoc.fullEntityText, parsedDoc.anchorUrls, pageDisplayHost)
    return buildResult({
      inputUrl,
      finalUrl: currentUrl.toString(),
      target: initialTarget,
      finalTarget: currentTarget,
      fetchStatus: "ok",
      truncated: bodyResult.truncated,
      extractionMethod: "html",
      httpStatus,
      contentType,
      redirectChain,
      title: parsedDoc.title,
      description: parsedDoc.description,
      siteName: parsedDoc.siteName,
      authorName: parsedDoc.authorName,
      extractedText: parsedDoc.extractedText,
      entities,
    })
  }

  if (contentType === "application/json") {
    const fullJsonText = extractTextFromJsonPayload(rawBody)
    const entities = extractEntitiesFromInspectedText(fullJsonText, [], pageDisplayHost)
    return buildResult({
      inputUrl,
      finalUrl: currentUrl.toString(),
      target: initialTarget,
      finalTarget: currentTarget,
      fetchStatus: "ok",
      truncated: false,
      extractionMethod: "json",
      httpStatus,
      contentType,
      redirectChain,
      extractedText: capText(fullJsonText, LINK_INSPECTOR_MAX_EXTRACTED_CHARS),
      entities,
    })
  }

  // `text/plain`
  const fullPlainText = normalizeExtractedWhitespace(rawBody)
  const entities = extractEntitiesFromInspectedText(fullPlainText, [], pageDisplayHost)
  return buildResult({
    inputUrl,
    finalUrl: currentUrl.toString(),
    target: initialTarget,
    finalTarget: currentTarget,
    fetchStatus: "ok",
    truncated: bodyResult.truncated,
    extractionMethod: "text",
    httpStatus,
    contentType,
    redirectChain,
    extractedText: capText(fullPlainText, LINK_INSPECTOR_MAX_EXTRACTED_CHARS),
    entities,
  })
}
