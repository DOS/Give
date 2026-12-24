import { bankByBin, BANKS, type Bank } from "./banks"
import { qrMatrixToSvgPath } from "./campaign-poster"
import { drawQrMatrix, resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import { encodeQrMatrix, type QrMatrix } from "./viral-sharing"

/**
 * Pure browser-local VietQR Poster, Vector SVG, Canvas 2D & Caption Engine
 * (Give v24 Phase 1 — DOS/Give#585).
 *
 * Strict privacy & engineering invariants:
 * - 100% browser-safe and SSR-safe: zero backend dependencies, zero network
 *   requests, zero browser persistence APIs, zero external font/image loads.
 * - Byte-for-byte EMVCo / NAPAS247 VietQR TLV + CRC-16/CCITT-FALSE parity.
 * - Exact `BigInt` integer VND validation & formatting up to 13 digits
 *   (`9_999_999_999_999n`, the EMVCo tag 54 ceiling).
 * - Mandatory demo-placeholder watermark and Give zero-custody disclaimer on
 *   every generated poster and caption.
 */

// ---------------------------------------------------------------------------
// Constants & Brand Copy
// ---------------------------------------------------------------------------

const NAPAS_AID = "A000000727"
const NAPAS_ACCOUNT_SERVICE_CODE = "QRIBFTTA"
const VND_CURRENCY_CODE = "704"
const COUNTRY_CODE_VN = "VN"

export const MAX_VIETQR_AMOUNT_DIGITS = 13
export const MAX_VIETQR_VND = 9_999_999_999_999n
export const MAX_TRANSFER_NOTE_ASCII_LENGTH = 25
export const DECREE_93_MAX_COLLECTION_DAYS = 90

export const DEMO_PLACEHOLDER_ACCOUNT = "0000000000"
export const DEMO_MARKER_PREFIX = "[MẪU MINH HỌA]"
export const DEMO_WATERMARK_TEXT = "MẪU MINH HỌA — KHÔNG CHUYỂN TIỀN"

export const NON_CUSTODY_FOOTER_LINE_1 =
  "Give.vn không thu hộ / không giữ tiền · Không xác minh tài khoản ngoài nền tảng"
export const NON_CUSTODY_FOOTER_LINE_2 = "Đối chiếu sao kê độc lập với người gây quỹ"
export const NON_CUSTODY_FOOTER_TEXT = `${NON_CUSTODY_FOOTER_LINE_1} · ${NON_CUSTODY_FOOTER_LINE_2}`

export const GIVE_STATEMENT_CHECKER_URL = "https://give.vn/kiem-tra-sao-ke"
export const GIVE_HOME_URL = "https://give.vn"

const SVG_SANS_FONT = '"Be Vietnam Pro", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
const MONO_FONT = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"

const ACCOUNT_NUMBER_REGEX = /^[A-Z0-9]{6,20}$/
const EMV_ANS_REGEX = /^[\x20-\x7e]+$/
const SYNTHETIC_SEQUENTIAL_ACCOUNTS = new Set([
  "0123456789",
  "1234567890",
  "123456789",
  "12345678",
  "1234567",
  "123456",
  "9876543210",
  "0000123456",
  "0000000001",
])

// ---------------------------------------------------------------------------
// Error Type
// ---------------------------------------------------------------------------

export type BrowserVietQrErrorCode =
  | "VIETQR_BANK_BIN_INVALID"
  | "VIETQR_CONSUMER_ID_INVALID"
  | "VIETQR_AMOUNT_INVALID"
  | "VIETQR_TEXT_INVALID"
  | "VIETQR_PAYLOAD_INVALID"

export class BrowserVietQrError extends Error {
  constructor(
    readonly code: BrowserVietQrErrorCode,
    message: string
  ) {
    super(message)
    this.name = "BrowserVietQrError"
  }
}

// ---------------------------------------------------------------------------
// Formats, Themes & Presets
// ---------------------------------------------------------------------------

export type PosterFormatId = "feed_4x5" | "story_9x16" | "square_1x1"

export interface PosterFormatSpec {
  readonly id: PosterFormatId
  readonly label: string
  readonly shortLabel: string
  readonly aspectLabel: string
  readonly width: number
  readonly height: number
  readonly recommendedFor: string
}

export const POSTER_FORMATS: Record<PosterFormatId, PosterFormatSpec> = {
  feed_4x5: {
    id: "feed_4x5",
    label: "Zalo / Facebook Feed (4:5)",
    shortLabel: "Feed 4:5",
    aspectLabel: "4:5",
    width: 1080,
    height: 1350,
    recommendedFor: "Bài đăng Facebook, Zalo, nhóm cộng đồng",
  },
  story_9x16: {
    id: "story_9x16",
    label: "Story / Reels (9:16)",
    shortLabel: "Story 9:16",
    aspectLabel: "9:16",
    width: 1080,
    height: 1920,
    recommendedFor: "Facebook Story, Zalo Khoảnh khắc, Reels",
  },
  square_1x1: {
    id: "square_1x1",
    label: "Vuông (1:1)",
    shortLabel: "Vuông 1:1",
    aspectLabel: "1:1",
    width: 1080,
    height: 1080,
    recommendedFor: "Bài đăng đa nền tảng, ảnh nhóm, in ấn nhỏ",
  },
}

export const POSTER_FORMAT_LIST: readonly PosterFormatSpec[] = [
  POSTER_FORMATS.feed_4x5,
  POSTER_FORMATS.story_9x16,
  POSTER_FORMATS.square_1x1,
]

export type PosterThemeId = "emerald" | "ink" | "warm"

export interface PosterThemeSpec {
  readonly id: PosterThemeId
  readonly label: string
  readonly description: string
  readonly bg: string
  readonly surface: string
  readonly surfaceRaised: string
  readonly border: string
  readonly text: string
  readonly muted: string
  readonly primary: string
  readonly primaryFg: string
  readonly primarySoft: string
  readonly accentBar: string
  readonly qrCardBg: string
  readonly qrCardBorder: string
  readonly qrDark: string
  readonly warningBg: string
  readonly warningText: string
  readonly dangerBg: string
  readonly dangerText: string
  readonly noteBg: string
  readonly noteBorder: string
}

/** High-contrast palettes aligned with DESIGN.md semantic tokens. */
export const POSTER_THEMES: Record<PosterThemeId, PosterThemeSpec> = {
  emerald: {
    id: "emerald",
    label: "Give Emerald",
    description: "Nền trắng sáng, điểm nhấn xanh ngọc minh bạch chuẩn Give.vn",
    bg: "#FFFFFF",
    surface: "#F7F8FA",
    surfaceRaised: "#FFFFFF",
    border: "#E6E8EC",
    text: "#111318",
    muted: "#5B6270",
    primary: "#047857",
    primaryFg: "#FFFFFF",
    primarySoft: "#ECFDF5",
    accentBar: "#047857",
    qrCardBg: "#FFFFFF",
    qrCardBorder: "#E6E8EC",
    qrDark: "#111318",
    warningBg: "#FFFAEB",
    warningText: "#B54708",
    dangerBg: "#FEF3F2",
    dangerText: "#B42318",
    noteBg: "#ECFDF5",
    noteBorder: "#047857",
  },
  ink: {
    id: "ink",
    label: "Tối giản đậm",
    description: "Nền tối sâu tương phản cao, khung QR trắng sắc nét dễ quét",
    bg: "#0F1115",
    surface: "#171A20",
    surfaceRaised: "#1E222A",
    border: "#2A2F38",
    text: "#F2F4F7",
    muted: "#A3AAB8",
    primary: "#34D399",
    primaryFg: "#052E22",
    primarySoft: "#0B2A21",
    accentBar: "#34D399",
    qrCardBg: "#FFFFFF",
    qrCardBorder: "#2A2F38",
    qrDark: "#111318",
    warningBg: "#2A1F0A",
    warningText: "#FDB022",
    dangerBg: "#2D1412",
    dangerText: "#F97066",
    noteBg: "#0B2A21",
    noteBorder: "#34D399",
  },
  warm: {
    id: "warm",
    label: "Ấm áp cộng đồng",
    description: "Tông giấy ấm gần gũi cùng điểm nhấn cam đất và xanh minh bạch",
    bg: "#FFFBF5",
    surface: "#FFF7ED",
    surfaceRaised: "#FFFFFF",
    border: "#E7D5C0",
    text: "#111318",
    muted: "#5B6270",
    primary: "#C2410C",
    primaryFg: "#FFFFFF",
    primarySoft: "#FFEDD5",
    accentBar: "#C2410C",
    qrCardBg: "#FFFFFF",
    qrCardBorder: "#E7D5C0",
    qrDark: "#111318",
    warningBg: "#FFFAEB",
    warningText: "#B54708",
    dangerBg: "#FEF3F2",
    dangerText: "#B42318",
    noteBg: "#FFF7ED",
    noteBorder: "#C2410C",
  },
}

export const POSTER_THEME_LIST: readonly PosterThemeSpec[] = [
  POSTER_THEMES.emerald,
  POSTER_THEMES.ink,
  POSTER_THEMES.warm,
]

export type VietQrPosterPresetId =
  "emergency_medical" | "highland_scholarship" | "disaster_relief" | "community_project"

export interface VietQrPosterInput {
  /** 6-digit NAPAS bank BIN from `BANKS` (e.g. "970436"). */
  bankBin: string
  /** Bank account number (6–20 ASCII alphanumerics after trimming spaces/dashes). */
  accountNumber: string
  /** Account holder name printed on the poster. */
  accountHolderName: string
  /** Campaign headline displayed on poster and captions. */
  campaignTitle: string
  /** Organizer, group, or individual name (optional). */
  organizerName?: string
  /** Optional fundraising goal in VND (string, e.g. "100.000.000"). */
  targetAmountVnd?: string
  /** Optional suggested/preset donation amount embedded into dynamic VietQR (string, e.g. "200.000"). */
  presetAmountVnd?: string
  /** Transfer content (normalized to <= 25 printable ASCII chars for EMVCo tag 62.08). */
  transferNote?: string
  /** Optional receiving deadline in ISO calendar date `YYYY-MM-DD`. */
  deadlineDate?: string
  /** Optional campaign start date in ISO calendar date `YYYY-MM-DD` (defaults to today when checking 90-day duration). */
  startDate?: string
  /** Whether the organizer declares a dedicated bank account per Decree 93/2021 Art. 17. */
  dedicatedAccountDeclared?: boolean
  /** Optional short beneficiary/transparency note. */
  beneficiaryNote?: string
}

export interface VietQrPosterPreset {
  readonly id: VietQrPosterPresetId
  readonly label: string
  readonly badge: string
  readonly description: string
  readonly defaultDurationDays: number
  readonly input: VietQrPosterInput
}

/**
 * 4 ready-to-preview Vietnamese presets.
 * Every preset strictly uses synthetic placeholder account `"0000000000"` and
 * `[MẪU MINH HỌA]` markers so presets NEVER point to any real bank account.
 */
export const VIETQR_POSTER_PRESETS: readonly VietQrPosterPreset[] = [
  {
    id: "emergency_medical",
    label: "Hỗ trợ viện phí khẩn cấp",
    badge: "Y tế · Khẩn cấp",
    description: "Kêu gọi viện phí minh bạch kèm số tiền gợi ý và nội dung chuyển khoản ngắn gọn.",
    defaultDurationDays: 30,
    input: {
      bankBin: "970436",
      accountNumber: DEMO_PLACEHOLDER_ACCOUNT,
      accountHolderName: "NGUYEN VAN A [MẪU MINH HỌA]",
      campaignTitle: "[MẪU MINH HỌA] Hỗ trợ viện phí phẫu thuật cho bé Minh An",
      organizerName: "Nhóm Thiện Nguyện Bếp Ấm (Mẫu)",
      targetAmountVnd: "80.000.000",
      presetAmountVnd: "200.000",
      transferNote: "Ung ho vien phi Minh An",
      dedicatedAccountDeclared: true,
      beneficiaryNote: "Công khai biên lai viện phí & sao kê hằng tuần",
    },
  },
  {
    id: "highland_scholarship",
    label: "Học bổng vùng cao",
    badge: "Giáo dục · Học bổng",
    description: "Vận động học bổng & dụng cụ học tập cho điểm trường vùng cao trước năm học mới.",
    defaultDurationDays: 45,
    input: {
      bankBin: "970415",
      accountNumber: DEMO_PLACEHOLDER_ACCOUNT,
      accountHolderName: "CLB TIEP SUC [MẪU MINH HỌA]",
      campaignTitle: "[MẪU MINH HỌA] Tiếp sức 50 suất học bổng học sinh vùng cao",
      organizerName: "CLB Tiếp Sức Đến Trường (Mẫu)",
      targetAmountVnd: "100.000.000",
      presetAmountVnd: "500.000",
      transferNote: "Hoc bong vung cao 2026",
      dedicatedAccountDeclared: true,
      beneficiaryNote: "Trao trực tiếp tại điểm trường có xác nhận Ban Giám hiệu",
    },
  },
  {
    id: "disaster_relief",
    label: "Cứu trợ thiên tai",
    badge: "Cứu trợ · Bão lũ",
    description: "VietQR tĩnh để người ủng hộ tự chọn số tiền, tập trung cứu trợ nhanh trong 14 ngày.",
    defaultDurationDays: 14,
    input: {
      bankBin: "970418",
      accountNumber: DEMO_PLACEHOLDER_ACCOUNT,
      accountHolderName: "BAN CUU TRO [MẪU MINH HỌA]",
      campaignTitle: "[MẪU MINH HỌA] Cứu trợ nhu yếu phẩm khẩn cấp sau bão lũ",
      organizerName: "Ban Vận Động Cứu Trợ Cộng Đồng (Mẫu)",
      targetAmountVnd: "150.000.000",
      presetAmountVnd: "",
      transferNote: "Cuu tro bao lu mien Trung",
      dedicatedAccountDeclared: true,
      beneficiaryNote: "Phối hợp UBND/UBMTTQ xã · Công khai hóa đơn & danh sách trao",
    },
  },
  {
    id: "community_project",
    label: "Dự án cộng đồng",
    badge: "Cộng đồng · Công trình",
    description: "Gây quỹ công trình nước sạch, thư viện hoặc cầu dân sinh gắn mốc nghiệm thu rõ ràng.",
    defaultDurationDays: 60,
    input: {
      bankBin: "970422",
      accountNumber: DEMO_PLACEHOLDER_ACCOUNT,
      accountHolderName: "DU AN XANH [MẪU MINH HỌA]",
      campaignTitle: "[MẪU MINH HỌA] Lắp đặt hệ thống lọc nước sạch điểm trường xã",
      organizerName: "Sáng Kiến Nước Sạch Cộng Đồng (Mẫu)",
      targetAmountVnd: "120.000.000",
      presetAmountVnd: "300.000",
      transferNote: "Nuoc sach diem truong",
      dedicatedAccountDeclared: true,
      beneficiaryNote: "Công khai hợp đồng lắp đặt, kiểm định mẫu nước & biên bản bàn giao",
    },
  },
] as const

const PRESET_MAP = new Map<VietQrPosterPresetId, VietQrPosterPreset>(
  VIETQR_POSTER_PRESETS.map((preset) => [preset.id, preset])
)

export function getVietQrPosterPreset(id: VietQrPosterPresetId): VietQrPosterPreset {
  return PRESET_MAP.get(id) ?? VIETQR_POSTER_PRESETS[0]
}

// ---------------------------------------------------------------------------
// EMVCo VietQR Encoder, CRC16 & Validators
// ---------------------------------------------------------------------------

/**
 * CRC-16/CCITT-FALSE (polynomial 0x1021, initial value 0xFFFF) over UTF-8
 * bytes, returned as 4 uppercase hex characters. Matches EMVCo & NAPAS247.
 */
export function crc16CcittFalse(input: string): string {
  let crc = 0xffff
  for (const byte of new TextEncoder().encode(input)) {
    crc ^= byte << 8
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0")
}

/** True when a VietQR payload ends in `"6304"` followed by a valid CRC-16/CCITT-FALSE. */
export function hasValidVietQrCrc(payload: string): boolean {
  const match = /^([\s\S]*6304)([0-9A-F]{4})$/.exec(payload)
  return match !== null && crc16CcittFalse(match[1]) === match[2]
}

/**
 * Strips Vietnamese diacritics (including `đ`/`Đ` -> `d`/`D`), removes
 * non-printable and non-ASCII characters, collapses whitespace, and trims to
 * `maxLen` (`<= 25` chars) so every Vietnamese banking app scans cleanly.
 */
export function normalizeTransferNoteAscii(raw: string, maxLen = MAX_TRANSFER_NOTE_ASCII_LENGTH): string {
  const clampedLimit = Number.isFinite(maxLen)
    ? Math.max(0, Math.min(MAX_TRANSFER_NOTE_ASCII_LENGTH, Math.floor(maxLen)))
    : MAX_TRANSFER_NOTE_ASCII_LENGTH
  if (!raw || clampedLimit === 0) return ""

  const ascii = raw
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()

  if (ascii.length <= clampedLimit) return ascii
  return ascii.slice(0, clampedLimit).trimEnd()
}

function stripTransferNoteAsciiUncapped(raw: string): string {
  if (!raw) return ""
  return raw
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

/**
 * Trims whitespace and dashes and uppercases ASCII characters.
 * Use `isValidAccountNumber()` to verify the normalized result matches `^[A-Z0-9]{6,20}$`.
 */
export function normalizeAccountNumber(raw: string): string {
  return raw.replace(/[\s-]+/g, "").toUpperCase()
}

export function isValidAccountNumber(raw: string): boolean {
  return ACCOUNT_NUMBER_REGEX.test(normalizeAccountNumber(raw))
}

/** Uppercases account holder name with clean single-space separation and control chars removed. */
export function normalizeAccountHolderName(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleUpperCase("vi-VN")
}

/**
 * Exact `BigInt` VND parser for positive whole-dong amounts.
 * Accepts plain digits or consistent 3-digit dot/comma/space grouping with
 * optional trailing currency symbol (`₫`, `đ`, `VND`, `VNĐ`).
 * Rejects empty strings, zero, negatives, floats/decimals, scientific notation,
 * malformed grouping, and values exceeding 13 digits (`> 9_999_999_999_999n`).
 */
export function parsePositiveVndBigInt(raw: string): bigint | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.startsWith("-") || trimmed.startsWith("+")) return null

  const withoutCurrency = trimmed.replace(/[ \u00a0\u202f]*(?:vn[dđ]|₫|đ)$/i, "").trim()
  if (!withoutCurrency) return null

  const isPlainDigits = /^[0-9]+$/.test(withoutCurrency)
  const isDotGrouped = /^0*[0-9]{1,3}(?:\.[0-9]{3})+$/.test(withoutCurrency)
  const isCommaGrouped = /^0*[0-9]{1,3}(?:,[0-9]{3})+$/.test(withoutCurrency)
  const isSpaceGrouped = /^0*[0-9]{1,3}(?:[ \u00a0\u202f][0-9]{3})+$/.test(withoutCurrency)

  if (!isPlainDigits && !isDotGrouped && !isCommaGrouped && !isSpaceGrouped) {
    return null
  }

  const digits = withoutCurrency.replace(/[^0-9]/g, "").replace(/^0+/, "")
  if (digits.length === 0 || digits.length > MAX_VIETQR_AMOUNT_DIGITS) {
    return null
  }

  try {
    const parsed = BigInt(digits)
    if (parsed <= 0n || parsed > MAX_VIETQR_VND) return null
    return parsed
  } catch {
    return null
  }
}

/** Formats an exact `BigInt` whole-VND amount with Vietnamese dot grouping (`200000n` -> `"200.000 ₫"`). */
export function formatVndExact(amount: bigint): string {
  const isNegative = amount < 0n
  const absDigits = (isNegative ? -amount : amount).toString()
  const grouped = absDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ".")
  return `${isNegative ? "-" : ""}${grouped} ₫`
}

/** Detects synthetic placeholder accounts (e.g. `0000000000`, all-same-digit, sequential demo runs). */
export function isDemoPlaceholderAccount(accountNumber: string): boolean {
  const normalized = normalizeAccountNumber(accountNumber)
  if (!normalized) return false
  if (/^([0-9A-Z])\1{5,19}$/.test(normalized)) return true
  if (SYNTHETIC_SEQUENTIAL_ACCOUNTS.has(normalized)) return true
  if (/^(DEMO|TEST|MAU)[0-9A-Z]*$/.test(normalized)) return true
  return false
}

function encodeTlv(id: string, value: string): string {
  if (value.length < 1 || value.length > 99) {
    throw new BrowserVietQrError("VIETQR_PAYLOAD_INVALID", `Data object ${id} must hold 1-99 characters`)
  }
  return id + String(value.length).padStart(2, "0") + value
}

export interface BrowserVietQrParams {
  bin: string
  accountNumber: string
  amountVnd?: bigint | null
  transferNote?: string
}

/**
 * Pure browser-local EMVCo / NAPAS247 VietQR payload encoder (account transfer `QRIBFTTA`).
 * Produces byte-for-byte identical payloads to the server VietQR encoder:
 * `00`="01", `01`="12" (dynamic when `amountVnd > 0n`) or "11" (static),
 * `38` (NAPAS AID `A000000727` + BIN/account + `QRIBFTTA`), `53`="704",
 * optional `54` (exact whole VND), `58`="VN", optional `62.08` (normalized ASCII note),
 * `6304` + CRC-16/CCITT-FALSE.
 */
export function encodeBrowserVietQr(params: BrowserVietQrParams): string {
  const bin = params.bin.trim()
  if (!/^\d{6}$/.test(bin)) {
    throw new BrowserVietQrError("VIETQR_BANK_BIN_INVALID", "Bank BIN must be 6 digits")
  }

  const normalizedAccount = normalizeAccountNumber(params.accountNumber)
  if (!/^[0-9A-Z]{1,20}$/.test(normalizedAccount)) {
    throw new BrowserVietQrError("VIETQR_CONSUMER_ID_INVALID", "Account number must be 1-20 ASCII letters or digits")
  }

  let dynamicAmountDigits: string | null = null
  if (params.amountVnd !== undefined && params.amountVnd !== null) {
    if (params.amountVnd < 0n || params.amountVnd > MAX_VIETQR_VND) {
      throw new BrowserVietQrError(
        "VIETQR_AMOUNT_INVALID",
        "Amount must be a positive whole number of VND, at most 13 digits"
      )
    }
    if (params.amountVnd > 0n) {
      dynamicAmountDigits = params.amountVnd.toString()
    }
  }

  const isDynamic = dynamicAmountDigits !== null
  const beneficiary = encodeTlv("00", bin) + encodeTlv("01", normalizedAccount)
  const consumerInfo = encodeTlv(
    "38",
    encodeTlv("00", NAPAS_AID) + encodeTlv("01", beneficiary) + encodeTlv("02", NAPAS_ACCOUNT_SERVICE_CODE)
  )

  let payload =
    encodeTlv("00", "01") + encodeTlv("01", isDynamic ? "12" : "11") + consumerInfo + encodeTlv("53", VND_CURRENCY_CODE)

  if (dynamicAmountDigits !== null) {
    payload += encodeTlv("54", dynamicAmountDigits)
  }

  payload += encodeTlv("58", COUNTRY_CODE_VN)

  const purpose = params.transferNote
    ? normalizeTransferNoteAscii(params.transferNote, MAX_TRANSFER_NOTE_ASCII_LENGTH)
    : ""
  if (purpose.length > 0) {
    if (!EMV_ANS_REGEX.test(purpose)) {
      throw new BrowserVietQrError("VIETQR_TEXT_INVALID", "Purpose must contain printable ASCII characters only")
    }
    payload += encodeTlv("62", encodeTlv("08", purpose))
  }

  payload += "6304"
  return payload + crc16CcittFalse(payload)
}

// ---------------------------------------------------------------------------
// Date Helpers & Decree 93 Evaluation Engine
// ---------------------------------------------------------------------------

interface ParsedCalendarDate {
  readonly year: number
  readonly month: number
  readonly day: number
  readonly iso: string
  readonly displayVi: string
  readonly utcMs: number
}

function parseIsoCalendarDate(raw: string | undefined): ParsedCalendarDate | null {
  if (!raw) return null
  const trimmed = raw.trim()
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
  if (!match) return null

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return null

  const utcMs = Date.UTC(year, month - 1, day)
  const check = new Date(utcMs)
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null
  }

  const dd = String(day).padStart(2, "0")
  const mm = String(month).padStart(2, "0")
  return {
    year,
    month,
    day,
    iso: `${year}-${mm}-${dd}`,
    displayVi: `${dd}/${mm}/${year}`,
    utcMs,
  }
}

function resolveTodayIso(todayIso?: string): ParsedCalendarDate {
  const parsed = parseIsoCalendarDate(todayIso)
  if (parsed) return parsed

  try {
    const vnIso = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date())
    const parsedVn = parseIsoCalendarDate(vnIso)
    if (parsedVn) return parsedVn
  } catch {
    // Fall back to UTC calendar date if timezone data is unavailable.
  }

  const now = new Date()
  const fallbackIso = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-${String(now.getUTCDate()).padStart(2, "0")}`
  return parseIsoCalendarDate(fallbackIso)!
}

/** Adds `days` calendar days to an ISO `YYYY-MM-DD` date. */
export function addCalendarDaysIso(baseIso: string | undefined, days: number): string {
  const base = resolveTodayIso(baseIso)
  const target = new Date(base.utcMs + Math.trunc(days) * 86_400_000)
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, "0")}-${String(target.getUTCDate()).padStart(2, "0")}`
}

/** Builds a fresh preset input with a live valid deadline (`today + defaultDurationDays`, <= 90 days). */
export function buildPresetPosterInput(presetId: VietQrPosterPresetId, todayIso?: string): VietQrPosterInput {
  const preset = getVietQrPosterPreset(presetId)
  return {
    ...preset.input,
    deadlineDate: addCalendarDaysIso(todayIso, preset.defaultDurationDays),
  }
}

function sanitizeDisplayText(raw: string | undefined, maxLength: number): string {
  if (typeof raw !== "string") return ""
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  const chars = Array.from(cleaned)
  if (chars.length <= maxLength) return cleaned
  return chars.slice(0, maxLength).join("").trimEnd()
}

function sanitizePlainTextForCaption(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

export type PosterDiagnosticSeverity = "error" | "warning" | "info"

export type PosterDiagnosticCode =
  | "invalid_bank_bin"
  | "invalid_account_number"
  | "account_number_napas_length_warning"
  | "missing_account_holder"
  | "missing_campaign_title"
  | "invalid_target_amount"
  | "invalid_preset_amount"
  | "preset_exceeds_target"
  | "invalid_deadline_date"
  | "deadline_in_past"
  | "decree93_exceeds_90_days"
  | "demo_placeholder_account"
  | "transfer_note_normalized"
  | "transfer_note_truncated"
  | "dedicated_account_reminder"

export interface PosterDiagnostic {
  readonly code: PosterDiagnosticCode
  readonly severity: PosterDiagnosticSeverity
  readonly field?: keyof VietQrPosterInput
  readonly title: string
  readonly message: string
}

export interface VietQrPosterModel {
  readonly bankBin: string
  readonly bankShortName: string
  readonly bankFullName: string
  readonly accountNumber: string
  readonly accountHolderName: string
  readonly campaignTitle: string
  readonly organizerName: string | null
  readonly beneficiaryNote: string | null
  readonly targetAmountVnd: bigint | null
  readonly targetAmountText: string | null
  readonly presetAmountVnd: bigint | null
  readonly presetAmountText: string | null
  readonly transferNoteRaw: string
  readonly transferNoteAscii: string
  readonly deadlineDateIso: string | null
  readonly deadlineDateDisplay: string | null
  readonly durationDays: number | null
  readonly isPastDeadline: boolean
  readonly exceedsDecree93Limit: boolean
  readonly dedicatedAccountDeclared: boolean
  readonly isDemoPlaceholder: boolean
  readonly isDynamicQr: boolean
  readonly qrPayload: string
  readonly qrMatrix: QrMatrix
}

export interface VietQrPosterEvaluation {
  readonly isValid: boolean
  readonly hasErrors: boolean
  readonly hasWarnings: boolean
  readonly isDemoPlaceholder: boolean
  readonly diagnostics: readonly PosterDiagnostic[]
  readonly qrPayload: string | null
  readonly qrMatrix: QrMatrix | null
  readonly model: VietQrPosterModel | null
}

/**
 * Validates and evaluates user poster input purely in the browser, running:
 * - Bank BIN lookup against NAPAS `BANKS`
 * - Account number & holder normalization
 * - Exact `BigInt` target & preset VND parsing
 * - Transfer note ASCII normalization (`<= 25` chars)
 * - Decree 93/2021 Article 8.2 checks (`> 90` days scoped reminder and past deadline warnings)
 * - Synthetic demo placeholder account detection (`isDemoPlaceholder`)
 * - Deterministic VietQR payload & QR module matrix generation
 */
export function evaluatePosterInput(input: VietQrPosterInput, todayIso?: string): VietQrPosterEvaluation {
  const diagnostics: PosterDiagnostic[] = []
  const today = resolveTodayIso(todayIso)

  const trimmedBin = (input.bankBin ?? "").trim()
  const bank: Bank | null = bankByBin(trimmedBin)
  if (!bank) {
    diagnostics.push({
      code: "invalid_bank_bin",
      severity: "error",
      field: "bankBin",
      title: "Ngân hàng chưa hợp lệ",
      message: `Vui lòng chọn một trong ${BANKS.length} ngân hàng tại Việt Nam hỗ trợ chuyển khoản VietQR.`,
    })
  }

  const normalizedAccount = normalizeAccountNumber(input.accountNumber ?? "")
  const accountValid = ACCOUNT_NUMBER_REGEX.test(normalizedAccount)
  if (!accountValid) {
    diagnostics.push({
      code: "invalid_account_number",
      severity: "error",
      field: "accountNumber",
      title: "Số tài khoản chưa hợp lệ",
      message: "Số tài khoản cần gồm 6–20 ký tự chữ cái không dấu hoặc chữ số (A–Z, 0–9).",
    })
  } else if (normalizedAccount.length === 20) {
    diagnostics.push({
      code: "account_number_napas_length_warning",
      severity: "warning",
      field: "accountNumber",
      title: "Số tài khoản dài 20 ký tự",
      message:
        "Hầu hết ứng dụng ngân hàng khuyến nghị tối đa 19 ký tự cho số tài khoản VietQR. Hãy quét thử trên ứng dụng ngân hàng trước khi phát hành.",
    })
  }

  const isDemoPlaceholder = accountValid && isDemoPlaceholderAccount(normalizedAccount)
  if (isDemoPlaceholder) {
    diagnostics.push({
      code: "demo_placeholder_account",
      severity: "warning",
      field: "accountNumber",
      title: "Đang dùng số tài khoản mẫu minh họa",
      message:
        "Poster sẽ tự động đóng dấu 'MẪU MINH HỌA — KHÔNG CHUYỂN TIỀN'. Hãy nhập số tài khoản riêng của chiến dịch trước khi chia sẻ công khai.",
    })
  }

  const accountHolderName = normalizeAccountHolderName(input.accountHolderName ?? "")
  if (!accountHolderName) {
    diagnostics.push({
      code: "missing_account_holder",
      severity: "error",
      field: "accountHolderName",
      title: "Thiếu tên chủ tài khoản",
      message: "Vui lòng nhập họ tên chủ tài khoản hoặc tên quỹ để người ủng hộ đối chiếu trước khi chuyển khoản.",
    })
  }

  const campaignTitle = sanitizeDisplayText(input.campaignTitle, 140)
  if (!campaignTitle) {
    diagnostics.push({
      code: "missing_campaign_title",
      severity: "error",
      field: "campaignTitle",
      title: "Thiếu tiêu đề chiến dịch",
      message: "Vui lòng nhập tiêu đề ngắn gọn nêu rõ mục đích gây quỹ và đối tượng thụ hưởng.",
    })
  }

  const organizerName = sanitizeDisplayText(input.organizerName, 80) || null
  const beneficiaryNote = sanitizeDisplayText(input.beneficiaryNote, 140) || null

  const rawTarget = (input.targetAmountVnd ?? "").trim()
  let targetAmountVnd: bigint | null = null
  if (rawTarget.length > 0) {
    targetAmountVnd = parsePositiveVndBigInt(rawTarget)
    if (targetAmountVnd === null) {
      diagnostics.push({
        code: "invalid_target_amount",
        severity: "error",
        field: "targetAmountVnd",
        title: "Mục tiêu VND chưa hợp lệ",
        message: "Mục tiêu cần là số nguyên dương tính bằng VND (không nhập số thập phân, tối đa 13 chữ số).",
      })
    }
  }

  const rawPreset = (input.presetAmountVnd ?? "").trim()
  let presetAmountVnd: bigint | null = null
  let presetAmountError = false
  if (rawPreset.length > 0) {
    presetAmountVnd = parsePositiveVndBigInt(rawPreset)
    if (presetAmountVnd === null) {
      presetAmountError = true
      diagnostics.push({
        code: "invalid_preset_amount",
        severity: "error",
        field: "presetAmountVnd",
        title: "Số tiền gợi ý chưa hợp lệ",
        message: "Số tiền gợi ý trong mã VietQR phải là số nguyên dương bằng VND, tối đa 13 chữ số.",
      })
    } else if (targetAmountVnd !== null && presetAmountVnd > targetAmountVnd) {
      diagnostics.push({
        code: "preset_exceeds_target",
        severity: "warning",
        field: "presetAmountVnd",
        title: "Số tiền gợi ý vượt quá mục tiêu chiến dịch",
        message: "Số tiền điền sẵn trên mã QR đang cao hơn mục tiêu tổng — hãy kiểm tra lại tránh nhập nhầm số 0.",
      })
    }
  }

  const transferNoteRaw = sanitizeDisplayText(input.transferNote, 80)
  const fullAsciiNote = stripTransferNoteAsciiUncapped(transferNoteRaw)
  const transferNoteAscii = normalizeTransferNoteAscii(transferNoteRaw, MAX_TRANSFER_NOTE_ASCII_LENGTH)
  if (transferNoteRaw.length > 0) {
    if (fullAsciiNote.length > MAX_TRANSFER_NOTE_ASCII_LENGTH) {
      diagnostics.push({
        code: "transfer_note_truncated",
        severity: "info",
        field: "transferNote",
        title: "Nội dung chuyển khoản đã rút gọn còn tối đa 25 ký tự",
        message: `Mã VietQR áp dụng tối đa 25 ký tự không dấu để mọi app ngân hàng quét ổn định: "${transferNoteAscii}".`,
      })
    } else if (transferNoteAscii !== transferNoteRaw) {
      diagnostics.push({
        code: "transfer_note_normalized",
        severity: "info",
        field: "transferNote",
        title: "Đã chuyển nội dung chuyển khoản sang chữ không dấu",
        message: `Nội dung nhúng vào mã VietQR: "${transferNoteAscii}".`,
      })
    }
  }

  const rawDeadline = (input.deadlineDate ?? "").trim()
  let deadlineParsed: ParsedCalendarDate | null = null
  let durationDays: number | null = null
  let isPastDeadline = false
  let exceedsDecree93Limit = false

  if (rawDeadline.length > 0) {
    deadlineParsed = parseIsoCalendarDate(rawDeadline)
    if (!deadlineParsed) {
      diagnostics.push({
        code: "invalid_deadline_date",
        severity: "error",
        field: "deadlineDate",
        title: "Ngày hạn tiếp nhận chưa hợp lệ",
        message: "Vui lòng chọn ngày đúng định dạng YYYY-MM-DD (lịch dương hợp lệ).",
      })
    } else {
      const startParsed = parseIsoCalendarDate(input.startDate) ?? today
      const daysUntilDeadline = Math.round((deadlineParsed.utcMs - today.utcMs) / 86_400_000)
      durationDays = Math.round((deadlineParsed.utcMs - startParsed.utcMs) / 86_400_000)

      if (daysUntilDeadline < 0) {
        isPastDeadline = true
        diagnostics.push({
          code: "deadline_in_past",
          severity: "warning",
          field: "deadlineDate",
          title: "Hạn tiếp nhận đã qua",
          message:
            "Ngày kết thúc tiếp nhận đã ở trong quá khứ. Theo Nghị định 93/2021/NĐ-CP, cần dừng tiếp nhận đúng hạn và công khai kết quả vận động.",
        })
      }

      if (durationDays > DECREE_93_MAX_COLLECTION_DAYS) {
        exceedsDecree93Limit = true
        diagnostics.push({
          code: "decree93_exceeds_90_days",
          severity: "warning",
          field: "deadlineDate",
          title: "Lưu ý tham khảo: thời gian dự kiến trên 90 ngày (Khoản 2 Điều 8 NĐ 93/2021)",
          message: `Hiện tại: ${durationDays} ngày (tính tham khảo, không phải kết luận tuân thủ hay vi phạm). Khoản 2 Điều 8 Nghị định 93/2021/NĐ-CP quy định mốc không quá 90 ngày kể từ ngày phát động cuộc vận động cho cơ quan, tổ chức thuộc Điều 6 cứu trợ thiên tai, dịch bệnh, sự cố — trừ khi thực hiện theo cam kết với tổ chức, cá nhân đóng góp hoặc Ban Vận động cấp tỉnh trở lên quyết định kéo dài (đơn vị không tự gia hạn; dừng nhận và đóng tài khoản theo Điểm a Khoản 1 Điều 9). Cá nhân vận động thực hiện riêng theo Điều 17 & Mẫu số 01 Phụ lục; hỗ trợ bệnh nhân mắc bệnh hiểm nghèo (Điều 22–24) hay mục đích thiện nguyện khác ngoài phạm vi Khoản 2 Điều 8 vẫn cần tuân thủ quy định liên quan và thời hạn đã cam kết.`,
        })
      }
    }
  }

  const dedicatedAccountDeclared = input.dedicatedAccountDeclared !== false
  if (!dedicatedAccountDeclared) {
    diagnostics.push({
      code: "dedicated_account_reminder",
      severity: "warning",
      field: "dedicatedAccountDeclared",
      title: "Khuyến nghị mở tài khoản ngân hàng riêng (Điều 17 NĐ 93/2021)",
      message:
        "Cá nhân/tổ chức vận động từ thiện nên dùng 1 tài khoản ngân hàng tách biệt cho từng đợt kêu gọi để sao kê đầu vào – đầu ra hoàn toàn minh bạch.",
    })
  }

  const hasErrors = diagnostics.some((d) => d.severity === "error")
  const hasWarnings = diagnostics.some((d) => d.severity === "warning")

  let qrPayload: string | null = null
  let qrMatrix: QrMatrix | null = null
  let model: VietQrPosterModel | null = null

  if (bank && accountValid && !presetAmountError) {
    qrPayload = encodeBrowserVietQr({
      bin: bank.bin,
      accountNumber: normalizedAccount,
      amountVnd: presetAmountVnd,
      transferNote: transferNoteAscii || undefined,
    })
    qrMatrix = encodeQrMatrix(qrPayload)
    model = {
      bankBin: bank.bin,
      bankShortName: bank.shortName,
      bankFullName: bank.name,
      accountNumber: normalizedAccount,
      accountHolderName: accountHolderName || "[CHƯA NHẬP CHỦ TÀI KHOẢN]",
      campaignTitle: campaignTitle || "[CHƯA NHẬP TIÊU ĐỀ CHIẾN DỊCH]",
      organizerName,
      beneficiaryNote,
      targetAmountVnd,
      targetAmountText: targetAmountVnd !== null ? formatVndExact(targetAmountVnd) : null,
      presetAmountVnd,
      presetAmountText: presetAmountVnd !== null ? formatVndExact(presetAmountVnd) : null,
      transferNoteRaw,
      transferNoteAscii,
      deadlineDateIso: deadlineParsed?.iso ?? null,
      deadlineDateDisplay: deadlineParsed?.displayVi ?? null,
      durationDays,
      isPastDeadline,
      exceedsDecree93Limit,
      dedicatedAccountDeclared,
      isDemoPlaceholder,
      isDynamicQr: presetAmountVnd !== null && presetAmountVnd > 0n,
      qrPayload,
      qrMatrix,
    }
  }

  return {
    isValid: !hasErrors && model !== null,
    hasErrors,
    hasWarnings,
    isDemoPlaceholder,
    diagnostics,
    qrPayload,
    qrMatrix,
    model,
  }
}

// ---------------------------------------------------------------------------
// Vector SVG Poster Renderer (Zero External Network Requests)
// ---------------------------------------------------------------------------

/** Strictly escapes text for XML/SVG text nodes and attributes (`<`, `>`, `&`, `"`, `'`). */
export function escapeSvgText(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

/** Deterministic word-wrapper for SVG text lines with code-point safe ellipsis. */
function wrapSvgTextLines(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const clean = text.replace(/\s+/g, " ").trim()
  if (!clean || maxLines <= 0 || maxCharsPerLine <= 1) return []

  const words = clean.split(" ")
  const lines: string[] = []
  let current = ""

  for (let i = 0; i < words.length; i++) {
    const word = words[i]!
    const candidate = current ? `${current} ${word}` : word
    if (Array.from(candidate).length <= maxCharsPerLine) {
      current = candidate
      continue
    }

    if (current) {
      lines.push(current)
      current = word
    } else {
      const chars = Array.from(word)
      lines.push(`${chars.slice(0, Math.max(1, maxCharsPerLine - 1)).join("")}…`)
      current = ""
    }

    if (lines.length === maxLines) {
      const last = lines[maxLines - 1]!
      if (!last.endsWith("…")) {
        const chars = Array.from(last)
        lines[maxLines - 1] = `${chars
          .slice(0, Math.max(1, maxCharsPerLine - 1))
          .join("")
          .trimEnd()}…`
      }
      return lines
    }
  }

  if (current) {
    if (lines.length < maxLines) {
      const chars = Array.from(current)
      if (chars.length <= maxCharsPerLine) {
        lines.push(current)
      } else {
        lines.push(
          `${chars
            .slice(0, Math.max(1, maxCharsPerLine - 1))
            .join("")
            .trimEnd()}…`
        )
      }
    } else {
      const last = lines[maxLines - 1]!
      const chars = Array.from(last.replace(/…$/, ""))
      lines[maxLines - 1] = `${chars
        .slice(0, Math.max(1, maxCharsPerLine - 1))
        .join("")
        .trimEnd()}…`
    }
  }

  return lines
}

export interface PosterRenderOptions {
  format: PosterFormatId
  theme: PosterThemeId
}

interface ResolvedPosterLayout {
  readonly spec: PosterFormatSpec
  readonly theme: PosterThemeSpec
  readonly padX: number
  readonly contentW: number
  readonly headerY: number
  readonly titleY: number
  readonly titleFontSize: number
  readonly titleLineHeight: number
  readonly titleMaxChars: number
  readonly titleMaxLines: number
  readonly organizerFontSize: number
  readonly mainCardY: number
  readonly mainCardH: number
  readonly qrSize: number
  readonly isStackedQr: boolean
  readonly decreeY: number
  readonly decreeH: number
  readonly footerY: number
  readonly footerH: number
}

function resolvePosterLayout(options: PosterRenderOptions): ResolvedPosterLayout {
  const spec = POSTER_FORMATS[options.format] ?? POSTER_FORMATS.feed_4x5
  const theme = POSTER_THEMES[options.theme] ?? POSTER_THEMES.emerald
  const padX = 64
  const contentW = spec.width - padX * 2

  if (spec.id === "story_9x16") {
    return {
      spec,
      theme,
      padX,
      contentW,
      headerY: 56,
      titleY: 124,
      titleFontSize: 48,
      titleLineHeight: 60,
      titleMaxChars: 33,
      titleMaxLines: 3,
      organizerFontSize: 24,
      mainCardY: 368,
      mainCardH: 1032,
      qrSize: 440,
      isStackedQr: true,
      decreeY: 1424,
      decreeH: 340,
      footerY: 1796,
      footerH: 124,
    }
  }

  if (spec.id === "square_1x1") {
    return {
      spec,
      theme,
      padX,
      contentW,
      headerY: 36,
      titleY: 96,
      titleFontSize: 36,
      titleLineHeight: 46,
      titleMaxChars: 44,
      titleMaxLines: 2,
      organizerFontSize: 21,
      mainCardY: 236,
      mainCardH: 516,
      qrSize: 324,
      isStackedQr: false,
      decreeY: 772,
      decreeH: 192,
      footerY: 982,
      footerH: 98,
    }
  }

  // Default: feed_4x5 (1080 × 1350)
  return {
    spec,
    theme,
    padX,
    contentW,
    headerY: 44,
    titleY: 108,
    titleFontSize: 42,
    titleLineHeight: 52,
    titleMaxChars: 38,
    titleMaxLines: 3,
    organizerFontSize: 23,
    mainCardY: 324,
    mainCardH: 592,
    qrSize: 376,
    isStackedQr: false,
    decreeY: 940,
    decreeH: 264,
    footerY: 1232,
    footerH: 118,
  }
}

function getDeadlineSummaryText(model: VietQrPosterModel): string {
  if (!model.deadlineDateDisplay) return "Chưa đặt hạn cụ thể"
  if (model.isPastDeadline) return `${model.deadlineDateDisplay} (Đã quá hạn)`
  if (model.exceedsDecree93Limit && model.durationDays !== null) {
    return `${model.deadlineDateDisplay} (${model.durationDays} ngày)`
  }
  return model.deadlineDateDisplay
}

/**
 * Generates a self-contained crisp vector SVG poster with zero external assets.
 * Embeds the EMVCo VietQR matrix via `qrMatrixToSvgPath()`, Decree 93
 * transparency strip, demo watermark stamp when `model.isDemoPlaceholder` is
 * true, and mandatory Give zero-custody footer.
 */
export function buildPosterSvg(model: VietQrPosterModel, options: PosterRenderOptions): string {
  const layout = resolvePosterLayout(options)
  const { spec, theme, padX, contentW } = layout
  const qrPath = qrMatrixToSvgPath(model.qrMatrix)

  const titleLines = wrapSvgTextLines(model.campaignTitle, layout.titleMaxChars, layout.titleMaxLines)
  const organizerText = model.organizerName ? (wrapSvgTextLines(model.organizerName, 54, 1)[0] ?? "") : ""
  const holderLines = wrapSvgTextLines(model.accountHolderName, layout.isStackedQr ? 36 : 24, 2)
  const noteDisplay = model.transferNoteAscii || "(Không đặt sẵn — người gửi tự ghi)"
  const deadlineText = getDeadlineSummaryText(model)
  const targetText = model.targetAmountText ?? "Tự do theo nhu cầu thực tế"
  const dedicatedText = model.dedicatedAccountDeclared
    ? "Tài khoản ngân hàng riêng (Điều 17)"
    : "Khuyến nghị tách tài khoản riêng (Điều 17)"

  const parts: string[] = []
  const ariaLabel = `Poster VietQR ${model.campaignTitle} — ${model.bankShortName} ${model.accountNumber}`
  const descText = `${model.isDemoPlaceholder ? `${DEMO_WATERMARK_TEXT}. ` : ""}${model.campaignTitle}. Ngân hàng ${model.bankShortName}, STK ${model.accountNumber}, Chủ TK ${model.accountHolderName}. ${NON_CUSTODY_FOOTER_TEXT}`

  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${spec.width} ${spec.height}" width="${spec.width}" height="${spec.height}" role="img" aria-label="${escapeSvgText(ariaLabel)}">`
  )
  parts.push(`<title>${escapeSvgText(model.campaignTitle)}</title>`)
  parts.push(`<desc>${escapeSvgText(descText)}</desc>`)

  // Background + top bar
  parts.push(`<rect x="0" y="0" width="${spec.width}" height="${spec.height}" fill="${theme.bg}" />`)
  parts.push(`<rect x="0" y="0" width="${spec.width}" height="16" fill="${theme.accentBar}" />`)

  // Header row: Badge left + Give.vn brand right
  const badgeText = model.isDemoPlaceholder ? DEMO_WATERMARK_TEXT : "VIETQR MINH BẠCH · NĐ 93/2021"
  const badgeBg = model.isDemoPlaceholder ? theme.dangerBg : theme.primarySoft
  const badgeFg = model.isDemoPlaceholder ? theme.dangerText : theme.primary
  const badgeW = model.isDemoPlaceholder ? 548 : 420

  parts.push(`<rect x="${padX}" y="${layout.headerY}" width="${badgeW}" height="44" rx="6" fill="${badgeBg}" />`)
  parts.push(
    `<text x="${padX + 20}" y="${layout.headerY + 29}" font-family='${SVG_SANS_FONT}' font-size="20" font-weight="700" fill="${badgeFg}">${escapeSvgText(badgeText)}</text>`
  )

  // Brand mark top-right
  const brandMarkX = spec.width - padX - 148
  parts.push(
    `<rect x="${brandMarkX}" y="${layout.headerY + 2}" width="40" height="40" rx="6" fill="${theme.primary}" />`
  )
  parts.push(
    `<text x="${brandMarkX + 20}" y="${layout.headerY + 30}" text-anchor="middle" font-family='${SVG_SANS_FONT}' font-size="24" font-weight="700" fill="${theme.primaryFg}">G</text>`
  )
  parts.push(
    `<text x="${brandMarkX + 52}" y="${layout.headerY + 31}" font-family='${SVG_SANS_FONT}' font-size="28" font-weight="700" fill="${theme.text}">Give.vn</text>`
  )

  // Campaign title & organizer
  let titleBottomY = layout.titleY
  titleLines.forEach((line, idx) => {
    const y = layout.titleY + layout.titleFontSize + idx * layout.titleLineHeight
    parts.push(
      `<text x="${padX}" y="${y}" font-family='${SVG_SANS_FONT}' font-size="${layout.titleFontSize}" font-weight="700" fill="${theme.text}">${escapeSvgText(line)}</text>`
    )
    titleBottomY = y
  })

  if (organizerText) {
    parts.push(
      `<text x="${padX}" y="${titleBottomY + 38}" font-family='${SVG_SANS_FONT}' font-size="${layout.organizerFontSize}" font-weight="500" fill="${theme.muted}">${escapeSvgText(`Đơn vị tổ chức: ${organizerText}`)}</text>`
    )
  }

  // Main VietQR + Bank Card
  parts.push(
    `<rect x="${padX}" y="${layout.mainCardY}" width="${contentW}" height="${layout.mainCardH}" rx="8" fill="${theme.surface}" stroke="${theme.border}" stroke-width="2" />`
  )

  let qrBoxX: number
  let qrBoxY: number
  let detailsX: number
  let detailsY: number
  let detailsW: number

  if (layout.isStackedQr) {
    // Story 9:16: Centered QR on top, Bank details below
    qrBoxX = Math.floor(padX + (contentW - layout.qrSize) / 2)
    qrBoxY = layout.mainCardY + 34
    detailsX = padX + 44
    detailsY = qrBoxY + layout.qrSize + 34
    detailsW = contentW - 88
  } else {
    // Feed 4:5 & Square 1:1: QR left, Bank details right
    const innerPad = spec.id === "square_1x1" ? 32 : 40
    qrBoxX = padX + innerPad
    qrBoxY = Math.floor(layout.mainCardY + (layout.mainCardH - layout.qrSize) / 2)
    detailsX = qrBoxX + layout.qrSize + (spec.id === "square_1x1" ? 36 : 44)
    detailsY = layout.mainCardY + (spec.id === "square_1x1" ? 28 : 32)
    detailsW = padX + contentW - innerPad - detailsX
  }

  // White QR container + vector path
  const qrFramePad = 14
  parts.push(
    `<rect x="${qrBoxX - qrFramePad}" y="${qrBoxY - qrFramePad}" width="${layout.qrSize + qrFramePad * 2}" height="${layout.qrSize + qrFramePad * 2}" rx="6" fill="${theme.qrCardBg}" stroke="${theme.qrCardBorder}" stroke-width="2" />`
  )

  if (model.qrMatrix.size > 0 && qrPath) {
    const scale = layout.qrSize / model.qrMatrix.size
    parts.push(
      `<g transform="translate(${qrBoxX} ${qrBoxY}) scale(${scale.toFixed(6)})"><path d="${qrPath}" fill="${theme.qrDark}" shape-rendering="crispEdges" /></g>`
    )
  }

  // Demo Watermark Stamp directly over QR when isDemoPlaceholder === true
  if (model.isDemoPlaceholder) {
    const cx = qrBoxX + layout.qrSize / 2
    const cy = qrBoxY + layout.qrSize / 2
    const stampW = layout.qrSize + 36
    const stampH = 60
    parts.push(
      `<g transform="translate(${cx} ${cy}) rotate(-18)">` +
        `<rect x="${-stampW / 2}" y="${-stampH / 2}" width="${stampW}" height="${stampH}" rx="6" fill="${theme.dangerBg}" fill-opacity="0.96" stroke="${theme.dangerText}" stroke-width="3" />` +
        `<text x="0" y="7" text-anchor="middle" font-family='${SVG_SANS_FONT}' font-size="18" font-weight="700" fill="${theme.dangerText}">${escapeSvgText(DEMO_WATERMARK_TEXT)}</text>` +
        `</g>`
    )
  }

  // Bank Details Block
  const isCompact = spec.id === "square_1x1"
  let dy = detailsY

  parts.push(
    `<text x="${detailsX}" y="${dy + 20}" font-family='${SVG_SANS_FONT}' font-size="18" font-weight="700" fill="${theme.primary}">${escapeSvgText(model.isDynamicQr ? "QUÉT VIETQR (ĐÃ ĐIỀN SỐ TIỀN)" : "QUÉT VIETQR CHUYỂN KHOẢN")}</text>`
  )
  dy += isCompact ? 34 : 40

  // Bank name
  parts.push(
    `<text x="${detailsX}" y="${dy + 34}" font-family='${SVG_SANS_FONT}' font-size="${isCompact ? 30 : 34}" font-weight="700" fill="${theme.text}">${escapeSvgText(model.bankShortName)}</text>`
  )
  dy += isCompact ? 46 : 52

  if (!isCompact) {
    const fullBankLine = wrapSvgTextLines(model.bankFullName, layout.isStackedQr ? 56 : 36, 1)[0] ?? model.bankFullName
    parts.push(
      `<text x="${detailsX}" y="${dy + 16}" font-family='${SVG_SANS_FONT}' font-size="19" font-weight="400" fill="${theme.muted}">${escapeSvgText(fullBankLine)}</text>`
    )
    dy += 34
  }

  // Account number (sans-serif tabular numerals per DESIGN.md)
  parts.push(
    `<text x="${detailsX}" y="${dy + 20}" font-family='${SVG_SANS_FONT}' font-size="18" font-weight="500" fill="${theme.muted}">Số tài khoản nhận</text>`
  )
  dy += 28
  parts.push(
    `<text x="${detailsX}" y="${dy + (isCompact ? 34 : 40)}" font-family='${SVG_SANS_FONT}' font-size="${isCompact ? 34 : 40}" font-weight="700" font-variant-numeric="tabular-nums" fill="${theme.text}">${escapeSvgText(model.accountNumber)}</text>`
  )
  dy += isCompact ? 50 : 58

  // Account holder name
  parts.push(
    `<text x="${detailsX}" y="${dy + 18}" font-family='${SVG_SANS_FONT}' font-size="18" font-weight="500" fill="${theme.muted}">Chủ tài khoản</text>`
  )
  dy += 26
  holderLines.forEach((line, idx) => {
    parts.push(
      `<text x="${detailsX}" y="${dy + 24 + idx * 30}" font-family='${SVG_SANS_FONT}' font-size="${isCompact ? 23 : 25}" font-weight="700" fill="${theme.text}">${escapeSvgText(line)}</text>`
    )
  })
  dy += holderLines.length * 30 + (isCompact ? 14 : 20)

  // Preset amount row (if set)
  if (model.presetAmountText) {
    const pillH = isCompact ? 46 : 52
    parts.push(
      `<rect x="${detailsX}" y="${dy}" width="${detailsW}" height="${pillH}" rx="6" fill="${theme.primarySoft}" />`
    )
    parts.push(
      `<text x="${detailsX + 18}" y="${dy + Math.round(pillH * 0.65)}" font-family='${SVG_SANS_FONT}' font-size="${isCompact ? 20 : 22}" font-weight="700" fill="${theme.primary}">${escapeSvgText(`Số tiền gợi ý: ${model.presetAmountText}`)}</text>`
    )
    dy += pillH + (isCompact ? 14 : 18)
  }

  // ASCII Transfer Note box (monospace for unambiguous copying per DESIGN.md)
  const noteBoxH = isCompact ? 82 : 94
  parts.push(
    `<rect x="${detailsX}" y="${dy}" width="${detailsW}" height="${noteBoxH}" rx="6" fill="${theme.noteBg}" stroke="${theme.noteBorder}" stroke-width="2" />`
  )
  parts.push(
    `<text x="${detailsX + 18}" y="${dy + 28}" font-family='${SVG_SANS_FONT}' font-size="17" font-weight="600" fill="${theme.muted}">Nội dung chuyển khoản (không dấu)</text>`
  )
  parts.push(
    `<text x="${detailsX + 18}" y="${dy + (isCompact ? 62 : 70)}" font-family='${MONO_FONT}' font-size="${isCompact ? 22 : 25}" font-weight="700" letter-spacing="0.025em" fill="${theme.text}">${escapeSvgText(noteDisplay)}</text>`
  )

  // Decree 93 Transparency Strip
  parts.push(
    `<rect x="${padX}" y="${layout.decreeY}" width="${contentW}" height="${layout.decreeH}" rx="8" fill="${theme.surface}" stroke="${theme.border}" stroke-width="2" />`
  )

  const decPadX = padX + 32
  const decInnerW = contentW - 64
  const decTitleY = layout.decreeY + (isCompact ? 36 : 42)
  parts.push(
    `<text x="${decPadX}" y="${decTitleY}" font-family='${SVG_SANS_FONT}' font-size="20" font-weight="700" fill="${theme.primary}">THÔNG TIN MINH BẠCH THEO NGHỊ ĐỊNH 93/2021/NĐ-CP</text>`
  )

  const colGap = 24
  const colW = Math.floor((decInnerW - colGap * 2) / 3)
  const colY = decTitleY + (isCompact ? 26 : 34)
  const deadlineColor = model.isPastDeadline ? theme.warningText : theme.text
  const dedicatedColor = model.dedicatedAccountDeclared ? theme.text : theme.warningText

  const decreeColumns = [
    { label: "Mục tiêu vận động", value: targetText, color: theme.text },
    { label: "Hạn tiếp nhận", value: deadlineText, color: deadlineColor },
    { label: "Nguyên tắc tài khoản", value: dedicatedText, color: dedicatedColor },
  ] as const

  decreeColumns.forEach((col, idx) => {
    const cx = decPadX + idx * (colW + colGap)
    parts.push(
      `<text x="${cx}" y="${colY + 20}" font-family='${SVG_SANS_FONT}' font-size="17" font-weight="500" fill="${theme.muted}">${escapeSvgText(col.label)}</text>`
    )
    const valLines = wrapSvgTextLines(col.value, 22, 2)
    valLines.forEach((line, lIdx) => {
      parts.push(
        `<text x="${cx}" y="${colY + 50 + lIdx * 28}" font-family='${SVG_SANS_FONT}' font-size="${isCompact ? 20 : 22}" font-weight="700" fill="${col.color}">${escapeSvgText(line)}</text>`
      )
    })
  })

  if (!isCompact && model.beneficiaryNote) {
    const noteLine = wrapSvgTextLines(`Ghi chú thụ hưởng & chứng từ: ${model.beneficiaryNote}`, 78, 2)
    const noteStartY = layout.decreeY + layout.decreeH - (noteLine.length > 1 ? 56 : 32)
    noteLine.forEach((line, idx) => {
      parts.push(
        `<text x="${decPadX}" y="${noteStartY + idx * 28}" font-family='${SVG_SANS_FONT}' font-size="19" font-weight="400" fill="${theme.muted}">${escapeSvgText(line)}</text>`
      )
    })
  }

  // Mandatory Non-Custody Footer
  parts.push(
    `<line x1="${padX}" y1="${layout.footerY}" x2="${spec.width - padX}" y2="${layout.footerY}" stroke="${theme.border}" stroke-width="2" />`
  )
  parts.push(
    `<text x="${spec.width / 2}" y="${layout.footerY + (isCompact ? 40 : 46)}" text-anchor="middle" font-family='${SVG_SANS_FONT}' font-size="19" font-weight="600" fill="${theme.text}">${escapeSvgText(NON_CUSTODY_FOOTER_LINE_1)}</text>`
  )
  parts.push(
    `<text x="${spec.width / 2}" y="${layout.footerY + (isCompact ? 72 : 80)}" text-anchor="middle" font-family='${SVG_SANS_FONT}' font-size="18" font-weight="500" fill="${theme.muted}">${escapeSvgText(`${NON_CUSTODY_FOOTER_LINE_2} · give.vn`)}</text>`
  )

  parts.push("</svg>")
  return parts.join("\n")
}

// ---------------------------------------------------------------------------
// Canvas 2D Poster Renderer (Crisp 1080px PNG Output)
// ---------------------------------------------------------------------------

function fillRoundedRectCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  fill: string,
  stroke?: string,
  lineWidth = 2
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2))
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + width - r, y)
  ctx.quadraticCurveTo(x + width, y, x + width, y + r)
  ctx.lineTo(x + width, y + height - r)
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height)
  ctx.lineTo(x + r, y + height)
  ctx.quadraticCurveTo(x, y + height, x, y + height - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
  if (stroke) {
    ctx.strokeStyle = stroke
    ctx.lineWidth = lineWidth
    ctx.stroke()
  }
}

/**
 * Renders the VietQR Poster onto an `HTMLCanvasElement` at full 1080px export
 * resolution (`1080×1350`, `1080×1920`, or `1080×1080`) ready for `exportCanvasPng()`.
 */
export function renderPosterToCanvas(
  canvas: HTMLCanvasElement,
  model: VietQrPosterModel,
  options: PosterRenderOptions
): void {
  const layout = resolvePosterLayout(options)
  const { spec, theme, padX, contentW } = layout

  canvas.width = spec.width
  canvas.height = spec.height
  const ctx = canvas.getContext("2d")
  if (!ctx) return

  const sansFont = resolveCanvasSansFont()
  const isCompact = spec.id === "square_1x1"

  // Background + top accent bar
  ctx.fillStyle = theme.bg
  ctx.fillRect(0, 0, spec.width, spec.height)
  ctx.fillStyle = theme.accentBar
  ctx.fillRect(0, 0, spec.width, 16)

  // Header badge
  const badgeText = model.isDemoPlaceholder ? DEMO_WATERMARK_TEXT : "VIETQR MINH BẠCH · NĐ 93/2021"
  const badgeBg = model.isDemoPlaceholder ? theme.dangerBg : theme.primarySoft
  const badgeFg = model.isDemoPlaceholder ? theme.dangerText : theme.primary
  ctx.font = `700 20px ${sansFont}`
  const badgeW = Math.min(contentW - 180, Math.ceil(ctx.measureText(badgeText).width + 40))
  fillRoundedRectCanvas(ctx, padX, layout.headerY, badgeW, 44, 6, badgeBg)
  ctx.fillStyle = badgeFg
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.fillText(badgeText, padX + 20, layout.headerY + 23)

  // Give.vn brand mark top-right
  const brandMarkX = spec.width - padX - 148
  fillRoundedRectCanvas(ctx, brandMarkX, layout.headerY + 2, 40, 40, 6, theme.primary)
  ctx.fillStyle = theme.primaryFg
  ctx.font = `700 24px ${sansFont}`
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText("G", brandMarkX + 20, layout.headerY + 23)

  ctx.textAlign = "left"
  ctx.fillStyle = theme.text
  ctx.font = `700 28px ${sansFont}`
  ctx.fillText("Give.vn", brandMarkX + 52, layout.headerY + 23)

  // Campaign title
  ctx.textBaseline = "top"
  ctx.fillStyle = theme.text
  ctx.font = `700 ${layout.titleFontSize}px ${sansFont}`
  const titleLines = wrapCanvasLines(ctx, model.campaignTitle, contentW, layout.titleMaxLines)
  let cursorY = layout.titleY
  for (const line of titleLines) {
    ctx.fillText(line, padX, cursorY)
    cursorY += layout.titleLineHeight
  }

  // Organizer line
  if (model.organizerName) {
    ctx.font = `500 ${layout.organizerFontSize}px ${sansFont}`
    ctx.fillStyle = theme.muted
    const orgLine = wrapCanvasLines(ctx, `Đơn vị tổ chức: ${model.organizerName}`, contentW, 1)[0] ?? ""
    ctx.fillText(orgLine, padX, cursorY + 10)
  }

  // Main VietQR + Bank Details Card
  fillRoundedRectCanvas(ctx, padX, layout.mainCardY, contentW, layout.mainCardH, 8, theme.surface, theme.border, 2)

  let qrBoxX: number
  let qrBoxY: number
  let detailsX: number
  let detailsY: number
  let detailsW: number

  if (layout.isStackedQr) {
    qrBoxX = Math.floor(padX + (contentW - layout.qrSize) / 2)
    qrBoxY = layout.mainCardY + 34
    detailsX = padX + 44
    detailsY = qrBoxY + layout.qrSize + 34
    detailsW = contentW - 88
  } else {
    const innerPad = isCompact ? 32 : 40
    qrBoxX = padX + innerPad
    qrBoxY = Math.floor(layout.mainCardY + (layout.mainCardH - layout.qrSize) / 2)
    detailsX = qrBoxX + layout.qrSize + (isCompact ? 36 : 44)
    detailsY = layout.mainCardY + (isCompact ? 28 : 32)
    detailsW = padX + contentW - innerPad - detailsX
  }

  // QR white frame + sharp modules
  const qrFramePad = 14
  fillRoundedRectCanvas(
    ctx,
    qrBoxX - qrFramePad,
    qrBoxY - qrFramePad,
    layout.qrSize + qrFramePad * 2,
    layout.qrSize + qrFramePad * 2,
    6,
    theme.qrCardBg,
    theme.qrCardBorder,
    2
  )
  drawQrMatrix(ctx, model.qrMatrix, qrBoxX, qrBoxY, layout.qrSize)

  // Demo watermark stamp over QR when isDemoPlaceholder === true
  if (model.isDemoPlaceholder) {
    const cx = qrBoxX + layout.qrSize / 2
    const cy = qrBoxY + layout.qrSize / 2
    const stampW = layout.qrSize + 28
    const stampH = 58
    const canTransform =
      typeof ctx.save === "function" &&
      typeof ctx.translate === "function" &&
      typeof ctx.rotate === "function" &&
      typeof ctx.restore === "function"

    if (canTransform) {
      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate((-18 * Math.PI) / 180)
      fillRoundedRectCanvas(ctx, -stampW / 2, -stampH / 2, stampW, stampH, 6, theme.dangerBg, theme.dangerText, 3)
      ctx.fillStyle = theme.dangerText
      ctx.font = `700 18px ${sansFont}`
      ctx.textAlign = "center"
      ctx.textBaseline = "middle"
      ctx.fillText(DEMO_WATERMARK_TEXT, 0, 1)
      ctx.restore()
    } else {
      fillRoundedRectCanvas(
        ctx,
        cx - stampW / 2,
        cy - stampH / 2,
        stampW,
        stampH,
        6,
        theme.dangerBg,
        theme.dangerText,
        3
      )
      ctx.fillStyle = theme.dangerText
      ctx.font = `700 18px ${sansFont}`
      ctx.textAlign = "center"
      ctx.textBaseline = "middle"
      ctx.fillText(DEMO_WATERMARK_TEXT, cx, cy + 1)
    }
    ctx.textAlign = "left"
    ctx.textBaseline = "top"
  }

  // Bank Details column / block
  let dy = detailsY
  ctx.textAlign = "left"
  ctx.textBaseline = "top"

  ctx.font = `700 18px ${sansFont}`
  ctx.fillStyle = theme.primary
  ctx.fillText(model.isDynamicQr ? "QUÉT VIETQR (ĐÃ ĐIỀN SỐ TIỀN)" : "QUÉT VIETQR CHUYỂN KHOẢN", detailsX, dy)
  dy += isCompact ? 34 : 40

  ctx.font = `700 ${isCompact ? 30 : 34}px ${sansFont}`
  ctx.fillStyle = theme.text
  ctx.fillText(model.bankShortName, detailsX, dy)
  dy += isCompact ? 44 : 50

  if (!isCompact) {
    ctx.font = `400 19px ${sansFont}`
    ctx.fillStyle = theme.muted
    const fullBank = wrapCanvasLines(ctx, model.bankFullName, detailsW, 1)[0] ?? model.bankFullName
    ctx.fillText(fullBank, detailsX, dy)
    dy += 34
  }

  ctx.font = `500 18px ${sansFont}`
  ctx.fillStyle = theme.muted
  ctx.fillText("Số tài khoản nhận", detailsX, dy)
  dy += 28

  ctx.font = `700 ${isCompact ? 34 : 40}px ${sansFont}`
  ctx.fillStyle = theme.text
  ctx.fillText(model.accountNumber, detailsX, dy)
  dy += isCompact ? 50 : 58

  ctx.font = `500 18px ${sansFont}`
  ctx.fillStyle = theme.muted
  ctx.fillText("Chủ tài khoản", detailsX, dy)
  dy += 26

  ctx.font = `700 ${isCompact ? 23 : 25}px ${sansFont}`
  ctx.fillStyle = theme.text
  const holderLines = wrapCanvasLines(ctx, model.accountHolderName, detailsW, 2)
  for (const line of holderLines) {
    ctx.fillText(line, detailsX, dy)
    dy += 30
  }
  dy += isCompact ? 12 : 18

  if (model.presetAmountText) {
    const pillH = isCompact ? 46 : 52
    fillRoundedRectCanvas(ctx, detailsX, dy, detailsW, pillH, 6, theme.primarySoft)
    ctx.fillStyle = theme.primary
    ctx.font = `700 ${isCompact ? 20 : 22}px ${sansFont}`
    ctx.textBaseline = "middle"
    ctx.fillText(`Số tiền gợi ý: ${model.presetAmountText}`, detailsX + 18, dy + pillH / 2 + 1)
    ctx.textBaseline = "top"
    dy += pillH + (isCompact ? 14 : 18)
  }

  // ASCII transfer note box
  const noteBoxH = isCompact ? 82 : 94
  fillRoundedRectCanvas(ctx, detailsX, dy, detailsW, noteBoxH, 6, theme.noteBg, theme.noteBorder, 2)
  ctx.font = `600 17px ${sansFont}`
  ctx.fillStyle = theme.muted
  ctx.fillText("Nội dung chuyển khoản (không dấu)", detailsX + 18, dy + 14)

  ctx.font = `700 ${isCompact ? 22 : 25}px ${MONO_FONT}`
  ctx.fillStyle = theme.text
  const noteDisplay = model.transferNoteAscii || "(Không đặt sẵn — người gửi tự ghi)"
  const noteLine = wrapCanvasLines(ctx, noteDisplay, detailsW - 36, 1)[0] ?? noteDisplay
  ctx.fillText(noteLine, detailsX + 18, dy + (isCompact ? 46 : 50))

  // Decree 93 Transparency Strip
  fillRoundedRectCanvas(ctx, padX, layout.decreeY, contentW, layout.decreeH, 8, theme.surface, theme.border, 2)
  const decPadX = padX + 32
  const decInnerW = contentW - 64

  ctx.font = `700 20px ${sansFont}`
  ctx.fillStyle = theme.primary
  ctx.fillText("THÔNG TIN MINH BẠCH THEO NGHỊ ĐỊNH 93/2021/NĐ-CP", decPadX, layout.decreeY + (isCompact ? 20 : 26))

  const colGap = 24
  const colW = Math.floor((decInnerW - colGap * 2) / 3)
  const colY = layout.decreeY + (isCompact ? 58 : 68)
  const deadlineText = getDeadlineSummaryText(model)
  const targetText = model.targetAmountText ?? "Tự do theo nhu cầu thực tế"
  const dedicatedText = model.dedicatedAccountDeclared
    ? "Tài khoản ngân hàng riêng (Điều 17)"
    : "Khuyến nghị tách tài khoản riêng (Điều 17)"

  const columns = [
    { label: "Mục tiêu vận động", value: targetText, color: theme.text },
    {
      label: "Hạn tiếp nhận",
      value: deadlineText,
      color: model.isPastDeadline ? theme.warningText : theme.text,
    },
    {
      label: "Nguyên tắc tài khoản",
      value: dedicatedText,
      color: model.dedicatedAccountDeclared ? theme.text : theme.warningText,
    },
  ] as const

  columns.forEach((col, idx) => {
    const cx = decPadX + idx * (colW + colGap)
    ctx.font = `500 17px ${sansFont}`
    ctx.fillStyle = theme.muted
    ctx.fillText(col.label, cx, colY)

    ctx.font = `700 ${isCompact ? 20 : 22}px ${sansFont}`
    ctx.fillStyle = col.color
    const lines = wrapCanvasLines(ctx, col.value, colW, 2)
    lines.forEach((line, lIdx) => {
      ctx.fillText(line, cx, colY + 28 + lIdx * 28)
    })
  })

  if (!isCompact && model.beneficiaryNote) {
    ctx.font = `400 19px ${sansFont}`
    ctx.fillStyle = theme.muted
    const lines = wrapCanvasLines(ctx, `Ghi chú thụ hưởng & chứng từ: ${model.beneficiaryNote}`, decInnerW, 2)
    const noteStartY = layout.decreeY + layout.decreeH - (lines.length > 1 ? 66 : 42)
    lines.forEach((line, idx) => {
      ctx.fillText(line, decPadX, noteStartY + idx * 28)
    })
  }

  // Mandatory Non-Custody Footer
  ctx.strokeStyle = theme.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(padX, layout.footerY)
  ctx.lineTo(spec.width - padX, layout.footerY)
  ctx.stroke()

  ctx.textAlign = "center"
  ctx.textBaseline = "top"
  ctx.font = `600 19px ${sansFont}`
  ctx.fillStyle = theme.text
  ctx.fillText(NON_CUSTODY_FOOTER_LINE_1, spec.width / 2, layout.footerY + (isCompact ? 24 : 30))

  ctx.font = `500 18px ${sansFont}`
  ctx.fillStyle = theme.muted
  ctx.fillText(`${NON_CUSTODY_FOOTER_LINE_2} · give.vn`, spec.width / 2, layout.footerY + (isCompact ? 56 : 64))
  ctx.textAlign = "left"
}

// ---------------------------------------------------------------------------
// Zalo / Facebook / Short Plain-Text Caption Kit
// ---------------------------------------------------------------------------

export interface PosterCaptionKit {
  readonly facebook: string
  readonly zalo: string
  readonly short: string
}

/**
 * Generates plain-text Vietnamese fundraising captions (Facebook, Zalo, Short/SMS)
 * with zero HTML tags, full Decree 93 transparency fields, clear `[MẪU MINH HỌA]`
 * prefix whenever `model.isDemoPlaceholder` is true, and Give.vn attribution.
 */
export function buildPosterCaptions(model: VietQrPosterModel): PosterCaptionKit {
  const title = sanitizePlainTextForCaption(model.campaignTitle)
  const organizer = model.organizerName ? sanitizePlainTextForCaption(model.organizerName) : null
  const holder = sanitizePlainTextForCaption(model.accountHolderName)
  const beneficiary = model.beneficiaryNote ? sanitizePlainTextForCaption(model.beneficiaryNote) : null
  const noteAscii = sanitizePlainTextForCaption(model.transferNoteAscii)
  const deadlineText = getDeadlineSummaryText(model)

  const demoPrefix = model.isDemoPlaceholder ? `${DEMO_MARKER_PREFIX} (${DEMO_WATERMARK_TEXT})\n` : ""
  const demoInlinePrefix = model.isDemoPlaceholder ? `${DEMO_MARKER_PREFIX} ` : ""

  const facebookLines: string[] = []
  if (model.isDemoPlaceholder) {
    facebookLines.push(`${DEMO_MARKER_PREFIX} ${DEMO_WATERMARK_TEXT}`)
    facebookLines.push("")
  }
  facebookLines.push(title)
  if (organizer) {
    facebookLines.push(`Đơn vị / Người phát động: ${organizer}`)
  }
  if (beneficiary) {
    facebookLines.push(`Mục đích & đối chiếu chứng từ: ${beneficiary}`)
  }
  facebookLines.push("")
  facebookLines.push("THÔNG TIN TIẾP NHẬN CHUYỂN KHOẢN (VIETQR):")
  facebookLines.push(`- Ngân hàng: ${model.bankShortName} (${model.bankFullName})`)
  facebookLines.push(`- Số tài khoản: ${model.accountNumber}`)
  facebookLines.push(`- Chủ tài khoản: ${holder}`)
  if (model.presetAmountText) {
    facebookLines.push(`- Mức đóng góp gợi ý trên QR: ${model.presetAmountText}`)
  }
  if (noteAscii) {
    facebookLines.push(`- Nội dung chuyển khoản (không dấu): ${noteAscii}`)
  }
  facebookLines.push("")
  facebookLines.push("MINH BẠCH THEO NGHỊ ĐỊNH 93/2021/NĐ-CP:")
  facebookLines.push(`- Mục tiêu vận động: ${model.targetAmountText ?? "Theo nhu cầu thực tế"}`)
  facebookLines.push(`- Hạn tiếp nhận: ${deadlineText}`)
  facebookLines.push(
    `- Nguyên tắc tài khoản: ${model.dedicatedAccountDeclared ? "Tài khoản riêng cho chiến dịch (Điều 17)" : "Khuyến nghị tách tài khoản riêng theo Điều 17 NĐ 93/2021"}`
  )
  facebookLines.push("")
  facebookLines.push(`Lưu ý: ${NON_CUSTODY_FOOTER_TEXT}.`)
  facebookLines.push(
    `Công cụ kiểm tra & minh bạch sao kê miễn phí tại ${GIVE_STATEMENT_CHECKER_URL} (${GIVE_HOME_URL}).`
  )

  const zaloLines: string[] = [
    `${demoPrefix}${title}`,
    ...(organizer ? [`Người phát động: ${organizer}`] : []),
    `Ngân hàng: ${model.bankShortName} | STK: ${model.accountNumber}`,
    `Chủ TK: ${holder}`,
    ...(model.presetAmountText ? [`Gợi ý trên QR: ${model.presetAmountText}`] : []),
    ...(noteAscii ? [`Nội dung CK: ${noteAscii}`] : []),
    `Mục tiêu: ${model.targetAmountText ?? "Tự do"} · Hạn nhận: ${deadlineText}`,
    `Lưu ý: ${NON_CUSTODY_FOOTER_TEXT}.`,
    `Kiểm tra sao kê minh bạch: ${GIVE_STATEMENT_CHECKER_URL}`,
  ]

  const shortSegments = [
    `${demoInlinePrefix}${title}`,
    `${model.bankShortName} STK ${model.accountNumber} (${holder})`,
    ...(model.presetAmountText ? [`Gợi ý ${model.presetAmountText}`] : []),
    ...(noteAscii ? [`ND: ${noteAscii}`] : []),
    ...(model.deadlineDateDisplay ? [`Hạn: ${model.deadlineDateDisplay}`] : []),
    `Đối chiếu sao kê trực tiếp với người gây quỹ · ${GIVE_HOME_URL}`,
  ]

  return {
    facebook: facebookLines.join("\n"),
    zalo: zaloLines.join("\n"),
    short: shortSegments.join(" | "),
  }
}

/** Re-exports the NAPAS bank catalog so Phase 2 UI can import from a single engine module. */
export { BANKS }
