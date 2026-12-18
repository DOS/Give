import { formatVnd } from "./format"
import { formatSponsorMatchRatio, type PublicCampaignSponsorMatch } from "./sponsor-matching"

/**
 * 100% pure in-memory illustrative datasets for the Give.vn sample showcase
 * (`/`, `/chien-dich` 0-DB fallback, and `/trai-nghiem?du-an=<slug>`, DOS/Give#520 & #536).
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

/** Centralized route builder for `/trai-nghiem?du-an=<slug>` so Phase 2 route migration updates one place. */
export function demoCampaignHref(slug: DemoProjectSlug): string {
  return `/trai-nghiem?du-an=${encodeURIComponent(slug)}`
}

/** Resolves a sample project by slug (or legacy alias), defaulting safely to `DEMO_CAMPAIGN`. */
export function getDemoCampaignBySlug(rawSlug: string | null | undefined): DemoCampaignDataset {
  const normalized = rawSlug?.trim().toLowerCase() ?? ""
  if (!normalized) return DEMO_CAMPAIGN
  const canonical = LEGACY_SLUG_ALIASES[normalized] ?? normalized
  return SAMPLE_CAMPAIGNS.find((item) => item.overview.slug === canonical) ?? DEMO_CAMPAIGN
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
  if (!Number.isFinite(rawDonationVnd)) return state
  const donationVnd = Math.trunc(rawDonationVnd)
  if (!Number.isSafeInteger(donationVnd) || donationVnd <= 0) return state
  if (state.entries.length >= DEMO_MAX_SIMULATED_STEPS) return state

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
