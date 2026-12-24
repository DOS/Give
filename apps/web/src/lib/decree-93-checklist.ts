/**
 * Pure browser-local Decree 93/2021/NĐ-CP compliance self-assessment engine
 * and Vietnamese public notice template builders (`/nghi-dinh-93`, DOS/Give#543).
 *
 * Strict invariants:
 * - Zero server, database, or network imports (100% browser-local & SSR-safe).
 * - All 10 statutory criteria map to Nghị định 93/2021/NĐ-CP across 3 lifecycle phases.
 * - All template outputs are pure plain text (zero HTML injection).
 * - Carries an explicit calm legal disclaimer: educational reference only,
 *   never formal legal advice or government certification.
 */

export type Decree93PhaseId = "before" | "during" | "after"

export type Decree93ComplianceTier = "ready" | "partial" | "high_risk"

export interface Decree93Phase {
  readonly id: Decree93PhaseId
  readonly order: 1 | 2 | 3
  readonly title: string
  readonly shortTitle: string
  readonly subtitle: string
  readonly articleSummary: string
}

export interface Decree93Criterion {
  readonly id: string
  readonly phase: Decree93PhaseId
  readonly order: number
  readonly articleRef: string
  readonly title: string
  readonly explanation: string
  readonly giveAutomation: string
  readonly actionHint: string
}

export interface Decree93PhaseScore {
  readonly phase: Decree93Phase
  readonly completed: number
  readonly total: number
  readonly percentage: number
}

export interface Decree93Evaluation {
  readonly score: number
  readonly total: number
  readonly percentage: number
  readonly tier: Decree93ComplianceTier
  readonly tierLabel: string
  readonly tierDescription: string
  readonly badgeTone: "brand" | "warning" | "danger"
  readonly calloutTone: "success" | "warning" | "danger"
  readonly progressTone: "primary" | "warning" | "danger"
  readonly phaseScores: readonly Decree93PhaseScore[]
  readonly completedIds: readonly string[]
  readonly missingCriteria: readonly Decree93Criterion[]
}

export type Decree93OrganizerType = "unspecified" | "article_6_organization" | "individual"

export type Decree93CampaignPurpose = "unspecified" | "disaster_relief" | "serious_illness" | "other_charitable"

export type Decree93Article8ExtensionBasis = "none" | "donor_commitment" | "committee_decision"

export interface NoticeTemplateInput {
  organizerName?: string
  organizerType?: Decree93OrganizerType
  campaignPurpose?: Decree93CampaignPurpose
  extensionBasis?: Decree93Article8ExtensionBasis
  campaignTitle?: string
  targetLocality?: string
  launchDate?: string
  startDate?: string
  endDate?: string
  disbursementDeadline?: string
  bankAccountInfo?: string
}

export type Decree93DateRangeField = "launchDate" | "startDate" | "endDate"

export type Decree93DateRangeStatus =
  | "empty"
  | "invalid_format"
  | "reversed"
  | "advisory_unspecified"
  | "advisory_individual"
  | "advisory_outside_article_8"
  | "article_8_within_90_days"
  | "article_8_over_90_days"
  | "article_8_exception_documented"

export type Decree93DateRangeTone = "neutral" | "info" | "warning" | "danger"

export type Decree93ReversedReason = "end_before_start" | "end_before_launch"

export interface Decree93DateRangeContext {
  readonly organizerType?: Decree93OrganizerType
  readonly campaignPurpose?: Decree93CampaignPurpose
  readonly extensionBasis?: Decree93Article8ExtensionBasis
  readonly launchDate?: string
}

export type Decree93ValidDateRangeStatus =
  | "advisory_unspecified"
  | "advisory_individual"
  | "advisory_outside_article_8"
  | "article_8_within_90_days"
  | "article_8_over_90_days"
  | "article_8_exception_documented"

export type Decree93DateRangeEvaluation =
  | {
      readonly status: "empty"
      readonly days: null
      readonly launchToEndDays: null
      readonly referenceDays: null
      readonly tone: "neutral"
    }
  | {
      readonly status: "invalid_format"
      readonly days: null
      readonly launchToEndDays: null
      readonly referenceDays: null
      readonly invalidFields: readonly Decree93DateRangeField[]
      readonly tone: "neutral"
    }
  | {
      readonly status: "reversed"
      readonly days: null
      readonly launchToEndDays: null
      readonly referenceDays: null
      readonly reversedReason: Decree93ReversedReason
      readonly tone: "danger"
    }
  | {
      readonly status: Decree93ValidDateRangeStatus
      readonly days: number
      readonly launchToEndDays: number | null
      readonly referenceDays: number
      readonly measuredFromLaunchDate: boolean
      readonly launchAfterReceivingStart: boolean
      readonly organizerType: Decree93OrganizerType
      readonly campaignPurpose: Decree93CampaignPurpose
      readonly extensionBasis: Decree93Article8ExtensionBasis
      readonly tone: Exclude<Decree93DateRangeTone, "danger">
    }

export const DECREE_93_MAX_DISASTER_DAYS = 90

export interface Decree93FaqItem {
  readonly id: string
  readonly question: string
  readonly answer: string
}

export const DECREE_93_STORAGE_KEY = "give_nd93_checklist_v1"

export const DECREE_93_LEGAL_DISCLAIMER_TITLE = "Lưu ý pháp lý — Công cụ tham khảo tự rà soát"

export const DECREE_93_LEGAL_DISCLAIMER =
  "Bảng tự rà soát và hai biểu mẫu công khai trên trang này chỉ mang tính chất tài liệu tham khảo thực hành dựa trên Nghị định 93/2021/NĐ-CP của Chính phủ, KHÔNG phải tư vấn pháp lý chính thức và KHÔNG phải xác nhận hay chứng nhận của cơ quan nhà nước. Cá nhân và tổ chức vận động chịu hoàn toàn trách nhiệm trước pháp luật Việt Nam về tính trung thực của hồ sơ, chứng từ và việc tuân thủ đầy đủ quy định hiện hành (bao gồm hướng dẫn cụ thể của chính quyền địa phương khi triển khai)."

export const DECREE_93_PHASES: readonly Decree93Phase[] = [
  {
    id: "before",
    order: 1,
    title: "Giai đoạn 1: Trước vận động",
    shortTitle: "Trước vận động",
    subtitle: "Chuẩn bị tài khoản ngân hàng riêng, thông báo công khai và gửi văn bản tới chính quyền cơ sở.",
    articleSummary: "Điều 17 NĐ 93/2021",
  },
  {
    id: "during",
    order: 2,
    title: "Giai đoạn 2: Trong vận động",
    shortTitle: "Trong vận động",
    subtitle:
      "Tiếp nhận tập trung có mã đối soát, ghi chép sổ theo dõi và dừng nhận đúng thời hạn công bố (đối chiếu mốc 90 ngày khi thuộc Khoản 2 Điều 8).",
    articleSummary: "Điều 8, 9, 17 & 19 NĐ 93/2021",
  },
  {
    id: "after",
    order: 3,
    title: "Giai đoạn 3: Giải ngân & Công khai sao kê",
    shortTitle: "Giải ngân & Công khai",
    subtitle: "Phối hợp địa phương thụ hưởng, công khai đủ sao kê đầu vào–đầu ra, chứng từ và lưu trữ đối chiếu.",
    articleSummary: "Điều 18, 19 & 20 NĐ 93/2021",
  },
] as const

export const DECREE_93_CRITERIA: readonly Decree93Criterion[] = [
  // Phase 1: Trước vận động (3 items)
  {
    id: "dedicated-bank-account",
    phase: "before",
    order: 1,
    articleRef: "Khoản 2 Điều 17 NĐ 93/2021",
    title: "Mở tài khoản ngân hàng riêng cho từng đợt vận động",
    explanation:
      "Mở một tài khoản riêng tại ngân hàng thương mại cho từng cuộc vận động, tuyệt đối không dùng chung với tài khoản chi tiêu cá nhân hay các chiến dịch khác để tránh lẫn dòng tiền.",
    giveAutomation:
      "Give.vn khóa 1 tài khoản ngân hàng riêng cho mỗi chiến dịch, xác minh quyền sở hữu trước khi công khai và giữ tách biệt đến khi hoàn tất giải trình.",
    actionHint:
      "Mở ngay 1 tài khoản ngân hàng riêng biệt dành duy nhất cho đợt vận động này và không phát sinh giao dịch cá nhân trên tài khoản đó.",
  },
  {
    id: "public-opening-notice",
    phase: "before",
    order: 2,
    articleRef: "Khoản 1 Điều 17 NĐ 93/2021",
    title: "Công khai mục đích, phạm vi, thời gian và phương thức tiếp nhận trước khi kêu gọi",
    explanation:
      "Thông báo công khai trên phương tiện truyền thông trước khi vận động về mục đích, phạm vi, phương thức, hình thức quyên góp, tài khoản tiếp nhận, địa điểm tiếp nhận và thời gian cam kết phân phối.",
    giveAutomation:
      "Trang chiến dịch trên Give.vn hiển thị chuẩn hóa mục tiêu, thời hạn, tài khoản đã xác minh và kèm sẵn Mẫu 1 Thông báo mở vận động theo Điều 17.",
    actionHint:
      "Soạn và đăng công khai Thông báo mở đợt vận động (dùng Mẫu 1 bên dưới) trên các kênh truyền thông trước khi nhận khoản ủng hộ đầu tiên.",
  },
  {
    id: "commune-committee-notice",
    phase: "before",
    order: 3,
    articleRef: "Khoản 1 Điều 17 NĐ 93/2021",
    title: "Thông báo bằng văn bản đến UBND cấp xã nơi cư trú hoặc đặt trụ sở",
    explanation:
      "Gửi văn bản thông báo (nêu rõ mục đích, phạm vi, tài khoản tiếp nhận, thời gian vận động và cam kết phân phối) đến UBND cấp xã nơi cá nhân cư trú hoặc theo thẩm quyền của tổ chức để theo dõi, phối hợp.",
    giveAutomation:
      "Give.vn tạo sẵn bản in sạch Mẫu 1 Thông báo Điều 17 để bạn điền thông tin, in ra gửi UBND cấp xã và lưu biên nhận cùng hồ sơ chiến dịch.",
    actionHint:
      "In và gửi văn bản thông báo mở đợt vận động tới UBND cấp xã nơi cư trú/đặt trụ sở, sau đó lưu giữ bản sao hoặc giấy xác nhận đã tiếp nhận.",
  },

  // Phase 2: Trong vận động (3 items)
  {
    id: "exclusive-account-reconciliation",
    phase: "during",
    order: 4,
    articleRef: "Khoản 2 Điều 17 & Điều 19 NĐ 93/2021",
    title: "Tiếp nhận độc quyền qua tài khoản đã công bố kèm mã đối soát",
    explanation:
      "Chỉ tiếp nhận tiền quyên góp qua duy nhất số tài khoản đã thông báo công khai; gắn nội dung/mã đối soát rõ ràng để dễ dàng xác nhận từng lượt ủng hộ và đối chiếu với sao kê.",
    giveAutomation:
      "Mỗi lượt ủng hộ trên Give.vn tự tạo mã VietQR gắn mã đối soát GV duy nhất để tiền về thẳng tài khoản chiến dịch và tự khớp sao kê 47 ngân hàng tại Việt Nam.",
    actionHint:
      "Chỉ đăng duy nhất 1 số tài khoản đã công bố và hướng dẫn người ủng hộ chuyển khoản kèm mã đối soát riêng để tránh thất lạc hoặc nhầm giao dịch.",
  },
  {
    id: "receipt-ledger-recording",
    phase: "during",
    order: 5,
    articleRef: "Khoản 3 Điều 17 & Điều 19 NĐ 93/2021",
    title: "Ghi chép đầy đủ sổ theo dõi tiền và hiện vật tiếp nhận",
    explanation:
      "Mở sổ ghi chép đầy đủ, kịp thời toàn bộ kết quả tiếp nhận tiền và hiện vật (ngày giờ, giá trị, danh sách người đóng góp hoặc ghi nhận ẩn danh theo yêu cầu).",
    giveAutomation:
      "Give.vn tự động cập nhật sổ cái thu–chi công khai từ tệp sao kê CSV/Excel và tự ẩn thông tin nhạy cảm (số điện thoại, CCCD) để bảo vệ dữ liệu cá nhân người ủng hộ. Khi đăng bản tin cập nhật tiến độ hoặc giải ngân trong trang quản lý chiến dịch, bộ quét dữ liệu cá nhân theo Nghị định 13/2023 chạy 100% cục bộ trên trình duyệt giúp tự động che ẩn 1 chạm số điện thoại, CCCD, số tài khoản, email và mã bệnh nhân người thụ hưởng trong khi vẫn giữ nguyên các con số tiền VNĐ, kèm nhắc đăng Công khai cho cập nhật tài chính theo Nghị định 93 và tùy chọn Trợ lý biên tập AI không tự ghi đè.",
    actionHint:
      "Cập nhật sổ theo dõi thu chi định kỳ từ sao kê ngân hàng và lập phiếu/danh sách theo dõi hiện vật ngay tại thời điểm tiếp nhận.",
  },
  {
    id: "stop-within-90-days",
    phase: "during",
    order: 6,
    articleRef: "Khoản 2 Điều 8, Điểm a Khoản 1 Điều 9 & Khoản 2 Điều 17 NĐ 93/2021",
    title: "Dừng tiếp nhận đúng thời hạn công bố & khóa nhận thêm (đối chiếu mốc 90 ngày khi thuộc Điều 8)",
    explanation:
      "Tổ chức (Điều 6) cứu trợ thiên tai, dịch bệnh, sự cố nhận tối đa 90 ngày từ ngày phát động (Khoản 2 Điều 8), trừ cam kết với bên đóng góp hoặc Ban Vận động cấp tỉnh trở lên kéo dài (không tự gia hạn; Điều 9). Cá nhân theo Điều 17 & Mẫu 01; bệnh hiểm nghèo hay mục đích khác vẫn theo luật & cam kết.",
    giveAutomation:
      "Give.vn tự động dừng nhận ủng hộ mới khi đến mốc đóng chiến dịch, tắt mã VietQR và hiển thị công khai thời điểm kết thúc tiếp nhận.",
    actionHint:
      "Ấn định rõ ngày kết thúc tiếp nhận. Nếu là cơ quan, tổ chức thuộc Điều 6 vận động thiên tai, dịch bệnh, sự cố, đối chiếu mốc 90 ngày kể từ ngày phát động (Khoản 2 Điều 8; chỉ vượt 90 ngày theo cam kết với bên đóng góp hoặc quyết định kéo dài của Ban Vận động cấp tỉnh trở lên, không tự gia hạn) và dừng nhận, đóng tài khoản khi hết hạn (Điểm a Khoản 1 Điều 9). Cá nhân thực hiện thông báo và báo ngân hàng dừng nhận theo Khoản 2 Điều 17 & Mẫu số 01 Phụ lục; các mục đích khác vẫn dừng nhận đúng hạn đã cam kết.",
  },

  // Phase 3: Giải ngân & Công khai sao kê (4 items)
  {
    id: "local-authority-coordination",
    phase: "after",
    order: 7,
    articleRef: "Điều 18 NĐ 93/2021",
    title: "Phối hợp UBND / UBMTTQ địa phương nơi thụ hưởng xác định danh sách nhận hỗ trợ",
    explanation:
      "Thông báo và phối hợp với UBND hoặc UBMTTQ địa phương nơi tiếp nhận hỗ trợ để thống nhất phạm vi, đối tượng, mức hỗ trợ và thời gian trao tặng, bảo đảm đúng đối tượng và không trùng lặp.",
    giveAutomation:
      "Give.vn cho phép đính kèm văn bản phối hợp địa phương, danh sách nhận hỗ trợ (đã che thông tin riêng tư) và biên bản bàn giao ngay trên từng đợt giải ngân.",
    actionHint:
      "Liên hệ UBND hoặc UBMTTQ địa phương nơi thụ hưởng trước khi chi tiền/mua hàng để chốt danh sách nhận hỗ trợ và lịch trao tặng có xác nhận.",
  },
  {
    id: "full-bank-statement-disclosure",
    phase: "after",
    order: 8,
    articleRef: "Điều 19 NĐ 93/2021",
    title: "Công khai toàn bộ sao kê ngân hàng đầu vào & đầu ra",
    explanation:
      "Công bố nguyên vẹn toàn bộ sao kê tài khoản vận động từ lúc mở đến lúc đóng (gồm tất cả giao dịch ghi có, ghi nợ, số dư đầu kỳ và số dư cuối kỳ) để cộng đồng kiểm chứng độc lập.",
    giveAutomation:
      "Sổ cái sao kê công khai của từng chiến dịch trên Give.vn hiển thị cả chiều thu lẫn chiều chi từ sao kê ngân hàng, kiểm tra chuỗi số dư liên tục và tự tổng hợp Báo cáo minh bạch Nghị định 93 chuẩn khổ A4 trên trang báo cáo công khai của chiến dịch — đối soát số tiền VNĐ chính xác đến từng đồng (tổng thực nhận, tổng đã giải ngân, tổng hoàn trả, số dư còn lại và tỷ lệ giải trình khoản chi tối đa 99% nếu vẫn còn giao dịch chi chưa giải trình), cho phép tải CSV hoặc in và xuất PDF trực tiếp ngay trên trình duyệt (không tạo hay lưu tệp PDF trên máy chủ) kèm mã QR vector đối chiếu trực tiếp về sổ cái sao kê và trang báo cáo công khai.",
    actionHint:
      "Xuất đầy đủ sao kê ngân hàng toàn đợt (cả đầu vào, đầu ra và số dư liên tục) và đăng công khai nguyên vẹn, chỉ che các thông tin cá nhân nhạy cảm cần thiết.",
  },
  {
    id: "disbursement-vouchers-disclosure",
    phase: "after",
    order: 9,
    articleRef: "Điều 19 NĐ 93/2021",
    title: "Công khai chứng từ giải ngân, biên bản giao nhận trong thời hạn quy định",
    explanation:
      "Công khai chi tiết kết quả phân phối, hóa đơn mua sắm, chứng từ chuyển khoản chi và biên bản giao nhận có xác nhận ngay sau khi kết thúc phân phối (chậm nhất theo mốc thời gian công khai của Điều 19).",
    giveAutomation:
      "Give.vn gắn trực tiếp ảnh hóa đơn và biên bản bàn giao vào từng khoản chi đầu ra trên sao kê, tích hợp công cụ che thông tin cá nhân theo Nghị định 13/2023 (CCCD/CMND, số điện thoại, địa chỉ, số tài khoản, mã QR) 100% cục bộ trên trình duyệt kèm tự động xóa thông tin vị trí chụp và thiết bị ẩn trong ảnh khi lưu WebP, tùy chọn AI đọc hóa đơn & đối chiếu số tiền chính xác trong bộ nhớ xử lý tạm thời không lưu trữ (chủ chiến dịch chủ động bấm, không tự ghi đè) và tự động hiển thị tỷ lệ giải trình trên Thẻ điểm minh bạch. Song song đó, khi đăng bản tin cập nhật giải ngân công khai trong trang quản lý chiến dịch, bộ quét dữ liệu cá nhân cục bộ trên trình duyệt tự phát hiện và che 1 chạm số điện thoại, CCCD và mã bệnh nhân người thụ hưởng trong khi vẫn giữ nguyên số tiền VNĐ.",
    actionHint:
      "Tập hợp đầy đủ hóa đơn, ủy nhiệm chi, biên bản bàn giao có chữ ký xác nhận và công bố Báo cáo kết quả (Mẫu 2 bên dưới) đúng hạn sau khi hoàn tất phân phối.",
  },
  {
    id: "document-archiving",
    phase: "after",
    order: 10,
    articleRef: "Điều 19 & Điều 20 NĐ 93/2021",
    title: "Lưu trữ đầy đủ hồ sơ, hóa đơn, chứng từ phục vụ kiểm tra và đối chiếu",
    explanation:
      "Lưu trữ đầy đủ, khoa học toàn bộ thông báo vận động, sao kê ngân hàng, hóa đơn mua hàng, biên bản giao nhận và báo cáo tổng kết để cung cấp khi cơ quan có thẩm quyền hoặc người đóng góp yêu cầu đối chiếu.",
    giveAutomation:
      "Give.vn hỗ trợ soạn báo cáo tổng kết tác động và tóm tắt tri ân chia sẻ công khai ngay tại mục báo cáo tổng kết trong trang quản lý chiến dịch với số dư quyết toán đối soát chính xác đến từng đồng VNĐ, bộ quét & che ẩn dữ liệu cá nhân 1 chạm chạy 100% cục bộ trên trình duyệt theo Nghị định 13/2023/NĐ-CP (bảo vệ số điện thoại, CCCD, số tài khoản, email, mã bệnh nhân; giữ nguyên số tiền VNĐ, ngày tháng và @give.vn) cùng tùy chọn Trợ lý AI báo cáo tổng kết (áp dụng 1 chạm có Hoàn tác, không tự động đăng) và liên kết trực tiếp tới trang Báo cáo minh bạch chuẩn khổ A4 của chiến dịch để in giấy hoặc xuất PDF 100% cục bộ trên trình duyệt (không tạo hay lưu tệp PDF trên máy chủ) song song với tải CSV và tệp JSON tóm tắt. Mỗi bản in đều gắn mã QR vector trỏ trực tiếp về sổ cái sao kê công khai và trang báo cáo chính tắc của chiến dịch giúp nhà hảo tâm, doanh nghiệp tài trợ và cơ quan quản lý quét đối chiếu số liệu trực tuyến bất kỳ lúc nào — đồng thời loại bỏ hoàn toàn số tài khoản ngân hàng thô, danh tính cá nhân người ủng hộ và thông tin liên hệ riêng của ban tổ chức theo Nghị định 13/2023/NĐ-CP. Ngoài ra, bất kỳ ai cũng có thể kiểm chứng tính toàn vẹn SHA-256 của gói hồ sơ .zip hoặc các tệp kèm MANIFEST.txt 100% cục bộ trên trình duyệt tại /minh-bach#kiem-chung-ho-so.",
    actionHint:
      "Đóng tập bản gốc chứng từ giấy và sao lưu bản scan/sao kê số ở ít nhất 2 nơi an toàn để sẵn sàng cung cấp khi có yêu cầu kiểm tra, đối chiếu.",
  },
] as const

const VALID_CRITERION_IDS = new Set<string>(DECREE_93_CRITERIA.map((item) => item.id))

export const DECREE_93_FAQS: readonly Decree93FaqItem[] = [
  {
    id: "nd93-individual-eligibility",
    question: "Cá nhân có được tự đứng ra kêu gọi, vận động quyên góp theo Nghị định 93/2021 không?",
    answer:
      "Có. Nghị định 93/2021/NĐ-CP công nhận cá nhân có đủ năng lực hành vi dân sự được tham gia vận động, tiếp nhận và phân phối nguồn đóng góp tự nguyện hỗ trợ khắc phục khó khăn do thiên tai, dịch bệnh, sự cố hoặc hỗ trợ bệnh nhân mắc bệnh hiểm nghèo. Khi thực hiện, cá nhân cần thông báo công khai mục đích, thời gian, mở tài khoản riêng, thông báo tới UBND cấp xã nơi cư trú và công khai đầy đủ sao kê, chứng từ theo Điều 17, 18 và 19.",
  },
  {
    id: "nd93-separate-account",
    question: "Tại sao bắt buộc phải mở tài khoản ngân hàng riêng cho từng đợt vận động?",
    answer:
      "Khoản 2 Điều 17 Nghị định 93/2021 quy định cá nhân vận động phải mở tài khoản riêng tại ngân hàng thương mại theo từng cuộc vận động để tiếp nhận và quản lý toàn bộ tiền đóng góp tự nguyện. Tài khoản riêng giúp tách bạch hoàn toàn tiền thiện nguyện khỏi chi tiêu cá nhân, bảo đảm chuỗi số dư sao kê minh bạch và giảm thiểu tranh chấp khi giải trình.",
  },
  {
    id: "nd93-90-day-limit",
    question: "Thời gian tiếp nhận quyên góp và mốc 90 ngày theo Nghị định 93/2021 được áp dụng ra sao?",
    answer:
      "Theo Khoản 2 Điều 8 Nghị định 93/2021/NĐ-CP, mốc thời gian tiếp nhận không quá 90 ngày kể từ ngày phát động cuộc vận động áp dụng đối với các cơ quan, tổ chức, đơn vị quy định tại Điều 6 khi vận động khắc phục khó khăn do thiên tai, dịch bệnh, sự cố. Quy định này có hai ngoại lệ: (1) thực hiện theo cam kết với tổ chức, cá nhân đóng góp; hoặc (2) trường hợp cần thiết, Ban Vận động cấp tỉnh trở lên quyết định kéo dài thời gian tiếp nhận đóng góp tự nguyện (đơn vị vận động không tự quyết định gia hạn). Khi hết thời gian tiếp nhận hoặc thời gian kéo dài theo quyết định của cấp có thẩm quyền, đơn vị phải kết thúc tiếp nhận và đóng tài khoản tiếp nhận theo Điểm a Khoản 1 Điều 9. Đối với cá nhân vận động, nghĩa vụ thông báo công khai, gửi UBND cấp xã và báo ngân hàng dừng nhận khi hết thời hạn cam kết được điều chỉnh riêng tại Điều 17 và Mẫu số 01 Phụ lục (không tự động đồng nhất với Khoản 2 Điều 8 của tổ chức). Các đợt hỗ trợ bệnh nhân mắc bệnh hiểm nghèo (Điều 22–24) hoặc mục đích thiện nguyện, cộng đồng khác nằm ngoài phạm vi Khoản 2 Điều 8, nhưng không có nghĩa là không chịu quy định pháp luật liên quan hay bỏ qua cam kết thời hạn — ban tổ chức vẫn cần dừng tiếp nhận đúng mốc đã công bố và công khai kết quả minh bạch.",
  },
  {
    id: "nd93-public-disclosure",
    question: "Những tài liệu nào cần công khai sau khi kết thúc phân phối nguồn đóng góp?",
    answer:
      "Theo Điều 19 Nghị định 93/2021/NĐ-CP, cá nhân/tổ chức vận động cần công khai văn bản thông báo vận động, kết quả tiếp nhận (tổng số tiền và hiện vật kèm toàn bộ sao kê ngân hàng đầu vào – đầu ra), kết quả phân phối (danh sách, số lượng, giá trị hỗ trợ theo địa bàn) cùng hóa đơn, chứng từ giải ngân và biên bản bàn giao có xác nhận. Trên Give.vn, ban tổ chức có thể soạn báo cáo tổng kết tác động kèm tóm tắt tri ân tại mục báo cáo tổng kết trong trang quản lý chiến dịch (đối soát số dư quyết toán chính xác đến từng đồng, quét & che ẩn dữ liệu cá nhân 1 chạm cục bộ theo Nghị định 13/2023/NĐ-CP) và liên kết trực tiếp sang trang Báo cáo minh bạch khổ A4 công khai của chiến dịch tổng hợp số liệu đối soát VNĐ chính xác đến từng đồng (thực nhận, giải ngân, hoàn trả, còn lại; tỷ lệ giải trình khoản chi tối đa 99% khi còn giao dịch chi chưa giải trình), in hoặc xuất PDF 100% cục bộ trên trình duyệt (không tạo hay lưu tệp PDF trên máy chủ) kèm mã QR vector đối chiếu trực tiếp về sổ cái sao kê và trang báo cáo công khai, đồng thời loại bỏ số tài khoản ngân hàng thô, danh tính cá nhân người ủng hộ và liên hệ riêng của ban tổ chức theo Nghị định 13/2023/NĐ-CP. Ban tổ chức vẫn cần lưu trữ đầy đủ hồ sơ gốc để phục vụ kiểm tra, đối chiếu khi có yêu cầu.",
  },
  {
    id: "nd93-give-automation",
    question: "Give.vn tự động hóa những bước nào để giảm gánh nặng thủ tục Nghị định 93/2021?",
    answer:
      "Give.vn không giữ hộ tiền mà hỗ trợ hạ tầng minh bạch 0% phí nền tảng: khóa 1 tài khoản ngân hàng riêng đã xác minh cho từng chiến dịch, tạo mã VietQR kèm mã đối soát GV tự động cho mỗi lượt ủng hộ, nhập và đối soát sao kê CSV/Excel (.xlsx) tự động cho 47 ngân hàng tại Việt Nam (gồm 9 mẫu chuẩn chuyên biệt: MB Bank, Vietcombank, BIDV, ACB, Techcombank, VPBank, TPBank, VietinBank, Sacombank) cùng công cụ kiểm tra cục bộ PDF/CSV/Excel trên trình duyệt tại /kiem-tra-sao-ke, tự động ẩn số điện thoại và CCCD, gắn chứng từ giải ngân lên từng khoản chi và tạo sẵn Báo cáo minh bạch khổ A4 trên trang báo cáo công khai của từng chiến dịch (in hoặc xuất PDF cục bộ ngay trên trình duyệt, không tạo hay lưu tệp PDF trên máy chủ, đối soát VNĐ chính xác đến từng đồng, gắn mã QR vector đối chiếu trực tiếp về sổ cái sao kê và trang báo cáo công khai, tuân thủ loại bỏ dữ liệu cá nhân thô theo Nghị định 13/2023/NĐ-CP). Khi đăng bản tin cập nhật tiến độ hoặc soạn báo cáo tổng kết tác động & tóm tắt tri ân cuối chiến dịch trong trang quản lý chiến dịch (đối soát số dư quyết toán chính xác đến từng đồng và liên kết trực tiếp tới trang báo cáo minh bạch A4 của chiến dịch), Give.vn còn tích hợp bộ quét dữ liệu cá nhân theo Nghị định 13/2023 và nút che ẩn 1 chạm chạy 100% cục bộ trên trình duyệt (bảo vệ số điện thoại, CCCD, mã bệnh nhân người thụ hưởng trong khi giữ nguyên số tiền VNĐ, ngày tháng và @give.vn), nhắc đặt chế độ Công khai cho các bản tin tài chính/giải ngân theo Nghị định 93 và cung cấp tùy chọn Trợ lý biên tập AI & Trợ lý AI báo cáo tổng kết (áp dụng chủ động, có Hoàn tác, không tự ghi đè hay tự động đăng).",
  },
  {
    id: "nd93-decree-13-evidence-redaction",
    question:
      "Làm sao công khai hóa đơn, biên nhận giải ngân theo Điều 19 mà không làm lộ CCCD, số điện thoại người thụ hưởng theo Nghị định 13/2023?",
    answer:
      "Trong mục quản lý chứng từ giải ngân dành riêng cho chủ chiến dịch, Give.vn tích hợp sẵn công cụ che dữ liệu cá nhân chạy 100% cục bộ ngay trên trình duyệt để chủ chiến dịch bôi đen hoặc làm mờ CCCD/CMND, số điện thoại, địa chỉ nhà riêng, số tài khoản cá nhân và mã QR trước khi tải lên — kết hợp tự động xóa thông tin vị trí chụp và thiết bị ẩn trong tệp ảnh khi lưu định dạng WebP. Ngoài ra, chủ chiến dịch có thể chủ động bấm tùy chọn AI đọc hóa đơn để đối chiếu số tiền chính xác đến từng đồng VNĐ và nhận cảnh báo vùng thông tin nhạy cảm cần che; ảnh chỉ được đọc tạm trong bộ nhớ xử lý tạm thời của máy chủ rồi xóa ngay sau khi trả kết quả, không lưu ảnh gốc, không ghi nhật ký dữ liệu cá nhân và chỉ áp dụng gợi ý khi bạn chủ động xác nhận (có nút Hoàn tác). Tương tự, khi đăng bản tin cập nhật tiến độ hoặc giải ngân cũng như khi soạn báo cáo tổng kết tác động trong trang quản lý chiến dịch, cả chủ chiến dịch lẫn đồng tổ chức biên tập viên đều được bộ quét dữ liệu cá nhân chạy 100% cục bộ trên trình duyệt cảnh báo và che ẩn 1 chạm số điện thoại, CCCD, mã bệnh nhân (giữ nguyên số tiền VNĐ, ngày tháng và @give.vn), đồng thời nhắc đặt chế độ Công khai với các cập nhật tài chính theo Nghị định 93.",
  },
] as const

/**
 * Pure scoring engine for the 10-point Decree 93/2021 self-assessment.
 * Deduplicates input IDs and ignores unknown IDs deterministically.
 */
export function evaluateDecree93Checklist(checkedIds: Iterable<string>): Decree93Evaluation {
  const checkedSet = new Set<string>()
  for (const id of checkedIds) {
    if (VALID_CRITERION_IDS.has(id)) {
      checkedSet.add(id)
    }
  }

  const total = DECREE_93_CRITERIA.length
  const completedIds: string[] = []
  const missingCriteria: Decree93Criterion[] = []

  for (const criterion of DECREE_93_CRITERIA) {
    if (checkedSet.has(criterion.id)) {
      completedIds.push(criterion.id)
    } else {
      missingCriteria.push(criterion)
    }
  }

  const score = completedIds.length
  const percentage = total === 0 ? 0 : Math.round((score / total) * 100)

  const phaseScores: Decree93PhaseScore[] = DECREE_93_PHASES.map((phase) => {
    const phaseItems = DECREE_93_CRITERIA.filter((item) => item.phase === phase.id)
    const phaseCompleted = phaseItems.filter((item) => checkedSet.has(item.id)).length
    const phaseTotal = phaseItems.length
    return {
      phase,
      completed: phaseCompleted,
      total: phaseTotal,
      percentage: phaseTotal === 0 ? 0 : Math.round((phaseCompleted / phaseTotal) * 100),
    }
  })

  if (score === total) {
    return {
      score,
      total,
      percentage,
      tier: "ready",
      tierLabel: "Tuân thủ xuất sắc",
      tierDescription:
        "Bạn đã rà soát đủ 10/10 tiêu chí trọng yếu theo Nghị định 93/2021/NĐ-CP. Hãy tiếp tục lưu trữ đầy đủ bản gốc sao kê, hóa đơn và biên bản bàn giao để sẵn sàng đối chiếu.",
      badgeTone: "brand",
      calloutTone: "success",
      progressTone: "primary",
      phaseScores,
      completedIds,
      missingCriteria,
    }
  }

  if (score >= 7) {
    return {
      score,
      total,
      percentage,
      tier: "partial",
      tierLabel: "Cần bổ sung trước khi vận động/giải ngân",
      tierDescription: `Bạn đã đáp ứng ${score}/${total} tiêu chí. Cần hoàn tất nốt ${missingCriteria.length} đầu mục còn thiếu bên dưới trước khi kêu gọi rộng rãi hoặc chốt giải ngân để tránh thiếu sót hồ sơ.`,
      badgeTone: "warning",
      calloutTone: "warning",
      progressTone: "warning",
      phaseScores,
      completedIds,
      missingCriteria,
    }
  }

  return {
    score,
    total,
    percentage,
    tier: "high_risk",
    tierLabel: "Nguy cơ thiếu hồ sơ cao",
    tierDescription: `Mới đạt ${score}/${total} tiêu chí trọng yếu. Đợt vận động có nguy cơ thiếu chứng từ minh bạch hoặc vướng thủ tục theo Nghị định 93/2021 — hãy ưu tiên xử lý ngay các bước ở Giai đoạn 1 trước khi nhận quyên góp.`,
    badgeTone: "danger",
    calloutTone: "danger",
    progressTone: "danger",
    phaseScores,
    completedIds,
    missingCriteria,
  }
}

/**
 * Safely parses stored checklist IDs from localStorage JSON.
 * Never throws and filters out any unrecognized or non-string entries.
 */
export function parseStoredChecklistState(raw: string | null): string[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const seen = new Set<string>()
    const valid: string[] = []
    for (const entry of parsed) {
      if (typeof entry === "string" && VALID_CRITERION_IDS.has(entry) && !seen.has(entry)) {
        seen.add(entry)
        valid.push(entry)
      }
    }
    return valid
  } catch {
    return []
  }
}

/** Serializes normalized checklist criterion IDs for browser-local storage. */
export function serializeChecklistState(checkedIds: Iterable<string>): string {
  const evaluation = evaluateDecree93Checklist(checkedIds)
  return JSON.stringify(evaluation.completedIds)
}

const MS_PER_UTC_DAY = 86_400_000
const DMY_SLASH_DATE_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/
const DMY_DASH_DATE_RE = /^(\d{1,2})-(\d{1,2})-(\d{4})$/
const ISO_YMD_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

function parseStrictUtcCalendarDate(raw: string): number | null {
  let year: number
  let month: number
  let day: number

  const slashMatch = DMY_SLASH_DATE_RE.exec(raw)
  if (slashMatch) {
    day = Number(slashMatch[1])
    month = Number(slashMatch[2])
    year = Number(slashMatch[3])
  } else {
    const dashMatch = DMY_DASH_DATE_RE.exec(raw)
    if (dashMatch) {
      day = Number(dashMatch[1])
      month = Number(dashMatch[2])
      year = Number(dashMatch[3])
    } else {
      const isoMatch = ISO_YMD_DATE_RE.exec(raw)
      if (!isoMatch) return null
      year = Number(isoMatch[1])
      month = Number(isoMatch[2])
      day = Number(isoMatch[3])
    }
  }

  if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null
  }

  const utcMs = Date.UTC(year, month - 1, day)
  const check = new Date(utcMs)
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null
  }

  return utcMs
}

/**
 * Advisory calendar-day calculator for Decree 93/2021 receiving windows using
 * strict UTC calendar round-trip validation (`DD/MM/YYYY`, `DD-MM-YYYY`, or `YYYY-MM-DD`).
 *
 * Counts inclusive calendar days (`same day = 1 day`, e.g., `01/01/2026` to
 * `31/03/2026` = `90` days). Never returns a legal compliance or violation verdict:
 * - Keeps status neutral (`advisory_unspecified`) whenever organizer type or purpose is missing.
 * - Separates individual organizers (`advisory_individual`, Article 17 & Annex Form 01)
 *   and non-disaster purposes (`advisory_outside_article_8`) from Article 8(2).
 * - Applies the 90-day reference window ONLY to Article 6 organizations raising
 *   disaster/epidemic/incident relief, counted from `launchDate` when supplied
 *   (or noting the launch-date distinction when only receiving-start is provided),
 *   and accounts for both statutory extension pathways (`donor_commitment` and
 *   `committee_decision` by a provincial-level or higher fundraising committee).
 */
export function evaluateDecree93DateRange(
  startDate?: string,
  endDate?: string,
  context?: Decree93DateRangeContext
): Decree93DateRangeEvaluation {
  const startTrimmed = typeof startDate === "string" ? startDate.trim() : ""
  const endTrimmed = typeof endDate === "string" ? endDate.trim() : ""
  const launchTrimmed = typeof context?.launchDate === "string" ? context.launchDate.trim() : ""

  const startMs = startTrimmed.length > 0 ? parseStrictUtcCalendarDate(startTrimmed) : null
  const endMs = endTrimmed.length > 0 ? parseStrictUtcCalendarDate(endTrimmed) : null
  const launchMs = launchTrimmed.length > 0 ? parseStrictUtcCalendarDate(launchTrimmed) : null

  const invalidFields: Decree93DateRangeField[] = []
  if (launchTrimmed.length > 0 && launchMs === null) {
    invalidFields.push("launchDate")
  }
  if (startTrimmed.length > 0 && startMs === null) {
    invalidFields.push("startDate")
  }
  if (endTrimmed.length > 0 && endMs === null) {
    invalidFields.push("endDate")
  }

  if (invalidFields.length > 0) {
    return {
      status: "invalid_format",
      days: null,
      launchToEndDays: null,
      referenceDays: null,
      invalidFields,
      tone: "neutral",
    }
  }

  if (startMs === null || endMs === null) {
    return {
      status: "empty",
      days: null,
      launchToEndDays: null,
      referenceDays: null,
      tone: "neutral",
    }
  }

  const diffDays = Math.round((endMs - startMs) / MS_PER_UTC_DAY)
  if (diffDays < 0) {
    return {
      status: "reversed",
      days: null,
      launchToEndDays: null,
      referenceDays: null,
      reversedReason: "end_before_start",
      tone: "danger",
    }
  }

  if (launchMs !== null && endMs < launchMs) {
    return {
      status: "reversed",
      days: null,
      launchToEndDays: null,
      referenceDays: null,
      reversedReason: "end_before_launch",
      tone: "danger",
    }
  }

  const inclusiveDays = diffDays + 1
  const launchToEndDays = launchMs !== null ? Math.round((endMs - launchMs) / MS_PER_UTC_DAY) + 1 : null
  const measuredFromLaunchDate = launchToEndDays !== null
  const launchAfterReceivingStart = launchMs !== null && launchMs > startMs
  const referenceDays = launchToEndDays !== null ? Math.max(inclusiveDays, launchToEndDays) : inclusiveDays

  const organizerType: Decree93OrganizerType = context?.organizerType ?? "unspecified"
  const campaignPurpose: Decree93CampaignPurpose = context?.campaignPurpose ?? "unspecified"
  const extensionBasis: Decree93Article8ExtensionBasis = context?.extensionBasis ?? "none"

  const base = {
    days: inclusiveDays,
    launchToEndDays,
    referenceDays,
    measuredFromLaunchDate,
    launchAfterReceivingStart,
    organizerType,
    campaignPurpose,
    extensionBasis,
  } as const

  if (organizerType === "individual") {
    return { ...base, status: "advisory_individual", tone: "neutral" }
  }

  if (organizerType === "unspecified" || campaignPurpose === "unspecified") {
    return { ...base, status: "advisory_unspecified", tone: "neutral" }
  }

  if (campaignPurpose === "serious_illness" || campaignPurpose === "other_charitable") {
    return { ...base, status: "advisory_outside_article_8", tone: "neutral" }
  }

  if (referenceDays <= DECREE_93_MAX_DISASTER_DAYS) {
    return { ...base, status: "article_8_within_90_days", tone: "info" }
  }

  if (extensionBasis === "donor_commitment" || extensionBasis === "committee_decision") {
    return { ...base, status: "article_8_exception_documented", tone: "info" }
  }

  return { ...base, status: "article_8_over_90_days", tone: "warning" }
}

function cleanPlainField(value: string | undefined, fallback: string): string {
  if (!value) return fallback
  // Strip control characters and collapse whitespace so plain-text template
  // structure stays clean and free of injected markup or broken line breaks.
  const normalized = value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
  return normalized.length > 0 ? normalized : fallback
}

function buildOpeningNoticeDurationNote(input: NoticeTemplateInput): string {
  const organizerType = input.organizerType ?? "unspecified"
  const campaignPurpose = input.campaignPurpose ?? "unspecified"
  const extensionBasis = input.extensionBasis ?? "none"

  if (organizerType === "article_6_organization" && campaignPurpose === "disaster_relief") {
    const rangeEval = evaluateDecree93DateRange(input.startDate, input.endDate, {
      organizerType,
      campaignPurpose,
      extensionBasis,
      launchDate: input.launchDate,
    })
    const isConfirmedWithin90 = rangeEval.status === "article_8_within_90_days"

    if (!isConfirmedWithin90 && extensionBasis === "donor_commitment") {
      return "Lưu ý tham chiếu: Cơ quan, tổ chức thuộc Điều 6 vận động khắc phục thiên tai, dịch bệnh, sự cố áp dụng thời gian tiếp nhận theo cam kết với tổ chức, cá nhân đóng góp (ngoại lệ tại Khoản 2 Điều 8 NĐ 93/2021/NĐ-CP; đối chiếu từ ngày phát động cuộc vận động) và dừng tiếp nhận, đóng tài khoản khi hết hạn theo Điểm a Khoản 1 Điều 9."
    }
    if (!isConfirmedWithin90 && extensionBasis === "committee_decision") {
      return "Lưu ý tham chiếu: Cơ quan, tổ chức thuộc Điều 6 vận động khắc phục thiên tai, dịch bệnh, sự cố áp dụng thời gian kéo dài theo quyết định của Ban Vận động cấp tỉnh trở lên (Khoản 2 Điều 8 NĐ 93/2021/NĐ-CP; đơn vị vận động không tự quyết định gia hạn) và dừng tiếp nhận, đóng tài khoản theo thời hạn được quyết định tại Điểm a Khoản 1 Điều 9."
    }
    return "Lưu ý tham chiếu: Đối với cơ quan, tổ chức thuộc Điều 6 vận động khắc phục thiên tai, dịch bệnh, sự cố, thời gian tiếp nhận thông thường không quá 90 ngày kể từ ngày phát động cuộc vận động theo Khoản 2 Điều 8 NĐ 93/2021/NĐ-CP (trừ trường hợp thực hiện theo cam kết với tổ chức, cá nhân đóng góp hoặc có quyết định kéo dài của Ban Vận động cấp tỉnh trở lên khi cần thiết — đơn vị vận động không tự gia hạn); kết thúc tiếp nhận và đóng tài khoản khi hết hạn theo Điểm a Khoản 1 Điều 9."
  }

  if (organizerType === "individual") {
    if (campaignPurpose === "serious_illness") {
      return "Lưu ý tham chiếu: Cá nhân vận động hỗ trợ bệnh nhân mắc bệnh hiểm nghèo thực hiện theo quy định riêng tại Chương III (Điều 22–24) NĐ 93/2021/NĐ-CP (không áp dụng mốc 90 ngày tại Khoản 2 Điều 8 của tổ chức cứu trợ thiên tai hay thủ tục thông báo thiên tai tại Điều 17 & Mẫu số 01 Phụ lục), đồng thời vẫn phải tuân thủ quy định liên quan, dừng nhận đúng thời hạn đã công bố/cam kết và công khai kết quả đầy đủ."
    }
    if (campaignPurpose === "other_charitable") {
      return "Lưu ý tham chiếu: Đợt vận động của cá nhân cho mục đích thiện nguyện, cộng đồng khác nằm ngoài phạm vi Khoản 2 Điều 8 và thủ tục cứu trợ thiên tai tại Điều 17 & Mẫu số 01 Phụ lục NĐ 93/2021/NĐ-CP, nhưng không có nghĩa là không có quy định hay cam kết thời hạn áp dụng — vẫn cần tuân thủ quy định pháp luật liên quan, dừng nhận đúng hạn đã công bố và công khai minh bạch."
    }
    if (campaignPurpose === "disaster_relief") {
      return "Lưu ý tham chiếu: Cá nhân vận động khắc phục thiên tai, dịch bệnh, sự cố thực hiện nghĩa vụ thông báo công khai, gửi UBND cấp xã và thông báo cho ngân hàng dừng tiếp nhận đóng góp khi hết thời hạn đã cam kết theo Điều 17 và Mẫu số 01 Phụ lục NĐ 93/2021/NĐ-CP (quy định riêng, không tự động đồng nhất với mốc 90 ngày tại Khoản 2 Điều 8 áp dụng cho cơ quan, tổ chức thuộc Điều 6)."
    }
    return "Lưu ý tham chiếu: Cá nhân vận động khắc phục thiên tai, dịch bệnh, sự cố thực hiện nghĩa vụ thông báo công khai, gửi UBND cấp xã và báo ngân hàng dừng tiếp nhận khi hết thời hạn cam kết theo Điều 17 và Mẫu số 01 Phụ lục NĐ 93/2021/NĐ-CP (quy định riêng, không tự động đồng nhất với Khoản 2 Điều 8 của tổ chức thuộc Điều 6); hỗ trợ bệnh nhân mắc bệnh hiểm nghèo thực hiện riêng theo Điều 22–24, còn mục đích thiện nguyện khác vẫn phải tuân thủ quy định pháp luật liên quan và thời hạn đã cam kết."
  }

  if (campaignPurpose === "serious_illness" || campaignPurpose === "other_charitable") {
    return "Lưu ý tham chiếu: Đợt hỗ trợ bệnh nhân mắc bệnh hiểm nghèo (Điều 22–24) hoặc mục đích thiện nguyện, cộng đồng khác nằm ngoài phạm vi mốc 90 ngày tại Khoản 2 Điều 8 NĐ 93/2021/NĐ-CP, nhưng vẫn phải tuân thủ quy định pháp luật liên quan, dừng tiếp nhận đúng thời hạn đã công bố/cam kết và công khai kết quả đầy đủ."
  }

  return "Lưu ý tham chiếu: Với cơ quan, tổ chức thuộc Điều 6 vận động khắc phục thiên tai, dịch bệnh, sự cố, thời gian tiếp nhận thông thường không quá 90 ngày kể từ ngày phát động cuộc vận động theo Khoản 2 Điều 8 NĐ 93/2021/NĐ-CP (trừ trường hợp thực hiện theo cam kết với tổ chức, cá nhân đóng góp hoặc có quyết định kéo dài của Ban Vận động cấp tỉnh trở lên khi cần thiết — đơn vị không tự gia hạn; dừng tiếp nhận và đóng tài khoản theo Điểm a Khoản 1 Điều 9). Cá nhân vận động khắc phục thiên tai, dịch bệnh, sự cố thực hiện nghĩa vụ thông báo và dừng tiếp nhận riêng theo Điều 17 và Mẫu số 01 Phụ lục; hỗ trợ bệnh nhân mắc bệnh hiểm nghèo (Điều 22–24) và các mục đích thiện nguyện khác ngoài Khoản 2 Điều 8 vẫn phải tuân thủ quy định liên quan và dừng nhận đúng thời hạn đã cam kết."
}

/**
 * Mẫu 1: Thông báo công khai mở đợt vận động đóng góp tự nguyện
 * (tham khảo theo Điều 17 Nghị định 93/2021/NĐ-CP).
 * Pure plain-text builder with zero HTML output.
 */
export function buildOpeningNoticeTemplate(input: NoticeTemplateInput = {}): string {
  const organizer = cleanPlainField(input.organizerName, "[Họ tên cá nhân / Tên tổ chức vận động]")
  const campaign = cleanPlainField(input.campaignTitle, "[Tên đợt vận động / chiến dịch quyên góp]")
  const locality = cleanPlainField(input.targetLocality, "[Xã/Phường, Quận/Huyện, Tỉnh/Thành phố thụ hưởng]")
  const allowLaunchDatePrefix =
    input.organizerType !== "individual" &&
    input.campaignPurpose !== "serious_illness" &&
    input.campaignPurpose !== "other_charitable"
  const launchDate = allowLaunchDatePrefix ? cleanPlainField(input.launchDate, "") : ""
  const startDate = cleanPlainField(input.startDate, "[Ngày/Tháng/Năm bắt đầu tiếp nhận]")
  const endDate = cleanPlainField(input.endDate, "[Ngày/Tháng/Năm kết thúc tiếp nhận đã công bố]")
  const disbursementDeadline = cleanPlainField(
    input.disbursementDeadline,
    "[Dự kiến hoàn tất trong vòng ... ngày sau khi đóng tiếp nhận]"
  )
  const bankAccount = cleanPlainField(input.bankAccountInfo, "[Số tài khoản riêng — Ngân hàng — Tên chủ tài khoản]")
  const launchDatePrefix = launchDate ? `Ngày phát động cuộc vận động: ${launchDate}. ` : ""
  const durationNote = buildOpeningNoticeDurationNote(input)

  return [
    "CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM",
    "Độc lập - Tự do - Hạnh phúc",
    "----------------------------------------",
    "",
    "THÔNG BÁO CÔNG KHAI",
    "Về việc mở đợt vận động, tiếp nhận nguồn đóng góp tự nguyện",
    "(Tham khảo thực hành theo Điều 17 Nghị định 93/2021/NĐ-CP)",
    "",
    "Kính gửi:",
    "- Ủy ban nhân dân xã/phường [Nơi cư trú / đặt trụ sở của đơn vị vận động];",
    "- Cộng đồng, quý nhà hảo tâm và các đơn vị đồng hành.",
    "",
    `1. Cá nhân / Tổ chức đứng ra vận động: ${organizer}`,
    `2. Tên đợt vận động: ${campaign}`,
    `3. Mục đích, phạm vi và địa bàn thụ hưởng: Hỗ trợ cộng đồng/đối tượng khó khăn tại ${locality}.`,
    "4. Hình thức và phương thức tiếp nhận:",
    `   - Tài khoản ngân hàng riêng cho đợt vận động: ${bankAccount}`,
    "   - Nội dung chuyển khoản khuyến nghị: [Tên đợt vận động / Mã đối soát GV]",
    "   - Tiếp nhận hiện vật (nếu có): [Ghi rõ địa điểm, người phụ trách và sổ theo dõi hiện vật]",
    `5. Thời gian tiếp nhận đóng góp: ${launchDatePrefix}Từ ${startDate} đến ${endDate} (${durationNote})`,
    `6. Thời gian cam kết phân phối, giải ngân: ${disbursementDeadline}.`,
    "7. Cam kết phối hợp & công khai minh bạch:",
    "   - Phối hợp UBND / UBMTTQ địa phương nơi thụ hưởng để xác định đúng đối tượng nhận hỗ trợ (Điều 18).",
    "   - Công khai toàn bộ sao kê ngân hàng đầu vào – đầu ra, danh sách phân phối, hóa đơn và biên bản bàn giao (Điều 19).",
    "   - Lưu trữ đầy đủ hồ sơ, chứng từ gốc phục vụ kiểm tra, đối chiếu khi có yêu cầu (Điều 19 & Điều 20).",
    "",
    "Liên hệ đầu mối tiếp nhận & giải đáp: [Số điện thoại / Email / Đường dẫn trang sao kê công khai]",
    "",
    "Ngày ...... tháng ...... năm ......",
    "NGƯỜI ĐẠI DIỆN VẬN ĐỘNG",
    `(Ký, ghi rõ họ tên: ${organizer})`,
  ].join("\n")
}

/**
 * Mẫu 2: Báo cáo công khai kết quả tiếp nhận và phân phối nguồn đóng góp tự nguyện
 * (tham khảo theo Điều 19 Nghị định 93/2021/NĐ-CP).
 * Pure plain-text builder with zero HTML output.
 */
export function buildClosingReportTemplate(input: NoticeTemplateInput = {}): string {
  const organizer = cleanPlainField(input.organizerName, "[Họ tên cá nhân / Tên tổ chức vận động]")
  const campaign = cleanPlainField(input.campaignTitle, "[Tên đợt vận động / chiến dịch quyên góp]")
  const locality = cleanPlainField(input.targetLocality, "[Xã/Phường, Quận/Huyện, Tỉnh/Thành phố thụ hưởng]")
  const startDate = cleanPlainField(input.startDate, "[Ngày/Tháng/Năm bắt đầu]")
  const endDate = cleanPlainField(input.endDate, "[Ngày/Tháng/Năm đóng tiếp nhận]")
  const bankAccount = cleanPlainField(input.bankAccountInfo, "[Số tài khoản riêng — Ngân hàng — Tên chủ tài khoản]")

  return [
    "CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM",
    "Độc lập - Tự do - Hạnh phúc",
    "----------------------------------------",
    "",
    "BÁO CÁO CÔNG KHAI KẾT QUẢ",
    "Tiếp nhận và phân phối nguồn đóng góp tự nguyện",
    "(Tham khảo thực hành theo Điều 19 Nghị định 93/2021/NĐ-CP)",
    "",
    `1. Cá nhân / Tổ chức vận động: ${organizer}`,
    `2. Tên đợt vận động: ${campaign}`,
    `3. Địa bàn thụ hưởng: ${locality}`,
    `4. Thời gian tiếp nhận đóng góp: Từ ${startDate} đến ${endDate}`,
    `5. Tài khoản ngân hàng riêng đã sử dụng: ${bankAccount}`,
    "",
    "I. KẾT QUẢ TIẾP NHẬN NGUỒN ĐÓNG GÓP",
    "- Tổng số lượt ủng hộ tiếp nhận qua tài khoản: [Số lượt] lượt.",
    "- Tổng số tiền thực nhận theo sao kê ngân hàng: [Tổng số tiền] đồng (số dư đầu kỳ: 0 đồng).",
    "- Tổng hiện vật tiếp nhận (nếu có): [Liệt kê chủng loại, số lượng và ước tính giá trị].",
    "- Đường dẫn / Bản sao kê ngân hàng đầu vào – đầu ra đính kèm: [Đường dẫn sổ cái công khai / Số trang sao kê].",
    "",
    "II. KẾT QUẢ PHÂN PHỐI VÀ GIẢI NGÂN",
    `- Đơn vị địa phương phối hợp (Điều 18): UBND / UBMTTQ ${locality}.`,
    "- Tổng số tiền đã giải ngân: [Tổng số tiền đã chi] đồng (đính kèm danh sách hóa đơn, ủy nhiệm chi, biên bản bàn giao).",
    "- Đối tượng thụ hưởng & số lượng hộ/cá nhân nhận hỗ trợ: [Số lượng] hộ/cá nhân.",
    "- Số dư tài khoản cuối kỳ (nếu còn): [Số dư cuối kỳ] đồng và phương án xử lý công khai theo quy định.",
    "",
    "III. HỒ SƠ CÔNG KHAI & CAM KẾT LƯU TRỮ (ĐIỀU 19 & ĐIỀU 20)",
    "1. Văn bản thông báo mở đợt vận động đã gửi UBND cấp xã.",
    "2. Toàn bộ sao kê ngân hàng tài khoản riêng (đầu vào, đầu ra, chuỗi số dư liên tục).",
    "3. Hóa đơn, chứng từ chuyển khoản chi và biên bản bàn giao có xác nhận của địa phương/bên nhận.",
    `4. Cam kết: ${organizer} chịu trách nhiệm trước pháp luật về tính trung thực của số liệu và lưu trữ đầy đủ chứng từ gốc để phục vụ kiểm tra, đối chiếu.`,
    "",
    "Ngày ...... tháng ...... năm ......",
    "NGƯỜI LẬP BÁO CÁO / ĐẠI DIỆN VẬN ĐỘNG",
    `(Ký, ghi rõ họ tên: ${organizer})`,
  ].join("\n")
}
