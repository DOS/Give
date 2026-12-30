import { sanitizeDonorShareOrigin, scrubCampaignTitleForShare } from "./donor-share-caption"
import { INVISIBLE_CHARS_RE, detectTextPiiKinds, isLikelyVnIntlPhoneDigits } from "./pii-guard"

/**
 * Pure browser-local Corporate 1:1 Sponsor Matching Proposal Engine
 * (`/de-xuat-csr`, DOS/Give#552).
 *
 * Strict invariants:
 * - Zero server, database, or network imports (100% browser-local & SSR-safe).
 * - Exact `BigInt` integer VND arithmetic for community donation targets,
 *   matching ratios (default 1:1 per American Economic Review research),
 *   sponsor match caps, actual matched amounts, and total projected impact —
 *   no floating-point drift even at multi-billion / multi-trillion VND scales.
 * - Mandatory Zero-Custody & Decree 93/2021 reconciliation disclosure and
 *   non-binding proposal disclaimer embedded in every generated output.
 * - All exported outreach pitches and A4 dossiers are XSS-safe plain text /
 *   Markdown with control characters and HTML angle brackets stripped.
 */

export type CsrSectorPresetId = "giao-duc" | "nuoc-sach-moi-truong" | "y-te-cuu-tro"

export type CsrRatioPresetId = "1:1" | "1:2" | "2:1"

export interface CsrRatioOption {
  readonly id: CsrRatioPresetId
  readonly label: string
  readonly ratioNum: bigint
  readonly ratioDen: bigint
  readonly recommended: boolean
  readonly badge: string
  readonly rationale: string
}

export interface CsrSectorPreset {
  readonly id: CsrSectorPresetId
  readonly label: string
  readonly shortLabel: string
  readonly description: string
  readonly defaultCampaignTitle: string
  readonly defaultTargetLocality: string
  readonly defaultImpactSummary: string
  readonly defaultCommunityTargetVnd: bigint
  readonly defaultMaxSponsorMatchVnd: bigint
  readonly defaultAvgDonorGiftVnd: bigint
  readonly defaultDurationDays: number
  readonly defaultRatioId: CsrRatioPresetId
  readonly impactDeliverables: readonly string[]
  readonly esgFocus: string
}

export interface CsrProposalInput {
  sectorId?: CsrSectorPresetId
  campaignTitle?: string
  organizerName?: string
  targetLocality?: string
  impactSummary?: string
  communityTargetVnd?: bigint | number | string
  maxSponsorMatchVnd?: bigint | number | string
  ratioId?: CsrRatioPresetId
  ratioNum?: bigint | number
  ratioDen?: bigint | number
  avgDonorGiftVnd?: bigint | number | string
  durationDays?: number
  /** Strictly in-memory fields — never persisted to localStorage or sent to a server. */
  sponsorCompanyName?: string
  contactName?: string
  contactEmail?: string
  contactPhone?: string
}

export interface CsrSingleDonorExample {
  readonly donationVnd: bigint
  readonly sponsorMatchVnd: bigint
  readonly totalImpactVnd: bigint
  readonly cappedByMatchCap: boolean
}

export interface CsrProposalMath {
  readonly communityTargetVnd: bigint
  readonly maxSponsorMatchVnd: bigint
  readonly ratioNum: bigint
  readonly ratioDen: bigint
  readonly ratioLabel: string
  readonly uncappedSponsorMatchVnd: bigint
  readonly actualMatchedVnd: bigint
  readonly cappedByMatchCap: boolean
  readonly unusedMatchCapVnd: bigint
  readonly communityNeededForFullCapVnd: bigint
  readonly totalProjectedImpactVnd: bigint
  readonly communitySharePercent: number
  readonly sponsorSharePercent: number
  readonly avgDonorGiftVnd: bigint
  readonly estimatedDonors: bigint
  readonly effectiveMultiplierLabel: string
  readonly singleDonorExample: CsrSingleDonorExample
}

export interface CsrProposalFaqItem {
  readonly id: string
  readonly question: string
  readonly answer: string
}

export const DEFAULT_CSR_SECTOR_ID: CsrSectorPresetId = "giao-duc"
export const DEFAULT_CSR_RATIO_ID: CsrRatioPresetId = "1:1"
export const DEFAULT_AVG_DONOR_GIFT_VND = BigInt(200_000)
export const MIN_CAMPAIGN_DURATION_DAYS = 7
export const MAX_CAMPAIGN_DURATION_DAYS = 90
export const MAX_INPUT_VND_DIGITS = 15

export const COMMUNITY_TARGET_QUICK_PRESETS: readonly bigint[] = [
  BigInt(50_000_000),
  BigInt(100_000_000),
  BigInt(200_000_000),
  BigInt(500_000_000),
]

export const SPONSOR_CAP_QUICK_PRESETS: readonly bigint[] = [
  BigInt(50_000_000),
  BigInt(100_000_000),
  BigInt(250_000_000),
  BigInt(500_000_000),
]

export const AVG_DONOR_GIFT_QUICK_PRESETS: readonly bigint[] = [BigInt(100_000), BigInt(200_000), BigInt(500_000)]

/**
 * Matching ratio presets. 1:1 is recommended based on field experimental
 * evidence (Karlan & List, American Economic Review) showing 1:1 matching
 * significantly boosts donor participation and total giving without the
 * diminishing returns observed at higher ratios.
 */
export const CSR_RATIO_OPTIONS: readonly CsrRatioOption[] = [
  {
    id: "1:1",
    label: "1:1 (Nhân đôi · Khuyến nghị)",
    ratioNum: BigInt(1),
    ratioDen: BigInt(1),
    recommended: true,
    badge: "Khuyến nghị hiệu quả nhất",
    rationale:
      "Nghiên cứu thực nghiệm trên American Economic Review cho thấy tỷ lệ 1:1 tăng rõ rệt tỷ lệ hưởng ứng và tổng số tiền quyên góp, dễ truyền thông và tối ưu ngân sách CSR hơn mức 2:1 hay 3:1.",
  },
  {
    id: "1:2",
    label: "1:2 (Đối ứng 50% · Thận trọng)",
    ratioNum: BigInt(1),
    ratioDen: BigInt(2),
    recommended: false,
    badge: "Kiểm soát ngân sách",
    rationale:
      "Doanh nghiệp đối ứng 1 đồng cho mỗi 2 đồng cộng đồng đóng góp (tương đương +50% tác động), phù hợp khi muốn kéo dài thời gian kích hoạt trên trần ngân sách nhỏ.",
  },
  {
    id: "2:1",
    label: "2:1 (Gấp ba · Tăng tốc cao điểm)",
    ratioNum: BigInt(2),
    ratioDen: BigInt(1),
    recommended: false,
    badge: "Chiến dịch cao điểm",
    rationale:
      "Doanh nghiệp đối ứng 2 đồng cho mỗi 1 đồng cộng đồng (tổng tác động 3× đến khi chạm trần), thường dùng cho đợt cao điểm ngắn ngày hoặc cứu trợ khẩn cấp.",
  },
] as const

export const CSR_SECTOR_PRESETS: readonly CsrSectorPreset[] = [
  {
    id: "giao-duc",
    label: "Giáo dục & Học bổng vùng cao",
    shortLabel: "Giáo dục & Học bổng",
    description: "Học bổng vượt khó, bếp ăn bán trú, thư viện xanh và áo ấm cho học sinh vùng sâu vùng xa.",
    defaultCampaignTitle: "Tiếp sức đến trường & Học bổng học sinh vùng cao 2026",
    defaultTargetLocality: "Các điểm trường xã vùng cao tỉnh Lào Cai & Lai Châu",
    defaultImpactSummary:
      "Trao 200 suất học bổng và bộ dụng cụ học tập năm học mới, kết hợp hỗ trợ bữa trưa bán trú cho học sinh tiểu học có hoàn cảnh khó khăn.",
    defaultCommunityTargetVnd: BigInt(100_000_000),
    defaultMaxSponsorMatchVnd: BigInt(100_000_000),
    defaultAvgDonorGiftVnd: BigInt(200_000),
    defaultDurationDays: 30,
    defaultRatioId: "1:1",
    esgFocus: "Giáo dục hòa nhập & Phát triển cộng đồng (SDG 4 · Social)",
    impactDeliverables: [
      "Hiển thị tên, thông điệp CSR và thanh tiến độ đối ứng trực tiếp trên trang chiến dịch Give.vn (tách biệt rõ cam kết và tiền thực nhận).",
      "Báo cáo tổng hợp số lượt ủng hộ cộng đồng, danh sách điểm trường thụ hưởng (đã bảo vệ dữ liệu cá nhân học sinh) và hình ảnh bàn giao thực tế.",
      "Trọn bộ Hồ sơ công khai thu – chi chuẩn Nghị định 93/2021 (sao kê ngân hàng CSV/PDF, hóa đơn, biên bản xác nhận của nhà trường/địa phương).",
    ],
  },
  {
    id: "nuoc-sach-moi-truong",
    label: "Nước sạch & Môi trường bền vững",
    shortLabel: "Nước sạch & Môi trường",
    description: "Hệ thống lọc nước sạch học đường, công trình trữ nước vùng hạn mặn và phục hồi rừng đầu nguồn.",
    defaultCampaignTitle: "Nước sạch học đường & Rừng xanh bền vững 2026",
    defaultTargetLocality: "Các xã vùng hạn mặn Đồng bằng sông Cửu Long & miền Trung",
    defaultImpactSummary:
      "Lắp đặt 06 hệ thống lọc nước uống đạt chuẩn tại trường học vùng ngập mặn, phục vụ hơn 1.800 học sinh và giáo viên sử dụng nước sạch hằng ngày.",
    defaultCommunityTargetVnd: BigInt(150_000_000),
    defaultMaxSponsorMatchVnd: BigInt(150_000_000),
    defaultAvgDonorGiftVnd: BigInt(200_000),
    defaultDurationDays: 45,
    defaultRatioId: "1:1",
    esgFocus: "Nước sạch & Chống biến đổi khí hậu (SDG 6 & SDG 13 · Environmental)",
    impactDeliverables: [
      "Ghi nhận thương hiệu đồng hành CSR trên trang chiến dịch và bản đồ minh bạch sao kê công khai Give.vn.",
      "Báo cáo chỉ số tác động môi trường (số công trình nước sạch/cây xanh, số người hưởng lợi trực tiếp, kết quả kiểm nghiệm chất lượng nước).",
      "Trọn bộ chứng từ giải ngân chuẩn Nghị định 93/2021 (sao kê ngân hàng đầu vào – đầu ra, hợp đồng lắp đặt, biên bản nghiệm thu địa phương).",
    ],
  },
  {
    id: "y-te-cuu-tro",
    label: "Y tế & Cứu trợ cộng đồng",
    shortLabel: "Y tế & Cứu trợ",
    description: "Hỗ trợ viện phí bệnh nhi hiểm nghèo, trang thiết bị y tế cơ sở và gói an sinh khắc phục thiên tai.",
    defaultCampaignTitle: "Quỹ viện phí bệnh nhi & Gói an sinh khẩn cấp 2026",
    defaultTargetLocality: "Bệnh nhi khó khăn và hộ dân chịu ảnh hưởng thiên tai tại miền Trung",
    defaultImpactSummary:
      "Hỗ trợ chi phí điều trị cho 40 bệnh nhi mắc bệnh hiểm nghèo có xác nhận bệnh viện và trao 300 túi an sinh thiết yếu cho hộ gia đình bị ảnh hưởng bão lũ.",
    defaultCommunityTargetVnd: BigInt(200_000_000),
    defaultMaxSponsorMatchVnd: BigInt(200_000_000),
    defaultAvgDonorGiftVnd: BigInt(200_000),
    defaultDurationDays: 30,
    defaultRatioId: "1:1",
    esgFocus: "Sức khỏe cộng đồng & An sinh khẩn cấp (SDG 3 · Social)",
    impactDeliverables: [
      "Công bố đợt tài trợ đối ứng minh bạch trên trang chiến dịch để kích hoạt đóng góp kịp thời từ nhân viên, khách hàng và cộng đồng.",
      "Báo cáo giải ngân theo từng đợt hỗ trợ kèm xác nhận của bệnh viện hoặc UBND/UBMTTQ địa phương (đã ẩn thông tin nhạy cảm theo quy định bảo vệ dữ liệu).",
      "Trọn bộ Hồ sơ minh bạch tài chính chuẩn Nghị định 93/2021 (sao kê ngân hàng CSV/PDF, biên lai viện phí, biên bản bàn giao có ký xác nhận).",
    ],
  },
] as const

export const CSR_ZERO_CUSTODY_TITLE = "Nguyên tắc Không giữ tiền & Đối soát Nghị định 93/2021"

export const CSR_ZERO_CUSTODY_DISCLOSURE =
  "Give.vn KHÔNG thu hộ và KHÔNG giữ tiền trung gian. 100% tiền quyên góp từ cộng đồng qua VietQR và khoản tài trợ đối ứng của doanh nghiệp được chuyển trực tiếp vào tài khoản ngân hàng riêng của chiến dịch. Khoản cam kết đối ứng của doanh nghiệp luôn được theo dõi tách biệt khỏi số dư thực nhận và chỉ được ghi nhận là tiền thực nhận sau khi doanh nghiệp chuyển khoản trực tiếp và đối soát khớp trên sao kê ngân hàng công khai theo tinh thần minh bạch của Nghị định 93/2021/NĐ-CP."

export const CSR_NON_BINDING_DISCLAIMER_TITLE = "Lưu ý pháp lý — Đề xuất tham khảo, không phải hợp đồng ràng buộc"

export const CSR_NON_BINDING_DISCLAIMER =
  "Bản đề xuất tài trợ đối ứng CSR được tạo từ công cụ này chỉ mang tính chất tài liệu giới thiệu ý tưởng hợp tác để các bên trao đổi, KHÔNG phải hợp đồng cam kết pháp lý ràng buộc, không phải đề nghị giao kết hợp đồng hay xác nhận tài trợ chính thức. Mọi quyền lợi, nghĩa vụ và cam kết giải ngân chỉ phát sinh khi đơn vị tổ chức và doanh nghiệp ký kết thỏa thuận hợp tác bằng văn bản hợp lệ theo quy định pháp luật Việt Nam."

export const CSR_PRIVACY_NOTICE =
  "100% xử lý cục bộ trên trình duyệt — không có cuộc gọi mạng hay tải dữ liệu lên máy chủ. Tên doanh nghiệp mục tiêu và thông tin đầu mối liên hệ (họ tên, email, số điện thoại) chỉ lưu tạm trong bộ nhớ phiên hiện tại và KHÔNG bao giờ được lưu vào localStorage."

export const CSR_PROPOSAL_FAQS: readonly CsrProposalFaqItem[] = [
  {
    id: "csr-why-1-to-1",
    question: "Vì sao tỷ lệ đối ứng 1:1 được khuyến nghị khi đề xuất doanh nghiệp tài trợ CSR?",
    answer:
      "Nghiên cứu thực nghiệm nổi tiếng của Karlan & List đăng trên tạp chí American Economic Review cho thấy cơ chế đối ứng 1:1 làm tăng rõ rệt cả tỷ lệ người tham gia ủng hộ lẫn tổng số tiền quyên góp so với kêu gọi thông thường, trong khi các tỷ lệ cao hơn như 2:1 hay 3:1 không tạo thêm mức tăng tương xứng. Với doanh nghiệp tại Việt Nam, mức 1:1 cũng dễ truyền thông ('bạn góp 1, chúng tôi góp thêm 1'), dễ khóa trần ngân sách tối đa và minh bạch khi đối soát.",
  },
  {
    id: "csr-zero-custody-flow",
    question: "Give.vn có thu hộ hay giữ khoản tiền tài trợ đối ứng của doanh nghiệp không?",
    answer:
      "Không. Give.vn vận hành theo mô hình không giữ tiền 100% và thu 0% phí nền tảng từ tiền thiện nguyện. Tiền quyên góp của cộng đồng đi thẳng qua VietQR vào tài khoản ngân hàng riêng của chiến dịch. Khoản cam kết đối ứng của doanh nghiệp được theo dõi tách biệt trên giao diện để tránh cộng dồn ảo, và chỉ được tính là tiền thực nhận sau khi doanh nghiệp chuyển trực tiếp vào tài khoản chiến dịch và đối soát khớp bút toán trên sao kê ngân hàng.",
  },
  {
    id: "csr-decree-93-audit",
    question: "Doanh nghiệp nhận được hồ sơ gì để báo cáo ESG và kiểm toán nội bộ theo Nghị định 93/2021?",
    answer:
      "Chiến dịch vận hành trên tài khoản ngân hàng tách biệt theo tinh thần Điều 17–19 Nghị định 93/2021/NĐ-CP. Khi kết thúc đợt đối ứng, doanh nghiệp và công chúng có thể kiểm chứng độc lập trên sổ cái sao kê đầu vào – đầu ra, tải dữ liệu CSV/PDF, kèm hóa đơn mua sắm và biên bản bàn giao có xác nhận của địa phương hoặc đơn vị thụ hưởng để lưu hồ sơ ESG và kiểm toán nội bộ.",
  },
  {
    id: "csr-non-binding",
    question: "Bản đề xuất 1 trang A4 tạo tại đây có phải là hợp đồng cam kết pháp lý ràng buộc không?",
    answer:
      "Không. Tài liệu được tạo ra chỉ là bản đề xuất hợp tác tham khảo giúp ban tổ chức trình bày nhanh bài toán đối ứng 1:1, cơ chế minh bạch sao kê và quyền lợi báo cáo tác động tới bộ phận CSR doanh nghiệp. Mọi cam kết tài trợ chính thức cần được hai bên thống nhất và ký kết bằng văn bản thỏa thuận/hợp đồng riêng theo quy định pháp luật.",
  },
  {
    id: "csr-privacy-local",
    question: "Thông tin doanh nghiệp và đầu mối liên hệ tôi nhập có bị lưu trên máy chủ hay trình duyệt không?",
    answer:
      "Tuyệt đối không. Toàn bộ phép tính và trình tạo văn bản chạy 100% cục bộ trên trình duyệt với 0 cuộc gọi mạng. Riêng tên doanh nghiệp mục tiêu, tên người liên hệ, email và số điện thoại chỉ nằm trong bộ nhớ tạm của phiên đang mở, không lưu vào localStorage và sẽ tự xóa sạch khi bạn đóng hoặc tải lại trang.",
  },
] as const

const SECTOR_PRESET_MAP = new Map<CsrSectorPresetId, CsrSectorPreset>(
  CSR_SECTOR_PRESETS.map((preset) => [preset.id, preset])
)

const RATIO_OPTION_MAP = new Map<CsrRatioPresetId, CsrRatioOption>(
  CSR_RATIO_OPTIONS.map((option) => [option.id, option])
)

export function getCsrSectorPreset(id?: CsrSectorPresetId): CsrSectorPreset {
  return (id && SECTOR_PRESET_MAP.get(id)) || CSR_SECTOR_PRESETS[0]
}

export function getCsrRatioOption(id?: CsrRatioPresetId): CsrRatioOption {
  return (id && RATIO_OPTION_MAP.get(id)) || CSR_RATIO_OPTIONS[0]
}

/**
 * Safely converts an arbitrary VND input (`bigint`, `number`, or formatted
 * Vietnamese digit string) into a non-negative `bigint`.
 *
 * - Rejects negative numbers, NaN, Infinity, decimals (e.g. "1.5", "1,5"),
 *   and malformed strings by returning `0n`.
 * - For string inputs, accepts plain ASCII digits or consistent 3-digit
 *   dot/comma/space grouping with optional `₫`/`đ`/`VND` suffix.
 */
export function parseVndBigInt(value: bigint | number | string | null | undefined): bigint {
  if (typeof value === "bigint") {
    return value > BigInt(0) ? value : BigInt(0)
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) return BigInt(0)
    return BigInt(Math.trunc(value))
  }
  if (typeof value !== "string") return BigInt(0)

  const trimmed = value.trim()
  if (!trimmed) return BigInt(0)

  const withoutCurrency = trimmed.replace(/[ \u00a0\u202f]*(?:vn[dđ]|₫|đ)$/i, "").trim()
  if (!withoutCurrency) return BigInt(0)

  const isPlainDigits = /^[0-9]+$/.test(withoutCurrency)
  const isDotGrouped = /^0*[0-9]{1,3}(?:\.[0-9]{3})+$/.test(withoutCurrency)
  const isCommaGrouped = /^0*[0-9]{1,3}(?:,[0-9]{3})+$/.test(withoutCurrency)
  const isSpaceGrouped = /^0*[0-9]{1,3}(?:[ \u00a0\u202f][0-9]{3})+$/.test(withoutCurrency)

  if (!isPlainDigits && !isDotGrouped && !isCommaGrouped && !isSpaceGrouped) {
    return BigInt(0)
  }

  const digits = withoutCurrency.replace(/[^0-9]/g, "")
  if (!digits) return BigInt(0)
  try {
    const parsed = BigInt(digits)
    return parsed > BigInt(0) ? parsed : BigInt(0)
  } catch {
    return BigInt(0)
  }
}

/**
 * Sanitizes live user typing in a VND currency field into a non-negative
 * `bigint` capped at `MAX_INPUT_VND_DIGITS` (15 digits, up to 999 trillion ₫).
 */
export function parseLiveVndDigitsBigInt(rawInput: string): bigint {
  const digits = rawInput
    .replace(/[^0-9]/g, "")
    .replace(/^0+/, "")
    .slice(0, MAX_INPUT_VND_DIGITS)
  if (!digits) return BigInt(0)
  try {
    return BigInt(digits)
  } catch {
    return BigInt(0)
  }
}

/**
 * Formats an exact `bigint` integer using Vietnamese dot thousands separators
 * without ever passing through IEEE-754 floating-point `Number`.
 */
export function formatBigIntCount(value: bigint): string {
  const safe = value < BigInt(0) ? BigInt(0) : value
  return safe.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")
}

/**
 * Formats an exact `bigint` VND amount, e.g. `100000000n` -> `"100.000.000 ₫"`.
 * Never loses precision on multi-billion or multi-trillion VND values.
 */
export function formatBigIntVnd(amount: bigint): string {
  return `${formatBigIntCount(amount)} ₫`
}

/** Formats a `bigint` VND value for editable input display (`""` for 0n, `"100.000.000"` otherwise). */
export function formatVndInputValue(amount: bigint): string {
  if (amount <= BigInt(0)) return ""
  return formatBigIntCount(amount)
}

function clampRatioPart(value: bigint | number | undefined, fallback: bigint): bigint {
  let n: bigint
  if (typeof value === "bigint") {
    n = value
  } else if (typeof value === "number" && Number.isFinite(value)) {
    n = BigInt(Math.trunc(value))
  } else {
    return fallback
  }
  if (n < BigInt(1)) return BigInt(1)
  if (n > BigInt(10)) return BigInt(10)
  return n
}

export function clampDurationDays(days: number | undefined, fallback = 30): number {
  if (typeof days !== "number" || !Number.isFinite(days)) return fallback
  const truncated = Math.trunc(days)
  if (truncated < MIN_CAMPAIGN_DURATION_DAYS) return MIN_CAMPAIGN_DURATION_DAYS
  if (truncated > MAX_CAMPAIGN_DURATION_DAYS) return MAX_CAMPAIGN_DURATION_DAYS
  return truncated
}

function formatEffectiveMultiplier(total: bigint, community: bigint): string {
  if (community <= BigInt(0) || total <= BigInt(0)) return "1,0×"
  // Round to 1 decimal place in exact BigInt: (total * 10 + community / 2) / community
  const scaled = (total * BigInt(10) + community / BigInt(2)) / community
  const whole = scaled / BigInt(10)
  const tenth = scaled % BigInt(10)
  return `${whole.toString()},${tenth.toString()}×`
}

/**
 * Computes exact integer `BigInt` VND matching figures for a Corporate CSR
 * Sponsor Matching Proposal.
 *
 * Formulas:
 * - `uncappedSponsorMatchVnd = (communityTargetVnd * ratioNum) / ratioDen`
 * - `actualMatchedVnd = min(uncappedSponsorMatchVnd, maxSponsorMatchVnd)`
 * - `totalProjectedImpactVnd = communityTargetVnd + actualMatchedVnd`
 */
export function computeCsrProposalMath(
  input: Pick<
    CsrProposalInput,
    "communityTargetVnd" | "maxSponsorMatchVnd" | "ratioId" | "ratioNum" | "ratioDen" | "avgDonorGiftVnd"
  >
): CsrProposalMath {
  const communityTargetVnd = parseVndBigInt(input.communityTargetVnd)
  const maxSponsorMatchVnd = parseVndBigInt(input.maxSponsorMatchVnd)

  const ratioOption = getCsrRatioOption(input.ratioId)
  const ratioNum =
    input.ratioNum !== undefined ? clampRatioPart(input.ratioNum, ratioOption.ratioNum) : ratioOption.ratioNum
  const ratioDen =
    input.ratioDen !== undefined ? clampRatioPart(input.ratioDen, ratioOption.ratioDen) : ratioOption.ratioDen
  const ratioLabel = `${ratioNum.toString()}:${ratioDen.toString()}`

  const uncappedSponsorMatchVnd =
    communityTargetVnd > BigInt(0) ? (communityTargetVnd * ratioNum) / ratioDen : BigInt(0)

  const cappedByMatchCap = uncappedSponsorMatchVnd > maxSponsorMatchVnd
  const actualMatchedVnd = cappedByMatchCap ? maxSponsorMatchVnd : uncappedSponsorMatchVnd
  const unusedMatchCapVnd = maxSponsorMatchVnd > actualMatchedVnd ? maxSponsorMatchVnd - actualMatchedVnd : BigInt(0)

  const communityNeededForFullCapVnd =
    maxSponsorMatchVnd > BigInt(0) ? (maxSponsorMatchVnd * ratioDen + ratioNum - BigInt(1)) / ratioNum : BigInt(0)

  const totalProjectedImpactVnd = communityTargetVnd + actualMatchedVnd

  let communitySharePercent = 0
  let sponsorSharePercent = 0
  if (totalProjectedImpactVnd > BigInt(0)) {
    communitySharePercent = Number(
      (communityTargetVnd * BigInt(100) + totalProjectedImpactVnd / BigInt(2)) / totalProjectedImpactVnd
    )
    if (communitySharePercent < 0) communitySharePercent = 0
    if (communitySharePercent > 100) communitySharePercent = 100
    sponsorSharePercent = 100 - communitySharePercent
  }

  const parsedAvgGift = parseVndBigInt(input.avgDonorGiftVnd)
  const avgDonorGiftVnd = parsedAvgGift > BigInt(0) ? parsedAvgGift : DEFAULT_AVG_DONOR_GIFT_VND
  const estimatedDonors =
    communityTargetVnd > BigInt(0) ? (communityTargetVnd + avgDonorGiftVnd - BigInt(1)) / avgDonorGiftVnd : BigInt(0)

  const rawSingleMatch = (avgDonorGiftVnd * ratioNum) / ratioDen
  const singleCapped = rawSingleMatch > maxSponsorMatchVnd
  const singleMatch = singleCapped ? maxSponsorMatchVnd : rawSingleMatch
  const singleDonorExample: CsrSingleDonorExample = {
    donationVnd: avgDonorGiftVnd,
    sponsorMatchVnd: singleMatch,
    totalImpactVnd: avgDonorGiftVnd + singleMatch,
    cappedByMatchCap: singleCapped,
  }

  return {
    communityTargetVnd,
    maxSponsorMatchVnd,
    ratioNum,
    ratioDen,
    ratioLabel,
    uncappedSponsorMatchVnd,
    actualMatchedVnd,
    cappedByMatchCap,
    unusedMatchCapVnd,
    communityNeededForFullCapVnd,
    totalProjectedImpactVnd,
    communitySharePercent,
    sponsorSharePercent,
    avgDonorGiftVnd,
    estimatedDonors,
    effectiveMultiplierLabel: formatEffectiveMultiplier(totalProjectedImpactVnd, communityTargetVnd),
    singleDonorExample,
  }
}

/**
 * Strips control characters, HTML angle brackets (`<`, `>`), and collapses
 * whitespace so all generated pitches and A4 proposals are strictly XSS-safe
 * plain text.
 */
export function sanitizeProposalPlainText(value: string | undefined, fallback: string, maxLength = 240): string {
  if (typeof value !== "string") return fallback
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength)
    .trim()
  return cleaned.length > 0 ? cleaned : fallback
}

function sanitizeOptionalPlainText(value: string | undefined, maxLength = 160): string | null {
  if (typeof value !== "string") return null
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength)
    .trim()
  return cleaned.length > 0 ? cleaned : null
}

export interface NormalizedProposalFields {
  readonly preset: CsrSectorPreset
  readonly ratioOption: CsrRatioOption
  readonly math: CsrProposalMath
  readonly campaignTitle: string
  readonly organizerName: string
  readonly targetLocality: string
  readonly impactSummary: string
  readonly durationDays: number
  readonly sponsorCompanyName: string
  readonly hasSponsorCompanyName: boolean
  readonly contactName: string | null
  readonly contactEmail: string | null
  readonly contactPhone: string | null
}

/**
 * Resolves defaults from the selected Vietnamese CSR sector preset and
 * sanitizes every user-entered string before rendering or export.
 */
export function normalizeCsrProposalFields(input: CsrProposalInput = {}): NormalizedProposalFields {
  const preset = getCsrSectorPreset(input.sectorId)
  const ratioId = input.ratioId ?? preset.defaultRatioId
  const ratioOption = getCsrRatioOption(ratioId)

  const communityTargetVnd =
    input.communityTargetVnd !== undefined ? input.communityTargetVnd : preset.defaultCommunityTargetVnd
  const maxSponsorMatchVnd =
    input.maxSponsorMatchVnd !== undefined ? input.maxSponsorMatchVnd : preset.defaultMaxSponsorMatchVnd
  const avgDonorGiftVnd = input.avgDonorGiftVnd !== undefined ? input.avgDonorGiftVnd : preset.defaultAvgDonorGiftVnd

  const math = computeCsrProposalMath({
    communityTargetVnd,
    maxSponsorMatchVnd,
    ratioId,
    ratioNum: input.ratioNum,
    ratioDen: input.ratioDen,
    avgDonorGiftVnd,
  })

  const sponsorClean = sanitizeOptionalPlainText(input.sponsorCompanyName, 140)

  return {
    preset,
    ratioOption,
    math,
    campaignTitle: sanitizeProposalPlainText(input.campaignTitle, preset.defaultCampaignTitle, 180),
    organizerName: sanitizeProposalPlainText(input.organizerName, "[Tên tổ chức / Ban vận động]", 140),
    targetLocality: sanitizeProposalPlainText(input.targetLocality, preset.defaultTargetLocality, 180),
    impactSummary: sanitizeProposalPlainText(input.impactSummary, preset.defaultImpactSummary, 420),
    durationDays: clampDurationDays(input.durationDays, preset.defaultDurationDays),
    sponsorCompanyName: sponsorClean ?? "Quý Doanh nghiệp",
    hasSponsorCompanyName: sponsorClean !== null,
    contactName: sanitizeOptionalPlainText(input.contactName, 120),
    contactEmail: sanitizeOptionalPlainText(input.contactEmail, 140),
    contactPhone: sanitizeOptionalPlainText(input.contactPhone, 40),
  }
}

function buildContactSummaryLines(fields: NormalizedProposalFields): string[] {
  const lines: string[] = [`- Đơn vị tổ chức: ${fields.organizerName}`]
  if (fields.contactName) lines.push(`- Đầu mối liên hệ: ${fields.contactName}`)
  if (fields.contactEmail) lines.push(`- Email: ${fields.contactEmail}`)
  if (fields.contactPhone) lines.push(`- Điện thoại / Zalo: ${fields.contactPhone}`)
  if (!fields.contactName && !fields.contactEmail && !fields.contactPhone) {
    lines.push("- Đầu mối liên hệ: [Họ tên · Email · Số điện thoại/Zalo]")
  }
  return lines
}

/**
 * Generates an XSS-safe, ready-to-paste Vietnamese Zalo / Email outreach pitch
 * with exact matching figures, zero-custody reconciliation guarantee, and
 * non-binding disclaimer.
 */
export function buildCsrOutreachPitch(input: CsrProposalInput = {}): string {
  const fields = normalizeCsrProposalFields(input)
  const { math } = fields

  const greeting = fields.hasSponsorCompanyName
    ? `Kính gửi Anh/Chị phụ trách CSR & Ban Lãnh đạo ${fields.sponsorCompanyName},`
    : "Kính gửi Anh/Chị phụ trách CSR & Ban Lãnh đạo Quý Doanh nghiệp,"

  const capLine = math.cappedByMatchCap
    ? ` (giới hạn an toàn trong trần đối ứng ${formatBigIntVnd(math.maxSponsorMatchVnd)})`
    : math.unusedMatchCapVnd > BigInt(0)
      ? ` (trần ngân sách tối đa ${formatBigIntVnd(math.maxSponsorMatchVnd)})`
      : ""

  return [
    greeting,
    "",
    `${fields.organizerName} trân trọng gửi lời mời đồng hành tài trợ đối ứng CSR tỷ lệ ${math.ratioLabel} cho chiến dịch "${fields.campaignTitle}" (lĩnh vực ${fields.preset.label}, triển khai dự kiến ${fields.durationDays} ngày tại ${fields.targetLocality}).`,
    "",
    "Tóm tắt bài toán tác động:",
    `- Mục tiêu cộng đồng quyên góp: ${formatBigIntVnd(math.communityTargetVnd)} (~${formatBigIntCount(math.estimatedDonors)} lượt ủng hộ ở mức TB ${formatBigIntVnd(math.avgDonorGiftVnd)})`,
    `- Doanh nghiệp đối ứng (${math.ratioLabel}): ${formatBigIntVnd(math.actualMatchedVnd)}${capLine}`,
    `- Tổng nguồn lực dự kiến tới người thụ hưởng: ${formatBigIntVnd(math.totalProjectedImpactVnd)} (${math.effectiveMultiplierLabel} giá trị cộng đồng)`,
    `- Mục tiêu tác động: ${fields.impactSummary}`,
    "",
    "Cam kết minh bạch tài chính (Không giữ tiền & Nghị định 93/2021):",
    "- Give.vn không thu hộ và không giữ tiền trung gian (0% phí nền tảng). Mọi khoản đóng góp cộng đồng qua VietQR và khoản đối ứng doanh nghiệp đều chuyển thẳng vào tài khoản ngân hàng riêng của chiến dịch.",
    "- Khoản cam kết đối ứng được theo dõi tách biệt và chỉ ghi nhận là tiền thực nhận sau khi đối soát khớp trên sao kê ngân hàng công khai; kèm bộ chứng từ CSV/PDF chuẩn Nghị định 93/2021 cho báo cáo ESG & kiểm toán.",
    "",
    "Nếu Anh/Chị quan tâm, chúng tôi xin phép gửi bản đề xuất chi tiết 1 trang A4 và sắp xếp trao đổi nhanh 15 phút trong tuần này.",
    "",
    "Trân trọng,",
    ...buildContactSummaryLines(fields),
    "",
    "Lưu ý: Tin nhắn này là đề xuất ý tưởng hợp tác tham khảo, không phải hợp đồng cam kết pháp lý ràng buộc.",
  ].join("\n")
}

/**
 * Generates a structured 1-page A4 Corporate 1:1 CSR Sponsor Matching Proposal
 * in clean Markdown / plain text with exact `BigInt` VND arithmetic,
 * Zero-Custody & Decree 93/2021 reconciliation guarantees, deliverables, and
 * non-binding disclaimer.
 */
export function buildCsrA4ProposalText(input: CsrProposalInput = {}): string {
  const fields = normalizeCsrProposalFields(input)
  const { math, preset, ratioOption } = fields

  const capNote = math.cappedByMatchCap
    ? `Áp dụng trần ngân sách đối ứng: phần tính theo tỷ lệ ${math.ratioLabel} là ${formatBigIntVnd(math.uncappedSponsorMatchVnd)}, được giới hạn đúng bằng trần cam kết ${formatBigIntVnd(math.maxSponsorMatchVnd)}.`
    : math.unusedMatchCapVnd > BigInt(0)
      ? `Còn dư ${formatBigIntVnd(math.unusedMatchCapVnd)} trong trần cam kết ${formatBigIntVnd(math.maxSponsorMatchVnd)} (cần tối thiểu ${formatBigIntVnd(math.communityNeededForFullCapVnd)} từ cộng đồng để kích hoạt hết 100% trần).`
      : `Kịch bản kích hoạt trọn vẹn 100% trần đối ứng ${formatBigIntVnd(math.maxSponsorMatchVnd)}.`

  return [
    `# ĐỀ XUẤT HỢP TÁC TÀI TRỢ ĐỐI ỨNG CSR (${math.ratioLabel})`,
    `Kính gửi: Ban Lãnh đạo & Bộ phận CSR — ${fields.sponsorCompanyName}`,
    `Đơn vị đề xuất: ${fields.organizerName}`,
    `Lĩnh vực CSR: ${preset.label} (${preset.esgFocus})`,
    `Thời gian vận động dự kiến: ${fields.durationDays} ngày (phù hợp mốc tối đa 90 ngày theo Khoản 2 Điều 8 Nghị định 93/2021/NĐ-CP khi áp dụng cho tổ chức vận động khắc phục thiên tai, dịch bệnh, sự cố)`,
    "",
    "## 1. TỔNG QUAN CHIẾN DỊCH & MỤC TIÊU TÁC ĐỘNG",
    `- Tên chiến dịch: ${fields.campaignTitle}`,
    `- Địa bàn / đối tượng thụ hưởng: ${fields.targetLocality}`,
    `- Nội dung & kết quả kỳ vọng: ${fields.impactSummary}`,
    "",
    `## 2. BÀI TOÁN TÀI TRỢ ĐỐI ỨNG (${math.ratioLabel}) & TÁC ĐỘNG DỰ KIẾN`,
    `- Mục tiêu cộng đồng quyên góp trực tiếp: ${formatBigIntVnd(math.communityTargetVnd)} (~${formatBigIntCount(math.estimatedDonors)} lượt ủng hộ, bình quân ${formatBigIntVnd(math.avgDonorGiftVnd)}/lượt)`,
    `- Tỷ lệ đối ứng đề xuất: ${math.ratioLabel} — ${ratioOption.rationale}`,
    `- Trần ngân sách đối ứng tối đa của doanh nghiệp: ${formatBigIntVnd(math.maxSponsorMatchVnd)}`,
    `- Khoản đối ứng doanh nghiệp dự kiến kích hoạt: ${formatBigIntVnd(math.actualMatchedVnd)}`,
    `- Tổng nguồn lực dự kiến tới chiến dịch: ${formatBigIntVnd(math.totalProjectedImpactVnd)} (${math.communitySharePercent}% cộng đồng · ${math.sponsorSharePercent}% doanh nghiệp · hệ số ${math.effectiveMultiplierLabel})`,
    `- Ví dụ một lượt ủng hộ: Mỗi ${formatBigIntVnd(math.singleDonorExample.donationVnd)} cộng đồng đóng góp kích hoạt thêm ${formatBigIntVnd(math.singleDonorExample.sponsorMatchVnd)} đối ứng = ${formatBigIntVnd(math.singleDonorExample.totalImpactVnd)} tác động thực tế.`,
    `- Kiểm soát trần ngân sách: ${capNote}`,
    "",
    "## 3. CAM KẾT KHÔNG GIỮ TIỀN & ĐỐI SOÁT NGHỊ ĐỊNH 93/2021",
    `- ${CSR_ZERO_CUSTODY_DISCLOSURE}`,
    "- Quy trình 3 bước minh bạch: (1) Chốt hạn mức đối ứng & mở chiến dịch với 1 tài khoản ngân hàng riêng đã xác minh; (2) Cộng đồng ủng hộ trực tiếp qua VietQR gắn mã đối soát GV; (3) Doanh nghiệp chuyển khoản đối ứng trực tiếp vào tài khoản chiến dịch theo số thực nhận đã đối soát sao kê và nhận trọn bộ chứng từ công khai.",
    "- 0% phí nền tảng trên tiền thiện nguyện: 100% tiền cộng đồng và khoản đối ứng của doanh nghiệp đi thẳng tới người thụ hưởng.",
    "",
    "## 4. QUYỀN LỢI ĐỒNG HÀNH & HỒ SƠ BÁO CÁO TÁC ĐỘNG ESG/CSR",
    ...preset.impactDeliverables.map((item, idx) => `${idx + 1}. ${item}`),
    "",
    "## 5. THÔNG TIN ĐẦU MỐI LIÊN HỆ",
    ...buildContactSummaryLines(fields),
    "",
    `## 6. ${CSR_NON_BINDING_DISCLAIMER_TITLE.toUpperCase()}`,
    CSR_NON_BINDING_DISCLAIMER,
  ].join("\n")
}

export const CSR_CORPORATE_INFO_URL = "https://give.vn/doanh-nghiep"
export const CSR_EXECUTIVE_PITCH_COPY_LABEL = "Chép tin nhắn gửi Sếp / Ban CSR"
export const CSR_EXECUTIVE_PITCH_TOAST_LABEL = "tin nhắn gửi Sếp / Ban CSR"
export const CSR_PUBLIC_ANNOUNCEMENT_COPY_LABEL = "Chép bài công bố CSR"
export const CSR_PUBLIC_ANNOUNCEMENT_TOAST_LABEL = "bài công bố đồng hành CSR"

const CANONICAL_CSR_ORIGIN = "https://give.vn"
const MAX_EXECUTIVE_SCENARIO_VND = BigInt("999999999999999")
const ALLOWED_SCENARIO_RATIOS = new Set<string>(CSR_RATIO_OPTIONS.map((option) => option.id))
const EXEC_ZERO_WIDTH_RE = /[\u00AD\u200B-\u200D\u2060\uFEFF\uE000-\uF8FF]/g
const EXEC_CONTROL_BIDI_RE = /[\u0000-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g
const EXEC_DATE_RANGE_RE =
  /(?<![\d/.-])(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2})\s*[-–]\s*(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2})(?![\d/.-])/g
const EXEC_SINGLE_DATE_RE = /(?<![\d/.-])(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2})(?![\d/.-])/g
const EXEC_GROUPED_VND_RE = /(?<![\d.,+])[1-9]\d{0,2}(?:[.,]\d{3})+(?![\d.,])/g
const EXEC_PII_LABEL_BEFORE_RE =
  /(?:(?<!\p{L})(?:số\s+tài\s+khoản|so\s+tai\s+khoan|tài\s+khoản|tai\s+khoan|số\s*TK|so\s*TK|SOTK|STK|TK|ACC|CCCD|CMND|ĐTDĐ|DTDD|SĐT|SDT|ĐT|DT|TEL|PHONE|HOTLINE)(?:\s+(?:số|so))?)(?:\s*[:#.\-=])?\s*$/iu
const EXEC_DIALING_PREFIX_BEFORE_RE =
  /(?:^|[^\p{L}0-9])(?:\(\s*(?:\+\d{1,3}|00\d{1,3}|84|0\d{0,3})\s*\)|(?:\+\d{1,3}|00\d{1,3}|84|0\d{0,3}))(?:[\s.()-]{0,4}\(?\d{1,4}\)?){0,2}[\s.()-]{0,4}$/u
const EXEC_INTL_PHONE_RE = /(?<!\d)(?:\(\s*\+[1-9]\d{0,2}\s*\)|\+[1-9]|00[1-9])(?:[ \t.()-]{0,3}\d){7,14}(?!\d)/g
const EXEC_AREA_CODE_PHONE_RE = /(?<!\d)\(\s*\d{2,4}\s*\)[ \t.-]*\d{3,4}[ \t.-]+\d{3,4}(?!\d)/g
const EXEC_VN_PHONE_RE =
  /(?<![\d+.,/])(?:\(\s*(?:\+?84|0(?:[35789]|2\d))\d{0,2}\s*\)(?:[\s.()-]*\d){6,10}|(?:\+?84[\s.()-]*(?:\(\s*0\s*\)[\s.()-]*)?|0)(?:[35789]|2\d)(?:[\s.()-]*\d){7,9})(?!\d)/g
const EXEC_EMPTY_BRACKETS_RE = /[([\uFF08]\s*[)\]\uFF09]/g
const EXEC_ORPHAN_LABEL_RE =
  /(?:^|[\s\-–\u2014,:;|/•·])(?:email|số\s+tài\s+khoản|so\s+tai\s+khoan|tài\s+khoản|tai\s+khoan|số\s*TK|so\s*TK|SOTK|STK|CCCD|CMND|ĐTDĐ|DTDD|SĐT|SDT|liên\s+hệ|LH|gọi|hotline)(?:\s*[:#.\-=])?\s*$/iu
const EXEC_TRAILING_SEP_RE = /(?<![\s\-–\u2014,:;|/•·])[\s\-–\u2014,:;|/•·]+$/u
const EXEC_LEADING_SEP_RE = /^[\s\-–\u2014,:;|/•·]+/u
const EXEC_LONG_DIGITS_RE = /\d{8,}/
const EXEC_ORIGIN_LONG_DIGITS_RE = /\d{9,}/
const EXEC_GV_DEMO_CODE_RE = /(?<![\p{L}0-9])GV-DEMO-[A-Z0-9]{2,12}(?![\p{L}0-9])/iu
const EXEC_GV_RECEIPT_CODE_RE = /(?<![\p{L}0-9])GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,10}(?![\p{L}0-9])/iu

function containsGvCode(text: string): boolean {
  return EXEC_GV_DEMO_CODE_RE.test(text) || EXEC_GV_RECEIPT_CODE_RE.test(text)
}

/**
 * Input accepted by `buildCsrExecutivePitchMessage`. Intentionally omits
 * contact person, email, phone, and organizer PII fields so executive pitches
 * remain strictly Decree 13 zero-PII even if a wider object is passed.
 */
export interface CsrExecutivePitchInput extends Pick<
  CsrProposalInput,
  | "sectorId"
  | "campaignTitle"
  | "communityTargetVnd"
  | "maxSponsorMatchVnd"
  | "ratioId"
  | "ratioNum"
  | "ratioDen"
  | "avgDonorGiftVnd"
  | "durationDays"
  | "sponsorCompanyName"
> {
  /** Optional site origin; strictly restricted to `https://give.vn` or `https://*.give.vn`. */
  origin?: string | null
}

function stripExecutivePhones(text: string): { text: string; redacted: boolean } {
  let out = text
  let redacted = false
  for (const pattern of [EXEC_INTL_PHONE_RE, EXEC_AREA_CODE_PHONE_RE, EXEC_VN_PHONE_RE]) {
    const next = out.replace(new RegExp(pattern.source, pattern.flags), " ")
    if (next !== out) {
      redacted = true
      out = next
    }
  }
  return { text: out, redacted }
}

function cleanupRedactedArtifacts(text: string): string {
  let out = text.replace(/\s+/g, " ").trim()
  let prev = ""
  while (out !== prev) {
    prev = out
    out = out
      .replace(EXEC_EMPTY_BRACKETS_RE, " ")
      .replace(/\s+/g, " ")
      .replace(EXEC_LEADING_SEP_RE, "")
      .replace(EXEC_TRAILING_SEP_RE, "")
      .replace(EXEC_ORPHAN_LABEL_RE, "")
      .replace(EXEC_TRAILING_SEP_RE, "")
      .trim()
  }
  return out
}

function encodeAlphaIndex(index: number): string {
  let n = index
  let label = ""
  do {
    label = String.fromCharCode(65 + (n % 26)) + label
    n = Math.floor(n / 26) - 1
  } while (n >= 0)
  return label
}

function hasPiiOrDialingPrefixBefore(text: string, offset: number): boolean {
  const before = text.slice(Math.max(0, offset - 48), offset)
  return EXEC_PII_LABEL_BEFORE_RE.test(before) || EXEC_DIALING_PREFIX_BEFORE_RE.test(before)
}

function isValidCalendarDatePart(token: string): boolean {
  const parts = token
    .trim()
    .split(/[/.-]/)
    .map((part) => Number.parseInt(part, 10))
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return false
  const [a, b, c] = parts
  let year: number
  let month: number
  let day: number
  if (token.trim().split(/[/.-]/)[0]?.length === 4) {
    year = a
    month = b
    day = c
  } else {
    day = a
    month = b
    year = c < 100 ? 2000 + c : c
  }
  if (year < 1900 || year > 2100) return false
  if (month < 1 || month > 12) return false
  if (day < 1 || day > 31) return false
  const check = new Date(Date.UTC(year, month - 1, day))
  return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day
}

function isExemptDateOrRangeToken(text: string, match: string, offset: number, isRange: boolean): boolean {
  if (hasPiiOrDialingPrefixBefore(text, offset)) return false
  if (!isRange) {
    return isValidCalendarDatePart(match)
  }
  const rangeParts = match.split(/\s*[-–]\s*/)
  if (rangeParts.length !== 2) return false
  return isValidCalendarDatePart(rangeParts[0]) && isValidCalendarDatePart(rangeParts[1])
}

/**
 * Returns `true` when a thousands-grouped digit sequence (e.g. `1.000.000.000`)
 * is safe to exempt from phone-number heuristics — i.e., it is NOT preceded by
 * a PII label or a dialing/leading-zero prefix (`+84`, `(+84)`, `+84 28`, `84`,
 * `091`, …) and its digits do not look like an internationalized Vietnamese
 * phone number.
 */
export function isExemptGroupedVndToken(text: string, match: string, offset: number): boolean {
  const digits = match.replace(/\D/g, "")
  if (isLikelyVnIntlPhoneDigits(digits)) return false
  if (hasPiiOrDialingPrefixBefore(text, offset)) return false
  return true
}

/**
 * Strips non-PII valid calendar date ranges and safe thousands-grouped VND
 * amounts from a string (shared with `csr-funnel.ts`) so phone detectors do not
 * falsely drop titles containing billion-VND amounts or dotted date ranges
 * while still catching `+84 912.345.678`, `(+84) 912.345.678`, `84.912.345.678`,
 * `+84 28 38.234.567`, `+84 (28) 38.234.567`, and `0912 34.56.78`.
 */
export function stripExemptDateRangesAndGroupedVnd(text: string): string {
  const withoutRanges = text.replace(
    new RegExp(EXEC_DATE_RANGE_RE.source, EXEC_DATE_RANGE_RE.flags),
    (match, ...args) => {
      const offset = args[args.length - 2] as number
      return isExemptDateOrRangeToken(text, match, offset, true) ? " " : match
    }
  )
  return withoutRanges.replace(new RegExp(EXEC_GROUPED_VND_RE.source, EXEC_GROUPED_VND_RE.flags), (match, ...args) => {
    const offset = args[args.length - 2] as number
    return isExemptGroupedVndToken(withoutRanges, match, offset) ? " " : match
  })
}

/**
 * Temporarily shelters non-PII valid calendar date ranges, dates, and
 * thousands-grouped VND amounts (when not preceded by a PII label or dialing
 * prefix and not matching `isLikelyVnIntlPhoneDigits`) behind alpha-only tokens
 * so phone scrubbers never corrupt values like `1.000.000.000 đồng` or
 * `01.06.2026 - 30.06.2026` while still catching `0912 34.56.78`.
 */
function shelterSafeExecutiveTokens(text: string): { text: string; restore: (value: string) => string } {
  let prefix = "EXCSAFETOK"
  while (text.includes(prefix)) {
    prefix += "X"
  }
  const tokens: { placeholder: string; original: string }[] = []
  let sheltered = text

  const shelterPattern = (pattern: RegExp, kind: "date-range" | "date" | "vnd") => {
    const re = new RegExp(pattern.source, pattern.flags)
    sheltered = sheltered.replace(re, (match, ...args) => {
      const offset = args[args.length - 2] as number
      if (kind === "date-range" && !isExemptDateOrRangeToken(sheltered, match, offset, true)) {
        return match
      }
      if (kind === "date" && !isExemptDateOrRangeToken(sheltered, match, offset, false)) {
        return match
      }
      if (kind === "vnd" && !isExemptGroupedVndToken(sheltered, match, offset)) {
        return match
      }
      const placeholder = `${prefix}${encodeAlphaIndex(tokens.length)}END`
      tokens.push({ placeholder, original: match })
      return placeholder
    })
  }

  shelterPattern(EXEC_DATE_RANGE_RE, "date-range")
  shelterPattern(EXEC_SINGLE_DATE_RE, "date")
  shelterPattern(EXEC_GROUPED_VND_RE, "vnd")

  if (tokens.length === 0) {
    return { text, restore: (value) => value }
  }

  return {
    text: sheltered,
    restore: (value) => {
      let restored = value
      for (const token of tokens) {
        restored = restored.replace(token.placeholder, token.original)
      }
      return restored
    },
  }
}

function scrubCsrExecutiveText(raw: string | undefined, maxLength = 120): string {
  if (typeof raw !== "string") return ""
  const preNormalized = raw
    .slice(0, 1000)
    .replace(INVISIBLE_CHARS_RE, "")
    .replace(EXEC_ZERO_WIDTH_RE, "")
    .replace(EXEC_CONTROL_BIDI_RE, " ")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
  if (!preNormalized) return ""

  const sheltered = shelterSafeExecutiveTokens(preNormalized)
  const firstPass = stripExecutivePhones(sheltered.text)
  // Disable premature truncation while alpha placeholders are present; truncate
  // strictly AFTER restoring sheltered tokens so placeholders can never leak.
  // Input is already bounded above; sheltered placeholders make the text longer,
  // so a second input cap here could cut a placeholder in half and leak it.
  const sharedScrubbed = scrubCampaignTitleForShare(firstPass.text, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY)
    .replace(/[<>]/g, "")
    .trim()
  if (!sharedScrubbed) return ""

  const secondPass = stripExecutivePhones(sharedScrubbed)
  const restored = sheltered.restore(secondPass.text)
  const scrubbed =
    firstPass.redacted || secondPass.redacted
      ? cleanupRedactedArtifacts(restored)
      : restored.replace(/\s+/g, " ").trim()
  if (!scrubbed) return ""

  const chars = Array.from(scrubbed)
  const bounded =
    chars.length > maxLength
      ? `${chars
          .slice(0, Math.max(1, maxLength - 1))
          .join("")
          .trimEnd()}…`
      : scrubbed
  return detectTextPiiKinds(bounded).length === 0 ? bounded : ""
}

function sanitizeSafeExecutiveOrigin(origin: string | null | undefined): string {
  const candidate = sanitizeDonorShareOrigin(origin)
  if (
    EXEC_ORIGIN_LONG_DIGITS_RE.test(candidate) ||
    detectTextPiiKinds(candidate).length > 0 ||
    containsGvCode(candidate)
  ) {
    return CANONICAL_CSR_ORIGIN
  }
  return candidate
}

function buildCsrExecutiveScenarioUrl(
  origin: string | null | undefined,
  sectorId: CsrSectorPresetId,
  math: CsrProposalMath,
  durationDays: number,
  customTitle?: string
): { url: string; hasCompleteAmounts: boolean } {
  const safeOrigin = sanitizeSafeExecutiveOrigin(origin)
  const hasPositiveCap = math.maxSponsorMatchVnd > BigInt(0) && math.maxSponsorMatchVnd <= MAX_EXECUTIVE_SCENARIO_VND
  const hasPositiveGoal = math.communityTargetVnd > BigInt(0) && math.communityTargetVnd <= MAX_EXECUTIVE_SCENARIO_VND

  const params = new URLSearchParams()
  params.set("sector", sectorId)
  // Dot-grouped VND amounts round-trip losslessly through `parseCsrFunnelSearchParams`
  // (`parseVndBigInt`) while remaining exempt from `detectTextPiiKinds` 9–16 digit
  // bank-account heuristics.
  if (hasPositiveCap) {
    params.set("cap", formatBigIntCount(math.maxSponsorMatchVnd))
  }
  if (hasPositiveGoal) {
    params.set("goal", formatBigIntCount(math.communityTargetVnd))
  }
  if (ALLOWED_SCENARIO_RATIOS.has(math.ratioLabel)) {
    params.set("ratio", math.ratioLabel)
  }
  if (
    customTitle &&
    !customTitle.includes("@") &&
    !EXEC_LONG_DIGITS_RE.test(customTitle) &&
    detectTextPiiKinds(customTitle).length === 0
  ) {
    params.set("title", customTitle)
  }
  params.set("days", String(durationDays))

  const candidateUrl = `${safeOrigin}/de-xuat-csr?${params.toString()}`
  if (detectTextPiiKinds(candidateUrl).length > 0) {
    params.delete("title")
    return {
      url: `${safeOrigin}/de-xuat-csr?${params.toString()}`,
      hasCompleteAmounts: hasPositiveCap && hasPositiveGoal,
    }
  }
  return {
    url: candidateUrl,
    hasCompleteAmounts: hasPositiveCap && hasPositiveGoal,
  }
}

function assembleCsrExecutivePitchLines(params: {
  sponsorCompany: string
  campaignTitle: string
  durationDays: number
  math: CsrProposalMath
  scenarioUrl: string
  hasCompleteAmounts: boolean
}): string {
  const { sponsorCompany, campaignTitle, durationDays, math, scenarioUrl, hasCompleteAmounts } = params

  const line1 = sponsorCompany
    ? `Gửi Sếp / Ban CSR ${sponsorCompany}: Đề xuất tài trợ đối ứng ${math.ratioLabel} cho chiến dịch "${campaignTitle}" (${durationDays} ngày).`
    : `Gửi Sếp / Ban CSR: Đề xuất tài trợ đối ứng ${math.ratioLabel} cho chiến dịch "${campaignTitle}" (${durationDays} ngày).`

  const line2 =
    math.actualMatchedVnd === math.maxSponsorMatchVnd
      ? `Ngân sách đối ứng (${math.ratioLabel}): trần tối đa ${formatBigIntVnd(math.maxSponsorMatchVnd)} + cộng đồng ${formatBigIntVnd(math.communityTargetVnd)} → tổng tác động ${formatBigIntVnd(math.totalProjectedImpactVnd)} (${math.effectiveMultiplierLabel}).`
      : `Ngân sách đối ứng (${math.ratioLabel}): đối ứng dự kiến ${formatBigIntVnd(math.actualMatchedVnd)} (trần tối đa ${formatBigIntVnd(math.maxSponsorMatchVnd)}) + cộng đồng ${formatBigIntVnd(math.communityTargetVnd)} → tổng tác động ${formatBigIntVnd(math.totalProjectedImpactVnd)} (${math.effectiveMultiplierLabel}).`

  const line3 =
    "Minh bạch tài chính: 0% phí nền tảng, Give.vn không thu hộ hay giữ tiền; 100% chuyển thẳng tài khoản chiến dịch và đối soát khớp trên sao kê ngân hàng công khai."

  const line4 = `Chứng nhận & hồ sơ CSR: Có chứng nhận đồng hành doanh nghiệp cùng bộ sao kê CSV/PDF và chứng từ giải ngân để bộ phận kế toán rà soát hồ sơ chi phí theo quy định hiện hành (xem chi tiết: ${CSR_CORPORATE_INFO_URL}).`

  const line5 = hasCompleteAmounts
    ? `Xem nhanh kịch bản số liệu (không kèm thông tin cá nhân): ${scenarioUrl}`
    : `Tùy chỉnh ngân sách trên công cụ đề xuất (không kèm thông tin cá nhân): ${scenarioUrl}`

  const line6 = "Lưu ý: Tin nhắn tóm tắt tham khảo để trao đổi nội bộ, không phải hợp đồng cam kết pháp lý ràng buộc."

  return [line1, line2, line3, line4, line5, line6].join("\n")
}

/**
 * Input accepted by `buildCsrPublicAnnouncementPost`. Shares the strict
 * zero-PII surface of `CsrExecutivePitchInput` and intentionally omits
 * contact person, email, phone, and organizer/beneficiary free-text fields so
 * public LinkedIn / Facebook Fanpage announcements remain Decree 13 zero-PII.
 */
export type CsrPublicAnnouncementInput = CsrExecutivePitchInput

interface ResolvedSanitizedCsrSummaryContext {
  readonly preset: CsrSectorPreset
  readonly math: CsrProposalMath
  readonly durationDays: number
  readonly cleanCompany: string
  readonly cleanTitle: string
  readonly scenarioLink: { readonly url: string; readonly hasCompleteAmounts: boolean }
}

function resolveSanitizedCsrSummaryContext(input: CsrExecutivePitchInput = {}): ResolvedSanitizedCsrSummaryContext {
  const preset = getCsrSectorPreset(input.sectorId)
  const ratioId = input.ratioId ?? preset.defaultRatioId
  const durationDays = clampDurationDays(input.durationDays, preset.defaultDurationDays)

  const math = computeCsrProposalMath({
    communityTargetVnd:
      input.communityTargetVnd !== undefined ? input.communityTargetVnd : preset.defaultCommunityTargetVnd,
    maxSponsorMatchVnd:
      input.maxSponsorMatchVnd !== undefined ? input.maxSponsorMatchVnd : preset.defaultMaxSponsorMatchVnd,
    ratioId,
    ratioNum: input.ratioNum,
    ratioDen: input.ratioDen,
    avgDonorGiftVnd: input.avgDonorGiftVnd !== undefined ? input.avgDonorGiftVnd : preset.defaultAvgDonorGiftVnd,
  })

  const cleanCompany = scrubCsrExecutiveText(input.sponsorCompanyName, 100)
  const cleanTitle = scrubCsrExecutiveText(input.campaignTitle, 120) || preset.defaultCampaignTitle
  const customTitleForUrl = cleanTitle !== preset.defaultCampaignTitle ? cleanTitle : undefined
  const scenarioLink = buildCsrExecutiveScenarioUrl(input.origin, preset.id, math, durationDays, customTitleForUrl)

  return { preset, math, durationDays, cleanCompany, cleanTitle, scenarioLink }
}

/**
 * Generates a crisp, 6-line plain-Vietnamese executive pitch for Zalo/Email
 * (`Give v105E`, DOS/Give#1439) summarizing the matching ratio, cap VND,
 * unlocked impact, 0% fee public ledger, corporate CSR certificate link
 * (`https://give.vn/doanh-nghiep`), and a zero-PII shareable scenario link.
 *
 * Strict invariants:
 * - Legal neutrality (`#1208` / `CitEligibilityNote`): never fabricates or
 *   implies `20%` CIT savings, `TT 96/2015`, or tax deductibility guarantees.
 * - Decree 13 zero-PII: defensively scrubs any accidental PII from user inputs,
 *   never includes contact fields, and verifies `detectTextPiiKinds(msg) === []`.
 * - Origin safety: strictly restricts scenario links to `https://give.vn` or
 *   `https://*.give.vn` (and rejects numeric PII-like subdomains).
 */
export function buildCsrExecutivePitchMessage(input: CsrExecutivePitchInput = {}): string {
  const { preset, math, durationDays, cleanCompany, cleanTitle, scenarioLink } =
    resolveSanitizedCsrSummaryContext(input)

  const message = assembleCsrExecutivePitchLines({
    sponsorCompany: cleanCompany,
    campaignTitle: cleanTitle,
    durationDays,
    math,
    scenarioUrl: scenarioLink.url,
    hasCompleteAmounts: scenarioLink.hasCompleteAmounts,
  })

  if (detectTextPiiKinds(message).length > 0) {
    const safeFallbackLink = buildCsrExecutiveScenarioUrl(CANONICAL_CSR_ORIGIN, preset.id, math, durationDays)
    return assembleCsrExecutivePitchLines({
      sponsorCompany: "",
      campaignTitle: preset.defaultCampaignTitle,
      durationDays,
      math,
      scenarioUrl: safeFallbackLink.url,
      hasCompleteAmounts: safeFallbackLink.hasCompleteAmounts,
    })
  }

  return message
}

function assembleCsrPublicAnnouncementPost(params: {
  sponsorCompany: string
  campaignTitle: string
  sectorLabel: string
  durationDays: number
  math: CsrProposalMath
  scenarioUrl: string
  hasCompleteAmounts: boolean
}): string {
  const { sponsorCompany, campaignTitle, sectorLabel, durationDays, math, scenarioUrl, hasCompleteAmounts } = params
  const hasPositiveBudget = math.maxSponsorMatchVnd > BigInt(0) && math.communityTargetVnd > BigInt(0)

  const headline = hasPositiveBudget
    ? sponsorCompany
      ? `${sponsorCompany} chính thức đồng hành tài trợ đối ứng ${math.ratioLabel} cùng chiến dịch "${campaignTitle}"!`
      : `Chính thức phát động chương trình đồng hành tài trợ đối ứng ${math.ratioLabel} cùng chiến dịch "${campaignTitle}"!`
    : sponsorCompany
      ? `${sponsorCompany} chuẩn bị khởi động chương trình tài trợ đối ứng ${math.ratioLabel} cùng chiến dịch "${campaignTitle}".`
      : `Dự kiến khởi động chương trình đồng hành tài trợ đối ứng ${math.ratioLabel} cùng chiến dịch "${campaignTitle}".`

  const intro = `Trong ${durationDays} ngày tới (lĩnh vực ${sectorLabel}), mỗi đóng góp từ tập thể nhân viên, khách hàng và cộng đồng sẽ cùng chúng tôi nhân rộng giá trị thiết thực tới người thụ hưởng.`

  const matchSummaryLine = !hasPositiveBudget
    ? `- Khung đối ứng ${math.ratioLabel}: đang cập nhật mục tiêu cộng đồng và trần cam kết đối ứng VNĐ trước khi công bố.`
    : math.actualMatchedVnd === math.maxSponsorMatchVnd
      ? `- Khung đối ứng ${math.ratioLabel}: trần cam kết tối đa ${formatBigIntVnd(math.maxSponsorMatchVnd)} + mục tiêu cộng đồng ${formatBigIntVnd(math.communityTargetVnd)} → mở khóa tổng tác động ${formatBigIntVnd(math.totalProjectedImpactVnd)} (${math.effectiveMultiplierLabel}).`
      : `- Khung đối ứng ${math.ratioLabel}: đối ứng dự kiến ${formatBigIntVnd(math.actualMatchedVnd)} (trần cam kết tối đa ${formatBigIntVnd(math.maxSponsorMatchVnd)}) + mục tiêu cộng đồng ${formatBigIntVnd(math.communityTargetVnd)} → mở khóa tổng tác động ${formatBigIntVnd(math.totalProjectedImpactVnd)} (${math.effectiveMultiplierLabel}).`

  const donorImpactLine =
    hasPositiveBudget && math.singleDonorExample.sponsorMatchVnd > BigInt(0)
      ? `- Cộng hưởng từng lượt ủng hộ: mỗi ${formatBigIntVnd(math.singleDonorExample.donationVnd)} từ cộng đồng kích hoạt thêm ${formatBigIntVnd(math.singleDonorExample.sponsorMatchVnd)} đối ứng = ${formatBigIntVnd(math.singleDonorExample.totalImpactVnd)} gửi trọn tới chiến dịch.`
      : null

  const transparencyLine =
    "- Minh bạch 0% phí nền tảng: Give.vn không thu hộ và không giữ tiền trung gian. 100% tiền ủng hộ và khoản đối ứng doanh nghiệp được chuyển thẳng vào tài khoản ngân hàng riêng của chiến dịch và đối soát khớp trên sao kê ngân hàng công khai."

  const scenarioLine = hasCompleteAmounts
    ? `Xem kịch bản đối ứng minh bạch (không kèm dữ liệu cá nhân): ${scenarioUrl}`
    : `Xem và tùy chỉnh kịch bản đối ứng (không kèm dữ liệu cá nhân): ${scenarioUrl}`

  const corporateLine = `Tìm hiểu chương trình doanh nghiệp đồng hành CSR tại: ${CSR_CORPORATE_INFO_URL}`

  const disclaimerLine =
    "Lưu ý: Mẫu công bố tham khảo (chỉ đăng sau khi doanh nghiệp và đơn vị tổ chức đã xác nhận tài trợ bằng văn bản; không phải hợp đồng cam kết pháp lý ràng buộc)."

  const hashtags = "#CSR #ThienNguyenMinhBach #DoiUngCSR #GiveVN"

  return [
    headline,
    "",
    intro,
    "",
    matchSummaryLine,
    ...(donorImpactLine ? [donorImpactLine] : []),
    transparencyLine,
    "",
    scenarioLine,
    corporateLine,
    "",
    disclaimerLine,
    hashtags,
  ].join("\n")
}

/**
 * Generates a crisp, warm, professional Vietnamese public announcement post
 * ready for a company LinkedIn page or Facebook Fanpage (`Give v107D`,
 * DOS/Give#1460) when launching a Corporate CSR matching campaign.
 *
 * Strict invariants:
 * - Legal neutrality (`#1208` / `CitEligibilityNote`): never fabricates or
 *   implies `20%` CIT savings, `TT 96/2015`, or tax/TNDN deductibility claims.
 * - Decree 13 zero-PII: reuses `scrubCsrExecutiveText` +
 *   `sanitizeSafeExecutiveOrigin`, ignores any runtime contact fields, and
 *   enforces `detectTextPiiKinds(post) === []` fail-closed.
 * - Plain language: zero internal vendor or implementation jargon.
 */
export function buildCsrPublicAnnouncementPost(input: CsrPublicAnnouncementInput = {}): string {
  const { preset, math, durationDays, cleanCompany, cleanTitle, scenarioLink } =
    resolveSanitizedCsrSummaryContext(input)

  const post = assembleCsrPublicAnnouncementPost({
    sponsorCompany: cleanCompany,
    campaignTitle: cleanTitle,
    sectorLabel: preset.label,
    durationDays,
    math,
    scenarioUrl: scenarioLink.url,
    hasCompleteAmounts: scenarioLink.hasCompleteAmounts,
  })

  if (detectTextPiiKinds(post).length > 0) {
    const safeFallbackLink = buildCsrExecutiveScenarioUrl(CANONICAL_CSR_ORIGIN, preset.id, math, durationDays)
    return assembleCsrPublicAnnouncementPost({
      sponsorCompany: "",
      campaignTitle: preset.defaultCampaignTitle,
      sectorLabel: preset.label,
      durationDays,
      math,
      scenarioUrl: safeFallbackLink.url,
      hasCompleteAmounts: safeFallbackLink.hasCompleteAmounts,
    })
  }

  return post
}
