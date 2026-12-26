"use server"

import { headers } from "next/headers"
import { z } from "zod"

import {
  extractGiveCampaignSlug,
  formatRetryAfterVi,
  type PublicAiCheckField,
  type PublicAiCheckMode,
  type PublicAiCheckResult,
} from "@/app/kiem-tra-ai/checker-shared"
import { classifyLinkTarget, MAX_LINK_URL_CHARS } from "@/lib/ai-screening/link-target"
import {
  dosafeBankCodeFromBin,
  SCREENING_DEMO_PRESETS,
  VN_BANK_BIN_TO_DOSAFE_CODE,
  type ScreeningDemoPreset,
  type ScreeningInput,
} from "@/lib/ai-screening/types"
import {
  getCampaignBySlug,
  listCampaignOrganizers,
  listCampaignStatementFreshness,
  listMilestones,
  type Db,
} from "@/lib/campaigns"
import { dbAs } from "@/lib/supabase"
import {
  checkScreeningRateLimit,
  deriveScreeningRateLimitKey,
  runTrustScreening,
  validateUrlSyntaxForSsrf,
} from "@/server/ai-screening"

function normalizeExternalSocialUrlInput(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ""
  if (/[\s\u0000-\u001f\u007f]/.test(trimmed)) return trimmed
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return trimmed
  const withHttps = `https://${trimmed}`
  return classifyLinkTarget(withHttps) && validateUrlSyntaxForSsrf(withHttps).ok ? withHttps : trimmed
}

const manualInputSchema = z.object({
  phone: z.string().trim().max(32, "Số điện thoại tối đa 32 ký tự.").optional().default(""),
  bankBin: z
    .string()
    .trim()
    .refine((val) => val === "" || Object.hasOwn(VN_BANK_BIN_TO_DOSAFE_CODE, val), {
      message: "Vui lòng chọn ngân hàng hợp lệ từ danh sách.",
    })
    .optional()
    .default(""),
  bankCode: z.string().trim().max(24, "Mã ngân hàng tối đa 24 ký tự.").optional().default(""),
  accountNumber: z.string().trim().max(40, "Số tài khoản tối đa 40 ký tự.").optional().default(""),
  accountName: z.string().trim().max(120, "Tên chủ tài khoản tối đa 120 ký tự.").optional().default(""),
  organizerName: z.string().trim().max(140, "Tên người / nhóm kêu gọi tối đa 140 ký tự.").optional().default(""),
  socialUrl: z
    .string()
    .trim()
    .transform(normalizeExternalSocialUrlInput)
    .refine((val) => val.length <= MAX_LINK_URL_CHARS, {
      message: `Đường dẫn tối đa ${MAX_LINK_URL_CHARS} ký tự.`,
    })
    .refine((val) => val === "" || (classifyLinkTarget(val) !== null && validateUrlSyntaxForSsrf(val).ok), {
      message:
        "Đường dẫn phải là liên kết công khai hợp lệ bắt đầu bằng https:// hoặc http:// (Facebook, Threads, X, TikTok, YouTube hoặc trang web).",
    })
    .optional()
    .default(""),
  campaignTitle: z.string().trim().max(200, "Tiêu đề tối đa 200 ký tự.").optional().default(""),
  campaignStory: z.string().trim().max(8000, "Nội dung bài đăng tối đa 8.000 ký tự.").optional().default(""),
  goalAmountVnd: z
    .string()
    .trim()
    .max(30, "Số tiền mục tiêu không hợp lệ.")
    .refine((val) => val === "" || /^\d[\d.,\s]{0,24}$/.test(val), {
      message: "Mục tiêu kêu gọi chỉ nên gồm chữ số VNĐ (ví dụ: 50000000 hoặc 50.000.000).",
    })
    .optional()
    .default(""),
})

const campaignInputSchema = z.object({
  campaignQuery: z
    .string()
    .trim()
    .min(2, "Vui lòng dán đường dẫn chiến dịch Give.vn hoặc nhập mã chiến dịch (slug).")
    .max(300, "Đường dẫn chiến dịch quá dài."),
})

function readFormText(formData: FormData, key: string): string {
  const value = formData.get(key)
  return typeof value === "string" ? value : ""
}

function normalizeVndDigits(raw: string): string | undefined {
  const digits = raw.replace(/\D/g, "")
  return digits.length > 0 ? digits : undefined
}

function resolveMode(rawMode: string, campaignQuery: string): PublicAiCheckMode {
  if (rawMode === "campaign" || rawMode === "manual") return rawMode
  return campaignQuery.trim().length > 0 ? "campaign" : "manual"
}

function extractFieldErrors(error: z.ZodError): Partial<Record<PublicAiCheckField, string>> {
  const out: Partial<Record<PublicAiCheckField, string>> = {}
  for (const issue of error.issues) {
    const field = issue.path[0]
    if (typeof field === "string" && !out[field as PublicAiCheckField]) {
      out[field as PublicAiCheckField] = issue.message
    }
  }
  return out
}

function tryCreateAnonDb(): Db | undefined {
  try {
    return dbAs()
  } catch {
    return undefined
  }
}

function isDemoPresetId(value: string): value is ScreeningDemoPreset["id"] {
  return Object.hasOwn(SCREENING_DEMO_PRESETS, value)
}

/**
 * Public Community AI & DOSafe Trust Checker Server Action (`/kiem-tra-ai`, DOS/Give#555).
 *
 * Security & privacy invariants:
 * - Zero DB writes and zero raw PII logging (Decree 13/2023/NĐ-CP minimization).
 * - Strictly public anonymous RLS via `dbAs()` — NEVER imports or calls `dbService()`.
 * - Silent honeypot (`website`) exits cleanly without invoking rate limit, DB, DOSafe, or AI.
 * - Synthetic demo presets (`transparent_sample` / `suspicious_sample`) execute with
 *   `skipExternalCalls: true` and do NOT consume live rate-limit capacity.
 * - Real live checks enforce 6 checks / 15 minutes per HMAC-hashed client IP.
 */
export async function runPublicAiCheckAction(
  _prevState: PublicAiCheckResult | null,
  formData: FormData
): Promise<PublicAiCheckResult> {
  // 1. Silent honeypot guard
  const honeypot = readFormText(formData, "website").trim()
  if (honeypot.length > 0) {
    return {
      ok: true,
      status: "ignored",
      message: "Yêu cầu đã được ghi nhận.",
      submittedAt: Date.now(),
    }
  }

  // 2. One-tap synthetic demo preset (zero external calls, zero rate-limit spend)
  const rawPresetId = readFormText(formData, "presetId").trim()
  if (rawPresetId.length > 0) {
    if (!isDemoPresetId(rawPresetId)) {
      return {
        ok: false,
        status: "validation_error",
        message: "Hồ sơ mẫu giả lập không hợp lệ.",
        submittedAt: Date.now(),
      }
    }
    const preset = SCREENING_DEMO_PRESETS[rawPresetId]
    const report = await runTrustScreening({
      ...preset.input,
      surface: "public",
      skipExternalCalls: true,
    })
    return {
      ok: true,
      status: "demo",
      presetId: rawPresetId,
      report,
      submittedAt: Date.now(),
    }
  }

  // 3. Validate mode & inputs with Zod BEFORE spending live rate-limit slots
  const campaignQuery = readFormText(formData, "campaignQuery")
  const mode = resolveMode(readFormText(formData, "mode").trim(), campaignQuery)

  let slugToLookup: string | null = null
  let manualData: z.infer<typeof manualInputSchema> | null = null

  if (mode === "campaign") {
    const parsedCampaign = campaignInputSchema.safeParse({ campaignQuery })
    if (!parsedCampaign.success) {
      return {
        ok: false,
        status: "validation_error",
        message: "Vui lòng nhập đường dẫn hoặc mã chiến dịch Give.vn hợp lệ.",
        fieldErrors: extractFieldErrors(parsedCampaign.error),
        submittedAt: Date.now(),
      }
    }
    slugToLookup = extractGiveCampaignSlug(parsedCampaign.data.campaignQuery)
    if (!slugToLookup) {
      return {
        ok: false,
        status: "validation_error",
        message: "Đường dẫn chưa đúng định dạng chiến dịch Give.vn.",
        fieldErrors: {
          campaignQuery:
            "Vui lòng dán đường dẫn dạng https://give.vn/chien-dich/ten-chien-dich hoặc nhập đúng mã chiến dịch.",
        },
        submittedAt: Date.now(),
      }
    }
  } else {
    const parsedManual = manualInputSchema.safeParse({
      phone: readFormText(formData, "phone"),
      bankBin: readFormText(formData, "bankBin"),
      bankCode: readFormText(formData, "bankCode"),
      accountNumber: readFormText(formData, "accountNumber"),
      accountName: readFormText(formData, "accountName"),
      organizerName: readFormText(formData, "organizerName"),
      socialUrl: readFormText(formData, "socialUrl"),
      campaignTitle: readFormText(formData, "campaignTitle"),
      campaignStory: readFormText(formData, "campaignStory"),
      goalAmountVnd: readFormText(formData, "goalAmountVnd"),
    })
    if (!parsedManual.success) {
      return {
        ok: false,
        status: "validation_error",
        message: "Vui lòng kiểm tra lại các trường thông tin được đánh dấu bên dưới.",
        fieldErrors: extractFieldErrors(parsedManual.error),
        submittedAt: Date.now(),
      }
    }
    manualData = parsedManual.data

    const hasAnyCheckableSignal = Boolean(
      manualData.phone ||
      manualData.accountNumber ||
      manualData.organizerName ||
      manualData.socialUrl ||
      manualData.campaignTitle ||
      manualData.campaignStory
    )
    if (!hasAnyCheckableSignal) {
      return {
        ok: false,
        status: "validation_error",
        message:
          "Vui lòng nhập ít nhất một thông tin cần kiểm tra (số điện thoại, số tài khoản ngân hàng, tên/liên kết người kêu gọi hoặc nội dung bài đăng).",
        submittedAt: Date.now(),
      }
    }
  }

  // 4. Durable cross-instance rate limit (6 / 15m per IP + global daily cap)
  const requestHeaders = await headers()
  const clientKey = deriveScreeningRateLimitKey("public", { headers: requestHeaders })
  const rateLimit = await checkScreeningRateLimit("public", clientKey)
  if (!rateLimit.allowed) {
    if (rateLimit.scope === "store_unavailable") {
      return {
        ok: false,
        status: "error",
        retryAfterSeconds: rateLimit.retryAfterSeconds,
        limit: rateLimit.limit,
        message:
          "Hệ thống kiểm soát lưu lượng AI đang tạm gián đoạn. Vui lòng thử lại sau ít phút, hoặc bấm xem thử 2 hồ sơ mẫu giả lập mà không giới hạn lượt.",
        submittedAt: Date.now(),
      }
    }
    const message =
      rateLimit.scope === "global"
        ? "Hệ thống đã đạt hạn mức kiểm tra AI trực tiếp trong ngày để bảo đảm dịch vụ ổn định. Vui lòng thử lại vào ngày mai, hoặc bấm xem thử 2 hồ sơ mẫu giả lập mà không giới hạn lượt."
        : `Bạn đã sử dụng hết ${rateLimit.limit} lượt kiểm tra trực tiếp trong 15 phút qua. Vui lòng thử lại sau ${formatRetryAfterVi(rateLimit.retryAfterSeconds)}, hoặc bấm xem thử 2 hồ sơ mẫu giả lập mà không giới hạn lượt.`
    return {
      ok: false,
      status: "rate_limited",
      retryAfterSeconds: rateLimit.retryAfterSeconds,
      limit: rateLimit.limit,
      message,
      submittedAt: Date.now(),
    }
  }

  // 5. Enrich & execute 4-layer screening engine
  try {
    if (mode === "campaign" && slugToLookup) {
      const db = tryCreateAnonDb()
      if (!db) {
        return {
          ok: false,
          status: "error",
          message:
            "Hiện không thể kết nối danh mục chiến dịch Give.vn để tra cứu tự động. Bạn có thể chuyển sang tab kiểm tra thủ công bằng nội dung bài đăng và số tài khoản.",
          remaining: rateLimit.remaining,
          limit: rateLimit.limit,
          submittedAt: Date.now(),
        }
      }

      const campaign = await getCampaignBySlug(db, slugToLookup)
      if (!campaign) {
        return {
          ok: false,
          status: "not_found",
          message:
            "Không tìm thấy chiến dịch công khai khớp với đường dẫn này trên Give.vn. Vui lòng kiểm tra lại đường dẫn hoặc dùng tab kiểm tra thủ công cho bài đăng ngoài nền tảng.",
          remaining: rateLimit.remaining,
          limit: rateLimit.limit,
          submittedAt: Date.now(),
        }
      }

      const [organizersMap, freshnessMap, milestones] = await Promise.all([
        listCampaignOrganizers(db, [campaign.id]),
        listCampaignStatementFreshness(db, [campaign.id]),
        listMilestones(db, campaign.id).catch(() => []),
      ])

      const organizer = organizersMap.get(campaign.id) ?? null
      const statementFreshness = freshnessMap.get(campaign.id)

      const screeningInput: ScreeningInput = {
        surface: "public",
        campaignId: campaign.id,
        campaignSlug: campaign.slug,
        campaignTitle: campaign.title,
        campaignSummary: campaign.summary ?? undefined,
        campaignStory: campaign.story ?? undefined,
        campaignType: campaign.type,
        goalAmountVnd: campaign.goal_amount,
        beneficiaryName: campaign.beneficiary_name ?? undefined,
        endsAt: campaign.ends_at ?? undefined,
        organizerName: organizer?.display_name,
        organizerNameSource: "database",
        organizerHandle: organizer?.handle ?? undefined,
        organizerKind: organizer?.kind,
        organizerVerificationStatus: organizer?.verification_status,
        statementFreshness,
        milestones: milestones.map((milestone) => ({
          title: milestone.title,
          targetAmountVnd: milestone.target_amount,
        })),
      }

      const report = await runTrustScreening(screeningInput, { db })

      return {
        ok: true,
        status: "completed",
        campaign: {
          slug: campaign.slug,
          title: campaign.title,
          type: campaign.type,
          status: campaign.status,
          organizerName: organizer?.display_name,
          organizerVerified: organizer?.verification_status === "verified",
          statementFreshness,
        },
        report,
        remaining: rateLimit.remaining,
        limit: rateLimit.limit,
        submittedAt: Date.now(),
      }
    }

    // Manual ad-hoc community check
    const db = tryCreateAnonDb()
    const resolvedBankBin = manualData?.bankBin || undefined
    const resolvedBankCode =
      (resolvedBankBin ? dosafeBankCodeFromBin(resolvedBankBin) : null) ?? (manualData?.bankCode || undefined)

    const screeningInput: ScreeningInput = {
      surface: "public",
      phone: manualData?.phone || undefined,
      bankBin: resolvedBankBin,
      bankCode: resolvedBankCode,
      accountNumber: manualData?.accountNumber || undefined,
      accountName: manualData?.accountName || undefined,
      organizerName: manualData?.organizerName || undefined,
      organizerNameSource: "user_input",
      socialUrl: manualData?.socialUrl || undefined,
      campaignTitle: manualData?.campaignTitle || undefined,
      campaignStory: manualData?.campaignStory || undefined,
      goalAmountVnd: manualData?.goalAmountVnd ? normalizeVndDigits(manualData.goalAmountVnd) : undefined,
    }

    const report = await runTrustScreening(screeningInput, { db })

    return {
      ok: true,
      status: "completed",
      report,
      remaining: rateLimit.remaining,
      limit: rateLimit.limit,
      submittedAt: Date.now(),
    }
  } catch {
    // Log only non-PII error marker; never log submitted phone, account, or story text.
    console.error("public ai checker action: unexpected screening failure", { mode })
    return {
      ok: false,
      status: "error",
      message: "Hệ thống sàng lọc tạm thời gián đoạn. Vui lòng thử lại sau ít phút.",
      remaining: rateLimit.remaining,
      limit: rateLimit.limit,
      submittedAt: Date.now(),
    }
  }
}
