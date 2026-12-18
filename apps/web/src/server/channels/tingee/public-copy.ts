import "server-only"

import {
  buildPublicTingeeRealtimeSummary,
  SAFE_MODE_TINGEE_SUMMARY,
  type PublicTingeeRealtimeSummary,
} from "@/lib/tingee-public-copy"

import { isTingeeConfigured, loadTingeeConfig, type EnvSource } from "./config"

/**
 * Resolves the live public Tingee realtime-reconciliation summary directly from
 * runtime environment variables (`isTingeeConfigured()` + `loadTingeeConfig()`).
 *
 * Pure in-memory read (zero I/O, zero build-time freezing) that fails closed to
 * `SAFE_MODE_TINGEE_SUMMARY` whenever Tingee is unconfigured or invalid.
 */
export function getPublicTingeeRealtimeSummary(env: EnvSource = process.env): PublicTingeeRealtimeSummary {
  if (!isTingeeConfigured(env)) {
    return SAFE_MODE_TINGEE_SUMMARY
  }

  try {
    const config = loadTingeeConfig(env)
    return buildPublicTingeeRealtimeSummary({
      configured: true,
      enabledBankBins: config.enabledBankBins,
    })
  } catch {
    return SAFE_MODE_TINGEE_SUMMARY
  }
}
