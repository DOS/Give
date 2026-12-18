import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { QUICK_PROMPTS_BY_MODE, type ChatStreamEvent } from "@/lib/dosclaw-chat/types"
import { ALL_LINKABLE_TINGEE_BANK_BINS } from "@/lib/tingee-public-copy"

import { buildGuidedVietnameseResponse, streamGuidedVietnameseFallback } from "./guided-fallback"

const SAFE_ENV: Readonly<Record<string, string | undefined>> = {}
const ACB_ONLY_ENV: Readonly<Record<string, string | undefined>> = {
  TINGEE_CLIENT_ID: "client-test",
  TINGEE_SECRET_TOKEN: "secret-test",
}
const FULL_15_BANKS_ENV: Readonly<Record<string, string | undefined>> = {
  TINGEE_CLIENT_ID: "client-test",
  TINGEE_SECRET_TOKEN: "secret-test",
  TINGEE_ENABLED_BANKS: ALL_LINKABLE_TINGEE_BANK_BINS.join(","),
}

const FORBIDDEN_JARGON_REGEX =
  /\b(?:AI Gateway|zero-custody|all-or-nothing|BigInt|RAM|PII|PKCE|Blob|localStorage|sessionStorage|webhook|HMAC-SHA512|sub-merchant|Master Merchant)\b|Canvas 2D|window\.print\(\)|Row-Level Security|EXIF\/GPS|POST \/api\/|\[(?:slug|id)\]/i

const OWNER_DISBURSEMENT_SCREEN_MARKER = "màn hình quản lý chứng từ giải ngân trong trang quản lý chiến dịch"
const REPORT_A4_MARKER = "Trang báo cáo chuẩn khổ A4 của từng chiến dịch"
const REPORT_PRINT_MARKER = "chức năng in tích hợp ngay trên trình duyệt"
const UPDATE_SECTION_MARKER = "mục bản tin cập nhật trong trang quản lý chiến dịch"
const UPDATE_AI_MARKER = "Trợ lý biên tập AI 1 chạm"
const IMPACT_REPORT_SECTION_MARKER = "mục báo cáo tổng kết tác động trong trang quản lý chiến dịch"
const IMPACT_REPORT_AI_MARKER = "Trợ lý AI báo cáo tổng kết 1 chạm"

beforeEach(() => {
  vi.stubEnv("TINGEE_CLIENT_ID", "")
  vi.stubEnv("TINGEE_SECRET_TOKEN", "")
  vi.stubEnv("TINGEE_ENABLED_BANKS", "")
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("guided-fallback", () => {
  it("answers Decree 93 questions with Article 17/18-20, Article 8.2 90-day scope, and /nghi-dinh-93", () => {
    const answer = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Nghị định 93 quy định tài khoản chuyên biệt và mốc 90 ngày thế nào?",
    })
    expect(answer).toContain("Điều 17")
    expect(answer).toContain("Khoản 2 Điều 8")
    expect(answer).toContain("thiên tai, dịch bệnh, sự cố")
    expect(answer).toContain("cam kết với tổ chức, cá nhân đóng góp")
    expect(answer).toContain("Khoản 2 Điều 17")
    expect(answer).toContain("Điều 22–24")
    expect(answer).toContain("bệnh hiểm nghèo")
    expect(answer).toContain("90 ngày")
    expect(answer).toContain("Điều 18–20")
    expect(answer).toContain("/nghi-dinh-93")
    expect(answer).toContain("Trợ lý AI & Kiểm tra Nghị định 93 + DOSafe")
    expect(answer).toContain("/tao-chien-dich")
    expect(answer).toContain("trang quản lý chiến dịch")
  })

  it("answers budget/milestone, CSR non-custodial, and fraud/DOSafe questions with real Give routes", () => {
    const budget = buildGuidedVietnameseResponse({ mode: "organizer", text: "Cách lập dự toán và chia mốc giải ngân" })
    expect(budget).toContain("/du-toan")

    const csr = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Tài trợ đối ứng CSR 1:1 và mô hình không giữ tiền trên Give",
    })
    expect(csr).toContain("/de-xuat-csr")
    expect(csr).toContain("/doanh-nghiep")
    expect(csr).toContain("không giữ tiền")

    const fraud = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Cách kiểm tra cờ đỏ gian lận và DOSafe",
    })
    expect(fraud).toContain("/kiem-tra-ai")
    expect(fraud).toContain("/minh-bach")
    expect(fraud).toContain("Facebook/Zalo")
    expect(fraud).toContain("biên nhận")
    expect(fraud).toContain("bộ nhớ xử lý của máy chủ")
    expect(fraud).toContain("DOSafe")

    const screenshotPrompt = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Mình chỉ có ảnh chụp bài kêu gọi Facebook và biên nhận chuyển khoản thì kiểm tra thế nào?",
    })
    expect(screenshotPrompt).toContain("/kiem-tra-ai")
    expect(screenshotPrompt).toContain("bộ nhớ xử lý của máy chủ")
    expect(screenshotPrompt).toContain("DOSafe")
    expect(screenshotPrompt).toContain("Nghị định 13/2023")

    const defaultPublicFull = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Xin chào, Give hỗ trợ những gì?",
      env: FULL_15_BANKS_ENV,
    })
    expect(defaultPublicFull).toContain("Trợ lý AI & Kiểm tra Nghị định 93 + DOSafe")
    expect(defaultPublicFull).toContain("/tao-chien-dich")
    expect(defaultPublicFull).toContain("trang quản lý chiến dịch")
    expect(defaultPublicFull).toContain("Đối soát tự động dưới 60 giây (15 ngân hàng)")
    expect(defaultPublicFull).toContain("/minh-bach")
    expect(defaultPublicFull).toContain("/kiem-tra-sao-ke")
    expect(defaultPublicFull).toContain("PDF / CSV / Excel")
    expect(defaultPublicFull).toContain("47 ngân hàng NAPAS")
    expect(defaultPublicFull).toContain("Khoản 2 Điều 8")
    expect(defaultPublicFull).toContain("Điều 22–24")
    expect(defaultPublicFull).toContain("Nghị định 13")
    expect(defaultPublicFull).toContain("/kiem-tra-ai")
    expect(defaultPublicFull).toContain("quét ảnh")
    expect(defaultPublicFull).toContain("không lưu trữ trên máy chủ")

    const defaultPublicSafe = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Xin chào, Give hỗ trợ những gì?",
      env: SAFE_ENV,
    })
    expect(defaultPublicSafe).toContain("47 ngân hàng NAPAS")
    expect(defaultPublicSafe).not.toContain("15 ngân hàng")
    expect(defaultPublicSafe).not.toContain("dưới 60 giây")
  })

  it("answers PDF & bank statement verification queries with /kiem-tra-sao-ke, 47 NAPAS banks, Decree 13 zero-upload, and /kiem-tra-ai for scans", () => {
    const prompts = [
      "Cách đọc sao kê PDF từ app ngân hàng trên Give?",
      "sao ke pdf co bi tai len may chu khong?",
      "Mình muốn kiểm tra sao kê ngân hàng miễn phí",
      "huong dan doi soat sao ke ngan hang",
      "Có đọc được file pdf sao kê không?",
      "Tự kiểm toán sao kê thiện nguyện ở đâu?",
    ]

    for (const text of prompts) {
      const answer = buildGuidedVietnameseResponse({ mode: "public", text })
      expect(answer, `Prompt: ${text}`).toContain("/kiem-tra-sao-ke")
      expect(answer, `Prompt: ${text}`).toContain("PDF gốc kỹ thuật số")
      expect(answer, `Prompt: ${text}`).toContain("47 ngân hàng NAPAS")
      expect(answer, `Prompt: ${text}`).toContain("0 tải lên máy chủ")
      expect(answer, `Prompt: ${text}`).toContain("Nghị định 13/2023")
      expect(answer, `Prompt: ${text}`).toContain("chính xác đến từng đồng VNĐ")
      expect(answer, `Prompt: ${text}`).toContain("JPEG/PNG/WebP")
      expect(answer, `Prompt: ${text}`).toContain("/kiem-tra-ai")
      expect(answer, `Prompt: ${text}`).toContain("mật khẩu")
    }

    const combinedDecree93AndStatement = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Cách kiểm tra sao kê PDF ngân hàng và tuân thủ Nghị định 93?",
    })
    expect(combinedDecree93AndStatement).toContain("/kiem-tra-sao-ke")
    expect(combinedDecree93AndStatement).toContain("/nghi-dinh-93")
  })

  it("does not hijack non-statement PDF export or screenshot scam queries with /kiem-tra-sao-ke", () => {
    const decree93Pdf = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Làm sao xuất file PDF Hồ sơ Nghị định 93?",
    })
    expect(decree93Pdf).toContain("/nghi-dinh-93")
    expect(decree93Pdf).not.toContain("/kiem-tra-sao-ke")

    const csrPdf = buildGuidedVietnameseResponse({
      mode: "public",
      text: "In tệp PDF đề xuất CSR 1:1 ở đâu?",
    })
    expect(csrPdf).toContain("/de-xuat-csr")
    expect(csrPdf).not.toContain("/kiem-tra-sao-ke")

    const voucherPdf = buildGuidedVietnameseResponse({
      mode: "organizer",
      text: "Tải file PDF chứng từ giải ngân ở đâu?",
    })
    expect(voucherPdf).not.toContain("/kiem-tra-sao-ke")

    const screenshotScam = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Ảnh chụp màn hình bài kêu gọi Facebook này có phải lừa đảo không?",
    })
    expect(screenshotScam).toContain("/kiem-tra-ai")
    expect(screenshotScam).not.toContain("/kiem-tra-sao-ke")
  })

  it("directs campaign creation & pre-flight prep prompts to built-in AI & Decree 93 + DOSafe checker without hijacking PDF statement or donor scam queries (DOS/Give#633)", () => {
    const preflightPrompts = [
      "Mình muốn tạo chiến dịch mới trên Give thì cần chuẩn bị gì?",
      "Hướng dẫn viết chiến dịch thiện nguyện thuyết phục",
      "Cách chuẩn bị chiến dịch đúng quy định",
      "Làm sao kiểm tra trước khi gửi duyệt chiến dịch?",
    ]

    for (const text of preflightPrompts) {
      const answer = buildGuidedVietnameseResponse({ mode: "public", text })
      expect(answer, `Prompt: ${text}`).toContain("Trợ lý AI & Kiểm tra Nghị định 93 + DOSafe")
      expect(answer, `Prompt: ${text}`).toContain("/tao-chien-dich")
      expect(answer, `Prompt: ${text}`).toContain("trang chỉnh sửa chiến dịch của ban tổ chức")
      expect(answer, `Prompt: ${text}`).toContain("Hoàn tác")
      expect(answer, `Prompt: ${text}`).toContain("Nghị định 13")
      expect(answer, `Prompt: ${text}`).not.toContain("/kiem-tra-sao-ke")
    }

    // Negative regression: PDF statement queries must NEVER be hijacked by organizer pre-flight guidance
    const pdfStatementQuery = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Kiểm tra sao kê PDF ngân hàng trước khi gửi báo cáo ở đâu?",
    })
    expect(pdfStatementQuery).toContain("/kiem-tra-sao-ke")
    expect(pdfStatementQuery).not.toContain("/tao-chien-dich")
    expect(pdfStatementQuery).not.toContain("Trợ lý AI & Kiểm tra Nghị định 93 + DOSafe")

    const organizerPdfQuery = buildGuidedVietnameseResponse({
      mode: "organizer",
      text: "Đọc sao kê PDF MB Bank không tải lên máy chủ thế nào?",
    })
    expect(organizerPdfQuery).toContain("/kiem-tra-sao-ke")
    expect(organizerPdfQuery).not.toContain("/tao-chien-dich")

    // Negative regression: donor scam-check queries must NEVER be hijacked by organizer pre-flight guidance
    const donorScamQuery = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Mình định ủng hộ bài kêu gọi này, kiểm tra lừa đảo và số tài khoản DOSafe ở đâu?",
    })
    expect(donorScamQuery).toContain("/kiem-tra-ai")
    expect(donorScamQuery).not.toContain("/tao-chien-dich")
    expect(donorScamQuery).not.toContain("Trợ lý AI & Kiểm tra Nghị định 93 + DOSafe")

    const donorBeforeSendingMoney = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Mình muốn kiểm tra trước khi gửi tiền ủng hộ ở đâu?",
    })
    expect(donorBeforeSendingMoney).toContain("/kiem-tra-ai")
    expect(donorBeforeSendingMoney).not.toContain("/tao-chien-dich")
    expect(donorBeforeSendingMoney).not.toContain("Trợ lý AI & Kiểm tra Nghị định 93 + DOSafe")

    const donorBeforeSendingScam = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Kiểm tra trước khi gửi tiền ủng hộ bài kêu gọi này có lừa đảo không?",
    })
    expect(donorBeforeSendingScam).toContain("/kiem-tra-ai")
    expect(donorBeforeSendingScam).not.toContain("/tao-chien-dich")
    expect(donorBeforeSendingScam).not.toContain("Trợ lý AI & Kiểm tra Nghị định 93 + DOSafe")

    const donorAboutCreatorScam = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Người tạo chiến dịch này có lừa đảo không, kiểm tra DOSafe ở đâu?",
    })
    expect(donorAboutCreatorScam).toContain("/kiem-tra-ai")
    expect(donorAboutCreatorScam).not.toContain("/tao-chien-dich")
    expect(donorAboutCreatorScam).not.toContain("Trợ lý AI & Kiểm tra Nghị định 93 + DOSafe")

    const violationReportQuery = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Kiểm tra trước khi gửi báo cáo vi phạm chiến dịch",
    })
    expect(violationReportQuery).not.toContain("/tao-chien-dich")
    expect(violationReportQuery).not.toContain("Trợ lý AI & Kiểm tra Nghị định 93 + DOSafe")

    const organizerPdfBeforeSubmit = buildGuidedVietnameseResponse({
      mode: "organizer",
      text: "Kiểm tra trước khi gửi duyệt sao kê PDF ngân hàng ở đâu?",
    })
    expect(organizerPdfBeforeSubmit).toContain("/kiem-tra-sao-ke")
    expect(organizerPdfBeforeSubmit).not.toContain("/tao-chien-dich")
    expect(organizerPdfBeforeSubmit).not.toContain("Trợ lý AI & Kiểm tra Nghị định 93 + DOSafe")
  })

  it("routes disbursement evidence Decree 13 PII redaction & AI receipt reconciliation queries cleanly without hijacking /kiem-tra-ai, /kiem-tra-sao-ke, /tao-chien-dich, or report queries (DOS/Give#641, #838)", () => {
    const positivePrompts = [
      "Làm sao che CCCD, SĐT trên ảnh hóa đơn giải ngân theo Nghị định 13?",
      "Đối chiếu hóa đơn giải ngân bằng AI ở đâu?",
      "Cách đọc hóa đơn giải ngân và giải trình khoản chi?",
      "Nghị định 13 quy định che ảnh chứng từ giải ngân thế nào?",
    ]

    for (const text of positivePrompts) {
      const answer = buildGuidedVietnameseResponse({ mode: "organizer", scope: "owner", text })
      expect(answer, `Prompt: ${text}`).toContain(OWNER_DISBURSEMENT_SCREEN_MARKER)
      expect(answer, `Prompt: ${text}`).toContain("100% cục bộ ngay trên trình duyệt")
      expect(answer, `Prompt: ${text}`).toContain("thông tin vị trí chụp")
      expect(answer, `Prompt: ${text}`).toContain("bộ nhớ xử lý tạm thời của máy chủ")
      expect(answer, `Prompt: ${text}`).toContain("chính xác đến từng đồng VNĐ")
      expect(answer, `Prompt: ${text}`).toContain("Hoàn tác")
      expect(answer, `Prompt: ${text}`).toContain("chủ chiến dịch")
      expect(answer, `Prompt: ${text}`).toContain("/bao-mat")
      expect(answer, `Prompt: ${text}`).toContain("/nghi-dinh-93")
    }

    // Co-organizer content_only boundary (#264): owner disbursement screen is never exposed in general organizer guidance
    const editorGeneral = buildGuidedVietnameseResponse({
      mode: "organizer",
      scope: "content_only",
      text: "Gợi ý chuẩn bị nội dung chiến dịch giúp mình",
    })
    expect(editorGeneral).toContain("chỉ dành cho chủ chiến dịch")
    expect(editorGeneral).not.toContain(OWNER_DISBURSEMENT_SCREEN_MARKER)

    // Owner organizer general guidance includes owner disbursement screen + Decree 13 redaction
    const ownerGeneral = buildGuidedVietnameseResponse({
      mode: "organizer",
      scope: "owner",
      text: "Gợi ý chuẩn bị nội dung chiến dịch giúp mình",
    })
    expect(ownerGeneral).toContain(OWNER_DISBURSEMENT_SCREEN_MARKER)
    expect(ownerGeneral).toContain("100% cục bộ ngay trên trình duyệt")
    expect(ownerGeneral).toContain("thông tin vị trí chụp")

    // Co-organizer asking directly about receipt redaction gets explicit owner-only boundary note (NO owner screen navigation, NO raw enum)
    const editorAskingDisbursement = buildGuidedVietnameseResponse({
      mode: "organizer",
      scope: "content_only",
      text: "Làm sao che CCCD, SĐT trên ảnh hóa đơn giải ngân theo Nghị định 13?",
    })
    expect(editorAskingDisbursement).toContain("Lưu ý quyền biên tập viên")
    expect(editorAskingDisbursement).toContain("đồng tổ chức biên tập viên")
    expect(editorAskingDisbursement).toContain("chủ chiến dịch")
    expect(editorAskingDisbursement).toContain("/bao-mat")
    expect(editorAskingDisbursement).toContain("/nghi-dinh-93")
    expect(editorAskingDisbursement).not.toContain(OWNER_DISBURSEMENT_SCREEN_MARKER)
    expect(editorAskingDisbursement).not.toContain("content_only")

    // Public mode asking about receipt redaction describes third-person feature without surfacing organizer-only disbursement screen
    const publicAskingDisbursement = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Làm sao che CCCD, SĐT trên ảnh hóa đơn giải ngân theo Nghị định 13?",
    })
    expect(publicAskingDisbursement).toContain("100% cục bộ ngay trên trình duyệt")
    expect(publicAskingDisbursement).toContain("thông tin vị trí chụp")
    expect(publicAskingDisbursement).toContain("bộ nhớ xử lý tạm thời của máy chủ")
    expect(publicAskingDisbursement).toContain("/bao-mat")
    expect(publicAskingDisbursement).toContain("/nghi-dinh-93")
    expect(publicAskingDisbursement).not.toContain(OWNER_DISBURSEMENT_SCREEN_MARKER)
    expect(publicAskingDisbursement).not.toContain("content_only")

    // Negative regression: donor receipt screenshot scam check -> /kiem-tra-ai (NO disbursement redaction builder)
    const donorReceiptScam = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Quét ảnh biên nhận chuyển khoản bài kêu gọi này có lừa đảo không?",
    })
    expect(donorReceiptScam).toContain("/kiem-tra-ai")
    expect(donorReceiptScam).not.toContain("Che dữ liệu cá nhân (Nghị định 13) & Đối chiếu hóa đơn giải ngân")

    // Negative regression: bank statement PDF check -> /kiem-tra-sao-ke
    const bankStatementPdf = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Kiểm tra sao kê PDF ngân hàng ở đâu?",
    })
    expect(bankStatementPdf).toContain("/kiem-tra-sao-ke")
    expect(bankStatementPdf).not.toContain("Che dữ liệu cá nhân (Nghị định 13) & Đối chiếu hóa đơn giải ngân")

    // Negative regression: bank statement PDF PII masking question -> /kiem-tra-sao-ke
    const bankStatementPdfPii = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Mình muốn kiểm tra sao kê PDF có ẩn CCCD/SĐT không?",
    })
    expect(bankStatementPdfPii).toContain("/kiem-tra-sao-ke")
    expect(bankStatementPdfPii).not.toContain("Che dữ liệu cá nhân (Nghị định 13) & Đối chiếu hóa đơn giải ngân")

    // Negative regression: donor trust/authenticity queries about creator disbursement claims -> /kiem-tra-ai & /minh-bach
    const donorCreatorTrust = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Người tạo chiến dịch giải trình khoản chi có uy tín không?",
    })
    expect(donorCreatorTrust).toContain("/kiem-tra-ai")
    expect(donorCreatorTrust).toContain("/minh-bach")
    expect(donorCreatorTrust).not.toContain("Che dữ liệu cá nhân (Nghị định 13) & Đối chiếu hóa đơn giải ngân")
    expect(donorCreatorTrust).not.toContain("/tao-chien-dich")

    const donorVerifyInvoiceReal = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Kiểm tra hóa đơn giải ngân của chiến dịch này có thật không?",
    })
    expect(donorVerifyInvoiceReal).toContain("/kiem-tra-ai")
    expect(donorVerifyInvoiceReal).toContain("/minh-bach")
    expect(donorVerifyInvoiceReal).not.toContain("Che dữ liệu cá nhân (Nghị định 13) & Đối chiếu hóa đơn giải ngân")
    expect(donorVerifyInvoiceReal).not.toContain("/tao-chien-dich")

    const donorCrossCheckInvoiceReal = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Đối chiếu hóa đơn giải ngân của chiến dịch này có thật không?",
    })
    expect(donorCrossCheckInvoiceReal).toContain("/kiem-tra-ai")
    expect(donorCrossCheckInvoiceReal).toContain("/minh-bach")
    expect(donorCrossCheckInvoiceReal).not.toContain("Che dữ liệu cá nhân (Nghị định 13) & Đối chiếu hóa đơn giải ngân")
    expect(donorCrossCheckInvoiceReal).not.toContain("/tao-chien-dich")

    // Negative regression: campaign creation preflight -> /tao-chien-dich
    const campaignCreateDecree93 = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Tạo chiến dịch từ thiện chuẩn Nghị định 93",
    })
    expect(campaignCreateDecree93).toContain("/tao-chien-dich")
    expect(campaignCreateDecree93).not.toContain("Che dữ liệu cá nhân (Nghị định 13) & Đối chiếu hóa đơn giải ngân")

    // Negative regression: violation report queries -> NOT hijacked by disbursement redaction or /tao-chien-dich
    const violationReport = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Kiểm tra trước khi gửi báo cáo vi phạm",
    })
    expect(violationReport).not.toContain("Che dữ liệu cá nhân (Nghị định 13) & Đối chiếu hóa đơn giải ngân")
    expect(violationReport).not.toContain("/tao-chien-dich")

    const violationReportRedact = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Làm sao che CCCD trên ảnh hóa đơn khi gửi báo cáo vi phạm?",
    })
    expect(violationReportRedact).not.toContain("Che dữ liệu cá nhân (Nghị định 13) & Đối chiếu hóa đơn giải ngân")
    expect(violationReportRedact).not.toContain("/tao-chien-dich")
  })

  it("routes Decree 93 A4/PDF transparency report & live QR verification queries cleanly with #264 content_only isolation and zero intent hijacking (DOS/Give#649, #838)", () => {
    const positivePrompts = [
      "Cách in báo cáo Nghị định 93 cho chiến dịch?",
      "Hướng dẫn xuất PDF báo cáo thu chi khổ A4",
      "Mã QR đối chiếu trên báo cáo dùng để làm gì?",
      "Làm sao in báo cáo tổng kết thu chi nộp cơ quan?",
      "In báo cáo minh bạch khổ A4 và quét mã QR trên báo cáo ở đâu?",
    ]

    for (const text of positivePrompts) {
      const answer = buildGuidedVietnameseResponse({ mode: "public", text })
      expect(answer, `Prompt: ${text}`).toContain(REPORT_A4_MARKER)
      expect(answer, `Prompt: ${text}`).toContain("/trai-nghiem")
      expect(answer, `Prompt: ${text}`).toContain(REPORT_PRINT_MARKER)
      expect(answer, `Prompt: ${text}`).toContain("máy chủ Give.vn không tạo và không lưu tệp PDF báo cáo")
      expect(answer, `Prompt: ${text}`).toContain("sổ cái sao kê công khai")
      expect(answer, `Prompt: ${text}`).toContain("chính xác đến từng đồng VNĐ")
      expect(answer, `Prompt: ${text}`).toContain("99%")
      expect(answer, `Prompt: ${text}`).toContain("Nghị định 13/2023")
      expect(answer, `Prompt: ${text}`).toContain("tệp JSON tóm tắt")
      expect(answer, `Prompt: ${text}`).toContain("/nghi-dinh-93")
      expect(answer, `Prompt: ${text}`).toContain("/bao-mat")
      expect(answer, `Prompt: ${text}`).not.toContain(OWNER_DISBURSEMENT_SCREEN_MARKER)
      expect(answer, `Prompt: ${text}`).not.toContain("/kiem-tra-sao-ke")
      expect(answer, `Prompt: ${text}`).not.toContain("/kiem-tra-ai")
      expect(answer, `Prompt: ${text}`).not.toContain("content_only")
    }

    // #264 content_only isolation: co-organizer asking about Decree 93 A4/PDF report gets public report guidance, NEVER owner disbursement screen or raw enum
    const editorAskingReport = buildGuidedVietnameseResponse({
      mode: "organizer",
      scope: "content_only",
      text: "Cách in báo cáo Nghị định 93 và tổng kết thu chi nộp cơ quan?",
    })
    expect(editorAskingReport).toContain(REPORT_A4_MARKER)
    expect(editorAskingReport).toContain("/nghi-dinh-93")
    expect(editorAskingReport).toContain(REPORT_PRINT_MARKER)
    expect(editorAskingReport).not.toContain(OWNER_DISBURSEMENT_SCREEN_MARKER)
    expect(editorAskingReport).not.toContain("content_only")

    // Negative regression 1: Statement verification (/kiem-tra-sao-ke) must NEVER be hijacked
    const bankStatementPdf = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Kiểm tra sao kê PDF ngân hàng trước khi làm báo cáo thu chi ở đâu?",
    })
    expect(bankStatementPdf).toContain("/kiem-tra-sao-ke")
    expect(bankStatementPdf).not.toContain(REPORT_A4_MARKER)

    // Negative regression 2: AI scam/screenshot check (/kiem-tra-ai, DOSafe donor trust) must NEVER be hijacked
    const scamReportFake = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Ảnh chụp báo cáo minh bạch này có phải lừa đảo giả mạo không? Kiểm tra DOSafe ở đâu?",
    })
    expect(scamReportFake).toContain("/kiem-tra-ai")
    expect(scamReportFake).not.toContain(REPORT_A4_MARKER)

    // Negative regression 3: Campaign creation / AI pre-flight (/tao-chien-dich) must NEVER be hijacked
    const campaignCreatePreflight = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Tạo chiến dịch từ thiện chuẩn Nghị định 93 như thế nào?",
    })
    expect(campaignCreatePreflight).toContain("/tao-chien-dich")
    expect(campaignCreatePreflight).not.toContain(REPORT_A4_MARKER)

    // Negative regression 4: Disbursement receipt AI & PII redaction must NEVER be hijacked
    const redactionPrompts = [
      "Làm sao che mờ CCCD/SĐT trên ảnh hóa đơn giải ngân theo Nghị định 13?",
      "che mờ CCCD hóa đơn giải ngân",
      "Làm sao che mờ CCCD trên ảnh hóa đơn trước khi in báo cáo Nghị định 93?",
    ]
    for (const text of redactionPrompts) {
      const receiptRedaction = buildGuidedVietnameseResponse({
        mode: "organizer",
        scope: "owner",
        text,
      })
      expect(receiptRedaction, `Prompt: ${text}`).toContain(OWNER_DISBURSEMENT_SCREEN_MARKER)
      expect(receiptRedaction, `Prompt: ${text}`).toContain("100% cục bộ ngay trên trình duyệt")
      expect(receiptRedaction, `Prompt: ${text}`).not.toContain(REPORT_A4_MARKER)
    }

    // Negative regression 5: Violation reporting ("báo cáo vi phạm", "báo cáo chiến dịch lừa đảo", "tố cáo") must NEVER match Decree 93 report intent
    const violationPrompts = [
      "Mình muốn gửi báo cáo vi phạm chiến dịch ở đâu?",
      "Cách báo cáo chiến dịch lừa đảo trên Give?",
      "Hướng dẫn báo cáo lừa đảo và tố cáo tài khoản giả mạo",
      "Làm sao gửi tố cáo vi phạm minh bạch của chiến dịch?",
    ]
    for (const text of violationPrompts) {
      const answer = buildGuidedVietnameseResponse({ mode: "public", text })
      expect(answer, `Prompt: ${text}`).not.toContain(REPORT_A4_MARKER)
      expect(answer, `Prompt: ${text}`).not.toContain(REPORT_PRINT_MARKER)
    }
  })

  it("routes campaign update drafting & pre-publish Decree 13 PII guard queries cleanly with #264 content_only isolation and zero hijacking of all 6 existing intents (DOS/Give#657, #838)", () => {
    const positivePrompts = [
      "soạn bài cập nhật chiến dịch",
      "kiểm tra lộ thông tin trước khi đăng cập nhật tiến độ",
      "đăng bản tin cập nhật cho người ủng hộ",
      "cách che SĐT CCCD trong bài cập nhật chiến dịch",
      "Bản tin cập nhật giải ngân chiến dịch có cần đặt Công khai theo Nghị định 93 không?",
      "Bản tin cập nhật báo cáo tiến độ cho người ủng hộ viết thế nào?",
      "Có checklist kiểm tra lộ PII trước khi đăng bài cập nhật chiến dịch không?",
    ]

    for (const text of positivePrompts) {
      const answer = buildGuidedVietnameseResponse({ mode: "public", text })
      expect(answer, `Prompt: ${text}`).toContain(UPDATE_SECTION_MARKER)
      expect(answer, `Prompt: ${text}`).toContain("chủ chiến dịch")
      expect(answer, `Prompt: ${text}`).toContain("đồng tổ chức biên tập viên")
      expect(answer, `Prompt: ${text}`).toContain("100% cục bộ trên trình duyệt")
      expect(answer, `Prompt: ${text}`).toContain("mã bệnh nhân")
      expect(answer, `Prompt: ${text}`).toContain("giữ nguyên các con số tiền VNĐ")
      expect(answer, `Prompt: ${text}`).toContain(UPDATE_AI_MARKER)
      expect(answer, `Prompt: ${text}`).toContain("trợ lý AI DOS Claw")
      expect(answer, `Prompt: ${text}`).toContain("Hoàn tác")
      expect(answer, `Prompt: ${text}`).toContain("Công khai")
      expect(answer, `Prompt: ${text}`).toContain("/bao-mat")
      expect(answer, `Prompt: ${text}`).toContain("/nghi-dinh-93")
      expect(answer, `Prompt: ${text}`).not.toContain(OWNER_DISBURSEMENT_SCREEN_MARKER)
      expect(answer, `Prompt: ${text}`).not.toContain("content_only")
      expect(answer, `Prompt: ${text}`).not.toContain("/kiem-tra-sao-ke")
      expect(answer, `Prompt: ${text}`).not.toContain("/kiem-tra-ai")
      expect(answer, `Prompt: ${text}`).not.toContain("/tao-chien-dich")
      expect(answer, `Prompt: ${text}`).not.toContain(REPORT_A4_MARKER)
    }

    // #264 content_only isolation: co-organizer editor asking about campaign updates gets full update guidance, NEVER owner disbursement screen or raw "content_only" enum
    for (const text of [
      "soạn bài cập nhật chiến dịch",
      "cách che SĐT CCCD trong bài cập nhật chiến dịch",
      "đăng bản tin cập nhật cho người ủng hộ",
    ]) {
      const editorAnswer = buildGuidedVietnameseResponse({
        mode: "organizer",
        scope: "content_only",
        text,
      })
      expect(editorAnswer, `Editor prompt: ${text}`).toContain(UPDATE_SECTION_MARKER)
      expect(editorAnswer, `Editor prompt: ${text}`).toContain("đồng tổ chức biên tập viên")
      expect(editorAnswer, `Editor prompt: ${text}`).toContain("Công khai")
      expect(editorAnswer, `Editor prompt: ${text}`).not.toContain(OWNER_DISBURSEMENT_SCREEN_MARKER)
      expect(editorAnswer, `Editor prompt: ${text}`).not.toContain("content_only")
    }

    // Negative regression 1: Statement checker (/kiem-tra-sao-ke) must NEVER be hijacked
    for (const text of [
      "kiểm tra sao kê PDF ngân hàng",
      "đối soát sao kê",
      "kiểm tra sao kê PDF ngân hàng trước khi đăng cập nhật chiến dịch",
    ]) {
      const answer = buildGuidedVietnameseResponse({ mode: "public", text })
      expect(answer, `Prompt: ${text}`).toContain("/kiem-tra-sao-ke")
      expect(answer, `Prompt: ${text}`).not.toContain(UPDATE_SECTION_MARKER)
      expect(answer, `Prompt: ${text}`).not.toContain(UPDATE_AI_MARKER)
    }

    // Negative regression 2: AI scam/screenshot check (/kiem-tra-ai) must NEVER be hijacked
    for (const text of ["kiểm tra lừa đảo", "check ảnh chụp chuyển khoản", "kiểm tra STK DOSafe"]) {
      const answer = buildGuidedVietnameseResponse({ mode: "public", text })
      expect(answer, `Prompt: ${text}`).toContain("/kiem-tra-ai")
      expect(answer, `Prompt: ${text}`).not.toContain(UPDATE_SECTION_MARKER)
      expect(answer, `Prompt: ${text}`).not.toContain(UPDATE_AI_MARKER)
    }

    // Negative regression 3: Campaign creation / AI pre-flight (/tao-chien-dich) must NEVER be hijacked
    for (const text of ["tạo chiến dịch mới", "trợ lý viết chiến dịch"]) {
      const answer = buildGuidedVietnameseResponse({ mode: "public", text })
      expect(answer, `Prompt: ${text}`).toContain("/tao-chien-dich")
      expect(answer, `Prompt: ${text}`).not.toContain(UPDATE_SECTION_MARKER)
      expect(answer, `Prompt: ${text}`).not.toContain(UPDATE_AI_MARKER)
    }

    // Negative regression 4: Disbursement receipt AI & PII redaction must NEVER be hijacked
    for (const text of [
      "che mờ CCCD hóa đơn giải ngân",
      "Làm sao che mờ CCCD trên ảnh hóa đơn trước khi in báo cáo Nghị định 93?",
      "Làm sao che mờ CCCD trên hóa đơn trước khi đăng cập nhật tiến độ?",
      "che mờ CCCD trên chứng từ trước khi đăng cập nhật giải ngân",
      "Mình đang cập nhật chứng từ và muốn che CCCD theo Nghị định 13",
    ]) {
      const answer = buildGuidedVietnameseResponse({ mode: "organizer", scope: "owner", text })
      expect(answer, `Prompt: ${text}`).toContain(OWNER_DISBURSEMENT_SCREEN_MARKER)
      expect(answer, `Prompt: ${text}`).toContain("100% cục bộ ngay trên trình duyệt")
      expect(answer, `Prompt: ${text}`).not.toContain(UPDATE_SECTION_MARKER)
      expect(answer, `Prompt: ${text}`).not.toContain(UPDATE_AI_MARKER)
    }

    // Negative regression 5: Decree 93 A4/PDF report & live QR must NEVER be hijacked
    for (const text of ["in báo cáo Nghị định 93", "xuất PDF báo cáo thu chi", "mã QR đối chiếu trên báo cáo"]) {
      const answer = buildGuidedVietnameseResponse({ mode: "public", text })
      expect(answer, `Prompt: ${text}`).toContain(REPORT_A4_MARKER)
      expect(answer, `Prompt: ${text}`).toContain(REPORT_PRINT_MARKER)
      expect(answer, `Prompt: ${text}`).not.toContain(UPDATE_SECTION_MARKER)
      expect(answer, `Prompt: ${text}`).not.toContain(UPDATE_AI_MARKER)
    }

    // Negative regression 6: Violation reporting must NEVER be hijacked
    for (const text of ["báo cáo vi phạm", "báo cáo chiến dịch lừa đảo", "tố cáo chiến dịch"]) {
      const answer = buildGuidedVietnameseResponse({ mode: "public", text })
      expect(answer, `Prompt: ${text}`).not.toContain(UPDATE_SECTION_MARKER)
      expect(answer, `Prompt: ${text}`).not.toContain(UPDATE_AI_MARKER)
    }

    // Negative regression 7: Bare "đang cập nhật" / "sửa cập nhật" / "cập nhật sao kê" must NEVER hijack Decree 93, Statement Checker, Budget, or Organizer guidance
    for (const text of [
      "Mình đang cập nhật sao kê cho chiến dịch thì cần làm gì?",
      "Đang cập nhật hồ sơ Nghị định 93 (Điều 17)",
      "kiểm tra cập nhật sao kê",
    ]) {
      const answer = buildGuidedVietnameseResponse({ mode: "public", text })
      expect(answer, `Prompt: ${text}`).toContain("/nghi-dinh-93")
      expect(answer, `Prompt: ${text}`).not.toContain(UPDATE_SECTION_MARKER)
      expect(answer, `Prompt: ${text}`).not.toContain(UPDATE_AI_MARKER)
    }

    const statementBankUpdate = buildGuidedVietnameseResponse({
      mode: "public",
      text: "cập nhật sao kê ngân hàng",
    })
    expect(statementBankUpdate).toContain("/kiem-tra-sao-ke")
    expect(statementBankUpdate).not.toContain(UPDATE_SECTION_MARKER)
    expect(statementBankUpdate).not.toContain(UPDATE_AI_MARKER)

    const budgetMilestoneUpdate = buildGuidedVietnameseResponse({
      mode: "organizer",
      scope: "owner",
      text: "sửa cập nhật mốc giải ngân",
    })
    expect(budgetMilestoneUpdate).toContain("/du-toan")
    expect(budgetMilestoneUpdate).not.toContain(UPDATE_SECTION_MARKER)
    expect(budgetMilestoneUpdate).not.toContain(UPDATE_AI_MARKER)

    const organizerDescEdit = buildGuidedVietnameseResponse({
      mode: "organizer",
      scope: "owner",
      text: "chỉnh sửa cập nhật nội dung mô tả chiến dịch",
    })
    expect(organizerDescEdit).not.toContain(UPDATE_SECTION_MARKER)
    expect(organizerDescEdit).not.toContain(UPDATE_AI_MARKER)
  })

  it("routes Closing Impact Report Coach & Decree 13 PII guard queries cleanly with #264 content_only isolation and zero collisions across all existing intents (DOS/Give#665, #838)", () => {
    const positivePrompts = [
      "viết báo cáo tổng kết tác động chiến dịch",
      "hướng dẫn làm tổng kết tác động cuối chiến dịch",
      "viết báo cáo cuối chiến dịch cho người ủng hộ",
      "quyết toán cuối đợt theo Điều 20 Nghị định 93 cần làm gì?",
      "cách viết tóm tắt tri ân nhà hảo tâm cuối chiến dịch",
      "cách che SĐT CCCD trong báo cáo tổng kết tác động theo Nghị định 13",
      "kiểm tra lộ PII trước khi đăng báo cáo tổng kết chiến dịch",
      "Trợ lý AI tại #impact-report hoạt động thế nào?",
    ]

    for (const text of positivePrompts) {
      const answer = buildGuidedVietnameseResponse({ mode: "public", text })
      expect(answer, `Prompt: ${text}`).toContain(IMPACT_REPORT_SECTION_MARKER)
      expect(answer, `Prompt: ${text}`).toContain("Báo cáo minh bạch chuẩn khổ A4/PDF có mã QR đối chiếu")
      expect(answer, `Prompt: ${text}`).toContain("/bao-mat")
      expect(answer, `Prompt: ${text}`).toContain("/nghi-dinh-93")
      expect(answer, `Prompt: ${text}`).toContain("chính xác đến từng đồng VNĐ")
      expect(answer, `Prompt: ${text}`).toContain("100% cục bộ trên trình duyệt")
      expect(answer, `Prompt: ${text}`).toContain("0 cuộc gọi mạng")
      expect(answer, `Prompt: ${text}`).toContain("mã bệnh nhân")
      expect(answer, `Prompt: ${text}`).toContain("ngày tháng")
      expect(answer, `Prompt: ${text}`).toContain("@give.vn")
      expect(answer, `Prompt: ${text}`).toContain(IMPACT_REPORT_AI_MARKER)
      expect(answer, `Prompt: ${text}`).toContain("trợ lý AI DOS Claw")
      expect(answer, `Prompt: ${text}`).toContain("không đi qua cổng chuyển tiếp AI bên thứ ba")
      expect(answer, `Prompt: ${text}`).toContain("Hoàn tác")
      expect(answer, `Prompt: ${text}`).toContain("tuyệt đối không tự ghi đè hay tự động đăng công khai")
      expect(answer, `Prompt: ${text}`).toContain("đồng tổ chức biên tập viên")
      expect(answer, `Prompt: ${text}`).not.toContain(OWNER_DISBURSEMENT_SCREEN_MARKER)
      expect(answer, `Prompt: ${text}`).not.toContain("content_only")
      expect(answer, `Prompt: ${text}`).not.toContain("/kiem-tra-sao-ke")
      expect(answer, `Prompt: ${text}`).not.toContain("/kiem-tra-ai")
      expect(answer, `Prompt: ${text}`).not.toContain("/tao-chien-dich")
      expect(answer, `Prompt: ${text}`).not.toContain(UPDATE_SECTION_MARKER)
    }

    // #264 content_only isolation: co-organizer editor asking about closing impact report gets full impact-report guidance, NEVER owner disbursement screen or raw "content_only" enum
    for (const text of [
      "viết báo cáo tổng kết tác động",
      "soạn tóm tắt tri ân cuối chiến dịch",
      "kiểm tra lộ PII trong báo cáo tổng kết chiến dịch",
    ]) {
      const editorAnswer = buildGuidedVietnameseResponse({
        mode: "organizer",
        scope: "content_only",
        text,
      })
      expect(editorAnswer, `Editor prompt: ${text}`).toContain(IMPACT_REPORT_SECTION_MARKER)
      expect(editorAnswer, `Editor prompt: ${text}`).toContain("Báo cáo minh bạch chuẩn khổ A4/PDF có mã QR đối chiếu")
      expect(editorAnswer, `Editor prompt: ${text}`).toContain("đồng tổ chức biên tập viên")
      expect(editorAnswer, `Editor prompt: ${text}`).toContain("/bao-mat")
      expect(editorAnswer, `Editor prompt: ${text}`).not.toContain(OWNER_DISBURSEMENT_SCREEN_MARKER)
      expect(editorAnswer, `Editor prompt: ${text}`).not.toContain("content_only")
    }

    // Non-collision 1 (v31A): Disbursement receipt redaction must NEVER be hijacked
    for (const text of [
      "che mờ CCCD hóa đơn giải ngân",
      "Làm sao che mờ CCCD trên ảnh hóa đơn trước khi viết báo cáo tổng kết?",
      "che mờ CCCD trên chứng từ giải ngân trước khi quyết toán cuối đợt",
    ]) {
      const answer = buildGuidedVietnameseResponse({ mode: "organizer", scope: "owner", text })
      expect(answer, `Prompt: ${text}`).toContain(OWNER_DISBURSEMENT_SCREEN_MARKER)
      expect(answer, `Prompt: ${text}`).toContain("100% cục bộ ngay trên trình duyệt")
      expect(answer, `Prompt: ${text}`).not.toContain(IMPACT_REPORT_SECTION_MARKER)
      expect(answer, `Prompt: ${text}`).not.toContain(IMPACT_REPORT_AI_MARKER)
    }

    // Non-collision 2 (v31B): Printable A4/PDF Decree 93 dossier must NEVER be hijacked
    for (const text of [
      "in báo cáo Nghị định 93",
      "xuất PDF báo cáo thu chi",
      "Làm sao in báo cáo tổng kết thu chi nộp cơ quan?",
      "Cách in báo cáo Nghị định 93 và tổng kết thu chi nộp cơ quan?",
      "mã QR đối chiếu trên báo cáo",
    ]) {
      const answer = buildGuidedVietnameseResponse({ mode: "public", text })
      expect(answer, `Prompt: ${text}`).toContain(REPORT_A4_MARKER)
      expect(answer, `Prompt: ${text}`).toContain(REPORT_PRINT_MARKER)
      expect(answer, `Prompt: ${text}`).not.toContain(IMPACT_REPORT_SECTION_MARKER)
      expect(answer, `Prompt: ${text}`).not.toContain(IMPACT_REPORT_AI_MARKER)
    }

    // Non-collision 3 (v31C): Campaign progress update must NEVER be hijacked
    for (const text of [
      "soạn bài cập nhật chiến dịch",
      "đăng bản tin cập nhật cho người ủng hộ",
      "Bản tin cập nhật báo cáo tiến độ cho người ủng hộ viết thế nào?",
      "cách che SĐT CCCD trong bài cập nhật chiến dịch",
    ]) {
      const answer = buildGuidedVietnameseResponse({ mode: "public", text })
      expect(answer, `Prompt: ${text}`).toContain(UPDATE_SECTION_MARKER)
      expect(answer, `Prompt: ${text}`).toContain(UPDATE_AI_MARKER)
      expect(answer, `Prompt: ${text}`).not.toContain(IMPACT_REPORT_SECTION_MARKER)
      expect(answer, `Prompt: ${text}`).not.toContain(IMPACT_REPORT_AI_MARKER)
    }

    // Non-collision 4 (v30): Campaign creation / AI pre-flight (/tao-chien-dich) must NEVER be hijacked
    for (const text of ["tạo chiến dịch mới", "trợ lý viết chiến dịch", "kiểm tra trước khi gửi duyệt chiến dịch"]) {
      const answer = buildGuidedVietnameseResponse({ mode: "public", text })
      expect(answer, `Prompt: ${text}`).toContain("/tao-chien-dich")
      expect(answer, `Prompt: ${text}`).not.toContain(IMPACT_REPORT_SECTION_MARKER)
      expect(answer, `Prompt: ${text}`).not.toContain(IMPACT_REPORT_AI_MARKER)
    }

    // Non-collision 5: Statement checker (/kiem-tra-sao-ke), AI scam check (/kiem-tra-ai), and violation reports must NEVER be hijacked
    for (const text of ["kiểm tra sao kê PDF ngân hàng trước khi làm báo cáo tổng kết", "đối soát sao kê ngân hàng"]) {
      const answer = buildGuidedVietnameseResponse({ mode: "public", text })
      expect(answer, `Prompt: ${text}`).toContain("/kiem-tra-sao-ke")
      expect(answer, `Prompt: ${text}`).not.toContain(IMPACT_REPORT_SECTION_MARKER)
      expect(answer, `Prompt: ${text}`).not.toContain(IMPACT_REPORT_AI_MARKER)
    }

    for (const text of ["Báo cáo tổng kết này có phải lừa đảo giả mạo không?", "kiểm tra STK DOSafe"]) {
      const answer = buildGuidedVietnameseResponse({ mode: "public", text })
      expect(answer, `Prompt: ${text}`).toContain("/kiem-tra-ai")
      expect(answer, `Prompt: ${text}`).not.toContain(IMPACT_REPORT_SECTION_MARKER)
      expect(answer, `Prompt: ${text}`).not.toContain(IMPACT_REPORT_AI_MARKER)
    }

    for (const text of ["báo cáo vi phạm", "báo cáo chiến dịch lừa đảo", "tố cáo chiến dịch"]) {
      const answer = buildGuidedVietnameseResponse({ mode: "public", text })
      expect(answer, `Prompt: ${text}`).not.toContain(IMPACT_REPORT_SECTION_MARKER)
      expect(answer, `Prompt: ${text}`).not.toContain(IMPACT_REPORT_AI_MARKER)
    }
  })

  it("routes live realtime (<60s) Tingee reconciliation queries truthfully across 15-bank, ACB-only, partial, and Safe Mode configs without colliding with existing intents (DOS/Give#878, #886)", () => {
    const realtimeMarker = "Đối soát tự động dưới 60 giây (15 ngân hàng) & Sao kê 47 ngân hàng NAPAS"
    const positivePrompts = [
      "Đối soát tự động dưới 60 giây trên Give hỗ trợ những ngân hàng nào?",
      "Kết nối Tingee hoạt động như thế nào?",
      "Tài khoản định danh VA có làm Give giữ tiền không?",
      "15 ngân hàng đối soát tự động gồm những ngân hàng nào?",
      "Techcombank và VietinBank có hỗ trợ đối soát tự động không?",
      "Ví Bảo Kim có dùng được trên Give không?",
      "Đối soát tự động 15 ngân hàng và sao kê khác nhau thế nào?",
    ]

    for (const text of positivePrompts) {
      const answer = buildGuidedVietnameseResponse({ mode: "public", text, env: FULL_15_BANKS_ENV })
      expect(answer, `Prompt: ${text}`).toContain(realtimeMarker)
      expect(answer, `Prompt: ${text}`).toContain("Tingee")
      expect(answer, `Prompt: ${text}`).toContain("ACB, TPBank, PGBank, Co-opBank")
      expect(answer, `Prompt: ${text}`).toContain("Vietcombank (cá nhân)")
      expect(answer, `Prompt: ${text}`).toContain("VPBank (cá nhân)")
      expect(answer, `Prompt: ${text}`).toContain("ShinhanBank")
      expect(answer, `Prompt: ${text}`).toContain("Techcombank và VietinBank")
      expect(answer, `Prompt: ${text}`).toContain("47 ngân hàng NAPAS")
      expect(answer, `Prompt: ${text}`).toContain("đối soát chéo chống trùng")
      expect(answer, `Prompt: ${text}`).toContain("Bảo Kim")
      expect(answer, `Prompt: ${text}`).toContain("/minh-bach")
      expect(answer, `Prompt: ${text}`).toContain("/kiem-tra-sao-ke")
      expect(answer, `Prompt: ${text}`).not.toContain("/tao-chien-dich")
      expect(answer, `Prompt: ${text}`).not.toMatch(FORBIDDEN_JARGON_REGEX)
    }

    // Safe Mode (unconfigured Tingee): never claims realtime <60s or 15 banks
    const safeModeRealtime = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Đối soát tự động dưới 60 giây hỗ trợ những ngân hàng nào?",
      env: SAFE_ENV,
    })
    expect(safeModeRealtime).toContain("Đối soát sao kê công khai cho toàn bộ 47 ngân hàng NAPAS")
    expect(safeModeRealtime).toContain("chưa bật trên môi trường này")
    expect(safeModeRealtime).toContain("Bảo Kim")
    expect(safeModeRealtime).not.toContain("15 ngân hàng")
    expect(safeModeRealtime).not.toContain("dưới 60 giây")
    expect(safeModeRealtime).not.toMatch(FORBIDDEN_JARGON_REGEX)

    // Prod default: ACB-only (1 bank)
    const acbOnlyRealtime = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Đối soát tự động dưới 60 giây hỗ trợ những ngân hàng nào?",
      env: ACB_ONLY_ENV,
    })
    expect(acbOnlyRealtime).toContain("Đối soát tự động dưới 60 giây (ACB) & Sao kê 47 ngân hàng NAPAS")
    expect(acbOnlyRealtime).toContain("Liên kết tài khoản thực:** ACB")
    expect(acbOnlyRealtime).not.toContain("15 ngân hàng")
    expect(acbOnlyRealtime).not.toContain("tài khoản định danh VA")
    expect(acbOnlyRealtime).not.toContain("ShinhanBank")
    expect(acbOnlyRealtime).not.toMatch(FORBIDDEN_JARGON_REGEX)

    // Partial rollout (3 banks: ACB + TPBank + Vietcombank)
    const partialRealtime = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Đối soát tự động dưới 60 giây hỗ trợ những ngân hàng nào?",
      env: {
        TINGEE_CLIENT_ID: "client-test",
        TINGEE_SECRET_TOKEN: "secret-test",
        TINGEE_ENABLED_BANKS: "970416,970423,970436",
      },
    })
    expect(partialRealtime).toContain("Đối soát tự động dưới 60 giây (3 ngân hàng) & Sao kê 47 ngân hàng NAPAS")
    expect(partialRealtime).toContain("2 ngân hàng liên kết tài khoản thực:** ACB, TPBank")
    expect(partialRealtime).toContain("1 ngân hàng qua tài khoản định danh VA")
    expect(partialRealtime).toContain("Vietcombank (cá nhân)")
    expect(partialRealtime).not.toContain("15 ngân hàng")
    expect(partialRealtime).not.toContain("VPBank")
    expect(partialRealtime).not.toMatch(FORBIDDEN_JARGON_REGEX)

    // Explicit Decree 93 + realtime question combines both cleanly
    const combined = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Đối soát tự động 15 ngân hàng có tuân thủ Nghị định 93 không?",
      env: FULL_15_BANKS_ENV,
    })
    expect(combined).toContain(realtimeMarker)
    expect(combined).toContain("/nghi-dinh-93")

    // Non-collision: statement checker queries mentioning a bank must stay on /kiem-tra-sao-ke without hijacking
    const statementMb = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Đọc sao kê PDF MB Bank không tải lên máy chủ thế nào?",
      env: FULL_15_BANKS_ENV,
    })
    expect(statementMb).toContain("/kiem-tra-sao-ke")
    expect(statementMb).not.toContain(realtimeMarker)

    // Non-collision: donor scam check mentioning a bank stays on /kiem-tra-ai
    const donorScamBank = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Kiểm tra số tài khoản Vietcombank này có lừa đảo trên DOSafe không?",
      env: FULL_15_BANKS_ENV,
    })
    expect(donorScamBank).toContain("/kiem-tra-ai")
    expect(donorScamBank).not.toContain(realtimeMarker)

    // Non-collision: substring containing a short bank code ("vib" in "vibe") must not trigger realtime bank guidance
    const substringWord = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Chia sẻ vibe ấm áp hỗ trợ học sinh vùng cao",
      env: FULL_15_BANKS_ENV,
    })
    expect(substringWord).not.toContain(realtimeMarker)

    // Generic "which banks support statements" query receives the 2-layer 15-bank + 47-NAPAS guidance
    const supportedBanksForStatements = buildGuidedVietnameseResponse({
      mode: "public",
      text: "Ngân hàng nào hỗ trợ sao kê trên Give?",
      env: FULL_15_BANKS_ENV,
    })
    expect(supportedBanksForStatements).toContain(realtimeMarker)
    expect(supportedBanksForStatements).toContain("47 ngân hàng NAPAS")
  })

  it("includes sanitized campaign summary for organizer/admin without echoing raw PII", () => {
    const orgAnswer = buildGuidedVietnameseResponse({
      mode: "organizer",
      scope: "content_only",
      text: "Giúp mình viết câu chuyện chiến dịch liên hệ 0912345678 email test@example.com CCCD 079091001234",
      campaignContext: {
        campaignId: "11111111-1111-4111-8111-111111111111",
        title: "Hỗ trợ học bổng 0987654321",
        type: "give",
        status: "draft",
        goalAmountVnd: 50_000_000,
        milestoneCount: 3,
      },
    })

    expect(orgAnswer).toContain("Hỗ trợ học bổng")
    expect(orgAnswer).toContain("biên tập nội dung")
    expect(orgAnswer).not.toContain("0912345678")
    expect(orgAnswer).not.toContain("0987654321")
    expect(orgAnswer).not.toContain("test@example.com")
    expect(orgAnswer).not.toContain("079091001234")

    const adminAnswer = buildGuidedVietnameseResponse({
      mode: "admin",
      text: "Danh sách thẩm định chiến dịch này",
      campaignContext: {
        campaignId: "11111111-1111-4111-8111-111111111111",
        title: "Xây cầu vùng cao",
        type: "give",
        status: "in_review",
        openReportCount: 2,
        reportReasons: ["Thiếu chứng từ"],
      },
    })
    expect(adminAnswer).toContain("Báo cáo đang mở: 2")
    expect(adminAnswer).toContain("ẩn danh người báo cáo")
  })

  it("streams running -> delta chunks -> final agent.message -> idle sequence and respects abort", async () => {
    const events: ChatStreamEvent[] = []
    const res = await streamGuidedVietnameseFallback(
      { mode: "public", text: "Nghị định 93" },
      {
        runId: "guided_run_1",
        chunkSize: 80,
        onEvent: (ev) => {
          events.push(ev)
        },
      }
    )

    expect(res.status).toBe("ok")
    expect(events[0]).toEqual({ type: "session.status_running", runId: "guided_run_1" })
    const deltas = events.filter((e) => e.type === "agent.message_delta")
    expect(deltas.length).toBeGreaterThan(1)
    const joinedDeltas = deltas.map((e) => e.text).join("")
    const finalMsg = events.find((e) => e.type === "agent.message")
    expect(finalMsg).toEqual({ type: "agent.message", text: joinedDeltas })
    expect(events[events.length - 1]).toEqual({
      type: "session.status_idle",
      runId: "guided_run_1",
      stopReason: "end_turn",
    })

    // Aborted before start
    const ac = new AbortController()
    ac.abort()
    const abortedEvents: ChatStreamEvent[] = []
    const abortedRes = await streamGuidedVietnameseFallback(
      { mode: "public", text: "Nghị định 93" },
      {
        signal: ac.signal,
        onEvent: (ev) => {
          abortedEvents.push(ev)
        },
      }
    )
    expect(abortedRes.status).toBe("aborted")
    expect(abortedEvents).toHaveLength(0)
  })

  it("aligns all 90-day guidance with Decree 93 Article 8.2 and keeps every fallback builder free of AI Gateway claims, raw jargon, and route bracket templates (DOS/Give#838)", () => {
    const adminAudit = buildGuidedVietnameseResponse({
      mode: "admin",
      text: "Danh sách kiểm tra thẩm định chiến dịch",
    })
    expect(adminAudit).toContain("Khoản 2 Điều 8 Nghị định 93/2021/NĐ-CP")
    expect(adminAudit).toContain("thiên tai, dịch bệnh, sự cố")
    expect(adminAudit).toContain("cam kết với bên đóng góp")
    expect(adminAudit).toContain("Khoản 2 Điều 17")
    expect(adminAudit).toContain("Điều 22–24")
    expect(adminAudit).toContain("bệnh hiểm nghèo")

    const representativeInputs = [
      { mode: "public" as const, text: "Xin chào, Give hỗ trợ những gì?" },
      { mode: "public" as const, text: "Đối soát tự động dưới 60 giây hỗ trợ những ngân hàng nào?" },
      { mode: "public" as const, text: "Cách đọc sao kê PDF từ app ngân hàng?" },
      { mode: "public" as const, text: "In báo cáo Nghị định 93 khổ A4 và mã QR đối chiếu" },
      { mode: "public" as const, text: "Nghị định 93 quy định mốc 90 ngày và tài khoản chuyên biệt thế nào?" },
      { mode: "public" as const, text: "Cách lập dự toán và chia mốc giải ngân" },
      { mode: "public" as const, text: "Mô hình không giữ tiền và CSR 1:1" },
      { mode: "public" as const, text: "Kiểm tra cờ đỏ gian lận và quét ảnh biên nhận DOSafe" },
      { mode: "public" as const, text: "Soạn bản tin cập nhật chiến dịch cho người ủng hộ" },
      { mode: "public" as const, text: "Viết báo cáo tổng kết tác động và tóm tắt tri ân cuối chiến dịch" },
      { mode: "public" as const, text: "Làm sao che CCCD trên ảnh hóa đơn giải ngân theo Nghị định 13?" },
      { mode: "organizer" as const, scope: "owner" as const, text: "Gợi ý chuẩn bị nội dung chiến dịch" },
      { mode: "organizer" as const, scope: "content_only" as const, text: "Gợi ý chuẩn bị nội dung chiến dịch" },
      {
        mode: "organizer" as const,
        scope: "owner" as const,
        text: "Làm sao che CCCD trên ảnh hóa đơn giải ngân theo Nghị định 13?",
      },
      {
        mode: "organizer" as const,
        scope: "content_only" as const,
        text: "Làm sao che CCCD trên ảnh hóa đơn giải ngân theo Nghị định 13?",
      },
      { mode: "admin" as const, text: "Danh sách kiểm tra thẩm định chiến dịch" },
      ...QUICK_PROMPTS_BY_MODE.public.map((p) => ({ mode: "public" as const, text: p.promptVi })),
      ...QUICK_PROMPTS_BY_MODE.organizer.map((p) => ({
        mode: "organizer" as const,
        scope: "owner" as const,
        text: p.promptVi,
      })),
      ...QUICK_PROMPTS_BY_MODE.admin.map((p) => ({ mode: "admin" as const, text: p.promptVi })),
    ]

    for (const env of [SAFE_ENV, ACB_ONLY_ENV, FULL_15_BANKS_ENV]) {
      for (const input of representativeInputs) {
        const answer = buildGuidedVietnameseResponse({ ...input, env })
        expect(answer, `${input.mode}: ${input.text}`).not.toMatch(FORBIDDEN_JARGON_REGEX)
      }
    }
  })
})
