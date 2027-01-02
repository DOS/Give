/**
 * Pure client-safe Vietnamese Organic SEO Guide Hub & Detail content and
 * Schema.org `@graph` (`BreadcrumbList` + `HowTo` + `FAQPage`) JSON-LD builders
 * for `/huong-dan` (Give v104B, DOS/Give#1425) and `/huong-dan/[slug]`
 * (Give v106B, DOS/Give#1447; expanded to 6 guides in Give v108B, DOS/Give#1469;
 * expanded to 8 guides in Give v110C, DOS/Give#1493; expanded to 9 guides with
 * Crowdfunding Creator Playbook first in Give v141B, DOS/Give#1835; expanded to
 * 10 guides with Backer Crowdfunding Safety Guide in Give v142E, DOS/Give#1852).
 *
 * STRICT INVARIANTS:
 * - Zero imports from `server-only`, `@/server/*`, `node:*`, `@/lib/supabase`,
 *   `ai`, or `@ai-sdk/*` (`client-boundary.test.ts`).
 * - Zero real PII (no phones, emails, CCCD, or bank account numbers; Decree 13 safe).
 * - Plain Vietnamese copy with zero internal vendor/fintech jargon
 *   (`plain-language-guard.test.ts`).
 * - Strictly `#1208`-neutral on CSR tax copy (zero `20%` CIT savings, zero
 *   `TT 96/2015`, and zero guaranteed tax-deduction claims).
 */

export const CANONICAL_HUONG_DAN_ORIGIN = "https://give.vn"
export const CANONICAL_HUONG_DAN_URL = `${CANONICAL_HUONG_DAN_ORIGIN}/huong-dan`

export type PublicGuideId =
  | "goi-von-cong-dong"
  | "nguoi-ung-ho-goi-von"
  | "kiem-tra-tu-thien"
  | "gay-quy-nghi-dinh-93"
  | "sao-ke-cong-khai"
  | "tai-tro-doi-ung-csr"
  | "ung-ho-an-toan"
  | "tao-chien-dich-minh-bach"
  | "lap-du-toan-giai-ngan"
  | "tao-poster-vietqr"

export const PUBLIC_GUIDE_SLUGS = [
  "goi-von-cong-dong",
  "nguoi-ung-ho-goi-von",
  "kiem-tra-tu-thien",
  "gay-quy-nghi-dinh-93",
  "sao-ke-cong-khai",
  "tai-tro-doi-ung-csr",
  "ung-ho-an-toan",
  "tao-chien-dich-minh-bach",
  "lap-du-toan-giai-ngan",
  "tao-poster-vietqr",
] as const satisfies readonly PublicGuideId[]

export type PublicGuideIconKey = "shield" | "bank" | "ledger" | "users" | "heart" | "spark" | "qrcode"

export interface PublicGuideStep {
  readonly id: string
  readonly title: string
  readonly summary: string
}

export interface PublicGuideAction {
  readonly href: string
  readonly label: string
}

export interface PublicGuideFaqItem {
  readonly id: string
  readonly question: string
  readonly answer: string
}

export interface PublicGuide {
  readonly id: PublicGuideId
  readonly icon: PublicGuideIconKey
  readonly audienceLabel: string
  readonly shortLabel: string
  readonly title: string
  readonly summary: string
  readonly seoTitle: string
  readonly seoDescription: string
  readonly estimatedTimeVi: string
  readonly totalTimeIso: string
  readonly steps: readonly PublicGuideStep[]
  readonly checklistSummary: string
  readonly checklistItems: readonly string[]
  readonly toolAction: PublicGuideAction
  readonly primaryAction: PublicGuideAction
  readonly secondaryActions: readonly PublicGuideAction[]
  readonly faqs: readonly PublicGuideFaqItem[]
  readonly relatedIds: readonly PublicGuideId[]
}

/**
 * 10 scannable, plain-Vietnamese step-by-step guides led by the Vietnamese
 * crowdfunding creator playbook and backer safety guide alongside Give.vn's
 * donor, organizer, bank statement, CSR matching, safe-giving, quick-launch,
 * budget planning, and VietQR poster guides.
 */
export const PUBLIC_GUIDES: readonly PublicGuide[] = [
  {
    id: "goi-von-cong-dong",
    icon: "spark",
    audienceLabel: "Nhà sáng tạo",
    shortLabel: "Gọi vốn cộng đồng (30 ngày)",
    title: "Cẩm nang gọi vốn cộng đồng 30 ngày cho nhà sáng tạo Việt",
    summary:
      "Lộ trình 4 bước chuẩn bị danh sách chờ, thiết kế gói quà, tính giá vốn và phí ship nội địa đến công khai sản xuất 0% phí nền tảng.",
    seoTitle: "Hướng dẫn gọi vốn cộng đồng 30 ngày cho nhà sáng tạo Việt Nam (0% phí)",
    seoDescription:
      "Cẩm nang 4 bước gọi vốn cộng đồng tại Việt Nam cho Indie Game, Board Game, sách truyện và sản phẩm sáng tạo: danh sách chờ, gói quà, tính ship và giao quà minh bạch.",
    estimatedTimeVi: "Khoảng 10 phút",
    totalTimeIso: "PT10M",
    steps: [
      {
        id: "prelaunch-vip-waitlist",
        title: "Chuẩn bị danh sách chờ 4 tuần trước giờ G",
        summary:
          "Xây danh sách người quan tâm sớm cho dự án Indie Game, Board Game, sách truyện hoặc sản phẩm sáng tạo. Dùng mô phỏng mức độ sẵn sàng tại /du-toan-goi-von để ước tính số suất cần có (tỷ lệ chuyển đổi chỉ là giả định minh họa để lập kế hoạch, không phải dự báo thành công).",
      },
      {
        id: "design-reward-tiers-and-stretch-goals",
        title: "Thiết kế gói quà tặng & mốc mở rộng (Stretch Goals)",
        summary:
          "Xây 3-5 gói quà rõ ràng gồm Early Bird ưu đãi mở bán sớm, gói Tiêu chuẩn và Combo 2-5 cho hội bạn. Chỉ mở thêm mốc mở rộng khi đã tính đủ chi phí sản xuất bổ sung và thời gian gia công để không bị chậm lịch giao quà.",
      },
      {
        id: "set-duration-unit-cost-shipping",
        title: "Chọn khung 30-40 ngày, tính giá vốn & phí ship nội địa",
        summary:
          "Khung khởi điểm gợi ý 30-40 ngày giúp giữ nhịp truyền thông tập trung hơn so với chiến dịch kéo dài dễ chùng đà. Tính đủ số lượng đặt tối thiểu (MOQ), bao bì chống sốc, dự phòng rủi ro và phí ship nội địa (GHTK, GHN, Viettel Post tham khảo) tại /du-toan-goi-von.",
      },
      {
        id: "transparent-production-and-fulfillment",
        title: "Công khai sổ cái sản xuất & xuất danh sách giao quà",
        summary:
          "Khi kết thúc thời hạn gọi vốn và chốt đạt từ 100% mục tiêu, hệ thống mới mở đợt thanh toán VietQR để tiền ủng hộ chuyển thẳng với 0% phí nền tảng về tài khoản riêng của dự án. Đăng hóa đơn xưởng, ảnh bản in thử chống bùng hàng và xuất danh sách vận chuyển cho từng gói quà ngay trong mục giao quà (/giao-qua) của trang quản lý chiến dịch.",
      },
    ],
    checklistSummary: "Xem lưu ý gọi vốn sáng tạo, minh bạch & bảo mật",
    checklistItems: [
      "Mô phỏng chuyển đổi từ danh sách chờ và bảng phí ship GHTK, GHN, Viettel Post chỉ là giả định tham khảo để lập kế hoạch, không thay thế báo giá xưởng hoặc dự báo thành công.",
      "Dự án gọi vốn sáng tạo tách biệt với thiện nguyện: áp dụng quy trình cam kết đổi quà thay vì hồ sơ Nghị định 93/2021 hay tài trợ doanh nghiệp.",
      "Give.vn không giữ tiền hộ, không xuất hóa đơn và không thay thế tư vấn thuế hay pháp lý; luôn che thông tin cá nhân người ủng hộ theo Nghị định 13/2023 khi công khai chứng từ.",
    ],
    toolAction: {
      href: "/du-toan-goi-von",
      label: "Mở công cụ dự toán gọi vốn",
    },
    primaryAction: {
      href: "/du-toan-goi-von",
      label: "Tính dự toán gọi vốn ngay",
    },
    secondaryActions: [
      {
        href: "/tao-chien-dich?kind=creative",
        label: "Tạo dự án sáng tạo 0% phí",
      },
      {
        href: "/nha-sang-tao",
        label: "Chương trình Nhà sáng tạo tiên phong",
      },
      {
        href: "/trai-nghiem/ky-su-dai-viet",
        label: "Xem dự án mẫu Ký Sự Đại Việt",
      },
    ],
    faqs: [
      {
        id: "goi-von-waitlist-conversion",
        question: "Cần chuẩn bị danh sách chờ bao nhiêu người trước khi mở gọi vốn cộng đồng?",
        answer:
          "Không có con số cố định cho mọi dự án vì sức mua phụ thuộc vào mức giá gói quà và mức độ gắn kết cộng đồng. Bạn có thể nhập mục tiêu VND, giá gói trung bình và quy mô danh sách chờ vào công cụ /du-toan-goi-von để thử nhiều kịch bản tỷ lệ chuyển đổi giả định (chỉ để lập kế hoạch nội bộ, không phải cam kết hay dự báo thành công).",
      },
      {
        id: "goi-von-zero-fee-direct",
        question: "Gọi vốn cộng đồng trên Give.vn tính phí nền tảng và dòng tiền như thế nào?",
        answer:
          "Give.vn thu 0% phí nền tảng và không giữ tiền hộ. Trong thời gian gọi vốn, người ủng hộ tạo cam kết trước; chỉ sau khi kết thúc thời hạn gọi vốn và dự án chốt đạt từ 100% mục tiêu, hệ thống mới mở đợt thanh toán VietQR chuyển thẳng vào tài khoản ngân hàng riêng đã xác minh của nhà sáng tạo (nếu hết hạn mà chưa đạt mục tiêu, cam kết tự động hủy).",
      },
      {
        id: "goi-von-tax-and-fulfillment",
        question: "Nhà sáng tạo xử lý giao quà, chống bùng hàng và nghĩa vụ thuế như thế nào?",
        answer:
          "Sau khi đạt mục tiêu, bạn cập nhật hóa đơn xưởng, tiến độ sản xuất công khai và xuất danh sách giao quà cho GHTK, GHN hoặc Viettel Post trong mục giao quà (/giao-qua) của trang quản lý chiến dịch. Give.vn là hạ tầng phần mềm, không thay mặt chủ dự án xuất hóa đơn, kê khai thuế hay bảo đảm giao hàng; vui lòng trao đổi với kế toán hoặc tư vấn pháp lý độc lập theo quy định hiện hành.",
      },
    ],
    relatedIds: ["nguoi-ung-ho-goi-von", "tao-chien-dich-minh-bach", "lap-du-toan-giai-ngan"],
  },
  {
    id: "nguoi-ung-ho-goi-von",
    icon: "shield",
    audienceLabel: "Người ủng hộ",
    shortLabel: "Ủng hộ gọi vốn an toàn",
    title: "Hướng dẫn ủng hộ dự án gọi vốn cộng đồng an toàn trên Give Back",
    summary:
      "4 bước kiểm tra dự án, cam kết trước chưa phải chuyển tiền ngay, đối chiếu sổ cái sản xuất công khai chống bùng hàng và hiểu rõ rủi ro.",
    seoTitle: "Hướng dẫn ủng hộ gọi vốn cộng đồng an toàn trên Give Back (0% phí)",
    seoDescription:
      "Cẩm nang 4 bước ủng hộ dự án gọi vốn cộng đồng an toàn tại Việt Nam: đạt 100% mục tiêu mới chuyển tiền VietQR, 0% phí nền tảng, sổ cái sản xuất công khai chống bùng hàng và hiểu rõ rủi ro sáng tạo.",
    estimatedTimeVi: "Khoảng 5 phút",
    totalTimeIso: "PT5M",
    steps: [
      {
        id: "inspect-creator-and-risks",
        title: "Xem hồ sơ nhà sáng tạo, lộ trình sản xuất & rủi ro được công bố",
        summary:
          "Đọc kỹ hồ sơ nhà sáng tạo, các mốc thiết kế, in mẫu, sản xuất xưởng và phần rủi ro dự án công khai trước khi cam kết. Cơ chế đạt 100% mục tiêu mới thu tiền giúp bạn cam kết ủng hộ trước mà chưa phải chuyển tiền ngay; chỉ mở cửa sổ chuyển khoản VietQR khi chiến dịch kết thúc thời hạn gọi vốn và chốt đạt từ 100% mục tiêu.",
      },
      {
        id: "verify-links-via-checker",
        title: "Tự kiểm tra đường link & dấu hiệu bất thường qua /kiem-tra",
        summary:
          "Trước khi mở đường dẫn dự án chia sẻ từ Facebook, Threads, TikTok hay nhóm cộng đồng, hãy dán đường link hoặc ảnh chụp vào công cụ /kiem-tra miễn phí để rà soát dấu hiệu giả mạo, tài khoản lạ hoặc nội dung kêu gọi chuyển tiền sớm ngoài hệ thống.",
      },
      {
        id: "review-reward-tier-and-shipping",
        title: "Kiểm tra kỹ gói quà, dự kiến thời gian giao & phí vận chuyển nội địa",
        summary:
          "So sánh quyền lợi từng gói quà (Early Bird, Tiêu chuẩn, Combo), đọc rõ thời gian dự kiến giao hàng, phạm vi phí vận chuyển nội địa và chỉ điền thông tin nhận quà trong biểu mẫu cam kết riêng tư trên Give.vn (gói quà cần giao hàng sẽ yêu cầu địa chỉ ngay khi cam kết để chỉ nhà sáng tạo xem và gửi quà), không gửi qua bình luận hay tin nhắn.",
      },
      {
        id: "track-production-ledger-and-updates",
        title: "Theo dõi cập nhật sản xuất & đối chiếu sao kê công khai sau khi gọi vốn thành công",
        summary:
          "Khi chiến dịch chốt đạt từ 100% mục tiêu và mở cửa sổ thanh toán VietQR, 100% tiền ủng hộ đi thẳng tới tài khoản ngân hàng của nhà sáng tạo với 0% phí nền tảng (Give không giữ tiền hộ). Bạn theo dõi sổ cái sản xuất công khai (chống bùng hàng), chứng từ sản xuất, tiến độ từng mốc và lịch giao quà công khai ngay trên trang dự án.",
      },
    ],
    checklistSummary: "Xem lưu ý an toàn, dòng tiền trực tiếp & rủi ro gọi vốn sáng tạo",
    checklistItems: [
      "Cam kết trước, đạt 100% mục tiêu mới mở cửa sổ chuyển khoản VietQR: trong thời gian gọi vốn bạn chưa phải chuyển tiền ngay; nếu hết hạn mà dự án chưa đạt mục tiêu, cam kết tự động hủy và bạn chuyển 0 đồng.",
      "0% phí nền tảng & chuyển trực tiếp: Give không giữ tiền hộ và không trừ phí nền tảng; 100% tiền ủng hộ đi thẳng tới tài khoản ngân hàng riêng đã công khai của nhà sáng tạo.",
      "Gọi vốn cộng đồng là đồng hành cùng quá trình tạo sản phẩm sáng tạo mới, không phải đơn đặt mua hàng thương mại điện tử giao ngay; nhà sáng tạo trực tiếp phụ trách sản xuất và giao quà, còn Give cung cấp sổ cái công khai và nhật ký cập nhật để cộng đồng giám sát.",
      "Bảo vệ dữ liệu cá nhân theo Nghị định 13/2023/NĐ-CP: không đăng công khai số điện thoại, địa chỉ nhà riêng hay ảnh biên lai còn lộ số tài khoản nguồn trên bình luận mạng xã hội.",
    ],
    toolAction: {
      href: "/trai-nghiem/ky-su-dai-viet",
      label: "Xem dự án gọi vốn mẫu",
    },
    primaryAction: {
      href: "/trai-nghiem/ky-su-dai-viet",
      label: "Xem dự án gọi vốn mẫu",
    },
    secondaryActions: [
      {
        href: "/kiem-tra",
        label: "Kiểm tra đường link tại /kiem-tra",
      },
      {
        href: "/chien-dich?type=back",
        label: "Khám phá dự án sáng tạo",
      },
      {
        href: "/huong-dan/goi-von-cong-dong",
        label: "Cẩm nang cho nhà sáng tạo",
      },
    ],
    faqs: [
      {
        id: "backer-when-to-pay",
        question: "Khi cam kết ủng hộ dự án gọi vốn cộng đồng trên Give Back, tôi có phải chuyển tiền ngay không?",
        answer:
          "Không. Trong suốt thời gian chiến dịch đang gọi vốn, bạn chỉ xác nhận mức cam kết, gói quà mình chọn (và địa chỉ nhận quà trong biểu mẫu riêng tư nếu gói quà cần giao hàng), chưa phải chuyển tiền ngay. Chỉ khi chiến dịch kết thúc thời hạn gọi vốn và chốt đạt từ 100% mục tiêu, hệ thống mới mở cửa sổ chuyển khoản VietQR để bạn chuyển thẳng tới tài khoản ngân hàng của nhà sáng tạo với 0% phí nền tảng. Nếu hết hạn mà dự án chưa đạt mục tiêu, cam kết tự động hủy và bạn chuyển 0 đồng.",
      },
      {
        id: "backer-not-ecommerce-risk",
        question: "Ủng hộ gọi vốn cộng đồng có giống đặt mua hàng có sẵn trên sàn thương mại điện tử không?",
        answer:
          "Không. Gọi vốn cộng đồng là đồng hành cùng nhà sáng tạo để sản xuất một sản phẩm mới (như sách, board game, game độc lập hoặc sản phẩm thủ công), không phải đơn mua hàng thương mại điện tử có sẵn giao ngay. Quá trình sản xuất xưởng và vận chuyển nội địa có thể phát sinh điều chỉnh tiến độ. Nhà sáng tạo là bên sở hữu và chịu trách nhiệm sản xuất cũng như giao quà, còn Give.vn cung cấp sổ cái sản xuất công khai và nhật ký cập nhật để tăng tính giải trình.",
      },
      {
        id: "backer-anti-abandon-ledger",
        question: "Sổ cái sản xuất công khai trên Give Back hỗ trợ người ủng hộ theo dõi minh bạch như thế nào?",
        answer:
          "Give.vn áp dụng 0% phí nền tảng và không giữ tiền hộ, nên 100% tiền ủng hộ đi thẳng tới tài khoản ngân hàng riêng đã công khai của nhà sáng tạo. Sau khi gọi vốn thành công, nhà sáng tạo cập nhật chứng từ sản xuất, tiến độ từng mốc và lịch giao quà trên sổ cái sản xuất công khai (chống bùng hàng) để người ủng hộ đối chiếu trực tiếp. Trước khi cam kết, bạn cũng nên kiểm tra đường link và dấu hiệu bất thường qua công cụ /kiem-tra miễn phí.",
      },
    ],
    relatedIds: ["goi-von-cong-dong", "kiem-tra-tu-thien", "ung-ho-an-toan"],
  },
  {
    id: "kiem-tra-tu-thien",
    icon: "shield",
    audienceLabel: "Người ủng hộ",
    shortLabel: "Kiểm tra bài kêu gọi",
    title: "Kiểm tra bài kêu gọi từ thiện thật hay giả trước khi chuyển khoản",
    summary:
      "Rà soát link Facebook, Threads, TikTok, số điện thoại, tài khoản ngân hàng và ảnh chứng từ trong vài giây trước khi chuyển tiền.",
    seoTitle: "Cách kiểm tra bài kêu gọi từ thiện thật hay giả trước khi chuyển khoản",
    seoDescription:
      "Hướng dẫn 4 bước kiểm tra bài kêu gọi từ thiện trên Facebook, Threads, TikTok và ảnh chứng từ bằng công cụ miễn phí trước khi chuyển khoản.",
    estimatedTimeVi: "Khoảng 2 phút",
    totalTimeIso: "PT2M",
    steps: [
      {
        id: "copy-call-for-help",
        title: "Sao chép link hoặc nội dung bài kêu gọi",
        summary:
          "Lấy đường dẫn bài đăng từ Facebook, Threads, X, TikTok, trang web hoặc chụp lại màn hình bài kêu gọi có thông tin chuyển khoản.",
      },
      {
        id: "paste-into-checker",
        title: "Dán vào công cụ kiểm tra miễn phí",
        summary:
          "Mở công cụ kiểm tra trên Give.vn, dán đường dẫn, văn bản hoặc tải ảnh chứng từ để đối chiếu tín hiệu an toàn tự động.",
      },
      {
        id: "review-red-flags",
        title: "Đối chiếu các dấu hiệu rủi ro phổ biến",
        summary:
          "Kiểm tra xem bài có ép chuyển khoản khẩn cấp, dùng tài khoản cá nhân lẫn chi tiêu hay thiếu xác nhận địa phương và cam kết sao kê không.",
      },
      {
        id: "transfer-safely",
        title: "Ưu tiên chuyển qua chiến dịch có sao kê công khai",
        summary:
          "Chỉ chuyển tiền khi đã rõ danh tính người kêu gọi, tài khoản nhận riêng và lịch công khai sao kê; nếu phát hiện giả mạo, hãy gửi báo cáo ngay.",
      },
    ],
    checklistSummary: "Xem dấu hiệu cảnh báo & cam kết bảo mật",
    checklistItems: [
      "Cẩn trọng với bài viết giục chuyển tiền gấp trong vài giờ nhưng không có xác nhận bệnh viện hoặc chính quyền địa phương.",
      "Cẩn trọng với hình ảnh thương tâm bị cắt ghép, thiếu ngày chụp hoặc lặp lại từ đợt quyên góp cũ.",
      "Thông tin và ảnh chụp bạn tải lên công cụ kiểm tra chỉ xử lý tạm thời rồi hủy ngay theo Nghị định 13/2023/NĐ-CP.",
    ],
    toolAction: {
      href: "/kiem-tra",
      label: "Kiểm tra bài kêu gọi miễn phí",
    },
    primaryAction: {
      href: "/kiem-tra",
      label: "Kiểm tra bài kêu gọi ngay",
    },
    secondaryActions: [
      {
        href: "/lien-he#bao-cao-vi-pham",
        label: "Báo cáo dấu hiệu giả mạo",
      },
    ],
    faqs: [
      {
        id: "kiem-tra-platforms",
        question: "Công cụ kiểm tra bài kêu gọi trên Give.vn hỗ trợ kiểm tra nội dung từ nguồn nào?",
        answer:
          "Bạn có thể dán trực tiếp đường dẫn bài đăng từ Facebook, Threads, X, TikTok, bài báo điện tử, dán đoạn văn bản bài kêu gọi hoặc tải ảnh chụp màn hình chứng từ. Công cụ sẽ rà soát các dấu hiệu rủi ro phổ biến hoàn toàn miễn phí.",
      },
      {
        id: "kiem-tra-privacy",
        question: "Ảnh chụp màn hình hoặc bài viết tôi gửi kiểm tra có bị lưu lại trên hệ thống không?",
        answer:
          "Không. Mọi đường dẫn, đoạn văn bản và ảnh chụp bạn đưa vào công cụ kiểm tra tại /kiem-tra chỉ được xử lý tạm thời trong phiên yêu cầu rồi hủy ngay theo Nghị định 13/2023/NĐ-CP.",
      },
      {
        id: "kiem-tra-report-fake",
        question: "Nếu phát hiện bài kêu gọi có dấu hiệu cắt ghép hoặc giả mạo, tôi nên làm gì?",
        answer:
          "Bạn không nên chuyển khoản vội, hãy lưu lại đường dẫn bài đăng gốc, cảnh báo nhẹ nhàng với người thân trong nhóm chia sẻ và gửi phản ánh tại mục Báo cáo vi phạm trên Give.vn hoặc cơ quan chức năng địa phương.",
      },
    ],
    relatedIds: ["ung-ho-an-toan", "tao-poster-vietqr", "sao-ke-cong-khai"],
  },
  {
    id: "gay-quy-nghi-dinh-93",
    icon: "bank",
    audienceLabel: "Người tổ chức",
    shortLabel: "Gây quỹ chuẩn NĐ 93",
    title: "Tạo chiến dịch thiện nguyện minh bạch chuẩn Nghị định 93/2021",
    summary:
      "Chuẩn bị tài khoản nhận riêng, tự rà soát 10 tiêu chí Nghị định 93/2021 và khởi tạo chiến dịch 0% phí nền tảng trên Give.vn.",
    seoTitle: "Hướng dẫn gây quỹ từ thiện chuẩn Nghị định 93/2021/NĐ-CP",
    seoDescription:
      "4 bước mở tài khoản riêng, tự chấm điểm 10 tiêu chí Nghị định 93/2021, gửi thông báo UBND cấp xã và công khai sao kê minh bạch 0% phí nền tảng.",
    estimatedTimeVi: "Khoảng 10 phút",
    totalTimeIso: "PT10M",
    steps: [
      {
        id: "open-dedicated-account",
        title: "Mở tài khoản ngân hàng riêng cho đợt vận động",
        summary:
          "Tách bạch hoàn toàn tiền quyên góp khỏi chi tiêu cá nhân và công bố rõ thời gian bắt đầu – kết thúc tiếp nhận.",
      },
      {
        id: "run-decree-93-checklist",
        title: "Tự chấm điểm 10 tiêu chí Nghị định 93/2021",
        summary:
          "Dùng bộ công cụ tự rà soát trên trình duyệt để kiểm tra đầu việc còn thiếu và tạo sẵn Mẫu thông báo mở vận động (Điều 17) gửi UBND cấp xã.",
      },
      {
        id: "launch-transparent-campaign",
        title: "Tạo chiến dịch 0% phí nền tảng trên Give.vn",
        summary:
          "Trình bày mục tiêu, mốc giải ngân rõ ràng và gắn tài khoản nhận của chính bạn để mọi khoản ủng hộ đi thẳng vào tài khoản chiến dịch.",
      },
      {
        id: "publish-settlement-report",
        title: "Cập nhật sao kê và quyết toán sau giải ngân",
        summary:
          "Đăng tải sao kê thu – chi, biên bản bàn giao có xác nhận địa phương và báo cáo tổng kết công khai theo Điều 19.",
      },
    ],
    checklistSummary: "Xem lưu ý Nghị định 93/2021 cho cá nhân & tổ chức",
    checklistItems: [
      "Cá nhân vận động khắc phục thiên tai, dịch bệnh, sự cố cần thông báo công khai mục đích, đối tượng, thời hạn tiếp nhận và gửi UBND cấp xã nơi cư trú theo Điều 17 (các đợt hỗ trợ bệnh nhân mắc bệnh hiểm nghèo thực hiện theo Điều 22–24).",
      "Tổ chức vận động khắc phục thiên tai, dịch bệnh thuộc Điều 6 đối chiếu mốc tiếp nhận không quá 90 ngày tại Khoản 2 Điều 8 (và các ngoại lệ theo quy định).",
      "Biểu mẫu tự rà soát chạy hoàn toàn trên trình duyệt để bạn sao chép hoặc in PDF, không thay thế tư vấn pháp lý chính thức.",
    ],
    toolAction: {
      href: "/nghi-dinh-93",
      label: "Tự kiểm tra 10 tiêu chí Nghị định 93",
    },
    primaryAction: {
      href: "/tao-chien-dich",
      label: "Tạo chiến dịch minh bạch",
    },
    secondaryActions: [
      {
        href: "/nghi-dinh-93",
        label: "Tự kiểm tra 10 tiêu chí NĐ 93",
      },
      {
        href: "/du-toan",
        label: "Lập dự toán chiến dịch",
      },
    ],
    faqs: [
      {
        id: "nd93-individual-rules",
        question: "Cá nhân có được đứng ra kêu gọi thiện nguyện theo Nghị định 93/2021 không?",
        answer:
          "Có. Cá nhân đủ năng lực hành vi dân sự được vận động hỗ trợ khắc phục thiên tai, dịch bệnh, sự cố theo Điều 17 (thông báo công khai, mở tài khoản nhận riêng cho từng đợt và công khai kết quả thu – chi). Với đợt hỗ trợ bệnh nhân mắc bệnh hiểm nghèo, thực hiện theo Điều 22–24 và vẫn nên dùng tài khoản riêng để dễ đối chiếu sao kê.",
      },
      {
        id: "nd93-dedicated-bank",
        question: "Vì sao cần mở tài khoản ngân hàng riêng cho mỗi đợt vận động thiện nguyện?",
        answer:
          "Tài khoản riêng tách bạch hoàn toàn tiền quyên góp khỏi thu chi cá nhân, giúp bạn xuất sao kê gọn gàng, đối chiếu từng đồng thu – chi nhanh chóng và dễ dàng tổng kết với cộng đồng cũng như UBND địa phương.",
      },
      {
        id: "nd93-zero-fee",
        question: "Tạo chiến dịch thiện nguyện và dùng bảng tự kiểm tra Nghị định 93 trên Give.vn có mất phí không?",
        answer:
          "Hoàn toàn miễn phí. Give.vn không thu phí nền tảng và không giữ tiền trung gian, nên 100% khoản đóng góp chuyển thẳng vào tài khoản riêng do người tổ chức công khai.",
      },
    ],
    relatedIds: ["lap-du-toan-giai-ngan", "tao-chien-dich-minh-bach", "tao-poster-vietqr"],
  },
  {
    id: "sao-ke-cong-khai",
    icon: "ledger",
    audienceLabel: "Sao kê & bảo mật",
    shortLabel: "Sao kê công khai",
    title: "Xuất và kiểm tra sao kê ngân hàng công khai không lộ thông tin cá nhân",
    summary:
      "Đọc tệp sao kê PDF, CSV, Excel từ 47 ngân hàng ngay trên trình duyệt và che ẩn số điện thoại, CCCD trước khi đăng tải công khai.",
    seoTitle: "Cách xuất và kiểm tra sao kê từ thiện công khai không lộ thông tin cá nhân",
    seoDescription:
      "Hướng dẫn 4 bước xuất sao kê PDF, CSV, Excel từ 47 ngân hàng, đối soát cục bộ trên trình duyệt và che ẩn dữ liệu cá nhân theo Nghị định 13/2023.",
    estimatedTimeVi: "Khoảng 5 phút",
    totalTimeIso: "PT5M",
    steps: [
      {
        id: "export-original-statement",
        title: "Xuất tệp sao kê gốc từ ứng dụng ngân hàng",
        summary:
          "Tải sao kê định dạng PDF, CSV hoặc Excel nguyên bản cho đúng khoảng thời gian tiếp nhận đóng góp và giải ngân.",
      },
      {
        id: "inspect-statement-locally",
        title: "Đọc và đối soát ngay trên trình duyệt",
        summary:
          "Mở công cụ kiểm tra sao kê cục bộ trên Give.vn để tổng hợp tổng thu, tổng chi và từng giao dịch — tệp gốc không rời khỏi thiết bị của bạn.",
      },
      {
        id: "mask-personal-data",
        title: "Che ẩn dữ liệu cá nhân theo Nghị định 13/2023",
        summary:
          "Ẩn tự động số điện thoại, căn cước công dân, email hoặc thông tin nhạy cảm trong lời nhắn chuyển khoản mà vẫn giữ nguyên từng đồng VNĐ.",
      },
      {
        id: "publish-verified-ledger",
        title: "Công khai bảng sao kê kèm chứng từ chi",
        summary:
          "Đăng tải bảng sao kê đã che dữ liệu nhạy cảm cùng hóa đơn, biên bản giao nhận để người ủng hộ tự kiểm chứng số dư.",
      },
    ],
    checklistSummary: "Xem danh sách dữ liệu cần che ẩn theo Nghị định 13/2023",
    checklistItems: [
      "Che số điện thoại, số căn cước công dân (CCCD), địa chỉ nhà riêng và mã hồ sơ bệnh nhân của người thụ hưởng.",
      "Giữ nguyên ngày giao dịch, số tiền thu – chi bằng VNĐ và mã đối chiếu để cộng đồng tự cộng kiểm tra chính xác.",
      "Lưu giữ bản sao kê gốc và hóa đơn tại đơn vị tổ chức để sẵn sàng đối chiếu khi cơ quan chức năng hoặc người ủng hộ yêu cầu.",
    ],
    toolAction: {
      href: "/kiem-tra-sao-ke",
      label: "Mở công cụ kiểm tra sao kê",
    },
    primaryAction: {
      href: "/kiem-tra-sao-ke",
      label: "Mở công cụ kiểm tra sao kê",
    },
    secondaryActions: [
      {
        href: "/minh-bach",
        label: "Xem sổ cái minh bạch",
      },
    ],
    faqs: [
      {
        id: "sao-ke-formats",
        question: "Công cụ kiểm tra sao kê Give.vn hỗ trợ những định dạng tệp ngân hàng nào?",
        answer:
          "Công cụ đọc trực tiếp tệp sao kê PDF, CSV và Excel (.xlsx) xuất từ các ngân hàng phổ biến tại Việt Nam, tự động tổng hợp tổng thu, tổng chi, số dư đối chiếu và từng giao dịch chi tiết.",
      },
      {
        id: "sao-ke-local-only",
        question: "Tệp sao kê ngân hàng tôi tải lên có được gửi về máy chủ không?",
        answer:
          "Không. Quá trình đọc tệp, cộng tổng và ẩn dữ liệu nhạy cảm diễn ra hoàn toàn cục bộ ngay trên trình duyệt của bạn, tệp gốc không rời khỏi thiết bị. Nếu bạn chủ động bật tính năng hỗ trợ AI tùy chọn trên công cụ sao kê, hệ thống chỉ gửi dữ liệu đã ẩn danh.",
      },
      {
        id: "sao-ke-what-to-mask",
        question:
          "Khi đăng sao kê công khai theo Nghị định 13/2023, tôi cần che thông tin nào và giữ lại thông tin nào?",
        answer:
          "Bạn nên che số điện thoại, số căn cước công dân, email, địa chỉ nhà riêng hoặc thông tin bệnh án trong nội dung chuyển khoản, đồng thời giữ nguyên ngày giao dịch, số tiền VNĐ và mã đối chiếu để mọi người tự cộng kiểm tra số dư.",
      },
    ],
    relatedIds: ["nguoi-ung-ho-goi-von", "tao-poster-vietqr", "tai-tro-doi-ung-csr"],
  },
  {
    id: "tai-tro-doi-ung-csr",
    icon: "users",
    audienceLabel: "Doanh nghiệp CSR",
    shortLabel: "Tài trợ đối ứng 1:1",
    title: "Doanh nghiệp tài trợ đối ứng 1:1 sao kê minh bạch",
    summary:
      "Nhân đôi tác động thiện nguyện với cơ chế đối ứng 1:1: tiền tài trợ đi thẳng vào tài khoản chiến dịch kèm bảng đối chiếu sao kê rõ ràng.",
    seoTitle: "Hướng dẫn doanh nghiệp tài trợ đối ứng CSR 1:1 minh bạch sao kê",
    seoDescription:
      "4 bước chọn chiến dịch xác minh, lập bản đề xuất tài trợ CSR 1:1, chuyển khoản trực tiếp 0% phí nền tảng và nhận bảng đối chiếu sao kê công khai.",
    estimatedTimeVi: "Khoảng 5 phút",
    totalTimeIso: "PT5M",
    steps: [
      {
        id: "select-verified-campaign",
        title: "Chọn chiến dịch đã xác minh phù hợp mục tiêu CSR",
        summary:
          "Xem danh mục chương trình tài trợ đối ứng để chọn dự án giáo dục, y tế hoặc cộng đồng có mốc giải ngân minh bạch.",
      },
      {
        id: "draft-csr-proposal",
        title: "Tạo nhanh bản đề xuất tài trợ CSR 1:1",
        summary:
          "Dùng công cụ lập đề xuất CSR để tính ngân sách đối ứng, hạn mức tài trợ tối đa và chỉ số tác động dự kiến trình ban lãnh đạo.",
      },
      {
        id: "transfer-directly-to-campaign",
        title: "Chuyển khoản trực tiếp vào tài khoản chiến dịch",
        summary:
          "Give không đứng trung gian giữ tiền và không thu phí nền tảng — 100% khoản đối ứng đi thẳng vào tài khoản nhận công khai của chiến dịch.",
      },
      {
        id: "download-csr-report",
        title: "Nhận bảng đối chiếu sao kê & hồ sơ tổng kết",
        summary:
          "Theo dõi trực tiếp tiến độ nhân đôi đóng góp từ nhân viên, khách hàng và tải báo cáo có mã QR đối chiếu cho báo cáo bền vững.",
      },
    ],
    checklistSummary: "Xem điểm nổi bật cho doanh nghiệp tài trợ đối ứng",
    checklistItems: [
      "Mỗi khoản đóng góp từ nhân viên hoặc cộng đồng được đối chiếu minh bạch trong phạm vi ngân sách đối ứng doanh nghiệp đăng ký.",
      "Thu 0% phí nền tảng giúp tối đa hóa nguồn lực trực tiếp cho người thụ hưởng và đơn vị triển khai.",
      "Hồ sơ đối chiếu sao kê công khai và bản tổng kết dễ dàng lưu trữ phục vụ báo cáo trách nhiệm xã hội doanh nghiệp.",
    ],
    toolAction: {
      href: "/de-xuat-csr",
      label: "Tạo đề xuất tài trợ CSR 1:1",
    },
    primaryAction: {
      href: "/doanh-nghiep",
      label: "Xem chương trình tài trợ đối ứng",
    },
    secondaryActions: [
      {
        href: "/de-xuat-csr",
        label: "Tạo đề xuất tài trợ CSR",
      },
    ],
    faqs: [
      {
        id: "csr-how-matching-works",
        question: "Cơ chế tài trợ đối ứng 1:1 trên Give.vn vận hành như thế nào?",
        answer:
          "Doanh nghiệp đặt trước hạn mức ngân sách đối ứng tối đa cho một chiến dịch đã xác minh. Mỗi khoản đóng góp hợp lệ từ nhân viên hoặc cộng đồng trên sao kê sẽ được ghi nhận để doanh nghiệp chuyển khoản đối ứng trực tiếp vào tài khoản chiến dịch theo đúng hạn mức đã đăng ký.",
      },
      {
        id: "csr-accounting-docs",
        question: "Doanh nghiệp cần chuẩn bị chứng từ gì để lưu hồ sơ CSR và đối chiếu kế toán?",
        answer:
          "Give.vn cung cấp bảng đối chiếu sao kê công khai, bản tổng kết chiến dịch có mã QR và hồ sơ bàn giao từ đơn vị tổ chức. Về điều kiện hạch toán và nghĩa vụ thuế cụ thể, doanh nghiệp vui lòng trao đổi trực tiếp với bộ phận kế toán hoặc đơn vị tư vấn thuế của mình theo quy định hiện hành.",
      },
      {
        id: "csr-zero-fee",
        question: "Give.vn có trích phần trăm hay thu phí trên ngân sách tài trợ đối ứng của doanh nghiệp không?",
        answer:
          "Không. Give.vn áp dụng 0% phí nền tảng và không giữ tiền trung gian, đảm bảo toàn bộ ngân sách tài trợ đối ứng đi thẳng vào tài khoản nhận công khai của chiến dịch.",
      },
    ],
    relatedIds: ["lap-du-toan-giai-ngan", "sao-ke-cong-khai", "kiem-tra-tu-thien"],
  },
  {
    id: "ung-ho-an-toan",
    icon: "heart",
    audienceLabel: "Người ủng hộ",
    shortLabel: "Ủng hộ an toàn & biên nhận",
    title: "Cách ủng hộ từ thiện an toàn & tra cứu biên nhận",
    summary:
      "4 bước chọn chiến dịch có sao kê công khai, giữ nguyên mã chuyển khoản GV, tra cứu biên nhận đối soát và bảo vệ thông tin cá nhân.",
    seoTitle: "Cách ủng hộ từ thiện an toàn & tra cứu biên nhận trên Give.vn",
    seoDescription:
      "Hướng dẫn 4 bước ủng hộ từ thiện an toàn: xem sao kê công khai, ghi đúng mã chuyển khoản GV, tra cứu biên nhận và rà soát bài kêu gọi.",
    estimatedTimeVi: "Khoảng 3 phút",
    totalTimeIso: "PT3M",
    steps: [
      {
        id: "check-public-statement",
        title: "Xem hồ sơ người tổ chức và sao kê công khai",
        summary:
          "Kiểm tra mục tiêu, tài khoản ngân hàng nhận riêng và lịch sử thu – chi công khai của chiến dịch trước khi chuyển tiền.",
      },
      {
        id: "use-clean-gv-code",
        title: "Giữ đúng mã chuyển khoản GV, không ghi thêm dữ liệu riêng tư",
        summary:
          "Quét mã VietQR hoặc giữ nguyên mã tham chiếu bắt đầu bằng GV trong nội dung chuyển khoản; tránh ghi số điện thoại hay căn cước công dân vì ngân hàng và người tổ chức vẫn đọc được khi đối chiếu sao kê.",
      },
      {
        id: "verify-receipt-page",
        title: "Tra cứu biên nhận đối soát bằng mã GV",
        summary:
          "Mở lại trang biên nhận khi đã đăng nhập hoặc sao chép đường dẫn theo dõi (hiệu lực 7 ngày trên thiết bị khác) để theo dõi trạng thái đối chiếu sao kê (hỗ trợ đối chiếu sao kê 47 ngân hàng tại Việt Nam; tự động dưới 60 giây với tài khoản có bật đối soát trực tiếp).",
      },
      {
        id: "verify-external-links",
        title: "Kiểm tra trước các đường dẫn kêu gọi từ bên ngoài",
        summary:
          "Nếu thấy bài kêu gọi chia sẻ qua Facebook, Zalo hay TikTok, hãy dán đường dẫn hoặc ảnh chụp vào công cụ /kiem-tra miễn phí trước khi quyết định chuyển khoản.",
      },
    ],
    checklistSummary: "Xem lưu ý an toàn & bảo vệ thông tin cho người ủng hộ",
    checklistItems: [
      "Không đăng công khai ảnh chụp màn hình biên lai còn lộ số tài khoản nguồn, số dư cá nhân hoặc số điện thoại lên mạng xã hội.",
      "Mọi khoản đóng góp trên Give.vn chuyển thẳng vào tài khoản riêng của chiến dịch với 0% phí nền tảng. Give.vn không giữ hộ tiền.",
      "Đăng nhập hoặc sao chép đường dẫn theo dõi từ trang biên nhận (hiệu lực 7 ngày trên thiết bị khác) để xem lại trạng thái đối soát khoản ủng hộ trên trang biên nhận.",
    ],
    toolAction: {
      href: "/chien-dich",
      label: "Khám phá chiến dịch minh bạch",
    },
    primaryAction: {
      href: "/chien-dich",
      label: "Khám phá chiến dịch minh bạch",
    },
    secondaryActions: [
      {
        href: "/kiem-tra",
        label: "Kiểm tra bài kêu gọi trước khi chuyển",
      },
      {
        href: "/minh-bach",
        label: "Xem sổ cái minh bạch",
      },
    ],
    faqs: [
      {
        id: "ung-ho-receipt-time",
        question: "Sau khi chuyển khoản ủng hộ, bao lâu thì biên nhận của tôi hiển thị đã đối soát?",
        answer:
          "Với các chiến dịch sử dụng tài khoản có bật đối soát tự động, hệ thống thường đối chiếu mã GV và cập nhật biên nhận dưới 60 giây. Với chiến dịch đối chiếu qua sao kê định kỳ (hỗ trợ 47 ngân hàng tại Việt Nam), trạng thái sẽ cập nhật ngay sau lần nhập sao kê kế tiếp.",
      },
      {
        id: "ung-ho-wrong-code",
        question: "Nếu lỡ ghi thiếu hoặc sai mã chuyển khoản GV thì tiền ủng hộ có bị mất không?",
        answer:
          "Không. Tiền vẫn vào thẳng tài khoản nhận riêng của chiến dịch và hiển thị trên bảng sao kê công khai của chiến dịch đó. Bạn có thể liên hệ người tổ chức kèm thời điểm và số tiền chuyển khoản để được hỗ trợ đối chiếu thủ công.",
      },
      {
        id: "ung-ho-protect-privacy",
        question: "Tôi có thể ẩn tên trên danh sách ủng hộ và bảo vệ thông tin cá nhân theo Nghị định 13/2023 không?",
        answer:
          "Có. Khi tạo lượt ủng hộ bạn có thể chọn ẩn danh hiển thị công khai. Give.vn không công khai nội dung chuyển khoản trên trang sao kê, nhưng bạn vẫn chỉ nên giữ nguyên mã GV và không ghi thêm số điện thoại hay thông tin cá nhân vào lời nhắn ngân hàng để tránh lộ dữ liệu cho người nhận sao kê.",
      },
    ],
    relatedIds: ["nguoi-ung-ho-goi-von", "sao-ke-cong-khai", "tai-tro-doi-ung-csr"],
  },
  {
    id: "tao-chien-dich-minh-bach",
    icon: "spark",
    audienceLabel: "Người tổ chức mới",
    shortLabel: "Tạo chiến dịch trong 5 phút",
    title: "Cách tạo chiến dịch gây quỹ minh bạch trong 5 phút",
    summary:
      "4 bước mở tài khoản nhận riêng, chọn mẫu khởi tạo sẵn, nhận tiền trực tiếp 0% phí nền tảng và công khai sao kê chuẩn Nghị định 13.",
    seoTitle: "Cách tạo chiến dịch gây quỹ minh bạch trong 5 phút (0% phí nền tảng)",
    seoDescription:
      "Hướng dẫn 4 bước tạo chiến dịch gây quỹ minh bạch trong 5 phút: mở tài khoản ngân hàng riêng, chọn mẫu có sẵn, nhận tiền thẳng 0% phí và công khai sao kê.",
    estimatedTimeVi: "Khoảng 5 phút",
    totalTimeIso: "PT5M",
    steps: [
      {
        id: "prepare-dedicated-bank",
        title: "Chuẩn bị tài khoản ngân hàng riêng cho chiến dịch",
        summary:
          "Dùng một tài khoản ngân hàng tách biệt khỏi chi tiêu cá nhân (hỗ trợ 47 ngân hàng tại Việt Nam; hỗ trợ đối soát tự động dưới 60 giây khi bật kết nối) để mọi khoản thu – chi rõ ràng.",
      },
      {
        id: "choose-starter-template",
        title: "Chọn mẫu khởi tạo sẵn tại trang /tao-chien-dich",
        summary:
          "Mở trang tạo chiến dịch, chọn mẫu bố cục có sẵn theo nhu cầu giáo dục, y tế, cộng đồng hoặc dự án sáng tạo rồi điền mục tiêu và các mốc giải ngân cụ thể.",
      },
      {
        id: "enable-direct-zero-fee",
        title: "Gắn tài khoản nhận trực tiếp với 0% phí nền tảng",
        summary:
          "Xác nhận tài khoản nhận của chính chiến dịch để 100% khoản đóng góp từ cộng đồng chuyển thẳng tới bạn qua VietQR, không qua ví trung gian và không trừ phí nền tảng.",
      },
      {
        id: "publish-clean-updates",
        title: "Công khai sao kê và cập nhật không lộ dữ liệu cá nhân",
        summary:
          "Chia sẻ tiến độ, hóa đơn giải ngân và sao kê công khai định kỳ; luôn che ẩn số điện thoại, căn cước công dân và thông tin nhạy cảm theo Nghị định 13/2023 trước khi đăng.",
      },
    ],
    checklistSummary: "Xem danh sách chuẩn bị trước khi mở chiến dịch mới",
    checklistItems: [
      "Có sẵn mục tiêu số tiền hợp lý, thời hạn tiếp nhận rõ ràng và ít nhất 2 mốc giải ngân cụ thể để người ủng hộ dễ theo dõi.",
      "Không đưa số điện thoại, địa chỉ nhà riêng, hồ sơ bệnh án chưa che hoặc số căn cước công dân của người thụ hưởng vào bài viết hay ảnh cập nhật.",
      "Kết hợp bảng tự kiểm tra Nghị định 93/2021 và công cụ kiểm tra sao kê miễn phí trên Give.vn để hoàn thiện hồ sơ minh bạch ngay từ ngày đầu.",
    ],
    toolAction: {
      href: "/tao-chien-dich",
      label: "Bắt đầu tạo chiến dịch ngay",
    },
    primaryAction: {
      href: "/tao-chien-dich",
      label: "Tạo chiến dịch miễn phí",
    },
    secondaryActions: [
      {
        href: "/du-toan",
        label: "Lập dự toán trước khi mở",
      },
      {
        href: "/nghi-dinh-93",
        label: "Tự kiểm tra 10 tiêu chí NĐ 93",
      },
    ],
    faqs: [
      {
        id: "tao-chien-dich-fee",
        question: "Tạo chiến dịch trên Give.vn có mất phí nền tảng hoặc bị giữ tiền trung gian không?",
        answer:
          "Không. Give.vn thu 0% phí nền tảng và không giữ hộ tiền. Toàn bộ khoản đóng góp của cộng đồng đi thẳng vào tài khoản ngân hàng riêng mà bạn đã công khai cho chiến dịch.",
      },
      {
        id: "tao-chien-dich-banks",
        question: "Tôi có thể dùng tài khoản của những ngân hàng nào để nhận ủng hộ trên Give.vn?",
        answer:
          "Bạn có thể dùng tài khoản ngân hàng riêng tại 47 ngân hàng phổ biến tại Việt Nam để tạo mã VietQR và công khai sao kê; các tài khoản có bật đối soát trực tiếp còn tự động ghi nhận giao dịch dưới 60 giây.",
      },
      {
        id: "tao-chien-dich-privacy",
        question: "Khi đăng ảnh hiện trường hoặc hóa đơn giải ngân, tôi cần lưu ý gì về Nghị định 13/2023?",
        answer:
          "Hãy che mờ số điện thoại, số căn cước công dân, địa chỉ chi tiết và thông tin y tế nhạy cảm trước khi đăng tải công khai, đồng thời giữ rõ ngày chứng từ, hạng mục và số tiền VNĐ để cộng đồng đối chiếu minh bạch.",
      },
    ],
    relatedIds: ["gay-quy-nghi-dinh-93", "goi-von-cong-dong", "tai-tro-doi-ung-csr"],
  },
  {
    id: "lap-du-toan-giai-ngan",
    icon: "ledger",
    audienceLabel: "Dự toán & giải ngân",
    shortLabel: "Lập dự toán & giải ngân",
    title: "Lập dự toán thiện nguyện & lộ trình giải ngân minh bạch",
    summary:
      "Bóc tách từng hạng mục bằng số nguyên VNĐ, giữ dự phòng ≤ 15%, chia mốc giải ngân kèm chứng từ và in bản A4 ngay trên trình duyệt.",
    seoTitle: "Cách lập dự toán thiện nguyện & lộ trình giải ngân minh bạch",
    seoDescription:
      "Hướng dẫn 4 bước lập dự toán thiện nguyện bằng số nguyên VNĐ, giữ dự phòng ≤ 15%, chia đợt giải ngân có chứng từ và in A4 miễn phí trên trình duyệt.",
    estimatedTimeVi: "Khoảng 5 phút",
    totalTimeIso: "PT5M",
    steps: [
      {
        id: "itemize-budget-lines",
        title: "Bóc tách từng hạng mục chi rõ ràng bằng VNĐ",
        summary:
          "Mở công cụ lập dự toán tại /du-toan, chọn 1 trong 4 mẫu có sẵn hoặc tự thêm từng hạng mục cho người thụ hưởng và chi phí vật tư để tính chính xác từng đồng VNĐ.",
      },
      {
        id: "cap-contingency-15",
        title: "Giữ khoản dự phòng phát sinh hợp lý (≤ 15%)",
        summary:
          "Tách riêng phần dự phòng tối đa 15% tổng ngân sách để xử lý biến động giá thực tế, đồng thời cam kết công khai cách xử lý khoản dư sau đợt vận động.",
      },
      {
        id: "split-disbursement-milestones",
        title: "Chia đủ 100% ngân sách thành các mốc giải ngân",
        summary:
          "Phân bổ toàn bộ tổng dự toán vào từng đợt chi cụ thể kèm chứng từ đối chiếu dự kiến như hóa đơn, biên bản bàn giao hoặc sao kê ngân hàng theo Nghị định 93/2021.",
      },
      {
        id: "export-and-publish-budget",
        title: "Xuất bản tóm tắt, in A4 và gắn vào trang chiến dịch",
        summary:
          "Sao chép bản tóm tắt để gửi nhóm cộng đồng, in PDF A4 lưu hồ sơ hoặc dán thẳng bảng dự toán vào trang khởi tạo chiến dịch minh bạch trên Give.vn.",
      },
    ],
    checklistSummary: "Xem lưu ý khi lập dự toán & lộ trình giải ngân",
    checklistItems: [
      "Tổng tỷ lệ phân bổ qua các mốc giải ngân nên khớp đúng 100% tổng dự toán để người ủng hộ dễ theo dõi từng giai đoạn chi.",
      "Công cụ lập dự toán chạy hoàn toàn trên trình duyệt nên số liệu nháp không gửi lên máy chủ; không điền số điện thoại hay căn cước công dân của người thụ hưởng vào bảng dự toán công khai theo Nghị định 13/2023.",
      "Với đợt vận động khắc phục thiên tai, dịch bệnh, sự cố của tổ chức thuộc Điều 6 Nghị định 93/2021, lưu ý đối chiếu mốc thời hạn tiếp nhận không quá 90 ngày tại Khoản 2 Điều 8 (trừ cam kết với bên đóng góp hoặc quyết định kéo dài của Ban Vận động cấp tỉnh trở lên; cá nhân thực hiện thông báo và dừng tiếp nhận theo Điều 17).",
    ],
    toolAction: {
      href: "/du-toan",
      label: "Mở công cụ lập dự toán miễn phí",
    },
    primaryAction: {
      href: "/du-toan",
      label: "Lập dự toán chiến dịch ngay",
    },
    secondaryActions: [
      {
        href: "/nghi-dinh-93",
        label: "Tự kiểm tra 10 tiêu chí NĐ 93",
      },
      {
        href: "/tao-chien-dich",
        label: "Tạo chiến dịch minh bạch",
      },
    ],
    faqs: [
      {
        id: "du-toan-contingency-cap",
        question: "Vì sao bảng dự toán thiện nguyện nên giữ mức dự phòng không quá 15%?",
        answer:
          "Mức dự phòng ≤ 15% đủ linh hoạt khi giá vật tư hoặc chi phí vận chuyển biến động thực tế, nhưng vẫn bảo đảm phần lớn nguồn lực đi thẳng tới người thụ hưởng. Khi kết thúc đợt giải ngân, phần dự phòng chưa dùng tới cần được công khai rõ trên sao kê và xử lý theo đúng mục đích đã thông báo.",
      },
      {
        id: "du-toan-milestone-proof",
        question: "Mỗi mốc giải ngân cần chuẩn bị chứng từ gì để dễ đối chiếu theo Nghị định 93/2021?",
        answer:
          "Mỗi đợt chi nên gắn kèm hóa đơn, phiếu thu, sao kê ngân hàng và biên bản bàn giao có xác nhận của địa phương hoặc đại diện tiếp nhận. Khi công khai chứng từ, hãy che mờ số điện thoại, số căn cước công dân và thông tin nhạy cảm theo Nghị định 13/2023 nhưng giữ nguyên ngày tháng và số tiền VNĐ.",
      },
      {
        id: "du-toan-browser-privacy",
        question: "Công cụ lập dự toán trên Give.vn có mất phí hoặc lưu dữ liệu lên máy chủ không?",
        answer:
          "Không. Công cụ tại /du-toan hoàn toàn miễn phí và tính toán bằng số nguyên VNĐ ngay trên trình duyệt của bạn, không gửi dữ liệu lên máy chủ. Bạn có thể xuất bản tóm tắt gửi Zalo, Facebook, sao chép bảng gắn vào trang chiến dịch hoặc in PDF A4 bất kỳ lúc nào.",
      },
    ],
    relatedIds: ["gay-quy-nghi-dinh-93", "goi-von-cong-dong", "ung-ho-an-toan"],
  },
  {
    id: "tao-poster-vietqr",
    icon: "qrcode",
    audienceLabel: "Poster & VietQR",
    shortLabel: "Tạo poster & mã VietQR",
    title: "Tạo poster & mã VietQR kêu gọi thiện nguyện an toàn",
    summary:
      "Tạo poster kèm mã VietQR hỗ trợ 47 ngân hàng ngay trên trình duyệt, chuẩn hóa lời nhắn chuyển khoản và in A4 hoặc tải PNG sắc nét.",
    seoTitle: "Cách tạo poster & mã VietQR kêu gọi thiện nguyện an toàn, minh bạch",
    seoDescription:
      "Hướng dẫn 4 bước tạo poster kèm mã VietQR cho 47 ngân hàng ngay trên trình duyệt, chuẩn hóa lời nhắn chuyển khoản, nhắc mốc Nghị định 93 và tải PNG/SVG/A4.",
    estimatedTimeVi: "Khoảng 3 phút",
    totalTimeIso: "PT3M",
    steps: [
      {
        id: "enter-dedicated-vietqr-account",
        title: "Nhập tài khoản nhận riêng của chiến dịch",
        summary:
          "Mở công cụ tại /tao-poster-qr, chọn ngân hàng trong 47 ngân hàng tại Việt Nam và nhập số tài khoản riêng của chiến dịch để mã VietQR chuyển tiền trực tiếp, không qua trung gian.",
      },
      {
        id: "standardize-transfer-note",
        title: "Chuẩn hóa lời nhắn chuyển khoản không dấu ≤ 25 ký tự",
        summary:
          "Đặt mã nội dung ngắn gọn không dấu (tối đa 25 ký tự) để mọi ứng dụng ngân hàng đọc ổn định và giúp bạn lọc giao dịch trên sao kê chính xác hơn.",
      },
      {
        id: "check-decree-93-and-scan",
        title: "Rà soát thời hạn tiếp nhận và quét thử bằng ứng dụng ngân hàng",
        summary:
          "Kiểm tra lại tên chủ tài khoản, số tiền gợi ý (nếu dùng mã cố định số tiền), mốc thời hạn tiếp nhận theo Nghị định 93/2021 và tự quét thử mã VietQR trước khi phát hành.",
      },
      {
        id: "export-poster-and-share",
        title: "Tải ảnh PNG/SVG hoặc in A4 kèm đường dẫn kiểm chứng",
        summary:
          "Chọn khổ 4:5 cho Facebook/Zalo, 9:16 cho tin ngắn hoặc in trực tiếp khổ A4; đính kèm đường dẫn chiến dịch và khuyến khích người ủng hộ kiểm tra trước khi chuyển khoản.",
      },
    ],
    checklistSummary: "Xem lưu ý an toàn, Nghị định 93 & bảo mật khi tạo Poster VietQR",
    checklistItems: [
      "Toàn bộ thông tin tài khoản và tệp ảnh PNG/SVG được tạo cục bộ ngay trên trình duyệt theo Nghị định 13/2023, không gửi lên máy chủ và tự xóa sạch khi đóng trang.",
      "Không cắt ghép đè mã QR khác lên poster đã phát hành; luôn mở ứng dụng ngân hàng quét thử để đối chiếu đúng tên chủ tài khoản trước khi đăng công khai.",
      "Lưu ý mốc tham khảo 90 ngày tại Khoản 2 Điều 8 Nghị định 93/2021 áp dụng cho cơ quan, tổ chức thuộc Điều 6 vận động khắc phục thiên tai, dịch bệnh, sự cố (trừ cam kết với bên đóng góp hoặc quyết định kéo dài của Ban Vận động cấp tỉnh trở lên); cá nhân thực hiện thông báo và dừng tiếp nhận theo Điều 17.",
    ],
    toolAction: {
      href: "/tao-poster-qr",
      label: "Mở trình tạo Poster VietQR miễn phí",
    },
    primaryAction: {
      href: "/tao-poster-qr",
      label: "Tạo Poster VietQR ngay",
    },
    secondaryActions: [
      {
        href: "/kiem-tra",
        label: "Kiểm tra độ tin cậy bài kêu gọi",
      },
      {
        href: "/nghi-dinh-93",
        label: "Tự kiểm tra 10 tiêu chí NĐ 93",
      },
    ],
    faqs: [
      {
        id: "poster-vietqr-banks",
        question: "Mã VietQR tạo từ Give.vn có hỗ trợ chuyển khoản trên các ứng dụng ngân hàng Việt Nam không?",
        answer:
          "Có. Công cụ tạo mã VietQR chuẩn ngân hàng Việt Nam, hỗ trợ 47 ngân hàng phổ biến để người ủng hộ quét trực tiếp từ ứng dụng ngân hàng. Tiền chuyển thẳng vào tài khoản bạn khai báo với 0% phí nền tảng và bạn vẫn nên quét thử một lần trước khi phát hành poster.",
      },
      {
        id: "poster-vietqr-privacy",
        question: "Số tài khoản và ảnh poster tôi tạo tại /tao-poster-qr có bị lưu trên máy chủ không?",
        answer:
          "Không. Toàn bộ quá trình tạo mã VietQR, xuất ảnh PNG 1080px, tệp SVG và bản in A4 diễn ra hoàn toàn cục bộ trên trình duyệt theo Nghị định 13/2023/NĐ-CP. Thông tin bạn nhập không được truyền lên máy chủ và sẽ xóa sạch khi đóng trang hoặc bấm Xóa trắng.",
      },
      {
        id: "poster-vietqr-decree-93",
        question: "Cảnh báo quá 90 ngày trên công cụ tạo Poster VietQR áp dụng cho đối tượng nào?",
        answer:
          "Đây là lưu ý tham khảo theo Khoản 2 Điều 8 Nghị định 93/2021/NĐ-CP dành cho cơ quan, tổ chức thuộc Điều 6 vận động khắc phục thiên tai, dịch bệnh, sự cố (tiếp nhận tối đa 90 ngày kể từ ngày phát động, trừ cam kết với bên đóng góp hoặc quyết định kéo dài của Ban Vận động cấp tỉnh trở lên). Cá nhân vận động thực hiện thông báo và dừng tiếp nhận theo Điều 17; các đợt hỗ trợ bệnh hiểm nghèo hay mục đích cộng đồng khác thực hiện theo quy định tương ứng và thời hạn đã công bố.",
      },
    ],
    relatedIds: ["kiem-tra-tu-thien", "gay-quy-nghi-dinh-93", "tao-chien-dich-minh-bach"],
  },
] as const

/**
 * Curated plain-Vietnamese FAQs rendered in native `<details>` accordions and
 * emitted inside the `FAQPage` node of `buildPublicGuidesJsonLd()`.
 */
export const PUBLIC_GUIDES_FAQS: readonly PublicGuideFaqItem[] = [
  {
    id: "guides-free-tools",
    question: "Các công cụ hướng dẫn, kiểm tra bài kêu gọi và rà soát sao kê trên Give.vn có mất phí không?",
    answer:
      "Không. Mọi công cụ cộng đồng trên Give.vn — gồm kiểm tra bài kêu gọi từ thiện, tự rà soát 10 tiêu chí Nghị định 93/2021, lập dự toán giải ngân, tạo poster VietQR, đọc và kiểm tra sao kê ngân hàng cục bộ cũng như tạo đề xuất tài trợ CSR — đều hoàn toàn miễn phí và không thu phí nền tảng.",
  },
  {
    id: "guides-direct-transfer",
    question: "Give.vn có giữ hộ tiền quyên góp hoặc tiền tài trợ đối ứng của doanh nghiệp không?",
    answer:
      "Không. Give.vn không đứng trung gian giữ tiền. Toàn bộ tiền ủng hộ của cộng đồng và khoản tài trợ đối ứng của doanh nghiệp đều chuyển thẳng vào tài khoản ngân hàng riêng đã công khai của chiến dịch.",
  },
  {
    id: "guides-decree-13-privacy",
    question: "Ảnh chụp bài kêu gọi hoặc tệp sao kê ngân hàng tôi kiểm tra có bị lưu trên máy chủ không?",
    answer:
      "Không. Việc đọc và đối soát tệp sao kê ngân hàng cùng bảng tự rà soát Nghị định 93 chạy hoàn toàn trên trình duyệt nên tệp gốc không rời khỏi thiết bị của bạn (nếu bạn chủ động bật tính năng hỗ trợ AI tùy chọn trên công cụ sao kê, hệ thống chỉ gửi dữ liệu đã ẩn danh). Với công cụ kiểm tra bài kêu gọi tại /kiem-tra, đường dẫn, văn bản hoặc ảnh chụp chỉ được xử lý tạm thời trong phiên yêu cầu rồi hủy ngay theo Nghị định 13/2023/NĐ-CP.",
  },
  {
    id: "guides-where-to-start",
    question: "Nhà sáng tạo, người ủng hộ và người mới mở chiến dịch lần đầu nên bắt đầu từ hướng dẫn nào?",
    answer:
      "Nếu bạn chuẩn bị gọi vốn cho Indie Game, Board Game, sách truyện hoặc sản phẩm sáng tạo, hãy bắt đầu từ Hướng dẫn 1 (Cẩm nang gọi vốn cộng đồng 30 ngày) kèm công cụ dự toán tại /du-toan-goi-von. Nếu bạn chuẩn bị ủng hộ một dự án sáng tạo trên Give Back, hãy xem Hướng dẫn 2 (Ủng hộ gọi vốn an toàn). Nếu bạn cân nhắc ủng hộ bài kêu gọi từ thiện, hãy xem Hướng dẫn 3 (kiểm tra bài kêu gọi) và Hướng dẫn 7 (ủng hộ an toàn & tra cứu biên nhận). Nếu bạn mở đợt thiện nguyện mới, hãy xem Hướng dẫn 8 (tạo chiến dịch trong 5 phút), Hướng dẫn 9 (lập dự toán & giải ngân), Hướng dẫn 10 (tạo poster VietQR) cùng Hướng dẫn 4 (rà soát 10 tiêu chí Nghị định 93/2021).",
  },
] as const

export function publicGuideHref(id: PublicGuideId): string {
  return `/huong-dan/${id}`
}

export function findPublicGuideBySlug(slug: string): PublicGuide | null {
  return PUBLIC_GUIDES.find((guide) => guide.id === slug) ?? null
}

export function getRelatedPublicGuides(guide: PublicGuide): readonly PublicGuide[] {
  const related: PublicGuide[] = []
  for (const id of guide.relatedIds) {
    if (id === guide.id) continue
    const match = findPublicGuideBySlug(id)
    if (match) related.push(match)
  }
  return related
}

function normalizeOrigin(origin: string | undefined): string {
  const trimmed = origin?.trim()
  if (!trimmed) return CANONICAL_HUONG_DAN_ORIGIN
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return CANONICAL_HUONG_DAN_ORIGIN
    }
    return parsed.origin.replace(/\/+$/, "")
  } catch {
    return CANONICAL_HUONG_DAN_ORIGIN
  }
}

/**
 * Builds Decree-13-safe Schema.org JSON-LD `@graph` (`BreadcrumbList` + 10 `HowTo`
 * guides + `FAQPage`) for `https://give.vn/huong-dan`. Serialize with `safeJsonLd()`
 * before embedding in `<script type="application/ld+json">`.
 */
export function buildPublicGuidesJsonLd(origin = CANONICAL_HUONG_DAN_ORIGIN) {
  const baseUrl = normalizeOrigin(origin)
  const pageUrl = `${baseUrl}/huong-dan`

  const breadcrumbNode = {
    "@type": "BreadcrumbList",
    "@id": `${pageUrl}#breadcrumb`,
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Trang chủ",
        item: `${baseUrl}/`,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Hướng dẫn thiện nguyện minh bạch",
        item: pageUrl,
      },
    ],
  }

  const howToNodes = PUBLIC_GUIDES.map((guide) => {
    const guideUrl = `${pageUrl}#${guide.id}`
    return {
      "@type": "HowTo",
      "@id": guideUrl,
      name: guide.title,
      description: guide.summary,
      inLanguage: "vi",
      url: guideUrl,
      totalTime: guide.totalTimeIso,
      step: guide.steps.map((step, index) => ({
        "@type": "HowToStep",
        position: index + 1,
        name: step.title,
        text: step.summary,
        url: `${pageUrl}#${guide.id}-${step.id}`,
      })),
    }
  })

  const faqNode = {
    "@type": "FAQPage",
    "@id": `${pageUrl}#faq`,
    url: pageUrl,
    inLanguage: "vi",
    mainEntity: PUBLIC_GUIDES_FAQS.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  }

  return {
    "@context": "https://schema.org",
    "@graph": [breadcrumbNode, ...howToNodes, faqNode],
  }
}

/**
 * Builds Decree-13-safe Schema.org JSON-LD `@graph` (`BreadcrumbList` + `HowTo`
 * + `FAQPage`) for a dedicated Vietnamese guide page at
 * `https://give.vn/huong-dan/<slug>` (Give v106B, DOS/Give#1447).
 * Serialize with `safeJsonLd()` before embedding in `<script type="application/ld+json">`.
 */
export function buildPublicGuideDetailJsonLd(guide: PublicGuide, origin = CANONICAL_HUONG_DAN_ORIGIN) {
  const baseUrl = normalizeOrigin(origin)
  const hubUrl = `${baseUrl}/huong-dan`
  const pageUrl = `${baseUrl}${publicGuideHref(guide.id)}`

  const breadcrumbNode = {
    "@type": "BreadcrumbList",
    "@id": `${pageUrl}#breadcrumb`,
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Trang chủ",
        item: `${baseUrl}/`,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Hướng dẫn",
        item: hubUrl,
      },
      {
        "@type": "ListItem",
        position: 3,
        name: guide.title,
        item: pageUrl,
      },
    ],
  }

  const howToNode = {
    "@type": "HowTo",
    "@id": `${pageUrl}#howto`,
    name: guide.title,
    description: guide.seoDescription,
    inLanguage: "vi",
    url: pageUrl,
    totalTime: guide.totalTimeIso,
    step: guide.steps.map((step, index) => ({
      "@type": "HowToStep",
      position: index + 1,
      name: step.title,
      text: step.summary,
      url: `${pageUrl}#${step.id}`,
    })),
  }

  const faqNode = {
    "@type": "FAQPage",
    "@id": `${pageUrl}#faq`,
    url: pageUrl,
    inLanguage: "vi",
    mainEntity: guide.faqs.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  }

  return {
    "@context": "https://schema.org",
    "@graph": [breadcrumbNode, howToNode, faqNode],
  }
}
