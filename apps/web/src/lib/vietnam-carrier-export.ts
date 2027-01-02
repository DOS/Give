import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import type { FulfillmentStatus } from "./fulfillment"

/**
 * 100% browser-local Vietnam domestic carrier bulk-shipping CSV export presets
 * (GHTK, GHN, Viettel Post) and fulfillment readiness / province aggregation
 * helpers for `/quan-ly/chien-dich/[id]/giao-qua` (DOS/Give#1811).
 *
 * Security & privacy invariants:
 * - Pure in-memory transforms with zero DB, network, URL, or storage side effects.
 * - Reuses Give's canonical `buildCsv()` (UTF-8 BOM `\uFEFF`, RFC-4180, DDE formula
 *   neutralization for leading `=`, `+`, `-`, `@`, `\t`, `\r` including ignorable
 *   whitespace/control/format prefixes) on every exported cell.
 * - Strictly excludes incomplete rows (missing recipient, valid phone, or address)
 *   and non-shipping rows (`requiresShipping === false`) from carrier CSV exports
 *   (normalized data for opening in Excel and copying or mapping into official
 *   carrier portal templates).
 * - Never includes regex lookbehinds so Safari < 16.4 parses cleanly.
 */

export const VIETNAM_CARRIER_IDS = ["ghtk", "ghn", "vtp"] as const
export type VietnamCarrierId = (typeof VIETNAM_CARRIER_IDS)[number]

export const VIETNAM_REGIONS = ["Miền Bắc", "Miền Trung", "Miền Nam", "Khác"] as const
export type VietnamRegion = (typeof VIETNAM_REGIONS)[number]

export const SHIPPING_READINESS_FILTERS = ["all", "ready", "missing_address"] as const
export type ShippingReadinessFilter = (typeof SHIPPING_READINESS_FILTERS)[number]

export const SHIPPING_READINESS_FILTER_LABELS: Record<ShippingReadinessFilter, string> = {
  all: "Tất cả",
  ready: "Sẵn sàng xuất vận đơn",
  missing_address: "Thiếu địa chỉ giao hàng",
}

export type ShippingReadinessStatus = "ready" | "missing_address" | "already_shipped" | "has_issue" | "no_shipping"
export type ShippingMissingField = "recipient" | "phone" | "address"

export const MISSING_FIELD_LABELS: Record<ShippingMissingField, string> = {
  recipient: "Thiếu tên người nhận",
  phone: "Thiếu hoặc sai số điện thoại",
  address: "Thiếu địa chỉ giao hàng",
}

/** Default parcel weight in grams for carrier bulk templates (creator updates actual weight). */
export const DEFAULT_CARRIER_WEIGHT_GRAMS = 500
/** Maximum characters emitted into a carrier delivery note column. */
export const CARRIER_NOTE_MAX = 240
/** Maximum skipped reference codes returned for non-PII diagnostic feedback. */
export const SKIPPED_CODES_PREVIEW_MAX = 20

export interface CarrierPresetMeta {
  id: VietnamCarrierId
  name: string
  shortName: string
  filenamePrefix: string
  buttonLabel: string
  portalHint: string
  headers: readonly string[]
}

export const VIETNAM_CARRIER_PRESETS: Record<VietnamCarrierId, CarrierPresetMeta> = {
  ghtk: {
    id: "ghtk",
    name: "Giao Hàng Tiết Kiệm",
    shortName: "GHTK",
    filenamePrefix: "van-don-ghtk",
    buttonLabel: "Xuất CSV GHTK",
    portalHint:
      "Dữ liệu đã chuẩn hóa sẵn (CSV mở bằng Excel) để sao chép hoặc ghép cột vào mẫu Excel chính thức trên khachhang.giaohangtietkiem.vn",
    headers: [
      "Mã đơn hàng",
      "Tên người nhận",
      "SĐT người nhận",
      "Địa chỉ người nhận",
      "Tỉnh/Thành phố",
      "Tên sản phẩm",
      "Số lượng",
      "Khối lượng (gram)",
      "Giá trị hàng (VNĐ)",
      "Tiền thu hộ COD (VNĐ)",
      "Ghi chú giao hàng",
    ],
  },
  ghn: {
    id: "ghn",
    name: "Giao Hàng Nhanh",
    shortName: "GHN",
    filenamePrefix: "van-don-ghn",
    buttonLabel: "Xuất CSV GHN",
    portalHint:
      "Dữ liệu đã chuẩn hóa sẵn (CSV mở bằng Excel) để sao chép hoặc ghép cột vào mẫu Excel chính thức trên khachhang.ghn.vn",
    headers: [
      "Mã đơn khách hàng",
      "Tên người nhận (*)",
      "Số điện thoại (*)",
      "Địa chỉ giao hàng (*)",
      "Tỉnh/Thành phố",
      "Tên hàng hóa (*)",
      "Số lượng (*)",
      "Khối lượng (gram) (*)",
      "Giá trị khai báo (VNĐ)",
      "Tiền thu hộ COD (VNĐ)",
      "Yêu cầu xem hàng",
      "Ghi chú cho bưu tá",
    ],
  },
  vtp: {
    id: "vtp",
    name: "Viettel Post",
    shortName: "Viettel Post",
    filenamePrefix: "van-don-vtp",
    buttonLabel: "Xuất CSV Viettel Post",
    portalHint:
      "Dữ liệu đã chuẩn hóa sẵn (CSV mở bằng Excel) để sao chép hoặc ghép cột vào mẫu Excel chính thức trên viettelpost.vn",
    headers: [
      "Mã đơn hàng",
      "Tên người nhận (*)",
      "Số điện thoại nhận (*)",
      "Địa chỉ nhận (*)",
      "Tỉnh/Thành nhận",
      "Tên hàng hóa (*)",
      "Loại hàng hóa (*)",
      "Dịch vụ (*)",
      "Số lượng",
      "Trọng lượng (gram) (*)",
      "Giá trị hàng hóa (VND) (*)",
      "Tiền thu hộ COD (VND) (*)",
      "Thời gian giao (*)",
      "Ghi chú",
    ],
  },
}

export interface CarrierExportRowInput {
  id: string
  referenceCode: string
  backerName: string
  tierTitle: string
  requiresShipping: boolean
  intendedAmount: number
  /** Reward tier base price used as declared goods value (falls back to `intendedAmount`). */
  declaredValue?: number
  shippingAddress: Record<string, unknown> | null
  fulfillmentStatus: FulfillmentStatus | null
  fulfillmentNote: string | null
  surveySummary?: string | null
}

export interface NormalizedShippingDetails {
  recipient: string
  phone: string
  address: string
  fullAddress: string
  deliveryNote: string
  province: string
  region: VietnamRegion
  hasKnownProvince: boolean
}

export interface EvaluatedCarrierRow {
  input: CarrierExportRowInput
  readiness: ShippingReadinessStatus
  missingFields: ShippingMissingField[]
  shipping: NormalizedShippingDetails
}

export interface RegionBreakdownItem {
  region: VietnamRegion
  count: number
}

export interface ProvinceBreakdownItem {
  province: string
  region: VietnamRegion
  count: number
}

export interface FulfillmentReadinessSummary {
  total: number
  readyCount: number
  missingAddressCount: number
  alreadyShippedCount: number
  issueCount: number
  noShippingCount: number
  regions: RegionBreakdownItem[]
  provinces: ProvinceBreakdownItem[]
}

export interface CarrierExportResult {
  carrier: VietnamCarrierId
  filename: string
  csv: string
  exportedCount: number
  skippedIncompleteCount: number
  skippedAlreadyShippedCount: number
  skippedIssueCount: number
  skippedNoShippingCount: number
  skippedTotalCount: number
  skippedReferenceCodes: string[]
}

export interface CarrierExportOptions {
  campaignSlug: string
  dateStamp?: string
  defaultWeightGrams?: number
  /** Privacy default false: only attach backer survey answers when organizer explicitly opts in. */
  includeSurveySummary?: boolean
}

const UNKNOWN_PROVINCE = "Chưa rõ tỉnh/thành"
const PHONE_FORMAT = /^\+?[0-9][0-9 .-]{7,18}[0-9]$/
// Strictly 10 digits for Vietnam mobile prefixes (03/05/07/08/09) or 11 digits for landlines (02x).
const VN_DOMESTIC_PHONE = /^(?:0[35789][0-9]{8}|02[0-9]{9})$/
const STREET_OR_WARD_PREFIX =
  /(?:^|\s)(?:duong|pho|ngo|hem|ngach|dai lo|xa lo|quoc lo|tinh lo|cau|phuong|xa|ap|thon|khu)$/
const STREET_SEGMENT_START =
  /^(?:so\s+\d+|duong|pho|ngo|hem|ngach|dai lo|xa lo|quoc lo|tinh lo|cau|phuong|p\s*\d+|xa|ap|thon|khu)\b/
const NON_PROVINCE_SEGMENT = /^(?:viet nam|vn|\d{5,6})$/
const HOUSE_NUMBER_ONLY = /^(?:so\s+)?\d+[a-z0-9]*(?:\s+\d+[a-z0-9]*)*$/
/** Aliases that collide with common Vietnamese street/ward names (never used in trailing fallback). */
const AMBIGUOUS_TRAILING_ALIASES = new Set([
  "hue",
  "vinh",
  "dien bien phu",
  "ba ria",
  "hai phong",
  "thai binh",
  "nam dinh",
])
/** Aliases requiring an explicit city/province prefix (tp/thanh pho/tinh) when appearing alone. */
const PREFIX_REQUIRED_SEGMENT_ALIASES = new Set(["dien bien phu"])

interface ProvinceEntry {
  canonical: string
  region: Exclude<VietnamRegion, "Khác">
  aliases: readonly string[]
}

/** Canonical Vietnam 63 provinces/municipalities plus common postal aliases. */
const VIETNAM_PROVINCES: readonly ProvinceEntry[] = [
  // Miền Bắc
  { canonical: "Hà Nội", region: "Miền Bắc", aliases: ["ha noi", "hn", "hanoi"] },
  { canonical: "Hải Phòng", region: "Miền Bắc", aliases: ["hai phong", "hp"] },
  { canonical: "Quảng Ninh", region: "Miền Bắc", aliases: ["quang ninh", "ha long"] },
  { canonical: "Bắc Ninh", region: "Miền Bắc", aliases: ["bac ninh"] },
  { canonical: "Bắc Giang", region: "Miền Bắc", aliases: ["bac giang"] },
  { canonical: "Hưng Yên", region: "Miền Bắc", aliases: ["hung yen"] },
  { canonical: "Hải Dương", region: "Miền Bắc", aliases: ["hai duong"] },
  { canonical: "Vĩnh Phúc", region: "Miền Bắc", aliases: ["vinh phuc"] },
  { canonical: "Phú Thọ", region: "Miền Bắc", aliases: ["phu tho"] },
  { canonical: "Thái Nguyên", region: "Miền Bắc", aliases: ["thai nguyen"] },
  { canonical: "Nam Định", region: "Miền Bắc", aliases: ["nam dinh"] },
  { canonical: "Thái Bình", region: "Miền Bắc", aliases: ["thai binh"] },
  { canonical: "Ninh Bình", region: "Miền Bắc", aliases: ["ninh binh"] },
  { canonical: "Hà Nam", region: "Miền Bắc", aliases: ["ha nam"] },
  { canonical: "Lào Cai", region: "Miền Bắc", aliases: ["lao cai"] },
  { canonical: "Yên Bái", region: "Miền Bắc", aliases: ["yen bai"] },
  { canonical: "Tuyên Quang", region: "Miền Bắc", aliases: ["tuyen quang"] },
  { canonical: "Hà Giang", region: "Miền Bắc", aliases: ["ha giang"] },
  { canonical: "Cao Bằng", region: "Miền Bắc", aliases: ["cao bang"] },
  { canonical: "Bắc Kạn", region: "Miền Bắc", aliases: ["bac kan"] },
  { canonical: "Lạng Sơn", region: "Miền Bắc", aliases: ["lang son"] },
  { canonical: "Hòa Bình", region: "Miền Bắc", aliases: ["hoa binh"] },
  { canonical: "Sơn La", region: "Miền Bắc", aliases: ["son la"] },
  { canonical: "Điện Biên", region: "Miền Bắc", aliases: ["dien bien", "dien bien phu"] },
  { canonical: "Lai Châu", region: "Miền Bắc", aliases: ["lai chau"] },
  // Miền Trung (bao gồm Tây Nguyên)
  { canonical: "Đà Nẵng", region: "Miền Trung", aliases: ["da nang", "danang"] },
  { canonical: "Thừa Thiên Huế", region: "Miền Trung", aliases: ["thua thien hue", "hue", "tt hue"] },
  { canonical: "Thanh Hóa", region: "Miền Trung", aliases: ["thanh hoa"] },
  { canonical: "Nghệ An", region: "Miền Trung", aliases: ["nghe an", "vinh"] },
  { canonical: "Hà Tĩnh", region: "Miền Trung", aliases: ["ha tinh"] },
  { canonical: "Quảng Bình", region: "Miền Trung", aliases: ["quang binh"] },
  { canonical: "Quảng Trị", region: "Miền Trung", aliases: ["quang tri"] },
  { canonical: "Quảng Nam", region: "Miền Trung", aliases: ["quang nam", "hoi an"] },
  { canonical: "Quảng Ngãi", region: "Miền Trung", aliases: ["quang ngai"] },
  { canonical: "Bình Định", region: "Miền Trung", aliases: ["binh dinh", "quy nhon"] },
  { canonical: "Phú Yên", region: "Miền Trung", aliases: ["phu yen"] },
  { canonical: "Khánh Hòa", region: "Miền Trung", aliases: ["khanh hoa", "nha trang"] },
  { canonical: "Ninh Thuận", region: "Miền Trung", aliases: ["ninh thuan"] },
  { canonical: "Bình Thuận", region: "Miền Trung", aliases: ["binh thuan", "phan thiet"] },
  { canonical: "Kon Tum", region: "Miền Trung", aliases: ["kon tum"] },
  { canonical: "Gia Lai", region: "Miền Trung", aliases: ["gia lai", "pleiku"] },
  { canonical: "Đắk Lắk", region: "Miền Trung", aliases: ["dak lak", "dac lac", "buon ma thuot"] },
  { canonical: "Đắk Nông", region: "Miền Trung", aliases: ["dak nong", "dac nong"] },
  { canonical: "Lâm Đồng", region: "Miền Trung", aliases: ["lam dong", "da lat", "dalat"] },
  // Miền Nam
  {
    canonical: "TP. Hồ Chí Minh",
    region: "Miền Nam",
    aliases: ["ho chi minh", "hcm", "tphcm", "tp hcm", "hcmc", "sai gon", "saigon"],
  },
  { canonical: "Cần Thơ", region: "Miền Nam", aliases: ["can tho"] },
  { canonical: "Bình Dương", region: "Miền Nam", aliases: ["binh duong"] },
  { canonical: "Đồng Nai", region: "Miền Nam", aliases: ["dong nai", "bien hoa"] },
  {
    canonical: "Bà Rịa - Vũng Tàu",
    region: "Miền Nam",
    aliases: ["ba ria vung tau", "br vt", "brvt", "vung tau", "ba ria"],
  },
  { canonical: "Tây Ninh", region: "Miền Nam", aliases: ["tay ninh"] },
  { canonical: "Bình Phước", region: "Miền Nam", aliases: ["binh phuoc"] },
  { canonical: "Long An", region: "Miền Nam", aliases: ["long an"] },
  { canonical: "Tiền Giang", region: "Miền Nam", aliases: ["tien giang"] },
  { canonical: "Bến Tre", region: "Miền Nam", aliases: ["ben tre"] },
  { canonical: "Trà Vinh", region: "Miền Nam", aliases: ["tra vinh"] },
  { canonical: "Vĩnh Long", region: "Miền Nam", aliases: ["vinh long"] },
  { canonical: "Đồng Tháp", region: "Miền Nam", aliases: ["dong thap"] },
  { canonical: "An Giang", region: "Miền Nam", aliases: ["an giang"] },
  { canonical: "Kiên Giang", region: "Miền Nam", aliases: ["kien giang", "phu quoc", "rach gia"] },
  { canonical: "Hậu Giang", region: "Miền Nam", aliases: ["hau giang"] },
  { canonical: "Sóc Trăng", region: "Miền Nam", aliases: ["soc trang"] },
  { canonical: "Bạc Liêu", region: "Miền Nam", aliases: ["bac lieu"] },
  { canonical: "Cà Mau", region: "Miền Nam", aliases: ["ca mau"] },
]

const ALIAS_TO_PROVINCE = new Map<string, ProvinceEntry>()
const SORTED_TRAILING_ALIASES: { alias: string; entry: ProvinceEntry }[] = []

for (const entry of VIETNAM_PROVINCES) {
  for (const alias of entry.aliases) {
    ALIAS_TO_PROVINCE.set(alias, entry)
    // Only multi-word or >= 3-char aliases that do not collide with common street/ward names
    // are eligible for end-of-string matching when no comma/newline separates the city.
    if ((alias.includes(" ") || alias.length >= 3) && !AMBIGUOUS_TRAILING_ALIASES.has(alias)) {
      SORTED_TRAILING_ALIASES.push({ alias, entry })
    }
  }
}
SORTED_TRAILING_ALIASES.sort((a, b) => b.alias.length - a.alias.length)

function normalizePlain(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function stripAdminPrefix(segment: string): string {
  return segment
    .replace(/\s+\d{5,6}$/, "")
    .replace(/^(?:thanh pho|tp|tinh|viet nam|vn)\s+/, "")
    .replace(/\s+(?:viet nam|vn)$/, "")
    .replace(/\s+\d{5,6}$/, "")
    .trim()
}

function matchProvinceToken(raw: string, allowPrefixRequired = false): ProvinceEntry | null {
  const normalized = normalizePlain(raw)
  if (!normalized) return null

  const stripped = stripAdminPrefix(normalized)
  const hasExplicitAdminPrefix = stripped !== normalized && /^(?:thanh pho|tp|tinh)\s+/.test(normalized)

  if (hasExplicitAdminPrefix && stripped) {
    const exactStripped = ALIAS_TO_PROVINCE.get(stripped)
    if (exactStripped) return exactStripped
  }

  const exactDirect = ALIAS_TO_PROVINCE.get(normalized)
  if (exactDirect && (allowPrefixRequired || !PREFIX_REQUIRED_SEGMENT_ALIASES.has(normalized))) {
    return exactDirect
  }

  if (stripped && stripped !== normalized) {
    const exactStripped = ALIAS_TO_PROVINCE.get(stripped)
    if (exactStripped && (allowPrefixRequired || !PREFIX_REQUIRED_SEGMENT_ALIASES.has(stripped))) {
      return exactStripped
    }
  }

  return null
}

function matchTrailingAlias(raw: string): ProvinceEntry | null {
  const whole = stripAdminPrefix(normalizePlain(raw))
  if (!whole) return null
  for (const candidate of SORTED_TRAILING_ALIASES) {
    if (whole === candidate.alias) {
      return candidate.entry
    }
    const suffix = ` ${candidate.alias}`
    if (whole.endsWith(suffix)) {
      const before = stripAdminPrefix(whole.slice(0, whole.length - suffix.length))
      if (!before || HOUSE_NUMBER_ONLY.test(before) || STREET_OR_WARD_PREFIX.test(before)) {
        continue
      }
      // Reject street-name patterns like "123 Nguyen Hue" or "12 Le Loi Quang Vinh"
      const lastTwoWords = before.split(" ").slice(-2).join(" ")
      if (STREET_OR_WARD_PREFIX.test(lastTwoWords)) {
        continue
      }
      return candidate.entry
    }
  }
  return null
}

/**
 * Detects a Vietnam province/city and broad region (`Miền Bắc`, `Miền Trung`,
 * `Miền Nam`, or `Khác`) from free-form address text (and optional structured
 * province/city hint). Avoids regex lookbehinds for Safari < 16.4 compatibility.
 */
export function extractVietnamProvinceAndRegion(
  addressText: string,
  explicitProvince?: string | null
): { province: string; region: VietnamRegion; hasKnownProvince: boolean } {
  if (explicitProvince) {
    const direct = matchProvinceToken(explicitProvince, true)
    if (direct) {
      return { province: direct.canonical, region: direct.region, hasKnownProvince: true }
    }
  }

  const trimmed = addressText.trim()
  if (!trimmed) {
    return { province: UNKNOWN_PROVINCE, region: "Khác", hasKnownProvince: false }
  }

  const segments = trimmed
    .split(/[,;\n\r/|]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0)

  // Drop trailing country/postcode-only segments (e.g. "Việt Nam", "700000").
  while (segments.length > 0 && NON_PROVINCE_SEGMENT.test(normalizePlain(segments.at(-1)!))) {
    segments.pop()
  }
  if (segments.length === 0) {
    return { province: UNKNOWN_PROVINCE, region: "Khác", hasKnownProvince: false }
  }

  // First evaluate the last segment with BOTH exact and trailing-alias matching,
  // so "Số 12, Điện Biên Phủ, Quận 1 TPHCM" resolves to TPHCM instead of scanning left.
  const lastSegment = segments.at(-1)!
  const lastExact = matchProvinceToken(lastSegment, false)
  if (lastExact) {
    return { province: lastExact.canonical, region: lastExact.region, hasKnownProvince: true }
  }
  const lastTrailing = matchTrailingAlias(lastSegment)
  if (lastTrailing) {
    return { province: lastTrailing.canonical, region: lastTrailing.region, hasKnownProvince: true }
  }

  // Only then check earlier segments right-to-left using exact matches, skipping street/ward segments.
  for (let i = segments.length - 2; i >= 0; i -= 1) {
    const segment = segments[i]
    const norm = normalizePlain(segment)
    if (!norm || STREET_SEGMENT_START.test(norm)) continue
    const matched = matchProvinceToken(segment, false)
    if (matched) {
      return { province: matched.canonical, region: matched.region, hasKnownProvince: true }
    }
  }

  return { province: UNKNOWN_PROVINCE, region: "Khác", hasKnownProvince: false }
}

function readText(value: unknown): string {
  if (typeof value === "string") return value.trim().replace(/\s+/g, " ")
  if (typeof value === "number" && Number.isFinite(value)) return String(value).trim()
  return ""
}

function readRawText(value: unknown): string {
  if (typeof value === "string") return value.trim()
  if (typeof value === "number" && Number.isFinite(value)) return String(value).trim()
  return ""
}

/**
 * Normalizes a Vietnamese phone number to domestic `0xxxxxxxxx` format so carrier
 * Excel templates accept it cleanly without triggering CSV formula prefixing on `+84`.
 * Rejects non-Vietnamese `+` international numbers and malformed strings.
 */
export function normalizeVietnamCarrierPhone(raw: string): string | null {
  const trimmed = raw.trim()
  if (!PHONE_FORMAT.test(trimmed)) return null
  const compact = trimmed.replace(/[\s.-]/g, "")

  if (compact.startsWith("+84")) {
    const subscriber = compact.slice(3).replace(/^0/, "")
    const local = `0${subscriber}`
    return VN_DOMESTIC_PHONE.test(local) ? local : null
  }
  if (compact.startsWith("+")) {
    return null
  }
  if (compact.startsWith("84") && compact.length >= 10 && compact.length <= 13) {
    const subscriber = compact.slice(2).replace(/^0/, "")
    const local = `0${subscriber}`
    if (VN_DOMESTIC_PHONE.test(local)) return local
  }
  return VN_DOMESTIC_PHONE.test(compact) ? compact : null
}

function truncateCodePoints(value: string, max: number): string {
  const chars = Array.from(value)
  return chars.length <= max ? value : chars.slice(0, max).join("")
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function extractNormalizedShipping(
  input: CarrierExportRowInput,
  includeSurveySummary = false
): NormalizedShippingDetails {
  const addrObj = isPlainObject(input.shippingAddress) ? input.shippingAddress : null
  const recipient = addrObj ? readText(addrObj.recipient) : ""
  const rawPhone = addrObj ? readText(addrObj.phone) : ""
  const normalizedPhone = normalizeVietnamCarrierPhone(rawPhone)
  const phone = normalizedPhone ?? rawPhone
  const rawAddress = addrObj ? readRawText(addrObj.address) : ""
  const address = readText(rawAddress)

  const ward = addrObj ? readText(addrObj.ward) : ""
  const district = addrObj ? readText(addrObj.district) : ""
  const explicitProvince = addrObj ? readText(addrObj.province) || readText(addrObj.city) : ""
  const addressNote = addrObj ? readText(addrObj.note) : ""

  const paddedNormalizedMain = ` ${normalizePlain(address)} `
  const addressParts: string[] = []
  const rawAddressParts: string[] = []
  if (address) {
    addressParts.push(address)
    rawAddressParts.push(rawAddress)
  }
  for (const part of [ward, district, explicitProvince]) {
    if (!part) continue
    const normPart = normalizePlain(part)
    if (normPart && !paddedNormalizedMain.includes(` ${normPart} `)) {
      addressParts.push(part)
      rawAddressParts.push(part)
    }
  }
  const fullAddress = addressParts.join(", ")
  const rawAddressForProvince = rawAddressParts.join(", ")

  const noteParts: string[] = []
  if (addressNote) noteParts.push(addressNote)
  if (includeSurveySummary && input.surveySummary && input.surveySummary.trim().length > 0) {
    noteParts.push(input.surveySummary.trim())
  }
  if (input.fulfillmentNote && input.fulfillmentNote.trim().length > 0) {
    noteParts.push(input.fulfillmentNote.trim())
  }
  const deliveryNote = truncateCodePoints(noteParts.join(" | "), CARRIER_NOTE_MAX).trim()

  const provinceInfo = extractVietnamProvinceAndRegion(rawAddressForProvince, explicitProvince || null)

  return {
    recipient,
    phone,
    address,
    fullAddress,
    deliveryNote,
    province: provinceInfo.province,
    region: provinceInfo.region,
    hasKnownProvince: provinceInfo.hasKnownProvince,
  }
}

/**
 * Classifies one paid pledge row for carrier bulk export readiness without
 * mutating or leaking PII. Rows already marked `shipped`, `delivered`, or
 * `issue` are excluded from `ready` so organizers never duplicate waybills.
 */
export function evaluateCarrierRow(
  input: CarrierExportRowInput,
  options?: { includeSurveySummary?: boolean }
): EvaluatedCarrierRow {
  const shipping = extractNormalizedShipping(input, Boolean(options?.includeSurveySummary))
  if (!input.requiresShipping) {
    return { input, readiness: "no_shipping", missingFields: [], shipping }
  }
  if (input.fulfillmentStatus === "shipped" || input.fulfillmentStatus === "delivered") {
    return { input, readiness: "already_shipped", missingFields: [], shipping }
  }
  if (input.fulfillmentStatus === "issue") {
    return { input, readiness: "has_issue", missingFields: [], shipping }
  }

  const missingFields: ShippingMissingField[] = []
  if (shipping.recipient.length < 2) missingFields.push("recipient")
  if (normalizeVietnamCarrierPhone(shipping.phone) === null) missingFields.push("phone")
  if (shipping.address.length < 3 || shipping.fullAddress.length < 10) missingFields.push("address")

  return {
    input,
    readiness: missingFields.length === 0 ? "ready" : "missing_address",
    missingFields,
    shipping,
  }
}

/** Evaluates a batch of pledge rows for export readiness and province/region breakdown. */
export function evaluateCarrierRows(
  inputs: readonly CarrierExportRowInput[],
  options?: { includeSurveySummary?: boolean }
): EvaluatedCarrierRow[] {
  return inputs.map((input) => evaluateCarrierRow(input, options))
}

/** Filters evaluated rows by the zero-query readiness quick filter chip. */
export function filterEvaluatedCarrierRows(
  rows: readonly EvaluatedCarrierRow[],
  filter: ShippingReadinessFilter
): EvaluatedCarrierRow[] {
  if (filter === "all") return [...rows]
  return rows.filter((row) => row.readiness === filter)
}

/** Computes readiness counts plus region/province breakdown across shippable (`ready`) rows. */
export function summarizeFulfillmentReadiness(rows: readonly EvaluatedCarrierRow[]): FulfillmentReadinessSummary {
  let readyCount = 0
  let missingAddressCount = 0
  let alreadyShippedCount = 0
  let issueCount = 0
  let noShippingCount = 0

  const regionCounts = new Map<VietnamRegion, number>()
  const provinceCounts = new Map<string, { region: VietnamRegion; count: number }>()

  for (const row of rows) {
    if (row.readiness === "ready") {
      readyCount += 1
      regionCounts.set(row.shipping.region, (regionCounts.get(row.shipping.region) ?? 0) + 1)
      const current = provinceCounts.get(row.shipping.province)
      if (current) {
        current.count += 1
      } else {
        provinceCounts.set(row.shipping.province, { region: row.shipping.region, count: 1 })
      }
    } else if (row.readiness === "missing_address") {
      missingAddressCount += 1
    } else if (row.readiness === "already_shipped") {
      alreadyShippedCount += 1
    } else if (row.readiness === "has_issue") {
      issueCount += 1
    } else {
      noShippingCount += 1
    }
  }

  const regions: RegionBreakdownItem[] = VIETNAM_REGIONS.map((region) => ({
    region,
    count: regionCounts.get(region) ?? 0,
  })).filter((item) => item.count > 0 || item.region !== "Khác")

  const provinces: ProvinceBreakdownItem[] = Array.from(provinceCounts.entries())
    .map(([province, info]) => ({ province, region: info.region, count: info.count }))
    .sort((a, b) => b.count - a.count || a.province.localeCompare(b.province, "vi"))

  return {
    total: rows.length,
    readyCount,
    missingAddressCount,
    alreadyShippedCount,
    issueCount,
    noShippingCount,
    regions,
    provinces,
  }
}

function safeNonNegativeInt(value: number, fallback = 0): number {
  if (!Number.isFinite(value) || value < 0) return fallback
  return Math.trunc(value)
}

function formatDateStamp(dateStamp?: string): string {
  if (dateStamp && /^\d{4}-\d{2}-\d{2}$/.test(dateStamp)) return dateStamp
  try {
    const formatted = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date())
    if (/^\d{4}-\d{2}-\d{2}$/.test(formatted)) return formatted
  } catch {
    // Fallback below if Intl timeZone is unavailable
  }
  const now = new Date()
  const y = now.getUTCFullYear()
  const m = String(now.getUTCMonth() + 1).padStart(2, "0")
  const d = String(now.getUTCDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

function buildRowForCarrier(row: EvaluatedCarrierRow, carrier: VietnamCarrierId, weightGrams: number): CsvCell[] {
  const { input, shipping } = row
  const declaredValue = safeNonNegativeInt(input.declaredValue ?? input.intendedAmount, 0)
  const provinceCell = shipping.hasKnownProvince ? shipping.province : ""
  const itemName = input.tierTitle.trim() || "Phần thưởng dự án"
  const codAmount = 0

  if (carrier === "ghtk") {
    return [
      input.referenceCode,
      shipping.recipient,
      shipping.phone,
      shipping.fullAddress,
      provinceCell,
      itemName,
      1,
      weightGrams,
      declaredValue,
      codAmount,
      shipping.deliveryNote,
    ]
  }

  if (carrier === "ghn") {
    return [
      input.referenceCode,
      shipping.recipient,
      shipping.phone,
      shipping.fullAddress,
      provinceCell,
      itemName,
      1,
      weightGrams,
      declaredValue,
      codAmount,
      "Cho xem hàng, không cho thử",
      shipping.deliveryNote,
    ]
  }

  // Viettel Post (vtp)
  return [
    input.referenceCode,
    shipping.recipient,
    shipping.phone,
    shipping.fullAddress,
    provinceCell,
    itemName,
    "Hàng hóa",
    "VCN",
    1,
    weightGrams,
    declaredValue,
    codAmount,
    "Cả ngày",
    shipping.deliveryNote,
  ]
}

/**
 * Generates a UTF-8 BOM, RFC-4180, DDE-formula-safe CSV string with normalized
 * columns ready to open in Excel and copy/paste or map into the official GHTK,
 * GHN, or Viettel Post portal Excel template.
 *
 * Strictly includes only `ready` shippable rows with complete recipient, valid
 * phone, and address, returning exact skipped counts for organizer transparency.
 */
export function buildVietnamCarrierCsv(
  inputs: readonly CarrierExportRowInput[],
  carrier: VietnamCarrierId,
  options: CarrierExportOptions
): CarrierExportResult {
  const preset = VIETNAM_CARRIER_PRESETS[carrier]
  const evaluated = evaluateCarrierRows(inputs, { includeSurveySummary: Boolean(options.includeSurveySummary) })
  const weightGrams = safeNonNegativeInt(
    options.defaultWeightGrams ?? DEFAULT_CARRIER_WEIGHT_GRAMS,
    DEFAULT_CARRIER_WEIGHT_GRAMS
  )

  const dataRows: CsvCell[][] = []
  let skippedIncompleteCount = 0
  let skippedAlreadyShippedCount = 0
  let skippedIssueCount = 0
  let skippedNoShippingCount = 0
  const skippedReferenceCodes: string[] = []

  for (const row of evaluated) {
    if (row.readiness === "ready") {
      dataRows.push(buildRowForCarrier(row, carrier, weightGrams))
      continue
    }
    if (row.readiness === "missing_address") {
      skippedIncompleteCount += 1
      if (skippedReferenceCodes.length < SKIPPED_CODES_PREVIEW_MAX && row.input.referenceCode) {
        skippedReferenceCodes.push(row.input.referenceCode)
      }
    } else if (row.readiness === "already_shipped") {
      skippedAlreadyShippedCount += 1
    } else if (row.readiness === "has_issue") {
      skippedIssueCount += 1
    } else {
      skippedNoShippingCount += 1
    }
  }

  const csv = buildCsv([preset.headers, ...dataRows], { bom: true, newline: "\r\n" })
  const slug = csvFilenameSlug(options.campaignSlug, "giao-qua")
  const stamp = formatDateStamp(options.dateStamp)
  const filename = `${preset.filenamePrefix}-${slug}-${stamp}.csv`

  return {
    carrier,
    filename,
    csv,
    exportedCount: dataRows.length,
    skippedIncompleteCount,
    skippedAlreadyShippedCount,
    skippedIssueCount,
    skippedNoShippingCount,
    skippedTotalCount: skippedIncompleteCount + skippedAlreadyShippedCount + skippedIssueCount + skippedNoShippingCount,
    skippedReferenceCodes,
  }
}

export function vietnamCarrierCsvFilename(carrier: VietnamCarrierId, campaignSlug: string, dateStamp?: string): string {
  const preset = VIETNAM_CARRIER_PRESETS[carrier]
  return `${preset.filenamePrefix}-${csvFilenameSlug(campaignSlug, "giao-qua")}-${formatDateStamp(dateStamp)}.csv`
}
