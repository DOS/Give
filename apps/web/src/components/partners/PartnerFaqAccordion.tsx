import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/Accordion"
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
}

export const SPONSOR_FAQS: readonly PartnerFaqItem[] = [
  {
    id: "sponsor-zero-custody",
    question: "Tiền tài trợ đối ứng có đi qua tài khoản của Give.vn không?",
    answer:
      "Không. Give.vn vận hành theo nguyên tắc không thu hộ và không giữ tiền tài trợ. Doanh nghiệp chuyển khoản trực tiếp vào tài khoản ngân hàng đã xác minh của chiến dịch. Khoản cam kết đối ứng chỉ được ghi nhận là tiền thực nhận trên sổ cái công khai sau khi khớp giao dịch trên sao kê ngân hàng.",
  },
  {
    id: "sponsor-why-1-to-1",
    question: "Vì sao tỷ lệ đối ứng 1:1 hiệu quả hơn hình thức tài trợ một lần thông thường?",
    answer:
      "Với cơ chế đối ứng 1:1, mỗi đồng doanh nghiệp cam kết sẽ kích hoạt thêm một đồng từ cộng đồng, giúp nhân đôi tổng tác động xã hội (2×) trên cùng một ngân sách CSR. Đồng thời, doanh nghiệp gắn kết được nhân viên, khách hàng và công chúng cùng theo dõi tiến độ đóng góp minh bạch theo thời gian thực.",
  },
  {
    id: "sponsor-decree-93-audit",
    question: "Doanh nghiệp nhận được chứng từ và bằng chứng nào cho kiểm toán CSR & Nghị định 93?",
    answer:
      "Toàn bộ khoản ủng hộ cộng đồng và giao dịch chuyển khoản đối ứng của doanh nghiệp đều hiển thị công khai trên sao kê chiến dịch (/chien-dich/[slug]/sao-ke) kèm ngày giờ, mã đối chiếu và trạng thái xác thực. Mỗi chiến dịch còn có sẵn Báo cáo minh bạch chuẩn khổ A4 theo Nghị định 93/2021/NĐ-CP tại /chien-dich/[slug]/bao-cao để in giấy hoặc xuất PDF 100% cục bộ trên trình duyệt (window.print(), không tạo hay lưu tệp PDF trên máy chủ) cùng dữ liệu CSV và JSON tóm tắt — đối soát chính xác VNĐ bằng BigInt, gắn mã QR vector trỏ trực tiếp về /sao-ke và /bao-cao để bộ phận kiểm toán nội bộ, báo cáo ESG và cơ quan quản lý quét kiểm chứng số liệu trực tuyến, đồng thời loại bỏ số tài khoản ngân hàng thô và dữ liệu cá nhân theo Nghị định 13/2023/NĐ-CP.",
  },
  {
    id: "sponsor-pilot-timeline",
    question: "Doanh nghiệp cần bao lâu để triển khai một đợt tài trợ đối ứng thí điểm?",
    answer:
      "Chỉ từ 5 đến 7 ngày làm việc. Đội ngũ Give.vn hỗ trợ doanh nghiệp rà soát danh sách chiến dịch đã xác minh phù hợp mục tiêu CSR, chốt hạn mức và khung thời gian đối ứng, kích hoạt thẻ đối ứng 1:1 công khai ngay trên trang chiến dịch và đồng hành cho đến khi hoàn tất đối soát sao kê.",
  },
  {
    id: "sponsor-business-model",
    question: "Give.vn duy trì vận hành bằng cách nào nếu không trích phần trăm từ tiền từ thiện?",
    answer:
      "Give.vn là hạ tầng phần mềm minh bạch và thu 0% phí nền tảng trên tiền quyên góp cộng đồng cũng như khoản tài trợ thiện nguyện. Nguồn thu duy trì hệ thống đến từ gói dịch vụ phần mềm hỗ trợ vận hành CSR, báo cáo tác động theo yêu cầu cho doanh nghiệp đối tác và các khoản đóng góp tự nguyện duy trì hạ tầng.",
  },
] as const

export const ORGANIZER_FAQS: readonly PartnerFaqItem[] = [
  {
    id: "organizer-zero-fee",
    question: "Give.vn có thu phí nền tảng hay khấu trừ phần trăm trên tiền quyên góp không?",
    answer:
      "Không. Give.vn thu 0% phí nền tảng cho các chiến dịch thiện nguyện và cộng đồng. 100% số tiền nhà hảo tâm ủng hộ đi thẳng về tài khoản ngân hàng của ban tổ chức; phí chuyển khoản (nếu có) chỉ tuân theo biểu phí của ngân hàng người gửi, thông thường là 0 ₫ khi chuyển nhanh qua mã VietQR.",
  },
  {
    id: "organizer-direct-bank",
    question: "Tiền ủng hộ có về thẳng tài khoản ngân hàng của tổ chức hay phải chờ giải ngân?",
    answer:
      "Tiền về thẳng tài khoản ngân hàng riêng mà tổ chức đã đăng ký và xác minh cho chiến dịch, không qua ví trung gian và không phải chờ chu kỳ giải ngân. Mỗi lượt ủng hộ tạo sẵn mã VietQR kèm mã đối chiếu riêng để người ủng hộ chuyển trực tiếp qua ứng dụng ngân hàng của họ.",
  },
  {
    id: "organizer-verification",
    question: "Quy trình xác minh tổ chức, câu lạc bộ hoặc cá nhân vận động diễn ra như thế nào?",
    answer:
      "Ban tổ chức cung cấp thông tin định danh pháp nhân hoặc người đại diện, mục tiêu chiến dịch và thực hiện bước xác thực quyền sở hữu tài khoản ngân hàng nhận tiền. Đội ngũ Give.vn kiểm tra hồ sơ trước khi mở công khai nhằm bảo vệ uy tín của ban tổ chức và củng cố niềm tin của người ủng hộ.",
  },
  {
    id: "organizer-decree-93",
    question: "Tính năng nhập sao kê và xuất Hồ sơ Nghị định 93 hoạt động ra sao?",
    answer:
      "Ban tổ chức tải lên tệp sao kê ngân hàng (CSV hoặc Excel .xlsx) theo định kỳ — tự động nhận diện 47 ngân hàng NAPAS (gồm 9 mẫu chuẩn chuyên biệt: MB Bank, Vietcombank, BIDV, ACB, Techcombank, VPBank, TPBank, VietinBank và Sacombank). Hệ thống tự động đối soát từng khoản thu theo mã ủng hộ, cập nhật sổ cái công khai (/sao-ke), hỗ trợ soạn báo cáo tổng kết tác động & tóm tắt tri ân tại /me/campaigns/[id]#impact-report (đối soát số dư quyết toán bằng BigInt, che ẩn PII cục bộ) và tự tổng hợp Báo cáo minh bạch khổ A4 chuẩn Nghị định 93/2021/NĐ-CP tại /chien-dich/[slug]/bao-cao: đối soát VNĐ chính xác bằng BigInt (thực nhận, giải ngân, hoàn trả, còn lại; tỷ lệ giải trình khoản chi tối đa 99% khi còn giao dịch chi chưa giải trình), in hoặc xuất PDF 100% cục bộ trên trình duyệt (window.print(), không tạo hay lưu tệp PDF trên máy chủ) kèm mã QR vector đối chiếu trực tiếp về /sao-ke và /bao-cao cho nhà hảo tâm, doanh nghiệp tài trợ và cơ quan quản lý, đồng thời loại bỏ số tài khoản ngân hàng thô, danh tính người ủng hộ và liên hệ riêng của ban tổ chức theo Nghị định 13/2023/NĐ-CP.",
  },
  {
    id: "organizer-corporate-match",
    question: "Làm thế nào để chiến dịch của tôi được kết nối tài trợ đối ứng 1:1 từ doanh nghiệp?",
    answer:
      "Các chiến dịch có mục tiêu cụ thể, tài khoản ngân hàng đã xác minh và cam kết cập nhật sao kê minh bạch đều có thể đăng ký tham gia chương trình đối ứng CSR trên Give.vn. Đội ngũ Give.vn sẽ giới thiệu hồ sơ phù hợp tới các doanh nghiệp tài trợ để nhân đôi nguồn lực cho người thụ hưởng.",
  },
  {
    id: "organizer-ai-preflight",
    question: "Trợ lý AI tạo chiến dịch & Kiểm tra Nghị định 93 + DOSafe hoạt động như thế nào?",
    answer:
      "Ngay trên /tao-chien-dich và bảng điều khiển /me/campaigns, Give.vn tích hợp sẵn thang điểm sẵn sàng Nghị định 93/2021 (0–100) chạy hoàn toàn cục bộ trên trình duyệt — không gọi mạng khi bạn đang soạn thảo. Khi cần, bạn có thể chủ động bật Trợ lý AI DOS Claw và kiểm tra chéo DOSafe (47 ngân hàng NAPAS) để rà soát tiêu đề, câu chuyện, dự toán, mốc giải ngân và dấu hiệu rủi ro trước khi gửi duyệt.",
  },
  {
    id: "organizer-ai-control-privacy",
    question: "Trợ lý AI có tự ghi đè nội dung chiến dịch hoặc làm lộ thông tin cá nhân không?",
    answer:
      "Không bao giờ. Ban tổ chức giữ 100% quyền chủ động: mọi gợi ý viết bài, mốc giải ngân, bản tin cập nhật chiến dịch và báo cáo tổng kết tác động chỉ áp dụng khi bạn bấm chọn 1 chạm, luôn có nút Hoàn tác và tuyệt đối không tự ghi đè hay tự động đăng văn bản gốc. Tại /me/campaigns/[id] (#updates) và /me/campaigns/[id]#impact-report, cả chủ chiến dịch lẫn đồng tổ chức biên tập viên đều có bộ quét PII theo Nghị định 13/2023 và nút tự động che ẩn 1 chạm chạy 100% cục bộ trên trình duyệt (không gọi mạng khi gõ hoặc che ẩn, bảo vệ SĐT, CCCD, số tài khoản, email và mã bệnh nhân trong khi giữ nguyên các con số tiền VNĐ, ngày tháng và @give.vn). Khi bạn chủ động bấm tùy chọn Trợ lý biên tập AI (POST /api/campaigns/update-ai-check) hoặc Trợ lý AI báo cáo tổng kết (POST /api/campaigns/impact-report-ai-check), hệ thống tự động che ẩn SĐT, CCCD, email và số tài khoản theo Nghị định 13/2023 trước khi gọi DOS Claw / AI Gateway, chỉ đọc nội dung và các mốc/số liệu tổng hợp của chiến dịch, không lưu trữ bản nháp và không ghi nhật ký PII; đồng thời đồng tổ chức biên tập viên luôn bị tách biệt hoàn toàn với SĐT và tài khoản ngân hàng của chủ chiến dịch.",
  },
  {
    id: "organizer-disbursement-evidence-redaction",
    question: "Give.vn có hỗ trợ đối chiếu hóa đơn giải ngân và che CCCD/SĐT trước khi công khai chứng từ không?",
    answer:
      "Có. Trong mục quản lý giải ngân của chiến dịch (/me/campaigns/[id]/disbursements), Give.vn tích hợp công cụ che dữ liệu cá nhân chạy 100% cục bộ trên trình duyệt bằng Canvas 2D giúp bạn bôi đen hoặc làm mờ CCCD/CMND, SĐT, địa chỉ nhà riêng, số tài khoản cá nhân và mã QR trước khi tải lên — đồng thời tự động xóa siêu dữ liệu EXIF/GPS khi lưu WebP. Bạn cũng có thể chủ động bật tùy chọn AI đọc hóa đơn để đối chiếu số tiền bằng số nguyên chính xác (BigInt) và cảnh báo vùng cần che theo Nghị định 13/2023: ảnh chỉ đọc tạm trên bộ nhớ RAM (không lưu ảnh gốc, không ghi nhật ký PII), mọi gợi ý chỉ áp dụng khi bạn bấm chọn kèm nút Hoàn tác và tuyệt đối không tự ghi đè. Để bảo vệ dữ liệu tài chính, thao tác quản lý giải ngân và chứng từ chỉ mở cho chủ chiến dịch (đồng tổ chức biên tập viên hoàn toàn tách biệt).",
  },
] as const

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
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  )
}
