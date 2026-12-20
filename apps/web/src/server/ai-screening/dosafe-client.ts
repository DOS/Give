import "server-only"

import { createHash } from "node:crypto"
import { z } from "zod"

import {
  dosafeBankCodeFromBin,
  maskBankAccountForDisplay,
  maskPhoneForDisplay,
  type DosafeEntityVerdict,
} from "@/lib/ai-screening/types"
import {
  DOSAFE_DOC_FORGERY_ALLOWED_MIMES,
  DOSAFE_DOC_FORGERY_MAX_BYTES,
  parseDosafeDocForgeryResponse,
  type DosafeDocForgeryResult,
} from "@/lib/dosafe-doc-forgery"
import { detectImageType } from "@/lib/media"

export const DEFAULT_DOSAFE_API_BASE_URL = "https://api.dos.ai/v1/dosafe"
export const DOSAFE_TIMEOUT_MS = 4_500
/** Extended timeout for VLM cold start on `POST /detect-doc-forgery`. */
export const DOSAFE_DOC_FORGERY_TIMEOUT_MS = 45_000

const ALLOWED_DOSAFE_HOST_RE = /^(?:[a-z0-9-]+\.)?dos\.ai$/i

export type DosafeEntityType =
  "phone" | "bank_account" | "organization" | "facebook" | "telegram" | "email" | "domain" | "url"

export type DosafeCallResult =
  { status: "ok"; verdict: DosafeEntityVerdict } | { status: "rate_limited" | "unavailable" | "skipped" }

export interface DosafeCheckOptions {
  skipWebSearch?: boolean
  clientIdSeed?: string
  timeoutMs?: number
  baseUrlOverride?: string
  fetchImpl?: typeof fetch
}

const DosafeRiskLevelSchema = z.enum(["safe", "low", "medium", "high", "critical"])

const DosafeRawResponseSchema = z.object({
  entityType: z.string().optional(),
  entityId: z.string().optional(),
  riskScore: z.number().finite().min(0).max(100),
  riskLevel: DosafeRiskLevelSchema,
  flagged: z.boolean().default(false),
  signals: z.array(z.string()).optional(),
  riskSignals: z.array(z.string()).optional(),
  categories: z.array(z.string()).default([]),
  sources: z.array(z.string()).default([]),
  clusterLinked: z.boolean().default(false),
  summary: z.string().optional(),
})

/**
 * Validates and normalizes the DOSafe API base URL. Strictly requires `https:`
 * and a `dos.ai` (or subdomain) host with no embedded credentials or query
 * string to prevent SSRF if an environment variable is misconfigured.
 */
export function resolveDosafeBaseUrl(override?: string): string | null {
  const raw = (override ?? process.env.DOSAFE_API_BASE_URL ?? DEFAULT_DOSAFE_API_BASE_URL).trim()
  if (!raw) return null
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== "https:") return null
    if (parsed.username || parsed.password) return null
    if (parsed.search || parsed.hash) return null
    if (parsed.port && parsed.port !== "443") return null
    if (!ALLOWED_DOSAFE_HOST_RE.test(parsed.hostname)) return null
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "")
  } catch {
    return null
  }
}

/**
 * Computes a deterministic, non-reversible client identifier hash for anonymous
 * DOSafe gateway fallback headers so raw IPs or user IDs are never sent.
 */
export function hashDosafeClientId(seed?: string): string {
  const material = seed?.trim() || "give-web-anonymous"
  return createHash("sha256").update(`give:dosafe-client:${material}`).digest("hex").slice(0, 32)
}

/**
 * Builds auth headers following the DOSafe API priority order:
 * 1. `DOSAFE_INTERNAL_API_KEY` -> `Authorization: Bearer <key>`
 * 2. `DOSAFE_API_KEY` -> `X-Api-Key: <key>`
 * 3. Anonymous web fallback -> `X-Client-Type: web` + `X-Client-ID: <hash>`
 */
export function buildDosafeAuthHeaders(clientIdSeed?: string): Record<string, string> {
  const internalKey = process.env.DOSAFE_INTERNAL_API_KEY?.trim()
  if (internalKey) {
    return { Authorization: `Bearer ${internalKey}` }
  }
  const apiKey = process.env.DOSAFE_API_KEY?.trim()
  if (apiKey) {
    return { "X-Api-Key": apiKey }
  }
  return {
    "X-Client-Type": "web",
    "X-Client-ID": hashDosafeClientId(clientIdSeed),
  }
}

/**
 * Formats a Vietnamese bank account for DOSafe `bank_account` lookup:
 * `BANK_CODE:ACCOUNT_NUMBER` when the code is known (direct code or NAPAS BIN
 * mapping), otherwise the normalized alphanumeric account number.
 */
export function formatDosafeBankAccountEntityId(
  accountNumber: string,
  bankCode?: string | null,
  bankBin?: string | null
): string {
  const normalizedNum = accountNumber.replace(/[\s.-]/g, "").toUpperCase()
  const resolvedCode = (bankCode?.trim().toUpperCase() || dosafeBankCodeFromBin(bankBin) || "").replace(
    /[^A-Z0-9]/g,
    ""
  )
  return resolvedCode ? `${resolvedCode}:${normalizedNum}` : normalizedNum
}

/**
 * Redacts raw entity identifiers before placing them into returned verdicts so
 * full phone numbers, bank accounts, emails, or tokenized URLs are never echoed.
 */
export function maskDosafeEntityId(entityType: DosafeEntityType, entityId: string): string {
  const trimmed = entityId.trim()
  if (!trimmed) return "****"

  if (entityType === "phone") {
    return maskPhoneForDisplay(trimmed)
  }

  if (entityType === "bank_account") {
    const colonIdx = trimmed.indexOf(":")
    if (colonIdx > 0) {
      const code = trimmed.slice(0, colonIdx).toUpperCase()
      const account = trimmed.slice(colonIdx + 1)
      return `${code}:${maskBankAccountForDisplay(account)}`
    }
    return maskBankAccountForDisplay(trimmed)
  }

  if (entityType === "email") {
    const [local, domain] = trimmed.split("@")
    if (!local || !domain) return "****"
    const visible = local.slice(0, 1)
    return `${visible}***@${domain.toLowerCase()}`
  }

  if (entityType === "url") {
    try {
      const parsed = new URL(trimmed)
      const path = parsed.pathname.length > 32 ? `${parsed.pathname.slice(0, 32)}…` : parsed.pathname
      return `${parsed.hostname}${path === "/" ? "" : path}`
    } catch {
      return trimmed.slice(0, 48)
    }
  }

  return trimmed.length > 64 ? `${trimmed.slice(0, 61)}...` : trimmed
}

function parseVerdict(rawJson: unknown, entityType: DosafeEntityType, entityId: string): DosafeEntityVerdict | null {
  const parsed = DosafeRawResponseSchema.safeParse(rawJson)
  if (!parsed.success) return null
  const data = parsed.data
  const mergedSignals = [...new Set([...(data.signals ?? []), ...(data.riskSignals ?? [])])]
  return {
    entityType: data.entityType || entityType,
    entityIdMasked: maskDosafeEntityId(entityType, entityId),
    riskScore: Math.round(data.riskScore),
    riskLevel: data.riskLevel,
    flagged: data.flagged,
    categories: [...new Set(data.categories)],
    sources: [...new Set(data.sources)],
    signals: mergedSignals,
    clusterLinked: data.clusterLinked,
    summary: data.summary ? data.summary.slice(0, 400) : undefined,
  }
}

async function postDosafeJson(
  endpoint: "/check" | "/url-check",
  payload: Record<string, unknown>,
  entityType: DosafeEntityType,
  entityId: string,
  opts: DosafeCheckOptions = {}
): Promise<DosafeCallResult> {
  const baseUrl = resolveDosafeBaseUrl(opts.baseUrlOverride)
  if (!baseUrl) {
    return { status: "unavailable" }
  }

  const fetchFn = opts.fetchImpl ?? fetch
  const timeoutMs = opts.timeoutMs ?? DOSAFE_TIMEOUT_MS

  try {
    const res = await fetchFn(`${baseUrl}${endpoint}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...buildDosafeAuthHeaders(opts.clientIdSeed),
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    })

    if (res.status === 429) {
      return { status: "rate_limited" }
    }
    if (!res.ok) {
      return { status: "unavailable" }
    }

    const json: unknown = await res.json()
    const verdict = parseVerdict(json, entityType, entityId)
    if (!verdict) {
      return { status: "unavailable" }
    }
    return { status: "ok", verdict }
  } catch {
    return { status: "unavailable" }
  }
}

/**
 * Checks a single entity (`phone`, `bank_account`, `organization`, `facebook`,
 * `telegram`, `email`, `domain`, `url`) via `POST /check` on the DOSafe Go
 * Gateway. Fail-open: never throws unhandled exceptions.
 */
export async function checkDosafeEntity(
  entityType: DosafeEntityType,
  entityId: string,
  opts: DosafeCheckOptions = {}
): Promise<DosafeCallResult> {
  const trimmed = entityId.trim()
  if (!trimmed) {
    return { status: "skipped" }
  }

  return postDosafeJson(
    "/check",
    {
      entityType,
      entityId: trimmed,
      skipWebSearch: opts.skipWebSearch ?? false,
    },
    entityType,
    trimmed,
    opts
  )
}

const IPV4_LITERAL_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/

function isDisallowedTargetHost(rawHostname: string): boolean {
  const host = rawHostname.toLowerCase().replace(/\.$/, "")
  if (!host) return true

  // Reject IPv6 literals, IPv4-mapped IPv6 literals, and bracketed hosts
  if (host.startsWith("[") || host.includes(":")) return true

  // Reject bare single-label hostnames (e.g. `localhost`, `metadata`, `intranet`)
  if (!host.includes(".")) return true

  // Reject reserved local / internal host suffixes
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa")
  ) {
    return true
  }

  // Reject loopback, RFC 1918 private, link-local, CGNAT, and multicast/reserved IPv4 literals
  const ipv4Match = IPV4_LITERAL_RE.exec(host)
  if (ipv4Match) {
    const a = Number(ipv4Match[1])
    const b = Number(ipv4Match[2])
    const c = Number(ipv4Match[3])
    const d = Number(ipv4Match[4])
    if (a > 255 || b > 255 || c > 255 || d > 255) return true
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true
    if (a === 169 && b === 254) return true
    if (a === 192 && b === 168) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 100 && b >= 64 && b <= 127) return true
  }

  return false
}

/**
 * Checks a public HTTP(S) URL via `POST /url-check` on the DOSafe Go Gateway.
 * Rejects non-HTTP(S), credentialed, loopback, private, link-local, CGNAT,
 * IPv6/IPv4-mapped, and bare single-label host URLs cleanly as `skipped`
 * without making an outbound request. Fail-open: never throws.
 */
export async function checkDosafeUrl(url: string, opts: DosafeCheckOptions = {}): Promise<DosafeCallResult> {
  const trimmed = url.trim()
  if (!trimmed) return { status: "skipped" }

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { status: "skipped" }
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { status: "skipped" }
  }
  if (parsed.username || parsed.password) {
    return { status: "skipped" }
  }
  if (isDisallowedTargetHost(parsed.hostname)) {
    return { status: "skipped" }
  }

  return postDosafeJson("/url-check", { url: parsed.toString() }, "url", parsed.toString(), opts)
}

export interface DosafeDocForgeryInput {
  bytes: Uint8Array
  filename: string
  mimeType: string
}

export interface DosafeDocForgeryOptions {
  clientIdSeed?: string
  timeoutMs?: number
  baseUrlOverride?: string
  fetchImpl?: typeof fetch
  signal?: AbortSignal
}

export type DosafeDocForgeryCallResult =
  { status: "ok"; result: DosafeDocForgeryResult } | { status: "rate_limited" | "timeout" | "unavailable" | "skipped" }

function isDosafeTimeoutError(error: unknown, timeoutSignal: AbortSignal): boolean {
  if (timeoutSignal.aborted) return true
  return typeof error === "object" && error !== null && (error as { name?: unknown }).name === "TimeoutError"
}

function sanitizeUploadFilename(rawFilename: string, ext: string): string {
  const base = rawFilename
    .replace(/^.*[\\/]/, "")
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
  return `${base || "receipt"}.${ext}`
}

/**
 * Sends a receipt or bank voucher image to `POST ${baseUrl}/detect-doc-forgery`
 * as `multipart/form-data` (field `file`).
 *
 * Security & resilience invariants:
 * - Validates image size (`1..10 MB`) and JPEG/PNG/WebP magic bytes BEFORE any
 *   outbound request (`skipped` on invalid/oversized payloads).
 * - Enforces strict `https://*.dos.ai` SSRF allowlist via `resolveDosafeBaseUrl`.
 * - Never logs raw image bytes or API keys; never throws unhandled exceptions.
 */
export async function detectDosafeDocForgery(
  input: DosafeDocForgeryInput,
  options: DosafeDocForgeryOptions = {}
): Promise<DosafeDocForgeryCallResult> {
  if (!input.bytes || input.bytes.byteLength < 1 || input.bytes.byteLength > DOSAFE_DOC_FORGERY_MAX_BYTES) {
    return { status: "skipped" }
  }

  const detected = detectImageType(input.bytes)
  if (!detected || !(DOSAFE_DOC_FORGERY_ALLOWED_MIMES as readonly string[]).includes(detected.mime)) {
    return { status: "skipped" }
  }

  const baseUrl = resolveDosafeBaseUrl(options.baseUrlOverride)
  if (!baseUrl) {
    return { status: "unavailable" }
  }

  const fetchFn = options.fetchImpl ?? fetch
  const timeoutMs =
    typeof options.timeoutMs === "number" && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : DOSAFE_DOC_FORGERY_TIMEOUT_MS

  const timeoutSignal = AbortSignal.timeout(timeoutMs)
  const signal = options.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal

  const safeBytes = new Uint8Array(input.bytes.byteLength)
  safeBytes.set(input.bytes)
  const formData = new FormData()
  formData.append(
    "file",
    new Blob([safeBytes], { type: detected.mime }),
    sanitizeUploadFilename(input.filename || "receipt", detected.ext)
  )

  try {
    const res = await fetchFn(`${baseUrl}/detect-doc-forgery`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        ...buildDosafeAuthHeaders(options.clientIdSeed),
      },
      body: formData,
      signal,
    })

    if (res.status === 429) {
      return { status: "rate_limited" }
    }
    if (res.status === 408 || res.status === 504) {
      return { status: "timeout" }
    }
    if (!res.ok) {
      return { status: "unavailable" }
    }

    const json: unknown = await res.json()
    const parsed = parseDosafeDocForgeryResponse(json)
    if (!parsed) {
      return { status: "unavailable" }
    }

    return { status: "ok", result: parsed }
  } catch (error) {
    if (isDosafeTimeoutError(error, timeoutSignal)) {
      return { status: "timeout" }
    }
    return { status: "unavailable" }
  }
}
