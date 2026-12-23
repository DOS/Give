/**
 * Pure, client-safe utilities, normalizers, name comparator, and Zod schemas
 * for Give.vn's 3-Layer Organization Verification engines (DOS/Give#1013).
 *
 * STRICT INVARIANTS:
 * - Zero `server-only`, `node:*`, `src/server/*`, `@/lib/supabase`, or `ai` imports.
 * - Safe to import from any `"use client"` component (verified by
 *   `apps/web/src/test/client-boundary.test.ts`).
 * - Pure zero-dependency helpers & types live in `./org-verification-pure` and
 *   are re-exported here for full backward compatibility (DOS/Give#1177).
 * - Never leaks raw PII or verification secrets in schemas/reports.
 */

import { z } from "zod"

import {
  DOSAFE_DOC_FORGERY_ALLOWED_MIMES,
  DosafeDocForgeryResultSchema,
  scrubDosafeDocForgeryText,
  type DosafeDocForgeryResult,
} from "@/lib/dosafe-doc-forgery"
import {
  ORG_LEGAL_NAME_MATCH_LEVELS,
  ORG_VERIFICATION_DISCLAIMER_VI,
  VIETNAMESE_TAX_CODE_RE,
} from "@/lib/org-verification-pure"

export * from "@/lib/org-verification-pure"

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Maximum GPKD / QĐTL upload size accepted by Give's Vercel Functions (4 MB). */
export const ORG_LICENSE_MAX_UPLOAD_BYTES = 4 * 1024 * 1024

export const ORG_LICENSE_ALLOWED_MIMES = DOSAFE_DOC_FORGERY_ALLOWED_MIMES
export type OrgLicenseMimeType = (typeof ORG_LICENSE_ALLOWED_MIMES)[number]

// ---------------------------------------------------------------------------
// Public Client-Safe Zod Schemas & Types
// ---------------------------------------------------------------------------

export const OrgLegalNameComparisonSchema = z.object({
  matchLevel: z.enum(ORG_LEGAL_NAME_MATCH_LEVELS),
  detailVi: z.string().min(1).max(400),
})

export const TaxLookupSnapshotSchema = z.object({
  taxCode: z.string().regex(VIETNAMESE_TAX_CODE_RE),
  officialName: z.string().min(1).max(300),
  internationalName: z.string().max(300).nullable(),
  shortName: z.string().max(160).nullable(),
  address: z.string().max(500).nullable(),
  taxStatus: z.string().max(200).nullable(),
  provider: z.literal("vietqr_business"),
  fetchedAtIso: z.string().min(1).max(64),
  legalNameComparison: OrgLegalNameComparisonSchema.optional(),
  bankAccountHolderComparison: OrgLegalNameComparisonSchema.optional(),
})

export const TaxLookupResultSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("found"),
    snapshot: TaxLookupSnapshotSchema,
  }),
  z.object({ status: z.literal("not_found") }),
  z.object({ status: z.literal("rate_limited") }),
  z.object({ status: z.literal("timeout") }),
  z.object({ status: z.literal("unavailable") }),
  z.object({ status: z.literal("invalid_tax_code") }),
])

export const DomainVerificationResultSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("verified"),
    domain: z.string().min(1).max(253),
    txtHost: z.string().min(1).max(253),
    verifiedAtIso: z.string().min(1).max(64),
  }),
  z.object({
    status: z.literal("not_found"),
    domain: z.string().min(1).max(253),
    txtHost: z.string().min(1).max(253),
  }),
  z.object({
    status: z.literal("timeout"),
    domain: z.string().min(1).max(253),
    txtHost: z.string().min(1).max(253),
  }),
  z.object({
    status: z.literal("unavailable"),
    domain: z.string().min(1).max(253),
    txtHost: z.string().min(1).max(253),
  }),
  z.object({
    status: z.literal("invalid_input"),
  }),
])

export const ORG_LICENSE_SERVICE_STATUSES = [
  "ok",
  "timeout",
  "rate_limited",
  "unavailable",
  "skipped",
  "invalid_file",
] as const
export type OrgLicenseServiceStatus = (typeof ORG_LICENSE_SERVICE_STATUSES)[number]

export const ORG_LICENSE_OVERALL_STATUSES = [
  "passed",
  "needs_review",
  "warning",
  "unavailable",
  "invalid_file",
] as const
export type OrgLicenseOverallStatus = (typeof ORG_LICENSE_OVERALL_STATUSES)[number]

export const ORG_LICENSE_TONES = ["brand", "warning", "danger", "neutral"] as const
export type OrgLicenseTone = (typeof ORG_LICENSE_TONES)[number]

export const ORG_LICENSE_CHECK_KEYS = ["file_validation", "authenticity"] as const
export type OrgLicenseCheckKey = (typeof ORG_LICENSE_CHECK_KEYS)[number]

export const ORG_LICENSE_CHECK_STATUSES = ["pass", "warn", "fail", "unknown"] as const
export type OrgLicenseCheckStatus = (typeof ORG_LICENSE_CHECK_STATUSES)[number]

export const OrgLicenseCheckItemSchema = z.object({
  key: z.enum(ORG_LICENSE_CHECK_KEYS),
  labelVi: z.string().min(1).max(120),
  status: z.enum(ORG_LICENSE_CHECK_STATUSES),
  detailVi: z.string().min(1).max(400),
})
export type OrgLicenseCheckItem = z.infer<typeof OrgLicenseCheckItemSchema>

export const OrgLicenseVerificationReportSchema = z.object({
  serviceStatus: z.enum(ORG_LICENSE_SERVICE_STATUSES),
  overallStatus: z.enum(ORG_LICENSE_OVERALL_STATUSES),
  tone: z.enum(ORG_LICENSE_TONES),
  badgeLabelVi: z.string().min(1).max(120),
  headlineVi: z.string().min(1).max(200),
  summaryVi: z.string().min(1).max(600),
  checks: z.array(OrgLicenseCheckItemSchema),
  dosafe: DosafeDocForgeryResultSchema.nullable(),
  checkedAtIso: z.string().min(1).max(64),
  disclaimerVi: z.string().min(1).max(600),
})
export type OrgLicenseVerificationReport = z.infer<typeof OrgLicenseVerificationReportSchema>

// ---------------------------------------------------------------------------
// Layer 2B Helper: Pure GPKD / QĐTL License Verification Report Builder
// ---------------------------------------------------------------------------

export type OrgLicenseInvalidFileReason = "empty" | "too_large" | "unsupported_format"

export interface BuildOrgLicenseReportInput {
  serviceStatus: OrgLicenseServiceStatus
  dosafe: DosafeDocForgeryResult | null
  checkedAtIso: string
  invalidFileReason?: OrgLicenseInvalidFileReason
}

function sanitizeDosafeResult(dosafe: DosafeDocForgeryResult): DosafeDocForgeryResult {
  const safeReasoningVi = scrubDosafeDocForgeryText(dosafe.reasoningVi, 600) || null
  const safeReasons: string[] = []
  for (const reason of dosafe.reasons) {
    const clean = scrubDosafeDocForgeryText(reason, 300)
    if (clean) safeReasons.push(clean)
  }
  return {
    ...dosafe,
    reasoningVi: safeReasoningVi,
    reasons: safeReasons,
  }
}

/**
 * Builds a deterministic, client-safe Vietnamese `OrgLicenseVerificationReport`
 * for an uploaded GPKD / QĐTL image from DOSafe's forgery screening result.
 */
export function buildOrgLicenseVerificationReport(input: BuildOrgLicenseReportInput): OrgLicenseVerificationReport {
  const { serviceStatus, checkedAtIso, invalidFileReason } = input

  if (serviceStatus === "invalid_file") {
    const fileDetailVi =
      invalidFileReason === "too_large"
        ? "Tệp ảnh giấy phép vượt quá giới hạn dung lượng 4 MB. Vui lòng nén hoặc chụp lại ảnh rõ nét dưới 4 MB."
        : invalidFileReason === "empty"
          ? "Tệp ảnh giấy phép bị trống. Vui lòng tải lên ảnh định dạng JPEG, PNG hoặc WebP."
          : "Định dạng ảnh giấy phép không hợp lệ (chỉ hỗ trợ ảnh gốc JPEG, PNG hoặc WebP theo magic bytes)."

    return {
      serviceStatus: "invalid_file",
      overallStatus: "invalid_file",
      tone: "warning",
      badgeLabelVi: "Tệp ảnh không hợp lệ",
      headlineVi: "Chưa thể kiểm tra ảnh giấy phép do tệp không đạt điều kiện",
      summaryVi: fileDetailVi,
      checks: [
        {
          key: "file_validation",
          labelVi: "Kiểm tra định dạng & dung lượng tệp",
          status: "fail",
          detailVi: fileDetailVi,
        },
      ],
      dosafe: null,
      checkedAtIso,
      disclaimerVi: ORG_VERIFICATION_DISCLAIMER_VI,
    }
  }

  const fileCheckPass: OrgLicenseCheckItem = {
    key: "file_validation",
    labelVi: "Kiểm tra định dạng & dung lượng tệp",
    status: "pass",
    detailVi: "Ảnh giấy phép đạt chuẩn định dạng (JPEG/PNG/WebP) và dung lượng ≤ 4 MB.",
  }

  const dosafe = serviceStatus === "ok" && input.dosafe ? sanitizeDosafeResult(input.dosafe) : null

  if (!dosafe) {
    const detailVi =
      serviceStatus === "rate_limited"
        ? "Hệ thống sàng lọc DOSafe đang tạm quá tải. Vui lòng thử lại sau ít phút hoặc chuyển kiểm duyệt thủ công hồ sơ gốc."
        : serviceStatus === "timeout"
          ? "Hệ thống sàng lọc DOSafe phản hồi quá thời gian chờ. Vui lòng thử lại sau ít phút hoặc kiểm duyệt thủ công hồ sơ gốc."
          : serviceStatus === "skipped"
            ? "Ảnh giấy phép chưa được gửi sàng lọc tự động qua DOSafe. Vui lòng kiểm duyệt thủ công hồ sơ gốc."
            : "Dịch vụ sàng lọc tính toàn vẹn ảnh giấy phép DOSafe tạm thời chưa sẵn sàng. Vui lòng kiểm duyệt thủ công hồ sơ gốc."

    const badgeLabelVi =
      serviceStatus === "rate_limited"
        ? "DOSafe tạm quá tải"
        : serviceStatus === "timeout"
          ? "DOSafe quá thời gian chờ"
          : serviceStatus === "skipped"
            ? "Chưa gửi sàng lọc DOSafe"
            : "DOSafe tạm gián đoạn"

    return {
      serviceStatus: serviceStatus === "ok" ? "unavailable" : serviceStatus,
      overallStatus: "unavailable",
      tone: "neutral",
      badgeLabelVi,
      headlineVi: "Chưa thể sàng lọc tự động ảnh giấy phép bằng DOSafe lúc này",
      summaryVi: detailVi,
      checks: [
        fileCheckPass,
        {
          key: "authenticity",
          labelVi: "Sàng lọc dấu hiệu chỉnh sửa (DOSafe)",
          status: "unknown",
          detailVi,
        },
      ],
      dosafe: null,
      checkedAtIso,
      disclaimerVi: ORG_VERIFICATION_DISCLAIMER_VI,
    }
  }

  if (dosafe.verdict === "PASS") {
    return {
      serviceStatus: "ok",
      overallStatus: "passed",
      tone: "brand",
      badgeLabelVi: "Chưa phát hiện dấu hiệu chỉnh sửa",
      headlineVi: "Ảnh giấy phép vượt qua bước sàng lọc toàn vẹn ban đầu",
      summaryVi:
        dosafe.reasoningVi ||
        "DOSafe chưa phát hiện dấu hiệu cắt ghép hay chỉnh sửa bất thường trên ảnh GPKD/QĐTL. Vẫn cần đối chiếu thông tin pháp lý trên bản gốc.",
      checks: [
        fileCheckPass,
        {
          key: "authenticity",
          labelVi: "Sàng lọc dấu hiệu chỉnh sửa (DOSafe)",
          status: "pass",
          detailVi: "Chưa phát hiện dấu hiệu cắt ghép hay chỉnh sửa bất thường trên ảnh giấy phép.",
        },
      ],
      dosafe,
      checkedAtIso,
      disclaimerVi: ORG_VERIFICATION_DISCLAIMER_VI,
    }
  }

  if (dosafe.verdict === "REVIEW") {
    const authDetailVi =
      dosafe.tamperRegions.length > 0
        ? `DOSafe ghi nhận ${dosafe.tamperRegions.length} vùng cần kiểm tra kỹ hơn trên ảnh giấy phép. Nên đối chiếu bản gốc hoặc yêu cầu ảnh chụp rõ nét hơn.`
        : "DOSafe ghi nhận dấu hiệu chưa chắc chắn trên ảnh giấy phép. Đội ngũ kiểm duyệt cần rà soát thủ công bản gốc."

    return {
      serviceStatus: "ok",
      overallStatus: "needs_review",
      tone: "warning",
      badgeLabelVi: "Cần kiểm duyệt kỹ",
      headlineVi: "Ảnh giấy phép cần được kiểm duyệt thủ công kỹ hơn",
      summaryVi: dosafe.reasoningVi || authDetailVi,
      checks: [
        fileCheckPass,
        {
          key: "authenticity",
          labelVi: "Sàng lọc dấu hiệu chỉnh sửa (DOSafe)",
          status: "warn",
          detailVi: authDetailVi,
        },
      ],
      dosafe,
      checkedAtIso,
      disclaimerVi: ORG_VERIFICATION_DISCLAIMER_VI,
    }
  }

  const rejectDetailVi =
    dosafe.tamperRegions.length > 0
      ? `Cảnh báo nghi vấn chỉnh sửa tại ${dosafe.tamperRegions.length} vùng trên ảnh giấy phép. Không duyệt tự động — cần đối chiếu trực tiếp bản gốc.`
      : "Cảnh báo nghi vấn chỉnh sửa hoặc làm giả ảnh giấy phép. Không duyệt tự động — cần đối chiếu trực tiếp hồ sơ pháp lý gốc."

  return {
    serviceStatus: "ok",
    overallStatus: "warning",
    tone: "danger",
    badgeLabelVi: "Cảnh báo nghi vấn chỉnh sửa",
    headlineVi: "Cảnh báo: DOSafe phát hiện dấu hiệu nghi vấn chỉnh sửa trên ảnh giấy phép",
    summaryVi: dosafe.reasoningVi || rejectDetailVi,
    checks: [
      fileCheckPass,
      {
        key: "authenticity",
        labelVi: "Sàng lọc dấu hiệu chỉnh sửa (DOSafe)",
        status: "fail",
        detailVi: rejectDetailVi,
      },
    ],
    dosafe,
    checkedAtIso,
    disclaimerVi: ORG_VERIFICATION_DISCLAIMER_VI,
  }
}
