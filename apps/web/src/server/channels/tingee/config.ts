import "server-only"

import { isTechcombankBin, isTingeeLinkableBankBin, isVietinBankBin, TINGEE_ACB_BIN, TINGEE_BAOKIM_CODE } from "./banks"

/**
 * Fail-closed server configuration for Tingee Open API v1 and webhooks
 * (docs/research/tingee.md §§5, 6, 8). Never log or serialize secretToken or
 * webhookSecret into error messages.
 */

export const DEFAULT_TINGEE_API_BASE_URL = "https://open-api.tingee.vn"
export const DEFAULT_TINGEE_WEBHOOK_MAX_BODY_BYTES = 65_536
export const MIN_TINGEE_WEBHOOK_MAX_BODY_BYTES = 1_024
/** Matches give.inbound_events.payload 1 MiB ceiling. */
export const MAX_TINGEE_WEBHOOK_MAX_BODY_BYTES = 1_048_576
export const DEFAULT_TINGEE_ENABLED_BANKS = TINGEE_ACB_BIN

export type TingeeConfigErrorCode =
  | "TINGEE_CONFIG_MISSING_CLIENT_ID"
  | "TINGEE_CONFIG_MISSING_SECRET_TOKEN"
  | "TINGEE_CONFIG_INVALID_BASE_URL"
  | "TINGEE_CONFIG_INVALID_MAX_BODY_BYTES"
  | "TINGEE_CONFIG_INVALID_ENABLED_BANKS"
  | "TINGEE_CONFIG_INVALID_MERCHANT_ID"
  | "TINGEE_CONFIG_INVALID_SHOP_ID"
  | "TINGEE_CONFIG_INVALID_AUTO_PROVISION"

export class TingeeConfigError extends Error {
  constructor(
    public readonly code: TingeeConfigErrorCode,
    public readonly variable: string
  ) {
    super(`${code} (${variable})`)
    this.name = "TingeeConfigError"
  }
}

export interface TingeeConfig {
  apiBaseUrl: string
  clientId: string
  secretToken: string
  webhookSecret: string
  webhookVerifySecret: string
  /** Optional separate Client ID for Tingee webhook URL-validation challenges (2-key portal model). */
  webhookVerifyClientId?: string
  webhookMaxBodyBytes: number
  /** Gates new organizer bank-link onboarding (Phase 2); active links continue reconciling. */
  enabledBankBins: ReadonlySet<string>
  /** Optional default numeric Tingee merchantId (Master Merchant sub-merchant or configured merchant). */
  merchantId?: number
  /** Optional default numeric Tingee shopId for bank-link sessions. */
  shopId?: number
  /**
   * Auto-provision an isolated Tingee sub-merchant per verified organizer when
   * they do not yet hold a `tingee_merchant_id`. Defaults to `true` iff
   * `TINGEE_MERCHANT_ID` is unset; explicit `TINGEE_AUTO_PROVISION_SUB_MERCHANT`
   * (`"true"`/`"1"` or `"false"`/`"0"`) overrides the default.
   */
  autoProvisionSubMerchant: boolean
}

export type EnvSource = Readonly<Record<string, string | undefined>>

function parseApiBaseUrl(raw: string | undefined): string {
  const candidate = (raw ?? "").trim() || DEFAULT_TINGEE_API_BASE_URL
  let parsed: URL
  try {
    parsed = new URL(candidate)
  } catch {
    throw new TingeeConfigError("TINGEE_CONFIG_INVALID_BASE_URL", "TINGEE_API_BASE_URL")
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new TingeeConfigError("TINGEE_CONFIG_INVALID_BASE_URL", "TINGEE_API_BASE_URL")
  }
  return candidate.replace(/\/+$/, "")
}

function parseMaxBodyBytes(raw: string | undefined): number {
  const trimmed = (raw ?? "").trim()
  if (trimmed === "") return DEFAULT_TINGEE_WEBHOOK_MAX_BODY_BYTES
  if (!/^\d+$/.test(trimmed)) {
    throw new TingeeConfigError("TINGEE_CONFIG_INVALID_MAX_BODY_BYTES", "TINGEE_WEBHOOK_MAX_BODY_BYTES")
  }
  const value = Number(trimmed)
  if (
    !Number.isSafeInteger(value) ||
    value < MIN_TINGEE_WEBHOOK_MAX_BODY_BYTES ||
    value > MAX_TINGEE_WEBHOOK_MAX_BODY_BYTES
  ) {
    throw new TingeeConfigError("TINGEE_CONFIG_INVALID_MAX_BODY_BYTES", "TINGEE_WEBHOOK_MAX_BODY_BYTES")
  }
  return value
}

function parseEnabledBanks(raw: string | undefined): ReadonlySet<string> {
  const source = (raw ?? "").trim() || DEFAULT_TINGEE_ENABLED_BANKS
  const items = source
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "")
  if (items.length === 0) {
    throw new TingeeConfigError("TINGEE_CONFIG_INVALID_ENABLED_BANKS", "TINGEE_ENABLED_BANKS")
  }
  const bins = new Set<string>()
  for (const bin of items) {
    if (
      bin.toUpperCase() === TINGEE_BAOKIM_CODE ||
      isTechcombankBin(bin) ||
      isVietinBankBin(bin) ||
      !isTingeeLinkableBankBin(bin)
    ) {
      throw new TingeeConfigError("TINGEE_CONFIG_INVALID_ENABLED_BANKS", "TINGEE_ENABLED_BANKS")
    }
    bins.add(bin)
  }
  return bins
}

function parseOptionalPositiveInt(
  raw: string | undefined,
  code: "TINGEE_CONFIG_INVALID_MERCHANT_ID" | "TINGEE_CONFIG_INVALID_SHOP_ID",
  variable: string
): number | undefined {
  const trimmed = (raw ?? "").trim()
  if (trimmed === "") return undefined
  if (!/^\d+$/.test(trimmed)) {
    throw new TingeeConfigError(code, variable)
  }
  const value = Number(trimmed)
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new TingeeConfigError(code, variable)
  }
  return value
}

function parseAutoProvisionSubMerchant(raw: string | undefined, merchantId: number | undefined): boolean {
  const normalized = (raw ?? "").trim().toLowerCase()
  if (normalized === "") return merchantId === undefined
  if (normalized === "true" || normalized === "1") return true
  if (normalized === "false" || normalized === "0") return false
  throw new TingeeConfigError("TINGEE_CONFIG_INVALID_AUTO_PROVISION", "TINGEE_AUTO_PROVISION_SUB_MERCHANT")
}

export function loadTingeeConfig(env: EnvSource = process.env): TingeeConfig {
  const apiBaseUrl = parseApiBaseUrl(env.TINGEE_API_BASE_URL)
  const clientId = (env.TINGEE_CLIENT_ID ?? "").trim()
  if (clientId === "") {
    throw new TingeeConfigError("TINGEE_CONFIG_MISSING_CLIENT_ID", "TINGEE_CLIENT_ID")
  }
  const secretToken = (env.TINGEE_SECRET_TOKEN ?? "").trim()
  if (secretToken === "") {
    throw new TingeeConfigError("TINGEE_CONFIG_MISSING_SECRET_TOKEN", "TINGEE_SECRET_TOKEN")
  }
  const explicitWebhookSecret = (env.TINGEE_WEBHOOK_SECRET ?? "").trim()
  const webhookSecret = explicitWebhookSecret !== "" ? explicitWebhookSecret : secretToken
  const explicitVerifySecret = (env.TINGEE_WEBHOOK_VERIFY_SECRET ?? "").trim()
  const webhookVerifySecret = explicitVerifySecret !== "" ? explicitVerifySecret : webhookSecret
  const explicitVerifyClientId = (env.TINGEE_WEBHOOK_VERIFY_CLIENT_ID ?? "").trim()
  const webhookVerifyClientId = explicitVerifyClientId !== "" ? explicitVerifyClientId : undefined
  const webhookMaxBodyBytes = parseMaxBodyBytes(env.TINGEE_WEBHOOK_MAX_BODY_BYTES)
  const enabledBankBins = parseEnabledBanks(env.TINGEE_ENABLED_BANKS)
  const merchantId = parseOptionalPositiveInt(
    env.TINGEE_MERCHANT_ID,
    "TINGEE_CONFIG_INVALID_MERCHANT_ID",
    "TINGEE_MERCHANT_ID"
  )
  const shopId = parseOptionalPositiveInt(env.TINGEE_SHOP_ID, "TINGEE_CONFIG_INVALID_SHOP_ID", "TINGEE_SHOP_ID")
  const autoProvisionSubMerchant = parseAutoProvisionSubMerchant(env.TINGEE_AUTO_PROVISION_SUB_MERCHANT, merchantId)

  return {
    apiBaseUrl,
    clientId,
    secretToken,
    webhookSecret,
    webhookVerifySecret,
    ...(webhookVerifyClientId !== undefined ? { webhookVerifyClientId } : {}),
    webhookMaxBodyBytes,
    enabledBankBins,
    ...(merchantId !== undefined ? { merchantId } : {}),
    ...(shopId !== undefined ? { shopId } : {}),
    autoProvisionSubMerchant,
  }
}

/**
 * True when required Tingee credentials and valid config values are present.
 * Allows Give to degrade gracefully when TINGEE_* env vars are unset.
 */
export function isTingeeConfigured(env: EnvSource = process.env): boolean {
  const clientId = (env.TINGEE_CLIENT_ID ?? "").trim()
  const secretToken = (env.TINGEE_SECRET_TOKEN ?? "").trim()
  if (clientId === "" || secretToken === "") return false
  try {
    loadTingeeConfig(env)
    return true
  } catch {
    return false
  }
}

export function isTingeeBankEnabled(bankBin: string, config: Pick<TingeeConfig, "enabledBankBins">): boolean {
  const trimmed = bankBin.trim()
  return isTingeeLinkableBankBin(trimmed) && config.enabledBankBins.has(trimmed)
}
