import type { PublicCampaignSponsorMatch } from "./sponsor-matching"

/**
 * 100% pure in-memory illustrative dataset for the `/demo` 60-second interactive
 * showcase ("Dự án mẫu: Nước sạch Vùng cao Bản Mây", DOS/Give#520).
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

export const DEMO_ZERO_CUSTODY_NOTE =
  "Give.vn không thu hộ và không giữ tiền. Trong chiến dịch thật, cả tiền quyên góp cộng đồng và khoản tài trợ đối ứng doanh nghiệp đều đi thẳng vào tài khoản ngân hàng riêng của chiến dịch; cam kết đối ứng chỉ cộng vào sổ cái khi đã đối soát sao kê thực nhận."

export type DemoStatementCategory = "community_in" | "sponsor_match" | "disbursement"

export type DemoReconciliationStatus = "reconciled" | "needs_review"

export type DemoStatementFilter = "all" | "community_in" | "sponsor_match" | "disbursement" | "needs_review"

export interface DemoStatementRow {
  id: string
  /** Display reference code (`GV-DEMO-001` .. `GV-DEMO-012`). */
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

export interface DemoCampaignOverview {
  slug: string
  title: string
  shortTitle: string
  organizerName: string
  organizerKindLabel: string
  locationLabel: string
  periodLabel: string
  lastStatementAt: string
  goalVnd: number
  /** Community donations received directly into the campaign account (matched + needs_review). */
  communityRaisedVnd: number
  /** Community donations auto-matched via GV-DEMO reference codes. */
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
  /** Public donor count represented in the demo scenario. */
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

export interface DemoCampaignDataset {
  overview: DemoCampaignOverview
  bankAccount: typeof DEMO_BANK_ACCOUNT
  /** Fulfilled round (already reconciled in the bank statement) + active illustrative round for the 1:1 simulator. */
  sponsorMatches: readonly [PublicCampaignSponsorMatch, PublicCampaignSponsorMatch]
  /** Interactive 1:1 simulator round (active, commitment NOT double-counted in ledger totals). */
  simulatorMatch: PublicCampaignSponsorMatch
  /** Verified Round 1 corporate match (reconciled on statement for exact 120.000.000 ₫). */
  fulfilledSponsorMatch: PublicCampaignSponsorMatch
  statementRows: readonly DemoStatementRow[]
  milestones: readonly DemoDisbursementMilestone[]
  dossier: DemoDecree93Dossier
}

const FULFILLED_SPONSOR_MATCH: PublicCampaignSponsorMatch = {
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

const ACTIVE_SIMULATOR_MATCH: PublicCampaignSponsorMatch = {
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

const STATEMENT_ROWS: readonly DemoStatementRow[] = [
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

const MILESTONES: readonly DemoDisbursementMilestone[] = [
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

export const DEMO_CAMPAIGN: DemoCampaignDataset = {
  overview: {
    slug: "nuoc-sach-vung-cao-ban-may-demo",
    title: "Chiến dịch mẫu: Nước sạch Vùng cao Bản Mây",
    shortTitle: "Nước sạch Vùng cao Bản Mây",
    organizerName: "Nhóm Thiện nguyện Mây Xanh (Tổ chức mẫu)",
    organizerKindLabel: "Tổ chức cộng đồng đã xác minh (Minh họa)",
    locationLabel: "Bản Mây, vùng cao Tây Bắc (Địa danh minh họa)",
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
  sponsorMatches: [ACTIVE_SIMULATOR_MATCH, FULFILLED_SPONSOR_MATCH],
  simulatorMatch: ACTIVE_SIMULATOR_MATCH,
  fulfilledSponsorMatch: FULFILLED_SPONSOR_MATCH,
  statementRows: STATEMENT_ROWS,
  milestones: MILESTONES,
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
