import {
  CANONICAL_GIVE_SHARE_ORIGIN,
  containsGvCode,
  GV_DEMO_CODE_RE,
  GV_RECEIPT_CODE_RE,
  sanitizeGiveShareOrigin,
} from "@/lib/give-share-origin"
import { detectTextPiiKinds, INVISIBLE_CHARS_RE, replaceBracketedVnMobiles } from "@/lib/pii-guard"
import { truncateCodePoints } from "@/lib/viral-sharing"

import { maskStatementDescription } from "./privacy-masker"
import { MAX_PARSED_ROWS, type StatementCheckResult } from "./types"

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
 * - Honest scope disclosure: flags built-in samples, AI-assisted column
 *   mapping (`ai-override`), truncated PDF/row limits, and `skippedInvalidRows`.
 * - Strict `#1208` legal/tax neutrality, plain Vietnamese copy (zero internal
 *   vendor or engineering jargon), and zero em-dash (`U+2014`) characters.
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

const EXTRA_INVISIBLE_FILLERS_RE = /[\u115f\u1160\u17b4\u17b5\u2065\u206a-\u206f]/g
const URL_RE = /https?:\/\/[^\s<>"')\]}]+/gi
const ANGLE_EMAIL_RE = /<\s*[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}\s*>/g
const MAILTO_EMAIL_RE = /\bmailto:\s*[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+\.[^\s@<>()[\],;:"']{2,}/gi
const EMAIL_RE = /(?<![^\s<>()[\],;:"'])[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+\.[^\s@<>()[\],;:"']{2,}/g

const MASK_LABEL_PREFIX_SRC =
  "(?:(?<![\\p{L}0-9])(?:số\\s+tài\\s+khoản|so\\s+tai\\s+khoan|tài\\s+khoản|tai\\s+khoan|STK|số\\s*TK|so\\s*TK|TK|ACC|CCCD|CMND|SĐT|SDT|ĐTDĐ|DTDD|ĐT|DT|TEL|PHONE|Hotline|Zalo|Email|Mail)\\s*[:#.\\-=]?\\s*)?"
const DECREE_13_MASK_BRACKET_RE = new RegExp(
  `${MASK_LABEL_PREFIX_SRC}\\[\\s*đã\\s+ẩn(?:\\s+[^\\]]{1,40})?\\s*\\]`,
  "giu"
)
const DECREE_13_MASKED_TAIL_RE = new RegExp(
  `${MASK_LABEL_PREFIX_SRC}(?:(?<!\\d)\\d{2,4}[\\s.\\-\\u2010-\\u2015\\u2212]*)?(?:•|\\*){3,}[\\s.\\-\\u2010-\\u2015\\u2212]*\\d{2,6}(?!\\d)`,
  "giu"
)
const EMPTY_BRACKETS_RE = /[([<\uFF08]\s*[:.,\-\u2013\u2014·|/]*\s*[)\]>\uFF09]/g

// Spread emoji/keycap digit runs (`0912 🌱 345 678`, `0912–🌱–345–678`, `0️⃣9️⃣1️⃣…`).
const SPREAD_EMOJI_DIGITS_RE =
  /\+?\d(?:[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d\u20e3 \t./_,·\-\u2010-\u2015\u2212()[\]]*\d){5,}(?:\ufe0f*\u20e3)?/gu
const EMOJI_OR_KEYCAP_RE = /[\p{Extended_Pictographic}\u20e3]/u

// Flexible grouped digit sequences (`1903 4567 8901 23`, `0912/345/678`, `0912 (345) 678`).
const FLEX_GROUPED_DIGITS_RE = /(?:[(\[]\s*)?\+?\d+(?:[\s./_,·\-\u2010-\u2015\u2212()[\]]{1,4}\d+)+(?:\s*[)\]])?/g
const LEADING_SAO_KE_PREFIX_RE = /^sao\s+kê\s+/iu
const GENERIC_BANK_LABEL_RE = /^(?:sao\s+kê\s+)?ngân\s+hàng(?:\s*\(\s*chuẩn\s+chung\s*\))?$/iu

const BANNED_BANK_LABEL_JARGON_RE: readonly RegExp[] = [
  /\b(?:NAPAS|DOSafe|Tingee|PayOS|Supabase|Vercel|Prisma|GraphQL|BigInt|RAM|PII|CIT)\b/gi,
  /\bDOS\s*Claw\b/gi,
  /\bDOS\.Me\b/gi,
  /\b(?:BIN|AER)\b/g,
  /\bgemini-[a-z0-9.-]+/gi,
  /zero-PII|Web\s*Crypto|UTF-8\s*BOM|64\s*ký\s*tự\s*hex|byte\s*gốc|digital\s*PDF|zero-custody|append-only|all-or-nothing/giu,
  /0%\s*giữ\s*(?:hộ\s*)?tiền/gi,
  /\b20\s*%/g,
  /bốn\s*mắt|4\s*lớp/giu,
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

function stripGroupedDigitRuns(raw: string): string {
  return raw.replace(FLEX_GROUPED_DIGITS_RE, (match) => {
    const digitCount = match.replace(/\D/g, "").length
    return digitCount >= 6 ? " " : match
  })
}

function hasGroupedSixPlusDigits(raw: string): boolean {
  const re = new RegExp(FLEX_GROUPED_DIGITS_RE.source, "g")
  let match: RegExpExecArray | null
  while ((match = re.exec(raw)) !== null) {
    if (match[0].replace(/\D/g, "").length >= 6) return true
  }
  return /\d{6,}/.test(raw)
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
 * `GV…` codes, banned jargon, or duplicate "Sao kê" prefixes can ever enter
 * shared audit captions. Falls back cleanly to `"ngân hàng"` when unrecognized
 * or when nothing safe remains.
 */
export function scrubStatementAuditBankLabel(rawBankName: string | null | undefined): string {
  if (typeof rawBankName !== "string") return "ngân hàng"
  const normalized = stripControlChars(rawBankName.normalize("NFKC"))
    .replace(INVISIBLE_CHARS_RE, "")
    .replace(EXTRA_INVISIBLE_FILLERS_RE, "")
    .trim()
  if (!normalized) return "ngân hàng"
  if (GENERIC_BANK_LABEL_RE.test(normalized)) return "ngân hàng"

  let cleaned = replaceBracketedVnMobiles(
    normalized
      .replace(URL_RE, " ")
      .replace(ANGLE_EMAIL_RE, " ")
      .replace(MAILTO_EMAIL_RE, " ")
      .replace(EMAIL_RE, " ")
      .replace(new RegExp(GV_DEMO_CODE_RE.source, "giu"), " ")
      .replace(new RegExp(GV_RECEIPT_CODE_RE.source, "giu"), " ")
      .replace(new RegExp(SPREAD_EMOJI_DIGITS_RE.source, "gu"), (match) =>
        EMOJI_OR_KEYCAP_RE.test(match) ? " " : match
      ),
    " "
  )

  cleaned = maskStatementDescription(cleaned).masked
  cleaned = cleaned.replace(DECREE_13_MASK_BRACKET_RE, " ").replace(DECREE_13_MASKED_TAIL_RE, " ")
  cleaned = stripGroupedDigitRuns(cleaned).replace(/\d{6,}/g, " ")

  for (const pattern of BANNED_BANK_LABEL_JARGON_RE) {
    cleaned = cleaned.replace(new RegExp(pattern.source, pattern.flags), " ")
  }

  for (let pass = 0; pass < 3; pass += 1) {
    const next = cleaned.replace(EMPTY_BRACKETS_RE, " ")
    if (next === cleaned) break
    cleaned = next
  }

  cleaned = cleaned
    .replace(/\u2014/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-\u2013·|,:;]+|[\s\-\u2013·|,:;]+$/g, "")
    .replace(LEADING_SAO_KE_PREFIX_RE, "")
    .trim()

  cleaned = truncateCodePoints(cleaned, MAX_BANK_LABEL_CHARS).trim()
  if (
    !cleaned ||
    GENERIC_BANK_LABEL_RE.test(cleaned) ||
    !/\p{L}/u.test(cleaned) ||
    hasGroupedSixPlusDigits(cleaned) ||
    detectTextPiiKinds(cleaned).length > 0 ||
    containsGvCode(cleaned)
  ) {
    return "ngân hàng"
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
          shortStatus: `Ghi nhận ${countLabel} vị trí chênh lệch chuỗi số dư, cần đối chiếu thêm với bản gốc ngân hàng`,
          detailedStatus: `Ghi nhận ${countLabel} vị trí chênh lệch chuỗi số dư, cần đối chiếu thêm với bản sao kê gốc từ ngân hàng (chênh lệch có thể phát sinh từ thứ tự sắp xếp, giao dịch chuyển trang hoặc định dạng xuất tệp).`,
          commentStatus: `Trạng thái chuỗi số dư: ghi nhận ${countLabel} vị trí chênh lệch giữa các dòng, cần đối chiếu thêm với bản gốc ngân hàng để làm rõ (có thể do định dạng xuất tệp hoặc thứ tự giao dịch).`,
        }
      }
      return {
        shortStatus: "Ghi nhận chênh lệch chuỗi số dư, cần đối chiếu thêm với bản gốc ngân hàng",
        detailedStatus:
          "Ghi nhận chênh lệch chuỗi số dư, cần đối chiếu thêm với bản sao kê gốc từ ngân hàng (chênh lệch có thể phát sinh từ thứ tự sắp xếp, giao dịch chuyển trang hoặc định dạng xuất tệp).",
        commentStatus:
          "Trạng thái chuỗi số dư: ghi nhận chênh lệch giữa các dòng, cần đối chiếu thêm với bản gốc ngân hàng để làm rõ (có thể do định dạng xuất tệp hoặc thứ tự giao dịch).",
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
    default:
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
  if (result.summary.truncated && (parts.length === 0 || totalRows >= MAX_PARSED_ROWS)) {
    parts.push(`${formatGroupedInt(totalRows)} dòng giao dịch đầu tiên`)
  }
  return parts.length > 0 ? parts.join(" · ") : null
}

interface AssembledCaptionsParams {
  readonly bankLabel: string
  readonly isSample: boolean
  readonly isAiColumnOverride: boolean
  readonly totalRows: number
  readonly matchedGvCount: number
  readonly unmatchedInboundCount: number
  readonly outboundCount: number
  readonly totalInboundVnd: number
  readonly matchedGvVnd: number
  readonly totalOutboundVnd: number
  readonly skippedInvalidRows: number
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
    isAiColumnOverride,
    totalRows,
    matchedGvCount,
    unmatchedInboundCount,
    outboundCount,
    totalInboundVnd,
    matchedGvVnd,
    totalOutboundVnd,
    skippedInvalidRows,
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
  const skippedRowsText = skippedInvalidRows > 0 ? formatGroupedInt(skippedInvalidRows) : null

  const processingScopeShort = isAiColumnOverride
    ? "đối soát trên trình duyệt, AI hỗ trợ nhận diện cột từ mẫu đã ẩn danh"
    : "100% trên trình duyệt"

  // 1. Zalo / Group message (compact, scannable mobile format)
  const zaloLines: string[] = [
    isSample
      ? `Kết quả thử đối soát sao kê mẫu ${bankLabel} (Dữ liệu mẫu minh họa)`
      : `Cập nhật đối soát sao kê ${bankLabel} (${processingScopeShort})`,
    `Tổng cộng: ${totalRowsText} giao dịch · Khớp mã GV: ${matchedGvCountText} giao dịch (${matchedGvVndText})`,
    `Tổng tiền vào: ${inboundVndText} · Tổng tiền ra: ${outboundVndText}`,
    `Số dư liên tục: ${balanceCopy.shortStatus}.`,
  ]
  if (skippedRowsText) {
    zaloLines.push(`Lưu ý phạm vi: ${skippedRowsText} dòng không đọc được số tiền, chưa tính vào tổng.`)
  }
  if (truncationSummary) {
    zaloLines.push(`Phạm vi đọc trên trình duyệt: ${truncationSummary}.`)
  }
  if (sha256Short) {
    zaloLines.push(`Mã vân tay tệp gốc (SHA-256): ${sha256Short}…`)
  }
  zaloLines.push(
    `Đã ẩn thông tin cá nhân theo Nghị định 13/2023 (tệp sao kê không tải lên máy chủ). Tự kiểm tra lại độc lập tại: ${toolUrl}`
  )

  // 2. Facebook / Fanpage structured transparency announcement
  const fbLines: string[] = [
    isSample
      ? `Kết quả thử đối soát sao kê mẫu ${bankLabel} (Dữ liệu mẫu minh họa)`
      : isAiColumnOverride
        ? `Công bố kết quả đối soát sao kê ${bankLabel} (đối soát trên trình duyệt, AI hỗ trợ nhận diện cột từ mẫu đã ẩn danh)`
        : `Công bố kết quả đối soát sao kê ${bankLabel} (độc lập trên trình duyệt)`,
    "",
    `- Số lượng giao dịch đã kiểm tra: ${totalRowsText} giao dịch (${matchedGvCountText} giao dịch khớp mã GV · ${unmatchedInboundCountText} khoản thu chưa có mã GV · ${outboundCountText} khoản chi).`,
    `- Tổng hợp thu/chi: Tổng tiền vào ${inboundVndText} (khớp mã GV: ${matchedGvVndText}) · Tổng tiền ra ${outboundVndText}.`,
    `- Kiểm tra chuỗi số dư liên tục: ${balanceCopy.detailedStatus}`,
  ]
  if (skippedRowsText) {
    fbLines.push(`- Lưu ý phạm vi: ${skippedRowsText} dòng không đọc được số tiền nên chưa tính vào tổng thu/chi.`)
  }
  if (truncationSummary) {
    fbLines.push(`- Phạm vi kiểm tra trên trình duyệt: ${truncationSummary}.`)
  }
  if (sha256Short) {
    fbLines.push(
      `- Mã vân tay tệp gốc (SHA-256, 12 ký tự đầu): ${sha256Short}… (người giữ tệp gốc có thể tự kiểm chứng lại).`
    )
  }
  fbLines.push(
    "- Bảo vệ dữ liệu cá nhân: Tự động ẩn SĐT, CCCD và số tài khoản theo Nghị định 13/2023; tệp sao kê không tải lên máy chủ Give. Kết quả mang tính tham khảo đối chiếu, không thay thế xác nhận của ngân hàng.",
    "",
    `Tự thả tệp sao kê để kiểm tra độc lập miễn phí 100% trên trình duyệt tại: ${toolUrl}`,
    "#MinhBachSaoKe #DoiSoatSaoKe #GiveVN"
  )

  // 3. Neutral community comment reply (3-4 objective, polite, non-accusatory lines)
  const commentLead = isSample
    ? `Mình vừa chạy thử đối soát trên bộ sao kê mẫu minh họa ${bankLabel} (${totalRowsText} giao dịch, ${matchedGvCountText} giao dịch khớp mã GV; tổng tiền vào ${inboundVndText}, tổng tiền ra ${outboundVndText}).`
    : isAiColumnOverride
      ? `Mình vừa đối soát tệp sao kê ${bankLabel} trên trình duyệt, AI hỗ trợ nhận diện cột từ mẫu đã ẩn danh (${totalRowsText} giao dịch, ${matchedGvCountText} giao dịch khớp mã GV; tổng tiền vào ${inboundVndText}, tổng tiền ra ${outboundVndText}).`
      : `Mình vừa chạy đối soát độc lập tệp sao kê ${bankLabel} ngay trên trình duyệt (${totalRowsText} giao dịch, ${matchedGvCountText} giao dịch khớp mã GV; tổng tiền vào ${inboundVndText}, tổng tiền ra ${outboundVndText}).`

  const commentSecondParts: string[] = [balanceCopy.commentStatus]
  if (skippedRowsText) {
    commentSecondParts.push(`(${skippedRowsText} dòng không đọc được số tiền, chưa tính vào tổng.)`)
  }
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
  return detectTextPiiKinds(text).length === 0 && !containsGvCode(text) && !text.includes("\u2014")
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
  const isAiColumnOverride = !isSample && result.layout.detectionMethod === "ai-override"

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
  const skippedInvalidRows = sanitizeNonNegativeInt(result.summary.skippedInvalidRows, MAX_SAFE_COUNT)

  const bankLabel =
    result.layout.bankId === "generic" ? "ngân hàng" : scrubStatementAuditBankLabel(result.layout.bankName)
  const sha256Short = normalizeStatementAuditSha256Short(options.sha256Hex, result.sourceKind)
  const balanceCopy = buildNeutralBalanceCopy(result)
  const truncationSummary = buildTruncationSummary(result, totalRows)

  const sharedParams = {
    isSample,
    isAiColumnOverride,
    totalRows,
    matchedGvCount,
    unmatchedInboundCount,
    outboundCount,
    totalInboundVnd,
    matchedGvVnd,
    totalOutboundVnd,
    skippedInvalidRows,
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
    bankLabel: "ngân hàng",
    sha256Short: null,
  })

  return {
    ...fallback,
    toolUrl,
    sha256Short: null,
    isSample,
  }
}
