import "server-only"

import { detectImageType } from "@/lib/media"
import {
  buildOrgLicenseVerificationReport,
  ORG_LICENSE_ALLOWED_MIMES,
  ORG_LICENSE_MAX_UPLOAD_BYTES,
  type OrgLicenseVerificationReport,
} from "@/lib/org-verification"
import {
  detectDosafeDocForgery,
  type DosafeDocForgeryCallResult,
  type DosafeDocForgeryInput,
  type DosafeDocForgeryOptions,
} from "@/server/ai-screening/dosafe-client"

export interface VerifyOrgLicenseInput {
  bytes: Uint8Array
  /** User-supplied filename is ignored; outbound DOSafe upload uses `business-license.${ext}` from magic bytes. */
  filename?: string
  /** Browser-supplied Content-Type is ignored; magic-byte detection is authoritative. */
  mimeType?: string
}

export interface VerifyOrgLicenseOptions extends DosafeDocForgeryOptions {
  detectForgeryImpl?: (
    input: DosafeDocForgeryInput,
    options?: DosafeDocForgeryOptions
  ) => Promise<DosafeDocForgeryCallResult>
  now?: () => Date
}

/**
 * Layer 2B Organization Verification: validates an uploaded GPKD / QĐTL license
 * image (JPEG/PNG/WebP magic bytes, <= 4 MB), delegates tampering detection to
 * Give's existing DOSafe `POST /v1/dosafe/detect-doc-forgery` client ($0 AI
 * Gateway spend), and returns a client-safe Vietnamese screening report.
 *
 * Security & resilience invariants:
 * - Magic-byte validation + 4 MB cap enforced BEFORE any outbound DOSafe request.
 * - Fixed safe outbound filename (`business-license.${ext}`) derived solely from
 *   magic-byte detection so raw user filenames never reach multipart headers.
 * - Zero AI Gateway spend, zero raw image/PII logging, fail-open on all errors.
 */
export async function verifyOrgLicenseImage(
  input: VerifyOrgLicenseInput,
  options: VerifyOrgLicenseOptions = {}
): Promise<OrgLicenseVerificationReport> {
  const checkedAtIso = (options.now?.() ?? new Date()).toISOString()

  if (!input.bytes || input.bytes.byteLength < 1) {
    return buildOrgLicenseVerificationReport({
      serviceStatus: "invalid_file",
      dosafe: null,
      checkedAtIso,
      invalidFileReason: "empty",
    })
  }

  if (input.bytes.byteLength > ORG_LICENSE_MAX_UPLOAD_BYTES) {
    return buildOrgLicenseVerificationReport({
      serviceStatus: "invalid_file",
      dosafe: null,
      checkedAtIso,
      invalidFileReason: "too_large",
    })
  }

  const detected = detectImageType(input.bytes)
  if (!detected || !(ORG_LICENSE_ALLOWED_MIMES as readonly string[]).includes(detected.mime)) {
    return buildOrgLicenseVerificationReport({
      serviceStatus: "invalid_file",
      dosafe: null,
      checkedAtIso,
      invalidFileReason: "unsupported_format",
    })
  }

  const detectForgery = options.detectForgeryImpl ?? detectDosafeDocForgery
  const safeFilename = `business-license.${detected.ext}`

  let callResult: DosafeDocForgeryCallResult
  try {
    callResult = await detectForgery(
      {
        bytes: input.bytes,
        filename: safeFilename,
        mimeType: detected.mime,
      },
      {
        clientIdSeed: options.clientIdSeed,
        timeoutMs: options.timeoutMs,
        baseUrlOverride: options.baseUrlOverride,
        fetchImpl: options.fetchImpl,
        signal: options.signal,
      }
    )
  } catch {
    return buildOrgLicenseVerificationReport({
      serviceStatus: "unavailable",
      dosafe: null,
      checkedAtIso,
    })
  }

  if (callResult.status === "ok") {
    return buildOrgLicenseVerificationReport({
      serviceStatus: "ok",
      dosafe: callResult.result,
      checkedAtIso,
    })
  }

  return buildOrgLicenseVerificationReport({
    serviceStatus: callResult.status,
    dosafe: null,
    checkedAtIso,
  })
}
