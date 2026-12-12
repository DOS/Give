/**
 * Pure client-safe types, URL/slug extraction, bank options, and curated
 * Vietnamese FAQs for the Public Community AI & DOSafe Trust Checker
 * (`/kiem-tra-ai`, DOS/Give#555).
 *
 * INVARIANT: Zero imports from `server-only`, `@/server/*`, `@/lib/supabase`,
 * `@/app/actions/*`, or `ai` so Client Components stay completely isolated from
 * server modules (`client-boundary.test.ts`).
 */

import type { ImageScanConfidence, ImageScanSourceKind } from "@/lib/ai-screening/image-scanner-types"
import {
  VN_BANK_BIN_TO_DOSAFE_CODE,
  type RiskLevel,
  type ScreeningDemoPreset,
  type ScreeningPillar,
  type ScreeningReport,
} from "@/lib/ai-screening/types"
import { BANKS } from "@/lib/banks"

export type PublicAiCheckMode = "scan" | "campaign" | "manual"

export const IMAGE_SCAN_SOURCE_KIND_LABELS_VI: Record<ImageScanSourceKind, string> = {
  fundraising_post: "Bài kêu gọi quyên góp",
  transfer_receipt: "Biên nhận chuyển khoản",
  statement_screenshot: "Ảnh chụp sao kê ngân hàng",
  other: "Ảnh chứng từ / tài liệu khác",
}

export const IMAGE_SCAN_CONFIDENCE_LABELS_VI: Record<ImageScanConfidence, string> = {
  high: "Độ rõ ảnh: Cao",
  medium: "Độ rõ ảnh: Trung bình",
  low: "Độ rõ ảnh: Thấp",
}

export type PublicAiCheckField =
  | "campaignQuery"
  | "phone"
  | "bankBin"
  | "accountNumber"
  | "accountName"
  | "organizerName"
  | "socialUrl"
  | "campaignTitle"
  | "campaignStory"
  | "goalAmountVnd"

export interface PublicAiCheckCampaignSummary {
  slug: string
  title: string
  type: "give" | "back"
  status: string
  organizerName?: string
  organizerVerified?: boolean
  statementFreshness?: string
}

export interface PublicAiCheckResult {
  ok: boolean
  status: "completed" | "demo" | "validation_error" | "not_found" | "rate_limited" | "error" | "ignored"
  message?: string
  fieldErrors?: Partial<Record<PublicAiCheckField, string>>
  retryAfterSeconds?: number
  remaining?: number
  limit?: number
  presetId?: ScreeningDemoPreset["id"]
  campaign?: PublicAiCheckCampaignSummary
  report?: ScreeningReport
  submittedAt: number
}

export type PublicAiCheckAction = (
  prevState: PublicAiCheckResult | null,
  formData: FormData
) => Promise<PublicAiCheckResult>

export interface SupportedBankOption {
  bin: string
  code: string
  shortName: string
  name: string
}

export const SUPPORTED_CHECKER_BANKS: readonly SupportedBankOption[] = BANKS.filter((bank) =>
  Object.hasOwn(VN_BANK_BIN_TO_DOSAFE_CODE, bank.bin)
).map((bank) => ({
  bin: bank.bin,
  code: VN_BANK_BIN_TO_DOSAFE_CODE[bank.bin],
  shortName: bank.shortName,
  name: bank.name,
}))

/** User-facing risk badge labels tailored for donors & citizens on `/kiem-tra-ai`. */
export const CHECKER_RISK_BADGE_LABELS_VI: Record<RiskLevel, string> = {
  low: "Rủi ro thấp",
  medium: "Cần kiểm chứng thêm",
  high: "Rủi ro cao",
  critical: "Cảnh báo nghiêm trọng",
}

/** Pillar display titles on `/kiem-tra-ai`. */
export const CHECKER_PILLAR_TITLES_VI: Record<ScreeningPillar, string> = {
  phone: "Số điện thoại",
  bank_account: "Tài khoản ngân hàng",
  organizer: "Người gây quỹ",
  campaign_content: "Nội dung chiến dịch",
}

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const GIVE_ALLOWED_HOSTS = new Set(["give.vn", "www.give.vn", "staging.give.vn", "dev.give.vn"])

/**
 * Safely extracts a Give campaign slug from a full Give URL, relative path, or
 * bare slug. Rejects non-Give hostnames so external social links are never
 * mistaken for Give campaign slugs.
 */
export function extractGiveCampaignSlug(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim()
  if (!trimmed || trimmed.length > 300) return null

  // Bare slug (e.g. "hoc-bong-vung-cao-2026")
  if (!trimmed.includes("/") && !trimmed.includes(":") && !trimmed.includes("?")) {
    const lower = trimmed.toLowerCase()
    return lower.length >= 2 && lower.length <= 120 && SLUG_PATTERN.test(lower) ? lower : null
  }

  let pathname: string
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed)
      const host = parsed.hostname.toLowerCase()
      if (!GIVE_ALLOWED_HOSTS.has(host) && !host.endsWith(".give.vn")) {
        return null
      }
      pathname = parsed.pathname
    } catch {
      return null
    }
  } else {
    // Allow "give.vn/chien-dich/..." without scheme or "/chien-dich/..."
    const withoutQuery = trimmed.split(/[?#]/)[0] ?? ""
    if (/^(?:www\.)?give\.vn\//i.test(withoutQuery)) {
      pathname = withoutQuery.replace(/^(?:www\.)?give\.vn/i, "")
    } else if (/^\/?(?:chien-dich|campaigns)\//i.test(withoutQuery)) {
      pathname = withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`
    } else {
      return null
    }
  }

  const segments = pathname
    .split("/")
    .map((segment) => segment.trim())
    .filter(Boolean)

  if (segments.length < 2) return null
  const prefix = segments[0].toLowerCase()
  if (prefix !== "chien-dich" && prefix !== "campaigns") return null

  let candidate: string
  try {
    candidate = decodeURIComponent(segments[1]).trim().toLowerCase()
  } catch {
    return null
  }

  if (candidate.length < 2 || candidate.length > 120 || !SLUG_PATTERN.test(candidate)) {
    return null
  }
  return candidate
}

/** Formats a rate-limit cooldown duration in plain Vietnamese. */
export function formatRetryAfterVi(seconds: number): string {
  const safe = Math.max(1, Math.round(seconds))
  if (safe < 60) return `${safe} giây`
  const minutes = Math.ceil(safe / 60)
  return `${minutes} phút`
}

export interface AiCheckerFaqItem {
  id: string
  question: string
  answer: string
}

export const AI_CHECKER_FAQS: readonly AiCheckerFaqItem[] = [
  {
    id: "how-dosafe-ai-works",
    question: "Công cụ kiểm tra độ tin cậy AI & DOSafe trên Give hoạt động như thế nào?",
    answer:
      "Hệ thống kết hợp 4 lớp kiểm tra song song: (1) bộ quy tắc minh bạch Give (định dạng SĐT, số tài khoản, dấu hiệu dụ chuyển khoản ngoài nền tảng, khớp mục tiêu – mốc giải ngân), (2) đối chiếu dữ liệu công khai trên Give.vn, (3) tra cứu tín hiệu cảnh báo từ hệ sinh thái chống lừa đảo DOSafe, và (4) tổng hợp phân tích ngữ cảnh theo Nghị định 93/2021/NĐ-CP bằng AI.",
  },
  {
    id: "decree-13-zero-storage",
    question: "Thông tin số điện thoại, tài khoản ngân hàng hoặc bài đăng tôi nhập có bị lưu lại không?",
    answer:
      "Không. Tuân thủ nguyên tắc tối thiểu hóa dữ liệu cá nhân theo Nghị định 13/2023/NĐ-CP, Give KHÔNG lưu nội dung bạn tra cứu vào cơ sở dữ liệu hay nhật ký hệ thống. Số điện thoại và số tài khoản luôn được che ẩn (****XXXX) khi hiển thị, được ẩn danh trước khi gửi phân tích AI và chỉ xử lý tạm thời trong bộ nhớ để trả kết quả ngay cho bạn.",
  },
  {
    id: "why-ai-no-auto-ban",
    question: "Kết quả điểm rủi ro cao có đồng nghĩa tài khoản hay chiến dịch đó chắc chắn lừa đảo không?",
    answer:
      "Không. Kết quả sàng lọc tự động chỉ mang tính chất tham khảo hỗ trợ cộng đồng nhận diện sớm các dấu hiệu bất thường hoặc thiếu thông tin minh bạch. Hệ thống không tự động khóa tài khoản hay đưa ra kết luận pháp lý; mọi quyết định ủng hộ hoặc xử lý vi phạm cần có con người đối chiếu trực tiếp sao kê ngân hàng, biên bản phối hợp địa phương và giấy tờ pháp lý.",
  },
  {
    id: "how-to-report-scam",
    question: "Nếu phát hiện dấu hiệu giả mạo hoặc lừa đảo kêu gọi từ thiện, tôi nên báo cáo ở đâu?",
    answer:
      "Nếu chiến dịch nằm trên Give.vn hoặc có dấu hiệu giả mạo thương hiệu Give, bạn hãy gửi phản ánh kèm ảnh chụp màn hình và đường dẫn qua trang Liên hệ (/lien-he#bao-cao-vi-pham) để đội ngũ kiểm duyệt xác minh thủ công. Trường hợp đã chuyển nhầm tiền vào tài khoản nghi lừa đảo ngoài nền tảng, hãy liên hệ ngay ngân hàng phát hành thẻ và cơ quan công an gần nhất để được hỗ trợ kịp thời.",
  },
]
