/**
 * Pure client-safe Quick-Test presets, curated 6-question Vietnamese SEO FAQ,
 * and Schema.org `WebApplication` + `BreadcrumbList` + `FAQPage` JSON-LD
 * builder for `/kiem-tra` (Give v103B, DOS/Give#1412; Give v111D, DOS/Give#1505).
 *
 * STRICT INVARIANTS:
 * - Zero imports from `server-only`, `@/server/*`, `node:*`, `@/lib/supabase`,
 *   `ai`, or `@ai-sdk/*` (`v101-checker-invariants-guard.test.ts`).
 * - Zero real PII (no real phones, bank accounts, emails, or CCCD numbers;
 *   only Decree-13 masked display examples like `09****678` and `****1234`).
 * - Zero external third-party domains in quick-test presets (Give.vn only).
 * - Plain Vietnamese donor-facing copy with zero internal vendor jargon
 *   (`plain-language-guard.test.ts`).
 */

import { CANONICAL_GIVE_SHARE_ORIGIN, sanitizeGiveShareOrigin } from "../give-share-origin"

export const CANONICAL_KIEM_TRA_ORIGIN = CANONICAL_GIVE_SHARE_ORIGIN
export const CANONICAL_KIEM_TRA_URL = `${CANONICAL_KIEM_TRA_ORIGIN}/kiem-tra`

export type KiemTraQuickTestPresetId = "give_verified_sample" | "red_flag_urgency_sample" | "missing_statement_sample"

export interface KiemTraQuickTestPreset {
  readonly id: KiemTraQuickTestPresetId
  readonly labelVi: string
  readonly kind: "url" | "text"
  readonly tone: "safe" | "danger" | "warning"
  readonly sampleValue: string
  readonly hintVi: string
}

/**
 * Safe 1-click "Thử mẫu nhanh" input-prefill presets for first-time `/kiem-tra`
 * visitors. Clicking a chip ONLY fills the input and prompts the visitor to
 * click "Kiểm tra ngay"; it never triggers an automatic fetch or submission.
 */
export const KIEM_TRA_QUICK_TEST_PRESETS: readonly KiemTraQuickTestPreset[] = [
  {
    id: "give_verified_sample",
    labelVi: "Link mẫu Give.vn",
    kind: "url",
    tone: "safe",
    sampleValue: "https://give.vn/trai-nghiem/nuoc-sach-ban-may",
    hintVi: "Đã điền đường dẫn chiến dịch mẫu trên Give.vn. Bấm “Kiểm tra ngay” để xem kết quả.",
  },
  {
    id: "red_flag_urgency_sample",
    labelVi: "Bài kêu gọi ép chuyển gấp",
    kind: "text",
    tone: "danger",
    sampleValue:
      "KHẨN CẤP TRONG 2 GIỜ! Cần quyên góp gấp cho ca mổ hôm nay, không kịp chờ xác minh. Mọi người inbox nhận số tài khoản cá nhân để chuyển gấp trong hôm nay kẻo không kịp, cam kết hoàn tiền nếu dư!",
    hintVi: "Đã điền mẫu bài kêu gọi có dấu hiệu ép chuyển gấp (giả lập). Bấm “Kiểm tra ngay” để phân tích.",
  },
  {
    id: "missing_statement_sample",
    labelVi: "Bài kêu gọi thiếu sao kê",
    kind: "text",
    tone: "warning",
    sampleValue:
      "Nhóm thiện nguyện tự phát đang kêu gọi bà con quyên góp mua quà cho trẻ em vùng cao đợt này. Ai thương thì chuyển khoản vào tài khoản cá nhân trưởng nhóm rồi nhắn tin riêng để nhóm ghi nhận nhé!",
    hintVi: "Đã điền mẫu bài kêu gọi thiếu thông tin đối chiếu (giả lập). Bấm “Kiểm tra ngay” để phân tích.",
  },
] as const

export interface KiemTraFaqItem {
  readonly id: string
  readonly question: string
  readonly answer: string
}

/**
 * Top 6 plain-Vietnamese donor verification FAQs rendered in progressive
 * disclosure `<details>` accordions and emitted in `FAQPage` JSON-LD on `/kiem-tra`.
 */
export const KIEM_TRA_FAQ_ITEMS: readonly KiemTraFaqItem[] = [
  {
    id: "check-social-links",
    question: "Tôi có thể dán link bài kêu gọi từ Facebook, Threads, X hoặc TikTok để kiểm tra không?",
    answer:
      "Có. Bạn chỉ cần dán trực tiếp đường dẫn bài kêu gọi từ Facebook, Threads, X, TikTok, trang web hoặc Give.vn vào ô kiểm tra. Hệ thống sẽ kiểm tra độ an toàn tên miền, phát hiện tên miền giả mạo hoặc link rút gọn và đối chiếu tín hiệu cảnh báo cộng đồng. Nếu mạng xã hội yêu cầu đăng nhập và ẩn nội dung bài viết, bạn chỉ cần sao chép thêm văn bản bài đăng hoặc chọn ảnh chụp màn hình để hệ thống phân tích trọn vẹn.",
  },
  {
    id: "personal-vs-dedicated-account",
    question: "Tài khoản cá nhân dùng chung khác gì tài khoản chuyên biệt cho thiện nguyện?",
    answer:
      "Tài khoản cá nhân dùng chung thường lẫn lộn chi tiêu sinh hoạt hằng ngày với tiền quyên góp nên người ủng hộ rất khó kiểm chứng tổng thu chi thực tế. Ngược lại, tài khoản chuyên biệt chỉ dùng riêng cho từng đợt vận động giúp tách bạch từng khoản tiền vào và ra, dễ đối chiếu số dư, tải sao kê ngân hàng nguyên bản và chứng minh giải ngân rõ ràng.",
  },
  {
    id: "decree-93-proof",
    question: "Theo Nghị định 93/2021, một bài kêu gọi thiện nguyện minh bạch cần công khai những gì?",
    answer:
      "Theo Nghị định 93/2021/NĐ-CP, hoạt động vận động đóng góp tự nguyện cần công khai rõ mục đích hỗ trợ, đối tượng thụ hưởng, tài khoản riêng tiếp nhận tiền ủng hộ, thời gian bắt đầu và kết thúc tiếp nhận, thông tin phối hợp cùng chính quyền địa phương hoặc đơn vị tiếp nhận, cùng sao kê ngân hàng và chứng từ bàn giao, quyết toán sau khi kết thúc đợt vận động.",
  },
  {
    id: "decree-13-ephemeral-image",
    question: "Thông tin, ảnh chụp bài kêu gọi hoặc biên nhận tải lên /kiem-tra có bị lưu lại không?",
    answer:
      "Không. Tuân thủ Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân, số điện thoại, số tài khoản, nội dung bài viết và ảnh chụp màn hình bài kêu gọi Facebook/Zalo hoặc biên nhận chuyển khoản bạn dán hoặc tải lên /kiem-tra chỉ được máy chủ xử lý tạm thời trong phiên yêu cầu để AI trích xuất thông tin và đối chiếu cảnh báo an toàn rồi hủy ngay, tuyệt đối không lưu vào cơ sở dữ liệu, tệp tin hay kho lưu trữ. Khi tạo thẻ kết quả kiểm tra để chia sẻ lên Zalo hoặc Facebook, hệ thống tự động che ẩn số điện thoại (09****678) và số tài khoản ngân hàng (****1234).",
  },
  {
    id: "what-no-alert-means",
    question: "Kết quả “Chưa thấy cảnh báo” có đồng nghĩa bài kêu gọi đó chắc chắn an toàn không?",
    answer:
      "Không. “Chưa thấy cảnh báo” chỉ có nghĩa hệ thống chưa ghi nhận báo cáo lừa đảo trùng khớp trong dữ liệu đối chiếu tại thời điểm kiểm tra, không phải xác nhận pháp lý hay bảo đảm tuyệt đối an toàn. Trước khi chuyển tiền, bạn vẫn nên đối chiếu thêm danh tính người kêu gọi, tài khoản chuyên biệt, sao kê công khai và xác nhận từ chính quyền địa phương; nếu thấy dấu hiệu giả mạo, hãy gửi phản ánh tại /lien-he#bao-cao-vi-pham.",
  },
  {
    id: "open-transparent-campaign",
    question: "Làm sao để mở một chiến dịch thiện nguyện minh bạch có sao kê công khai trên Give.vn?",
    answer:
      "Người tổ chức hoặc nhóm thiện nguyện có thể tạo chiến dịch trực tiếp trên Give.vn với quy trình xác minh danh tính công khai, gắn tài khoản ngân hàng riêng của chính người tổ chức, 0% phí nền tảng và cập nhật sao kê đối soát minh bạch từng giao dịch kèm bằng chứng giải ngân để mọi người ủng hộ tự kiểm chứng trước khi chuyển tiền.",
  },
] as const

export const KIEM_TRA_SHARE_PAYLOAD = {
  title: "Kiểm tra độ tin cậy bài kêu gọi thiện nguyện · Give.vn",
  text: "Công cụ miễn phí giúp kiểm tra link bài kêu gọi từ Facebook, Threads, TikTok, SĐT, số tài khoản và ảnh chứng từ trước khi chuyển tiền ủng hộ.",
  url: CANONICAL_KIEM_TRA_URL,
} as const

/**
 * Builds Decree-13-safe Schema.org JSON-LD graph (`WebApplication` +
 * `BreadcrumbList` + `FAQPage`) for `https://give.vn/kiem-tra`. Serialize with
 * `safeJsonLd()` before embedding in `<script type="application/ld+json">`.
 */
export function buildKiemTraJsonLd(origin: string | null | undefined = CANONICAL_KIEM_TRA_ORIGIN) {
  const baseUrl = sanitizeGiveShareOrigin(origin)
  const pageUrl = `${baseUrl}/kiem-tra`

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        "@id": `${pageUrl}#webapp`,
        name: "Công cụ kiểm tra độ tin cậy bài kêu gọi thiện nguyện Give.vn",
        alternateName: "Kiểm tra bài kêu gọi thiện nguyện Give",
        url: pageUrl,
        applicationCategory: "UtilitiesApplication",
        operatingSystem: "Any",
        inLanguage: "vi",
        isAccessibleForFree: true,
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "VND",
        },
        description:
          "Công cụ cộng đồng miễn phí kiểm tra đường dẫn bài kêu gọi từ Facebook, Threads, X, TikTok, trang web cùng số điện thoại, tài khoản ngân hàng và ảnh chụp màn hình trước khi chuyển tiền ủng hộ.",
        publisher: {
          "@type": "Organization",
          name: "Give",
          url: baseUrl,
        },
      },
      {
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
            name: "Kiểm tra bài kêu gọi thiện nguyện",
            item: pageUrl,
          },
        ],
      },
      {
        "@type": "FAQPage",
        "@id": `${pageUrl}#faq`,
        url: pageUrl,
        inLanguage: "vi",
        mainEntity: KIEM_TRA_FAQ_ITEMS.map((item) => ({
          "@type": "Question",
          name: item.question,
          acceptedAnswer: {
            "@type": "Answer",
            text: item.answer,
          },
        })),
      },
    ],
  }
}
