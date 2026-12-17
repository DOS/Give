/**
 * Client-safe shared types, constants, and curated Vietnamese quick prompts
 * for the Give v23 DOS Claw Assistant Chat API (DOS/Give#573).
 *
 * Strictly zero Node.js or `server-only` imports so client components can
 * import this module safely.
 */

export const DOSCLAW_CHAT_MAX_MESSAGE_CHARS = 4_000
export const ASSISTANT_SESSION_HEADER = "x-give-assistant-session"

export type ChatMode = "public" | "organizer" | "admin"
export type ChatProvider = "dosclaw" | "guided"
export type OrganizerChatScope = "owner" | "content_only"

export interface ChatMessage {
  id: string
  role: "user" | "assistant"
  text: string
  createdAt?: string
}

export type ChatStreamEvent =
  | { type: "session.status_running"; runId: string }
  | { type: "agent.message_delta"; text: string }
  | { type: "agent.message_snapshot"; text: string }
  | { type: "agent.message"; text: string }
  | { type: "session.status_idle"; runId?: string; stopReason?: string }
  | { type: "session.error"; code: string; messageVi?: string; retryAfterSeconds?: number }

export interface QuickPrompt {
  id: string
  labelVi: string
  promptVi: string
}

export interface SessionCreateResponse {
  sessionToken: string
  provider: ChatProvider
  mode: ChatMode
  scope?: OrganizerChatScope
  noticeVi?: string
}

export interface EventsResponse {
  provider: ChatProvider
  messages: ChatMessage[]
}

export function isChatMode(value: unknown): value is ChatMode {
  return value === "public" || value === "organizer" || value === "admin"
}

export const QUICK_PROMPTS_BY_MODE: Readonly<Record<ChatMode, readonly QuickPrompt[]>> = {
  public: [
    {
      id: "public-decree93",
      labelVi: "Nghị định 93/2021 quy định gì?",
      promptVi:
        "Giải thích ngắn gọn các quy định quan trọng của Nghị định 93/2021/NĐ-CP về tài khoản chuyên biệt (Điều 17), phạm vi trần tiếp nhận tối đa 90 ngày với vận động thiên tai, dịch bệnh, sự cố (Khoản 2 Điều 8, phân biệt với hỗ trợ bệnh nhân bệnh hiểm nghèo Điều 22–24) và công khai sao kê.",
    },
    {
      id: "public-zero-custody",
      labelVi: "Give có giữ tiền quyên góp không?",
      promptVi:
        "Mô hình nền tảng không giữ tiền quyên góp và tài trợ đối ứng CSR 1:1 trên Give.vn hoạt động như thế nào?",
    },
    {
      id: "public-fraud-check",
      labelVi: "Cách nhận biết chiến dịch rủi ro?",
      promptVi:
        "Những dấu hiệu cờ đỏ nào cần kiểm tra trước khi quyên góp và cách dùng công cụ kiểm tra AI / DOSafe trên Give?",
    },
    {
      id: "public-budget",
      labelVi: "Cách xem dự toán & mốc giải ngân",
      promptVi: "Một bảng dự toán và kế hoạch mốc giải ngân minh bạch trên Give cần có những thông tin gì?",
    },
  ],
  organizer: [
    {
      id: "org-story-checklist",
      labelVi: "Rà soát câu chuyện chiến dịch",
      promptVi:
        "Hãy gợi ý danh sách kiểm tra để viết câu chuyện chiến dịch rõ ràng, đầy đủ thông tin thụ hưởng và minh bạch theo Nghị định 93.",
    },
    {
      id: "org-milestones",
      labelVi: "Lập dự toán & chia mốc giải ngân",
      promptVi:
        "Hướng dẫn cách lập bảng dự toán chi tiết và chia các mốc giải ngân hợp lý kèm chứng từ cần chuẩn bị cho chiến dịch.",
    },
    {
      id: "org-disbursement-docs",
      labelVi: "Chứng từ giải ngân & sao kê",
      promptVi:
        "Cần chuẩn bị những chứng từ giải ngân, biên bản bàn giao và sao kê công khai nào để vượt qua bước thẩm định minh bạch?",
    },
    {
      id: "org-csr-matching",
      labelVi: "Chuẩn bị hồ sơ tài trợ đối ứng CSR",
      promptVi: "Chiến dịch cần chuẩn bị những gì để mời doanh nghiệp tham gia tài trợ đối ứng CSR 1:1 trên Give?",
    },
  ],
  admin: [
    {
      id: "admin-review-checklist",
      labelVi: "Danh sách thẩm định chiến dịch",
      promptVi:
        "Tóm tắt danh sách kiểm tra thẩm định chiến dịch mới: Nghị định 93, tài khoản chuyên biệt, mốc giải ngân và dấu hiệu cờ đỏ.",
    },
    {
      id: "admin-red-flags",
      labelVi: "Phân loại cờ đỏ gian lận",
      promptVi:
        "Liệt kê các nhóm cờ đỏ phổ biến cần kiểm chứng chéo khi thẩm định chiến dịch và báo cáo người dùng mà vẫn bảo mật danh tính người báo cáo.",
    },
    {
      id: "admin-decree93-audit",
      labelVi: "Đối chiếu tuân thủ Nghị định 93",
      promptVi:
        "Các điểm bắt buộc cần kiểm tra theo Điều 17–20 Nghị định 93/2021/NĐ-CP đối với cá nhân và tổ chức kêu gọi thiện nguyện là gì?",
    },
    {
      id: "admin-csr-verification",
      labelVi: "Kiểm tra điều kiện đối ứng CSR",
      promptVi:
        "Những tiêu chí minh bạch và đối soát tài khoản nào cần xác nhận trước khi phê duyệt chương trình tài trợ đối ứng CSR?",
    },
  ],
}
