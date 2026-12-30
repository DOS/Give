/**
 * Pure client-safe Vietnamese Organic SEO Guide Hub content & Schema.org
 * `@graph` (`BreadcrumbList` + `HowTo` + `FAQPage`) JSON-LD builder for
 * `/huong-dan` (Give v104B, DOS/Give#1425).
 *
 * STRICT INVARIANTS:
 * - Zero imports from `server-only`, `@/server/*`, `node:*`, `@/lib/supabase`,
 *   `ai`, or `@ai-sdk/*` (`client-boundary.test.ts`).
 * - Zero real PII (no phones, emails, CCCD, or bank account numbers; Decree 13 safe).
 * - Plain Vietnamese copy with zero internal vendor/fintech jargon
 *   (`plain-language-guard.test.ts`).
 */

export const CANONICAL_HUONG_DAN_ORIGIN = "https://give.vn"
export const CANONICAL_HUONG_DAN_URL = `${CANONICAL_HUONG_DAN_ORIGIN}/huong-dan`

export type PublicGuideId = "kiem-tra-tu-thien" | "gay-quy-nghi-dinh-93" | "sao-ke-cong-khai" | "tai-tro-doi-ung-csr"

export type PublicGuideIconKey = "shield" | "bank" | "ledger" | "users"

export interface PublicGuideStep {
  readonly id: string
  readonly title: string
  readonly summary: string
}

export interface PublicGuideAction {
  readonly href: string
  readonly label: string
}

export interface PublicGuide {
  readonly id: PublicGuideId
  readonly icon: PublicGuideIconKey
  readonly audienceLabel: string
  readonly shortLabel: string
  readonly title: string
  readonly summary: string
  readonly estimatedTimeVi: string
  readonly totalTimeIso: string
  readonly steps: readonly PublicGuideStep[]
  readonly checklistSummary: string
  readonly checklistItems: readonly string[]
  readonly primaryAction: PublicGuideAction
  readonly secondaryActions: readonly PublicGuideAction[]
}

export interface PublicGuideFaqItem {
  readonly id: string
  readonly question: string
  readonly answer: string
}

/**
 * 4 scannable, plain-Vietnamese step-by-step guides targeting Give.vn's
 * highest-intent donor, organizer, bank statement, and CSR matching queries.
 */
export const PUBLIC_GUIDES: readonly PublicGuide[] = [
  {
    id: "kiem-tra-tu-thien",
    icon: "shield",
    audienceLabel: "Người ủng hộ",
    shortLabel: "Kiểm tra bài kêu gọi",
    title: "Kiểm tra bài kêu gọi từ thiện thật hay giả trước khi chuyển khoản",
    summary:
      "Rà soát link Facebook, Threads, TikTok, số điện thoại, tài khoản ngân hàng và ảnh chứng từ trong vài giây trước khi chuyển tiền.",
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
  },
  {
    id: "gay-quy-nghi-dinh-93",
    icon: "bank",
    audienceLabel: "Người tổ chức",
    shortLabel: "Gây quỹ chuẩn NĐ 93",
    title: "Tạo chiến dịch thiện nguyện minh bạch chuẩn Nghị định 93/2021",
    summary:
      "Chuẩn bị tài khoản nhận riêng, tự rà soát 10 tiêu chí Nghị định 93/2021 và khởi tạo chiến dịch 0% phí nền tảng trên Give.vn.",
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
  },
  {
    id: "sao-ke-cong-khai",
    icon: "ledger",
    audienceLabel: "Sao kê & bảo mật",
    shortLabel: "Sao kê công khai",
    title: "Xuất và kiểm tra sao kê ngân hàng công khai không lộ thông tin cá nhân",
    summary:
      "Đọc tệp sao kê PDF, CSV, Excel từ 47 ngân hàng ngay trên trình duyệt và che ẩn số điện thoại, CCCD trước khi đăng tải công khai.",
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
  },
  {
    id: "tai-tro-doi-ung-csr",
    icon: "users",
    audienceLabel: "Doanh nghiệp CSR",
    shortLabel: "Tài trợ đối ứng 1:1",
    title: "Doanh nghiệp tài trợ đối ứng 1:1 sao kê minh bạch",
    summary:
      "Nhân đôi tác động thiện nguyện với cơ chế đối ứng 1:1: tiền tài trợ đi thẳng vào tài khoản chiến dịch kèm bảng đối chiếu sao kê rõ ràng.",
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
      "Không. Mọi công cụ cộng đồng trên Give.vn — gồm kiểm tra bài kêu gọi từ thiện, tự rà soát 10 tiêu chí Nghị định 93/2021, đọc và kiểm tra sao kê ngân hàng cục bộ cũng như tạo đề xuất tài trợ CSR — đều hoàn toàn miễn phí và không thu phí nền tảng.",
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
    question: "Người ủng hộ và người mới mở chiến dịch lần đầu nên bắt đầu từ hướng dẫn nào?",
    answer:
      "Nếu bạn đang cân nhắc chuyển tiền ủng hộ một bài kêu gọi trên mạng xã hội, hãy xem Hướng dẫn 1 và dán thông tin vào công cụ kiểm tra trước khi chuyển khoản. Nếu bạn chuẩn bị phát động đợt quyên góp, hãy bắt đầu từ Hướng dẫn 2 và tự rà soát 10 tiêu chí Nghị định 93/2021 trước khi mở chiến dịch.",
  },
] as const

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
 * Builds Decree-13-safe Schema.org JSON-LD `@graph` (`BreadcrumbList` + 4 `HowTo`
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
