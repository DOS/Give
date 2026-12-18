import "server-only"

import { randomUUID } from "node:crypto"

import type { ChatMode, ChatStreamEvent, OrganizerChatScope } from "@/lib/dosclaw-chat/types"
import { formatVietnameseBankList, type PublicTingeeRealtimeSummary } from "@/lib/tingee-public-copy"
import { redactPiiForLlm } from "@/server/ai-screening/ai-auditor"
import { getPublicTingeeRealtimeSummary } from "@/server/channels/tingee/public-copy"

export interface SanitizedCampaignContext {
  campaignId: string
  title: string
  type: string
  status: string
  goalAmountVnd?: number | null
  milestoneCount?: number
  organizerKind?: string | null
  organizerVerificationStatus?: string | null
  openReportCount?: number
  reportReasons?: readonly string[]
}

export interface GuidedFallbackInput {
  mode: ChatMode
  text: string
  campaignContext?: SanitizedCampaignContext
  scope?: OrganizerChatScope
  prependNoticeVi?: string
  env?: Readonly<Record<string, string | undefined>>
  tingeeSummary?: PublicTingeeRealtimeSummary
}

export interface GuidedFallbackStreamOptions {
  signal?: AbortSignal
  runId?: string
  chunkSize?: number
  onEvent: (event: ChatStreamEvent) => void | Promise<void>
}

const DEFAULT_CHUNK_SIZE = 120

function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/g, "d")
}

function formatVnd(amount: number | null | undefined): string | null {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) return null
  return `${Math.round(amount).toLocaleString("vi-VN")} đ`
}

function buildSanitizedCampaignHeader(
  mode: ChatMode,
  ctx: SanitizedCampaignContext | undefined,
  scope: OrganizerChatScope | undefined
): string | null {
  if (!ctx || mode === "public") return null
  const safeTitle = redactPiiForLlm(ctx.title).slice(0, 140)
  const parts = [`Chiến dịch đang xem: **${safeTitle}**`, `Trạng thái: \`${ctx.status}\``, `Loại: \`${ctx.type}\``]
  const goalStr = formatVnd(ctx.goalAmountVnd)
  if (goalStr) parts.push(`Mục tiêu: ${goalStr}`)
  if (typeof ctx.milestoneCount === "number") parts.push(`Số mốc giải ngân: ${ctx.milestoneCount}`)
  if (mode === "organizer" && scope === "content_only") {
    parts.push("Phạm vi hỗ trợ: biên tập nội dung (ẩn thông tin tài khoản/liên hệ của chủ chiến dịch)")
  }
  if (mode === "admin" && typeof ctx.openReportCount === "number") {
    parts.push(`Báo cáo đang mở: ${ctx.openReportCount}`)
    if (ctx.reportReasons && ctx.reportReasons.length > 0) {
      parts.push(`Nhóm lý do: ${ctx.reportReasons.slice(0, 5).join(", ")}`)
    }
  }
  return `> ${parts.join(" · ")}`
}

function buildRealtimeBankReconciliationGuidance(realtime: PublicTingeeRealtimeSummary): string {
  const notableStatementBanks = formatVietnameseBankList(realtime.statementOnlyNotableBankNames)
  const excludedWallets = formatVietnameseBankList(realtime.excludedWalletNames)

  if (!realtime.isRealtimeEnabled) {
    return [
      "### Đối soát sao kê công khai cho toàn bộ 47 ngân hàng NAPAS",
      "",
      "Give hiện vận hành đối soát công khai qua sao kê ngân hàng trên nguyên tắc **không giữ tiền** và **0% phí nền tảng**:",
      "",
      "1. **Toàn bộ 47 ngân hàng NAPAS (CSV/Excel):** Mọi chiến dịch nhận tiền trực tiếp qua VietQR vào tài khoản ngân hàng riêng đã xác minh và cập nhật sổ cái bằng tải lên sao kê CSV/Excel (`.xlsx`), hỗ trợ sẵn 9 mẫu chuẩn chuyên biệt cùng tự động nhận diện cấu trúc cột.",
      "2. **Tự kiểm tra sao kê cục bộ trên trình duyệt:** Bất kỳ ai cũng có thể tự kiểm tra sao kê PDF gốc kỹ thuật số, CSV, TSV hoặc Excel (`.xlsx`) 100% cục bộ trên trình duyệt (0 tải lên máy chủ theo Nghị định 13/2023) tại `/kiem-tra-sao-ke`.",
      `3. **Lưu ý về ví điện tử & kết nối tự động:** ${excludedWallets ? `**Ví điện tử ${excludedWallets}** không được hỗ trợ để đảm bảo nguyên tắc không giữ tiền trung gian; ` : ""}kết nối đối soát tự động qua Tingee hiện chưa bật trên môi trường này.`,
      "",
      "Xem cơ chế đối soát công khai tại `/minh-bach` hoặc thử đọc sao kê cục bộ tại `/kiem-tra-sao-ke`.",
    ].join("\n")
  }

  const layer1Bullets: string[] = []
  if (realtime.totalCount === 1) {
    if (realtime.hasRealAccount) {
      layer1Bullets.push(
        `   - **Liên kết tài khoản thực:** ${realtime.realAccountLabels.join(", ")} — giữ nguyên 100% nguyên tắc Give không giữ tiền và 0% phí nền tảng.`
      )
    } else if (realtime.hasVa) {
      layer1Bullets.push(
        `   - **Tài khoản định danh VA chuyển thẳng về tài khoản chiến dịch:** ${realtime.vaLabels.join(", ")} — giữ nguyên 100% nguyên tắc Give không giữ tiền và 0% phí nền tảng.`
      )
    }
  } else {
    if (realtime.hasRealAccount) {
      layer1Bullets.push(
        `   - **${realtime.realAccountCount} ngân hàng liên kết tài khoản thực:** ${realtime.realAccountLabels.join(", ")}.`
      )
    }
    if (realtime.hasVa) {
      layer1Bullets.push(
        `   - **${realtime.vaCount} ngân hàng qua tài khoản định danh VA chuyển thẳng về tài khoản chiến dịch:** ${realtime.vaLabels.join(", ")} — giữ nguyên 100% nguyên tắc Give không giữ tiền và 0% phí nền tảng.`
      )
    }
  }

  const exclusionParts: string[] = []
  if (realtime.personalOnlyNote !== "") {
    exclusionParts.push(realtime.personalOnlyNote)
  }
  if (excludedWallets !== "") {
    exclusionParts.push(
      `**Ví điện tử ${excludedWallets}** không được hỗ trợ để đảm bảo nguyên tắc không giữ tiền trung gian.`
    )
  }

  return [
    `### Đối soát tự động dưới 60 giây (${realtime.scopeShort}) & Sao kê 47 ngân hàng NAPAS`,
    "",
    "Give đang vận hành **2 lớp đối soát** song song trên nguyên tắc **không giữ tiền** và **0% phí nền tảng**:",
    "",
    `1. **Lớp 1 — Đối soát tự động dưới 60 giây cho ${realtime.scopePhrase} (kết nối Tingee):**`,
    ...layer1Bullets,
    "2. **Lớp 2 — Đối soát sao kê CSV/Excel cho toàn bộ 47 ngân hàng NAPAS (kiêm đối soát chéo chống trùng):**",
    `   - ${notableStatementBanks ? `**${notableStatementBanks}** và các ngân hàng NAPAS còn lại` : "Các ngân hàng NAPAS còn lại"} vẫn nhận tiền trực tiếp qua VietQR và cập nhật sổ cái bằng tải lên sao kê CSV/Excel (.xlsx).`,
    "   - Với tài khoản đã bật đối soát tự động, chủ chiến dịch vẫn có thể tải sao kê CSV/Excel làm **lớp đối soát chéo chống trùng**; bất kỳ ai cũng có thể tự kiểm tra sao kê PDF/CSV/Excel 100% cục bộ trên trình duyệt tại `/kiem-tra-sao-ke`.",
    ...(exclusionParts.length > 0 ? [`3. **Lưu ý loại trừ:** ${exclusionParts.join(" ")}`] : []),
    "",
    "Xem cơ chế đối soát công khai tại `/minh-bach` hoặc thử đọc sao kê cục bộ tại `/kiem-tra-sao-ke`.",
  ].join("\n")
}

function buildStatementCheckerGuidance(realtime: PublicTingeeRealtimeSummary): string {
  const layer2Detail = realtime.isRealtimeEnabled
    ? `với chiến dịch đã bật đối soát tự động dưới 60 giây cho ${realtime.scopePhrase} (\`/minh-bach\`), tải lên sao kê CSV/Excel đóng vai trò lớp đối soát chéo chống trùng.`
    : "tải lên sao kê CSV/Excel giúp khớp từng giao dịch công khai trên `/minh-bach`."

  return [
    "### Kiểm tra & đối soát sao kê PDF / CSV / Excel cục bộ trên trình duyệt",
    "",
    "1. **Xử lý 100% cục bộ — 0 tải lên máy chủ (Nghị định 13/2023):** Truy cập `/kiem-tra-sao-ke` để kéo thả tệp sao kê **PDF gốc kỹ thuật số** (tải từ ứng dụng/Internet Banking), **CSV, TSV hoặc Excel (.xlsx)**. Toàn bộ việc đọc PDF, che ẩn số điện thoại/CCCD/số tài khoản đối ứng, khớp mã ủng hộ GV và kiểm tra chuỗi số dư liên tục chính xác đến từng đồng VNĐ diễn ra ngay trên trình duyệt, tuyệt đối không tải lên máy chủ.",
    `2. **Tự động nhận diện 47 ngân hàng NAPAS${realtime.isRealtimeEnabled ? " & bổ trợ lớp đối soát tự động" : ""}:** Hỗ trợ sẵn 9 mẫu chuẩn chuyên biệt (MB Bank, Vietcombank, BIDV, ACB, Techcombank, VPBank, TPBank, VietinBank, Sacombank) cùng suy luận cấu trúc cột bằng toán học cho các ngân hàng NAPAS khác; ${layer2Detail}`,
    "3. **PDF bản scan hoặc ảnh chụp màn hình:** Nếu bạn chỉ có tệp PDF bản scan (quét từ giấy, không có lớp văn bản) hoặc ảnh chụp bài kêu gọi/biên nhận chuyển khoản, hãy chụp ảnh trang sao kê (JPEG/PNG/WebP) rồi dùng công cụ `/kiem-tra-ai` để nhận diện ảnh bằng AI và đối chiếu cảnh báo DOSafe (ảnh chỉ được xử lý tạm thời trong bộ nhớ xử lý của máy chủ rồi xóa ngay sau khi trả kết quả, không lưu trữ).",
    "4. **Lưu ý tệp PDF đặt mật khẩu:** Nếu ngân hàng đặt mật khẩu cho tệp PDF, hãy mở khóa/lưu bản PDF không mật khẩu trên thiết bị cá nhân hoặc xuất định dạng Excel (`.xlsx`) / CSV từ ngân hàng trước khi đối soát.",
    "",
    "Mở công cụ đối soát cục bộ tại `/kiem-tra-sao-ke` hoặc quét ảnh tại `/kiem-tra-ai`.",
  ].join("\n")
}

function buildDecree93ReportGuidance(): string {
  return [
    "### In / Xuất Báo cáo minh bạch Nghị định 93 khổ A4/PDF & Mã QR đối chiếu",
    "",
    "1. **Trang báo cáo chuẩn khổ A4 của từng chiến dịch:** Mở trực tiếp **trang báo cáo minh bạch công khai** trên bất kỳ chiến dịch nào tại `/chien-dich` (hoặc xem trước bản mẫu tại `/trai-nghiem`) để xem Báo cáo công khai thu chi theo Nghị định 93/2021/NĐ-CP.",
    "2. **In giấy & xuất PDF 100% cục bộ trên trình duyệt:** Bấm in hoặc lưu PDF khổ A4 bằng chức năng in tích hợp ngay trên trình duyệt — máy chủ Give.vn không tạo và không lưu tệp PDF báo cáo. Bạn cũng có thể tải tệp JSON tóm tắt không chứa dữ liệu cá nhân được tạo trực tiếp trên trình duyệt.",
    "3. **Mã QR vector đối chiếu trực tiếp:** Mỗi bản in đều gắn mã QR vector trỏ trực tiếp về **sổ cái sao kê công khai** và **trang báo cáo minh bạch** của chiến dịch để nhà hảo tâm, doanh nghiệp tài trợ và cơ quan quản lý quét đối chiếu số liệu trực tuyến bất kỳ lúc nào (chỉ chứa liên kết đối chiếu công khai trên Give.vn, tuyệt đối không phải mã QR chuyển khoản / VietQR thanh toán).",
    "4. **Đối soát VNĐ chính xác đến từng đồng & loại bỏ dữ liệu cá nhân theo Nghị định 13/2023:** Tổng hợp số liệu chính xác đến từng đồng VNĐ (tổng thực nhận, tổng đã giải ngân, tổng hoàn trả, số dư còn lại; tỷ lệ giải trình khoản chi tối đa 99% nếu vẫn còn giao dịch chi chưa giải trình) và tuyệt đối loại bỏ số tài khoản ngân hàng thô, danh tính cá nhân người ủng hộ cùng thông tin liên hệ riêng của ban tổ chức.",
    "",
    "Xem thêm hướng dẫn thực hành tại `/nghi-dinh-93`, kiểm chứng toàn vẹn hồ sơ SHA-256 cục bộ tại `/minh-bach#kiem-chung-ho-so`, cam kết bảo vệ dữ liệu tại `/bao-mat`, hoặc xem thử bản mẫu tại `/trai-nghiem`.",
  ].join("\n")
}

function buildDecree93Guidance(): string {
  return [
    "### Hướng dẫn tuân thủ Nghị định 93/2021/NĐ-CP",
    "",
    "1. **Tài khoản tiếp nhận chuyên biệt (Điều 17):** Mở tài khoản ngân hàng riêng cho từng đợt vận động thiện nguyện, không dùng chung với tài khoản chi tiêu cá nhân và không nhận chuyển khoản ngoài tài khoản đã công bố.",
    "2. **Phạm vi mốc tiếp nhận tối đa 90 ngày (Khoản 2 Điều 8 & Khoản 2 Điều 17):** Theo **Khoản 2 Điều 8 Nghị định 93/2021/NĐ-CP**, giới hạn thời gian tiếp nhận không quá **90 ngày** kể từ ngày phát động áp dụng đối với tổ chức vận động khắc phục **thiên tai, dịch bệnh, sự cố** (trừ trường hợp thực hiện theo cam kết với tổ chức, cá nhân đóng góp). Với cá nhân vận động thiên tai, dịch bệnh, sự cố, mốc tối đa 90 ngày được hướng dẫn tại Mẫu thông báo phụ lục và phải thông báo ngân hàng dừng nhận khi hết hạn cam kết theo **Khoản 2 Điều 17**. Các đợt hỗ trợ **bệnh nhân mắc bệnh hiểm nghèo (Điều 22–24)** và các mục đích thiện nguyện ngoài phạm vi Nghị định 93 không chịu trần 90 ngày này, nhưng vẫn phải dừng nhận đúng thời hạn đã công bố.",
    "3. **Giải ngân & phối hợp địa phương (Điều 18–20):** Giải ngân đúng đối tượng thụ hưởng, phối hợp với UBND hoặc tổ chức tiếp nhận tại địa phương khi cần xác nhận, và lưu đầy đủ hóa đơn, biên bản bàn giao.",
    "4. **Công khai sao kê minh bạch:** Đăng tải sao kê đầu vào/đầu ra và chứng từ giải ngân để nhà hảo tâm đối chiếu trực tiếp.",
    "5. **Trợ lý AI & Kiểm tra Nghị định 93 + DOSafe tích hợp sẵn:** Khi soạn chiến dịch tại `/tao-chien-dich` hoặc chỉnh sửa trong trang quản lý chiến dịch của ban tổ chức, Give chấm điểm sẵn sàng Nghị định 93 (0–100) cục bộ theo thời gian thực ngay khi gõ và hỗ trợ gợi ý 1 chạm có nút Hoàn tác (không tự ghi đè, tự che ẩn dữ liệu cá nhân theo Nghị định 13).",
    "",
    "Xem chi tiết hướng dẫn thực hành tại `/nghi-dinh-93`, hoặc bắt đầu ngay tại `/tao-chien-dich`.",
  ].join("\n")
}

function buildBudgetMilestonesGuidance(): string {
  return [
    "### Lập dự toán & chia mốc giải ngân minh bạch",
    "",
    "1. **Tách rõ từng hạng mục chi:** Liệt kê số lượng, đơn giá ước tính và nguồn tham chiếu giá cho từng khoản chi chính.",
    "2. **Chia 2–5 mốc giải ngân có điều kiện:** Gắn mỗi mốc với đầu ra kiểm chứng được (ví dụ: ký hợp đồng/nhập vật tư, nghiệm thu giai đoạn, bàn giao hoàn thiện).",
    "3. **Dự phòng hợp lý & quy tắc xử lý phần dư:** Ghi rõ cách xử lý nếu vượt mục tiêu hoặc còn kinh phí dư sau khi hoàn tất.",
    "4. **Gắn chứng từ cho từng mốc:** Chuẩn bị trước danh mục hóa đơn đỏ/biên nhận, ảnh nghiệm thu có thời gian và xác nhận của đơn vị thụ hưởng.",
    "",
    "Bạn có thể dùng công cụ lập và rà soát bảng dự toán tại: `/du-toan`.",
  ].join("\n")
}

function buildCsrZeroCustodyGuidance(realtime: PublicTingeeRealtimeSummary): string {
  const reconciliationSentence = realtime.isRealtimeEnabled
    ? `kết hợp đối soát tự động dưới 60 giây cho ${realtime.scopePhrase} và đối soát sao kê 47 ngân hàng NAPAS minh bạch.`
    : "và được đối soát công khai qua sao kê cho toàn bộ 47 ngân hàng NAPAS."

  return [
    "### Mô hình nền tảng không giữ tiền quyên góp & Tài trợ đối ứng CSR 1:1",
    "",
    `1. **Give không giữ tiền quyên góp:** Toàn bộ khoản đóng góp đi trực tiếp từ nhà hảo tâm tới tài khoản chuyên biệt đã xác minh của chiến dịch thông qua mã VietQR, ${reconciliationSentence}`,
    "2. **Cơ chế đối ứng CSR 1:1:** Doanh nghiệp cam kết ngân sách đối ứng theo tỷ lệ (ví dụ 1:1) với mỗi khoản đóng góp hợp lệ từ cộng đồng, sau đó chuyển khoản trực tiếp vào tài khoản chiến dịch và được đối soát công khai.",
    "3. **Hồ sơ đề xuất CSR:** Chiến dịch cần có mục tiêu đo lường được, dự toán rõ ràng, tiến độ giải ngân theo mốc và cam kết báo cáo tác động.",
    "",
    "Tìm hiểu thêm và tạo đề xuất tài trợ doanh nghiệp tại `/de-xuat-csr` và `/doanh-nghiep`.",
  ].join("\n")
}

function buildFraudDosafeGuidance(): string {
  return [
    "### Phòng chống gian lận, dấu hiệu cờ đỏ & kiểm tra DOSafe",
    "",
    "1. **Các dấu hiệu cờ đỏ thường gặp:**",
    "   - Yêu cầu chuyển tiền vào tài khoản cá nhân khác với tài khoản công bố trên trang chiến dịch.",
    "   - Thiếu thông tin cụ thể về đối tượng thụ hưởng, địa điểm, dự toán hoặc thời hạn giải ngân.",
    "   - Nội dung thúc giục chuyển tiền khẩn cấp nhưng không có giấy tờ y tế/xác nhận địa phương hoặc lịch sử sao kê.",
    "2. **Kiểm tra chéo tự động (DOSafe & DOS Claw):** Dùng công cụ rà soát số điện thoại, số tài khoản (47 ngân hàng NAPAS) và nội dung chiến dịch trước khi đóng góp hoặc trước khi gửi duyệt.",
    "3. **Quét ảnh chụp bài kêu gọi & biên nhận chuyển khoản:** Bạn cũng có thể dán hoặc thả trực tiếp ảnh chụp màn hình bài kêu gọi Facebook/Zalo hoặc biên nhận chuyển khoản tại `/kiem-tra-ai` — ảnh chỉ được xử lý tạm thời trong bộ nhớ xử lý của máy chủ rồi xóa ngay (không lưu trữ theo Nghị định 13/2023, không qua cổng chuyển tiếp AI bên thứ ba) và tự động trích xuất số điện thoại, số tài khoản để đối chiếu cảnh báo DOSafe.",
    "4. **Theo dõi minh bạch trực tiếp:** Luôn đối chiếu sao kê và chứng từ giải ngân công khai trên Give thay vì tin ảnh chụp màn hình rời rạc.",
    "",
    "Kiểm tra nhanh tại `/kiem-tra-ai` và xem chuẩn minh bạch tại `/minh-bach`.",
  ].join("\n")
}

function buildCampaignUpdateCoachGuidance(): string {
  return [
    "### Soạn bản tin cập nhật chiến dịch, Bảo vệ dữ liệu cá nhân Nghị định 13 & Trợ lý biên tập AI",
    "",
    "1. **Mở cho cả chủ chiến dịch và đồng tổ chức biên tập viên:** Cả **chủ chiến dịch** lẫn **đồng tổ chức biên tập viên đã chấp nhận lời mời** đều có thể soạn và đăng bản tin cập nhật tiến độ cho người ủng hộ ngay tại **mục bản tin cập nhật trong trang quản lý chiến dịch**.",
    "2. **Quét dữ liệu cá nhân & tự động che ẩn 1 chạm 100% cục bộ trên trình duyệt (Nghị định 13/2023):** Ngay khi đang soạn bản nháp, Give quét và hỗ trợ nút tự động che ẩn 1 chạm số điện thoại, CCCD/CMND, số tài khoản ngân hàng, email và mã bệnh nhân **100% cục bộ trên trình duyệt** (0 cuộc gọi mạng khi gõ hoặc bấm che ẩn) **trước khi đăng vĩnh viễn**, đồng thời vẫn **giữ nguyên các con số tiền VNĐ** để bảo đảm minh bạch tài chính.",
    "3. **Tùy chọn Trợ lý biên tập AI 1 chạm:** Tính năng hoàn toàn tắt mặc định và chỉ chạy khi bạn chủ động bấm. Hệ thống lọc bỏ toàn bộ dữ liệu cá nhân trước khi gửi tới **trợ lý AI DOS Claw** (kèm bộ hướng dẫn cục bộ tất định dự phòng, không qua cổng chuyển tiếp AI bên thứ ba), chỉ đọc nội dung và các mốc của chiến dịch (tuyệt đối không đọc tài khoản ngân hàng hay số điện thoại cá nhân), không lưu trữ trong cơ sở dữ liệu/bộ nhớ tệp và không ghi nhật ký dữ liệu cá nhân — mọi gợi ý biên tập chỉ áp dụng khi bạn bấm chọn 1 chạm, có nút **Hoàn tác** và tuyệt đối không tự ghi đè.",
    "4. **Nhắc minh bạch Nghị định 93 với bản tin tài chính/giải ngân:** Với chiến dịch thiện nguyện, các bản tin cập nhật về thu chi, giải ngân hoặc tiến độ sử dụng quỹ nên được đăng ở chế độ **Công khai** để nhà hảo tâm và cộng đồng dễ dàng đối chiếu theo Nghị định 93/2021/NĐ-CP.",
    "",
    "Xem thêm cam kết bảo vệ dữ liệu tại `/bao-mat` và quy chuẩn công khai tại `/nghi-dinh-93`.",
  ].join("\n")
}

function buildClosingImpactReportCoachGuidance(): string {
  return [
    "### Soạn Báo cáo tổng kết tác động, Quyết toán cuối đợt & Bảo vệ dữ liệu cá nhân Nghị định 13",
    "",
    "1. **Mở cho cả chủ chiến dịch và đồng tổ chức biên tập viên:** Cả **chủ chiến dịch** lẫn **đồng tổ chức biên tập viên đã chấp nhận lời mời** đều có thể soạn **báo cáo tổng kết tác động** cuối chiến dịch và **tóm tắt tri ân** chia sẻ công khai ngay tại **mục báo cáo tổng kết tác động trong trang quản lý chiến dịch** — đồng tổ chức biên tập viên luôn bị tách biệt hoàn toàn với tài khoản ngân hàng và số điện thoại cá nhân của chủ chiến dịch.",
    "2. **Đối soát số dư quyết toán chính xác đến từng đồng & gắn kết hồ sơ A4/PDF:** Báo cáo tổng kết đối soát số dư quyết toán chính xác đến từng đồng VNĐ (tổng thực nhận, tổng đã giải ngân, hoàn trả và số dư còn lại) theo Điều 19 & Điều 20 Nghị định 93/2021/NĐ-CP, đồng thời liên kết trực tiếp tới trang Báo cáo minh bạch chuẩn khổ A4/PDF có mã QR đối chiếu của chiến dịch.",
    "3. **Quét dữ liệu cá nhân & tự động che ẩn 1 chạm 100% cục bộ trên trình duyệt (Nghị định 13/2023):** Ngay khi đang soạn bản nháp, Give quét và hỗ trợ nút tự động che ẩn 1 chạm số điện thoại, CCCD/CMND, số tài khoản ngân hàng, email và mã bệnh nhân **100% cục bộ trên trình duyệt** (**0 cuộc gọi mạng** khi gõ hoặc bấm che ẩn), đồng thời vẫn **giữ nguyên các con số tiền VNĐ, ngày tháng và liên kết `@give.vn`**.",
    "4. **Tùy chọn Trợ lý AI báo cáo tổng kết 1 chạm:** Tính năng hoàn toàn tắt mặc định và chỉ chạy khi bạn chủ động bấm. Hệ thống lọc bỏ toàn bộ dữ liệu cá nhân trước khi gửi tới **trợ lý AI DOS Claw** (kèm bộ hướng dẫn cục bộ tất định dự phòng, không đi qua cổng chuyển tiếp AI bên thứ ba), không lưu trữ bản nháp trong cơ sở dữ liệu/bộ nhớ tệp và không ghi nhật ký dữ liệu cá nhân — mọi gợi ý biên tập và tóm tắt tri ân chỉ áp dụng khi bạn bấm chọn 1 chạm, luôn có nút **Hoàn tác** và **tuyệt đối không tự ghi đè hay tự động đăng công khai**.",
    "",
    "Xem thêm cam kết bảo vệ dữ liệu tại `/bao-mat`, quy chuẩn quyết toán tại `/nghi-dinh-93` và xem mẫu báo cáo A4/PDF tại `/trai-nghiem`.",
  ].join("\n")
}

function buildDisbursementEvidenceRedactionGuidance(mode: ChatMode, scope?: OrganizerChatScope): string {
  if (mode === "organizer" && scope === "content_only") {
    return [
      "### Che dữ liệu cá nhân (Nghị định 13) & Đối chiếu hóa đơn giải ngân",
      "",
      "1. **Che thông tin cá nhân 100% cục bộ ngay trên trình duyệt:** Trước khi công khai hóa đơn, ủy nhiệm chi hay biên bản bàn giao, chủ chiến dịch có thể bôi đen hoặc làm mờ CCCD/CMND, số điện thoại, địa chỉ nhà riêng, số tài khoản cá nhân và mã QR trực tiếp ngay trên trình duyệt; đồng thời hệ thống tự động xóa toàn bộ thông tin vị trí chụp và thiết bị ẩn trong tệp ảnh khi lưu sang định dạng WebP.",
      "2. **Tùy chọn AI đọc hóa đơn & đối chiếu số tiền không lưu trữ trên máy chủ:** Tính năng hoàn toàn tắt mặc định, chỉ chạy khi chủ chiến dịch chủ động bấm. Ảnh chỉ được đọc tạm trong bộ nhớ xử lý tạm thời của máy chủ rồi xóa ngay sau khi trả kết quả (không lưu ảnh gốc chưa che, không ghi nhật ký dữ liệu cá nhân) để đối chiếu số tiền chính xác đến từng đồng VNĐ và cảnh báo vùng dữ liệu cá nhân cần che theo Nghị định 13/2023. Mọi gợi ý chỉ áp dụng khi chủ chiến dịch bấm chọn, luôn có nút **Hoàn tác** và tuyệt đối không tự ghi đè dữ liệu.",
      "3. **Lưu ý quyền biên tập viên:** Toàn bộ thao tác quản lý giải ngân, tải lên/che ảnh chứng từ và đối chiếu hóa đơn chỉ dành riêng cho **chủ chiến dịch**; vai trò đồng tổ chức biên tập viên bị tách biệt hoàn toàn khỏi tài khoản ngân hàng, dữ liệu tài chính và màn hình giải ngân.",
      "",
      "Xem chi tiết cam kết bảo mật tại `/bao-mat` và quy chuẩn công khai Điều 19 tại `/nghi-dinh-93`.",
    ].join("\n")
  }

  if (mode === "organizer") {
    return [
      "### Che dữ liệu cá nhân (Nghị định 13) & Đối chiếu hóa đơn giải ngân",
      "",
      "1. **Che thông tin cá nhân 100% cục bộ ngay trên trình duyệt:** Trước khi công khai hóa đơn, ủy nhiệm chi hay biên bản bàn giao tại **màn hình quản lý chứng từ giải ngân trong trang quản lý chiến dịch**, chủ chiến dịch có thể bôi đen hoặc làm mờ CCCD/CMND, số điện thoại, địa chỉ nhà riêng, số tài khoản cá nhân và mã QR trực tiếp ngay trên trình duyệt; đồng thời hệ thống tự động xóa toàn bộ thông tin vị trí chụp và thiết bị ẩn trong tệp ảnh khi lưu sang định dạng WebP.",
      "2. **Tùy chọn AI đọc hóa đơn & đối chiếu số tiền không lưu trữ trên máy chủ:** Tính năng hoàn toàn tắt mặc định, chỉ chạy khi chủ chiến dịch chủ động bấm. Ảnh chỉ được đọc tạm trong bộ nhớ xử lý tạm thời của máy chủ rồi xóa ngay sau khi trả kết quả (không lưu ảnh gốc chưa che, không ghi nhật ký dữ liệu cá nhân) để đối chiếu số tiền chính xác đến từng đồng VNĐ và cảnh báo vùng dữ liệu cá nhân cần che theo Nghị định 13/2023. Mọi gợi ý chỉ áp dụng khi bạn bấm chọn, luôn có nút **Hoàn tác** và tuyệt đối không tự ghi đè dữ liệu.",
      "3. **Ranh giới quyền truy cập chỉ dành cho chủ chiến dịch:** Màn hình quản lý chứng từ giải ngân của chiến dịch và mọi thao tác đối chiếu/tải chứng từ chỉ dành riêng cho **chủ chiến dịch**; đồng tổ chức biên tập viên hoàn toàn không truy cập được tài khoản ngân hàng hay chứng từ tài chính.",
      "",
      "Xem chi tiết cam kết bảo mật tại `/bao-mat` và quy chuẩn công khai Điều 19 tại `/nghi-dinh-93`.",
    ].join("\n")
  }

  return [
    "### Che dữ liệu cá nhân (Nghị định 13) & Đối chiếu hóa đơn giải ngân",
    "",
    "1. **Che thông tin cá nhân 100% cục bộ ngay trên trình duyệt:** Trước khi công khai hóa đơn, ủy nhiệm chi hay biên bản bàn giao, chủ chiến dịch có thể bôi đen hoặc làm mờ CCCD/CMND, số điện thoại, địa chỉ nhà riêng, số tài khoản cá nhân và mã QR trực tiếp ngay trên trình duyệt; đồng thời hệ thống tự động xóa toàn bộ thông tin vị trí chụp và thiết bị ẩn trong tệp ảnh khi lưu sang định dạng WebP.",
    "2. **Tùy chọn AI đọc hóa đơn & đối chiếu số tiền không lưu trữ trên máy chủ:** Tính năng hoàn toàn tắt mặc định, chỉ chạy khi chủ chiến dịch chủ động bấm. Ảnh chỉ được đọc tạm trong bộ nhớ xử lý tạm thời của máy chủ rồi xóa ngay sau khi trả kết quả (không lưu ảnh gốc chưa che, không ghi nhật ký dữ liệu cá nhân) để đối chiếu số tiền chính xác đến từng đồng VNĐ và cảnh báo vùng dữ liệu cá nhân cần che theo Nghị định 13/2023. Mọi gợi ý chỉ áp dụng khi chủ chiến dịch bấm chọn, luôn có nút **Hoàn tác** và tuyệt đối không tự ghi đè dữ liệu.",
    "3. **Ranh giới quyền truy cập chỉ dành cho chủ chiến dịch:** Thao tác quản lý giải ngân, tải chứng từ và đối chiếu hóa đơn chỉ dành riêng cho **chủ chiến dịch**; đồng tổ chức biên tập viên hoàn toàn không truy cập được tài khoản ngân hàng hay chứng từ tài chính.",
    "",
    "Xem chi tiết cam kết bảo mật tại `/bao-mat` và quy chuẩn công khai Điều 19 tại `/nghi-dinh-93`.",
  ].join("\n")
}

function buildOrganizerGuidance(scope: OrganizerChatScope | undefined, includeDisbursementsRoute = false): string {
  const scopeNote =
    scope === "content_only"
      ? "\n- *Lưu ý quyền biên tập viên:* Bạn có thể tối ưu câu chuyện, tiêu đề, dự toán và kế hoạch truyền thông; các thông tin tài khoản nhận tiền và định danh pháp lý chỉ hiển thị với chủ chiến dịch."
      : ""

  const disbursementBullet =
    scope === "content_only"
      ? "3. **Chứng từ giải ngân & tuân thủ Nghị định 93:** Chuẩn bị kế hoạch công khai hóa đơn/chứng từ thanh toán và biên bản bàn giao có xác nhận theo `/nghi-dinh-93` (thao tác che ảnh chứng từ, đối chiếu khoản chi và sao kê tài khoản chuyên biệt chỉ dành cho chủ chiến dịch)."
      : includeDisbursementsRoute
        ? "3. **Chứng từ giải ngân, bảo vệ dữ liệu cá nhân Nghị định 13 & tuân thủ Nghị định 93:** Chuẩn bị hóa đơn/chứng từ thanh toán, biên bản bàn giao có xác nhận và sao kê tài khoản chuyên biệt theo `/nghi-dinh-93`; tại **màn hình quản lý chứng từ giải ngân trong trang quản lý chiến dịch**, chủ chiến dịch có thể che CCCD, số điện thoại, địa chỉ, số tài khoản và mã QR 100% cục bộ ngay trên trình duyệt (tự xóa thông tin vị trí chụp ẩn trong ảnh khi lưu WebP) và bật tùy chọn AI đọc hóa đơn đối chiếu số tiền chính xác đến từng đồng trong bộ nhớ xử lý tạm thời không lưu trữ (áp dụng chủ động, có Hoàn tác, không tự ghi đè) theo `/bao-mat`."
        : "3. **Chứng từ giải ngân, bảo vệ dữ liệu cá nhân Nghị định 13 & tuân thủ Nghị định 93:** Chuẩn bị hóa đơn/chứng từ thanh toán (hỗ trợ che CCCD, số điện thoại trực tiếp trên trình duyệt, tự xóa thông tin vị trí chụp ẩn trong ảnh khi lưu WebP và tùy chọn AI đối chiếu hóa đơn không lưu trữ theo `/bao-mat`), biên bản bàn giao có xác nhận và sao kê tài khoản chuyên biệt theo `/nghi-dinh-93`."

  return [
    "### Gợi ý cho Người tổ chức chiến dịch trên Give",
    "",
    "1. **Cấu trúc câu chuyện thuyết phục & minh bạch:** Nêu rõ hoàn cảnh/nhu cầu thực tế, đối tượng thụ hưởng cụ thể, cách sử dụng từng đồng quyên góp và mốc thời gian bàn giao.",
    "2. **Dự toán & mốc giải ngân:** Xây dựng bảng dự toán rõ hạng mục tại `/du-toan` và chia mốc giải ngân gắn với chứng từ kiểm chứng.",
    disbursementBullet,
    "4. **Trợ lý AI & Kiểm tra Nghị định 93 + DOSafe tích hợp sẵn:** Mở `/tao-chien-dich` hoặc trang chỉnh sửa chiến dịch của ban tổ chức để xem thang điểm sẵn sàng Nghị định 93 (0–100) chạy cục bộ khi đang gõ, bật tùy chọn gợi ý viết bài và mốc giải ngân áp dụng 1 chạm có nút Hoàn tác (không tự ghi đè, tự che ẩn dữ liệu cá nhân theo Nghị định 13) và kiểm tra chéo DOSafe (47 ngân hàng NAPAS) trước khi gửi duyệt; hoặc chuẩn bị đề xuất tài trợ tại `/de-xuat-csr`." +
      scopeNote,
  ].join("\n")
}

function buildAdminChecklistGuidance(): string {
  return [
    "### Danh sách kiểm tra thẩm định cho Điều phối viên / Thẩm định viên",
    "",
    "1. **Định danh & tài khoản chuyên biệt:** Xác minh hồ sơ người tổ chức, đối chiếu chủ tài khoản nhận tiền trùng khớp pháp lý và tuân thủ Điều 17 Nghị định 93 (`/nghi-dinh-93`).",
    "2. **Tính hợp lý của dự toán & mốc giải ngân:** Kiểm tra đơn giá, mốc giải ngân và kế hoạch chứng từ (tham chiếu `/du-toan`).",
    "3. **Rà soát cờ đỏ, phạm vi thời hạn 90 ngày & DOSafe:** Kiểm tra tín hiệu rủi ro nội dung, kênh nhận tiền ngoài nền tảng, cảnh báo từ `/kiem-tra-ai` và thời hạn tiếp nhận đúng quy định (trần tối đa 90 ngày đối với tổ chức vận động thiên tai, dịch bệnh, sự cố theo Khoản 2 Điều 8 Nghị định 93/2021/NĐ-CP trừ khi thực hiện theo cam kết với bên đóng góp; cá nhân dừng nhận đúng hạn theo Khoản 2 Điều 17; các đợt hỗ trợ bệnh nhân mắc bệnh hiểm nghèo theo Điều 22–24 và mục đích thiện nguyện ngoài Nghị định 93 không chịu trần 90 ngày này).",
    "4. **Xử lý báo cáo bảo mật danh tính:** Khi xem báo cáo người dùng, chỉ dựa trên nhóm lý do và bằng chứng khách quan; tuyệt đối bảo vệ ẩn danh người báo cáo và không suy đoán định danh.",
    "5. **Quy tắc minh bạch:** Mọi quyết định yêu cầu bổ sung hoặc tạm dừng cần nêu rõ hạng mục thiếu và đường dẫn tham chiếu (`/minh-bach`).",
  ].join("\n")
}

function buildDefaultModeGuidance(
  mode: ChatMode,
  scope: OrganizerChatScope | undefined,
  realtime: PublicTingeeRealtimeSummary
): string {
  if (mode === "admin") {
    return buildAdminChecklistGuidance()
  }
  if (mode === "organizer") {
    return buildOrganizerGuidance(scope, true)
  }
  const reconciliationBullet = realtime.isRealtimeEnabled
    ? `- **Đối soát tự động dưới 60 giây (${realtime.scopeShort}) & sao kê 47 ngân hàng NAPAS** (${realtime.breakdownSummary}, 0% phí nền tảng): \`/minh-bach\``
    : "- **Đối soát sao kê công khai 47 ngân hàng NAPAS** (0% phí nền tảng, không giữ tiền): `/minh-bach`"

  return [
    "### Trợ lý hướng dẫn Give",
    "",
    "Give là nền tảng gây quỹ minh bạch theo **mô hình nền tảng không giữ tiền quyên góp** — tiền ủng hộ đi thẳng vào tài khoản chuyên biệt đã xác minh của chiến dịch.",
    "",
    "Bạn có thể hỏi mình về:",
    "- **Trợ lý AI & Kiểm tra Nghị định 93 + DOSafe cho Người tổ chức** (chấm điểm sẵn sàng 0–100 cục bộ, gợi ý 1 chạm có nút Hoàn tác, không tự ghi đè, che ẩn dữ liệu cá nhân theo Nghị định 13): `/tao-chien-dich` và trang quản lý chiến dịch",
    reconciliationBullet,
    "- **Kiểm tra & đối soát sao kê PDF / CSV / Excel cục bộ** (47 ngân hàng NAPAS, 0 tải lên máy chủ theo Nghị định 13): `/kiem-tra-sao-ke`",
    "- **Nghị định 93/2021/NĐ-CP** (tài khoản chuyên biệt Điều 17, phạm vi trần 90 ngày với thiên tai, dịch bệnh, sự cố theo Khoản 2 Điều 8, phân biệt hỗ trợ bệnh nhân bệnh hiểm nghèo Điều 22–24, giải ngân Điều 18–20): `/nghi-dinh-93`",
    "- **In / xuất Báo cáo minh bạch Nghị định 93 khổ A4/PDF & mã QR đối chiếu** (100% cục bộ ngay trên trình duyệt, không lưu PDF trên máy chủ, đối soát chính xác đến từng đồng VNĐ, loại bỏ dữ liệu cá nhân theo Nghị định 13): xem chiến dịch tại `/chien-dich` hoặc bản mẫu tại `/trai-nghiem`",
    "- **Lập dự toán & mốc giải ngân**: `/du-toan`",
    "- **Tài trợ đối ứng CSR 1:1 cho doanh nghiệp**: `/de-xuat-csr` và `/doanh-nghiep`",
    "- **Kiểm tra cờ đỏ, quét ảnh bài kêu gọi/biên nhận & đối chiếu DOSafe** (ảnh chỉ xử lý tạm thời không lưu trữ trên máy chủ), hoặc **kiểm chứng toàn vẹn hồ sơ Nghị định 93 (.zip + SHA-256) cục bộ**: `/kiem-tra-ai` và `/minh-bach#kiem-chung-ho-so`",
  ].join("\n")
}

/**
 * Generates deterministic, accurate Vietnamese guidance grounded in Give's
 * real compliance rules and routes. Never echoes raw user text or PII.
 */
export function buildGuidedVietnameseResponse(input: GuidedFallbackInput): string {
  const realtime = input.tingeeSummary ?? getPublicTingeeRealtimeSummary(input.env)
  const normalized = normalizeForMatch(input.text)
  const sections: string[] = []

  if (input.prependNoticeVi?.trim()) {
    sections.push(`*${input.prependNoticeVi.trim()}*`)
  }

  const campaignHeader = buildSanitizedCampaignHeader(input.mode, input.campaignContext, input.scope)
  if (campaignHeader) {
    sections.push(campaignHeader)
  }

  const matchesStatementChecker =
    /(sao ke pdf|kiem tra sao ke|doi soat sao ke|sao ke ngan hang|kiem toan sao ke|doc sao ke|(?:file|tep)\s+pdf\b.*(?:sao ke|ngan hang)|(?:sao ke|ngan hang).*\bpdf\b)/.test(
      normalized
    )
  const matchesRawRealtimeBanks =
    /(?:\btingee\b|doi soat\s+(?:tu dong|thoi gian thuc|real\s*-?\s*time|tuc thi)|(?:tu dong|cap nhat|ghi nhan|doi soat).*(?:duoi\s*60\s*giay|<\s*60\s*(?:s|giay)|60\s*giay|real\s*-?\s*time|thoi gian thuc)|\b15\s+ngan hang\b|tai khoan\s+(?:dinh danh|ao)\s*\bva\b|\btai khoan\s+va\b|\bngan hang\s+(?:nao|gi)\s+(?:ho tro|duoc ho tro|bat duoc|lien ket)\b|(?:ho tro|lien ket)\s+(?:nhung\s+)?ngan hang\s+nao|\b(?:pgbank|co-?opbank|shinhan\s*bank|bao\s*kim)\b|\b(?:techcombank|vietinbank|vietcombank|vpbank|mbbank|bidv|acb|tpbank|ocb|sacombank|agribank|vib|msb|hdbank)\b.*(?:doi soat|tu dong|60\s*giay|real\s*-?\s*time|thoi gian thuc|tai khoan\s+va|lien ket|ho tro|tingee))/.test(
      normalized
    )
  const matchesExplicitDecree93 =
    /(nghi dinh 93|nd 93|nd93|93\/2021|dieu 17|dieu 18|dieu 19|dieu 20|90 ngay|tai khoan chuyen biet|phap ly)/.test(
      normalized
    )
  const matchesBudget = /(du toan|moc giai ngan|ngan sach|ke hoach chi|chia moc|bang chi phi)/.test(normalized)
  const matchesCsr = /(csr|doi ung|1:1|doanh nghiep|khong giu tien|zero.?custody|tai tro)/.test(normalized)
  const matchesScamOrDonorTrustCheck =
    /(gian lan|lua dao|co do|dosafe|kiem tra ai|rui ro|canh bao|gia mao|quet anh|anh chup|bien nhan|chup man hinh|uy tin|co that khong|that hay gia|tin duoc khong|kiem tra\s+(?:hoa don|chung tu)\s+giai ngan|nguoi\s+(?:tao|keu goi)\s+chien dich.*(?:uy tin|giai trinh|minh bach|that|gia|tin|lua dao|gian lan)|kiem tra truoc khi (?:gui tien|chuyen tien|ung ho|dong gop))/.test(
      normalized
    )
  const matchesCampaignPreflight =
    /(?:(?<!nguoi\s+)(?:tao|viet|chuan bi)\s+chien dich|kiem tra truoc khi gui\s+(?:duyet(?!\s+sao ke)|chien dich|ho so)|kiem tra\s+(?:chien dich|ho so)\s+truoc khi gui)/.test(
      normalized
    )
  const matchesAdminAudit = /(tham dinh|duyet chien dich|bao cao|kiem duyet|checklist|danh sach kiem tra)/.test(
    normalized
  )
  const matchesViolationReport =
    /\b(?:bao cao\s+(?:vi pham|lua dao|gian lan|sai pham|chien dich\s+(?:lua dao|vi pham|gian lan|gia mao))|to cao|khieu nai)\b/.test(
      normalized
    )
  const matchesReceiptImageContext =
    /(?:anh\s+(?:hoa don|chung tu|bien nhan)|(?:hoa don|chung tu|bien nhan)\s+(?:giai ngan|khoan chi)|(?:che(?:\s+mo)?|an|lam mo|boi den)\s+(?:cccd|cmnd|sdt|so dien thoai|thong tin ca nhan|du lieu ca nhan|pii)\s+(?:tren|cua|o)\s+(?:anh\s+)?(?:hoa don|chung tu|bien nhan)|(?:che(?:\s+mo)?|an|lam mo|boi den)\s+(?:hoa don|chung tu|bien nhan)|xoa\s+(?:exif|gps)|canvas\s*2d)/.test(
      normalized
    )
  const matchesRawDecree93Report =
    /(?:(?:in|xuat|tai)\s+(?:(?:file|tep|ban)\s+)?(?:pdf(?:\s+(?:kho\s+)?a4)?|(?:kho\s+)?a4(?:\/pdf)?)\s+(?:(?:bao cao|ho so)\s+)?(?:(?:cong khai|minh bach|tong ket)\s+)?(?:nghi dinh 93|nd\s*93|93\/2021|thu chi|minh bach|cong khai)|(?:in|xuat|tai)\s+(?:bao cao|ho so)\s+(?:(?:cong khai|minh bach|tong ket)\s+)?(?:nghi dinh 93|nd\s*93|93\/2021|thu chi|(?:kho\s+)?a4(?:\/pdf)?|pdf)|bao cao\s+(?:(?:minh bach|cong khai|tong ket)\s+)?(?:nghi dinh 93|nd\s*93|93\/2021|thu chi|(?:kho\s+)?a4(?:\/pdf)?)|bao cao\s+minh bach\b|(?:tong ket|bao cao)\s+thu chi(?:\s+(?:nop|gui)\s+co quan)?|(?:ma\s+)?qr\s+(?:doi chieu|kiem chung|xac thuc)\s+(?:tren\s+)?bao cao|(?:quet|kiem tra)\s+(?:ma\s+)?qr\s+(?:tren\s+)?bao cao|\/bao-cao\b)/.test(
      normalized
    )
  const matchesRawCampaignUpdateCoach =
    !matchesReceiptImageContext &&
    /(?:(?:soan|viet|dang|chuan bi|kiem tra|ra soat|sua|chinh sua)\s+(?:bai|ban tin|tin|thong bao)\s+cap nhat\b|(?:soan|viet|dang|chuan bi|kiem tra|ra soat|sua|chinh sua)\s+cap nhat\s+(?:tien do|giai ngan|tai chinh|cho nguoi ung ho)\b|(?:soan|viet)\s+cap nhat\s+chien dich\b|(?:bai|ban tin)\s+cap nhat(?:\s+(?:chien dich|tien do|giai ngan|tai chinh|cho nguoi ung ho))?|cap nhat\s+(?:tien do|chien dich)\b.*(?:cho nguoi ung ho|cong khai|pii|lo thong tin|thong tin ca nhan|du lieu ca nhan|nghi dinh 13|nd\s*13|che(?:\s+mo|\s+an)?\s+(?:sdt|so dien thoai|cccd|cmnd|stk|thong tin|du lieu|pii)|an\s+(?:sdt|so dien thoai|cccd|cmnd|stk|thong tin|du lieu|pii)|tro ly\s+(?:bien tap|ai)|ai\s+bien tap|truoc khi dang)|(?:lo thong tin|thong tin ca nhan|du lieu ca nhan|pii|nghi dinh 13|nd\s*13|che(?:\s+mo|\s+an)?\s+(?:sdt|so dien thoai|cccd|cmnd|stk|thong tin|du lieu|pii)|an\s+(?:sdt|so dien thoai|cccd|cmnd|stk|thong tin|du lieu|pii)|tro ly\s+(?:bien tap|ai)|ai\s+bien tap).*(?:(?:bai|ban tin)\s+cap nhat|dang\s+cap nhat\s+(?:tien do|chien dich|giai ngan|tai chinh|cho nguoi ung ho)\b|cap nhat\s+(?:tien do|chien dich)|#updates)|#updates\b|update-ai-check\b)/.test(
      normalized
    )
  const matchesCampaignUpdateCoach =
    matchesRawCampaignUpdateCoach &&
    !matchesStatementChecker &&
    !matchesScamOrDonorTrustCheck &&
    !matchesCampaignPreflight &&
    !matchesViolationReport &&
    !matchesRawDecree93Report &&
    !(input.mode === "public" && /(tham dinh|duyet chien dich|kiem duyet)/.test(normalized))
  const matchesRawClosingImpactReportCoach =
    !matchesReceiptImageContext &&
    /(?:\bbao cao\s+tong ket\b|\btong ket\s+tac dong\b|\bbao cao\s+tac dong\s+(?:cuoi\s+chien dich|tong ket|chien dich)\b|\b(?:bao cao|tong ket)\s+(?:cuoi|ket thuc)\s+(?:chien dich|dot)\b|\b(?:soan|viet|dang|chuan bi|kiem tra|ra soat|lap)\s+(?:bao cao|bai|ban)\s+(?:tong ket|cuoi\s+(?:chien dich|dot)|ket thuc\s+(?:chien dich|dot))\b|\btong ket\s+chien dich\b|\bquyet toan\s+(?:cuoi\s+(?:dot|chien dich)|chien dich|tong ket)\b|\bbao cao\s+quyet toan\b|\btom tat\s+tri an\b|\b(?:bai|loi|thong diep|thu)\s+(?:tri an|cam on)(?:\s+(?:nha hao tam|nguoi ung ho))?\s+(?:cuoi\s+(?:chien dich|dot)|tong ket|ket thuc\s+(?:chien dich|dot))\b|\btri an\s+(?:(?:nha hao tam|nguoi ung ho)\s+)?(?:cuoi\s+(?:chien dich|dot)|tong ket)\b|#impact-report\b|\bimpact-report-ai-check\b|\bclosing\s+impact\s+report\b)/.test(
      normalized
    )
  const matchesClosingImpactReportCoach =
    matchesRawClosingImpactReportCoach &&
    !matchesCampaignUpdateCoach &&
    !matchesStatementChecker &&
    !matchesScamOrDonorTrustCheck &&
    !matchesCampaignPreflight &&
    !matchesViolationReport &&
    !matchesRawDecree93Report &&
    !(input.mode === "public" && /(tham dinh|duyet chien dich|kiem duyet)/.test(normalized))
  const matchesRawDisbursementEvidenceRedaction =
    /(?:(?:che(?:\s+mo)?|an|lam mo|boi den)\s+(?:cccd|cmnd|sdt|so dien thoai|thong tin ca nhan|du lieu ca nhan|pii|anh chung tu|anh hoa don|hoa don|bien nhan)|giai trinh\s+khoan chi|doi chieu\s+(?:anh\s+)?(?:hoa don|chung tu)(?:\s+(?:giai ngan|khoan chi))?|doc\s+(?:anh\s+)?(?:hoa don|chung tu)\s+(?:giai ngan|khoan chi)|(?:nghi dinh 13|nd\s*13)\b.*(?:chung tu|hoa don|giai ngan|che anh|che pii|che thong tin|che cccd)|(?:chung tu|hoa don|giai ngan).*(?:nghi dinh 13|nd\s*13)\b|xoa\s+(?:exif|gps)\b.*(?:chung tu|hoa don|giai ngan|anh))/.test(
      normalized
    )
  const matchesDisbursementEvidenceRedaction =
    matchesRawDisbursementEvidenceRedaction &&
    !matchesCampaignUpdateCoach &&
    !matchesClosingImpactReportCoach &&
    !matchesStatementChecker &&
    !matchesScamOrDonorTrustCheck &&
    !matchesCampaignPreflight &&
    !matchesViolationReport &&
    !(input.mode === "public" && matchesAdminAudit)
  const matchesDecree93Report =
    matchesRawDecree93Report &&
    !matchesStatementChecker &&
    !matchesScamOrDonorTrustCheck &&
    !matchesCampaignPreflight &&
    !matchesDisbursementEvidenceRedaction &&
    !matchesViolationReport
  const matchesRealtimeBanks =
    matchesRawRealtimeBanks &&
    !matchesStatementChecker &&
    !matchesScamOrDonorTrustCheck &&
    !matchesCampaignPreflight &&
    !matchesDisbursementEvidenceRedaction &&
    !matchesRawDecree93Report &&
    !matchesCampaignUpdateCoach &&
    !matchesClosingImpactReportCoach &&
    !matchesViolationReport
  const matchesDecree93 =
    matchesExplicitDecree93 || (!matchesStatementChecker && !matchesRealtimeBanks && /\bsao ke\b/.test(normalized))
  const matchesFraud =
    matchesScamOrDonorTrustCheck ||
    (!matchesDecree93Report &&
      !matchesCampaignUpdateCoach &&
      !matchesClosingImpactReportCoach &&
      !matchesRealtimeBanks &&
      /\bminh bach\b/.test(normalized))
  const matchesOrganizerStory =
    /(cau chuyen|chung tu|giai ngan|viet bai|bien tap|ho so chien dich)/.test(normalized) || matchesCampaignPreflight

  const matchedBodies: string[] = []
  if (matchesStatementChecker) matchedBodies.push(buildStatementCheckerGuidance(realtime))
  if (matchesRealtimeBanks) matchedBodies.push(buildRealtimeBankReconciliationGuidance(realtime))
  if (matchesClosingImpactReportCoach) matchedBodies.push(buildClosingImpactReportCoachGuidance())
  if (matchesCampaignUpdateCoach) matchedBodies.push(buildCampaignUpdateCoachGuidance())
  if (matchesDisbursementEvidenceRedaction) {
    matchedBodies.push(buildDisbursementEvidenceRedactionGuidance(input.mode, input.scope))
  }
  if (matchesDecree93Report) matchedBodies.push(buildDecree93ReportGuidance())
  if (matchesDecree93 && !matchesDecree93Report && !matchesCampaignUpdateCoach && !matchesClosingImpactReportCoach) {
    matchedBodies.push(buildDecree93Guidance())
  }
  if (matchesBudget) matchedBodies.push(buildBudgetMilestonesGuidance())
  if (matchesCsr) matchedBodies.push(buildCsrZeroCustodyGuidance(realtime))
  if (matchesFraud) matchedBodies.push(buildFraudDosafeGuidance())

  if (matchedBodies.length === 0) {
    if (input.mode === "admin" || (matchesAdminAudit && !matchesCampaignPreflight)) {
      matchedBodies.push(buildAdminChecklistGuidance())
    } else if (input.mode === "organizer" || matchesOrganizerStory) {
      matchedBodies.push(buildOrganizerGuidance(input.scope, input.mode === "organizer"))
    } else {
      matchedBodies.push(buildDefaultModeGuidance(input.mode, input.scope, realtime))
    }
  } else {
    if (
      (input.mode === "organizer" &&
        matchesOrganizerStory &&
        !matchesBudget &&
        !matchesStatementChecker &&
        !matchesRealtimeBanks &&
        !matchesCampaignUpdateCoach &&
        !matchesClosingImpactReportCoach &&
        !matchesDisbursementEvidenceRedaction &&
        !matchesDecree93Report) ||
      (input.mode !== "admin" && matchesCampaignPreflight && !matchesStatementChecker)
    ) {
      matchedBodies.push(buildOrganizerGuidance(input.scope, input.mode === "organizer"))
    } else if (input.mode === "admin" && matchesAdminAudit) {
      matchedBodies.push(buildAdminChecklistGuidance())
    }
  }

  sections.push(matchedBodies.slice(0, 2).join("\n\n---\n\n"))
  return sections.join("\n\n")
}

function splitIntoChunks(text: string, chunkSize: number): string[] {
  const codePoints = Array.from(text)
  const size = Math.max(16, Math.trunc(chunkSize))
  const chunks: string[] = []
  for (let i = 0; i < codePoints.length; i += size) {
    chunks.push(codePoints.slice(i, i + size).join(""))
  }
  return chunks
}

/**
 * Streams a guided Vietnamese fallback response using the exact same
 * `ChatStreamEvent` sequence as DOS Claw:
 * `session.status_running` -> chunked `agent.message_delta` -> authoritative
 * `agent.message` -> `session.status_idle`.
 */
export async function streamGuidedVietnameseFallback(
  input: GuidedFallbackInput,
  options: GuidedFallbackStreamOptions
): Promise<{ status: "ok" | "aborted"; runId: string; text: string }> {
  const runId = options.runId ?? `guided_${randomUUID()}`
  const answer = buildGuidedVietnameseResponse(input)
  const chunkSize = options.chunkSize ?? DEFAULT_CHUNK_SIZE

  if (options.signal?.aborted) {
    return { status: "aborted", runId, text: "" }
  }

  await options.onEvent({ type: "session.status_running", runId })

  for (const chunk of splitIntoChunks(answer, chunkSize)) {
    if (options.signal?.aborted) {
      return { status: "aborted", runId, text: "" }
    }
    await options.onEvent({ type: "agent.message_delta", text: chunk })
  }

  if (options.signal?.aborted) {
    return { status: "aborted", runId, text: "" }
  }

  await options.onEvent({ type: "agent.message", text: answer })
  await options.onEvent({ type: "session.status_idle", runId, stopReason: "end_turn" })
  return { status: "ok", runId, text: answer }
}
