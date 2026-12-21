import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/Accordion"
import {
  formatVietnameseBankList,
  SAFE_MODE_TINGEE_SUMMARY,
  type PublicTingeeRealtimeSummary,
} from "@/lib/tingee-public-copy"
import { cn } from "@/lib/utils"

/**
 * Curated partner FAQ datasets and accessible disclosure section for
 * `/doanh-nghiep` and `/don-vi-to-chuc` (DOS/Give#512).
 *
 * Built on Give v15's Radix `Accordion` primitive (`type="multiple"` so readers
 * can compare answers side by side), with `forceMount` on `AccordionContent`
 * (which already applies `data-[state=closed]:hidden` and `print:block`) so
 * every answer stays present in SSR HTML for SEO crawlability and paper prints
 * while remaining safely escaped as plain text.
 */

export interface PartnerFaqItem {
  id: string
  question: string
  answer: string
  bullets?: readonly string[]
}

export const SPONSOR_FAQS: readonly PartnerFaqItem[] = [
  {
    id: "sponsor-zero-custody",
    question: "Tiền tài trợ đối ứng có đi qua tài khoản của Give.vn không?",
    answer:
      "Không, Give.vn vận hành theo nguyên tắc không thu hộ và không giữ tiền tài trợ; doanh nghiệp chuyển khoản trực tiếp vào tài khoản ngân hàng đã xác minh của chiến dịch. Khoản cam kết đối ứng chỉ được ghi nhận là tiền thực nhận trên sổ cái công khai sau khi khớp giao dịch trên sao kê ngân hàng.",
  },
  {
    id: "sponsor-why-1-to-1",
    question: "Vì sao tỷ lệ đối ứng 1:1 hiệu quả hơn hình thức tài trợ một lần thông thường?",
    answer:
      "Với cơ chế đối ứng 1:1, mỗi đồng doanh nghiệp cam kết sẽ kích hoạt thêm một đồng từ cộng đồng, nhân đôi tổng tác động xã hội (2×) trên cùng một ngân sách CSR. Doanh nghiệp đồng thời gắn kết được nhân viên, khách hàng và công chúng cùng theo dõi tiến độ đóng góp minh bạch theo thời gian thực.",
  },
  {
    id: "sponsor-decree-93-audit",
    question: "Doanh nghiệp nhận được chứng từ và bằng chứng nào cho kiểm toán CSR & Nghị định 93?",
    answer:
      "Toàn bộ khoản ủng hộ cộng đồng và giao dịch đối ứng đều hiển thị công khai trên trang sao kê chiến dịch kèm ngày giờ, mã đối chiếu và trạng thái xác thực. Mỗi chiến dịch có sẵn Báo cáo minh bạch chuẩn khổ A4 theo Nghị định 93/2021/NĐ-CP để in giấy hoặc lưu PDF ngay trên trình duyệt.",
    bullets: [
      "Số liệu thu–chi và số dư VNĐ được đối soát chính xác từng đồng, kèm tệp CSV phục vụ kiểm toán nội bộ và báo cáo ESG.",
      "Báo cáo gắn sẵn mã QR đối chiếu trực tiếp với sổ cái công khai để đối tác và cơ quan quản lý quét kiểm chứng trực tuyến.",
      "Tài liệu tạo trực tiếp trên trình duyệt (không tạo hay lưu tệp PDF trên máy chủ) và tự ẩn số tài khoản thô cùng dữ liệu cá nhân theo Nghị định 13/2023/NĐ-CP.",
    ],
  },
  {
    id: "sponsor-pilot-timeline",
    question: "Doanh nghiệp cần bao lâu để triển khai một đợt tài trợ đối ứng thí điểm?",
    answer:
      "Chỉ từ 5 đến 7 ngày làm việc. Đội ngũ Give.vn hỗ trợ rà soát danh sách chiến dịch đã xác minh phù hợp mục tiêu CSR, kích hoạt thẻ đối ứng 1:1 trên trang chiến dịch và đồng hành cho đến khi hoàn tất đối soát sao kê.",
  },
  {
    id: "sponsor-business-model",
    question: "Give.vn duy trì vận hành bằng cách nào nếu không trích phần trăm từ tiền từ thiện?",
    answer:
      "Give.vn là hạ tầng phần mềm minh bạch và thu 0% phí nền tảng trên tiền quyên góp cộng đồng cũng như khoản tài trợ thiện nguyện. Nguồn thu duy trì hệ thống đến từ gói phần mềm hỗ trợ vận hành CSR, báo cáo tác động theo yêu cầu cho doanh nghiệp đối tác và các khoản đóng góp tự nguyện duy trì hạ tầng.",
  },
] as const

export function buildOrganizerFaqs(summary: PublicTingeeRealtimeSummary): readonly PartnerFaqItem[] {
  const notableStatementBanks = formatVietnameseBankList(summary.statementOnlyNotableBankNames)

  const directBankFaq: PartnerFaqItem = summary.isRealtimeEnabled
    ? {
        id: "organizer-direct-bank",
        question: "Tiền ủng hộ có về thẳng tài khoản ngân hàng của tổ chức hay phải chờ giải ngân?",
        answer: `Tiền về thẳng tài khoản ngân hàng riêng mà tổ chức đã đăng ký và xác minh cho chiến dịch, không qua ví trung gian và không phải chờ chu kỳ giải ngân. Mỗi lượt ủng hộ tạo sẵn mã VietQR kèm mã đối chiếu riêng và có thể tự động ghi nhận dưới 60 giây cho ${summary.scopePhrase}.`,
        bullets: [
          [
            summary.totalCount === 1
              ? `Đối soát tự động dưới 60 giây hiện bật cho ${summary.breakdownText}, giữ nguyên nguyên tắc không giữ tiền và 0% phí nền tảng.`
              : `${summary.breakdownText}, giữ nguyên nguyên tắc không giữ tiền và 0% phí nền tảng.`,
            summary.personalOnlyNote,
          ]
            .filter((part) => part !== "")
            .join(" "),
          `Các ngân hàng Việt Nam còn lại${notableStatementBanks ? ` (trong đó có ${notableStatementBanks})` : ""} vẫn nhận tiền trực tiếp qua VietQR và cập nhật sổ cái bằng tải lên sao kê CSV/Excel.`,
        ],
      }
    : {
        id: "organizer-direct-bank",
        question: "Tiền ủng hộ có về thẳng tài khoản ngân hàng của tổ chức hay phải chờ giải ngân?",
        answer:
          "Tiền về thẳng tài khoản ngân hàng riêng mà tổ chức đã đăng ký và xác minh cho chiến dịch, không qua ví trung gian và không phải chờ chu kỳ giải ngân. Mỗi lượt ủng hộ tạo sẵn mã VietQR kèm mã đối chiếu riêng để đối soát công khai qua sao kê ngân hàng.",
        bullets: [
          "Hỗ trợ nhận tiền trực tiếp qua VietQR và cập nhật sổ cái bằng tải lên sao kê CSV/Excel cho toàn bộ 47 ngân hàng Việt Nam.",
        ],
      }

  const decree93Faq: PartnerFaqItem = {
    id: "organizer-decree-93",
    question: summary.isRealtimeEnabled
      ? "Tính năng đối soát tự động, nhập sao kê và xuất Hồ sơ Nghị định 93 hoạt động ra sao?"
      : "Tính năng nhập sao kê và xuất Hồ sơ Nghị định 93 hoạt động ra sao?",
    answer: summary.isRealtimeEnabled
      ? `Give.vn hỗ trợ 2 lớp đối soát: tự động dưới 60 giây cho ${summary.scopePhrase} và tải lên sao kê CSV/Excel cho toàn bộ 47 ngân hàng Việt Nam (kiêm lớp đối soát chéo chống trùng cho cả tài khoản đã bật tự động). Từ số liệu đã đối soát, bạn có thể soạn báo cáo tổng kết tác động kèm tóm tắt tri ân và in hoặc lưu Báo cáo minh bạch khổ A4 chuẩn Nghị định 93/2021/NĐ-CP ngay trên trình duyệt.`
      : "Give.vn hỗ trợ tải lên sao kê CSV/Excel cho toàn bộ 47 ngân hàng Việt Nam để tự động khớp mã đối chiếu và công khai từng giao dịch thu–chi. Từ số liệu đã đối soát, bạn có thể soạn báo cáo tổng kết tác động kèm tóm tắt tri ân và in hoặc lưu Báo cáo minh bạch khổ A4 chuẩn Nghị định 93/2021/NĐ-CP ngay trên trình duyệt.",
    bullets: [
      "Hỗ trợ sẵn 9 mẫu sao kê chuyên biệt: MB Bank, Vietcombank, BIDV, ACB, Techcombank, VPBank, TPBank, VietinBank và Sacombank.",
      "Đối soát chính xác từng đồng thực nhận, giải ngân, hoàn trả và số dư còn lại (tỷ lệ giải trình khoản chi tối đa 99% khi còn giao dịch chi chưa đính kèm chứng từ), kèm mã QR đối chiếu trực tiếp với sổ cái công khai.",
      "Báo cáo A4/PDF tạo trực tiếp trên trình duyệt (không tạo hay lưu tệp PDF trên máy chủ) và tự loại bỏ số tài khoản thô, danh tính người ủng hộ cùng liên hệ riêng theo Nghị định 13/2023/NĐ-CP.",
    ],
  }

  return [
    {
      id: "organizer-zero-fee",
      question: "Give.vn có thu phí nền tảng hay khấu trừ phần trăm trên tiền quyên góp không?",
      answer:
        "Không, Give.vn thu 0% phí nền tảng cho các chiến dịch thiện nguyện nên 100% số tiền ủng hộ đi thẳng về tài khoản ngân hàng của ban tổ chức. Phí chuyển khoản (nếu có) chỉ tuân theo biểu phí của ngân hàng người gửi, thông thường là 0 ₫ khi chuyển nhanh qua mã VietQR.",
    },
    directBankFaq,
    {
      id: "organizer-verification",
      question: "Quy trình xác minh tổ chức, câu lạc bộ hoặc cá nhân vận động diễn ra như thế nào?",
      answer:
        "Ban tổ chức cung cấp thông tin định danh pháp nhân hoặc người đại diện, mục tiêu chiến dịch và xác thực quyền sở hữu tài khoản ngân hàng nhận tiền. Đội ngũ Give.vn kiểm tra hồ sơ trước khi mở công khai nhằm bảo vệ uy tín của ban tổ chức và củng cố niềm tin của người ủng hộ.",
    },
    decree93Faq,
    {
      id: "organizer-corporate-match",
      question: "Làm thế nào để chiến dịch của tôi được kết nối tài trợ đối ứng 1:1 từ doanh nghiệp?",
      answer:
        "Các chiến dịch có mục tiêu cụ thể, tài khoản ngân hàng đã xác minh và cam kết cập nhật sao kê minh bạch đều có thể đăng ký tham gia chương trình đối ứng CSR 1:1. Đội ngũ Give.vn sẽ giới thiệu hồ sơ phù hợp tới các doanh nghiệp tài trợ để nhân đôi nguồn lực cho người thụ hưởng.",
    },
    {
      id: "organizer-ai-preflight",
      question: "Trợ lý AI tạo chiến dịch & kiểm tra an toàn tự động theo Nghị định 93 hoạt động như thế nào?",
      answer:
        "Ngay trong trình khởi tạo và bảng quản lý chiến dịch, Give.vn tích hợp thang điểm sẵn sàng Nghị định 93/2021 (0–100) chạy trực tiếp trên trình duyệt, không gọi mạng khi bạn đang soạn thảo. Khi cần, bạn chủ động bật Trợ lý AI Give và kiểm tra an toàn tự động (47 ngân hàng Việt Nam) để rà soát tiêu đề, câu chuyện, dự toán và mốc giải ngân trước khi gửi duyệt.",
    },
    {
      id: "organizer-ai-control-privacy",
      question: "Trợ lý AI có tự ghi đè nội dung chiến dịch hoặc làm lộ thông tin cá nhân không?",
      answer:
        "Không bao giờ: mọi gợi ý viết bài, mốc giải ngân, bản tin cập nhật và báo cáo tổng kết tác động chỉ áp dụng khi bạn bấm chọn 1 chạm, luôn có nút Hoàn tác và không tự ghi đè hay tự động đăng. Trước khi gửi yêu cầu tới Trợ lý AI Give, hệ thống tự động che ẩn thông tin cá nhân theo Nghị định 13/2023 và không lưu trữ bản nháp.",
      bullets: [
        "Khi soạn bản tin cập nhật hoặc báo cáo tổng kết, bộ quét chạy 100% cục bộ trên trình duyệt (không gọi mạng) giúp chủ chiến dịch và đồng tổ chức biên tập viên che 1 chạm số điện thoại, CCCD, số tài khoản, email và mã bệnh nhân mà vẫn giữ nguyên các con số tiền VNĐ cùng ngày tháng.",
        "Trợ lý AI chỉ đọc nội dung đã che thông tin nhạy cảm cùng số liệu tổng hợp của chiến dịch, không ghi lưu dữ liệu cá nhân.",
        "Đồng tổ chức biên tập viên luôn được tách biệt hoàn toàn với số điện thoại và tài khoản ngân hàng của chủ chiến dịch.",
      ],
    },
    {
      id: "organizer-disbursement-evidence-redaction",
      question: "Give.vn có hỗ trợ đối chiếu hóa đơn giải ngân và che CCCD/SĐT trước khi công khai chứng từ không?",
      answer:
        "Có, mục quản lý giải ngân tích hợp sẵn công cụ bôi đen hoặc làm mờ CCCD, số điện thoại, địa chỉ nhà riêng, số tài khoản cá nhân và mã QR ngay trên trình duyệt trước khi tải lên. Hệ thống đồng thời tự xóa thông tin vị trí chụp trên ảnh để bảo vệ người thụ hưởng theo Nghị định 13/2023.",
      bullets: [
        "Tùy chọn AI đọc hóa đơn giúp đối chiếu chính xác từng đồng và nhắc vùng thông tin nhạy cảm cần che; ảnh chỉ đọc tạm thời, không lưu ảnh gốc và mọi gợi ý luôn có nút Hoàn tác, không tự ghi đè.",
        "Thao tác quản lý giải ngân và chứng từ chỉ mở cho chủ chiến dịch, tách biệt hoàn toàn với đồng tổ chức biên tập viên.",
      ],
    },
  ] as const
}

/** Fail-closed default organizer FAQs (Safe Mode, zero unverified realtime claims). */
export const ORGANIZER_FAQS: readonly PartnerFaqItem[] = buildOrganizerFaqs(SAFE_MODE_TINGEE_SUMMARY)

export interface PartnerFaqAccordionProps {
  heading: string
  description?: string
  items: readonly PartnerFaqItem[]
  id?: string
  className?: string
}

export function PartnerFaqAccordion({
  heading,
  description,
  items,
  id = "hoi-dap-doi-tac",
  className,
}: PartnerFaqAccordionProps) {
  if (items.length === 0) return null

  const headingId = `${id}-heading`

  return (
    <section id={id} aria-labelledby={headingId} className={cn("scroll-mt-24", className)}>
      <h2 id={headingId} className="text-h2 text-fg">
        {heading}
      </h2>
      {description && <p className="mt-2 max-w-[68ch] text-base text-muted">{description}</p>}

      <Accordion type="multiple" className="mt-6 card">
        {items.map((item) => (
          <AccordionItem key={item.id} value={item.id} className="px-4 py-1 sm:px-6">
            <AccordionTrigger>
              <span className="min-w-0 break-words">{item.question}</span>
            </AccordionTrigger>
            <AccordionContent forceMount>
              <p className="max-w-[68ch] text-base break-words whitespace-pre-line text-fg">{item.answer}</p>
              {item.bullets && item.bullets.length > 0 && (
                <ul className="mt-3 max-w-[68ch] list-disc space-y-2 pl-6 text-sm text-fg">
                  {item.bullets.map((bullet) => (
                    <li key={bullet} className="break-words">
                      {bullet}
                    </li>
                  ))}
                </ul>
              )}
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  )
}
