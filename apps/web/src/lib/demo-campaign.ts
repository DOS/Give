import { formatVnd } from "./format"
import { formatSponsorMatchRatio, type PublicCampaignSponsorMatch } from "./sponsor-matching"

/**
 * 100% pure in-memory illustrative datasets for the Give.vn sample showcase
 * (`/`, `/chien-dich` 0-DB fallback, and `/trai-nghiem/[slug]`, DOS/Give#520, #536 & #984).
 *
 * Strict safety & honesty invariants:
 * - ZERO database queries and ZERO imports from `@/lib/supabase` or `@/server/*`.
 * - ZERO real bank names, ZERO real bank BINs, ZERO real account numbers, and
 *   ZERO scannable EMVCo/VietQR payment payloads.
 * - Every VND figure is an exact integer that reconciles across campaign totals,
 *   statement rows, milestone disbursements, and the Decree 93/2021 dossier.
 */

export const DEMO_BANK_ACCOUNT = {
  bankName: "Ngân hàng Minh họa (Demo Bank)",
  accountNumber: "DEMO-93-GIVE-2026",
  accountHolder: "CHIẾN DỊCH MẪU — KHÔNG CHUYỂN TIỀN",
  sampleTransferMemo: "GV-DEMO-204",
  qrStampText: "MÃ MINH HỌA — KHÔNG CHUYỂN TIỀN",
} as const

export const DEMO_DISCLAIMER_TITLE = "Trang trải nghiệm minh họa — Không chuyển tiền"

export const DEMO_DISCLAIMER_BODY =
  "Toàn bộ số liệu, giao dịch sao kê, chứng từ giải ngân, hồ sơ Nghị định 93 và mã QR trên trang này là dữ liệu minh họa nhằm giúp bạn trải nghiệm cơ chế minh bạch của Give.vn trong 60 giây. Vui lòng không chuyển tiền vào bất kỳ thông tin tài khoản nào hiển thị tại đây."

export const DEMO_SAMPLE_BADGE = "Dữ liệu mẫu minh họa"

export const DEMO_SAMPLE_SAFE_NOTICE = "Dữ liệu mẫu minh họa — Không nhận chuyển khoản thật"

export const DEMO_ZERO_CUSTODY_NOTE =
  "Give.vn không thu hộ và không giữ tiền. Trong chiến dịch thật, cả tiền quyên góp cộng đồng và khoản tài trợ đối ứng doanh nghiệp đều đi thẳng vào tài khoản ngân hàng riêng của chiến dịch; cam kết đối ứng chỉ cộng vào sổ cái khi đã đối soát sao kê thực nhận."

export type DemoCampaignType = "give" | "back"

export type DemoProjectSlug =
  | "nuoc-sach-ban-may"
  | "bua-com-vung-cao"
  | "nhip-cau-dan-sinh"
  | "anh-sang-hoc-duong"
  | "ky-su-dai-viet"
  | "lang-gom-cham"

export type DemoStatementCategory = "community_in" | "sponsor_match" | "disbursement"

export type DemoReconciliationStatus = "reconciled" | "needs_review"

export type DemoStatementFilter = "all" | "community_in" | "sponsor_match" | "disbursement" | "needs_review"

export interface DemoStatementRow {
  id: string
  /** Display reference code (`GV-DEMO-001` .. `GV-DEMO-699`). */
  refCode: string
  bookedAt: string
  direction: "in" | "out"
  category: DemoStatementCategory
  reconciliationStatus: DemoReconciliationStatus
  /** Exact integer VND amount (always positive; sign determined by `direction`). */
  amountVnd: number
  counterpartyLabel: string
  /** Bank statement description shown publicly (illustrative only). */
  memo: string
  /** Linked milestone ID for disbursement rows, or `null`. */
  milestoneId: string | null
  /** Public voucher code for disbursement rows, or `null`. */
  voucherCode: string | null
  /** Short Vietnamese audit note explaining match or review state. */
  auditNote: string
  /** True only for client-side simulated rows generated during `/trai-nghiem` walkthrough. */
  isSimulated?: boolean
}

export interface DemoDisbursementProof {
  id: string
  voucherCode: string
  issuedAt: string
  vendorName: string
  summary: string
  amountVnd: number
  evidenceLabel: string
  documentCount: number
  statementRefCode: string
}

export interface DemoDisbursementMilestone {
  id: string
  order: number
  title: string
  statusLabel: string
  budgetVnd: number
  disbursedVnd: number
  shareOfDisbursedPercent: number
  progressPercent: number
  summary: string
  proof: DemoDisbursementProof
}

export interface DemoRewardTier {
  id: string
  title: string
  amountVnd: number
  description: string
  backersCount: number
  deliveryLabel: string
  limitedSlots: number | null
}

export interface DemoCampaignOverview {
  slug: DemoProjectSlug
  type: DemoCampaignType
  categoryLabel: string
  title: string
  shortTitle: string
  summary: string
  badgeHighlight: string
  daysRemainingLabel: string
  hasSponsorMatch: boolean
  hasDecree93Dossier: boolean
  organizerName: string
  organizerKindLabel: string
  locationLabel: string
  periodLabel: string
  lastStatementAt: string
  goalVnd: number
  /** Community donations or pledges received directly into the campaign account (matched + needs_review). */
  communityRaisedVnd: number
  /** Community donations/pledges auto-matched via GV-DEMO reference codes. */
  communityMatchedVnd: number
  /** Community transfer received without a valid reference code, publicly flagged for review. */
  communityUnmatchedVnd: number
  /** Corporate 1:1 sponsor match already transferred & verified on the bank statement. */
  sponsorMatchedVnd: number
  /** Total actual money received in the bank account (`communityRaisedVnd + sponsorMatchedVnd`). */
  totalResourcesVnd: number
  /** Total verified outgoing disbursements across milestones. */
  disbursedVnd: number
  /** Transparent remaining balance (`totalResourcesVnd - disbursedVnd`). */
  remainingVnd: number
  /** Public donor/backer count represented in the demo scenario. */
  supportersCount: number
  /** Outbound unexplained count (always 0 in this demo: 100% of disbursements have proofs). */
  unexplainedOutCount: number
  /** Inbound transactions missing a reference code and publicly flagged for review. */
  needsReviewCount: number
  /** Total illustrative invoice/receipt proof documents attached to disbursements. */
  evidenceDocumentCount: number
}

export interface DemoDecree93Dossier {
  decreeReference: string
  dossierCode: string
  generatedAt: string
  campaignScope: string
  receivingAccountNote: string
  sponsorSectionTitle: string
  sponsorSectionSummary: string
  remainingBalancePlan: string
  legalDisclaimer: string
}

export interface DemoBankAccountInfo {
  bankName: typeof DEMO_BANK_ACCOUNT.bankName
  accountNumber: typeof DEMO_BANK_ACCOUNT.accountNumber
  accountHolder: typeof DEMO_BANK_ACCOUNT.accountHolder
  sampleTransferMemo: string
  qrStampText: typeof DEMO_BANK_ACCOUNT.qrStampText
}

export interface DemoStoryHighlight {
  label: string
  value: string
}

export interface DemoStorySection {
  id: string
  tocLabel: string
  heading: string
  paragraphs: readonly string[]
  highlights?: readonly DemoStoryHighlight[]
  quote?: {
    text: string
    attribution: string
  }
}

export interface DemoCampaignUpdate {
  id: string
  number: number
  publishedAt: string
  authorName: string
  authorRole: string
  title: string
  caption: string
  excerpt: string
  body: readonly string[]
  audience?: "public" | "supporters_only"
}

export interface DemoFaqItem {
  id: string
  question: string
  answer: string
}

export interface DemoCommentReply {
  authorName: string
  authorRole: string
  postedAt: string
  body: string
}

export interface DemoComment {
  id: string
  authorName: string
  badgeLabel?: string
  amountVnd?: number | null
  postedAt: string
  body: string
  reply?: DemoCommentReply
}

export interface DemoDonorSummary {
  id: string
  refCode: string
  name: string
  amountVnd: number
  bookedAt: string
  category: "community_in" | "sponsor_match"
  reconciliationStatus: DemoReconciliationStatus
  memo: string
  isSimulated?: boolean
}

export interface DemoCampaignDataset {
  overview: DemoCampaignOverview
  bankAccount: DemoBankAccountInfo
  /** Fulfilled round(s) and/or active illustrative round for the 1:1 simulator. */
  sponsorMatches: readonly PublicCampaignSponsorMatch[]
  /** Interactive 1:1 simulator round (active, commitment NOT double-counted in ledger totals). */
  simulatorMatch: PublicCampaignSponsorMatch | null
  /** Verified Round 1 corporate match (reconciled on statement), or `null` when none. */
  fulfilledSponsorMatch: PublicCampaignSponsorMatch | null
  /** Creative project reward tiers (`back` projects only; empty array for `give`). */
  rewardTiers: readonly DemoRewardTier[]
  statementRows: readonly DemoStatementRow[]
  milestones: readonly DemoDisbursementMilestone[]
  dossier: DemoDecree93Dossier
  /** Long-form project story sections paired with desktop Sticky TOC navigation. */
  storySections: readonly DemoStorySection[]
  /** Timestamped organizer updates with expandable full prose and modal view. */
  updates: readonly DemoCampaignUpdate[]
  /** Project-specific Vietnamese FAQs rendered inside Radix Accordion. */
  faqs: readonly DemoFaqItem[]
  /** Illustrative community comments/wishes with optional organizer replies. */
  comments: readonly DemoComment[]
}

/* -------------------------------------------------------------------------- */
/* Project 1: Nước sạch Vùng cao Bản Mây (give, CSR 1:1 + Nghị định 93)       */
/* -------------------------------------------------------------------------- */

const BAN_MAY_FULFILLED_MATCH: PublicCampaignSponsorMatch = {
  id: "demo-match-round-1",
  campaign_id: "demo-campaign-ban-may",
  sponsor_name: "Công ty CP Năng lượng Xanh Minh Họa (Demo CSR)",
  sponsor_tagline: "Đối tác thí điểm CSR 1:1 — Tài trợ công trình nước sạch cộng đồng (dữ liệu mẫu)",
  sponsor_website_url: null,
  sponsor_logo_url: null,
  ratio_num: 1,
  ratio_den: 1,
  match_cap_vnd: 120_000_000,
  starts_at: "2026-10-01T01:00:00Z",
  ends_at: "2026-10-20T16:59:59Z",
  status: "fulfilled",
  eligible_community_vnd: 120_000_000,
  matched_commitment_vnd: 120_000_000,
  remaining_cap_vnd: 0,
  verified_amount_vnd: 120_000_000,
  eligible_at_fulfillment_vnd: 120_000_000,
  fulfilled_at: "2026-10-22T03:15:00Z",
  settlement_booked_at: "2026-10-22T03:10:00Z",
}

const BAN_MAY_SIMULATOR_MATCH: PublicCampaignSponsorMatch = {
  id: "demo-match-round-2",
  campaign_id: "demo-campaign-ban-may",
  sponsor_name: "Công ty CP Năng lượng Xanh Minh Họa (Demo CSR)",
  sponsor_tagline: "Đợt 2 mô phỏng mở rộng tuyến ống nhánh — thử nhập số tiền để xem cơ chế nhân đôi 1:1",
  sponsor_website_url: null,
  sponsor_logo_url: null,
  ratio_num: 1,
  ratio_den: 1,
  match_cap_vnd: 50_000_000,
  starts_at: "2026-11-01T01:00:00Z",
  ends_at: "2026-12-31T16:59:59Z",
  status: "active",
  eligible_community_vnd: 20_000_000,
  matched_commitment_vnd: 20_000_000,
  remaining_cap_vnd: 30_000_000,
  verified_amount_vnd: null,
  eligible_at_fulfillment_vnd: null,
  fulfilled_at: null,
  settlement_booked_at: null,
}

const BAN_MAY_STATEMENT_ROWS: readonly DemoStatementRow[] = [
  {
    id: "demo-tx-12",
    refCode: "GV-DEMO-012",
    bookedAt: "2026-11-18T08:42:00Z",
    direction: "in",
    category: "community_in",
    reconciliationStatus: "needs_review",
    amountVnd: 5_000_000,
    counterpartyLabel: "Người ủng hộ (quên ghi mã GV-DEMO)",
    memo: "UNG HO NUOC SACH BAN MAY",
    milestoneId: null,
    voucherCode: null,
    auditNote:
      "Nội dung chuyển khoản thiếu mã GV-DEMO. Hệ thống vẫn công khai đủ 5.000.000 ₫ trên sao kê và gắn nhãn Cần đối soát để người tổ chức xác nhận.",
  },
  {
    id: "demo-tx-11",
    refCode: "GV-DEMO-011",
    bookedAt: "2026-11-15T07:20:00Z",
    direction: "out",
    category: "disbursement",
    reconciliationStatus: "reconciled",
    amountVnd: 40_000_000,
    counterpartyLabel: "Trung tâm Kiểm nghiệm & Lắp đặt Nước sạch Mẫu",
    memo: "GV-DEMO-011 CHI NGHIEM THU VA BAN GIAO VAN HANH MOC 3",
    milestoneId: "ms-3",
    voucherCode: "CT-DEMO-03",
    auditNote: "Đã gắn mốc 3 kèm biên bản nghiệm thu và phiếu kết quả xét nghiệm mẫu nước (minh họa).",
  },
  {
    id: "demo-tx-10",
    refCode: "GV-DEMO-010",
    bookedAt: "2026-11-06T03:50:00Z",
    direction: "out",
    category: "disbursement",
    reconciliationStatus: "reconciled",
    amountVnd: 95_000_000,
    counterpartyLabel: "Đội Thi công Công trình Dân dụng Vùng cao (Mẫu)",
    memo: "GV-DEMO-010 CHI THI CONG BE LOC 20M3 VA HE THONG VAN MOC 2",
    milestoneId: "ms-2",
    voucherCode: "CT-DEMO-02",
    auditNote: "Đã gắn mốc 2 kèm hóa đơn VAT vật liệu xây dựng và bảng quyết toán nhân công (minh họa).",
  },
  {
    id: "demo-tx-09",
    refCode: "GV-DEMO-009",
    bookedAt: "2026-10-28T02:15:00Z",
    direction: "out",
    category: "disbursement",
    reconciliationStatus: "reconciled",
    amountVnd: 75_000_000,
    counterpartyLabel: "Công ty Vật tư Cấp nước Miền Bắc (Minh họa)",
    memo: "GV-DEMO-009 CHI KHAO SAT VA VAT TU ONG DAN HDPE MOC 1",
    milestoneId: "ms-1",
    voucherCode: "CT-DEMO-01",
    auditNote: "Đã gắn mốc 1 kèm hóa đơn ống HDPE 1.800m và phiếu giao nhận tại Bản Mây (minh họa).",
  },
  {
    id: "demo-tx-08",
    refCode: "GV-DEMO-008",
    bookedAt: "2026-10-22T03:10:00Z",
    direction: "in",
    category: "sponsor_match",
    reconciliationStatus: "reconciled",
    amountVnd: 120_000_000,
    counterpartyLabel: "Công ty CP Năng lượng Xanh Minh Họa (Demo CSR)",
    memo: "GV-DEMO-008 TAI TRO DOI UNG 1:1 NUOC SACH BAN MAY",
    milestoneId: null,
    voucherCode: null,
    auditNote:
      "Bút toán doanh nghiệp chuyển thẳng vào tài khoản chiến dịch, khớp 100% hạn mức đối ứng 1:1 đợt 1 (tách bạch với tiền cộng đồng).",
  },
  {
    id: "demo-tx-07",
    refCode: "GV-DEMO-007",
    bookedAt: "2026-10-19T11:30:00Z",
    direction: "in",
    category: "community_in",
    reconciliationStatus: "reconciled",
    amountVnd: 12_000_000,
    counterpartyLabel: "Đỗ Khánh Linh (Minh họa)",
    memo: "GV-DEMO-007 DO KHANH LINH UNG HO BAN MAY",
    milestoneId: null,
    voucherCode: null,
    auditNote: "Khớp tự động qua mã ủng hộ GV-DEMO-007.",
  },
  {
    id: "demo-tx-06",
    refCode: "GV-DEMO-006",
    bookedAt: "2026-10-16T06:05:00Z",
    direction: "in",
    category: "community_in",
    reconciliationStatus: "reconciled",
    amountVnd: 15_000_000,
    counterpartyLabel: "Phạm Quốc Bảo (Minh họa)",
    memo: "GV-DEMO-006 PHAM QUOC BAO UNG HO NUOC SACH",
    milestoneId: null,
    voucherCode: null,
    auditNote: "Khớp tự động qua mã ủng hộ GV-DEMO-006.",
  },
  {
    id: "demo-tx-05",
    refCode: "GV-DEMO-005",
    bookedAt: "2026-10-14T09:40:00Z",
    direction: "in",
    category: "community_in",
    reconciliationStatus: "reconciled",
    amountVnd: 18_000_000,
    counterpartyLabel: "Lê Thị Thu Hà (Minh họa)",
    memo: "GV-DEMO-005 LE THI THU HA CHUC DU AN THANH CONG",
    milestoneId: null,
    voucherCode: null,
    auditNote: "Khớp tự động qua mã ủng hộ GV-DEMO-005.",
  },
  {
    id: "demo-tx-04",
    refCode: "GV-DEMO-004",
    bookedAt: "2026-10-11T14:18:00Z",
    direction: "in",
    category: "community_in",
    reconciliationStatus: "reconciled",
    amountVnd: 20_000_000,
    counterpartyLabel: "Người ủng hộ ẩn danh (Minh họa)",
    memo: "GV-DEMO-004 UNG HO AN DANH NUOC SACH",
    milestoneId: null,
    voucherCode: null,
    auditNote: "Khớp tự động qua mã ủng hộ GV-DEMO-004 (ẩn tên theo yêu cầu người ủng hộ).",
  },
  {
    id: "demo-tx-03",
    refCode: "GV-DEMO-003",
    bookedAt: "2026-10-08T04:55:00Z",
    direction: "in",
    category: "community_in",
    reconciliationStatus: "reconciled",
    amountVnd: 25_000_000,
    counterpartyLabel: "Trần Hoàng Nam (Minh họa)",
    memo: "GV-DEMO-003 TRAN HOANG NAM UNG HO BAN MAY",
    milestoneId: null,
    voucherCode: null,
    auditNote: "Khớp tự động qua mã ủng hộ GV-DEMO-003.",
  },
  {
    id: "demo-tx-02",
    refCode: "GV-DEMO-002",
    bookedAt: "2026-10-05T08:12:00Z",
    direction: "in",
    category: "community_in",
    reconciliationStatus: "reconciled",
    amountVnd: 35_000_000,
    counterpartyLabel: "Nguyễn Minh Anh (Minh họa)",
    memo: "GV-DEMO-002 NGUYEN MINH ANH UNG HO NUOC SACH",
    milestoneId: null,
    voucherCode: null,
    auditNote: "Khớp tự động qua mã ủng hộ GV-DEMO-002.",
  },
  {
    id: "demo-tx-01",
    refCode: "GV-DEMO-001",
    bookedAt: "2026-10-02T02:30:00Z",
    direction: "in",
    category: "community_in",
    reconciliationStatus: "reconciled",
    amountVnd: 50_000_000,
    counterpartyLabel: "Tập thể Nhân viên Khối Kỹ thuật (Nhóm mẫu)",
    memo: "GV-DEMO-001 TAP THE KY THUAT UNG HO BAN MAY",
    milestoneId: null,
    voucherCode: null,
    auditNote: "Khớp tự động qua mã ủng hộ GV-DEMO-001.",
  },
] as const

const BAN_MAY_MILESTONES: readonly DemoDisbursementMilestone[] = [
  {
    id: "ms-1",
    order: 1,
    title: "Mốc 1: Khảo sát địa chất & vật tư ống dẫn HDPE",
    statusLabel: "Đã giải ngân & có chứng từ",
    budgetVnd: 75_000_000,
    disbursedVnd: 75_000_000,
    shareOfDisbursedPercent: 36,
    progressPercent: 100,
    summary:
      "Khảo sát đầu nguồn suối Bản Mây, mua 1.800m ống dẫn HDPE chịu áp lực và phụ kiện nối ống vận chuyển lên xã.",
    proof: {
      id: "proof-1",
      voucherCode: "CT-DEMO-01",
      issuedAt: "2026-10-28T02:15:00Z",
      vendorName: "Công ty Vật tư Cấp nước Miền Bắc (Minh họa)",
      summary: "Hóa đơn VAT vật tư ống HDPE + biên bản bàn giao vật tư tại hiện trường (Chứng từ minh họa).",
      amountVnd: 75_000_000,
      evidenceLabel: "Chứng từ minh họa · 3 tài liệu (Hóa đơn VAT, Phiếu xuất kho, Ảnh bàn giao)",
      documentCount: 3,
      statementRefCode: "GV-DEMO-009",
    },
  },
  {
    id: "ms-2",
    order: 2,
    title: "Mốc 2: Thi công bể lọc nước sạch 20m³ & hệ thống van",
    statusLabel: "Đã giải ngân & có chứng từ",
    budgetVnd: 95_000_000,
    disbursedVnd: 95_000_000,
    shareOfDisbursedPercent: 45,
    progressPercent: 100,
    summary:
      "Xây dựng bể lắng – bể lọc cát thạch anh 20m³, lắp đặt cụm van khóa áp lực và mái che bảo vệ nguồn nước đầu mối.",
    proof: {
      id: "proof-2",
      voucherCode: "CT-DEMO-02",
      issuedAt: "2026-11-06T03:50:00Z",
      vendorName: "Đội Thi công Công trình Dân dụng Vùng cao (Mẫu)",
      summary: "Hóa đơn xi măng/cát/thép, bảng chấm công thợ và biên bản nghiệm thu phần thô (Chứng từ minh họa).",
      amountVnd: 95_000_000,
      evidenceLabel: "Chứng từ minh họa · 4 tài liệu (Hóa đơn vật liệu, Bảng công, Ảnh tiến độ, Biên bản)",
      documentCount: 4,
      statementRefCode: "GV-DEMO-010",
    },
  },
  {
    id: "ms-3",
    order: 3,
    title: "Mốc 3: Lắp đặt điểm cấp nước, kiểm nghiệm & bàn giao vận hành",
    statusLabel: "Đã giải ngân giai đoạn 1",
    budgetVnd: 130_000_000,
    disbursedVnd: 40_000_000,
    shareOfDisbursedPercent: 19,
    progressPercent: 31,
    summary:
      "Hoàn thành 6 vòi cấp nước công cộng đầu tiên và xét nghiệm đạt chuẩn QCVN; tồn quỹ 90.000.000 ₫ tiếp tục lắp nhánh vào 42 hộ dân và quỹ bảo trì 12 tháng.",
    proof: {
      id: "proof-3",
      voucherCode: "CT-DEMO-03",
      issuedAt: "2026-11-15T07:20:00Z",
      vendorName: "Trung tâm Kiểm nghiệm & Lắp đặt Nước sạch Mẫu",
      summary: "Phiếu kết quả xét nghiệm mẫu nước QCVN và biên bản bàn giao 6 điểm vòi (Chứng từ minh họa).",
      amountVnd: 40_000_000,
      evidenceLabel: "Chứng từ minh họa · 2 tài liệu (Phiếu kiểm nghiệm nước, Biên bản bàn giao)",
      documentCount: 2,
      statementRefCode: "GV-DEMO-011",
    },
  },
] as const

export const DEMO_CAMPAIGN: DemoCampaignDataset & {
  fulfilledSponsorMatch: PublicCampaignSponsorMatch
  simulatorMatch: PublicCampaignSponsorMatch
} = {
  overview: {
    slug: "nuoc-sach-ban-may",
    type: "give",
    categoryLabel: "Nước sạch & Hạ tầng",
    title: "Nước sạch Vùng cao Bản Mây (Dự án mẫu)",
    shortTitle: "Nước sạch Vùng cao Bản Mây (Dự án mẫu)",
    summary:
      "Xây dựng tuyến ống dẫn nước sạch đầu nguồn và bể lọc 20m³ cho 42 hộ dân vùng cao, đối ứng CSR 1:1 và công khai đầy đủ sao kê, hồ sơ Nghị định 93.",
    badgeHighlight: "CSR 1:1 đối ứng · Hồ sơ NĐ93",
    daysRemainingLabel: "Còn 12 ngày",
    hasSponsorMatch: true,
    hasDecree93Dossier: true,
    organizerName: "Quỹ Bản Mây",
    organizerKindLabel: "Tổ chức cộng đồng đã xác minh",
    locationLabel: "Xã Bản Mây, Lào Cai",
    periodLabel: "01/10/2026 – 30/11/2026",
    lastStatementAt: "2026-11-18T09:00:00Z",
    goalVnd: 300_000_000,
    communityRaisedVnd: 180_000_000,
    communityMatchedVnd: 175_000_000,
    communityUnmatchedVnd: 5_000_000,
    sponsorMatchedVnd: 120_000_000,
    totalResourcesVnd: 300_000_000,
    disbursedVnd: 210_000_000,
    remainingVnd: 90_000_000,
    supportersCount: 8,
    unexplainedOutCount: 0,
    needsReviewCount: 1,
    evidenceDocumentCount: 9,
  },
  bankAccount: DEMO_BANK_ACCOUNT,
  sponsorMatches: [BAN_MAY_SIMULATOR_MATCH, BAN_MAY_FULFILLED_MATCH],
  simulatorMatch: BAN_MAY_SIMULATOR_MATCH,
  fulfilledSponsorMatch: BAN_MAY_FULFILLED_MATCH,
  rewardTiers: [],
  statementRows: BAN_MAY_STATEMENT_ROWS,
  milestones: BAN_MAY_MILESTONES,
  dossier: {
    decreeReference: "Nghị định 93/2021/NĐ-CP",
    dossierCode: "HS-93-DEMO-2026-BM01",
    generatedAt: "2026-11-18T09:05:00Z",
    campaignScope:
      "Vận động, tiếp nhận và giải ngân xây dựng hệ thống dẫn nước đầu nguồn, bể lọc 20m³ và các điểm cấp nước sinh hoạt cho 42 hộ dân tại Bản Mây (kịch bản minh họa).",
    receivingAccountNote:
      "Tài khoản tiếp nhận riêng biệt cho một chiến dịch duy nhất (DEMO-93-GIVE-2026 tại Ngân hàng Minh họa), không trộn lẫn nguồn tiền cá nhân hay dự án khác.",
    sponsorSectionTitle: "Mục 2.1 — Công khai tài trợ đối ứng doanh nghiệp 1:1 (tách bạch)",
    sponsorSectionSummary:
      "Khoản tài trợ đối ứng 120.000.000 ₫ của Công ty CP Năng lượng Xanh Minh Họa (Demo CSR) đã được chuyển khoản trực tiếp vào tài khoản chiến dịch (mã GV-DEMO-008) và đối soát tách bạch với 180.000.000 ₫ cộng đồng quyên góp — không cộng trùng trên sổ cái.",
    remainingBalancePlan:
      "Số dư tồn quỹ 90.000.000 ₫ đang lưu nguyên trạng trên tài khoản tiếp nhận riêng của chiến dịch, dự kiến giải ngân đợt cuối cho đường ống nhánh vào hộ dân và quỹ bảo trì 12 tháng trước ngày 15/12/2026 (minh họa).",
    legalDisclaimer:
      "Đây là mẫu hồ sơ minh họa cấu trúc công khai theo tinh thần Nghị định 93/2021/NĐ-CP trên Give.vn. Give.vn không thu hộ, không giữ tiền và không thay thế kiểm toán độc lập hay xác nhận của cơ quan nhà nước có thẩm quyền.",
  },
  storySections: [
    {
      id: "boi-canh",
      tocLabel: "Bối cảnh Bản Mây",
      heading: "Vì sao 42 hộ dân Bản Mây cần hệ thống dẫn nước tự chảy mới?",
      paragraphs: [
        "Xã Bản Mây nằm trên sườn núi cao của Lào Cai, nơi 42 hộ dân và điểm trường mầm non trước đây phải nối ống nhựa nhỏ lấy nước từ khe suối cạn cách khu dân cư gần 2 km. Mỗi mùa khô kéo dài từ tháng 11 đến tháng 4 năm sau, nước rò rỉ dọc sườn đá khiến bà con phải đi gùi nước lúc 5 giờ sáng.",
        "Vào mùa mưa lũ, dòng chảy mang theo bùn đất tràn thẳng vào các bể chứa tạm không có lớp lọc. Trẻ nhỏ trong bản thường xuyên gặp bệnh tiêu hóa và da liễu do nguồn nước sinh hoạt chưa được lắng lọc ổn định.",
      ],
      highlights: [
        { label: "Hộ dân thụ hưởng", value: "42 hộ dân & 1 điểm trường" },
        { label: "Chiều dài tuyến ống", value: "1.800m ống HDPE chịu áp" },
        { label: "Công suất bể lọc", value: "20m³ (lắng – lọc cát thạch anh)" },
      ],
      quote: {
        text: "Có bể lọc và đường ống chôn sâu qua nương đá, tụi nhỏ đi học không còn phải nghỉ buổi sáng để phụ gùi nước nữa.",
        attribution: "Trưởng thôn Bản Mây — ghi nhận khảo sát đầu nguồn tháng 10/2026 (minh họa)",
      },
    },
    {
      id: "giai-phap",
      tocLabel: "Giải pháp kỹ thuật",
      heading: "Thiết kế tuyến ống HDPE 1.800m & bể lọc 20m³ vận hành không tốn điện",
      paragraphs: [
        "Nhóm kỹ sư cộng đồng chọn phương án dẫn nước tự chảy tận dụng độ chênh cao 46m từ mó nước đầu nguồn xuống khu dân cư. Toàn bộ 1.800m đường ống dùng nhựa HDPE chịu áp lực, chôn âm đất 40cm tại những đoạn đi qua đường mòn để tránh dập vỡ khi gia súc hoặc xe máy đi qua.",
        "Tại điểm đầu mối, bể lắng 2 ngăn kết hợp bể lọc cát thạch anh – than hoạt tính dung tích 20m³ có mái che tôn kín lá rừng và cụm van xả đáy định kỳ. Nhờ cơ chế tự chảy, công trình không cần máy bơm điện nên chi phí vận hành hàng tháng gần như bằng 0.",
      ],
    },
    {
      id: "ngan-sach",
      tocLabel: "Cơ cấu ngân sách",
      heading: "Minh bạch 300.000.000 ₫ giữa cộng đồng và doanh nghiệp đối ứng 1:1",
      paragraphs: [
        "Tổng ngân sách công trình là 300.000.000 ₫, trong đó cộng đồng đóng góp trực tiếp 180.000.000 ₫ và Công ty CP Năng lượng Xanh Minh Họa (Demo CSR) tài trợ đối ứng tỷ lệ 1:1 trị giá 120.000.000 ₫. Hai nguồn tiền đi thẳng vào cùng tài khoản tiếp nhận riêng nhưng được đối soát tách bạch trên sao kê.",
        "Mọi khoản chi chỉ giải ngân theo 3 mốc nghiệm thu thực tế: 75.000.000 ₫ cho khảo sát và ống HDPE (Mốc 1), 95.000.000 ₫ cho thi công bể lọc 20m³ và cụm van (Mốc 2), và 130.000.000 ₫ cho lắp đặt vòi công cộng, kiểm nghiệm QCVN, nhánh hộ dân và quỹ bảo trì (Mốc 3).",
      ],
      highlights: [
        { label: "Mốc 1 · Vật tư ống HDPE", value: "75.000.000 ₫ (đã chi 100%)" },
        { label: "Mốc 2 · Bể lọc 20m³ & van", value: "95.000.000 ₫ (đã chi 100%)" },
        { label: "Mốc 3 · Vòi nhánh & bảo trì", value: "130.000.000 ₫ (đã chi 40 triệu)" },
      ],
    },
    {
      id: "tien-do",
      tocLabel: "Lộ trình bàn giao",
      heading: "Tiến độ thi công từ tháng 10 đến khi bàn giao toàn bản",
      paragraphs: [
        "Giai đoạn 1 (01/10 – 28/10/2026) hoàn thành đo đạc đầu nguồn, tập kết 1.800m ống HDPE và đào rãnh cùng bà con trong bản. Giai đoạn 2 (29/10 – 06/11/2026) hoàn thiện bê tông chống thấm bể lọc 20m³ và thử áp toàn tuyến.",
        "Tính đến 18/11/2026, 6 điểm vòi công cộng đầu tiên đã có nước sạch và đạt kết quả xét nghiệm chuẩn QCVN. Tồn quỹ 90.000.000 ₫ đang được bảo toàn nguyên trạng để đấu nối nhánh vào đủ 42 hộ dân và lập quỹ bảo trì 12 tháng trước ngày 15/12/2026.",
      ],
    },
    {
      id: "rui-ro",
      tocLabel: "Rủi ro & bảo trì",
      heading: "Quản trị rủi ro thi công vùng cao và cam kết vận hành bền vững",
      paragraphs: [
        "Rủi ro lớn nhất ở địa bàn vùng cao là mưa sớm gây sạt lở rãnh ống và tình trạng thiếu người phụ trách vệ sinh bể lọc sau bàn giao. Ngay từ khâu khởi công, Quỹ Bản Mây đã thành lập Tổ quản lý nước thôn gồm 5 thành viên địa phương, được hướng dẫn kỹ thuật xả cặn và thay lớp cát lọc định kỳ 6 tháng/lần.",
        "Toàn bộ tồn quỹ 90.000.000 ₫ chưa giải ngân đều hiển thị công khai trên bảng sao kê cùng Hồ sơ Nghị định 93/2021; mọi hóa đơn mua phụ kiện nhánh hộ dân sẽ được đăng kèm chứng từ đối chiếu từng đồng.",
      ],
    },
  ],
  updates: [
    {
      id: "upd-bm-4",
      number: 4,
      publishedAt: "2026-11-15T08:00:00Z",
      authorName: "Nguyễn Văn Sơn",
      authorRole: "Điều phối viên Quỹ Bản Mây",
      title: "Nước sạch đạt chuẩn QCVN đã chảy về 6 điểm vòi công cộng đầu tiên",
      caption: "Phiếu xét nghiệm mẫu nước QCVN và biên bản nghiệm thu 6 điểm vòi đầu mối (chứng từ CT-DEMO-03).",
      excerpt:
        "Kết quả kiểm nghiệm mẫu nước sau bể lọc 20m³ đạt chuẩn sinh hoạt QCVN; đã giải ngân 40.000.000 ₫ đợt 1 Mốc 3 và giữ nguyên 90.000.000 ₫ cho tuyến ống nhánh 42 hộ.",
      body: [
        "Sau 7 ngày vận hành xả rửa lớp cát thạch anh và than hoạt tính, Trung tâm Kiểm nghiệm & Lắp đặt Nước sạch Mẫu đã lấy mẫu tại cả bể chứa đầu mối và vòi công cộng cuối tuyến. Tất cả chỉ tiêu độ đục, pH và vi sinh đều đạt ngưỡng QCVN cho nước sinh hoạt.",
        "Đợt giải ngân 40.000.000 ₫ (mã sao kê GV-DEMO-011, chứng từ CT-DEMO-03) đã được đối soát công khai trong tab Giải ngân & Chứng từ. Trong hai tuần tới, tổ thợ địa phương sẽ tiếp tục kéo nhánh vào từng cụm hộ dân bằng phần tồn quỹ 90.000.000 ₫ còn lại.",
      ],
    },
    {
      id: "upd-bm-3",
      number: 3,
      publishedAt: "2026-11-06T09:15:00Z",
      authorName: "Nguyễn Văn Sơn",
      authorRole: "Điều phối viên Quỹ Bản Mây",
      title: "Hoàn thành đổ bể lọc 20m³ có mái che & thử áp thành công toàn tuyến 1.800m",
      caption: "Nghiệm thu phần thô bể lắng – lọc 20m³ và cụm van khóa áp lực (chứng từ CT-DEMO-02).",
      excerpt:
        "Bể lọc 20m³ đã vượt qua bài thử ngâm nước chống thấm 48 giờ không rò rỉ; hoàn tất thanh toán Mốc 2 trị giá 95.000.000 ₫ kèm 4 tài liệu chứng từ.",
      body: [
        "Nhờ thời tiết khô ráo đầu tháng 11, đội thi công và thanh niên trong bản đã hoàn thiện toàn bộ phần bê tông cốt thép bể lọc 20m³, lắp đặt mái che bảo vệ nguồn nước và hệ thống van xả đáy.",
        "Toàn bộ hóa đơn vật liệu xây dựng, bảng chấm công thợ và biên bản nghiệm thu trị giá 95.000.000 ₫ (mã GV-DEMO-010) đã được tải lên đầy đủ để cộng đồng kiểm tra trực tiếp trên sao kê.",
      ],
    },
    {
      id: "upd-bm-2",
      number: 2,
      publishedAt: "2026-10-22T04:00:00Z",
      authorName: "Trần Lan Phương",
      authorRole: "Đại diện đối soát tài chính Quỹ Bản Mây",
      title: "Đã nhận đủ 120.000.000 ₫ tài trợ đối ứng CSR 1:1 trên sao kê ngân hàng",
      caption: "Bút toán GV-DEMO-008 xác nhận khoản đối ứng 1:1 chuyển thẳng vào tài khoản riêng của chiến dịch.",
      excerpt:
        "Công ty CP Năng lượng Xanh Minh Họa hoàn tất chuyển khoản 120.000.000 ₫ đợt 1, đưa tổng nguồn lực đạt 100% mục tiêu 300.000.000 ₫.",
      body: [
        "Ngay sau khi đóng góp cộng đồng vượt mốc kích hoạt, doanh nghiệp đối tác đã chuyển thẳng 120.000.000 ₫ vào tài khoản riêng DEMO-93-GIVE-2026 của chiến dịch với mã tham chiếu GV-DEMO-008.",
        "Trên bảng sao kê công khai và Mục 2.1 Hồ sơ Nghị định 93, khoản tài trợ doanh nghiệp này được tách bạch hoàn toàn khỏi 180.000.000 ₫ cộng đồng đóng góp để bảo đảm không bao giờ cộng trùng số liệu.",
      ],
    },
    {
      id: "upd-bm-1",
      number: 1,
      publishedAt: "2026-10-28T06:30:00Z",
      authorName: "Nguyễn Văn Sơn",
      authorRole: "Điều phối viên Quỹ Bản Mây",
      title: "Tập kết đủ 1.800m ống HDPE tại Bản Mây và hoàn tất Mốc 1",
      caption: "Phiếu xuất kho và bàn giao 1.800m ống HDPE chịu áp lực tại chân dốc Bản Mây (chứng từ CT-DEMO-01).",
      excerpt:
        "Xe tải chở vật tư ống dẫn và phụ kiện nối ống đã bàn giao đủ tại bản; quyết toán Mốc 1 trị giá 75.000.000 ₫ khớp từng đồng với mã GV-DEMO-009.",
      body: [
        "Sau 5 ngày khảo sát địa chất dọc khe suối đầu nguồn, nhóm kỹ sư chốt hướng tuyến ngắn nhất và ít đá tảng nhất dài 1.800m. Toàn bộ cuộn ống HDPE đã được tập kết an toàn tại nhà văn hóa thôn.",
        "Hóa đơn VAT vật tư, phiếu xuất kho và ảnh bàn giao thực địa cho khoản chi 75.000.000 ₫ đã được đính kèm công khai tại Mốc 1.",
      ],
    },
  ],
  faqs: [
    {
      id: "faq-bm-1",
      question: "Khoản tài trợ đối ứng CSR 1:1 có bị cộng trùng vào tiền cộng đồng không?",
      answer:
        "Không. Trên Give.vn, tiền cộng đồng quyên góp (180.000.000 ₫) và khoản doanh nghiệp chuyển thực nhận (120.000.000 ₫, mã GV-DEMO-008) được ghi thành hai dòng tách bạch trên sao kê và Mục 2.1 Hồ sơ Nghị định 93. Cam kết đối ứng đang chạy ở Đợt 2 mô phỏng chỉ hiển thị ở mục cam kết, không cộng vào sổ cái cho tới khi có sao kê thực nhận.",
    },
    {
      id: "faq-bm-2",
      question: "Giao dịch 5.000.000 ₫ quên ghi mã GV-DEMO-012 được xử lý thế nào?",
      answer:
        "Dù người ủng hộ quên ghi mã tham chiếu trong nội dung chuyển khoản, toàn bộ 5.000.000 ₫ vẫn hiển thị công khai trên bảng sao kê và cộng đủ vào tổng nguồn lực thực nhận. Hệ thống tự động gắn nhãn “Cần đối soát” để người tổ chức xác minh công khai mà không giấu bất kỳ dòng tiền nào.",
    },
    {
      id: "faq-bm-3",
      question: "Chất lượng nước sau bể lọc 20m³ được kiểm chứng bằng cách nào?",
      answer:
        "Trước khi bàn giao vòi công cộng, mẫu nước đầu ra được gửi kiểm nghiệm độc lập các chỉ tiêu lý hóa và vi sinh theo quy chuẩn QCVN nước sinh hoạt. Phiếu kết quả xét nghiệm được đính kèm trực tiếp trong bộ chứng từ Mốc 3 (mã CT-DEMO-03).",
    },
    {
      id: "faq-bm-4",
      question: "Tồn quỹ 90.000.000 ₫ hiện nằm ở đâu và dự kiến chi cho hạng mục gì?",
      answer:
        "Give.vn không giữ hộ tiền. Toàn bộ 90.000.000 ₫ tồn quỹ nằm nguyên trạng trong tài khoản tiếp nhận riêng của chiến dịch (bản mẫu: DEMO-93-GIVE-2026) để chi trả công lắp tuyến ống nhánh tới 42 hộ dân và lập quỹ vật tư bảo trì 12 tháng trước 15/12/2026.",
    },
    {
      id: "faq-bm-5",
      question: "Người ủng hộ có thể tải hoặc in Hồ sơ Nghị định 93/2021 không?",
      answer:
        "Có. Bạn có thể chuyển sang tab Hồ sơ NĐ 93 trên trang này để xem đầy đủ bảng tổng hợp thu – chi đối soát, danh mục chứng từ theo mốc và nhấn “In / Lưu bản xem trước PDF (A4)”. Ở chiến dịch thật, hồ sơ đi kèm mã QR dẫn thẳng về sổ cái công khai.",
    },
  ],
  comments: [
    {
      id: "cmt-bm-1",
      authorName: "Tập thể Nhân viên Khối Kỹ thuật",
      badgeLabel: "Top ủng hộ cộng đồng",
      amountVnd: 50_000_000,
      postedAt: "2026-10-02T03:10:00Z",
      body: "Anh em khối kỹ thuật gom quỹ cuối quý gửi lên Bản Mây. Thích cách bảng sao kê tách riêng tiền cộng đồng với phần doanh nghiệp đối ứng 1:1, nhìn rất rõ ràng.",
      reply: {
        authorName: "Nguyễn Văn Sơn",
        authorRole: "Quỹ Bản Mây",
        postedAt: "2026-10-02T05:20:00Z",
        body: "Cảm ơn tập thể Khối Kỹ thuật rất nhiều! Khoản đóng góp 50.000.000 ₫ đã khớp tự động mã GV-DEMO-001 và góp phần kích hoạt ngay gói đối ứng 1:1 cho tuyến ống HDPE.",
      },
    },
    {
      id: "cmt-bm-2",
      authorName: "Nguyễn Minh Anh",
      badgeLabel: "Người ủng hộ",
      amountVnd: 35_000_000,
      postedAt: "2026-10-05T08:40:00Z",
      body: "Mong công trình hoàn thành trước mùa khô để 42 hộ dân và các em nhỏ mầm non có nước sạch dùng quanh năm. Nhóm nhớ cập nhật ảnh phiếu xét nghiệm nước nhé!",
      reply: {
        authorName: "Nguyễn Văn Sơn",
        authorRole: "Quỹ Bản Mây",
        postedAt: "2026-11-15T09:05:00Z",
        body: "Chào chị Minh Anh, bên mình vừa đăng Cập nhật #4 kèm kết quả kiểm nghiệm đạt chuẩn QCVN tại Mốc 3 (CT-DEMO-03) rồi ạ!",
      },
    },
    {
      id: "cmt-bm-3",
      authorName: "Trần Hoàng Nam",
      badgeLabel: "Người ủng hộ",
      amountVnd: 25_000_000,
      postedAt: "2026-10-08T05:30:00Z",
      body: "Đã từng lên Lào Cai mùa đông nên hiểu cảnh thiếu nước đầu nguồn vất vả thế nào. Chúc đội thi công giữ sức khỏe và hoàn thiện đúng tiến độ.",
    },
    {
      id: "cmt-bm-4",
      authorName: "Lê Thị Thu Hà",
      badgeLabel: "Người ủng hộ",
      amountVnd: 18_000_000,
      postedAt: "2026-10-14T10:15:00Z",
      body: "Rất yên tâm khi từng hóa đơn ống HDPE và bảng chấm công đều gắn thẳng với bút toán giải ngân trên sao kê. Ủng hộ cách làm minh bạch này.",
    },
    {
      id: "cmt-bm-5",
      authorName: "Đỗ Khánh Linh",
      badgeLabel: "Người ủng hộ",
      amountVnd: 12_000_000,
      postedAt: "2026-10-19T12:00:00Z",
      body: "Thấy có Tổ quản lý nước thôn 5 người cùng bảo trì bể lọc 12 tháng là thấy dự án tính đường dài rất kỹ. Chúc Bản Mây sớm nối đủ vòi về 42 nhà!",
    },
  ],
}

/* -------------------------------------------------------------------------- */
/* Project 2: Bữa cơm dinh dưỡng cho 120 em nhỏ Mường Tè (give, 83%)          */
/* -------------------------------------------------------------------------- */

const BUA_COM_SIMULATOR_MATCH: PublicCampaignSponsorMatch = {
  id: "demo-match-bua-com-sim",
  campaign_id: "demo-campaign-bua-com",
  sponsor_name: "Quỹ Đồng hành Dinh dưỡng Doanh nghiệp (Mô phỏng CSR)",
  sponsor_tagline: "Mô phỏng kịch bản doanh nghiệp tham gia đối ứng 1:1 cho bữa ăn bán trú vùng cao",
  sponsor_website_url: null,
  sponsor_logo_url: null,
  ratio_num: 1,
  ratio_den: 1,
  match_cap_vnd: 25_000_000,
  starts_at: "2026-11-01T01:00:00Z",
  ends_at: "2026-12-31T16:59:59Z",
  status: "active",
  eligible_community_vnd: 0,
  matched_commitment_vnd: 0,
  remaining_cap_vnd: 25_000_000,
  verified_amount_vnd: null,
  eligible_at_fulfillment_vnd: null,
  fulfilled_at: null,
  settlement_booked_at: null,
}

const BUA_COM_CAMPAIGN: DemoCampaignDataset = {
  overview: {
    slug: "bua-com-vung-cao",
    type: "give",
    categoryLabel: "Giáo dục & Dinh dưỡng",
    title: "Bữa cơm dinh dưỡng cho 120 em nhỏ Mường Tè (Dự án mẫu)",
    shortTitle: "Bữa cơm dinh dưỡng cho 120 em nhỏ Mường Tè (Dự án mẫu)",
    summary:
      "Tài trợ bữa trưa đủ đạm và sữa học đường trong 1 học kỳ cho 120 học sinh điểm trường vùng cao, sao kê tự động theo từng tuần chi bếp ăn.",
    badgeHighlight: "Sao kê tự động",
    daysRemainingLabel: "Còn 18 ngày",
    hasSponsorMatch: false,
    hasDecree93Dossier: true,
    organizerName: "Quỹ Trò Nghèo Vùng Cao",
    organizerKindLabel: "Quỹ cộng đồng đã xác minh",
    locationLabel: "Huyện Mường Tè, Lai Châu",
    periodLabel: "15/10/2026 – 20/12/2026",
    lastStatementAt: "2026-11-20T07:30:00Z",
    goalVnd: 150_000_000,
    communityRaisedVnd: 125_000_000,
    communityMatchedVnd: 122_000_000,
    communityUnmatchedVnd: 3_000_000,
    sponsorMatchedVnd: 0,
    totalResourcesVnd: 125_000_000,
    disbursedVnd: 85_000_000,
    remainingVnd: 40_000_000,
    supportersCount: 46,
    unexplainedOutCount: 0,
    needsReviewCount: 1,
    evidenceDocumentCount: 6,
  },
  bankAccount: {
    ...DEMO_BANK_ACCOUNT,
    sampleTransferMemo: "GV-DEMO-218",
  },
  sponsorMatches: [BUA_COM_SIMULATOR_MATCH],
  simulatorMatch: BUA_COM_SIMULATOR_MATCH,
  fulfilledSponsorMatch: null,
  rewardTiers: [],
  statementRows: [
    {
      id: "demo-bc-08",
      refCode: "GV-DEMO-208",
      bookedAt: "2026-11-20T06:50:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "needs_review",
      amountVnd: 3_000_000,
      counterpartyLabel: "Người ủng hộ (thiếu mã GV-DEMO)",
      memo: "GOP BUA COM CHO CAC EM NHO MUONG TE",
      milestoneId: null,
      voucherCode: null,
      auditNote:
        "Giao dịch thiếu mã tham chiếu nhưng vẫn hiển thị công khai trên sao kê và chờ người tổ chức xác nhận.",
    },
    {
      id: "demo-bc-07",
      refCode: "GV-DEMO-207",
      bookedAt: "2026-11-16T04:15:00Z",
      direction: "out",
      category: "disbursement",
      reconciliationStatus: "reconciled",
      amountVnd: 35_000_000,
      counterpartyLabel: "Bếp ăn Bán trú Điểm trường Mường Tè (Mẫu)",
      memo: "GV-DEMO-207 CHI THUC PHAM VA SUA THANG 11 MOC 2",
      milestoneId: "ms-bc-2",
      voucherCode: "CT-BC-02",
      auditNote: "Đã đối soát hóa đơn thực phẩm tháng 11 và bảng ký nhận khẩu phần ăn của nhà trường (minh họa).",
    },
    {
      id: "demo-bc-06",
      refCode: "GV-DEMO-206",
      bookedAt: "2026-11-02T03:00:00Z",
      direction: "out",
      category: "disbursement",
      reconciliationStatus: "reconciled",
      amountVnd: 50_000_000,
      counterpartyLabel: "Hợp tác xã Cung ứng Nông sản Sạch Tây Bắc (Mẫu)",
      memo: "GV-DEMO-206 CHI GAO THIT CA THANG 10 VA DUNG CU BEP MOC 1",
      milestoneId: "ms-bc-1",
      voucherCode: "CT-BC-01",
      auditNote: "Đã gắn chứng từ mua gạo, thực phẩm tươi tháng 10 và nồi nấu công nghiệp inox (minh họa).",
    },
    {
      id: "demo-bc-05",
      refCode: "GV-DEMO-205",
      bookedAt: "2026-11-12T09:25:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 15_000_000,
      counterpartyLabel: "Nhóm Phụ huynh Lớp 5A (Minh họa)",
      memo: "GV-DEMO-205 PHU HUYNH UNG HO BUA COM VUNG CAO",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động qua mã ủng hộ GV-DEMO-205.",
    },
    {
      id: "demo-bc-04",
      refCode: "GV-DEMO-204",
      bookedAt: "2026-11-08T10:12:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 20_000_000,
      counterpartyLabel: "Vũ Thị Lan Anh (Minh họa)",
      memo: "GV-DEMO-204 VU THI LAN ANH UNG HO MUONG TE",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động qua mã ủng hộ GV-DEMO-204.",
    },
    {
      id: "demo-bc-03",
      refCode: "GV-DEMO-203",
      bookedAt: "2026-10-29T07:45:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 24_000_000,
      counterpartyLabel: "Hoàng Gia Huy (Minh họa)",
      memo: "GV-DEMO-203 HOANG GIA HUY GOP BUA AN BAN TRU",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động qua mã ủng hộ GV-DEMO-203.",
    },
    {
      id: "demo-bc-02",
      refCode: "GV-DEMO-202",
      bookedAt: "2026-10-23T05:30:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 28_000_000,
      counterpartyLabel: "Cộng đồng Chạy bộ Cuối tuần (Nhóm mẫu)",
      memo: "GV-DEMO-202 CHAY BO VI BUA COM MUONG TE",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động qua mã ủng hộ GV-DEMO-202.",
    },
    {
      id: "demo-bc-01",
      refCode: "GV-DEMO-201",
      bookedAt: "2026-10-18T02:20:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 35_000_000,
      counterpartyLabel: "Nguyễn Thanh Tùng & Bạn bè (Minh họa)",
      memo: "GV-DEMO-201 UNG HO 120 EM NHO MUONG TE",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động qua mã ủng hộ GV-DEMO-201.",
    },
  ],
  milestones: [
    {
      id: "ms-bc-1",
      order: 1,
      title: "Mốc 1: Thực phẩm tháng 10 & trang bị bếp ăn bán trú",
      statusLabel: "Đã giải ngân đợt 1",
      budgetVnd: 75_000_000,
      disbursedVnd: 50_000_000,
      shareOfDisbursedPercent: 59,
      progressPercent: 67,
      summary:
        "Cung cấp gạo tẻ, thịt cá tươi và khay ăn inox cho 120 em học sinh trong tháng đầu học kỳ cùng bảng thực đơn dinh dưỡng công khai.",
      proof: {
        id: "proof-bc-1",
        voucherCode: "CT-BC-01",
        issuedAt: "2026-11-02T03:00:00Z",
        vendorName: "Hợp tác xã Cung ứng Nông sản Sạch Tây Bắc (Mẫu)",
        summary: "Hóa đơn thực phẩm tháng 10, phiếu bàn giao khay ăn và xác nhận của hiệu trưởng (Chứng từ minh họa).",
        amountVnd: 50_000_000,
        evidenceLabel: "Chứng từ minh họa · 3 tài liệu (Hóa đơn thực phẩm, Phiếu giao nhận, Ảnh bữa ăn)",
        documentCount: 3,
        statementRefCode: "GV-DEMO-206",
      },
    },
    {
      id: "ms-bc-2",
      order: 2,
      title: "Mốc 2: Thực phẩm & sữa học đường tháng 11–12",
      statusLabel: "Đang giải ngân theo tuần",
      budgetVnd: 75_000_000,
      disbursedVnd: 35_000_000,
      shareOfDisbursedPercent: 41,
      progressPercent: 47,
      summary:
        "Chi trả định kỳ hàng tuần theo sĩ số thực tế 120 học sinh; tồn quỹ 40.000.000 ₫ bảo đảm đủ khẩu phần đến hết tháng 12.",
      proof: {
        id: "proof-bc-2",
        voucherCode: "CT-BC-02",
        issuedAt: "2026-11-16T04:15:00Z",
        vendorName: "Bếp ăn Bán trú Điểm trường Mường Tè (Mẫu)",
        summary: "Bảng tổng hợp thực đơn tuần 1–2 tháng 11 và hóa đơn mua sữa học đường (Chứng từ minh họa).",
        amountVnd: 35_000_000,
        evidenceLabel: "Chứng từ minh họa · 3 tài liệu (Bảng thực đơn, Hóa đơn sữa, Danh sách điểm danh)",
        documentCount: 3,
        statementRefCode: "GV-DEMO-207",
      },
    },
  ],
  dossier: {
    decreeReference: "Nghị định 93/2021/NĐ-CP",
    dossierCode: "HS-93-DEMO-2026-BC02",
    generatedAt: "2026-11-20T07:35:00Z",
    campaignScope:
      "Vận động và chi trả bữa cơm trưa dinh dưỡng cho 120 học sinh bán trú tại Mường Tè trong học kỳ I (kịch bản minh họa).",
    receivingAccountNote:
      "Tài khoản tiếp nhận riêng biệt (DEMO-93-GIVE-2026 tại Ngân hàng Minh họa), đối soát tự động từng khoản thu và chi bếp ăn.",
    sponsorSectionTitle: "Mục 2.1 — Theo dõi tài trợ doanh nghiệp (nếu phát sinh)",
    sponsorSectionSummary:
      "Chiến dịch hiện 100% do cộng đồng đóng góp (125.000.000 ₫). Nếu có doanh nghiệp kích hoạt tài trợ đối ứng 1:1, khoản chuyển sẽ được tách bạch riêng tại mục này.",
    remainingBalancePlan:
      "Tồn quỹ 40.000.000 ₫ đang lưu tại tài khoản riêng của chiến dịch để thanh toán định kỳ bữa ăn tháng 12 cho đến khi kết thúc học kỳ (minh họa).",
    legalDisclaimer:
      "Đây là mẫu hồ sơ minh họa cấu trúc công khai theo tinh thần Nghị định 93/2021/NĐ-CP trên Give.vn. Give.vn không thu hộ và không giữ tiền.",
  },
  storySections: [
    {
      id: "boi-canh",
      tocLabel: "Bữa trưa Mường Tè",
      heading: "Vì sao 120 em nhỏ vùng cao Mường Tè cần một bếp ăn bán trú đủ đạm?",
      paragraphs: [
        "Nhiều học sinh tại điểm trường bán trú huyện Mường Tè (Lai Châu) nhà cách lớp 4–7 km đường dốc đất. Trước đây, buổi trưa các em chỉ mang theo cặp lồng cơm nguội với muối lạc hoặc măng luộc; mùa đông lạnh sâu, nhiều em bỏ tiết buổi chiều vì đói và mệt.",
        "Quỹ Trò Nghèo Vùng Cao phối hợp trực tiếp với ban giám hiệu nhà trường tổ chức nấu ăn bán trú tại chỗ 5 buổi/tuần, bảo đảm mỗi em đều có bữa cơm nóng đủ thịt, cá, trứng, rau xanh và sữa học đường trong suốt học kỳ I.",
      ],
      highlights: [
        { label: "Học sinh thụ hưởng", value: "120 em (tiểu học & mầm non)" },
        { label: "Định mức bữa trưa", value: "18.000 ₫ / suất + sữa tuần 3 buổi" },
        { label: "Chu kỳ công khai", value: "Sao kê & bảng thực đơn mỗi tuần" },
      ],
      quote: {
        text: "Từ ngày bếp bán trú đỏ lửa mỗi trưa, sĩ số buổi chiều lớp 1 và lớp 2 giữ đều 100%, không còn em nào phải lội bộ về nhà ăn cơm nguội nữa.",
        attribution: "Cô giáo phụ trách điểm trường Mường Tè (ghi nhận minh họa tháng 11/2026)",
      },
    },
    {
      id: "thuc-don",
      tocLabel: "Thực đơn dinh dưỡng",
      heading: "Thực đơn xoay vòng 5 ngày cân bằng đạm – vi chất cho trẻ vùng cao",
      paragraphs: [
        "Thực phẩm được đặt mua trực tiếp từ Hợp tác xã Cung ứng Nông sản Sạch Tây Bắc nhằm rút ngắn khâu trung gian và bảo đảm nguồn thịt, trứng, rau củ tươi trong ngày. Thực đơn 5 ngày xoay vòng không lặp món gồm thịt kho trứng, cá rán sốt cà, thịt băm đậu phụ, canh rau cải thịt và tráng miệng chuối hoặc sữa học đường.",
        "Bên cạnh thực phẩm, Mốc 1 còn trang bị mới bộ khay ăn inox 304 và nồi nấu công nghiệp giúp bếp giữ nhiệt tốt hơn trong những tháng rét vùng cao.",
      ],
    },
    {
      id: "ngan-sach",
      tocLabel: "Phân bổ 150 triệu",
      heading: "Dự toán chi tiết 150.000.000 ₫ và tình hình giải ngân thực tế",
      paragraphs: [
        "Ngân sách cả học kỳ gồm hai mốc rõ ràng: Mốc 1 dự kiến 75.000.000 ₫ cho thực phẩm tháng 10 và trang bị bếp inox (đã giải ngân 50.000.000 ₫, mã CT-BC-01); Mốc 2 dự kiến 75.000.000 ₫ cho thực phẩm và sữa học đường tháng 11–12 (đã giải ngân 35.000.000 ₫, mã CT-BC-02).",
        "Chiến dịch hiện nhận được 125.000.000 ₫ (83% mục tiêu) từ 46 lượt đóng góp trực tiếp của cộng đồng. Sau khi chi 85.000.000 ₫ kèm 6 tài liệu chứng từ, tồn quỹ minh bạch còn 40.000.000 ₫ bảo đảm bếp vận hành liên tục sang tháng 12 trong lúc vận động nốt 25.000.000 ₫ cuối kỳ.",
      ],
      highlights: [
        { label: "Đã quyên góp (83%)", value: "125.000.000 ₫ / 150.000.000 ₫" },
        { label: "Đã chi bếp ăn (2 mốc)", value: "85.000.000 ₫ (6 chứng từ)" },
        { label: "Tồn quỹ tháng 12", value: "40.000.000 ₫ trên tài khoản riêng" },
      ],
    },
    {
      id: "quy-trinh",
      tocLabel: "Kiểm soát & sao kê",
      heading: "Quy trình điểm danh sĩ số, ký nhận bếp ăn và công khai sao kê",
      paragraphs: [
        "Mỗi thứ Sáu hàng tuần, cô phụ trách bếp chụp bảng thực đơn thực tế, phiếu nhập thực phẩm có chữ ký đại diện nhà trường và danh sách điểm danh sĩ số 120 học sinh. Các khoản thanh toán được chuyển trực tiếp từ tài khoản chiến dịch sang hợp tác xã cung ứng, tuyệt đối không chi tiền mặt không hóa đơn.",
        "Giao dịch 3.000.000 ₫ thiếu mã tham chiếu (GV-DEMO-208) vẫn được hiển thị công khai với trạng thái Cần đối soát để người ủng hộ đối chiếu và kiểm chứng tổng số dư khớp chính xác từng đồng.",
      ],
    },
  ],
  updates: [
    {
      id: "upd-bc-3",
      number: 3,
      publishedAt: "2026-11-16T06:00:00Z",
      authorName: "Lê Minh Quân",
      authorRole: "Phụ trách chương trình Bữa cơm vùng cao",
      title: "Công bố hóa đơn thực phẩm & sữa học đường 2 tuần đầu tháng 11 (35.000.000 ₫)",
      caption: "Bảng thực đơn tuần 1–2 tháng 11, hóa đơn sữa học đường và danh sách điểm danh 120 học sinh (CT-BC-02).",
      excerpt:
        "Đã hoàn tất giải ngân 35.000.000 ₫ đợt đầu Mốc 2; bổ sung thêm 3 buổi sữa tươi/tuần giúp các em tăng sức đề kháng khi trời trở lạnh.",
      body: [
        "Bước sang giữa tháng 11, nhiệt độ buổi sáng tại Mường Tè giảm xuống dưới 14°C. Bếp ăn đã tăng cường món canh nóng và cấp phát thêm sữa học đường vào thứ Hai, Tư, Sáu cho toàn bộ 120 học sinh.",
        "Bút toán chi 35.000.000 ₫ (mã GV-DEMO-207, chứng từ CT-BC-02) kèm 3 tài liệu đối chiếu đã có mặt trong tab Giải ngân & Chứng từ. Tồn quỹ còn 40.000.000 ₫ sẵn sàng cho các tuần tiếp theo.",
      ],
    },
    {
      id: "upd-bc-2",
      number: 2,
      publishedAt: "2026-11-02T05:30:00Z",
      authorName: "Lê Minh Quân",
      authorRole: "Phụ trách chương trình Bữa cơm vùng cao",
      title: "Quyết toán thực phẩm tháng 10 & bàn giao trọn bộ 120 khay inox bán trú",
      caption: "Hóa đơn Hợp tác xã Nông sản Tây Bắc và ảnh bữa trưa đầu tiên bằng khay inox mới (CT-BC-01).",
      excerpt:
        "Hoàn thành 22 ngày nấu ăn liên tục trong tháng 10 với tổng chi 50.000.000 ₫ (mã GV-DEMO-206), không phát sinh chi phí quản lý trung gian.",
      body: [
        "Trong tháng 10, bếp ăn đã phục vụ hơn 2.600 suất cơm nóng cho các em học sinh điểm trường. Bộ nồi nấu công nghiệp và 120 khay inox 304 đã giúp rút ngắn 35 phút thời gian chia cơm mỗi trưa.",
        "Hóa đơn thực phẩm, phiếu bàn giao khay ăn và xác nhận của hiệu trưởng đã được đăng tải đầy đủ tại Mốc 1.",
      ],
    },
    {
      id: "upd-bc-1",
      number: 1,
      publishedAt: "2026-10-19T03:00:00Z",
      authorName: "Lê Minh Quân",
      authorRole: "Phụ trách chương trình Bữa cơm vùng cao",
      title: "Khởi động bếp bán trú học kỳ I — cảm ơn 35.000.000 ₫ mở màn từ cộng đồng",
      caption: "Bàn giao gạo tẻ nương và thực phẩm tuần đầu tiên tại điểm trường Mường Tè.",
      excerpt:
        "Nhờ những khoản đóng góp đầu tiên khớp tự động trên sao kê, bếp ăn đã kịp đỏ lửa đúng tuần học giữa tháng 10 cho 120 em nhỏ.",
      body: [
        "Ngay trong 4 ngày đầu phát động, các nhóm mạnh thường quân và cộng đồng chạy bộ đã góp đủ chi phí mua gạo, thực phẩm tươi và dụng cụ nấu ăn ban đầu.",
        "Toàn bộ quy trình nhận tiền và thanh toán bếp ăn đều đi qua tài khoản riêng biệt, giúp mọi người theo dõi dễ dàng bất cứ lúc nào.",
      ],
    },
  ],
  faqs: [
    {
      id: "faq-bc-1",
      question: "100% tiền quyên góp có dành cho bữa ăn của 120 học sinh không?",
      answer:
        "Có. Toàn bộ ngân sách chỉ chi cho thực phẩm tươi, gạo, sữa học đường và dụng cụ bếp inox trực tiếp tại điểm trường. Công nấu ăn có sự phối hợp hỗ trợ của nhà trường và phụ huynh địa phương, không trích phí quản lý nền tảng trên Give.vn.",
    },
    {
      id: "faq-bc-2",
      question: "Nếu một tuần có học sinh nghỉ ốm hoặc nghỉ lễ thì tiền dư xử lý ra sao?",
      answer:
        "Bếp ăn chốt định lượng thực phẩm theo bảng điểm danh sĩ số thực tế mỗi ngày. Phần kinh phí tiết kiệm được giữ nguyên trên tài khoản chiến dịch để tăng cường khẩu phần sữa hoặc kéo dài số tuần ăn sang đầu học kỳ II, kèm thông báo công khai trong mục Cập nhật.",
    },
    {
      id: "faq-bc-3",
      question: "Chiến dịch này chưa có doanh nghiệp đối ứng CSR 1:1 thì có minh bạch như nhau không?",
      answer:
        "Hoàn toàn giống nhau về chuẩn minh bạch. 100% giao dịch vào – ra đều đối soát trên sao kê công khai, gắn chứng từ hóa đơn theo từng mốc và xuất được Hồ sơ Nghị định 93/2021. Nếu có doanh nghiệp đồng hành đối ứng 1:1 sau này, mục tài trợ đối ứng sẽ tự động tách riêng ở Mục 2.1.",
    },
    {
      id: "faq-bc-4",
      question: "Làm sao kiểm tra xem khoản đóng góp của tôi đã vào sao kê chưa?",
      answer:
        "Bạn mở tab Sao kê & Đối soát và gõ tên hoặc mã tham chiếu GV-DEMO vào ô tìm kiếm không phân biệt dấu tiếng Việt. Mọi khoản thu (kể cả khoản quên ghi mã như GV-DEMO-208) đều hiển thị công khai.",
    },
  ],
  comments: [
    {
      id: "cmt-bc-1",
      authorName: "Nguyễn Thanh Tùng & Bạn bè",
      badgeLabel: "Top ủng hộ",
      amountVnd: 35_000_000,
      postedAt: "2026-10-18T03:00:00Z",
      body: "Chúc 120 em nhỏ Mường Tè luôn có bữa cơm trưa nóng hổi để yên tâm tới lớp. Nhóm mình sẽ theo dõi thực đơn hàng tuần trên sao kê nhé!",
      reply: {
        authorName: "Lê Minh Quân",
        authorRole: "Quỹ Trò Nghèo Vùng Cao",
        postedAt: "2026-10-18T05:15:00Z",
        body: "Thay mặt các cô giáo và 120 em nhỏ cảm ơn anh Tùng và nhóm bạn! Đợt chi tháng 10 và tháng 11 đều đã đính kèm bảng thực đơn và hóa đơn đầy đủ ạ.",
      },
    },
    {
      id: "cmt-bc-2",
      authorName: "Cộng đồng Chạy bộ Cuối tuần",
      badgeLabel: "Nhóm đồng hành",
      amountVnd: 28_000_000,
      postedAt: "2026-10-23T06:10:00Z",
      body: "Giải chạy gây quỹ cuối tuần vừa rồi quy đổi được 28 triệu đồng gửi các em vùng cao. Xem chứng từ hóa đơn sữa và khay inox rõ ràng thế này anh em rất có động lực chạy tiếp mùa sau!",
    },
    {
      id: "cmt-bc-3",
      authorName: "Hoàng Gia Huy",
      badgeLabel: "Người ủng hộ",
      amountVnd: 24_000_000,
      postedAt: "2026-10-29T08:20:00Z",
      body: "Ủng hộ cách mua nông sản từ hợp tác xã địa phương vừa tươi ngon vừa giúp bà con có thêm đầu ra.",
    },
    {
      id: "cmt-bc-4",
      authorName: "Vũ Thị Lan Anh",
      badgeLabel: "Người ủng hộ",
      amountVnd: 20_000_000,
      postedAt: "2026-11-08T11:00:00Z",
      body: "Mong chiến dịch sớm hoàn thành nốt 25 triệu còn lại để đủ sữa cho các bé qua hết tháng 12 lạnh giá.",
    },
    {
      id: "cmt-bc-5",
      authorName: "Nhóm Phụ huynh Lớp 5A",
      badgeLabel: "Người ủng hộ",
      amountVnd: 15_000_000,
      postedAt: "2026-11-12T10:00:00Z",
      body: "Các con lớp 5A cùng gom tiền nuôi heo đất gửi tặng các bạn ở Mường Tè. Chúc các bạn học thật giỏi!",
      reply: {
        authorName: "Lê Minh Quân",
        authorRole: "Quỹ Trò Nghèo Vùng Cao",
        postedAt: "2026-11-12T13:30:00Z",
        body: "Cảm ơn quý phụ huynh và các bạn nhỏ lớp 5A thật nhiều! Món quà ý nghĩa này đã khớp tự động mã GV-DEMO-205 ạ.",
      },
    },
  ],
}

/* -------------------------------------------------------------------------- */
/* Project 3: Cầu treo dân sinh vượt suối Bản Nậm Păm (give, 90%, CSR 1:1)    */
/* -------------------------------------------------------------------------- */

const NHIP_CAU_FULFILLED_MATCH: PublicCampaignSponsorMatch = {
  id: "demo-match-nhip-cau-1",
  campaign_id: "demo-campaign-nhip-cau",
  sponsor_name: "Tập đoàn Vật liệu Kết cấu Minh Họa (Demo CSR)",
  sponsor_tagline: "Tài trợ đối ứng 1:1 hạng mục cáp treo và dầm thép an toàn vượt lũ (dữ liệu mẫu)",
  sponsor_website_url: null,
  sponsor_logo_url: null,
  ratio_num: 1,
  ratio_den: 1,
  match_cap_vnd: 100_000_000,
  starts_at: "2026-09-15T01:00:00Z",
  ends_at: "2026-10-15T16:59:59Z",
  status: "fulfilled",
  eligible_community_vnd: 100_000_000,
  matched_commitment_vnd: 100_000_000,
  remaining_cap_vnd: 0,
  verified_amount_vnd: 100_000_000,
  eligible_at_fulfillment_vnd: 100_000_000,
  fulfilled_at: "2026-10-18T04:20:00Z",
  settlement_booked_at: "2026-10-18T04:15:00Z",
}

const NHIP_CAU_SIMULATOR_MATCH: PublicCampaignSponsorMatch = {
  id: "demo-match-nhip-cau-2",
  campaign_id: "demo-campaign-nhip-cau",
  sponsor_name: "Tập đoàn Vật liệu Kết cấu Minh Họa (Demo CSR)",
  sponsor_tagline: "Đợt 2 mô phỏng hoàn thiện lan can & đèn năng lượng mặt trời hai đầu cầu",
  sponsor_website_url: null,
  sponsor_logo_url: null,
  ratio_num: 1,
  ratio_den: 1,
  match_cap_vnd: 35_000_000,
  starts_at: "2026-11-01T01:00:00Z",
  ends_at: "2026-12-31T16:59:59Z",
  status: "active",
  eligible_community_vnd: 15_000_000,
  matched_commitment_vnd: 15_000_000,
  remaining_cap_vnd: 20_000_000,
  verified_amount_vnd: null,
  eligible_at_fulfillment_vnd: null,
  fulfilled_at: null,
  settlement_booked_at: null,
}

const NHIP_CAU_CAMPAIGN: DemoCampaignDataset = {
  overview: {
    slug: "nhip-cau-dan-sinh",
    type: "give",
    categoryLabel: "Giao thông nông thôn",
    title: "Cầu treo dân sinh vượt suối Bản Nậm Păm (Dự án mẫu)",
    shortTitle: "Cầu treo dân sinh vượt suối Bản Nậm Păm (Dự án mẫu)",
    summary:
      "Xây mới cầu treo dân sinh dài 48m chịu tải an toàn giúp 280 hộ dân và học sinh qua suối mùa mưa lũ, có CSR 1:1 đối ứng và 3 mốc giải ngân nghiệm thu kỹ thuật.",
    badgeHighlight: "CSR 1:1 · 3 mốc giải ngân",
    daysRemainingLabel: "Còn 9 ngày",
    hasSponsorMatch: true,
    hasDecree93Dossier: true,
    organizerName: "Hội Cựu Sinh Viên Xây Cầu",
    organizerKindLabel: "Nhóm kỹ sư tình nguyện đã xác minh",
    locationLabel: "Bản Nậm Păm, Sơn La",
    periodLabel: "15/09/2026 – 15/12/2026",
    lastStatementAt: "2026-11-19T10:15:00Z",
    goalVnd: 350_000_000,
    communityRaisedVnd: 215_000_000,
    communityMatchedVnd: 210_000_000,
    communityUnmatchedVnd: 5_000_000,
    sponsorMatchedVnd: 100_000_000,
    totalResourcesVnd: 315_000_000,
    disbursedVnd: 240_000_000,
    remainingVnd: 75_000_000,
    supportersCount: 94,
    unexplainedOutCount: 0,
    needsReviewCount: 1,
    evidenceDocumentCount: 9,
  },
  bankAccount: {
    ...DEMO_BANK_ACCOUNT,
    sampleTransferMemo: "GV-DEMO-315",
  },
  sponsorMatches: [NHIP_CAU_SIMULATOR_MATCH, NHIP_CAU_FULFILLED_MATCH],
  simulatorMatch: NHIP_CAU_SIMULATOR_MATCH,
  fulfilledSponsorMatch: NHIP_CAU_FULFILLED_MATCH,
  rewardTiers: [],
  statementRows: [
    {
      id: "demo-nc-10",
      refCode: "GV-DEMO-310",
      bookedAt: "2026-11-19T09:10:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "needs_review",
      amountVnd: 5_000_000,
      counterpartyLabel: "Người ủng hộ (quên ghi mã GV-DEMO)",
      memo: "XAY CAU TREO BAN NAM PAM",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Thiếu mã tham chiếu GV-DEMO; vẫn ghi nhận công khai 5.000.000 ₫ và gắn nhãn Cần đối soát.",
    },
    {
      id: "demo-nc-09",
      refCode: "GV-DEMO-309",
      bookedAt: "2026-11-14T07:00:00Z",
      direction: "out",
      category: "disbursement",
      reconciliationStatus: "reconciled",
      amountVnd: 30_000_000,
      counterpartyLabel: "Xưởng Cơ khí Thép Miền Bắc (Minh họa)",
      memo: "GV-DEMO-309 CHI TAM UNG SAN THEP VA LAN CAN MOC 3",
      milestoneId: "ms-nc-3",
      voucherCode: "CT-NC-03",
      auditNote: "Đã gắn mốc 3 kèm hợp đồng gia công sàn thép chống trượt và phiếu tạm ứng (minh họa).",
    },
    {
      id: "demo-nc-08",
      refCode: "GV-DEMO-308",
      bookedAt: "2026-11-04T04:40:00Z",
      direction: "out",
      category: "disbursement",
      reconciliationStatus: "reconciled",
      amountVnd: 100_000_000,
      counterpartyLabel: "Công ty Cáp thép Công nghiệp Mẫu",
      memo: "GV-DEMO-308 CHI CAP TREO CHIU LUC VA DAM THEP MOC 2",
      milestoneId: "ms-nc-2",
      voucherCode: "CT-NC-02",
      auditNote: "Đã gắn mốc 2 kèm chứng chỉ kiểm định lực kéo cáp thép và hóa đơn VAT (minh họa).",
    },
    {
      id: "demo-nc-07",
      refCode: "GV-DEMO-307",
      bookedAt: "2026-10-24T03:20:00Z",
      direction: "out",
      category: "disbursement",
      reconciliationStatus: "reconciled",
      amountVnd: 110_000_000,
      counterpartyLabel: "Đội Xây dựng Móng trụ Cầu Tây Bắc (Mẫu)",
      memo: "GV-DEMO-307 CHI MONG TRU BE TONG HAI DAU CAU MOC 1",
      milestoneId: "ms-nc-1",
      voucherCode: "CT-NC-01",
      auditNote: "Đã gắn mốc 1 kèm biên bản nghiệm thu hố móng, hóa đơn bê tông và thép trụ (minh họa).",
    },
    {
      id: "demo-nc-06",
      refCode: "GV-DEMO-306",
      bookedAt: "2026-10-18T04:15:00Z",
      direction: "in",
      category: "sponsor_match",
      reconciliationStatus: "reconciled",
      amountVnd: 100_000_000,
      counterpartyLabel: "Tập đoàn Vật liệu Kết cấu Minh Họa (Demo CSR)",
      memo: "GV-DEMO-306 TAI TRO DOI UNG 1:1 CAU TREO NAM PAM",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khoản tài trợ đối ứng 1:1 chuyển thẳng vào tài khoản chiến dịch, đối soát tách bạch.",
    },
    {
      id: "demo-nc-05",
      refCode: "GV-DEMO-305",
      bookedAt: "2026-10-14T08:00:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 20_000_000,
      counterpartyLabel: "Bùi Quang Minh (Minh họa)",
      memo: "GV-DEMO-305 BUI QUANG MINH UNG HO NHIP CAU",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động qua mã ủng hộ GV-DEMO-305.",
    },
    {
      id: "demo-nc-04",
      refCode: "GV-DEMO-304",
      bookedAt: "2026-10-10T06:30:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 25_000_000,
      counterpartyLabel: "Đặng Thu Trang (Minh họa)",
      memo: "GV-DEMO-304 DANG THU TRANG GOP XAY CAU NAM PAM",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động qua mã ủng hộ GV-DEMO-304.",
    },
    {
      id: "demo-nc-03",
      refCode: "GV-DEMO-303",
      bookedAt: "2026-10-05T03:15:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 45_000_000,
      counterpartyLabel: "Hội Cựu Sinh Viên Khóa K54 (Nhóm mẫu)",
      memo: "GV-DEMO-303 CUU SINH VIEN K54 UNG HO CAU TREO",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động qua mã ủng hộ GV-DEMO-303.",
    },
    {
      id: "demo-nc-02",
      refCode: "GV-DEMO-302",
      bookedAt: "2026-09-28T09:05:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 55_000_000,
      counterpartyLabel: "Nhóm Kiến trúc sư Tình nguyện (Minh họa)",
      memo: "GV-DEMO-302 KTS TINH NGUYEN UNG HO NAM PAM",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động qua mã ủng hộ GV-DEMO-302.",
    },
    {
      id: "demo-nc-01",
      refCode: "GV-DEMO-301",
      bookedAt: "2026-09-20T02:45:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 65_000_000,
      counterpartyLabel: "Câu lạc bộ Kỹ sư Cầu đường (Nhóm mẫu)",
      memo: "GV-DEMO-301 CLB KY SU CAU DUONG UNG HO",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động qua mã ủng hộ GV-DEMO-301.",
    },
  ],
  milestones: [
    {
      id: "ms-nc-1",
      order: 1,
      title: "Mốc 1: Khảo sát địa chất & đổ móng trụ bê tông hai bờ",
      statusLabel: "Đã hoàn thành & có chứng từ",
      budgetVnd: 110_000_000,
      disbursedVnd: 110_000_000,
      shareOfDisbursedPercent: 46,
      progressPercent: 100,
      summary: "Hoàn thành khoan khảo sát địa chất, neo mố cầu chống lũ và dựng trụ tháp thép hai bờ suối Nậm Păm.",
      proof: {
        id: "proof-nc-1",
        voucherCode: "CT-NC-01",
        issuedAt: "2026-10-24T03:20:00Z",
        vendorName: "Đội Xây dựng Móng trụ Cầu Tây Bắc (Mẫu)",
        summary: "Hóa đơn xi măng/thép, phiếu nén mẫu bê tông đạt mác và biên bản nghiệm thu móng (Chứng từ minh họa).",
        amountVnd: 110_000_000,
        evidenceLabel: "Chứng từ minh họa · 4 tài liệu (Hóa đơn VAT, Phiếu thí nghiệm, Nhật ký thi công, Biên bản)",
        documentCount: 4,
        statementRefCode: "GV-DEMO-307",
      },
    },
    {
      id: "ms-nc-2",
      order: 2,
      title: "Mốc 2: Lắp đặt hệ cáp treo chịu lực & dầm ngang thép",
      statusLabel: "Đã giải ngân đợt chính",
      budgetVnd: 140_000_000,
      disbursedVnd: 100_000_000,
      shareOfDisbursedPercent: 42,
      progressPercent: 71,
      summary: "Kéo cáp chủ phi 28 đạt chuẩn tải trọng và lắp đặt toàn bộ hệ dầm ngang mạ kẽm nhúng nóng chống rỉ.",
      proof: {
        id: "proof-nc-2",
        voucherCode: "CT-NC-02",
        issuedAt: "2026-11-04T04:40:00Z",
        vendorName: "Công ty Cáp thép Công nghiệp Mẫu",
        summary: "Chứng chỉ kiểm định lực kéo cáp thép, hóa đơn VAT và ảnh nghiệm thu kéo cáp (Chứng từ minh họa).",
        amountVnd: 100_000_000,
        evidenceLabel: "Chứng từ minh họa · 3 tài liệu (Chứng chỉ kiểm định, Hóa đơn VAT, Ảnh nghiệm thu)",
        documentCount: 3,
        statementRefCode: "GV-DEMO-308",
      },
    },
    {
      id: "ms-nc-3",
      order: 3,
      title: "Mốc 3: Lát sàn chống trượt, lan can bảo vệ & thử tải",
      statusLabel: "Đang thi công hoàn thiện",
      budgetVnd: 100_000_000,
      disbursedVnd: 30_000_000,
      shareOfDisbursedPercent: 12,
      progressPercent: 30,
      summary:
        "Đã tạm ứng gia công sàn thép nhám và lưới lan can an toàn cho trẻ em; tồn quỹ 75.000.000 ₫ chờ nghiệm thu thử tải bàn giao.",
      proof: {
        id: "proof-nc-3",
        voucherCode: "CT-NC-03",
        issuedAt: "2026-11-14T07:00:00Z",
        vendorName: "Xưởng Cơ khí Thép Miền Bắc (Minh họa)",
        summary: "Hợp đồng gia công sàn thép, phiếu tạm ứng và bản vẽ hoàn công dự kiến (Chứng từ minh họa).",
        amountVnd: 30_000_000,
        evidenceLabel: "Chứng từ minh họa · 2 tài liệu (Hợp đồng gia công, Phiếu chi tạm ứng)",
        documentCount: 2,
        statementRefCode: "GV-DEMO-309",
      },
    },
  ],
  dossier: {
    decreeReference: "Nghị định 93/2021/NĐ-CP",
    dossierCode: "HS-93-DEMO-2026-NC03",
    generatedAt: "2026-11-19T10:20:00Z",
    campaignScope:
      "Vận động, tiếp nhận và giải ngân xây dựng cầu treo dân sinh dài 48m tại Bản Nậm Păm phục vụ đi lại an toàn cho 280 hộ dân (kịch bản minh họa).",
    receivingAccountNote:
      "Tài khoản tiếp nhận riêng biệt (DEMO-93-GIVE-2026 tại Ngân hàng Minh họa), minh bạch mọi bút toán cộng đồng và doanh nghiệp đối ứng.",
    sponsorSectionTitle: "Mục 2.1 — Công khai tài trợ đối ứng doanh nghiệp 1:1 (tách bạch)",
    sponsorSectionSummary:
      "Tập đoàn Vật liệu Kết cấu Minh Họa (Demo CSR) đã chuyển thẳng 100.000.000 ₫ (mã GV-DEMO-306) đối ứng 1:1 cho hạng mục cáp thép, tách bạch hoàn toàn với 215.000.000 ₫ cộng đồng đóng góp.",
    remainingBalancePlan:
      "Số dư tồn quỹ 75.000.000 ₫ lưu tại tài khoản riêng sẽ giải ngân nốt sau biên bản thử tải và nghiệm thu bàn giao cầu (minh họa).",
    legalDisclaimer:
      "Đây là mẫu hồ sơ minh họa cấu trúc công khai theo tinh thần Nghị định 93/2021/NĐ-CP trên Give.vn. Give.vn không thu hộ và không giữ tiền.",
  },
  storySections: [
    {
      id: "boi-canh",
      tocLabel: "Suối Nậm Păm mùa lũ",
      heading: "Nỗi lo mỗi mùa mưa của 280 hộ dân và học sinh Bản Nậm Păm",
      paragraphs: [
        "Suối Nậm Păm (Sơn La) chia cắt khu dân cư với tuyến đường liên xã và trường tiểu học trung tâm. Nhiều năm qua, bà con chỉ bắc tạm cầu tre gỗ; cứ sau một đợt lũ ống tháng 7–9, cầu lại bị cuốn trôi khiến 280 hộ dân bị cô lập và học sinh phải lội suối hoặc nghỉ học.",
        "Hội Cựu Sinh Viên Xây Cầu — gồm các kỹ sư cầu đường tốt nghiệp Đại học Xây dựng — đã trực tiếp khảo sát địa chất hai bờ và thiết kế cây cầu treo dân sinh vượt nhịp 48m cao hơn đỉnh lũ lịch sử 2,5m.",
      ],
      highlights: [
        { label: "Nhịp cầu thiết kế", value: "48m, rộng 1,6m (xe máy qua lại)" },
        { label: "Hộ dân kết nối", value: "280 hộ dân & 65 học sinh mỗi ngày" },
        { label: "Chuẩn vật liệu", value: "Cáp chủ phi 28 + dầm mạ kẽm nhúng nóng" },
      ],
      quote: {
        text: "Có cầu treo cáp thép cao vượt đỉnh lũ, tụi nhỏ đi học mùa mưa không còn phải chờ nước rút, nông sản bà con cũng chở xe máy ra chợ được quanh năm.",
        attribution: "Kỹ sư trưởng công trình — Hội Cựu Sinh Viên Xây Cầu (ghi nhận minh họa)",
      },
    },
    {
      id: "thiet-ke",
      tocLabel: "Thiết kế kỹ thuật",
      heading: "Kết cấu cầu treo 48m chịu tải an toàn và chống ăn mòn 20 năm",
      paragraphs: [
        "Hai mố neo và trụ tháp bê tông cốt thép được đặt sâu vào tầng đá gốc hai bên bờ suối, tránh xói lở chân móng khi dòng chảy xiết. Hệ cáp chủ phi 28 nhập khẩu có chứng chỉ kiểm định lực kéo độc lập kết hợp dầm ngang thép mạ kẽm nhúng nóng chống gỉ trong khí hậu ẩm vùng núi.",
        "Mặt cầu lát thép nhám chống trượt kể cả khi trời mưa lớn, hai bên lắp lưới lan can cao 1,1m mắt nhỏ bảo vệ tuyệt đối an toàn cho học sinh tiểu học đi bộ qua cầu.",
      ],
    },
    {
      id: "ngan-sach",
      tocLabel: "Dự toán 350 triệu",
      heading: "Cơ cấu 350.000.000 ₫: cộng đồng góp 215 triệu, CSR 1:1 đối ứng 100 triệu",
      paragraphs: [
        "Tổng dự toán xây dựng cầu là 350.000.000 ₫, chia thành 3 mốc nghiệm thu kỹ thuật: Mốc 1 đổ móng trụ bê tông hai bờ (110.000.000 ₫), Mốc 2 kéo cáp treo chịu lực & dầm ngang thép (140.000.000 ₫), và Mốc 3 lát sàn chống trượt, lan can và thử tải bàn giao (100.000.000 ₫).",
        "Tính đến ngày 19/11/2026, dự án đạt 315.000.000 ₫ (90% mục tiêu), gồm 215.000.000 ₫ từ 94 lượt cộng đồng và 100.000.000 ₫ tài trợ đối ứng 1:1 từ Tập đoàn Vật liệu Kết cấu Minh Họa (mã GV-DEMO-306). Đã giải ngân 240.000.000 ₫ kèm 9 chứng từ kỹ thuật; tồn quỹ 75.000.000 ₫ đang chờ nghiệm thu Mốc 3.",
      ],
      highlights: [
        { label: "Mốc 1 · Móng trụ 2 bờ", value: "110.000.000 ₫ (hoàn thành 100%)" },
        { label: "Mốc 2 · Cáp chủ & dầm thép", value: "100 / 140 triệu đã giải ngân" },
        { label: "Mốc 3 · Sàn nhám & thử tải", value: "30 / 100 triệu (tạm ứng xưởng)" },
      ],
    },
    {
      id: "tien-do",
      tocLabel: "3 mốc nghiệm thu",
      heading: "Tiến độ hiện trường và kế hoạch thử tải bàn giao tháng 12/2026",
      paragraphs: [
        "Mốc 1 đã hoàn thành đổ bê tông móng trụ và đạt kết quả nén mẫu bê tông chuẩn mác thiết kế ngày 24/10/2026. Mốc 2 hoàn tất kéo cáp chủ phi 28 và lắp toàn bộ hệ dầm ngang thép ngày 04/11/2026.",
        "Hiện xưởng cơ khí đang hoàn thiện sàn thép nhám và lan can (đã tạm ứng 30.000.000 ₫, mã CT-NC-03). Dự kiến ngày 10/12/2026 sẽ tổ chức thử tải đồng thời và bàn giao công trình cho UBND xã cùng ban quản lý bản.",
      ],
    },
    {
      id: "an-toan",
      tocLabel: "An toàn & bảo trì",
      heading: "Kiểm định thử tải trước khi thông cầu và hướng dẫn bảo dưỡng định kỳ",
      paragraphs: [
        "Trước khi mở thông xe cho người dân, nhóm kỹ sư sẽ tiến hành thử tải tĩnh và đo độ võng nhịp cầu với sự chứng kiến của chính quyền địa phương. Biên bản thử tải sẽ được công khai ngay tại Mốc 3 trước khi thanh toán phần còn lại cho nhà thầu.",
        "Hội Cựu Sinh Viên Xây Cầu cam kết quay lại kiểm tra độ căng tăng-đơ cáp và sơn bảo vệ bulông định kỳ 12 tháng/lần trong 3 năm đầu tiên.",
      ],
    },
  ],
  updates: [
    {
      id: "upd-nc-4",
      number: 4,
      publishedAt: "2026-11-14T08:00:00Z",
      authorName: "Kỹ sư Phạm Quốc Dũng",
      authorRole: "Trưởng nhóm Hội Cựu Sinh Viên Xây Cầu",
      title: "Tạm ứng 30.000.000 ₫ gia công sàn thép chống trượt & lan can an toàn trẻ em",
      caption: "Hợp đồng gia công sàn thép nhám và lưới lan can 1,1m tại Xưởng Cơ khí Thép Miền Bắc (CT-NC-03).",
      excerpt:
        "Bước vào Mốc 3 hoàn thiện mặt cầu; cần thêm 35.000.000 ₫ cuối cùng để đạt 100% mục tiêu và hoàn tất thử tải bàn giao đầu tháng 12.",
      body: [
        "Sau khi hoàn tất kéo cáp chủ và dầm ngang, nhóm đã ký hợp đồng gia công toàn bộ tấm sàn thép gân chống trượt và hệ lan can bảo vệ mắt lưới nhỏ chống lọt chân cho trẻ em tiểu học.",
        "Khoản tạm ứng 30.000.000 ₫ (mã GV-DEMO-309) đã được đối soát trên sao kê. Tồn quỹ 75.000.000 ₫ hiện giữ nguyên để quyết toán sau khi nghiệm thu thử tải toàn cầu.",
      ],
    },
    {
      id: "upd-nc-3",
      number: 3,
      publishedAt: "2026-11-04T06:15:00Z",
      authorName: "Kỹ sư Phạm Quốc Dũng",
      authorRole: "Trưởng nhóm Hội Cựu Sinh Viên Xây Cầu",
      title: "Đã kéo xong hệ cáp treo chủ phi 28 & lắp đủ dầm ngang mạ kẽm",
      caption: "Chứng chỉ kiểm định lực kéo cáp thép và ảnh nghiệm thu kéo cáp vượt suối Nậm Păm (CT-NC-02).",
      excerpt:
        "Hoàn thành hạng mục kỹ thuật khó nhất với tổng chi 100.000.000 ₫ (GV-DEMO-308), sử dụng trực tiếp nguồn đối ứng CSR 1:1 từ doanh nghiệp.",
      body: [
        "Trong 6 ngày nắng ráo liên tiếp, đội kỹ thuật cùng thanh niên bản Nậm Păm đã căng xong hai sợi cáp chủ phi 28 qua trụ tháp hai bờ và siết cố định toàn bộ thanh treo, dầm ngang mạ kẽm nhúng nóng.",
        "Chứng chỉ kiểm định lực kéo và hóa đơn VAT 100.000.000 ₫ đã được đính kèm công khai tại Mốc 2.",
      ],
    },
    {
      id: "upd-nc-2",
      number: 2,
      publishedAt: "2026-10-24T05:00:00Z",
      authorName: "Kỹ sư Phạm Quốc Dũng",
      authorRole: "Trưởng nhóm Hội Cựu Sinh Viên Xây Cầu",
      title: "Nghiệm thu hố móng & trụ tháp bê tông hai bờ đạt mác thiết kế (110.000.000 ₫)",
      caption: "Phiếu nén mẫu bê tông đạt mác và biên bản nghiệm thu móng trụ hai bờ suối (CT-NC-01).",
      excerpt:
        "Hoàn tất 100% Mốc 1 đúng tiến độ trước khi lắp cáp; toàn bộ 4 tài liệu chứng từ vật liệu và thí nghiệm đã công khai.",
      body: [
        "Hố móng neo hai bờ được đào sâu xuống tầng đá cứng và đổ bê tông liên tục bảo đảm liền khối. Mẫu bê tông gửi phòng thí nghiệm đều vượt cường độ thiết kế.",
        "Toàn bộ 110.000.000 ₫ của Mốc 1 (mã GV-DEMO-307) đã khớp hoàn toàn với hóa đơn xi măng, sắt thép và biên bản nghiệm thu.",
      ],
    },
    {
      id: "upd-nc-1",
      number: 1,
      publishedAt: "2026-10-18T05:30:00Z",
      authorName: "Nguyễn Hoài Thu",
      authorRole: "Phụ trách tài chính Hội Cựu Sinh Viên Xây Cầu",
      title: "Tập đoàn Vật liệu Kết cấu hoàn tất đối ứng 1:1 trị giá 100.000.000 ₫",
      caption: "Bút toán GV-DEMO-306 xác nhận khoản tài trợ đối ứng 100 triệu đồng cho hạng mục cáp thép chịu lực.",
      excerpt:
        "Khoản tài trợ đối ứng 1:1 đã vào thẳng tài khoản chiến dịch và được hạch toán tách bạch khỏi 215.000.000 ₫ đóng góp của cộng đồng.",
      body: [
        "Nhờ sự hưởng ứng mạnh mẽ từ Câu lạc bộ Kỹ sư Cầu đường, Nhóm Kiến trúc sư Tình nguyện và cựu sinh viên khóa K54, chiến dịch đã kích hoạt trọn vẹn gói đối ứng 100.000.000 ₫ đợt 1.",
        "Bạn có thể lọc riêng mục Tài trợ đối ứng 1:1 trong tab Sao kê & Đối soát để kiểm chứng trực tiếp mã GV-DEMO-306.",
      ],
    },
  ],
  faqs: [
    {
      id: "faq-nc-1",
      question: "Cầu treo dài 48m chịu được tải trọng bao nhiêu và xe máy có đi qua được không?",
      answer:
        "Cầu được thiết kế cho người đi bộ, xe máy chở nông sản và xe đạp điện lưu thông an toàn một chiều với tải trọng phân bố tiêu chuẩn dân sinh 300 kg/m² và độ rộng thông thủy 1,6m. Trước khi bàn giao sẽ có biên bản thử tải công khai.",
    },
    {
      id: "faq-nc-2",
      question: "Còn thiếu 35.000.000 ₫ so với mục tiêu 350 triệu thì công trình có bị dừng không?",
      answer:
        "Không. Với 315.000.000 ₫ đã thực nhận (90%), toàn bộ kết cấu chính (móng, trụ, cáp chủ, dầm và sàn) đã đủ kinh phí thi công. Phần 35.000.000 ₫ cuối cùng dùng để hoàn thiện lan can phụ, sơn phản quang và lắp đèn năng lượng mặt trời hai đầu cầu (đang có đợt mô phỏng đối ứng 1:1).",
    },
    {
      id: "faq-nc-3",
      question: "Vì sao nhóm dùng thép mạ kẽm nhúng nóng thay vì sơn chống rỉ thông thường?",
      answer:
        "Bản Nậm Păm có sương mù dày và độ ẩm cao quanh năm; sơn thường chỉ bền 2–3 năm sẽ bong tróc. Mạ kẽm nhúng nóng tăng chi phí ban đầu khoảng 12% nhưng giúp dầm cầu chống ăn mòn bền bỉ 15–20 năm, giảm gánh nặng bảo trì cho bà con.",
    },
    {
      id: "faq-nc-4",
      question: "Người ủng hộ có thể xem chứng chỉ kiểm định cáp thép và phiếu nén bê tông không?",
      answer:
        "Có. Toàn bộ chứng chỉ kiểm định lực kéo cáp thép (Mốc 2, CT-NC-02) và phiếu nén mẫu bê tông (Mốc 1, CT-NC-01) đều được liệt kê trong tab Giải ngân & Chứng từ và đối chiếu trực tiếp với từng bút toán chi trên sao kê.",
    },
    {
      id: "faq-nc-5",
      question: "Giao dịch 5.000.000 ₫ quên ghi mã GV-DEMO-310 có được tính vào tiến độ không?",
      answer:
        "Có. Hệ thống vẫn cộng đủ 5.000.000 ₫ vào tổng nguồn lực 315.000.000 ₫ và gắn nhãn Cần đối soát công khai để minh bạch tuyệt đối, không bỏ sót bất kỳ khoản chuyển khoản nào vào tài khoản chiến dịch.",
    },
  ],
  comments: [
    {
      id: "cmt-nc-1",
      authorName: "Câu lạc bộ Kỹ sư Cầu đường",
      badgeLabel: "Top ủng hộ cộng đồng",
      amountVnd: 65_000_000,
      postedAt: "2026-09-20T03:30:00Z",
      body: "Anh em kỹ sư cầu đường ủng hộ hết mình thiết kế mố neo vào đá gốc và cáp phi 28 có chứng chỉ lực kéo. Làm cầu vùng cao cứ đặt an toàn kết cấu lên số 1!",
      reply: {
        authorName: "Kỹ sư Phạm Quốc Dũng",
        authorRole: "Hội Cựu Sinh Viên Xây Cầu",
        postedAt: "2026-09-20T06:00:00Z",
        body: "Cảm ơn CLB Kỹ sư Cầu đường đã tiếp sức mở màn 65 triệu! Đội thi công đã hoàn thành móng trụ đạt mác và kéo xong cáp chủ đúng thiết kế rồi ạ.",
      },
    },
    {
      id: "cmt-nc-2",
      authorName: "Nhóm Kiến trúc sư Tình nguyện",
      badgeLabel: "Nhóm đồng hành",
      amountVnd: 55_000_000,
      postedAt: "2026-09-28T10:00:00Z",
      body: "Rất ưng chi tiết lưới lan can cao 1,1m mắt nhỏ cho các em tiểu học. Chúc cây cầu sớm thử tải và kịp thông cầu trước Tết!",
    },
    {
      id: "cmt-nc-3",
      authorName: "Hội Cựu Sinh Viên Khóa K54",
      badgeLabel: "Người ủng hộ",
      amountVnd: 45_000_000,
      postedAt: "2026-10-05T04:10:00Z",
      body: "K54 góp một nhịp cáp treo cho Nậm Păm. Có thêm doanh nghiệp đối ứng 1:1 100 triệu đồng thấy tiến độ đi nhanh hẳn.",
    },
    {
      id: "cmt-nc-4",
      authorName: "Đặng Thu Trang",
      badgeLabel: "Người ủng hộ",
      amountVnd: 25_000_000,
      postedAt: "2026-10-10T07:15:00Z",
      body: "Xem phiếu nén bê tông và hóa đơn cáp thép gắn rõ từng mã chứng từ thấy tin tưởng tuyệt đối. Mong sớm đạt đủ 100% để lắp thêm đèn năng lượng mặt trời hai đầu cầu.",
    },
    {
      id: "cmt-nc-5",
      authorName: "Bùi Quang Minh",
      badgeLabel: "Người ủng hộ",
      amountVnd: 20_000_000,
      postedAt: "2026-10-14T09:00:00Z",
      body: "Chúc đội kỹ sư giữ an toàn tuyệt đối trong giai đoạn lắp sàn thép và thử tải!",
      reply: {
        authorName: "Kỹ sư Phạm Quốc Dũng",
        authorRole: "Hội Cựu Sinh Viên Xây Cầu",
        postedAt: "2026-10-14T11:20:00Z",
        body: "Cảm ơn anh Minh nhiều ạ! Nhóm sẽ đăng đầy đủ biên bản thử tải trong Cập nhật #5 ngay khi hoàn tất.",
      },
    },
  ],
}

/* -------------------------------------------------------------------------- */
/* Project 4: Ánh sáng học đường — Phẫu thuật mắt (give, 100%, tổng kết NĐ93) */
/* -------------------------------------------------------------------------- */

const ANH_SANG_SIMULATOR_MATCH: PublicCampaignSponsorMatch = {
  id: "demo-match-anh-sang-sim",
  campaign_id: "demo-campaign-anh-sang",
  sponsor_name: "Đối tác Y tế Cộng đồng (Mô phỏng CSR đợt tiếp theo)",
  sponsor_tagline: "Chiến dịch đợt 1 đã hoàn tất 100% — thử mô phỏng mức đối ứng 1:1 cho đợt mở rộng",
  sponsor_website_url: null,
  sponsor_logo_url: null,
  ratio_num: 1,
  ratio_den: 1,
  match_cap_vnd: 40_000_000,
  starts_at: "2026-11-01T01:00:00Z",
  ends_at: "2026-12-31T16:59:59Z",
  status: "active",
  eligible_community_vnd: 0,
  matched_commitment_vnd: 0,
  remaining_cap_vnd: 40_000_000,
  verified_amount_vnd: null,
  eligible_at_fulfillment_vnd: null,
  fulfilled_at: null,
  settlement_booked_at: null,
}

const ANH_SANG_CAMPAIGN: DemoCampaignDataset = {
  overview: {
    slug: "anh-sang-hoc-duong",
    type: "give",
    categoryLabel: "Y tế cộng đồng",
    title: "Ánh sáng học đường: Phẫu thuật mắt cho trẻ em vùng sâu (Dự án mẫu)",
    shortTitle: "Ánh sáng học đường: Phẫu thuật mắt cho trẻ em vùng sâu (Dự án mẫu)",
    summary:
      "Hoàn thành khám sàng lọc cho 600 em nhỏ và phẫu thuật mắt miễn phí cho 24 trẻ em vùng sâu; đã giải ngân 100% và công bố Hồ sơ tổng kết Nghị định 93.",
    badgeHighlight: "Đã tổng kết NĐ93",
    daysRemainingLabel: "Đã kết thúc",
    hasSponsorMatch: false,
    hasDecree93Dossier: true,
    organizerName: "Quỹ Y Tế Cộng Đồng",
    organizerKindLabel: "Quỹ y tế xã hội đã xác minh",
    locationLabel: "Các huyện vùng sâu Tây Nguyên",
    periodLabel: "01/08/2026 – 10/11/2026",
    lastStatementAt: "2026-11-12T08:00:00Z",
    goalVnd: 180_000_000,
    communityRaisedVnd: 180_000_000,
    communityMatchedVnd: 180_000_000,
    communityUnmatchedVnd: 0,
    sponsorMatchedVnd: 0,
    totalResourcesVnd: 180_000_000,
    disbursedVnd: 180_000_000,
    remainingVnd: 0,
    supportersCount: 112,
    unexplainedOutCount: 0,
    needsReviewCount: 0,
    evidenceDocumentCount: 11,
  },
  bankAccount: {
    ...DEMO_BANK_ACCOUNT,
    sampleTransferMemo: "GV-DEMO-409",
  },
  sponsorMatches: [ANH_SANG_SIMULATOR_MATCH],
  simulatorMatch: ANH_SANG_SIMULATOR_MATCH,
  fulfilledSponsorMatch: null,
  rewardTiers: [],
  statementRows: [
    {
      id: "demo-as-08",
      refCode: "GV-DEMO-408",
      bookedAt: "2026-11-10T06:00:00Z",
      direction: "out",
      category: "disbursement",
      reconciliationStatus: "reconciled",
      amountVnd: 27_000_000,
      counterpartyLabel: "Trung tâm Nhãn khoa Cộng đồng (Minh họa)",
      memo: "GV-DEMO-408 CHI TAI KHAM KINH THUOC VA TONG KET MOC 3",
      milestoneId: "ms-as-3",
      voucherCode: "CT-AS-03",
      auditNote: "Hoàn tất quyết toán đợt cuối, tồn quỹ về 0 ₫ và khóa sổ Hồ sơ tổng kết Nghị định 93 (minh họa).",
    },
    {
      id: "demo-as-07",
      refCode: "GV-DEMO-407",
      bookedAt: "2026-10-18T03:30:00Z",
      direction: "out",
      category: "disbursement",
      reconciliationStatus: "reconciled",
      amountVnd: 117_000_000,
      counterpartyLabel: "Bệnh viện Chuyên khoa Mắt Khu vực (Minh họa)",
      memo: "GV-DEMO-407 CHI PHAU THUAT MAT CHO 24 TRE EM MOC 2",
      milestoneId: "ms-as-2",
      voucherCode: "CT-AS-02",
      auditNote: "Khớp 100% bảng kê viện phí phẫu thuật mắt 24 bệnh nhi và hóa đơn bệnh viện (minh họa).",
    },
    {
      id: "demo-as-06",
      refCode: "GV-DEMO-406",
      bookedAt: "2026-09-12T04:10:00Z",
      direction: "out",
      category: "disbursement",
      reconciliationStatus: "reconciled",
      amountVnd: 36_000_000,
      counterpartyLabel: "Đoàn Bác sĩ Khám sàng lọc Lưu động (Mẫu)",
      memo: "GV-DEMO-406 CHI KHAM SANG LOC 600 HOC SINH MOC 1",
      milestoneId: "ms-as-1",
      voucherCode: "CT-AS-01",
      auditNote: "Khớp chứng từ vật tư khám mắt, chi phí vận chuyển thiết bị đo khúc xạ tại 6 điểm trường (minh họa).",
    },
    {
      id: "demo-as-05",
      refCode: "GV-DEMO-405",
      bookedAt: "2026-09-05T10:00:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 20_000_000,
      counterpartyLabel: "Trần Thị Minh Châu (Minh họa)",
      memo: "GV-DEMO-405 TRAN THI MINH CHAU ANH SANG HOC DUONG",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động qua mã ủng hộ GV-DEMO-405.",
    },
    {
      id: "demo-as-04",
      refCode: "GV-DEMO-404",
      bookedAt: "2026-08-29T08:15:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 30_000_000,
      counterpartyLabel: "Nhóm Bác sĩ Trẻ Thiện nguyện (Minh họa)",
      memo: "GV-DEMO-404 BAC SI TRE UNG HO PHAU THUAT MAT",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động qua mã ủng hộ GV-DEMO-404.",
    },
    {
      id: "demo-as-03",
      refCode: "GV-DEMO-403",
      bookedAt: "2026-08-22T07:40:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 38_000_000,
      counterpartyLabel: "Nguyễn Đức Thịnh (Minh họa)",
      memo: "GV-DEMO-403 NGUYEN DUC THINH UNG HO TRE EM",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động qua mã ủng hộ GV-DEMO-403.",
    },
    {
      id: "demo-as-02",
      refCode: "GV-DEMO-402",
      bookedAt: "2026-08-14T05:25:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 42_000_000,
      counterpartyLabel: "Cộng đồng Cựu học sinh Chuyên (Nhóm mẫu)",
      memo: "GV-DEMO-402 CUU HOC SINH GOP ANH SANG HOC DUONG",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động qua mã ủng hộ GV-DEMO-402.",
    },
    {
      id: "demo-as-01",
      refCode: "GV-DEMO-401",
      bookedAt: "2026-08-04T03:00:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 50_000_000,
      counterpartyLabel: "Hội Dược sĩ Cộng đồng (Nhóm mẫu)",
      memo: "GV-DEMO-401 HOI DUOC SI UNG HO PHAU THUAT MAT",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động qua mã ủng hộ GV-DEMO-401.",
    },
  ],
  milestones: [
    {
      id: "ms-as-1",
      order: 1,
      title: "Mốc 1: Khám sàng lọc thị lực cho 600 học sinh",
      statusLabel: "Đã hoàn thành & quyết toán",
      budgetVnd: 36_000_000,
      disbursedVnd: 36_000_000,
      shareOfDisbursedPercent: 20,
      progressPercent: 100,
      summary: "Tổ chức 6 điểm khám lưu động, lập hồ sơ bệnh án ban đầu và chọn lọc 24 trường hợp cần phẫu thuật mắt.",
      proof: {
        id: "proof-as-1",
        voucherCode: "CT-AS-01",
        issuedAt: "2026-09-12T04:10:00Z",
        vendorName: "Đoàn Bác sĩ Khám sàng lọc Lưu động (Mẫu)",
        summary: "Hóa đơn vật tư y tế tiêu hao và báo cáo kết quả khám sàng lọc 600 em nhỏ (Chứng từ minh họa).",
        amountVnd: 36_000_000,
        evidenceLabel: "Chứng từ minh họa · 3 tài liệu (Hóa đơn vật tư, Danh sách ca khám, Xác nhận địa phương)",
        documentCount: 3,
        statementRefCode: "GV-DEMO-406",
      },
    },
    {
      id: "ms-as-2",
      order: 2,
      title: "Mốc 2: Phẫu thuật & điều trị mắt cho 24 em nhỏ",
      statusLabel: "Đã hoàn thành & quyết toán",
      budgetVnd: 117_000_000,
      disbursedVnd: 117_000_000,
      shareOfDisbursedPercent: 65,
      progressPercent: 100,
      summary:
        "Chi trả trọn gói phẫu thuật mắt, thủy tinh thể nhân tạo và chi phí đi lại ăn ở cho 24 em nhỏ cùng phụ huynh.",
      proof: {
        id: "proof-as-2",
        voucherCode: "CT-AS-02",
        issuedAt: "2026-10-18T03:30:00Z",
        vendorName: "Bệnh viện Chuyên khoa Mắt Khu vực (Minh họa)",
        summary: "Hóa đơn viện phí tập trung và biên bản bàn giao xuất viện (đã ẩn thông tin riêng tư bệnh nhi).",
        amountVnd: 117_000_000,
        evidenceLabel: "Chứng từ minh họa · 5 tài liệu (Hóa đơn bệnh viện, Bảng kê ca mổ, Biên bản xác nhận)",
        documentCount: 5,
        statementRefCode: "GV-DEMO-407",
      },
    },
    {
      id: "ms-as-3",
      order: 3,
      title: "Mốc 3: Tái khám, cấp kính thuốc & tổng kết Nghị định 93",
      statusLabel: "Đã hoàn thành 100%",
      budgetVnd: 27_000_000,
      disbursedVnd: 27_000_000,
      shareOfDisbursedPercent: 15,
      progressPercent: 100,
      summary:
        "Tái khám thị lực sau 30 ngày, cấp kính thuốc cho 85 em bị tật khúc xạ và công bố báo cáo tổng kết NĐ93.",
      proof: {
        id: "proof-as-3",
        voucherCode: "CT-AS-03",
        issuedAt: "2026-11-10T06:00:00Z",
        vendorName: "Trung tâm Nhãn khoa Cộng đồng (Minh họa)",
        summary: "Hóa đơn kính thuốc, phiếu tái khám và biên bản đóng sổ chiến dịch về 0 ₫ (Chứng từ minh họa).",
        amountVnd: 27_000_000,
        evidenceLabel: "Chứng từ minh họa · 3 tài liệu (Hóa đơn kính, Báo cáo tái khám, Biên bản quyết toán)",
        documentCount: 3,
        statementRefCode: "GV-DEMO-408",
      },
    },
  ],
  dossier: {
    decreeReference: "Nghị định 93/2021/NĐ-CP",
    dossierCode: "HS-93-DEMO-2026-AS04",
    generatedAt: "2026-11-12T08:10:00Z",
    campaignScope:
      "Khám sàng lọc thị lực, phẫu thuật mắt cho 24 trẻ em vùng sâu và cấp kính thuốc học đường (kịch bản minh họa đã tổng kết 100%).",
    receivingAccountNote:
      "Tài khoản tiếp nhận riêng biệt (DEMO-93-GIVE-2026 tại Ngân hàng Minh họa) đã đối soát đủ 100% thu – chi và khóa sổ về 0 ₫.",
    sponsorSectionTitle: "Mục 2.1 — Xác nhận nguồn thu cộng đồng 100%",
    sponsorSectionSummary:
      "Toàn bộ 180.000.000 ₫ đến từ 112 lượt đóng góp trực tiếp của cộng đồng, khớp mã 100% (0 giao dịch thiếu mã, 0 khoản chi chưa giải trình).",
    remainingBalancePlan:
      "Số dư tồn quỹ bằng 0 ₫. Toàn bộ 180.000.000 ₫ đã được giải ngân đúng mục đích kèm 11 tài liệu chứng từ công khai (minh họa).",
    legalDisclaimer:
      "Đây là mẫu hồ sơ minh họa cấu trúc tổng kết theo tinh thần Nghị định 93/2021/NĐ-CP trên Give.vn. Give.vn không thu hộ và không giữ tiền.",
  },
  storySections: [
    {
      id: "boi-canh",
      tocLabel: "Thị lực trẻ vùng sâu",
      heading: "Hành trình mang lại ánh sáng học đường cho trẻ em vùng sâu Tây Nguyên",
      paragraphs: [
        "Tại nhiều xã vùng sâu Tây Nguyên, trẻ em bị đục thủy tinh thể bẩm sinh, lác nặng hoặc tật khúc xạ cao thường không được phát hiện sớm vì gia đình cách bệnh viện chuyên khoa mắt hơn 100 km. Nhiều em phải ngồi bàn đầu nhưng vẫn không nhìn rõ chữ trên bảng, dần mất tự tin và bỏ học.",
        "Từ tháng 08 đến tháng 11/2026, Quỹ Y Tế Cộng Đồng đã phối hợp với đoàn bác sĩ nhãn khoa tình nguyện triển khai trọn vẹn chu trình từ khám sàng lọc tại trường, phẫu thuật miễn phí đến tái khám và cấp kính thuốc học đường.",
      ],
      highlights: [
        { label: "Khám sàng lọc", value: "600 học sinh tại 6 điểm trường" },
        { label: "Phẫu thuật thành công", value: "24 bệnh nhi (tài trợ trọn gói)" },
        { label: "Kính thuốc học đường", value: "85 cặp kính đo cắt đúng độ" },
      ],
      quote: {
        text: "Sau tháo băng 1 tuần, cháu bảo lần đầu tiên nhìn rõ nét phấn trắng của cô giáo ở cuối bảng. Cả nhà mừng rơi nước mắt.",
        attribution: "Phụ huynh bệnh nhi 8 tuổi — ghi nhận tái khám sau 30 ngày (đã ẩn danh theo chuẩn bảo vệ trẻ em)",
      },
    },
    {
      id: "sang-loc",
      tocLabel: "Khám 600 em nhỏ",
      heading: "Mốc 1: Tổ chức 6 điểm khám lưu động đo khúc xạ và lập hồ sơ bệnh án",
      paragraphs: [
        "Đoàn bác sĩ mang máy đo khúc xạ tự động, đèn khe cầm tay và bảng thị lực tới tận 6 điểm trường vùng sâu trong 4 ngày liên tục. Toàn bộ 600 em học sinh được kiểm tra thị lực cơ bản, lập phiếu theo dõi và tư vấn chăm sóc mắt cho phụ huynh.",
        "Qua sàng lọc, hội đồng chuyên môn xác định 24 trường hợp cần can thiệp phẫu thuật sớm để tránh nhược thị vĩnh viễn và 85 em cần đeo kính thuốc điều chỉnh tật khúc xạ.",
      ],
    },
    {
      id: "phau-thuat",
      tocLabel: "24 ca phẫu thuật",
      heading: "Mốc 2: Tài trợ trọn gói viện phí, thủy tinh thể và ăn ở cho 24 gia đình",
      paragraphs: [
        "Mốc 2 chiếm 65% ngân sách (117.000.000 ₫), bao gồm chi phí phẫu thuật tại Bệnh viện Chuyên khoa Mắt Khu vực, thủy tinh thể nhân tạo đạt chuẩn, thuốc sau mổ và toàn bộ tiền xe đi lại, ăn ở cho 24 em nhỏ cùng bố mẹ đi chăm sóc.",
        "Nhờ chuyển khoản viện phí tập trung thẳng từ tài khoản chiến dịch sang bệnh viện (mã GV-DEMO-407), gia đình các em không phải ứng trước bất kỳ khoản tiền nào và chứng từ hóa đơn được đối soát trọn vẹn 100%.",
      ],
    },
    {
      id: "quyet-toan",
      tocLabel: "Khóa sổ 0 ₫ NĐ 93",
      heading: "Hoàn tất 100% mục tiêu, khóa sổ tồn quỹ 0 ₫ và 11 tài liệu chứng từ",
      paragraphs: [
        "Chiến dịch nhận đủ 180.000.000 ₫ từ 112 lượt đóng góp cộng đồng với tỷ lệ khớp mã 100% (0 giao dịch thiếu mã, 0 khoản chi chưa giải trình). Sau khi hoàn tất Mốc 3 tái khám 30 ngày và trao 85 cặp kính thuốc (27.000.000 ₫, mã CT-AS-03), số dư tài khoản chính thức về 0 ₫.",
        "Toàn bộ 11 chứng từ đã được ẩn thông tin nhận diện cá nhân của trẻ em nhằm bảo vệ quyền riêng tư bệnh nhi nhưng vẫn giữ nguyên số hóa đơn, số tiền và xác nhận của bệnh viện trong Hồ sơ tổng kết Nghị định 93.",
      ],
      highlights: [
        { label: "Tổng thu – chi", value: "180.000.000 ₫ / 180.000.000 ₫" },
        { label: "Tồn quỹ cuối kỳ", value: "0 ₫ (đã khóa sổ tổng kết)" },
        { label: "Hồ sơ chứng từ", value: "11 tài liệu · 100% khớp sao kê" },
      ],
    },
  ],
  updates: [
    {
      id: "upd-as-4",
      number: 4,
      publishedAt: "2026-11-10T08:00:00Z",
      authorName: "BS. Trần Quốc Việt",
      authorRole: "Giám đốc chuyên môn Quỹ Y Tế Cộng Đồng",
      title: "Khóa sổ tồn quỹ về 0 ₫ — Công bố Hồ sơ tổng kết Nghị định 93/2021",
      caption: "Biên bản quyết toán Mốc 3 và tổng hợp 11 tài liệu chứng từ khép lại chiến dịch (CT-AS-03).",
      excerpt:
        "24 em nhỏ tái khám sau 30 ngày đều phục hồi thị lực tốt; đã trao đủ 85 cặp kính thuốc và hoàn tất quyết toán 180.000.000 ₫.",
      body: [
        "Ngày 10/11/2026, chiến dịch Ánh sáng học đường chính thức hoàn thành toàn bộ 3 mốc với tổng chi 180.000.000 ₫ khớp chính xác 100% tổng thu 180.000.000 ₫ từ 112 lượt cộng đồng.",
        "Người ủng hộ có thể xem và in trọn bộ Hồ sơ tổng kết Nghị định 93 (mã HS-93-DEMO-2026-AS04) ngay tại tab Hồ sơ NĐ 93.",
      ],
    },
    {
      id: "upd-as-3",
      number: 3,
      publishedAt: "2026-10-18T07:00:00Z",
      authorName: "BS. Trần Quốc Việt",
      authorRole: "Giám đốc chuyên môn Quỹ Y Tế Cộng Đồng",
      title: "24 bệnh nhi hoàn tất phẫu thuật mắt an toàn và xuất viện về nhà",
      caption: "Hóa đơn viện phí tập trung và biên bản bàn giao xuất viện đã ẩn danh bảo vệ trẻ em (CT-AS-02).",
      excerpt:
        "Cả 24 ca mổ đều thuận lợi không biến chứng; thanh toán 117.000.000 ₫ trực tiếp cho Bệnh viện Chuyên khoa Mắt Khu vực (GV-DEMO-407).",
      body: [
        "Trong 2 đợt mổ liên tiếp đầu tháng 10, ekip nhãn khoa đã phẫu thuật thành công cho tất cả 24 em nhỏ. Mỗi em được cấp đầy đủ thuốc nhỏ mắt hậu phẫu và lịch tái khám sau 30 ngày.",
        "Bút toán 117.000.000 ₫ cùng 5 chứng từ viện phí đã được công khai trong tab Giải ngân & Chứng từ.",
      ],
    },
    {
      id: "upd-as-2",
      number: 2,
      publishedAt: "2026-09-12T06:00:00Z",
      authorName: "BS. Trần Quốc Việt",
      authorRole: "Giám đốc chuyên môn Quỹ Y Tế Cộng Đồng",
      title: "Hoàn thành khám sàng lọc 600 học sinh tại 6 điểm trường vùng sâu",
      caption: "Báo cáo khám lưu động và hóa đơn vật tư y tế tiêu hao Mốc 1 trị giá 36.000.000 ₫ (CT-AS-01).",
      excerpt:
        "Đã lập hồ sơ thị lực cho 600 em nhỏ, chọn lọc 24 trường hợp chỉ định phẫu thuật và 85 em cần cấp kính thuốc học đường.",
      body: [
        "Đoàn bác sĩ lưu động đã vượt hơn 340 km đường đèo để khám mắt trực tiếp cho học sinh ở 6 xã vùng sâu. Danh sách 24 ca phẫu thuật đã được chuyển thẳng về bệnh viện tuyến khu vực để xếp lịch mổ sớm nhất.",
        "Chứng từ Mốc 1 (36.000.000 ₫, mã GV-DEMO-406) đã hoàn tất đối soát.",
      ],
    },
    {
      id: "upd-as-1",
      number: 1,
      publishedAt: "2026-09-05T11:00:00Z",
      authorName: "Nguyễn Mai Hương",
      authorRole: "Điều phối tài chính Quỹ Y Tế Cộng Đồng",
      title: "Cán mốc 100% mục tiêu 180.000.000 ₫ với 112 lượt ủng hộ khớp mã tuyệt đối",
      caption: "100% giao dịch vào tài khoản chiến dịch đều khớp tự động mã GV-DEMO, không có giao dịch thiếu mã.",
      excerpt:
        "Chỉ sau 5 tuần vận động, cộng đồng đã góp đủ 180.000.000 ₫ giúp Quỹ triển khai trọn vẹn cả 3 mốc khám, mổ và cấp kính.",
      body: [
        "Cảm ơn Hội Dược sĩ Cộng đồng, Cộng đồng Cựu học sinh Chuyên, Nhóm Bác sĩ Trẻ Thiện nguyện cùng hơn 100 cá nhân đã chung tay vì thị lực của trẻ em vùng sâu.",
        "Tài khoản chiến dịch đã chốt tiếp nhận ở mức 180.000.000 ₫ và tập trung toàn lực cho giải ngân 3 mốc y tế.",
      ],
    },
  ],
  faqs: [
    {
      id: "faq-as-1",
      question: "Vì sao bảng kê chứng từ bệnh viện ẩn tên và ảnh cận mặt của 24 em nhỏ?",
      answer:
        "Để tuân thủ chuẩn bảo vệ quyền riêng tư trẻ em và hồ sơ y tế, Quỹ Y Tế Cộng Đồng chỉ công khai mã hồ sơ bệnh án đã mã hóa, tổng số ca phẫu thuật, hóa đơn tài chính của bệnh viện và biên bản xác nhận địa phương — tuyệt đối không công khai thông tin nhạy cảm của trẻ em lên mạng.",
    },
    {
      id: "faq-as-2",
      question: "Làm sao kiểm chứng chiến dịch đã thật sự giải ngân hết 100% và tồn quỹ bằng 0 ₫?",
      answer:
        "Bạn có thể đối chiếu tổng 5 dòng tiền vào (180.000.000 ₫) trừ 3 dòng chi giải ngân (36 + 117 + 27 = 180.000.000 ₫) ngay trong tab Sao kê & Đối soát và bảng tổng hợp ở tab Hồ sơ NĐ 93. Kết quả tồn quỹ bằng đúng 0 ₫.",
    },
    {
      id: "faq-as-3",
      question: "Các em nhỏ sau phẫu thuật có được theo dõi thị lực tiếp không?",
      answer:
        "Có. Mốc 3 đã bao gồm tái khám sau 30 ngày và cấp kính hỗ trợ nếu cần. Sau khi kết thúc chiến dịch, hồ sơ các em được bàn giao về trạm y tế xã và khoa mắt tuyến huyện để theo dõi định kỳ 6 tháng/lần.",
    },
    {
      id: "faq-as-4",
      question: "Chiến dịch đã kết thúc vậy vì sao vẫn có công cụ mô phỏng ở tab Đối ứng 1:1?",
      answer:
        "Vì đây là Dự án mẫu trên trang trải nghiệm Give.vn, công cụ mô phỏng được giữ sẵn để bạn có thể hình dung kịch bản mở rộng Đợt 2 (tất cả thao tác mô phỏng chỉ chạy trong bộ nhớ trình duyệt và không ảnh hưởng dữ liệu thật).",
    },
  ],
  comments: [
    {
      id: "cmt-as-1",
      authorName: "Hội Dược sĩ Cộng đồng",
      badgeLabel: "Top ủng hộ",
      amountVnd: 50_000_000,
      postedAt: "2026-08-04T04:00:00Z",
      body: "Rất trân trọng cách Quỹ vừa minh bạch 100% hóa đơn bệnh viện vừa tôn trọng quyền riêng tư, không đưa hình ảnh nhạy cảm của các bé lên mạng để kêu gọi.",
      reply: {
        authorName: "BS. Trần Quốc Việt",
        authorRole: "Quỹ Y Tế Cộng Đồng",
        postedAt: "2026-08-04T06:30:00Z",
        body: "Cảm ơn Hội Dược sĩ Cộng đồng! Đó cũng là nguyên tắc y đức mà Quỹ luôn giữ xuyên suốt các chương trình y tế trẻ em.",
      },
    },
    {
      id: "cmt-as-2",
      authorName: "Cộng đồng Cựu học sinh Chuyên",
      badgeLabel: "Nhóm đồng hành",
      amountVnd: 42_000_000,
      postedAt: "2026-08-14T06:15:00Z",
      body: "Nhìn báo cáo khóa sổ về 0 ₫ với 11 chứng từ đầy đủ thật sự mát lòng. Chúc 24 em nhỏ và 85 em nhận kính mới học tập thật tốt!",
    },
    {
      id: "cmt-as-3",
      authorName: "Nguyễn Đức Thịnh",
      badgeLabel: "Người ủng hộ",
      amountVnd: 38_000_000,
      postedAt: "2026-08-22T08:10:00Z",
      body: "Tài trợ luôn tiền xe và ăn ở cho phụ huynh đi chăm con mổ là điểm rất nhân văn, nhiều gia đình vùng sâu bỏ mổ chỉ vì không có tiền tàu xe.",
    },
    {
      id: "cmt-as-4",
      authorName: "Nhóm Bác sĩ Trẻ Thiện nguyện",
      badgeLabel: "Người ủng hộ",
      amountVnd: 30_000_000,
      postedAt: "2026-08-29T09:00:00Z",
      body: "Nếu Quỹ mở Đợt 2 tại các tỉnh miền Trung, nhóm bác sĩ trẻ rất sẵn lòng đăng ký đi khám lưu động cùng đoàn!",
      reply: {
        authorName: "BS. Trần Quốc Việt",
        authorRole: "Quỹ Y Tế Cộng Đồng",
        postedAt: "2026-11-10T09:15:00Z",
        body: "Tuyệt vời quá! Quỹ sẽ liên hệ nhóm ngay khi chốt khảo sát điểm trường cho kế hoạch đầu năm tới ạ.",
      },
    },
    {
      id: "cmt-as-5",
      authorName: "Trần Thị Minh Châu",
      badgeLabel: "Người ủng hộ",
      amountVnd: 20_000_000,
      postedAt: "2026-09-05T10:45:00Z",
      body: "Đã lưu bản PDF Hồ sơ tổng kết Nghị định 93 để chia sẻ cho nhóm thiện nguyện công ty mình tham khảo chuẩn làm báo cáo.",
    },
  ],
}

/* -------------------------------------------------------------------------- */
/* Project 5: Kỳ Sử Đại Việt — Boardgame lịch sử thời Trần (back, 115%)       */
/* -------------------------------------------------------------------------- */

const KY_SU_CAMPAIGN: DemoCampaignDataset = {
  overview: {
    slug: "ky-su-dai-viet",
    type: "back",
    categoryLabel: "Trò chơi & Văn hóa",
    title: "Kỳ Sử Đại Việt — Boardgame lịch sử tương tác thời Trần (Dự án mẫu)",
    shortTitle: "Kỳ Sử Đại Việt — Boardgame lịch sử tương tác thời Trần (Dự án mẫu)",
    summary:
      "Bộ boardgame chiến thuật tái hiện hào khí Đông A với 120 lá bài vẽ tay và sách khảo cứu lịch sử; vượt 115% mục tiêu với 3 gói quà tri ân minh bạch tiến độ in ấn.",
    badgeHighlight: "3 gói quà tri ân",
    daysRemainingLabel: "Còn 14 ngày",
    hasSponsorMatch: false,
    hasDecree93Dossier: false,
    organizerName: "Nhóm Tác Giả Sử Ký Trẻ",
    organizerKindLabel: "Nhóm tác giả sáng tạo đã xác minh",
    locationLabel: "Hà Nội & TP. Hồ Chí Minh",
    periodLabel: "05/10/2026 – 10/12/2026",
    lastStatementAt: "2026-11-19T14:00:00Z",
    goalVnd: 120_000_000,
    communityRaisedVnd: 138_000_000,
    communityMatchedVnd: 138_000_000,
    communityUnmatchedVnd: 0,
    sponsorMatchedVnd: 0,
    totalResourcesVnd: 138_000_000,
    disbursedVnd: 80_000_000,
    remainingVnd: 58_000_000,
    supportersCount: 165,
    unexplainedOutCount: 0,
    needsReviewCount: 0,
    evidenceDocumentCount: 7,
  },
  bankAccount: {
    ...DEMO_BANK_ACCOUNT,
    sampleTransferMemo: "GV-DEMO-512",
  },
  sponsorMatches: [],
  simulatorMatch: null,
  fulfilledSponsorMatch: null,
  rewardTiers: [
    {
      id: "tier-ks-1",
      title: "Gói Khởi Hành — Bản Tiêu chuẩn",
      amountVnd: 490_000,
      description:
        "1 hộp Kỳ Sử Đại Việt bản tiêu chuẩn (120 lá bài, bản đồ vải, hướng dẫn chơi) + tên trong danh sách tri ân online.",
      backersCount: 92,
      deliveryLabel: "Giao dự kiến: 01/2027",
      limitedSlots: null,
    },
    {
      id: "tier-ks-2",
      title: "Gói Hào Khí Đông A — Bản Đặc biệt + Artbook",
      amountVnd: 950_000,
      description:
        "Hộp bìa cứng ép kim, quân cờ gỗ khắc laser, sách Artbook khảo cứu 96 trang và bộ bài mở rộng độc quyền trên Give.",
      backersCount: 58,
      deliveryLabel: "Giao dự kiến: 01/2027",
      limitedSlots: 100,
    },
    {
      id: "tier-ks-3",
      title: "Gói Tàng Thư — Bộ Sưu tập có chữ ký tác giả",
      amountVnd: 2_500_000,
      description:
        "Trọn bộ Bản Đặc biệt đánh số thứ tự, tranh in mỹ thuật đóng khung có chữ ký nhóm họa sĩ và vé mời buổi chơi thử nghiệm.",
      backersCount: 15,
      deliveryLabel: "Giao dự kiến: 01/2027",
      limitedSlots: 30,
    },
  ],
  statementRows: [
    {
      id: "demo-ks-08",
      refCode: "GV-DEMO-508",
      bookedAt: "2026-11-18T06:20:00Z",
      direction: "out",
      category: "disbursement",
      reconciliationStatus: "reconciled",
      amountVnd: 8_000_000,
      counterpartyLabel: "Đơn vị Bao bì & Vận chuyển Quà tặng Mẫu",
      memo: "GV-DEMO-508 DAT COC HOP CARTON CHONG SOC VA VAN CHUYEN MOC 3",
      milestoneId: "ms-ks-3",
      voucherCode: "CT-KS-03",
      auditNote: "Tạm ứng bao bì bảo vệ hộp game cho 165 đơn quà tri ân (chứng từ minh họa).",
    },
    {
      id: "demo-ks-07",
      refCode: "GV-DEMO-507",
      bookedAt: "2026-11-08T05:10:00Z",
      direction: "out",
      category: "disbursement",
      reconciliationStatus: "reconciled",
      amountVnd: 32_000_000,
      counterpartyLabel: "Xưởng In Ấn Mỹ thuật & Bao bì Sáng tạo (Mẫu)",
      memo: "GV-DEMO-507 CHI KHUON HOP VA IN AN DOT 1 500 BO MOC 2",
      milestoneId: "ms-ks-2",
      voucherCode: "CT-KS-02",
      auditNote: "Đã đối soát hợp đồng in ấn 500 bộ boardgame đợt 1 và ảnh duyệt màu thực tế (minh họa).",
    },
    {
      id: "demo-ks-06",
      refCode: "GV-DEMO-506",
      bookedAt: "2026-10-25T04:00:00Z",
      direction: "out",
      category: "disbursement",
      reconciliationStatus: "reconciled",
      amountVnd: 40_000_000,
      counterpartyLabel: "Nhóm Họa sĩ Minh họa & In Thử Prototype (Mẫu)",
      memo: "GV-DEMO-506 CHI MINH HOA 120 LA BAI VA BAN IN THU MOC 1",
      milestoneId: "ms-ks-1",
      voucherCode: "CT-KS-01",
      auditNote: "Hoàn thành bộ 120 tranh minh họa cổ phục và 20 bộ in thử cho cộng đồng chơi kiểm chứng (minh họa).",
    },
    {
      id: "demo-ks-05",
      refCode: "GV-DEMO-505",
      bookedAt: "2026-11-11T09:30:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 14_000_000,
      counterpartyLabel: "Tổng hợp 28 lượt đồng hành Gói Khởi Hành (Mẫu)",
      memo: "GV-DEMO-505 DONG HANH KY SU DAI VIET DOT 5",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động theo mã cam kết của người đồng hành sau khi dự án đạt 100% mục tiêu.",
    },
    {
      id: "demo-ks-04",
      refCode: "GV-DEMO-504",
      bookedAt: "2026-11-03T11:15:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 18_000_000,
      counterpartyLabel: "Tổng hợp 19 lượt đồng hành Gói Hào Khí Đông A (Mẫu)",
      memo: "GV-DEMO-504 DONG HANH KY SU DAI VIET DOT 4",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động qua mã cam kết GV-DEMO-504.",
    },
    {
      id: "demo-ks-03",
      refCode: "GV-DEMO-503",
      bookedAt: "2026-10-26T08:05:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 26_000_000,
      counterpartyLabel: "Tổng hợp 34 lượt đồng hành Cộng đồng Boardgame (Mẫu)",
      memo: "GV-DEMO-503 DONG HANH KY SU DAI VIET DOT 3",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động qua mã cam kết GV-DEMO-503.",
    },
    {
      id: "demo-ks-02",
      refCode: "GV-DEMO-502",
      bookedAt: "2026-10-18T06:45:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 35_000_000,
      counterpartyLabel: "Tổng hợp 15 lượt đồng hành Gói Tàng Thư (Mẫu)",
      memo: "GV-DEMO-502 DONG HANH GOI TANG THU DOT 2",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động qua mã cam kết GV-DEMO-502.",
    },
    {
      id: "demo-ks-01",
      refCode: "GV-DEMO-501",
      bookedAt: "2026-10-10T03:50:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 45_000_000,
      counterpartyLabel: "Tổng hợp 69 lượt đồng hành Mở bán Sớm (Mẫu)",
      memo: "GV-DEMO-501 DONG HANH MO BAN SOM KY SU DAI VIET",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động qua mã cam kết GV-DEMO-501.",
    },
  ],
  milestones: [
    {
      id: "ms-ks-1",
      order: 1,
      title: "Mốc 1: Minh họa 120 lá bài & bản in thử nghiệm",
      statusLabel: "Đã hoàn thành & có chứng từ",
      budgetVnd: 40_000_000,
      disbursedVnd: 40_000_000,
      shareOfDisbursedPercent: 50,
      progressPercent: 100,
      summary: "Hoàn thiện toàn bộ tranh vẽ lịch sử, cân bằng luật chơi với 80 người chơi thử và chốt file in ấn.",
      proof: {
        id: "proof-ks-1",
        voucherCode: "CT-KS-01",
        issuedAt: "2026-10-25T04:00:00Z",
        vendorName: "Nhóm Họa sĩ Minh họa & In Thử Prototype (Mẫu)",
        summary: "Hợp đồng nghiệm thu bản vẽ minh họa và hóa đơn in 20 bộ thử nghiệm (Chứng từ minh họa).",
        amountVnd: 40_000_000,
        evidenceLabel: "Chứng từ minh họa · 2 tài liệu (Biên bản nghiệm thu file in, Hóa đơn in thử)",
        documentCount: 2,
        statementRefCode: "GV-DEMO-506",
      },
    },
    {
      id: "ms-ks-2",
      order: 2,
      title: "Mốc 2: Làm khuôn hộp, quân cờ gỗ & in ấn đợt 1 (500 bộ)",
      statusLabel: "Đang in ấn hàng loạt",
      budgetVnd: 50_000_000,
      disbursedVnd: 32_000_000,
      shareOfDisbursedPercent: 40,
      progressPercent: 64,
      summary:
        "Đã duyệt bản in màu mẫu tại xưởng và chạy khuôn ép kim hộp cứng; phần còn lại thanh toán khi nhận đủ 500 bộ.",
      proof: {
        id: "proof-ks-2",
        voucherCode: "CT-KS-02",
        issuedAt: "2026-11-08T05:10:00Z",
        vendorName: "Xưởng In Ấn Mỹ thuật & Bao bì Sáng tạo (Mẫu)",
        summary: "Hợp đồng sản xuất 500 bộ, phiếu tạm ứng đợt 1 và biên bản duyệt màu in (Chứng từ minh họa).",
        amountVnd: 32_000_000,
        evidenceLabel: "Chứng từ minh họa · 3 tài liệu (Hợp đồng in ấn, Hóa đơn tạm ứng, Ảnh duyệt màu)",
        documentCount: 3,
        statementRefCode: "GV-DEMO-507",
      },
    },
    {
      id: "ms-ks-3",
      order: 3,
      title: "Mốc 3: Đóng gói & giao quà tri ân tới 165 người đồng hành",
      statusLabel: "Đã đặt bao bì bảo vệ",
      budgetVnd: 30_000_000,
      disbursedVnd: 8_000_000,
      shareOfDisbursedPercent: 10,
      progressPercent: 27,
      summary:
        "Đã đặt hộp carton 5 lớp chống móp góc; tồn quỹ 58.000.000 ₫ chi trả nốt in ấn, Artbook mở rộng và cước giao hàng.",
      proof: {
        id: "proof-ks-3",
        voucherCode: "CT-KS-03",
        issuedAt: "2026-11-18T06:20:00Z",
        vendorName: "Đơn vị Bao bì & Vận chuyển Quà tặng Mẫu",
        summary: "Phiếu đặt cọc hộp carton chống sốc và bảng báo giá giao hàng toàn quốc (Chứng từ minh họa).",
        amountVnd: 8_000_000,
        evidenceLabel: "Chứng từ minh họa · 2 tài liệu (Đơn đặt bao bì, Bảng dự toán vận chuyển)",
        documentCount: 2,
        statementRefCode: "GV-DEMO-508",
      },
    },
  ],
  dossier: {
    decreeReference: "Báo cáo Minh bạch Dự án Sáng tạo Give",
    dossierCode: "HS-BACK-DEMO-2026-KS05",
    generatedAt: "2026-11-19T14:05:00Z",
    campaignScope:
      "Sản xuất và bàn giao bộ boardgame lịch sử Kỳ Sử Đại Việt cho 165 người đồng hành qua 3 gói quà tri ân (kịch bản minh họa).",
    receivingAccountNote:
      "Tài khoản tiếp nhận riêng của dự án (DEMO-93-GIVE-2026 tại Ngân hàng Minh họa). Người đồng hành chỉ chuyển tiền khi dự án đạt 100% mục tiêu.",
    sponsorSectionTitle: "Mục 2.1 — Tiến độ sản xuất & giao quà cho người đồng hành",
    sponsorSectionSummary:
      "Dự án đạt 115% mục tiêu (138.000.000 ₫ / 120.000.000 ₫), mở khóa thêm bản Artbook khảo cứu cho gói Hào Khí Đông A mà không phát sinh phụ phí.",
    remainingBalancePlan:
      "Số dư tồn quỹ sản xuất 58.000.000 ₫ được giữ nguyên trạng cho đợt thanh toán xưởng in khi giao đủ 500 bộ và chi phí vận chuyển tháng 01/2027 (minh họa).",
    legalDisclaimer:
      "Đây là mẫu báo cáo minh bạch dự án sáng tạo minh họa trên Give.vn. Give.vn không thu hộ và không giữ tiền của người đồng hành.",
  },
  storySections: [
    {
      id: "cam-hung",
      tocLabel: "Hào khí Đông A",
      heading: "Kỳ Sử Đại Việt: Đưa chiến công thời Trần lên bàn cờ chiến thuật hiện đại",
      paragraphs: [
        "Kỳ Sử Đại Việt là bộ boardgame chiến thuật lịch sử dành cho 2–4 người chơi (12+, mỗi ván 45–60 phút), tái hiện thế trận thủy – bộ, vận lương và hội nghị Diên Hồng trong ba lần kháng chiến thời Trần. Thay vì học thuộc ngày tháng khô khan, người chơi tự đưa ra quyết định điều quân, đắp lũy và xây dựng lòng dân.",
        "Toàn bộ 120 lá bài nhân vật, binh chủng và sự kiện được nhóm họa sĩ trẻ vẽ tay kết hợp tham vấn tư liệu cổ phục – binh khí Đại Việt thế kỷ XIII, kèm cuốn sách khảo cứu bỏ túi giải thích bối cảnh từng lá bài.",
      ],
      highlights: [
        { label: "Thành phần bộ game", value: "120 lá bài vẽ tay + bản đồ vải" },
        { label: "Thời lượng & độ tuổi", value: "2–4 người chơi · 45–60 phút · 12+" },
        { label: "Mức gọi vốn hiện tại", value: "138.000.000 ₫ (115% mục tiêu)" },
      ],
      quote: {
        text: "Sau 80 lượt chơi thử cùng câu lạc bộ boardgame ở Hà Nội và TP. Hồ Chí Minh, cả nhóm tin rằng lịch sử Việt Nam hoàn toàn có thể hấp dẫn ngang tầm những tựa game chiến thuật quốc tế.",
        attribution: "Trưởng nhóm thiết kế — Nhóm Tác Giả Sử Ký Trẻ (minh họa)",
      },
    },
    {
      id: "thanh-phan",
      tocLabel: "120 lá bài & Artbook",
      heading: "Chất liệu hoàn thiện cao cấp từ bản Tiêu chuẩn tới Bộ Sưu tập Tàng Thư",
      paragraphs: [
        "Lá bài dùng giấy lõi đen 330gsm phủ nhám linen chống trầy, chống chói dưới đèn bàn. Bản đồ chiến trận in trên vải canvas cuộn gọn không nếp gấp, kết hợp quân cờ gỗ khắc laser riêng ở Gói Hào Khí Đông A (950.000 ₫) và Gói Tàng Thư (2.500.000 ₫).",
        "Nhờ cộng đồng đồng hành vượt mốc 115% (138.000.000 ₫ / 120.000.000 ₫), nhóm đã chính thức mở khóa mốc thưởng phụ: tặng kèm sách Artbook khảo cứu 96 trang in màu cho toàn bộ người chọn Gói Hào Khí Đông A mà không thu thêm bất kỳ phụ phí nào.",
      ],
    },
    {
      id: "san-xuat",
      tocLabel: "Ngân sách 500 bộ",
      heading: "Phân bổ minh bạch ngân sách sản xuất 500 bộ đợt 1 & tồn quỹ 58 triệu",
      paragraphs: [
        "Toàn bộ 138.000.000 ₫ cam kết thực nhận của 165 người đồng hành được hạch toán qua tài khoản riêng của dự án và chia thành 3 mốc giải ngân: Mốc 1 minh họa 120 lá bài & in thử 20 bộ (40.000.000 ₫, hoàn tất 100%); Mốc 2 làm khuôn hộp, quân cờ gỗ & in 500 bộ đợt 1 (dự toán 50 triệu, đã chi tạm ứng 32 triệu); Mốc 3 bao bì chống sốc & vận chuyển toàn quốc (dự toán 30 triệu, đã đặt cọc 8 triệu).",
        "Số dư tồn quỹ sản xuất 58.000.000 ₫ (gồm phần dư 18 triệu vượt mục tiêu cho Artbook) đang được bảo toàn nguyên trạng để thanh toán khi xưởng in bàn giao đủ 500 bộ đạt kiểm tra chất lượng.",
      ],
      highlights: [
        { label: "Mốc 1 · Minh họa & in thử", value: "40.000.000 ₫ (đã hoàn tất)" },
        { label: "Mốc 2 · Khuôn & in 500 bộ", value: "32 / 50 triệu (đang in ấn)" },
        { label: "Mốc 3 · Bao bì & giao quà", value: "8 / 30 triệu (đã đặt hộp 5 lớp)" },
      ],
    },
    {
      id: "lich-giao",
      tocLabel: "Lịch giao quà 01/2027",
      heading: "Tiến độ in ấn tại xưởng và lịch đóng gói giao hàng tháng 01/2027",
      paragraphs: [
        "Bản in duyệt màu (color proof) đã được ký chốt tại xưởng ngày 08/11/2026 và dây chuyền ép kim hộp cứng đang chạy song song với khắc laser quân cờ gỗ. Hộp carton 5 lớp chống móp góc đã đặt xong cho toàn bộ 165 đơn tri ân.",
        "Dự kiến tuần 3 tháng 12/2026 sẽ kiểm kê từng hộp thành phẩm, chốt địa chỉ nhận hàng lần cuối và bắt đầu gửi đơn hàng loạt từ ngày 05/01/2027 để người đồng hành kịp nhận trước Tết.",
      ],
    },
    {
      id: "rui-ro",
      tocLabel: "Rủi ro & bảo hành",
      heading: "Quản trị rủi ro in ấn cận Tết và chính sách đổi trả 1-đổi-1",
      paragraphs: [
        "Rủi ro phổ biến nhất của dự án boardgame là lệch màu in giữa bản mẫu với bản hàng loạt hoặc trễ lịch vận chuyển cận Tết. Để phòng ngừa, nhóm đã đặt cọc xưởng in sớm ngay khi vượt 100%, trực tiếp đứng máy ký duyệt màu và dự phòng sẵn 2 tuần đệm trước mốc giao tháng 01/2027.",
        "Mọi bộ game giao tới nếu bị móp góc hộp, thiếu lá bài hay lỗi in ấn sẽ được nhóm gửi bù linh kiện hoặc đổi mới miễn phí trong vòng 14 ngày kể từ khi nhận hàng.",
      ],
    },
  ],
  updates: [
    {
      id: "upd-ks-4",
      number: 4,
      publishedAt: "2026-11-18T08:00:00Z",
      authorName: "Trần Đức Huy",
      authorRole: "Trưởng nhóm Tác Giả Sử Ký Trẻ",
      title: "Đã đặt xong hộp carton 5 lớp chống móp góc — chuẩn bị khóa địa chỉ nhận quà",
      caption: "Đơn đặt bao bì bảo vệ và bảng dự toán cước vận chuyển toàn quốc cho 165 đơn đồng hành (CT-KS-03).",
      excerpt:
        "Tạm ứng 8.000.000 ₫ bao bì chống sốc cho Mốc 3 (GV-DEMO-508); hộp game sẽ được bọc thêm xốp góc trước khi bàn giao đơn vị vận chuyển.",
      body: [
        "Rút kinh nghiệm từ các đợt giao boardgame trước đây, nhóm chọn hộp carton 5 lớp vừa khít kích thước hộp ép kim kèm miếng đệm xốp 4 góc để giảm tối đa rủi ro móp méo trên đường vận chuyển liên tỉnh.",
        "Trong tuần đầu tháng 12, nhóm sẽ gửi email xác nhận lại địa chỉ và số điện thoại nhận hàng cho toàn bộ 165 người đồng hành.",
      ],
    },
    {
      id: "upd-ks-3",
      number: 3,
      publishedAt: "2026-11-08T09:00:00Z",
      authorName: "Nguyễn Minh Khôi",
      authorRole: "Giám đốc mỹ thuật Sử Ký Trẻ",
      title: "Nhật ký duyệt màu tại xưởng in & cận cảnh mẫu quân cờ gỗ khắc laser",
      caption: "Ảnh duyệt màu tờ in thử 120 lá bài và kiểm tra độ sắc nét quân cờ gỗ tại xưởng (CT-KS-02).",
      excerpt:
        "Bản xem trước dành riêng cho người đồng hành: chia sẻ thông số giấy lõi đen 330gsm, mẫu ép kim bìa hộp và lịch chạy máy in 500 bộ.",
      body: [
        "Cả nhóm vừa có một ngày làm việc trực tiếp bên máy in offset cùng kỹ thuật viên xưởng để cân chỉnh lại tông đỏ son và vàng đồng trên lá bài triều Trần, bảo đảm màu lên sâu và giữ chi tiết nét mực tay.",
        "Toàn bộ 32.000.000 ₫ tạm ứng sản xuất đợt 1 (mã GV-DEMO-507) đã đối soát đầy đủ với hợp đồng in ấn 500 bộ và ảnh duyệt màu tại Mốc 2.",
      ],
      audience: "supporters_only",
    },
    {
      id: "upd-ks-2",
      number: 2,
      publishedAt: "2026-11-03T12:00:00Z",
      authorName: "Trần Đức Huy",
      authorRole: "Trưởng nhóm Tác Giả Sử Ký Trẻ",
      title: "Vượt mốc 115% (138.000.000 ₫) — Mở khóa Artbook khảo cứu 96 trang không phụ phí!",
      caption: "165 người đồng hành giúp dự án vượt 18.000.000 ₫ so với mục tiêu 120 triệu ban đầu.",
      excerpt:
        "Phần kinh phí vượt mục tiêu được đưa thẳng vào in màu Artbook khảo cứu cổ phục – trận đánh và nâng cấp hộp bìa cứng ép kim.",
      body: [
        "Cảm ơn 165 người đồng hành đã đưa Kỳ Sử Đại Việt chạm 138.000.000 ₫ khi vẫn còn 14 ngày nữa mới kết thúc đợt gọi vốn!",
        "Đúng như cam kết ở mục stretch goal, toàn bộ người chọn Gói Hào Khí Đông A và Gói Tàng Thư sẽ nhận trọn cuốn Artbook khảo cứu 96 trang in màu miễn phí đi kèm trong hộp.",
      ],
    },
    {
      id: "upd-ks-1",
      number: 1,
      publishedAt: "2026-10-25T06:00:00Z",
      authorName: "Nguyễn Minh Khôi",
      authorRole: "Giám đốc mỹ thuật Sử Ký Trẻ",
      title: "Hoàn tất 120 tranh vẽ tay & nghiệm thu 20 bộ in thử sau 80 lượt chơi kiểm chứng",
      caption: "Biên bản nghiệm thu file in 120 lá bài và hóa đơn in thử 20 bộ prototype (CT-KS-01).",
      excerpt:
        "Khép lại 100% Mốc 1 trị giá 40.000.000 ₫ (GV-DEMO-506); đã điều chỉnh cân bằng 14 lá bài chiến thuật theo góp ý của cộng đồng chơi thử.",
      body: [
        "Qua 4 buổi chơi thử tại Hà Nội và TP. Hồ Chí Minh với 80 người chơi, nhóm đã tinh chỉnh lại chỉ số 14 lá bài để các chiến thuật thủy chiến và vận lương cân bằng hơn ở cả chế độ 2 người lẫn 4 người.",
        "File in hoàn chỉnh đã chốt bàn giao xưởng in, mở đầu cho giai đoạn sản xuất hàng loạt ở Mốc 2.",
      ],
    },
  ],
  faqs: [
    {
      id: "faq-ks-1",
      question: "Cơ chế chỉ chuyển tiền khi đạt 100% mục tiêu của dự án sáng tạo hoạt động ra sao?",
      answer:
        "Trên Give.vn, với dự án sáng tạo (Back), người đồng hành chọn gói quà tri ân và tạo cam kết trước. Chỉ khi dự án đạt đủ 100% mục tiêu (120.000.000 ₫), người đồng hành mới chuyển khoản trực tiếp vào tài khoản dự án theo mã GV…; hiện Kỳ Sử Đại Việt đã vượt 115% nên đang ở giai đoạn sản xuất và công khai sao kê giải ngân.",
    },
    {
      id: "faq-ks-2",
      question: "Ba gói Khởi Hành, Hào Khí Đông A và Tàng Thư khác nhau những gì?",
      answer:
        "Gói Khởi Hành (490.000 ₫) gồm trọn bộ bản tiêu chuẩn 120 lá bài + bản đồ vải; Gói Hào Khí Đông A (950.000 ₫, giới hạn 100 suất) nâng cấp hộp bìa cứng ép kim, quân cờ gỗ khắc laser, bộ bài mở rộng độc quyền và Artbook 96 trang; Gói Tàng Thư (2.500.000 ₫, giới hạn 30 suất) đánh số thứ tự kèm tranh mỹ thuật đóng khung có chữ ký họa sĩ và vé chơi thử cùng tác giả.",
    },
    {
      id: "faq-ks-3",
      question: "Chi phí giao hàng toàn quốc và lịch nhận quà tháng 01/2027 được tính thế nào?",
      answer:
        "Toàn bộ gói quà giao dự kiến từ 05/01/2027 qua đơn vị vận chuyển có mã theo dõi đơn. Gói Hào Khí Đông A và Tàng Thư được miễn phí giao hàng toàn quốc; Gói Khởi Hành đồng giá 30.000 ₫ và đã bao gồm hộp carton 5 lớp chống móp góc.",
    },
    {
      id: "faq-ks-4",
      question: "Nếu hộp game nhận về bị móp góc hoặc thiếu lá bài thì có được đổi trả không?",
      answer:
        "Có. Trong vòng 14 ngày kể từ ngày nhận hàng, chỉ cần gửi ảnh tình trạng kiện hàng cho Nhóm Tác Giả Sử Ký Trẻ, nhóm sẽ gửi bù lá bài/linh kiện hoặc đổi mới 1-đổi-1 hoàn toàn miễn phí.",
    },
    {
      id: "faq-ks-5",
      question: "Người mới chưa từng chơi boardgame chiến thuật có dễ làm quen không?",
      answer:
        "Rất dễ làm quen. Bộ game đi kèm sách hướng dẫn minh họa từng bước và một chế độ chơi khởi động 20 phút cho người mới, đồng thời vẫn giữ đủ chiều sâu chiến thuật cho người chơi lâu năm ở chế độ tiêu chuẩn.",
    },
  ],
  comments: [
    {
      id: "cmt-ks-1",
      authorName: "Lê Anh Tuấn",
      badgeLabel: "Gói Tàng Thư",
      amountVnd: 2_500_000,
      postedAt: "2026-10-18T08:00:00Z",
      body: "Đã chơi thử bản prototype ở Hà Nội và mê ngay cơ chế đắp lũy – vận lương! Đặt luôn Gói Tàng Thư để sưu tập tranh có chữ ký nhóm họa sĩ.",
      reply: {
        authorName: "Trần Đức Huy",
        authorRole: "Nhóm Tác Giả Sử Ký Trẻ",
        postedAt: "2026-10-18T10:15:00Z",
        body: "Cảm ơn anh Tuấn đã góp ý siêu kỹ ở buổi chơi thử! Nhờ phản hồi của anh mà lá bài Hội nghị Diên Hồng đã cân bằng hơn rất nhiều ạ.",
      },
    },
    {
      id: "cmt-ks-2",
      authorName: "Nguyễn Thu Thảo",
      badgeLabel: "Gói Hào Khí Đông A",
      amountVnd: 950_000,
      postedAt: "2026-10-27T09:30:00Z",
      body: "Mình dạy Sử cấp 2, mua gói có Artbook về vừa chơi với bạn vừa dùng tranh cổ phục cho học sinh xem thêm. Rất ưng việc công khai từng hợp đồng xưởng in.",
    },
    {
      id: "cmt-ks-3",
      authorName: "Phạm Minh Nhật",
      badgeLabel: "Gói Hào Khí Đông A",
      amountVnd: 950_000,
      postedAt: "2026-11-04T04:20:00Z",
      body: "Vượt 115% mở khóa Artbook 96 trang không phụ phí quá hời! Mong nhóm giữ đúng hẹn giao tháng 01/2027 để kịp tụ tập chơi dịp Tết.",
      reply: {
        authorName: "Nguyễn Minh Khôi",
        authorRole: "Nhóm Tác Giả Sử Ký Trẻ",
        postedAt: "2026-11-08T10:00:00Z",
        body: "Chào Nhật, xưởng đã duyệt màu xong và chạy in 500 bộ đúng tiến độ rồi nhé! Mình có đăng chi tiết trong Cập nhật #3 dành cho người đồng hành.",
      },
    },
    {
      id: "cmt-ks-4",
      authorName: "Vũ Hải Đăng",
      badgeLabel: "Gói Khởi Hành",
      amountVnd: 490_000,
      postedAt: "2026-11-11T11:00:00Z",
      body: "Thích chi tiết đóng gói hộp carton 5 lớp có đệm góc. Sưu tầm boardgame sợ nhất là hộp bìa cứng bị móp lúc ship.",
    },
    {
      id: "cmt-ks-5",
      authorName: "Đặng Khánh Vy",
      badgeLabel: "Gói Khởi Hành",
      amountVnd: 490_000,
      postedAt: "2026-11-15T14:20:00Z",
      body: "Lần đầu ủng hộ một dự án sáng tạo thấy cả sao kê tiền vào lẫn hóa đơn xưởng in rõ từng đồng như thế này. Chúc Kỳ Sử Đại Việt sớm ra mắt bản mở rộng thời Lý!",
    },
    {
      id: "cmt-ks-6",
      authorName: "Hoàng Bảo Long",
      badgeLabel: "Gói Tàng Thư",
      amountVnd: 2_500_000,
      postedAt: "2026-11-18T12:10:00Z",
      body: "Hóng buổi chơi thử nghiệm giao lưu tác giả cho nhóm Gói Tàng Thư. Mong nhóm thông báo lịch sớm trước 2 tuần để sắp xếp tham dự nhé!",
    },
  ],
}

/* -------------------------------------------------------------------------- */
/* Project 6: Phim tài liệu 4K: Lửa Lò Gốm Chăm Bàu Trúc (back, 80%)          */
/* -------------------------------------------------------------------------- */

const LANG_GOM_CAMPAIGN: DemoCampaignDataset = {
  overview: {
    slug: "lang-gom-cham",
    type: "back",
    categoryLabel: "Phim tài liệu & Di sản",
    title: "Phim tài liệu 4K: Lửa Lò Gốm Chăm Bàu Trúc (Dự án mẫu)",
    shortTitle: "Phim tài liệu 4K: Lửa Lò Gốm Chăm Bàu Trúc (Dự án mẫu)",
    summary:
      "Ghi lại kỹ nghệ nặn gốm không bàn xoay và nung lộ thiên hàng trăm năm của nghệ nhân Chăm Bàu Trúc ở độ phân giải 4K, gồm 2 gói đồng hành bảo tồn di sản.",
    badgeHighlight: "2 gói đồng hành",
    daysRemainingLabel: "Còn 21 ngày",
    hasSponsorMatch: false,
    hasDecree93Dossier: false,
    organizerName: "Xưởng Phim Tài Liệu Độc Lập",
    organizerKindLabel: "Đạo diễn & nhóm làm phim đã xác minh",
    locationLabel: "Làng gốm Bàu Trúc, Ninh Thuận",
    periodLabel: "20/10/2026 – 25/12/2026",
    lastStatementAt: "2026-11-20T11:10:00Z",
    goalVnd: 80_000_000,
    communityRaisedVnd: 64_000_000,
    communityMatchedVnd: 62_000_000,
    communityUnmatchedVnd: 2_000_000,
    sponsorMatchedVnd: 0,
    totalResourcesVnd: 64_000_000,
    disbursedVnd: 40_000_000,
    remainingVnd: 24_000_000,
    supportersCount: 78,
    unexplainedOutCount: 0,
    needsReviewCount: 1,
    evidenceDocumentCount: 5,
  },
  bankAccount: {
    ...DEMO_BANK_ACCOUNT,
    sampleTransferMemo: "GV-DEMO-611",
  },
  sponsorMatches: [],
  simulatorMatch: null,
  fulfilledSponsorMatch: null,
  rewardTiers: [
    {
      id: "tier-lg-1",
      title: "Gói Khán Giả Đồng Hành — Vé chiếu sớm & Tên ở Credit",
      amountVnd: 350_000,
      description:
        "1 vé tham dự buổi công chiếu sớm kèm giao lưu đạo diễn, đường link xem bản 4K trực tuyến và ghi tên ở phần Credit cuối phim.",
      backersCount: 54,
      deliveryLabel: "Giao dự kiến: 02/2027",
      limitedSlots: null,
    },
    {
      id: "tier-lg-2",
      title: "Gói Bảo Tồn Di Sản — Phim 4K + Tác phẩm gốm Bàu Trúc thủ công",
      amountVnd: 1_850_000,
      description:
        "Trọn quyền lợi Gói Khán Giả + 1 bình gốm Chăm nung lộ thiên do nghệ nhân làng Bàu Trúc chế tác thủ công kèm chứng nhận nguồn gốc.",
      backersCount: 24,
      deliveryLabel: "Giao dự kiến: 02/2027",
      limitedSlots: 40,
    },
  ],
  statementRows: [
    {
      id: "demo-lg-07",
      refCode: "GV-DEMO-607",
      bookedAt: "2026-11-20T10:30:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "needs_review",
      amountVnd: 2_000_000,
      counterpartyLabel: "Người đồng hành (quên ghi mã GV-DEMO)",
      memo: "UNG HO PHIM GOM CHAM BAU TRUC",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Thiếu mã cam kết; khoản tiền vẫn công khai trên sao kê và chờ nhóm làm phim xác nhận gói quà.",
    },
    {
      id: "demo-lg-06",
      refCode: "GV-DEMO-606",
      bookedAt: "2026-11-15T08:00:00Z",
      direction: "out",
      category: "disbursement",
      reconciliationStatus: "reconciled",
      amountVnd: 12_000_000,
      counterpartyLabel: "Phòng Dựng & Hòa âm Độc lập (Minh họa)",
      memo: "GV-DEMO-606 CHI HAU KY MAU VA AM THANH DOT 1 MOC 2",
      milestoneId: "ms-lg-2",
      voucherCode: "CT-LG-02",
      auditNote: "Khớp hợp đồng hậu kỳ âm thanh hiện trường và chỉnh màu 4K đợt 1 (minh họa).",
    },
    {
      id: "demo-lg-05",
      refCode: "GV-DEMO-605",
      bookedAt: "2026-11-01T05:45:00Z",
      direction: "out",
      category: "disbursement",
      reconciliationStatus: "reconciled",
      amountVnd: 28_000_000,
      counterpartyLabel: "Đơn vị Thiết bị Quay 4K & Hiện trường Ninh Thuận (Mẫu)",
      memo: "GV-DEMO-605 CHI THUE MAY QUAY 4K VA GHI HINH BAU TRUC MOC 1",
      milestoneId: "ms-lg-1",
      voucherCode: "CT-LG-01",
      auditNote:
        "Khớp hóa đơn thuê máy quay 4K, ống kính cinema và thù lao hỗ trợ nghệ nhân tại hiện trường (minh họa).",
    },
    {
      id: "demo-lg-04",
      refCode: "GV-DEMO-604",
      bookedAt: "2026-11-10T09:15:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 10_000_000,
      counterpartyLabel: "Tổng hợp 16 lượt đồng hành Khán giả (Mẫu)",
      memo: "GV-DEMO-604 DONG HANH PHIM LUA LO GOM CHAM DOT 4",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động qua mã cam kết GV-DEMO-604.",
    },
    {
      id: "demo-lg-03",
      refCode: "GV-DEMO-603",
      bookedAt: "2026-11-05T07:20:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 12_000_000,
      counterpartyLabel: "Câu lạc bộ Điện ảnh Tài liệu Trẻ (Nhóm mẫu)",
      memo: "GV-DEMO-603 CLB DIEN ANH DONG HANH BAU TRUC",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động qua mã cam kết GV-DEMO-603.",
    },
    {
      id: "demo-lg-02",
      refCode: "GV-DEMO-602",
      bookedAt: "2026-10-28T06:00:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 18_000_000,
      counterpartyLabel: "Tổng hợp 10 lượt đồng hành Gói Bảo Tồn Di Sản (Mẫu)",
      memo: "GV-DEMO-602 GOI BAO TON DI SAN GOM BAU TRUC",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động qua mã cam kết GV-DEMO-602.",
    },
    {
      id: "demo-lg-01",
      refCode: "GV-DEMO-601",
      bookedAt: "2026-10-22T04:10:00Z",
      direction: "in",
      category: "community_in",
      reconciliationStatus: "reconciled",
      amountVnd: 22_000_000,
      counterpartyLabel: "Cộng đồng Yêu Di sản Văn hóa Việt (Nhóm mẫu)",
      memo: "GV-DEMO-601 YEU DI SAN DONG HANH GOM CHAM",
      milestoneId: null,
      voucherCode: null,
      auditNote: "Khớp tự động qua mã cam kết GV-DEMO-601.",
    },
  ],
  milestones: [
    {
      id: "ms-lg-1",
      order: 1,
      title: "Mốc 1: Tiền kỳ & ghi hình 4K tại làng gốm Bàu Trúc",
      statusLabel: "Đã hoàn thành ghi hình",
      budgetVnd: 48_000_000,
      disbursedVnd: 28_000_000,
      shareOfDisbursedPercent: 70,
      progressPercent: 58,
      summary: "Ghi hình 14 ngày liên tục trọn quy trình lấy đất, nặn gốm không bàn xoay và đốt lò rơm lộ thiên.",
      proof: {
        id: "proof-lg-1",
        voucherCode: "CT-LG-01",
        issuedAt: "2026-11-01T05:45:00Z",
        vendorName: "Đơn vị Thiết bị Quay 4K & Hiện trường Ninh Thuận (Mẫu)",
        summary:
          "Hóa đơn thuê thiết bị quay phim 4K, phụ kiện thu âm và biên bản ghi hình thực tế (Chứng từ minh họa).",
        amountVnd: 28_000_000,
        evidenceLabel: "Chứng từ minh họa · 3 tài liệu (Hóa đơn thiết bị, Nhật ký trường quay, Xác nhận nghệ nhân)",
        documentCount: 3,
        statementRefCode: "GV-DEMO-605",
      },
    },
    {
      id: "ms-lg-2",
      order: 2,
      title: "Mốc 2: Hậu kỳ màu 4K, hòa âm & buổi chiếu tri ân",
      statusLabel: "Đang thực hiện hậu kỳ",
      budgetVnd: 32_000_000,
      disbursedVnd: 12_000_000,
      shareOfDisbursedPercent: 30,
      progressPercent: 38,
      summary:
        "Dựng bản nháp 52 phút và xử lý âm thanh tiếng lò nung; tồn quỹ 24.000.000 ₫ dành cho bản hoàn thiện 4K, phụ đề song ngữ và tổ chức chiếu phim.",
      proof: {
        id: "proof-lg-2",
        voucherCode: "CT-LG-02",
        issuedAt: "2026-11-15T08:00:00Z",
        vendorName: "Phòng Dựng & Hòa âm Độc lập (Minh họa)",
        summary: "Hợp đồng hậu kỳ màu/âm thanh đợt 1 và phiếu chi tạm ứng có đối soát sao kê (Chứng từ minh họa).",
        amountVnd: 12_000_000,
        evidenceLabel: "Chứng từ minh họa · 2 tài liệu (Hợp đồng hậu kỳ, Phiếu chi đợt 1)",
        documentCount: 2,
        statementRefCode: "GV-DEMO-606",
      },
    },
  ],
  dossier: {
    decreeReference: "Báo cáo Minh bạch Dự án Sáng tạo Give",
    dossierCode: "HS-BACK-DEMO-2026-LG06",
    generatedAt: "2026-11-20T11:15:00Z",
    campaignScope:
      "Sản xuất phim tài liệu 4K về nghề gốm Chăm Bàu Trúc và tổ chức chiếu tri ân cho 78 người đồng hành (kịch bản minh họa).",
    receivingAccountNote:
      "Tài khoản tiếp nhận riêng của dự án (DEMO-93-GIVE-2026 tại Ngân hàng Minh họa), minh bạch từng khoản chi sản xuất và hậu kỳ.",
    sponsorSectionTitle: "Mục 2.1 — Cam kết tiến độ & quyền lợi người đồng hành",
    sponsorSectionSummary:
      "Dự án đã đạt 80% mục tiêu (64.000.000 ₫ / 80.000.000 ₫) với 2 gói đồng hành; mọi khoản chi quay phim và hậu kỳ đều đính kèm hóa đơn công khai.",
    remainingBalancePlan:
      "Tồn quỹ 24.000.000 ₫ được bảo toàn cho khâu hoàn thiện hậu kỳ 4K, đặt gốm thủ công tri ân và chi phí thuê rạp công chiếu tháng 02/2027 (minh họa).",
    legalDisclaimer:
      "Đây là mẫu báo cáo minh bạch dự án sáng tạo minh họa trên Give.vn. Give.vn không thu hộ và không giữ tiền.",
  },
  storySections: [
    {
      id: "di-san",
      tocLabel: "Gốm không bàn xoay",
      heading: "Ghi lại ngọn lửa trăm năm của làng gốm Chăm Bàu Trúc ở độ phân giải 4K",
      paragraphs: [
        "Làng gốm Bàu Trúc (Ninh Thuận) là một trong những làng gốm cổ xưa nhất Đông Nam Á, nơi người phụ nữ Chăm không dùng bàn xoay mà đi giật lùi quanh khối đất sét pha cát sông Quao, nặn từng chiếc bình bằng tay trần rồi nung lộ thiên bằng rơm khô và củi gió.",
        "Số lượng nghệ nhân nắm giữ trọn vẹn kỹ thuật tạo hoa văn vỏ sò và canh màu lửa hỏa biến đang ngày càng ít đi. Xưởng Phim Tài Liệu Độc Lập thực hiện bộ phim tài liệu 4K dài 52 phút để lưu giữ chân thực tiếng đất, tiếng lửa và câu chuyện truyền nghề qua ba thế hệ nghệ nhân.",
      ],
      highlights: [
        { label: "Thời lượng & định dạng", value: "52 phút · Chuẩn 4K phụ đề song ngữ" },
        { label: "Ghi hình hiện trường", value: "14 ngày liên tục · 2 mẻ lò lộ thiên" },
        { label: "Mức gọi vốn hiện tại", value: "64.000.000 ₫ / 80.000.000 ₫ (80%)" },
      ],
      quote: {
        text: "Bàn tay mình xoay quanh đất chứ không bắt đất xoay theo máy. Ghi lại được cách đốt rơm lấy vệt lửa đen này để con cháu mai sau còn nhớ nghề của bà.",
        attribution: "Nghệ nhân làng gốm Bàu Trúc — trích phỏng vấn hiện trường tháng 11/2026 (minh họa)",
      },
    },
    {
      id: "ngon-ngu-phim",
      tocLabel: "Điện ảnh & âm thanh",
      heading: "Cách kể chuyện quan sát trực tiếp: không lời bình áp đặt, ưu tiên âm thanh thật",
      paragraphs: [
        "Thay vì lời thuyết minh dày đặc, bộ phim chọn lối quay tài liệu quan sát với ống kính cinema 4K và hệ thống micro định hướng thu nguyên vẹn tiếng đập đất sét, tiếng bước chân vòng quanh bệ gỗ và tiếng lửa rơm nổ lách tách lúc chạng vạng.",
        "Phim sẽ có bản phụ đề song ngữ Việt – Anh để vừa công chiếu tri ân trong nước, vừa gửi tham dự các liên hoan phim tài liệu di sản khu vực nhằm giới thiệu gốm Chăm Bàu Trúc rộng rãi hơn.",
      ],
    },
    {
      id: "ngan-sach",
      tocLabel: "Ngân sách 80 triệu",
      heading: "Minh bạch 80.000.000 ₫: chi phí quay 4K, hậu kỳ và thù lao trực tiếp cho nghệ nhân",
      paragraphs: [
        "Dự án đặt mục tiêu 80.000.000 ₫ chia làm 2 mốc rõ ràng: Mốc 1 tiền kỳ và ghi hình 14 ngày tại Ninh Thuận (dự toán 48 triệu, đã chi 28 triệu theo mã CT-LG-01 gồm thuê thiết bị 4K và thù lao hỗ trợ nghệ nhân); Mốc 2 hậu kỳ màu 4K, hòa âm, phụ đề song ngữ và tổ chức chiếu phim tri ân (dự toán 32 triệu, đã tạm ứng 12 triệu theo mã CT-LG-02).",
        "Hiện 78 người đồng hành đã đóng góp 64.000.000 ₫ (80% mục tiêu, còn 16.000.000 ₫ nữa để về đích). Tồn quỹ 24.000.000 ₫ đang được bảo toàn nguyên vẹn cho khâu chỉnh màu cuối, đặt gốm tri ân và thuê rạp công chiếu tháng 02/2027.",
      ],
      highlights: [
        { label: "Mốc 1 · Ghi hình 4K Bàu Trúc", value: "28 / 48 triệu (đã xong quay)" },
        { label: "Mốc 2 · Hậu kỳ & chiếu phim", value: "12 / 32 triệu (đang dựng thô)" },
        { label: "Tồn quỹ hiện tại", value: "24.000.000 ₫ (5 chứng từ công khai)" },
      ],
    },
    {
      id: "cong-chieu",
      tocLabel: "Hậu kỳ & công chiếu",
      heading: "Lộ trình hoàn thiện hậu kỳ 4K, tặng bình gốm thủ công và chiếu phim tháng 02/2027",
      paragraphs: [
        "Bản dựng thô dài 52 phút đã hoàn thành giữa tháng 11/2026 và đang bước vào bước chỉnh màu 4K cùng hòa âm phòng thu. Nhóm cũng đã đặt riêng 24 chiếc bình gốm nung lộ thiên trực tiếp từ các nghệ nhân Bàu Trúc cho Gói Bảo Tồn Di Sản (1.850.000 ₫).",
        "Dự kiến giữa tháng 02/2027 sẽ tổ chức hai buổi chiếu sớm kèm giao lưu đạo diễn tại TP. Hồ Chí Minh và Hà Nội, đồng thời gửi đường link xem trực tuyến chất lượng 4K cho toàn bộ 78 người đồng hành ở xa.",
      ],
    },
    {
      id: "rui-ro",
      tocLabel: "Vận chuyển & bảo hành",
      heading: "Đóng gói chống vỡ cho bình gốm thủ công và quyền lợi người đồng hành",
      paragraphs: [
        "Bình gốm Bàu Trúc nung lộ thiên có vẻ đẹp mộc mạc độc bản nhưng cần quy cách đóng gói cẩn thận khi gửi liên tỉnh. Mỗi chiếc bình tri ân sẽ được bọc xốp định hình hai lớp trong thùng gỗ/carton cứng và có chính sách đổi mới 100% nếu phát sinh nứt vỡ trong quá trình vận chuyển.",
        "Giao dịch 2.000.000 ₫ quên ghi mã cam kết (GV-DEMO-607) vẫn hiển thị công khai trên sao kê với trạng thái Cần đối soát để người đồng hành liên hệ xác nhận đúng gói quà và tên xuất hiện trên Credit cuối phim.",
      ],
    },
  ],
  updates: [
    {
      id: "upd-lg-3",
      number: 3,
      publishedAt: "2026-11-16T07:00:00Z",
      authorName: "Đạo diễn Lê Thảo Nguyên",
      authorRole: "Xưởng Phim Tài Liệu Độc Lập",
      title: "Đã đặt chế tác 24 bình gốm nung lộ thiên trực tiếp từ nghệ nhân Bàu Trúc",
      caption: "Mỗi chiếc bình gốm Gói Bảo Tồn Di Sản đều mang vệt lửa hỏa biến độc bản kèm giấy chứng nhận nguồn gốc.",
      excerpt:
        "24 suất Gói Bảo Tồn Di Sản đã được đăng ký (còn 16 suất giới hạn); dự án đang ở 80% mục tiêu và còn 21 ngày để về đích 80.000.000 ₫.",
      body: [
        "Nhóm đã làm việc trực tiếp cùng 3 gia đình nghệ nhân tại Bàu Trúc để đặt nặn và đốt lò riêng lô bình gốm tri ân cho người đồng hành. 100% chi phí mua gốm trả thẳng cho nghệ nhân đúng giá trị lao động thủ công.",
        "Mọi người chọn Gói Bảo Tồn Di Sản sẽ nhận bình gốm đóng thùng chống sốc kèm giấy chứng nhận tên nghệ nhân chế tác vào tháng 02/2027.",
      ],
    },
    {
      id: "upd-lg-2",
      number: 2,
      publishedAt: "2026-11-15T09:30:00Z",
      authorName: "Đạo diễn Lê Thảo Nguyên",
      authorRole: "Xưởng Phim Tài Liệu Độc Lập",
      title: "Hậu trường bản dựng thô 52 phút & đoạn thu âm trực tiếp tiếng lửa lò rơm",
      caption: "Phòng dựng độc lập hoàn thiện nhịp cắt đầu tiên và xử lý lớp âm thanh hiện trường 4K (CT-LG-02).",
      excerpt:
        "Bản cập nhật dành riêng cho người đồng hành: chia sẻ cấu trúc 3 chương của bản dựng thô 52 phút và thử nghiệm màu 4K cảnh đốt lò hoàng hôn.",
      body: [
        "Sau khi tạm ứng 12.000.000 ₫ giai đoạn 1 hậu kỳ (mã GV-DEMO-606), ekip dựng đã chốt mạch kể 3 chương: Đất sông Quao, Đôi tay đi lùi và Mẻ lửa cuối năm.",
        "Người đồng hành sẽ nhận link xem trích đoạn hậu trường chỉnh màu 3 phút trước khi phim bước vào khóa hình (picture lock) cuối tháng 12.",
      ],
      audience: "supporters_only",
    },
    {
      id: "upd-lg-1",
      number: 1,
      publishedAt: "2026-11-01T07:00:00Z",
      authorName: "Quay phim Trần Hoàng Vũ",
      authorRole: "Xưởng Phim Tài Liệu Độc Lập",
      title: "Khép lại 14 ngày ghi hình 4K tại Ninh Thuận — thu trọn 2 mẻ đốt lò lộ thiên",
      caption: "Hóa đơn thuê thiết bị 4K, nhật ký trường quay và xác nhận thù lao nghệ nhân Mốc 1 (CT-LG-01).",
      excerpt:
        "Hoàn thành ghi hình 100% tư liệu hiện trường đúng nắng gió Bàu Trúc; giải ngân 28.000.000 ₫ Mốc 1 khớp sao kê mã GV-DEMO-605.",
      body: [
        "14 ngày sống cùng bà con Bàu Trúc giúp đoàn phim bắt trọn khoảnh khắc hiếm gặp khi cả xóm cùng chất rơm đốt lò lộ thiên lúc chiều muộn, ánh lửa soi rõ từng đường hoa văn vỏ sò trên thân bình.",
        "Hóa đơn thuê máy quay 4K, ống kính và chi phí hỗ trợ nghệ nhân (28.000.000 ₫) đã được công khai đầy đủ tại Mốc 1.",
      ],
    },
  ],
  faqs: [
    {
      id: "faq-lg-1",
      question: "Nếu tôi ở xa không đến rạp công chiếu được thì xem bộ phim 4K bằng cách nào?",
      answer:
        "Cả hai gói (Gói Khán Giả Đồng Hành 350.000 ₫ và Gói Bảo Tồn Di Sản 1.850.000 ₫) đều bao gồm đường link xem trực tuyến bản hoàn thiện 4K có phụ đề song ngữ Việt – Anh và tên tri ân ở phần Credit cuối phim, nên bạn có thể thưởng thức trọn vẹn dù ở bất kỳ tỉnh thành nào.",
    },
    {
      id: "faq-lg-2",
      question: "Bình gốm Bàu Trúc vận chuyển xa có dễ vỡ không và chính sách bảo hành thế nào?",
      answer:
        "Mỗi tác phẩm gốm thủ công được bọc xốp định hình hai lớp bên trong thùng chống sốc chuyên dụng. Nếu không may xảy ra nứt vỡ khi giao nhận, Xưởng Phim cam kết gửi bù tác phẩm mới từ chính nghệ nhân Bàu Trúc mà không thu thêm chi phí.",
    },
    {
      id: "faq-lg-3",
      question: "Nghệ nhân làng gốm Bàu Trúc nhận được quyền lợi gì từ dự án phim?",
      answer:
        "Ngoài khoản thù lao hỗ trợ ghi hình minh bạch trong Mốc 1 (CT-LG-01), 100% đơn đặt bình gốm tri ân của Gói Bảo Tồn Di Sản được mua trực tiếp từ các hộ nghệ nhân không qua trung gian, đồng thời một bản phim gốc 4K sẽ được trao tặng lại cho nhà trưng bày văn hóa cộng đồng của làng.",
    },
    {
      id: "faq-lg-4",
      question: "Tôi lỡ chuyển khoản quên ghi mã cam kết như giao dịch GV-DEMO-607 thì sao?",
      answer:
        "Khoản chuyển khoản vẫn xuất hiện công khai trên sao kê với trạng thái Cần đối soát để không bị thất lạc. Bạn chỉ cần gửi ảnh biên lai tới người tổ chức để gắn đúng gói quà và ghi đúng tên của bạn vào danh sách Credit cuối phim.",
    },
  ],
  comments: [
    {
      id: "cmt-lg-1",
      authorName: "Cộng đồng Yêu Di sản Văn hóa Việt",
      badgeLabel: "Top đồng hành",
      amountVnd: 22_000_000,
      postedAt: "2026-10-22T05:00:00Z",
      body: "Kỹ nghệ nặn gốm không bàn xoay của Bàu Trúc xứng đáng có một bộ phim tài liệu 4K chỉn chu như thế này. Ủng hộ xưởng phim đưa cả bản phụ đề song ngữ ra liên hoan phim quốc tế!",
      reply: {
        authorName: "Đạo diễn Lê Thảo Nguyên",
        authorRole: "Xưởng Phim Tài Liệu Độc Lập",
        postedAt: "2026-10-22T07:30:00Z",
        body: "Cảm ơn Cộng đồng Yêu Di sản đã mở màn tiếp sức cho chuyến quay 14 ngày tại Ninh Thuận! Nhóm đang hoàn thiện bản dựng 52 phút và phụ đề song ngữ đúng kế hoạch ạ.",
      },
    },
    {
      id: "cmt-lg-2",
      authorName: "Câu lạc bộ Điện ảnh Tài liệu Trẻ",
      badgeLabel: "Nhóm đồng hành",
      amountVnd: 12_000_000,
      postedAt: "2026-11-05T08:15:00Z",
      body: "Rất thích lựa chọn phim tài liệu quan sát ít lời bình và thu âm tiếng lửa lò rơm trực tiếp. Hẹn gặp đạo diễn ở buổi công chiếu tháng 02/2027!",
    },
    {
      id: "cmt-lg-3",
      authorName: "Trần Ngọc Bảo Hân",
      badgeLabel: "Gói Bảo Tồn Di Sản",
      amountVnd: 1_850_000,
      postedAt: "2026-10-28T07:40:00Z",
      body: "Chọn ngay Gói Bảo Tồn Di Sản để vừa ủng hộ phim vừa có bình gốm hỏa biến do chính tay nghệ nhân làm. Thích việc chứng từ thù lao nghệ nhân được minh bạch rõ ràng.",
    },
    {
      id: "cmt-lg-4",
      authorName: "Nguyễn Hữu Phước",
      badgeLabel: "Gói Khán Giả Đồng Hành",
      amountVnd: 350_000,
      postedAt: "2026-11-10T10:05:00Z",
      body: "Còn 16 triệu nữa là đạt 100%, đã chia sẻ thêm cho bạn bè ngành kiến trúc và mỹ thuật cùng góp sức.",
      reply: {
        authorName: "Đạo diễn Lê Thảo Nguyên",
        authorRole: "Xưởng Phim Tài Liệu Độc Lập",
        postedAt: "2026-11-10T12:00:00Z",
        body: "Cảm ơn anh Phước đã lan tỏa dự án! Hẹn gặp tên anh trên phần Credit cuối phim nhé!",
      },
    },
    {
      id: "cmt-lg-5",
      authorName: "Lý Minh Trang",
      badgeLabel: "Gói Bảo Tồn Di Sản",
      amountVnd: 1_850_000,
      postedAt: "2026-11-16T09:10:00Z",
      body: "Mừng quá vì nghe tin đoàn đã đặt riêng lô bình gốm trực tiếp từ các hộ nghệ nhân. Chúc ekip hậu kỳ 4K thật mượt mà!",
    },
  ],
}

/**
 * All 6 illustrative sample projects (4 `give` charity campaigns + 2 `back`
 * creative reward projects), ordered with `DEMO_CAMPAIGN` first.
 */
export const SAMPLE_CAMPAIGNS: readonly DemoCampaignDataset[] = [
  DEMO_CAMPAIGN,
  BUA_COM_CAMPAIGN,
  NHIP_CAU_CAMPAIGN,
  ANH_SANG_CAMPAIGN,
  KY_SU_CAMPAIGN,
  LANG_GOM_CAMPAIGN,
] as const

export const SAMPLE_CAMPAIGN_SLUGS: readonly DemoProjectSlug[] = SAMPLE_CAMPAIGNS.map((item) => item.overview.slug)

const LEGACY_SLUG_ALIASES: Readonly<Record<string, DemoProjectSlug>> = {
  "nuoc-sach-vung-cao-ban-may-demo": "nuoc-sach-ban-may",
}

/** Centralized route builder for `/trai-nghiem/[slug]` (DOS/Give#984). */
export function demoCampaignHref(slug: DemoProjectSlug): string {
  return `/trai-nghiem/${encodeURIComponent(slug)}`
}

/**
 * Resolves a raw slug (or legacy alias) strictly to a canonical `DemoProjectSlug`,
 * returning `null` when missing or unknown (used by `/trai-nghiem` redirector and
 * `/trai-nghiem/[slug]` 404 checks).
 */
export function resolveDemoCampaignSlug(rawSlug: string | null | undefined): DemoProjectSlug | null {
  const normalized = rawSlug?.trim().toLowerCase() ?? ""
  if (!normalized) return null
  const canonical = LEGACY_SLUG_ALIASES[normalized] ?? normalized
  const match = SAMPLE_CAMPAIGNS.find((item) => item.overview.slug === canonical)
  return match ? match.overview.slug : null
}

/** Strict lookup returning the matching dataset for a canonical slug, or `null` if unknown. */
export function findDemoCampaignBySlug(rawSlug: string | null | undefined): DemoCampaignDataset | null {
  const normalized = rawSlug?.trim().toLowerCase() ?? ""
  if (!normalized) return null
  return SAMPLE_CAMPAIGNS.find((item) => item.overview.slug === normalized) ?? null
}

/** Resolves a sample project by slug (or legacy alias), defaulting safely to `DEMO_CAMPAIGN`. */
export function getDemoCampaignBySlug(rawSlug: string | null | undefined): DemoCampaignDataset {
  const slug = resolveDemoCampaignSlug(rawSlug)
  if (!slug) return DEMO_CAMPAIGN
  return SAMPLE_CAMPAIGNS.find((item) => item.overview.slug === slug) ?? DEMO_CAMPAIGN
}

function toDonorSummary(row: DemoStatementRow): DemoDonorSummary {
  return {
    id: row.id,
    refCode: row.refCode,
    name: row.counterpartyLabel,
    amountVnd: row.amountVnd,
    bookedAt: row.bookedAt,
    category: row.category === "sponsor_match" ? "sponsor_match" : "community_in",
    reconciliationStatus: row.reconciliationStatus,
    memo: row.memo,
    ...(row.isSimulated ? { isSimulated: true } : {}),
  }
}

/**
 * Derives recent inbound donors/supporters directly from a project's reconciled
 * `statementRows` (newest first), keeping right-rail donor summaries 100% consistent
 * with the public statement ledger.
 */
export function getDemoRecentDonors(
  dataset: Pick<DemoCampaignDataset, "statementRows">,
  limit?: number
): DemoDonorSummary[] {
  const inbound = dataset.statementRows
    .filter((row) => row.direction === "in")
    .map(toDonorSummary)
    .sort((a, b) => {
      const timeDiff = Date.parse(b.bookedAt) - Date.parse(a.bookedAt)
      if (timeDiff !== 0) return timeDiff
      return b.refCode.localeCompare(a.refCode)
    })
  return typeof limit === "number" && limit >= 0 ? inbound.slice(0, limit) : inbound
}

/**
 * Derives top inbound donors/supporters directly from a project's reconciled
 * `statementRows` (highest VND amount first, newest tie-break).
 */
export function getDemoTopDonors(
  dataset: Pick<DemoCampaignDataset, "statementRows">,
  limit?: number
): DemoDonorSummary[] {
  const inbound = dataset.statementRows
    .filter((row) => row.direction === "in")
    .map(toDonorSummary)
    .sort((a, b) => {
      const amountDiff = b.amountVnd - a.amountVnd
      if (amountDiff !== 0) return amountDiff
      const timeDiff = Date.parse(b.bookedAt) - Date.parse(a.bookedAt)
      if (timeDiff !== 0) return timeDiff
      return b.refCode.localeCompare(a.refCode)
    })
  return typeof limit === "number" && limit >= 0 ? inbound.slice(0, limit) : inbound
}

/**
 * Normalizes Vietnamese text for instant diacritic-insensitive search:
 * strips NFD combining marks and maps `đ`/`Đ` to `d`.
 */
export function normalizeVietnameseSearch(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
}

export function filterSampleCampaigns({
  type = null,
  q = null,
}: {
  type?: DemoCampaignType | "all" | null
  q?: string | null
} = {}): DemoCampaignDataset[] {
  const normalizedQuery = q ? normalizeVietnameseSearch(q) : ""

  return SAMPLE_CAMPAIGNS.filter((item) => {
    if (type && type !== "all" && item.overview.type !== type) return false
    if (!normalizedQuery) return true

    const haystack = normalizeVietnameseSearch(
      [
        item.overview.slug,
        item.overview.title,
        item.overview.shortTitle,
        item.overview.summary,
        item.overview.organizerName,
        item.overview.categoryLabel,
        item.overview.badgeHighlight,
        item.overview.locationLabel,
      ].join(" ")
    )
    return haystack.includes(normalizedQuery)
  })
}

export const DEMO_STATEMENT_FILTERS: readonly {
  value: DemoStatementFilter
  label: string
}[] = [
  { value: "all", label: "Tất cả" },
  { value: "community_in", label: "Tiền vào cộng đồng" },
  { value: "sponsor_match", label: "Tài trợ đối ứng 1:1" },
  { value: "disbursement", label: "Giải ngân" },
  { value: "needs_review", label: "Cần đối soát" },
] as const

export function countStatementRowsByFilter(rows: readonly DemoStatementRow[]): Record<DemoStatementFilter, number> {
  let communityIn = 0
  let sponsorMatch = 0
  let disbursement = 0
  let needsReview = 0

  for (const row of rows) {
    if (row.category === "community_in") communityIn += 1
    if (row.category === "sponsor_match") sponsorMatch += 1
    if (row.category === "disbursement") disbursement += 1
    if (row.reconciliationStatus === "needs_review") needsReview += 1
  }

  return {
    all: rows.length,
    community_in: communityIn,
    sponsor_match: sponsorMatch,
    disbursement,
    needs_review: needsReview,
  }
}

export function filterDemoStatementRows(
  rows: readonly DemoStatementRow[],
  filter: DemoStatementFilter,
  query: string
): DemoStatementRow[] {
  const normalizedQuery = normalizeVietnameseSearch(query)

  return rows.filter((row) => {
    if (filter === "community_in" && row.category !== "community_in") return false
    if (filter === "sponsor_match" && row.category !== "sponsor_match") return false
    if (filter === "disbursement" && row.category !== "disbursement") return false
    if (filter === "needs_review" && row.reconciliationStatus !== "needs_review") return false

    if (!normalizedQuery) return true

    const haystack = normalizeVietnameseSearch(
      [row.refCode, row.counterpartyLabel, row.memo, row.voucherCode ?? "", row.auditNote].join(" ")
    )
    return haystack.includes(normalizedQuery)
  })
}

/* -------------------------------------------------------------------------- */
/* Client-Only Interactive <60s Auto-Reconcile & CSR 1:1 Simulation Helpers   */
/* -------------------------------------------------------------------------- */

/** Maximum synthetic contributions per `/trai-nghiem` session before requiring reset. */
export const DEMO_MAX_SIMULATED_STEPS = 20

/** Deterministic illustrative <60s reconciliation durations (seconds) for demo steps. */
export const DEMO_SIMULATED_LATENCY_SECONDS = [14, 18, 22, 16, 19] as const

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER)

function toSafeInt(value: bigint): number | null {
  if (value < 0n || value > MAX_SAFE_BIGINT) return null
  return Number(value)
}

export interface DemoSimulationEntry {
  readonly step: number
  /** Synthetic reference code (`GV-DEMO-901` .. `GV-DEMO-920`). */
  readonly refCode: string
  /** Exact integer VND contribution amount. */
  readonly donationVnd: number
  /** Exact integer VND 1:1 CSR sponsor commitment triggered by this step (0 if none or cap exhausted). */
  readonly sponsorMatchVnd: number
  /** Exact integer VND total combined impact (`donationVnd + sponsorMatchVnd`). */
  readonly totalImpactVnd: number
  /** True when the active 1:1 cap truncated the triggered commitment. */
  readonly cappedByRemaining: boolean
  /** Illustrative <60s reconciliation duration in seconds. */
  readonly reconciledInSeconds: number
  /** Synthetic statement row prepended to the demo statement table. */
  readonly row: DemoStatementRow
}

export interface DemoSimulationState {
  readonly baseDataset: DemoCampaignDataset
  readonly entries: readonly DemoSimulationEntry[]
  readonly overview: DemoCampaignOverview
  readonly simulatorMatch: PublicCampaignSponsorMatch | null
  readonly statementRows: readonly DemoStatementRow[]
}

/** Creates a fresh, immutable simulation state anchored to the static dataset snapshot. */
export function createInitialDemoSimulationState(dataset: DemoCampaignDataset): DemoSimulationState {
  return {
    baseDataset: dataset,
    entries: [],
    overview: dataset.overview,
    simulatorMatch: dataset.simulatorMatch,
    statementRows: dataset.statementRows,
  }
}

/** Resets all client-side simulated rows and totals back to the pristine base dataset. */
export function resetDemoSimulationState(state: DemoSimulationState): DemoSimulationState {
  return createInitialDemoSimulationState(state.baseDataset)
}

/**
 * Pure, 100% client-only simulation step for `/trai-nghiem` (DOS/Give#912).
 *
 * Uses `BigInt` internally for exact integer VND arithmetic and fails closed
 * (returns `state` unchanged) on non-positive, non-integer, overflow, or step-cap
 * inputs. Strictly preserves Give's zero-double-counting rule:
 * - Community donation increases `communityRaisedVnd`, `communityMatchedVnd`,
 *   `totalResourcesVnd`, `remainingVnd`, and `supportersCount`, and prepends a
 *   synthetic `GV-DEMO-9xx` reconciled row to `statementRows`.
 * - Corresponding 1:1 sponsor commitment updates `simulatorMatch`
 *   (`eligible_community_vnd`, `matched_commitment_vnd`, `remaining_cap_vnd`)
 *   WITHOUT double-counting into `overview.sponsorMatchedVnd` or `totalResourcesVnd`.
 */
export function simulateDemoContribution(state: DemoSimulationState, rawDonationVnd: number): DemoSimulationState {
  if (!Number.isSafeInteger(rawDonationVnd) || rawDonationVnd <= 0) return state
  if (state.entries.length >= DEMO_MAX_SIMULATED_STEPS) return state
  const donationVnd = rawDonationVnd

  const amountBig = BigInt(donationVnd)
  const step = state.entries.length + 1
  const refCode = `GV-DEMO-${900 + step}`
  const reconciledInSeconds = DEMO_SIMULATED_LATENCY_SECONDS[(step - 1) % DEMO_SIMULATED_LATENCY_SECONDS.length]

  const baseTimestampMs = Date.parse(state.baseDataset.overview.lastStatementAt)
  const bookedAt = Number.isFinite(baseTimestampMs)
    ? new Date(baseTimestampMs + step * 42_000).toISOString()
    : state.baseDataset.overview.lastStatementAt

  const nextCommunityRaised = toSafeInt(BigInt(state.overview.communityRaisedVnd) + amountBig)
  const nextCommunityMatched = toSafeInt(BigInt(state.overview.communityMatchedVnd) + amountBig)
  const nextTotalResources = toSafeInt(BigInt(state.overview.totalResourcesVnd) + amountBig)
  const nextRemaining = toSafeInt(BigInt(state.overview.remainingVnd) + amountBig)
  if (
    nextCommunityRaised === null ||
    nextCommunityMatched === null ||
    nextTotalResources === null ||
    nextRemaining === null
  ) {
    return state
  }

  let sponsorMatchVnd = 0
  let cappedByRemaining = false
  let nextSimulatorMatch: PublicCampaignSponsorMatch | null = state.simulatorMatch

  if (state.simulatorMatch) {
    const ratioNum =
      Number.isSafeInteger(state.simulatorMatch.ratio_num) && state.simulatorMatch.ratio_num > 0
        ? BigInt(state.simulatorMatch.ratio_num)
        : 1n
    const ratioDen =
      Number.isSafeInteger(state.simulatorMatch.ratio_den) && state.simulatorMatch.ratio_den > 0
        ? BigInt(state.simulatorMatch.ratio_den)
        : 1n
    const remainingCapBig =
      Number.isSafeInteger(state.simulatorMatch.remaining_cap_vnd) && state.simulatorMatch.remaining_cap_vnd > 0
        ? BigInt(state.simulatorMatch.remaining_cap_vnd)
        : 0n

    const rawMatchBig = (amountBig * ratioNum) / ratioDen
    cappedByRemaining = rawMatchBig > remainingCapBig
    const sponsorMatchBig = cappedByRemaining ? remainingCapBig : rawMatchBig

    const safeMatch = toSafeInt(sponsorMatchBig)
    const nextEligible = toSafeInt(BigInt(state.simulatorMatch.eligible_community_vnd) + amountBig)
    const nextMatched = toSafeInt(BigInt(state.simulatorMatch.matched_commitment_vnd) + sponsorMatchBig)
    const nextRemainingCap = toSafeInt(remainingCapBig - sponsorMatchBig)
    if (safeMatch === null || nextEligible === null || nextMatched === null || nextRemainingCap === null) {
      return state
    }

    sponsorMatchVnd = safeMatch
    nextSimulatorMatch = {
      ...state.simulatorMatch,
      eligible_community_vnd: nextEligible,
      matched_commitment_vnd: nextMatched,
      remaining_cap_vnd: nextRemainingCap,
    }
  }

  const totalImpactVnd = toSafeInt(amountBig + BigInt(sponsorMatchVnd))
  if (totalImpactVnd === null) return state

  const ratioLabel = state.simulatorMatch
    ? formatSponsorMatchRatio(state.simulatorMatch.ratio_num, state.simulatorMatch.ratio_den)
    : "1:1"

  const auditNote =
    sponsorMatchVnd > 0
      ? `${DEMO_SAMPLE_BADGE}: Khớp tự động sau ${reconciledInSeconds} giây qua mã ${refCode} và kích hoạt cam kết đối ứng ${ratioLabel} trị giá +${formatVnd(sponsorMatchVnd)} (chỉ cộng vào sổ cái khi doanh nghiệp chuyển khoản thực nhận).`
      : `${DEMO_SAMPLE_BADGE}: Khớp tự động sau ${reconciledInSeconds} giây qua mã ${refCode} vào sao kê công khai (không phát sinh chuyển khoản thật).`

  const row: DemoStatementRow = {
    id: `demo-sim-${state.baseDataset.overview.slug}-${step}`,
    refCode,
    bookedAt,
    direction: "in",
    category: "community_in",
    reconciliationStatus: "reconciled",
    amountVnd: donationVnd,
    counterpartyLabel: `Người ủng hộ mô phỏng #${step} (${DEMO_SAMPLE_BADGE})`,
    memo: `${refCode} MO PHONG DOI SOAT TU DONG DUOI 60 GIAY`,
    milestoneId: null,
    voucherCode: null,
    auditNote,
    isSimulated: true,
  }

  const entry: DemoSimulationEntry = {
    step,
    refCode,
    donationVnd,
    sponsorMatchVnd,
    totalImpactVnd,
    cappedByRemaining,
    reconciledInSeconds,
    row,
  }

  return {
    baseDataset: state.baseDataset,
    entries: [entry, ...state.entries],
    overview: {
      ...state.overview,
      communityRaisedVnd: nextCommunityRaised,
      communityMatchedVnd: nextCommunityMatched,
      totalResourcesVnd: nextTotalResources,
      remainingVnd: nextRemaining,
      supportersCount: state.overview.supportersCount + 1,
      lastStatementAt: bookedAt,
    },
    simulatorMatch: nextSimulatorMatch,
    statementRows: [row, ...state.statementRows],
  }
}
