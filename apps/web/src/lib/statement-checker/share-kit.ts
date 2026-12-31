import {
  CANONICAL_GIVE_SHARE_ORIGIN,
  containsGvCode,
  GV_DEMO_CODE_RE,
  GV_RECEIPT_CODE_RE,
  sanitizeGiveShareOrigin,
} from "@/lib/give-share-origin"
import { BRACKETED_VN_MOBILE_RE, detectTextPiiKinds, INVISIBLE_CHARS_RE } from "@/lib/pii-guard"
import { truncateCodePoints } from "@/lib/viral-sharing"

import { maskStatementDescription } from "./privacy-masker"
import type { StatementCheckResult } from "./types"

/**
 * Pure, client-safe & SSR-safe builder for 1-click Public Statement Audit
 * Announcement captions on `/kiem-tra-sao-ke` (Give v113C, DOS/Give#1526).
 *
 * Security, Decree 13/2023 privacy, neutrality & `#1208` invariants:
 * - 100% browser-local & SSR-safe: zero `server-only`, Node, Supabase, React,
 *   or AI SDK imports; zero network calls; 0 VND Vercel AI Gateway spend.
 * - Strict Decree 13 privacy gate: includes ONLY masked bank label, row count,
 *   matched `GV` count, safe VND aggregate totals, neutral non-accusatory
 *   balance continuity status, optional first-12-hex SHA-256 file fingerprint
 *   (strictly 64-char hex, local files only), and canonical
 *   `https://give.vn/kiem-tra-sao-ke` (or sanitized `*.give.vn` origin).
 * - NEVER emits account numbers, donor/counterparty names, raw descriptions,
 *   local filenames, bank BINs, or `GV…` reference codes.
 * - Fail-closed verification: every generated variant (`zalo`, `facebook`,
 *   `comment`) is verified with `detectTextPiiKinds(text).length === 0 &&
 *   !containsGvCode(text)`; any adversarial bank label or digit-only hash
 *   prefix falls back cleanly to safe defaults.
 * - Strict non-accusatory wording: balance discrepancies are described
 *   neutrally ("cần đối chiếu thêm với bản sao kê gốc từ ngân hàng"), never
 *   alleging fraud, tampering, or misconduct.
 * - Strict `#1208` legal/tax neutrality and plain-Vietnamese copy (zero
 *   internal vendor or engineering jargon).
 */

export type StatementAuditCaptionChannel = "zalo" | "facebook" | "comment"

export interface BuildStatementAuditCaptionsOptions {
  /** Optional 64-char hex SHA-256 digest of the local file bytes (ignored for samples or invalid strings). */
  readonly sha256Hex?: string | null
  /** Optional site origin; sanitized strictly via `sanitizeGiveShareOrigin`. */
  readonly origin?: string | null
}

export interface StatementAuditCaptions {
  readonly zalo: string
  readonly facebook: string
  readonly comment: string
  readonly toolUrl: string
  readonly sha256Short: string | null
  readonly isSample: boolean
}

export interface StatementAuditShareTabMeta {
  readonly channel: StatementAuditCaptionChannel
  readonly tabLabel: string
  readonly hint: string
  readonly copyLabel: string
  readonly toastLabel: string
  readonly shareAction: string
}

export const STATEMENT_AUDIT_CANONICAL_ORIGIN = CANONICAL_GIVE_SHARE_ORIGIN
export const STATEMENT_AUDIT_TOOL_PATH = "/kiem-tra-sao-ke"
export const STATEMENT_AUDIT_SHA256_PREFIX_LENGTH = 12

export const STATEMENT_AUDIT_SHARE_TABS: readonly StatementAuditShareTabMeta[] = [
  {
    channel: "zalo",
    tabLabel: "Zalo / Nhóm",
    hint: "Gọn nhẹ 5–6 dòng, dễ đọc trên điện thoại khi gửi nhóm Zalo.",
    copyLabel: "Chép mẫu Zalo",
    toastLabel: "mẫu công bố đối soát cho Zalo",
    shareAction: "statement-audit-zalo",
  },
  {
    channel: "facebook",
    tabLabel: "Bài đăng Facebook",
    hint: "Đầy đủ mục thu/chi và mã kiểm chứng để đăng bài minh bạch trên Facebook.",
    copyLabel: "Chép bài đăng Facebook",
    toastLabel: "bài đăng Facebook công bố đối soát sao kê",
    shareAction: "statement-audit-facebook",
  },
  {
    channel: "comment",
    tabLabel: "Bình luận cộng đồng",
    hint: "Giọng văn khách quan, trung lập để phản hồi dưới bài kêu gọi hoặc thảo luận cộng đồng.",
    copyLabel: "Chép bình luận trung lập",
    toastLabel: "bình luận đối soát sao kê trung lập",
    shareAction: "statement-audit-comment",
  },
] as const

const SHA256_FULL_HEX_RE = /^[a-f0-9]{64}$/i
const MAX_BANK_LABEL_CHARS = 60
const MAX_SAFE_COUNT = 1_000_000_000
const MAX_SAFE_VND = Number.MAX_SAFE_INTEGER

const URL_RE = /https?:\/\/[^\s<>"')\]}]+/gi
const EMAIL_RE = /(?<![^\s<>()[\],;:"'])[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+\.[^\s@<>()[\],;:"']{2,}/g
const MASK_LABEL_PREFIX_SRC =
  "(?:(?<![\\p{L}0-9])(?:số\\s+tài\\s+khoản|so\\s+tai\\s+khoan|tài\\s+khoản|tai\\s+khoan|STK|số\\s*TK|so\\s*TK|TK|ACC|CCCD|CMND|SĐT|SDT|ĐTDĐ|DTDD|ĐT|DT|TEL|PHONE|Hotline|Zalo|Email|Mail)\\s*[:#.\\-=]?\\s*)?"
const DECREE_13_MASK_BRACKET_RE = new RegExp(
  `${MASK_LABEL_PREFIX_SRC}\\[\\s*đã\\s+ẩn(?:\\s+[^\\]]{1,40})?\\s*\\]`,
  "giu"
)
const DECREE_13_MASKED_TOKEN_RE = new RegExp(
  `${MASK_LABEL_PREFIX_SRC}(?:(?<!\\d)\\d{2,4})?(?:•|\\*){3,}\\s*\\d{3,4}(?!\\d)`,
  "giu"
)
const EMPTY_BRACKETS_RE = /[([\uFF08]\s*[:.,\-\u2013\u2014·|/]*\s*[)\]\uFF09]/g
const DIGIT_EMOJI_CLUSTER_RE =
  /(?<!\d)\d+(?:[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d\u20e3 .\-\u2010-\u2015\u2212]*[\p{Extended_Pictographic}\u20e3][\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d\u20e3 .\-\u2010-\u2015\u2212]*\d+)+(?:\ufe0f*\u20e3)?/gu

const BANNED_BANK_LABEL_JARGON_RE: readonly RegExp[] = [
  /\b(?:NAPAS|DOSafe|Tingee|PayOS|Supabase|Vercel|Prisma|GraphQL|BigInt|RAM|PII|CIT)\b/gi,
  /\bDOS\s*Claw\b/gi,
  /\bDOS\.Me\b/gi,
  /\b(?:BIN|AER)\b/g,
  /\bgemini-[a-z0-9.-]+/gi,
  /zero-PII|Web\s*Crypto|UTF-8\s*BOM|digital\s*PDF|zero-custody|append-only|all-or-nothing/gi,
  /0%\s*giữ\s*(?:hộ\s*)?tiền/gi,
  /TT\s*96(?:\/2015)?|Thông tư\s*96|96\/2015|thuế\s*TNDN|khấu trừ(?:\s+thuế)?|giảm\s*thuế|miễn\s*thuế|tiết kiệm\s*thuế|ưu\s*đãi\s*thuế/giu,
]

function sanitizeNonNegativeInt(value: number | null | undefined, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0
  return Math.min(max, Math.trunc(value))
}

function formatGroupedInt(value: number): string {
  return Math.max(0, Math.trunc(value))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".")
}

function formatCleanVnd(amount: number): string {
  return `${formatGroupedInt(amount)} ₫`
}

function stripControlChars(raw: string): string {
  let out = ""
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)
    if (code === 0x09 || code === 0x0a || code === 0x0d) {
      out += " "
      continue
    }
    if (code <= 0x1f || code === 0x7f) continue
    out += raw[i]
  }
  return out
}

/**
 * Extracts and validates the first 12 lowercase hex characters of a full
 * 64-character SHA-256 file digest. Returns `null` for built-in samples,
 * missing values, non-hex strings, or prefixes that resemble personal numbers.
 */
export function normalizeStatementAuditSha256Short(
  sha256Hex: string | null | undefined,
  sourceKind: StatementCheckResult["sourceKind"]
): string | null {
  if (sourceKind !== "local_file" || typeof sha256Hex !== "string") return null
  const trimmed = sha256Hex.trim().toLowerCase()
  if (!SHA256_FULL_HEX_RE.test(trimmed)) return null
  const prefix = trimmed.slice(0, STATEMENT_AUDIT_SHA256_PREFIX_LENGTH)
  // Fail closed if a 12-hex prefix happens to be all digits / phone / CCCD shaped.
  if (detectTextPiiKinds(prefix).length > 0 || containsGvCode(prefix)) {
    return null
  }
  return prefix
}

/**
 * Masks and scrubs a detected bank label so no personal numbers, emails, URLs,
 * `GV…` codes, or banned jargon can ever enter shared audit captions.
 * Falls back cleanly to `"Ngân hàng"` if nothing safe remains.
 */
export function scrubStatementAuditBankLabel(rawBankName: string | null | undefined): string {
  if (typeof rawBankName !== "string") return "Ngân hàng"
  const normalized = stripControlChars(rawBankName.normalize("NFKC")).replace(INVISIBLE_CHARS_RE, "").trim()
  if (!normalized) return "Ngân hàng"

  let cleaned = normalized
    .replace(URL_RE, " ")
    .replace(EMAIL_RE, " ")
    .replace(new RegExp(GV_DEMO_CODE_RE.source, "giu"), " ")
    .replace(new RegExp(GV_RECEIPT_CODE_RE.source, "giu"), " ")
    .replace(new RegExp(DIGIT_EMOJI_CLUSTER_RE.source, "gu"), " ")
    .replace(new RegExp(BRACKETED_VN_MOBILE_RE.source, "g"), " ")

  cleaned = maskStatementDescription(cleaned).masked
  cleaned = cleaned
    .replace(DECREE_13_MASK_BRACKET_RE, " ")
    .replace(DECREE_13_MASKED_TOKEN_RE, " ")
    .replace(/\d{6,}/g, " ")

  for (const pattern of BANNED_BANK_LABEL_JARGON_RE) {
    cleaned = cleaned.replace(new RegExp(pattern.source, pattern.flags), " ")
  }

  for (let pass = 0; pass < 3; pass += 1) {
    const next = cleaned.replace(EMPTY_BRACKETS_RE, " ")
    if (next === cleaned) break
    cleaned = next
  }

  cleaned = cleaned
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-\u2013\u2014·|,:;]+|[\s\-\u2013\u2014·|,:;]+$/g, "")
    .trim()

  cleaned = truncateCodePoints(cleaned, MAX_BANK_LABEL_CHARS).trim()
  if (!cleaned || !/\p{L}/u.test(cleaned) || detectTextPiiKinds(cleaned).length > 0 || containsGvCode(cleaned)) {
    return "Ngân hàng"
  }
  return cleaned
}

interface NeutralBalanceCopy {
  readonly shortStatus: string
  readonly detailedStatus: string
  readonly commentStatus: string
}

function buildNeutralBalanceCopy(result: StatementCheckResult): NeutralBalanceCopy {
  const { balanceStatus, balanceCheckedTransitions, balanceDiscrepancies } = result.summary
  const checkedTransitions = sanitizeNonNegativeInt(balanceCheckedTransitions, MAX_SAFE_COUNT)

  switch (balanceStatus) {
    case "continuous": {
      if (checkedTransitions > 0) {
        const countLabel = formatGroupedInt(checkedTransitions)
        return {
          shortStatus: `Khớp chuỗi số dư liên tục 100% qua ${countLabel} bước chuyển (0 chênh lệch)`,
          detailedStatus: `Khớp chuỗi số dư liên tục 100% qua ${countLabel} bước chuyển (0 chênh lệch).`,
          commentStatus: `Trạng thái chuỗi số dư: khớp liên tục 100% qua ${countLabel} bước chuyển đã kiểm tra.`,
        }
      }
      return {
        shortStatus: "Khớp chuỗi số dư liên tục 100% (0 chênh lệch)",
        detailedStatus: "Khớp chuỗi số dư liên tục 100% (0 chênh lệch).",
        commentStatus: "Trạng thái chuỗi số dư: khớp liên tục 100% (0 chênh lệch).",
      }
    }
    case "discrepancy": {
      const rawCount = Array.isArray(balanceDiscrepancies) ? balanceDiscrepancies.length : 0
      if (rawCount > 0) {
        const countLabel = formatGroupedInt(rawCount)
        return {
          shortStatus: `Ghi nhận ${countLabel} vị trí chênh lệch chuỗi số dư — cần đối chiếu thêm với bản gốc ngân hàng`,
          detailedStatus: `Ghi nhận ${countLabel} vị trí chênh lệch chuỗi số dư — cần đối chiếu thêm với bản sao kê gốc từ ngân hàng (chênh lệch có thể phát sinh từ thứ tự sắp xếp, giao dịch chuyển trang hoặc định dạng xuất tệp).`,
          commentStatus: `Trạng thái chuỗi số dư: ghi nhận ${countLabel} vị trí chênh lệch giữa các dòng — cần đối chiếu thêm với bản gốc ngân hàng để làm rõ (có thể do định dạng xuất tệp hoặc thứ tự giao dịch).`,
        }
      }
      return {
        shortStatus: "Ghi nhận chênh lệch chuỗi số dư — cần đối chiếu thêm với bản gốc ngân hàng",
        detailedStatus:
          "Ghi nhận chênh lệch chuỗi số dư — cần đối chiếu thêm với bản sao kê gốc từ ngân hàng (chênh lệch có thể phát sinh từ thứ tự sắp xếp, giao dịch chuyển trang hoặc định dạng xuất tệp).",
        commentStatus:
          "Trạng thái chuỗi số dư: ghi nhận chênh lệch giữa các dòng — cần đối chiếu thêm với bản gốc ngân hàng để làm rõ (có thể do định dạng xuất tệp hoặc thứ tự giao dịch).",
      }
    }
    case "no_balance_column":
      return {
        shortStatus: "Tệp không có cột số dư sau giao dịch (chỉ tổng hợp thu/chi và mã GV)",
        detailedStatus:
          "Tệp không có cột số dư sau giao dịch nên công cụ chỉ tổng hợp thu/chi và khớp mã đối chiếu GV.",
        commentStatus:
          "Trạng thái chuỗi số dư: tệp không có cột số dư sau giao dịch nên chỉ tổng hợp thu/chi và mã GV.",
      }
    case "insufficient_rows":
      return {
        shortStatus: "Chưa đủ dòng có cột số dư để kiểm tra liên tục",
        detailedStatus: "Chưa đủ dòng có cột số dư hợp lệ để kiểm tra liên tục (cần tối thiểu 2 giao dịch kèm số dư).",
        commentStatus: "Trạng thái chuỗi số dư: chưa đủ dòng có số dư để đối chiếu liên tục.",
      }
  }
}

function buildTruncationSummary(result: StatementCheckResult, totalRows: number): string | null {
  const parts: string[] = []
  if (result.pdfMeta?.truncatedByPages) {
    const processed = sanitizeNonNegativeInt(result.pdfMeta.processedPages, MAX_SAFE_COUNT)
    const totalPages = sanitizeNonNegativeInt(result.pdfMeta.totalPages, MAX_SAFE_COUNT)
    if (processed > 0 && totalPages >= processed) {
      parts.push(`${formatGroupedInt(processed)}/${formatGroupedInt(totalPages)} trang PDF đầu tiên`)
    }
  }
  if (result.summary.truncated && (!result.pdfMeta?.truncatedByPages || totalRows >= 5_000)) {
    parts.push(`${formatGroupedInt(totalRows)} dòng giao dịch đầu tiên`)
  }
  return parts.length > 0 ? parts.join(" · ") : null
}

interface AssembledCaptionsParams {
  readonly bankLabel: string
  readonly isSample: boolean
  readonly totalRows: number
  readonly matchedGvCount: number
  readonly unmatchedInboundCount: number
  readonly outboundCount: number
  readonly totalInboundVnd: number
  readonly matchedGvVnd: number
  readonly totalOutboundVnd: number
  readonly balanceCopy: NeutralBalanceCopy
  readonly truncationSummary: string | null
  readonly sha256Short: string | null
  readonly toolUrl: string
}

function assembleCaptions(params: AssembledCaptionsParams): {
  zalo: string
  facebook: string
  comment: string
} {
  const {
    bankLabel,
    isSample,
    totalRows,
    matchedGvCount,
    unmatchedInboundCount,
    outboundCount,
    totalInboundVnd,
    matchedGvVnd,
    totalOutboundVnd,
    balanceCopy,
    truncationSummary,
    sha256Short,
    toolUrl,
  } = params

  const totalRowsText = formatGroupedInt(totalRows)
  const matchedGvCountText = formatGroupedInt(matchedGvCount)
  const unmatchedInboundCountText = formatGroupedInt(unmatchedInboundCount)
  const outboundCountText = formatGroupedInt(outboundCount)
  const inboundVndText = formatCleanVnd(totalInboundVnd)
  const matchedGvVndText = formatCleanVnd(matchedGvVnd)
  const outboundVndText = formatCleanVnd(totalOutboundVnd)

  // 1. Zalo / Group message (compact, scannable mobile format)
  const zaloLines: string[] = [
    isSample
      ? `Kết quả thử đối soát sao kê mẫu ${bankLabel} (Dữ liệu mẫu minh họa)`
      : `Cập nhật đối soát sao kê ${bankLabel} (100% trên trình duyệt)`,
    `Tổng cộng: ${totalRowsText} giao dịch · Khớp mã GV: ${matchedGvCountText} giao dịch (${matchedGvVndText})`,
    `Tổng tiền vào: ${inboundVndText} · Tổng tiền ra: ${outboundVndText}`,
    `Số dư liên tục: ${balanceCopy.shortStatus}.`,
  ]
  if (truncationSummary) {
    zaloLines.push(`Phạm vi đọc trên trình duyệt: ${truncationSummary}.`)
  }
  if (sha256Short) {
    zaloLines.push(`Mã vân tay tệp gốc (SHA-256): ${sha256Short}…`)
  }
  zaloLines.push(
    `Đã ẩn thông tin cá nhân theo Nghị định 13/2023 (0 tải tệp lên máy chủ). Tự kiểm tra lại độc lập tại: ${toolUrl}`
  )

  // 2. Facebook / Fanpage structured transparency announcement
  const fbLines: string[] = [
    isSample
      ? `Kết quả thử đối soát sao kê mẫu ${bankLabel} (Dữ liệu mẫu minh họa)`
      : `Công bố kết quả đối soát sao kê ${bankLabel} (độc lập trên trình duyệt)`,
    "",
    `- Số lượng giao dịch đã kiểm tra: ${totalRowsText} giao dịch (${matchedGvCountText} giao dịch khớp mã GV · ${unmatchedInboundCountText} khoản thu chưa có mã GV · ${outboundCountText} khoản chi).`,
    `- Tổng hợp thu/chi: Tổng tiền vào ${inboundVndText} (khớp mã GV: ${matchedGvVndText}) · Tổng tiền ra ${outboundVndText}.`,
    `- Kiểm tra chuỗi số dư liên tục: ${balanceCopy.detailedStatus}`,
  ]
  if (truncationSummary) {
    fbLines.push(`- Phạm vi kiểm tra trên trình duyệt: ${truncationSummary}.`)
  }
  if (sha256Short) {
    fbLines.push(
      `- Mã vân tay tệp gốc (SHA-256, 12 ký tự đầu): ${sha256Short}… (người giữ tệp gốc có thể tự kiểm chứng lại).`
    )
  }
  fbLines.push(
    "- Bảo vệ dữ liệu cá nhân: Tự động ẩn SĐT, CCCD và số tài khoản theo Nghị định 13/2023; tệp không tải lên máy chủ Give. Kết quả mang tính tham khảo đối chiếu, không thay thế xác nhận của ngân hàng.",
    "",
    `Tự thả tệp sao kê để kiểm tra độc lập miễn phí 100% trên trình duyệt tại: ${toolUrl}`,
    "#MinhBachSaoKe #DoiSoatSaoKe #GiveVN"
  )

  // 3. Neutral community comment reply (3-4 objective, polite, non-accusatory lines)
  const commentLead = isSample
    ? `Mình vừa chạy thử đối soát trên bộ sao kê mẫu minh họa ${bankLabel} (${totalRowsText} giao dịch, ${matchedGvCountText} giao dịch khớp mã GV; tổng tiền vào ${inboundVndText}, tổng tiền ra ${outboundVndText}).`
    : `Mình vừa chạy đối soát độc lập tệp sao kê ${bankLabel} ngay trên trình duyệt (${totalRowsText} giao dịch, ${matchedGvCountText} giao dịch khớp mã GV; tổng tiền vào ${inboundVndText}, tổng tiền ra ${outboundVndText}).`

  const commentSecondParts: string[] = [balanceCopy.commentStatus]
  if (sha256Short) {
    commentSecondParts.push(`Mã vân tay tệp gốc (SHA-256): ${sha256Short}…`)
  }
  if (truncationSummary) {
    commentSecondParts.push(`(Phạm vi đọc trên trình duyệt: ${truncationSummary}.)`)
  }

  const commentLines: string[] = [
    commentLead,
    commentSecondParts.join(" "),
    `Thông tin trên chỉ gồm số liệu tổng hợp (ẩn hoàn toàn dữ liệu cá nhân theo Nghị định 13/2023) để tham khảo; mọi người có thể tự kiểm tra lại độc lập tại ${toolUrl}`,
  ]

  return {
    zalo: zaloLines.join("\n"),
    facebook: fbLines.join("\n"),
    comment: commentLines.join("\n"),
  }
}

function isCleanCaption(text: string): boolean {
  return detectTextPiiKinds(text).length === 0 && !containsGvCode(text)
}

/**
 * Builds 3 strictly Decree-13 zero-PII, zero-`GV…`, `#1208`-neutral Vietnamese
 * statement audit announcement captions (`zalo`, `facebook`, `comment`) from an
 * in-browser `StatementCheckResult`.
 */
export function buildStatementAuditCaptions(
  result: StatementCheckResult,
  options: BuildStatementAuditCaptionsOptions = {}
): StatementAuditCaptions {
  const safeOrigin = sanitizeGiveShareOrigin(options.origin)
  const toolUrl = `${safeOrigin}${STATEMENT_AUDIT_TOOL_PATH}`
  const isSample = result.sourceKind === "sample"

  const totalRows = sanitizeNonNegativeInt(result.summary.totalRows, MAX_SAFE_COUNT)
  const matchedGvCount = Math.min(totalRows, sanitizeNonNegativeInt(result.summary.matchedGvCount, MAX_SAFE_COUNT))
  const unmatchedInboundCount = Math.min(
    totalRows,
    sanitizeNonNegativeInt(result.summary.unmatchedInboundCount, MAX_SAFE_COUNT)
  )
  const outboundCount = Math.min(totalRows, sanitizeNonNegativeInt(result.summary.outboundCount, MAX_SAFE_COUNT))
  const totalInboundVnd = sanitizeNonNegativeInt(result.summary.totalInboundVnd, MAX_SAFE_VND)
  const matchedGvVnd = Math.min(totalInboundVnd, sanitizeNonNegativeInt(result.summary.matchedGvVnd, MAX_SAFE_VND))
  const totalOutboundVnd = sanitizeNonNegativeInt(result.summary.totalOutboundVnd, MAX_SAFE_VND)

  const bankLabel = scrubStatementAuditBankLabel(result.layout.bankName)
  const sha256Short = normalizeStatementAuditSha256Short(options.sha256Hex, result.sourceKind)
  const balanceCopy = buildNeutralBalanceCopy(result)
  const truncationSummary = buildTruncationSummary(result, totalRows)

  const sharedParams = {
    isSample,
    totalRows,
    matchedGvCount,
    unmatchedInboundCount,
    outboundCount,
    totalInboundVnd,
    matchedGvVnd,
    totalOutboundVnd,
    balanceCopy,
    truncationSummary,
    toolUrl,
  }

  const primary = assembleCaptions({
    ...sharedParams,
    bankLabel,
    sha256Short,
  })

  if (isCleanCaption(primary.zalo) && isCleanCaption(primary.facebook) && isCleanCaption(primary.comment)) {
    return {
      ...primary,
      toolUrl,
      sha256Short,
      isSample,
    }
  }

  // Fail-closed fallback: drop bank label and sha256Short if anything could trigger PII/GV detection.
  const fallback = assembleCaptions({
    ...sharedParams,
    bankLabel: "Ngân hàng",
    sha256Short: null,
  })

  return {
    ...fallback,
    toolUrl,
    sha256Short: null,
    isSample,
  }
}
