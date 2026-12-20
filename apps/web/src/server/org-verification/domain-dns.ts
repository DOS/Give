import "server-only"

import { randomBytes, timingSafeEqual } from "node:crypto"
import { resolveTxt } from "node:dns/promises"

import {
  buildDomainVerificationTxtHost,
  DOMAIN_VERIFICATION_TOKEN_PREFIX,
  isValidDomainVerificationToken,
  normalizeOfficialDomain,
  type DomainVerificationResult,
} from "@/lib/org-verification"

export const DOMAIN_DNS_TIMEOUT_MS = 5_000

const MAX_DNS_TXT_RECORDS = 100
const MAX_DNS_TXT_CHUNKS_PER_RECORD = 32
const MAX_DNS_TXT_RECORD_CHARS = 512

export type ResolveTxtFn = (hostname: string) => Promise<string[][]>

export interface VerifyDomainDnsOptions {
  timeoutMs?: number
  resolveTxtImpl?: ResolveTxtFn
  now?: () => Date
}

class DnsTimeoutError extends Error {
  constructor() {
    super("DNS TXT lookup timed out")
    this.name = "DnsTimeoutError"
  }
}

/**
 * Generates a cryptographically random Give domain ownership TXT verification
 * token (`give-verify-<32 lowercase hex chars>`, 128 bits of entropy).
 */
export function generateDomainVerificationToken(): string {
  return `${DOMAIN_VERIFICATION_TOKEN_PREFIX}${randomBytes(16).toString("hex")}`
}

function safeTokenEquals(candidate: string, expectedToken: string): boolean {
  if (candidate.length !== expectedToken.length) return false
  const candidateBuf = Buffer.from(candidate, "utf8")
  const expectedBuf = Buffer.from(expectedToken, "utf8")
  if (candidateBuf.length !== expectedBuf.length) return false
  return timingSafeEqual(candidateBuf, expectedBuf)
}

function extractErrorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null
  const code = (error as { code?: unknown }).code
  return typeof code === "string" ? code.toUpperCase() : null
}

async function resolveTxtWithTimeout(
  resolveTxtFn: ResolveTxtFn,
  hostname: string,
  timeoutMs: number
): Promise<string[][]> {
  let timerId: ReturnType<typeof setTimeout> | undefined
  const lookupPromise = Promise.resolve().then(() => resolveTxtFn(hostname))

  // Prevent unhandled rejection if timeout settles first and DNS rejects later.
  lookupPromise.catch(() => {})

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timerId = setTimeout(() => {
      reject(new DnsTimeoutError())
    }, timeoutMs)
  })

  try {
    return await Promise.race([lookupPromise, timeoutPromise])
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId)
    }
  }
}

/**
 * Layer 2A Organization Verification: verifies ownership of an official domain
 * by resolving `_give-verification.<domain>` DNS TXT records and checking for
 * an exact match against a `give-verify-<32-hex>` token.
 *
 * Security & resilience invariants:
 * - Strictly validates both domain and token BEFORE any DNS query.
 * - Joins multi-chunk TXT strings cleanly and compares using constant-time equality.
 * - Enforces a 5s timeout with guaranteed timer cleanup and unhandled-rejection suppression.
 * - Fail-open: maps `ENOTFOUND`/`ENODATA` -> `not_found`, timeout -> `timeout`,
 *   transient DNS errors -> `unavailable`, and never logs or echoes raw tokens.
 */
export async function verifyDomainDnsTxt(
  rawDomain: string | null | undefined,
  expectedToken: string | null | undefined,
  options: VerifyDomainDnsOptions = {}
): Promise<DomainVerificationResult> {
  const domain = normalizeOfficialDomain(rawDomain)
  const txtHost = domain ? buildDomainVerificationTxtHost(domain) : null
  if (!domain || !txtHost || !isValidDomainVerificationToken(expectedToken)) {
    return { status: "invalid_input" }
  }
  const token = expectedToken as string

  const resolveTxtFn = options.resolveTxtImpl ?? resolveTxt
  const timeoutMs =
    typeof options.timeoutMs === "number" && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : DOMAIN_DNS_TIMEOUT_MS

  try {
    const records = await resolveTxtWithTimeout(resolveTxtFn, txtHost, timeoutMs)
    if (!Array.isArray(records)) {
      return { status: "not_found", domain, txtHost }
    }

    const recordLimit = Math.min(records.length, MAX_DNS_TXT_RECORDS)
    for (let i = 0; i < recordLimit; i += 1) {
      const chunks = records[i]
      if (!Array.isArray(chunks)) continue
      if (chunks.length > MAX_DNS_TXT_CHUNKS_PER_RECORD) continue

      let joined = ""
      let validChunks = true
      for (const chunk of chunks) {
        if (typeof chunk !== "string") {
          validChunks = false
          break
        }
        joined += chunk
        if (joined.length > MAX_DNS_TXT_RECORD_CHARS) {
          validChunks = false
          break
        }
      }
      if (!validChunks) continue

      const candidate = joined.trim()
      if (safeTokenEquals(candidate, token)) {
        return {
          status: "verified",
          domain,
          txtHost,
          verifiedAtIso: (options.now?.() ?? new Date()).toISOString(),
        }
      }
    }

    return { status: "not_found", domain, txtHost }
  } catch (error) {
    if (error instanceof DnsTimeoutError) {
      return { status: "timeout", domain, txtHost }
    }
    const code = extractErrorCode(error)
    if (code === "ETIMEOUT") {
      return { status: "timeout", domain, txtHost }
    }
    if (code === "ENOTFOUND" || code === "ENODATA") {
      return { status: "not_found", domain, txtHost }
    }
    return { status: "unavailable", domain, txtHost }
  }
}
