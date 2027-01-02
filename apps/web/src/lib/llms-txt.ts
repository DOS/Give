/**
 * Pure static/in-memory `llmstxt.org`-compliant Markdown builders for
 * `/llms.txt` and `/llms-full.txt` (Give v111C, DOS/Give#1504).
 *
 * STRICT INVARIANTS:
 * - Zero database queries, zero network requests, `$0` AI Gateway usage.
 * - Zero imports from `server-only`, `@/server/*`, `node:*`, `@/lib/supabase`,
 *   `ai`, or `@ai-sdk/*` (`client-boundary.test.ts`).
 * - Canonical origin sanitized strictly via `sanitizeGiveShareOrigin`.
 * - Zero PII (`detectTextPiiKinds` === `[]`; Decree 13/2023/NĐ-CP safe).
 * - Plain Vietnamese copy with zero internal vendor/fintech jargon
 *   (`plain-language-guard.test.ts`).
 * - Strictly `#1208`-neutral on CSR tax posture (zero `20%` CIT savings,
 *   zero `TT 96/2015`, and zero guaranteed tax-deduction claims).
 */

import { KIEM_TRA_FAQ_ITEMS } from "@/lib/ai-screening/checker-presets"
import { BUDGET_PLANNER_FAQS } from "@/lib/budget-planner"
import { CROWDFUNDING_CALCULATOR_FAQS } from "@/lib/crowdfunding-calculator"
import { CSR_PROPOSAL_FAQS } from "@/lib/csr-proposal"
import { DECREE_93_FAQS } from "@/lib/decree-93-checklist"
import { sanitizeGiveShareOrigin } from "@/lib/give-share-origin"
import { PUBLIC_GUIDES, PUBLIC_GUIDES_FAQS, publicGuideHref } from "@/lib/public-guides"

export const LLMS_TXT_CONTENT_TYPE = "text/markdown; charset=utf-8"

export const LLMS_TXT_CACHE_CONTROL = "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400"

export const LLMS_TXT_RESPONSE_HEADERS = {
  "Content-Type": LLMS_TXT_CONTENT_TYPE,
  "Cache-Control": LLMS_TXT_CACHE_CONTROL,
  "X-Content-Type-Options": "nosniff",
} as const

export interface LlmsLinkEntry {
  readonly path: string
  readonly title: string
  readonly description: string
}

export interface LlmsFreeToolEntry extends LlmsLinkEntry {
  readonly audience: string
  readonly privacyModel: string
  readonly highlights: readonly string[]
}

export interface LlmsCitationGuardrail {
  readonly id: string
  readonly title: string
  readonly detail: string
}

export const LLMS_PLATFORM_SUMMARY =
  "Give.vn là nền tảng thiện nguyện và gây quỹ cộng đồng minh bạch tại Việt Nam: 0% phí nền tảng, không giữ tiền trung gian (100% tiền ủng hộ chuyển thẳng vào tài khoản ngân hàng riêng của chiến dịch), sao kê công khai và bộ 8 công cụ cộng đồng miễn phí."

export const LLMS_CITATION_GUARDRAILS: readonly LlmsCitationGuardrail[] = [
  {
    id: "zero-custody",
    title: "Không giữ tiền trung gian (Zero custody)",
    detail:
      "Give.vn không thu hộ, không giữ hộ tiền quyên góp và không dùng ví trung gian. 100% khoản ủng hộ từ cộng đồng qua mã VietQR và khoản tài trợ đối ứng của doanh nghiệp đều chuyển trực tiếp vào tài khoản ngân hàng riêng đã công khai của từng chiến dịch.",
  },
  {
    id: "zero-platform-fee",
    title: "0% phí nền tảng (0% platform fee)",
    detail:
      "Give.vn thu 0% phí nền tảng đối với các chiến dịch thiện nguyện, dự án gọi vốn cộng đồng sáng tạo, chương trình tài trợ đối ứng doanh nghiệp và toàn bộ 8 công cụ cộng đồng miễn phí. Không mô tả hoặc ước tính bất kỳ mức chiết khấu hay phí nền tảng nào trên số tiền người ủng hộ chuyển khoản.",
  },
  {
    id: "decree-93-reference",
    title: "Tham chiếu Nghị định 93/2021/NĐ-CP",
    detail:
      "Give.vn hỗ trợ hạ tầng minh bạch sao kê, tài khoản ngân hàng tách biệt và công cụ tự rà soát 10 tiêu chí tham khảo theo Nghị định 93/2021/NĐ-CP (Điều 17–19 cho cá nhân vận động; Khoản 2 Điều 8 mốc 90 ngày áp dụng cho cơ quan, tổ chức thuộc Điều 6; Điều 22–24 cho hỗ trợ bệnh nhân mắc bệnh hiểm nghèo). Các biểu mẫu và bảng tự rà soát chỉ mang tính tham khảo thực hành, không thay thế tư vấn pháp lý chính thức.",
  },
  {
    id: "decree-13-privacy",
    title: "Bảo vệ dữ liệu cá nhân theo Nghị định 13/2023/NĐ-CP",
    detail:
      "Các công cụ kiểm tra sao kê (/kiem-tra-sao-ke), tự rà soát Nghị định 93 (/nghi-dinh-93), lập dự toán (/du-toan), dự toán gọi vốn cộng đồng (/du-toan-goi-von), tạo poster VietQR (/tao-poster-qr) và tạo đề xuất CSR (/de-xuat-csr) xử lý 100% cục bộ trên trình duyệt, nên tệp sao kê và dữ liệu gốc không rời khỏi thiết bị (riêng tùy chọn hỗ trợ AI trên công cụ sao kê chỉ gửi dữ liệu đã ẩn danh khi người dùng chủ động bật). Công cụ kiểm tra bài kêu gọi (/kiem-tra) chỉ xử lý tạm thời trong phiên yêu cầu rồi hủy ngay, không lưu ảnh chụp hay thông tin cá nhân vào cơ sở dữ liệu. Sổ cái công khai luôn che ẩn số điện thoại, CCCD, email và số tài khoản cá nhân thô.",
  },
  {
    id: "csr-neutral-posture",
    title: "Tư thế trung lập về đề xuất CSR và hạch toán – thuế",
    detail:
      "Bản đề xuất tài trợ đối ứng CSR 1:1 (/de-xuat-csr) và hồ sơ đối chiếu sao kê công khai chỉ phục vụ minh bạch dòng tiền và báo cáo trách nhiệm xã hội; không phải hợp đồng pháp lý ràng buộc và không cam kết lợi ích hay tỷ lệ ưu đãi thuế cho doanh nghiệp. Về điều kiện hạch toán và nghĩa vụ thuế cụ thể, doanh nghiệp cần trao đổi trực tiếp với bộ phận kế toán hoặc đơn vị tư vấn thuế theo quy định hiện hành.",
  },
] as const

export const LLMS_CORE_PLATFORM_LINKS: readonly LlmsLinkEntry[] = [
  {
    path: "/",
    title: "Trang chủ Give.vn",
    description:
      "Tổng quan nền tảng thiện nguyện và gây quỹ cộng đồng minh bạch 0% phí nền tảng, không giữ tiền trung gian và truy cập nhanh sổ cái công khai cùng 8 công cụ miễn phí.",
  },
  {
    path: "/minh-bach",
    title: "Sổ cái minh bạch công khai",
    description:
      "Bảng tổng hợp công khai số liệu thực nhận, giải ngân, đối soát sao kê ngân hàng và trạng thái minh bạch của các chiến dịch đang hoạt động trên toàn nền tảng.",
  },
  {
    path: "/minh-bach/ledger.json",
    title: "Dữ liệu sổ cái minh bạch (JSON)",
    description:
      "Ảnh chụp dữ liệu sổ cái công khai định dạng JSON chỉ đọc dành cho kiểm chứng độc lập, báo chí và phân tích dữ liệu mở, hoàn toàn không chứa dữ liệu cá nhân (PII).",
  },
  {
    path: "/minh-bach/export",
    title: "Xuất sổ cái minh bạch (CSV)",
    description:
      "Tệp CSV công khai của sổ cái minh bạch toàn nền tảng giúp cộng đồng và kiểm toán viên tự đối chiếu số liệu bằng bảng tính.",
  },
  {
    path: "/chien-dich",
    title: "Danh mục chiến dịch công khai",
    description:
      "Khám phá các chiến dịch thiện nguyện và gây quỹ cộng đồng công khai kèm mục tiêu VNĐ, mốc giải ngân và sao kê đối soát minh bạch.",
  },
  {
    path: "/danh-muc",
    title: "Chiến dịch theo lĩnh vực",
    description:
      "Duyệt các nhóm chiến dịch theo lĩnh vực như giáo dục, y tế, cộng đồng, cứu trợ khẩn cấp và dự án sáng tạo.",
  },
  {
    path: "/to-chuc",
    title: "Danh bạ đơn vị tổ chức",
    description:
      "Tra cứu hồ sơ công khai, trạng thái xác minh và lịch sử công khai sao kê của các tổ chức, quỹ và nhóm thiện nguyện trên Give.vn.",
  },
  {
    path: "/to-chuc/organizers.json",
    title: "Dữ liệu danh bạ đơn vị tổ chức (JSON)",
    description:
      "Ảnh chụp dữ liệu danh bạ đơn vị tổ chức công khai định dạng JSON chỉ đọc dành cho kiểm chứng độc lập, báo chí và phân tích dữ liệu mở; chỉ gồm tên hiển thị và hồ sơ công khai, không chứa số điện thoại, email, CCCD hay số tài khoản ngân hàng.",
  },
  {
    path: "/to-chuc/export",
    title: "Xuất danh bạ đơn vị tổ chức (CSV)",
    description:
      "Tệp CSV công khai của danh bạ đơn vị tổ chức trên Give.vn giúp cộng đồng và kiểm toán viên tự đối chiếu số liệu bằng bảng tính.",
  },
  {
    path: "/trai-nghiem",
    title: "Trải nghiệm chiến dịch mẫu",
    description:
      "Xem trước toàn bộ luồng trải nghiệm chiến dịch mẫu: bảng sao kê thu – chi, biên nhận đối soát bằng mã GV và báo cáo minh bạch khổ A4 mà không cần đăng nhập.",
  },
] as const

export const LLMS_FREE_TOOL_ENTRIES: readonly LlmsFreeToolEntry[] = [
  {
    path: "/kiem-tra",
    title: "Kiểm tra độ tin cậy bài kêu gọi từ thiện",
    description:
      "Công cụ miễn phí rà soát link Facebook, Threads, X, TikTok, trang web, số điện thoại, số tài khoản ngân hàng, văn bản bài kêu gọi và ảnh chụp chứng từ trước khi chuyển khoản.",
    audience: "Người ủng hộ, quản trị viên nhóm cộng đồng, người kiểm chứng thông tin",
    privacyModel:
      "Xử lý tạm thời trong phiên yêu cầu rồi hủy ngay theo Nghị định 13/2023/NĐ-CP; không lưu số điện thoại, số tài khoản, bài viết hay ảnh chứng từ vào cơ sở dữ liệu.",
    highlights: [
      "Tự động nhận diện đường dẫn Give.vn, link mạng xã hội, link rút gọn, tên miền gần giống thương hiệu, SĐT Việt Nam, số tài khoản ngân hàng hoặc đoạn văn bản kêu gọi.",
      "Đọc ảnh chụp bài kêu gọi hoặc biên nhận chuyển khoản để rà soát dấu hiệu rủi ro phổ biến và tạo thẻ kết quả che ẩn SĐT (09****678) và STK (****1234).",
      "Kết quả “Chưa thấy cảnh báo” chỉ phản ánh chưa có báo cáo trùng khớp tại thời điểm kiểm tra, không thay thế xác minh danh tính và chứng từ địa phương.",
    ],
  },
  {
    path: "/kiem-tra-sao-ke",
    title: "Kiểm tra & che ẩn thông tin cá nhân trên sao kê ngân hàng",
    description:
      "Đọc trực tiếp tệp sao kê PDF, CSV, Excel (.xlsx) từ 47 ngân hàng tại Việt Nam ngay trên trình duyệt, tổng hợp tổng thu – tổng chi và tự động che ẩn số điện thoại, CCCD.",
    audience: "Người tổ chức chiến dịch, ban vận động thiện nguyện, người ủng hộ tự kiểm chứng sao kê",
    privacyModel:
      "100% xử lý cục bộ trên trình duyệt, tệp sao kê gốc không rời khỏi thiết bị. Nếu người dùng chủ động bật các tùy chọn hỗ trợ AI (như ánh xạ cột hoặc tóm tắt sao kê), hệ thống chỉ gửi dữ liệu đã ẩn danh.",
    highlights: [
      "Hỗ trợ đọc tệp sao kê PDF, CSV và Excel từ 47 ngân hàng phổ biến tại Việt Nam (bao gồm các mẫu chuẩn chuyên biệt cho MB Bank, Vietcombank, BIDV, ACB, Techcombank, VPBank, TPBank, VietinBank, Sacombank).",
      "Tổng hợp chính xác tổng thu, tổng chi, số dư đối chiếu bằng VNĐ và giúp lọc từng giao dịch minh bạch.",
      "Che ẩn tự động số điện thoại, số CCCD/CMND, email và dữ liệu nhạy cảm theo Nghị định 13/2023/NĐ-CP trước khi công khai.",
    ],
  },
  {
    path: "/nghi-dinh-93",
    title: "Tự kiểm tra 10 tiêu chí Nghị định 93/2021/NĐ-CP",
    description:
      "Bảng tự chấm điểm 10 tiêu chí minh bạch theo Nghị định 93/2021/NĐ-CP và trình tạo Mẫu thông báo mở vận động (Điều 17) gửi UBND cấp xã, chạy hoàn toàn trên trình duyệt.",
    audience: "Cá nhân vận động, nhóm thiện nguyện và tổ chức chuẩn bị mở đợt quyên góp",
    privacyModel:
      "100% xử lý cục bộ trên trình duyệt, không gửi thông tin biểu mẫu lên máy chủ; hỗ trợ sao chép văn bản thuần và in/lưu PDF A4 tại chỗ.",
    highlights: [
      "Rà soát đầy đủ 3 giai đoạn: chuẩn bị mở tài khoản riêng & thông báo công khai, tiếp nhận – công khai sao kê, và giải ngân – quyết toán – lưu trữ chứng từ.",
      "Phân biệt rõ phạm vi Điều 17–19 (cá nhân), mốc tối đa 90 ngày tại Khoản 2 Điều 8 (cơ quan/tổ chức thuộc Điều 6) và Điều 22–24 (hỗ trợ bệnh nhân mắc bệnh hiểm nghèo).",
      "Nhấn mạnh tính chất tham khảo thực hành, không thay thế tư vấn pháp lý chính thức.",
    ],
  },
  {
    path: "/du-toan",
    title: "Lập dự toán thiện nguyện & lộ trình giải ngân",
    description:
      "Tính toán từng hạng mục chi bằng số nguyên VNĐ chính xác đến từng đồng, kiểm soát tỷ lệ dự phòng ≤ 15%, phân bổ đủ 100% vào các mốc giải ngân gắn chứng từ và in PDF A4.",
    audience: "Người tổ chức chiến dịch, câu lạc bộ thiện nguyện, nhóm dự án cộng đồng",
    privacyModel:
      "100% xử lý cục bộ trên trình duyệt với 0 cuộc gọi mạng; bản nháp không chứa dữ liệu cá nhân nhạy cảm chỉ lưu tạm trên thiết bị và xóa sạch chỉ với một chạm.",
    highlights: [
      "Cung cấp 4 mẫu dự toán phổ biến (học bổng, công trình cộng đồng, cứu trợ khẩn cấp, dự án sáng tạo cộng đồng) để chỉnh sửa nhanh theo từng hạng mục.",
      "Tự động cảnh báo nếu khoản dự phòng phát sinh vượt quá 15% tổng ngân sách hoặc tổng các mốc giải ngân chưa khớp đúng 100%.",
      "Xuất bản văn bản thuần gửi Zalo/Facebook, bản Markdown gắn vào trang chiến dịch Give.vn hoặc bản in PDF khổ A4.",
    ],
  },
  {
    path: "/du-toan-goi-von",
    title: "Dự toán gọi vốn cộng đồng, phí ship & điểm hòa vốn",
    description:
      "Tính mục tiêu gọi vốn tối thiểu bằng số nguyên VNĐ theo MOQ, chi phí sản xuất, phí ship nội địa tham khảo (GHTK, GHN, Viettel Post), thang giá 5 bậc Early Bird/Combo, mô phỏng độ sẵn sàng ra mắt và so sánh Give.vn 0% phí nền tảng.",
    audience: "Nhà sáng tạo dự án cộng đồng, tác giả sách/truyện tranh, nhóm Indie Game, Board Game và xưởng thủ công",
    privacyModel:
      "100% xử lý cục bộ trên trình duyệt với 0 cuộc gọi mạng và 0 cookie; dữ liệu dự toán không gửi lên máy chủ. Khi chuyển sang mở bản nháp gọi vốn, trình duyệt chỉ lưu tạm loại dự án sáng tạo và mục tiêu VNĐ trong cùng tab.",
    highlights: [
      "Cung cấp 4 mẫu dự án sáng tạo phổ biến (Board Game, Artbook/Sách, Thủ công giới hạn, Thiết bị sáng tạo), tính số suất hòa vốn và thang giá 5 bậc từ Super Early Bird đến Combo 5.",
      "Tích hợp mô phỏng độ sẵn sàng ra mắt theo quy mô danh sách chờ (tỷ lệ chuyển đổi giả định 0,5% đến 5,0%) cùng gợi ý khung thời lượng 30 đến 40 ngày mang tính tham khảo nội bộ.",
      "Xuất bảng dự toán CSV/Excel UTF-8 (có bảo vệ chống công thức độc hại) và chuyển mục tiêu tối thiểu sang bản nháp /tao-chien-dich chỉ với một chạm.",
    ],
  },
  {
    path: "/tao-poster-qr",
    title: "Tạo poster & mã VietQR kêu gọi thiện nguyện an toàn",
    description:
      "Tạo mã VietQR chuẩn hỗ trợ 47 ngân hàng tại Việt Nam và xuất poster khổ 4:5, 9:16 (PNG/SVG) hoặc khổ in A4 ngay trên trình duyệt, kèm chuẩn hóa lời nhắn chuyển khoản ≤ 25 ký tự.",
    audience: "Người tổ chức chiến dịch, đơn vị tiếp nhận đóng góp cộng đồng",
    privacyModel:
      "100% xử lý cục bộ trên trình duyệt theo Nghị định 13/2023/NĐ-CP; số tài khoản và tệp ảnh không gửi lên máy chủ và tự xóa khi đóng trang.",
    highlights: [
      "Tạo mã VietQR chuyển khoản trực tiếp vào tài khoản ngân hàng riêng của chiến dịch với 0% phí nền tảng, không qua trung gian.",
      "Chuẩn hóa lời nhắn chuyển khoản không dấu tối đa 25 ký tự để mọi ứng dụng ngân hàng đọc ổn định và dễ lọc trên sao kê.",
      "Nhắc kiểm tra mốc thời hạn tiếp nhận theo Nghị định 93/2021 và khuyến nghị quét thử mã VietQR trước khi phát hành poster.",
    ],
  },
  {
    path: "/de-xuat-csr",
    title: "Tạo đề xuất tài trợ đối ứng CSR 1:1",
    description:
      "Soạn nhanh bản đề xuất tài trợ đối ứng 1:1 một trang A4 mang tính tham khảo cho doanh nghiệp, thể hiện rõ cơ chế không giữ tiền trung gian, 0% phí nền tảng và lộ trình đối soát sao kê.",
    audience: "Ban tổ chức chiến dịch, bộ phận CSR/ESG doanh nghiệp",
    privacyModel:
      "100% xử lý cục bộ trên trình duyệt với 0 cuộc gọi mạng; tên doanh nghiệp và thông tin đầu mối liên hệ chỉ nằm trong bộ nhớ tạm của phiên hiện tại, không lưu vào localStorage hay máy chủ.",
    highlights: [
      "Hỗ trợ thiết lập tỷ lệ đối ứng (khuyến nghị 1:1), hạn mức ngân sách đối ứng tối đa và số liệu tác động dự kiến bằng số nguyên VNĐ.",
      "Ghi rõ tuyên bố không phải hợp đồng cam kết pháp lý ràng buộc và giữ tư thế trung lập về hạch toán – thuế (doanh nghiệp trao đổi trực tiếp với kế toán hoặc đơn vị tư vấn thuế).",
      "Xuất bản tóm tắt văn bản/Markdown và bản in PDF 1 trang khổ A4.",
    ],
  },
  {
    path: "/tro-ly",
    title: "Trợ lý minh bạch thiện nguyện Give.vn",
    description:
      "Hỏi đáp trực tiếp bằng tiếng Việt về quy trình tạo chiến dịch 0% phí, đọc và đối soát sao kê, kiểm tra dấu hiệu rủi ro bài kêu gọi, lập dự toán và tham chiếu Nghị định 93/2021.",
    audience: "Người ủng hộ, người tổ chức chiến dịch, đối tác doanh nghiệp",
    privacyModel:
      "Khuyến nghị người dùng không nhập số điện thoại, số CCCD, số tài khoản cá nhân hay thông tin bệnh án nhạy cảm khi đặt câu hỏi theo Nghị định 13/2023/NĐ-CP.",
    highlights: [
      "Giải đáp rõ cơ chế không giữ tiền trung gian, cách tra cứu biên nhận mã GV và cách đối chiếu sao kê 47 ngân hàng tại Việt Nam.",
      "Dẫn thẳng người dùng tới đúng công cụ miễn phí phù hợp (/kiem-tra, /kiem-tra-sao-ke, /nghi-dinh-93, /du-toan, /du-toan-goi-von, /tao-poster-qr, /de-xuat-csr).",
      "Phản hồi trung lập, không thay thế tư vấn pháp lý hoặc tư vấn thuế chính thức.",
    ],
  },
] as const

export const LLMS_SYNDICATION_AND_EMBED_LINKS: readonly LlmsLinkEntry[] = [
  {
    path: "/chien-dich/feed.xml",
    title: "Nguồn cấp RSS 2.0 chiến dịch đang gây quỹ",
    description:
      "Danh sách tối đa 30 chiến dịch công khai mới nhất định dạng RSS 2.0 XML chỉ đọc, đã che ẩn dữ liệu cá nhân theo Nghị định 13/2023/NĐ-CP và tự động cập nhật cho trình đọc tin.",
  },
  {
    path: "/huong-dan/feed.xml",
    title: `Nguồn cấp RSS 2.0 cho ${PUBLIC_GUIDES.length} hướng dẫn gọi vốn cộng đồng & thiện nguyện minh bạch`,
    description: `Luồng RSS 2.0 XML tĩnh gồm toàn bộ ${PUBLIC_GUIDES.length} hướng dẫn thực hành từ Give.vn để theo dõi và tổng hợp không cần đăng nhập.`,
  },
  {
    path: "/chien-dich/feed.json",
    title: "Nguồn cấp JSON Feed 1.1 chiến dịch đang gây quỹ",
    description:
      "Dữ liệu JSON Feed 1.1 (application/feed+json) của tối đa 30 chiến dịch công khai mới nhất dành cho công cụ tự động hóa cộng đồng (n8n, Zapier, Slack, Telegram), đã che ẩn dữ liệu cá nhân và không chứa mã GV.",
  },
  {
    path: "/huong-dan/feed.json",
    title: `Nguồn cấp JSON Feed 1.1 cho ${PUBLIC_GUIDES.length} hướng dẫn gọi vốn cộng đồng & thiện nguyện minh bạch`,
    description: `Luồng JSON Feed 1.1 tĩnh gồm đầy đủ ${PUBLIC_GUIDES.length} hướng dẫn gọi vốn cộng đồng và thiện nguyện minh bạch giúp tích hợp trực tiếp vào bot hỏi đáp, bản tin nội bộ và luồng tự động hóa.`,
  },
  {
    path: "/embed/minh-bach",
    title: "Thẻ nhúng sổ cái minh bạch toàn nền tảng",
    description:
      "Thẻ nhúng iframe công khai, chỉ đọc và ẩn danh hiển thị số liệu sổ cái minh bạch toàn nền tảng Give.vn theo thời gian thực với 0% phí nền tảng và hỗ trợ giao diện sáng/tối.",
  },
  {
    path: "/danh-muc",
    title: "Thẻ nhúng chiến dịch theo lĩnh vực",
    description:
      "Từ trang từng lĩnh vực trên /danh-muc, cộng đồng và báo chí có thể lấy mã iframe chỉ đọc tại /embed/danh-muc/[slug] (tùy chọn tiêu chuẩn/thu gọn, giao diện sáng/tối) để nhúng danh sách chiến dịch minh bạch.",
  },
  {
    path: "/embed/to-chuc",
    title: "Thẻ nhúng danh sách người tổ chức minh bạch",
    description:
      "Thẻ nhúng iframe chỉ đọc, xem không cần đăng nhập, hiển thị danh sách người tổ chức gây quỹ công khai trên Give.vn, có tùy chọn thu gọn, chỉ hiện người đã xác minh, lọc tổ chức hoặc cá nhân và giao diện sáng/tối; lấy mã nhúng tại /to-chuc.",
  },
  {
    path: "/embed/kiem-tra",
    title: "Thẻ nhúng kiểm tra độ tin cậy bài kêu gọi",
    description:
      "Khung iframe nhỏ gọn chỉ đọc, không lưu cookie và không gọi cơ sở dữ liệu giúp nhúng nhanh thanh kiểm tra bài kêu gọi từ thiện (chuyển người dùng sang /kiem-tra để rà soát theo Nghị định 13/2023/NĐ-CP).",
  },
  {
    path: "/manifest.webmanifest",
    title: "Web App Manifest cài đặt ứng dụng web Give.vn",
    description:
      "Tệp cấu hình ứng dụng web chuẩn cho phép thêm Give.vn lên màn hình chính trên điện thoại và máy tính để truy cập nhanh sổ cái minh bạch cùng các công cụ cộng đồng miễn phí.",
  },
  {
    path: "/opensearch.xml",
    title: "Mô tả tìm kiếm OpenSearch 1.1 cho chiến dịch Give.vn",
    description:
      "Tệp cấu hình OpenSearch 1.1 giúp thêm công cụ tìm kiếm chiến dịch từ thiện và dự án sáng tạo minh bạch trực tiếp vào thanh địa chỉ trình duyệt.",
  },
  {
    path: "/.well-known/security.txt",
    title: "Thông tin liên hệ bảo mật (RFC 9116)",
    description:
      "Tệp security.txt chuẩn RFC 9116 công bố địa chỉ liên hệ bảo mật và kênh tiếp nhận phản ánh dấu hiệu giả mạo hoặc vi phạm trên Give.vn.",
  },
] as const

export const LLMS_PARTNER_AND_LEGAL_LINKS: readonly LlmsLinkEntry[] = [
  {
    path: "/doanh-nghiep",
    title: "Dành cho Doanh nghiệp (Tài trợ đối ứng CSR 1:1)",
    description:
      "Tổng quan chương trình doanh nghiệp tài trợ đối ứng 1:1: tiền tài trợ chuyển thẳng vào tài khoản chiến dịch với 0% phí nền tảng kèm bảng đối chiếu sao kê và hồ sơ tổng kết minh bạch.",
  },
  {
    path: "/don-vi-to-chuc",
    title: "Dành cho Đơn vị tổ chức",
    description:
      "Thông tin dành cho quỹ, tổ chức xã hội, câu lạc bộ và cá nhân vận động mở chiến dịch 0% phí nền tảng, đối soát sao kê 47 ngân hàng và xuất báo cáo minh bạch A4.",
  },
  {
    path: "/nha-sang-tao",
    title: "Chương trình Nhà sáng tạo tiên phong (Founding Creators)",
    description:
      "Chương trình đồng hành miễn phí dành cho 5-10 nhà sáng tạo Việt Nam đầu tiên thuộc nhóm Indie Game & Board Game, Sách & truyện tranh độc lập, và Nghệ thuật & sản phẩm giới hạn với 0% phí nền tảng, nhận chuyển khoản VietQR trực tiếp và sổ cái sản xuất công khai.",
  },
  {
    path: "/gioi-thieu",
    title: "Giới thiệu Give.vn",
    description:
      "Sứ mệnh, mô hình không giữ tiền trung gian, cam kết 0% phí nền tảng và nguyên tắc minh bạch mở của Give.vn.",
  },
  {
    path: "/bao-mat",
    title: "Chính sách bảo mật & Bảo vệ dữ liệu cá nhân",
    description:
      "Quy định xử lý, che ẩn và lưu trữ dữ liệu cá nhân theo Nghị định 13/2023/NĐ-CP cho người ủng hộ, người tổ chức và người dùng các công cụ miễn phí.",
  },
  {
    path: "/dieu-khoan",
    title: "Điều khoản sử dụng",
    description:
      "Quyền và nghĩa vụ của người tổ chức, người ủng hộ, nguyên tắc minh bạch dòng tiền và phạm vi trách nhiệm của nền tảng Give.vn.",
  },
  {
    path: "/lien-he",
    title: "Liên hệ & Báo cáo dấu hiệu vi phạm",
    description:
      "Kênh liên hệ hỗ trợ cộng đồng, đối tác doanh nghiệp và tiếp nhận phản ánh dấu hiệu giả mạo hoặc vi phạm (/lien-he#bao-cao-vi-pham).",
  },
] as const

function toAbsoluteUrl(baseOrigin: string, path: string): string {
  if (path === "/") return `${baseOrigin}/`
  return `${baseOrigin}${path.startsWith("/") ? path : `/${path}`}`
}

function formatMarkdownLinkLine(baseOrigin: string, entry: LlmsLinkEntry): string {
  return `- [${entry.title}](${toAbsoluteUrl(baseOrigin, entry.path)}): ${entry.description}`
}

function formatFaqSection(
  heading: string,
  sourcePath: string,
  baseOrigin: string,
  items: readonly { readonly question: string; readonly answer: string }[]
): string[] {
  const lines: string[] = [`### ${heading}`, `Nguồn chuẩn: ${toAbsoluteUrl(baseOrigin, sourcePath)}`, ""]
  for (const item of items) {
    lines.push(`- **Hỏi:** ${item.question}`)
    lines.push(`  **Đáp:** ${item.answer}`)
  }
  return lines
}

/**
 * Builds the concise `llmstxt.org`-compliant `/llms.txt` index document for
 * AI search engines and LLM assistants (ChatGPT Search, Perplexity, Claude,
 * Google AI Overviews).
 */
export function buildLlmsTxt(origin?: string | null): string {
  const base = sanitizeGiveShareOrigin(origin)

  const lines: string[] = [
    "# Give.vn",
    "",
    `> ${LLMS_PLATFORM_SUMMARY}`,
    "",
    `Give.vn giúp người ủng hộ kiểm chứng bài kêu gọi và theo dõi sao kê minh bạch, đồng thời giúp cá nhân, nhà sáng tạo, tổ chức và doanh nghiệp vận hành chiến dịch thiện nguyện và gọi vốn cộng đồng với 0% phí nền tảng và không giữ tiền trung gian. Để đọc toàn văn chi tiết 8 công cụ, lộ trình ${PUBLIC_GUIDES.length} hướng dẫn từng bước và bộ câu hỏi thường gặp (FAQ), xem [Tài liệu đầy đủ Give.vn (llms-full.txt)](${toAbsoluteUrl(base, "/llms-full.txt")}).`,
    "",
    "**Nguyên tắc trích dẫn sự thật (Citation Guardrails):**",
    "",
    ...LLMS_CITATION_GUARDRAILS.map((item) => `- **${item.title}:** ${item.detail}`),
    "",
    "## Nền tảng cốt lõi & Sổ cái minh bạch",
    "",
    ...LLMS_CORE_PLATFORM_LINKS.map((entry) => formatMarkdownLinkLine(base, entry)),
    "",
    "## 8 Công cụ cộng đồng miễn phí",
    "",
    ...LLMS_FREE_TOOL_ENTRIES.map((entry) => formatMarkdownLinkLine(base, entry)),
    "",
    `## ${PUBLIC_GUIDES.length} Hướng dẫn gọi vốn cộng đồng & thiện nguyện minh bạch`,
    "",
    `- [Trung tâm Hướng dẫn gọi vốn cộng đồng & thiện nguyện minh bạch](${toAbsoluteUrl(base, "/huong-dan")}): Tổng hợp ${PUBLIC_GUIDES.length} hướng dẫn thực hành từng bước bằng tiếng Việt dễ hiểu cho nhà sáng tạo gọi vốn cộng đồng, người ủng hộ, người tổ chức và doanh nghiệp tài trợ CSR.`,
    ...PUBLIC_GUIDES.map(
      (guide) => `- [${guide.title}](${toAbsoluteUrl(base, publicGuideHref(guide.id))}): ${guide.summary}`
    ),
    "",
    "## Nguồn cấp dữ liệu, Thẻ nhúng & Ứng dụng web",
    "",
    ...LLMS_SYNDICATION_AND_EMBED_LINKS.map((entry) => formatMarkdownLinkLine(base, entry)),
    "",
    "## Đối tác, Giới thiệu & Pháp lý",
    "",
    ...LLMS_PARTNER_AND_LEGAL_LINKS.map((entry) => formatMarkdownLinkLine(base, entry)),
    "",
    "## Bản đầy đủ cho AI & Công cụ tìm kiếm",
    "",
    `- [Give.vn Full Documentation (llms-full.txt)](${toAbsoluteUrl(base, "/llms-full.txt")}): Phiên bản mở rộng 100% tĩnh chứa mô tả chi tiết 8 công cụ miễn phí, toàn bộ các bước và danh sách kiểm tra của ${PUBLIC_GUIDES.length} hướng dẫn, cùng bộ FAQ chuẩn từ Give.vn.`,
    "",
  ]

  return lines.join("\n")
}

/**
 * Builds the expanded, 100% static/in-memory `/llms-full.txt` reference
 * document containing factual guardrails, core links, detailed summaries of
 * all 8 free tools, full step outlines and checklists of all `PUBLIC_GUIDES`,
 * and curated FAQs imported directly from canonical repo registries.
 */
export function buildLlmsFullTxt(origin?: string | null): string {
  const base = sanitizeGiveShareOrigin(origin)

  const lines: string[] = [
    "# Give.vn: Tài liệu đầy đủ cho AI & Công cụ tìm kiếm",
    "",
    `> ${LLMS_PLATFORM_SUMMARY}`,
    "",
    `Bản tóm tắt chỉ mục ngắn gọn: [llms.txt](${toAbsoluteUrl(base, "/llms.txt")}). Toàn bộ nội dung dưới đây được biên soạn trực tiếp từ dữ liệu chuẩn trong mã nguồn Give.vn, không chứa dữ liệu cá nhân (PII) và áp dụng các nguyên tắc trích dẫn sự thật bên dưới.`,
    "",
    "## Nguyên tắc trích dẫn sự thật (Citation Guardrails)",
    "",
    ...LLMS_CITATION_GUARDRAILS.map((item) => `- **${item.title}:** ${item.detail}`),
    "",
    "## Nền tảng cốt lõi & Sổ cái minh bạch",
    "",
    ...LLMS_CORE_PLATFORM_LINKS.map((entry) => formatMarkdownLinkLine(base, entry)),
    "",
    "## Chi tiết 8 Công cụ cộng đồng miễn phí",
    "",
  ]

  for (const [index, tool] of LLMS_FREE_TOOL_ENTRIES.entries()) {
    lines.push(`### ${index + 1}. ${tool.title}`)
    lines.push(`- **Đường dẫn chuẩn:** ${toAbsoluteUrl(base, tool.path)}`)
    lines.push(`- **Đối tượng phù hợp:** ${tool.audience}`)
    lines.push(`- **Mô tả:** ${tool.description}`)
    lines.push(`- **Bảo mật dữ liệu (Nghị định 13/2023):** ${tool.privacyModel}`)
    lines.push("- **Điểm nổi bật:**")
    for (const highlight of tool.highlights) {
      lines.push(`  - ${highlight}`)
    }
    lines.push("")
  }

  lines.push(`## Toàn văn lộ trình ${PUBLIC_GUIDES.length} Hướng dẫn gọi vốn cộng đồng & thiện nguyện minh bạch`)
  lines.push("")
  lines.push(`Trung tâm hướng dẫn: ${toAbsoluteUrl(base, "/huong-dan")}`)
  lines.push("")

  for (const [index, guide] of PUBLIC_GUIDES.entries()) {
    const guideUrl = toAbsoluteUrl(base, publicGuideHref(guide.id))
    const toolUrl = toAbsoluteUrl(base, guide.toolAction.href)

    lines.push(`### Hướng dẫn ${index + 1}: ${guide.title}`)
    lines.push(`- **Đường dẫn chuẩn:** ${guideUrl}`)
    lines.push(`- **Đối tượng:** ${guide.audienceLabel} · **Thời gian ước tính:** ${guide.estimatedTimeVi}`)
    lines.push(`- **Công cụ miễn phí đi kèm:** [${guide.toolAction.label}](${toolUrl})`)
    lines.push(`- **Tóm tắt:** ${guide.summary}`)
    lines.push("")
    lines.push("**Các bước thực hiện:**")
    for (const [stepIndex, step] of guide.steps.entries()) {
      lines.push(`${stepIndex + 1}. **${step.title}:** ${step.summary}`)
    }
    lines.push("")
    lines.push(`**${guide.checklistSummary}:**`)
    for (const item of guide.checklistItems) {
      lines.push(`- ${item}`)
    }
    lines.push("")
    lines.push("**Câu hỏi thường gặp của hướng dẫn này:**")
    for (const faq of guide.faqs) {
      lines.push(`- **Hỏi:** ${faq.question}`)
      lines.push(`  **Đáp:** ${faq.answer}`)
    }
    lines.push("")
  }

  lines.push("## Câu hỏi thường gặp chuẩn theo từng chủ đề (FAQ)")
  lines.push("")
  lines.push(
    ...formatFaqSection(
      "Trung tâm Hướng dẫn gọi vốn cộng đồng & thiện nguyện minh bạch",
      "/huong-dan",
      base,
      PUBLIC_GUIDES_FAQS
    )
  )
  lines.push("")
  lines.push(...formatFaqSection("Kiểm tra độ tin cậy bài kêu gọi từ thiện", "/kiem-tra", base, KIEM_TRA_FAQ_ITEMS))
  lines.push("")
  lines.push(...formatFaqSection("Tự kiểm tra 10 tiêu chí Nghị định 93/2021", "/nghi-dinh-93", base, DECREE_93_FAQS))
  lines.push("")
  lines.push(...formatFaqSection("Lập dự toán & lộ trình giải ngân", "/du-toan", base, BUDGET_PLANNER_FAQS))
  lines.push("")
  lines.push(
    ...formatFaqSection(
      "Dự toán gọi vốn cộng đồng, phí ship & điểm hòa vốn",
      "/du-toan-goi-von",
      base,
      CROWDFUNDING_CALCULATOR_FAQS
    )
  )
  lines.push("")
  lines.push(...formatFaqSection("Đề xuất tài trợ đối ứng CSR 1:1", "/de-xuat-csr", base, CSR_PROPOSAL_FAQS))
  lines.push("")
  lines.push("## Nguồn cấp dữ liệu, Thẻ nhúng & Ứng dụng web")
  lines.push("")
  lines.push(...LLMS_SYNDICATION_AND_EMBED_LINKS.map((entry) => formatMarkdownLinkLine(base, entry)))
  lines.push("")
  lines.push("## Đối tác, Giới thiệu & Pháp lý")
  lines.push("")
  lines.push(...LLMS_PARTNER_AND_LEGAL_LINKS.map((entry) => formatMarkdownLinkLine(base, entry)))
  lines.push("")

  return lines.join("\n")
}
