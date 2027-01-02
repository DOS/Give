import type { CampaignStarterTemplateId } from "./campaign-starter-templates"
import type { CrowdfundingProjectPresetId } from "./crowdfunding-calculator"

/**
 * Pure client-safe & SSR-safe starter playbook data and strict URL allowlist
 * parsers for the 3 priority Vietnamese crowdfunding verticals on
 * `/nha-sang-tao` and `/du-toan-goi-von?vertical=...` (Give v142D,
 * DOS/Give#1851).
 *
 * Strict invariants:
 * - Zero `server-only`, `node:*`, Supabase, React, or AI SDK imports.
 * - Zero network calls, zero cookies, 0 đồng AI spend.
 * - Zero U+2014 em-dashes in rendered copy; zero Safari < 16.4 lookbehind regexes.
 * - Honest neutral Vietnamese market context with explicit non-guarantee
 *   disclaimer; zero unverified third-party fee percentages; strictly separates
 *   creative crowdfunding from charity CSR / Decree 93.
 */

export type FoundingCreatorVerticalSlug = "indie-game" | "sach-truyen" | "san-pham-sang-tao"

export const DEFAULT_FOUNDING_CREATOR_VERTICAL: FoundingCreatorVerticalSlug = "indie-game"

export const FOUNDING_CREATOR_VERTICAL_SLUGS: readonly FoundingCreatorVerticalSlug[] = [
  "indie-game",
  "sach-truyen",
  "san-pham-sang-tao",
] as const

export interface VerticalRewardTier {
  readonly id: string
  readonly name: string
  readonly priceRangeLabel: string
  readonly summary: string
  readonly deliverables: string
}

export interface VerticalPreLaunchWeek {
  readonly week: 1 | 2 | 3 | 4
  readonly title: string
  readonly action: string
}

export interface VerticalCalculatorDefaults {
  readonly unitCostVnd: number
  readonly shippingVnd: number
  readonly moq: number
  readonly avgPledgeVnd: number
  readonly targetTemplate: CampaignStarterTemplateId
}

export interface FoundingCreatorVerticalPlaybook {
  readonly slug: FoundingCreatorVerticalSlug
  readonly label: string
  readonly shortLabel: string
  readonly headline: string
  readonly description: string
  readonly examples: readonly string[]
  readonly marketScaleLabel: string
  readonly avgPledgeLabel: string
  readonly moqGuidanceLabel: string
  readonly leadTimeLabel: string
  readonly marketContextNote: string
  readonly moqLeadTimeNote: string
  readonly calculatorPresetId: CrowdfundingProjectPresetId
  readonly calculatorDefaults: VerticalCalculatorDefaults
  readonly rewardTiers: readonly [VerticalRewardTier, VerticalRewardTier, VerticalRewardTier]
  readonly preLaunchChecklist: readonly [
    VerticalPreLaunchWeek,
    VerticalPreLaunchWeek,
    VerticalPreLaunchWeek,
    VerticalPreLaunchWeek,
  ]
}

export interface CohortComparisonRow {
  readonly id: string
  readonly criterion: string
  readonly giveBack: string
  readonly international: string
  readonly manualPreorder: string
}

export interface CohortQualificationItem {
  readonly id: string
  readonly title: string
  readonly detail: string
}

export const FOUNDING_CREATOR_MARKET_DISCLAIMER =
  "Các mốc quy mô 150 triệu đến 1,5 tỷ ₫ và mức ủng hộ bình quân 300.000 đến 500.000 ₫ chỉ là bối cảnh tham khảo từ các chiến dịch gọi vốn sáng tạo công khai tại Việt Nam, không phải dự báo hay bảo đảm kết quả gọi vốn cho từng dự án. Thông tin Kickstarter hiện hỗ trợ 25 quốc gia/vùng lãnh thổ và chưa hỗ trợ đăng ký trực tiếp từ Việt Nam dựa trên danh sách công khai (kiểm tra tháng 01/2027)."

export const FOUNDING_CREATOR_VERTICALS: readonly FoundingCreatorVerticalPlaybook[] = [
  {
    slug: "indie-game",
    label: "Indie Game & Board Game",
    shortLabel: "Indie Game & Board Game",
    headline: "Gọi vốn in ấn hộp game, bản chơi thử và phát hành đợt đầu cùng cộng đồng người chơi Việt",
    description:
      "Phù hợp với nhóm làm board game gốc Việt, trò chơi thẻ bài và studio indie game cần ngân sách in offset, hoàn thiện mỹ thuật, âm thanh hoặc phát hành phiên bản đầu tiên.",
    examples: [
      "Board game gốc Việt, bản mở rộng hoặc hộp sưu tầm đánh số",
      "Indie game cần hoàn thiện mỹ thuật, âm thanh hoặc bản thử nghiệm sớm",
      "Gói quà tặng Early Bird, bản chữ ký nhóm tác giả và bảng tên người đồng hành",
    ],
    marketScaleLabel: "150 triệu - 1,5 tỷ ₫",
    avgPledgeLabel: "500.000 ₫ / người",
    moqGuidanceLabel: "300 - 500 bộ (mẫu 500 bộ)",
    leadTimeLabel: "6 - 10 tuần in & lắp ráp",
    marketContextNote:
      "Tại Việt Nam, nhóm board game và indie game có cộng đồng chơi thử rất gắn kết, thường đạt quy mô 150 triệu đến 1,5 tỷ ₫ với mức ủng hộ bình quân khoảng 300.000 đến 500.000 ₫. Vì Kickstarter hiện mới hỗ trợ 25 quốc gia/vùng lãnh thổ và chưa có Việt Nam, gọi vốn nội địa qua VietQR giúp người chơi Việt ủng hộ thuận tiện mà không cần thẻ quốc tế.",
    moqLeadTimeNote:
      "Nên chốt báo giá xưởng in hộp cứng, khay định hình và thẻ bài từ mốc 300-500 bộ trước khi mở chiến dịch; cộng thêm 10% dự phòng cho lỗi in bù và đóng hộp chống móp khi giao liên tỉnh.",
    calculatorPresetId: "board-game",
    calculatorDefaults: {
      unitCostVnd: 120_000,
      shippingVnd: 26_500,
      moq: 500,
      avgPledgeVnd: 500_000,
      targetTemplate: "vn_indie_game_saas",
    },
    rewardTiers: [
      {
        id: "indie-early-bird",
        name: "Bậc 1 · Early Bird mở bán sớm",
        priceRangeLabel: "390.000 - 450.000 ₫",
        summary: "Tạo lực đẩy 48 giờ đầu cho cộng đồng chơi thử.",
        deliverables:
          "1 bộ game bản chuẩn (hoặc mã kích hoạt Early Access), giới hạn 50-100 suất kèm tên trên trang cảm ơn.",
      },
      {
        id: "indie-standard",
        name: "Bậc 2 · Tiêu chuẩn / Sưu tầm",
        priceRangeLabel: "490.000 - 650.000 ₫",
        summary: "Mức giá chủ lực cân bằng biên lợi nhuận và số lượng hòa vốn.",
        deliverables: "1 bộ game đầy đủ, bộ thẻ mở rộng độc quyền đợt gọi vốn và cập nhật nhật ký phát triển.",
      },
      {
        id: "indie-combo",
        name: "Bậc 3 · Combo nhóm bạn / Quán Board Game",
        priceRangeLabel: "1.350.000 - 2.200.000 ₫",
        summary: "Tăng giá trị đơn bình quân và giảm chi phí ship trên mỗi bộ.",
        deliverables: "3-5 bộ game, hộp lưu niệm có chữ ký đội ngũ và quyền xuất hiện tên trong sách luật hoặc credit.",
      },
    ],
    preLaunchChecklist: [
      {
        week: 1,
        title: "Chốt bản chơi thử & báo giá xưởng",
        action:
          "Hoàn thiện bộ prototype chơi được, chụp ảnh thực tế thành phần và xin báo giá in ở các mốc 300/500 bộ.",
      },
      {
        week: 2,
        title: "Tính hòa vốn & kiểm tra 3 bậc quà",
        action: "Nhập MOQ, đóng gói chống móp và phí ship nội địa vào Dự toán gọi vốn để xác định mục tiêu tối thiểu.",
      },
      {
        week: 3,
        title: "Tổ chức buổi chơi thử & gom danh sách chờ",
        action:
          "Mở buổi test tại quán board game hoặc Discord cộng đồng, thu danh sách người quan tâm trước ngày mở bán.",
      },
      {
        week: 4,
        title: "Dựng trang dự án & kế hoạch sổ cái",
        action:
          "Phác thảo câu chuyện, lịch giao quà rõ ràng, xác minh tài khoản nhận VietQR và mở chiến dịch khung 30-40 ngày.",
      },
    ],
  },
  {
    slug: "sach-truyen",
    label: "Sách, Truyện tranh & Xuất bản độc lập",
    shortLabel: "Sách & Truyện tranh",
    headline: "In ấn artbook, truyện tranh và ấn phẩm độc lập minh bạch tiến độ với độc giả",
    description:
      "Dành cho tác giả, họa sĩ truyện tranh và nhóm xuất bản độc lập muốn đặt in đợt đầu sách ảnh, artbook, tiểu thuyết hoặc tuyển tập tranh minh họa chất lượng cao.",
    examples: [
      "Truyện tranh dài tập, artbook hoặc ấn phẩm in bìa cứng kèm áo bọc",
      "Sách nghiên cứu, zine và ấn phẩm văn hóa phát hành giới hạn",
      "Hộp combo kèm bookmark, postcard tranh in và chữ ký tác giả",
    ],
    marketScaleLabel: "150 triệu - 800 triệu ₫",
    avgPledgeLabel: "350.000 ₫ / người",
    moqGuidanceLabel: "250 - 500 cuốn (mẫu 300 cuốn)",
    leadTimeLabel: "4 - 8 tuần xin phép & in ấn",
    marketContextNote:
      "Các dự án sách ảnh, truyện tranh và artbook Việt thường gọi vốn trong khoảng 150 triệu đến 800 triệu ₫ (nằm trong dải phổ biến 150 triệu đến 1,5 tỷ ₫) với mức ủng hộ bình quân khoảng 300.000 đến 500.000 ₫. Nhờ VietQR nội địa và cơ chế đạt 100% mục tiêu mới thanh toán, độc giả đặt trước dễ dàng mà tác giả không cần mở pháp nhân nước ngoài như các nền tảng quốc tế.",
    moqLeadTimeNote:
      "Cần tính trước thời gian xin giấy phép xuất bản, in test màu (proof) và bọc chống sốc 4 góc sách; mốc 300 cuốn giúp cân bằng giá in offset với sức chứa cộng đồng độc giả đợt đầu.",
    calculatorPresetId: "art-book",
    calculatorDefaults: {
      unitCostVnd: 85_000,
      shippingVnd: 30_500,
      moq: 300,
      avgPledgeVnd: 350_000,
      targetTemplate: "vn_boardgame_book",
    },
    rewardTiers: [
      {
        id: "book-standard",
        name: "Bậc 1 · Bản in tiêu chuẩn (Early Bird)",
        priceRangeLabel: "220.000 - 290.000 ₫",
        summary: "Mức giá dễ tiếp cận để mở rộng số lượng độc giả đặt trước.",
        deliverables: "1 cuốn ấn bản đợt đầu kèm bookmark in riêng cho người ủng hộ sớm.",
      },
      {
        id: "book-collector",
        name: "Bậc 2 · Hộp sưu tầm & chữ ký tác giả",
        priceRangeLabel: "350.000 - 490.000 ₫",
        summary: "Bậc phổ biến nhất giúp kéo mức ủng hộ bình quân về vùng 350.000-450.000 ₫.",
        deliverables: "1 cuốn bìa cứng hoặc bản đặc biệt có chữ ký, bộ 3-5 postcard minh họa và tên trên trang tri ân.",
      },
      {
        id: "book-boxset",
        name: "Bậc 3 · Bộ lưu niệm / Tủ sách bạn bè",
        priceRangeLabel: "850.000 - 1.400.000 ₫",
        summary: "Phù hợp người sưu tầm hoặc nhóm độc giả rủ nhau đặt chung.",
        deliverables: "2-3 cuốn kèm hộp cứng slipcase, bản in khổ A4 đánh số và phụ kiện vải hoặc huy hiệu.",
      },
    ],
    preLaunchChecklist: [
      {
        week: 1,
        title: "Hoàn thiện 15-20 trang mẫu & thủ tục in",
        action:
          "Xuất bản đọc thử (preview), kiểm tra quy trình liên kết nhà xuất bản và lấy báo giá giấy/bìa từ nhà in.",
      },
      {
        week: 2,
        title: "Lập dự toán in ấn, bọc góc & giao hàng",
        action:
          "Dùng Dự toán gọi vốn để cộng đủ chi phí chế bản, in thử màu, hộp carton chống móp và phí ship toàn quốc.",
      },
      {
        week: 3,
        title: "Chia sẻ hậu trường sáng tác & gom waitlist",
        action:
          "Đăng 3-5 bài giới thiệu nhân vật, trang phác thảo và mở danh sách nhận thông báo sớm trên trang cá nhân.",
      },
      {
        week: 4,
        title: "Hoàn tất trang gọi vốn & lịch giao sách",
        action:
          "Mở bản nháp mẫu Sách & Truyện tranh, ghi rõ mốc duyệt in, giao hàng dự kiến và cam kết sổ cái công khai.",
      },
    ],
  },
  {
    slug: "san-pham-sang-tao",
    label: "Nghệ thuật & Sản phẩm sáng tạo giới hạn",
    shortLabel: "Nghệ thuật & Sản phẩm giới hạn",
    headline: "Sản xuất lô giới hạn đầu tiên cho gốm thủ công, bản in nghệ thuật và đồ thiết kế",
    description:
      "Thiết kế cho nghệ sĩ, nhà thiết kế công nghiệp và xưởng thủ công ra mắt lô sản phẩm giới hạn theo đơn đặt trước, minh bạch nguyên liệu, khuôn mẫu và tiến độ chế tác.",
    examples: [
      "Bản in nghệ thuật đánh số, gốm thủ công và đồ trang trí sáng tạo",
      "Phụ kiện thiết kế hoặc thiết bị sáng tạo sản xuất theo lô nhỏ",
      "Ấn phẩm kỷ niệm cho triển lãm, đêm nhạc hoặc cộng đồng người hâm mộ",
    ],
    marketScaleLabel: "150 triệu - 1 tỷ ₫",
    avgPledgeLabel: "450.000 ₫ / người",
    moqGuidanceLabel: "150 - 300 suất (mẫu 200 suất)",
    leadTimeLabel: "5 - 9 tuần làm khuôn & hoàn thiện",
    marketContextNote:
      "Sản phẩm thủ công và thiết kế giới hạn tại Việt Nam thường gom vốn hiệu quả theo từng lô nhỏ 150-300 suất (quy mô tham khảo 150 triệu đến 1 tỷ ₫, ủng hộ bình quân 350.000 đến 500.000 ₫). Đặt trước theo mốc 100% mục tiêu giúp xưởng tránh tồn kho nguyên liệu mà không cần tự gom đơn rời rạc qua tin nhắn.",
    moqLeadTimeNote:
      "Với đồ gốm, gỗ hoặc phụ kiện dễ vỡ, hãy dành tối thiểu 12% dự phòng cho tỷ lệ hao hụt lúc nung/chế tác và đóng gói mút chống sốc 2 lớp trước khi chốt mức giá bán.",
    calculatorPresetId: "handmade-craft",
    calculatorDefaults: {
      unitCostVnd: 160_000,
      shippingVnd: 28_400,
      moq: 200,
      avgPledgeVnd: 450_000,
      targetTemplate: "vn_hardware_craft",
    },
    rewardTiers: [
      {
        id: "craft-mini",
        name: "Bậc 1 · Phụ kiện / Bản in mở đầu",
        priceRangeLabel: "250.000 - 350.000 ₫",
        summary: "Mốc vào nhẹ cho người yêu thích ủng hộ nghệ sĩ từ bước đầu.",
        deliverables: "1 ấn phẩm bản in nghệ thuật hoặc phụ kiện nhỏ cùng thiệp đánh số của đợt phát hành.",
      },
      {
        id: "craft-signature",
        name: "Bậc 2 · Tác phẩm chính giới hạn",
        priceRangeLabel: "450.000 - 690.000 ₫",
        summary: "Sản phẩm chủ lực thể hiện trọn vẹn chất liệu và câu chuyện chế tác.",
        deliverables: "1 sản phẩm chính đánh số thứ tự, hộp chống sốc thiết kế riêng và thẻ thông tin nguyên liệu.",
      },
      {
        id: "craft-collector",
        name: "Bậc 3 · Bộ sưu tập / Quà tặng đôi",
        priceRangeLabel: "1.100.000 - 1.800.000 ₫",
        summary: "Dành cho nhà sưu tầm hoặc khách mua làm quà tặng hoàn chỉnh.",
        deliverables: "Bộ 2-3 sản phẩm đồng bộ kèm phụ kiện bản giới hạn và giấy chứng nhận số thứ tự từ xưởng.",
      },
    ],
    preLaunchChecklist: [
      {
        week: 1,
        title: "Chế tác mẫu thật & kiểm thử đóng gói",
        action:
          "Làm ít nhất 2-3 sản phẩm mẫu hoàn chỉnh, quay video chi tiết chất liệu và thử nghiệm thả rơi hộp ship.",
      },
      {
        week: 2,
        title: "Tính tỷ lệ hao hụt & điểm hòa vốn",
        action: "Đưa chi phí khuôn mẫu, hao hụt sản xuất (12%) và phí vận chuyển hàng dễ vỡ vào Dự toán gọi vốn.",
      },
      {
        week: 3,
        title: "Kể câu chuyện xưởng & mở danh sách đặt sớm",
        action:
          "Đăng ảnh quy trình chế tác tại xưởng, số lượng giới hạn từng lô và mời cộng đồng đăng ký nhắc ngày mở bán.",
      },
      {
        week: 4,
        title: "Chuẩn bị bản nháp & minh bạch lịch giao",
        action:
          "Dùng mẫu Sản phẩm sáng tạo, chia rõ từng đợt giao hàng theo số thứ tự và công khai sổ cái nguyên liệu.",
      },
    ],
  },
] as const

export const COHORT_1_COMPARISON_ROWS: readonly CohortComparisonRow[] = [
  {
    id: "vietnam-eligibility",
    criterion: "Đăng ký trực tiếp tại Việt Nam",
    giveBack: "Hỗ trợ đăng ký và vận hành trực tiếp cho nhà sáng tạo tại Việt Nam",
    international:
      "Nhiều nền tảng lớn chưa hỗ trợ đăng ký trực tiếp từ Việt Nam (ví dụ: Kickstarter hỗ trợ 25 quốc gia/vùng lãnh thổ, chưa có Việt Nam)",
    manualPreorder:
      "Tự mở biểu mẫu hoặc bài đăng nhanh, nhưng thiếu trang gọi vốn chuẩn và khó tạo độ tin cậy với người ủng hộ mới",
  },
  {
    id: "platform-fee",
    criterion: "Phí nền tảng",
    giveBack: "0% phí nền tảng",
    international:
      "Áp dụng biểu phí nền tảng và phí xử lý thanh toán riêng tùy quốc gia (nên tự kiểm tra trước khi đăng ký)",
    manualPreorder: "0 đồng phí nền tảng, nhưng tốn nhiều giờ đối soát giao dịch và quản lý danh sách đơn thủ công",
  },
  {
    id: "payment-method",
    criterion: "Phương thức ủng hộ & nhận tiền",
    giveBack: "Chuyển khoản VietQR trực tiếp về tài khoản ngân hàng nội địa đã xác minh, không yêu cầu thẻ quốc tế",
    international: "Thường yêu cầu thẻ thanh toán quốc tế và tài khoản nhận tiền tại quốc gia được hỗ trợ",
    manualPreorder: "Chuyển khoản tay rời rạc, dễ sai nội dung chuyển khoản và khó khóa số lượng theo từng gói quà",
  },
  {
    id: "production-ledger",
    criterion: "Minh bạch chi phí sản xuất",
    giveBack: "Sổ cái sản xuất và sao kê giao dịch công khai gắn trực tiếp trên trang dự án",
    international: "Chủ yếu dựa vào bài cập nhật tiến độ thủ công của chủ dự án",
    manualPreorder: "Tự chụp ảnh sao kê đăng rời rạc trên mạng xã hội, dễ trôi bài và khó đối chiếu tổng thể",
  },
  {
    id: "custody-model",
    criterion: "Cơ chế dòng tiền",
    giveBack:
      "Không giữ tiền hộ: người ủng hộ chỉ cam kết trong thời gian gọi vốn; khi dự án đạt 100% mục tiêu, hệ thống mới mở thanh toán VietQR trực tiếp về tài khoản dự án (nếu không đạt, cam kết tự động hủy)",
    international: "Thường thu hộ qua cổng thanh toán quốc tế rồi giải ngân theo kỳ sau khi kết thúc đợt gọi vốn",
    manualPreorder:
      "Thường thu tiền trước ngay cả khi chưa đủ MOQ; nếu không đủ số lượng phải tự liên hệ hoàn trả từng người rất tốn công",
  },
  {
    id: "local-onboarding",
    criterion: "Đồng hành chuẩn bị ra mắt",
    giveBack: "Hỗ trợ chuẩn bị hoàn toàn miễn phí bằng tiếng Việt cho 5-10 dự án đầu tiên",
    international: "Tự triển khai theo tài liệu tiếng Anh, không có gói hỗ trợ bản địa hóa riêng cho Việt Nam",
    manualPreorder: "Tự xoay xở toàn bộ khâu dự toán hòa vốn, thiết kế thang quà và tư liệu truyền thông",
  },
] as const

export const COHORT_1_QUALIFICATION_CHECKLIST: readonly CohortQualificationItem[] = [
  {
    id: "prototype-or-plan",
    title: "Có bản mẫu thực tế hoặc kế hoạch sản xuất cụ thể",
    detail: "Đã có prototype, trang đọc thử, mẫu chế tác hoặc báo giá sơ bộ từ nhà in/xưởng sản xuất tại Việt Nam.",
  },
  {
    id: "budget-and-tiers",
    title: "Rà soát dự toán MOQ và thang quà 3 bậc rõ ràng",
    detail: "Đã tính chi phí sản xuất, đóng gói, phí ship nội địa và dự phòng phát sinh để xác định mục tiêu khả thi.",
  },
  {
    id: "verified-bank-vietqr",
    title: "Sẵn sàng xác minh tài khoản nhận VietQR chính chủ",
    detail:
      "Tiền ủng hộ chỉ mở thanh toán khi đạt 100% mục tiêu và đi thẳng về tài khoản dự án; Give.vn không giữ tiền hộ.",
  },
  {
    id: "open-production-ledger",
    title: "Cam kết cập nhật tiến độ và sổ cái sản xuất công khai",
    detail:
      "Chủ động chia sẻ các mốc sản xuất, lịch giao quà dự kiến và đối soát chi tiêu rõ ràng với cộng đồng ủng hộ.",
  },
] as const

function extractFirstQueryString(raw: unknown): string | null {
  if (typeof raw === "string") return raw
  if (Array.isArray(raw) && typeof raw[0] === "string") return raw[0]
  return null
}

/**
 * Strict allowlist parser for `?vertical=` query params.
 * Returns `null` for missing, empty, unknown, or non-allowlisted inputs
 * (including prototype keys and XSS strings).
 */
export function parseOptionalFoundingCreatorVertical(raw: unknown): FoundingCreatorVerticalSlug | null {
  const candidate = extractFirstQueryString(raw)
  if (candidate === null) return null
  const normalized = candidate.trim().toLowerCase()
  if (!normalized) return null
  for (const slug of FOUNDING_CREATOR_VERTICAL_SLUGS) {
    if (slug === normalized) return slug
  }
  return null
}

/**
 * Strict allowlist parser for `?vertical=` query params that fails closed
 * to `DEFAULT_FOUNDING_CREATOR_VERTICAL` (`"indie-game"`) on missing or
 * invalid inputs.
 */
export function parseFoundingCreatorVertical(raw: unknown): FoundingCreatorVerticalSlug {
  return parseOptionalFoundingCreatorVertical(raw) ?? DEFAULT_FOUNDING_CREATOR_VERTICAL
}

/** Returns the playbook definition for an allowlisted vertical slug (fails closed to default). */
export function getFoundingCreatorVertical(raw: unknown): FoundingCreatorVerticalPlaybook {
  const slug = parseFoundingCreatorVertical(raw)
  return FOUNDING_CREATOR_VERTICALS.find((item) => item.slug === slug) ?? FOUNDING_CREATOR_VERTICALS[0]
}

/** Builds a safe, allowlisted deep link into `/du-toan-goi-von?vertical=<slug>`. */
export function buildVerticalCalculatorHref(raw: unknown): string {
  const slug = parseFoundingCreatorVertical(raw)
  return `/du-toan-goi-von?vertical=${slug}`
}

/** Builds a safe, allowlisted deep link into `/tao-chien-dich?kind=creative&template=<templateId>`. */
export function buildVerticalDraftHref(raw: unknown): string {
  const vertical = getFoundingCreatorVertical(raw)
  return `/tao-chien-dich?kind=creative&template=${vertical.calculatorDefaults.targetTemplate}`
}
