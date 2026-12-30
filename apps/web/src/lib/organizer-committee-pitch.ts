import { CANONICAL_GIVE_SHARE_ORIGIN, sanitizeGiveShareOrigin } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"

/**
 * Pure, client-safe generator for the 1-click Organizer Committee Pitch
 * ("Chép tóm tắt gửi Ban điều hành / CLB") on `/don-vi-to-chuc`
 * (Give v108D, DOS/Give#1471).
 *
 * Security, privacy (Decree 13/2023), legal neutrality (#1208), truthfulness
 * (#886), and zero-spend invariants:
 * - 100% browser-local & SSR-safe: zero server-only, Node, Supabase, or AI SDK
 *   imports; zero network calls; $0 Vercel AI Gateway spend.
 * - Strict origin allowlisting: accepts only `https://give.vn` (canonicalizing
 *   `https://www.give.vn`) and valid non-PII `https://<subdomain>.give.vn`
 *   hosts with no credentials or custom ports; rejects HTTP, localhost,
 *   Vercel preview aliases, third-party hosts, numeric PII-like subdomains,
 *   and subdomains embedding `GV…` receipt/demo codes.
 * - Strict Decree 13 zero-PII enforcement: guarantees `detectTextPiiKinds(pitch)`
 *   is ALWAYS `[]` (fail-closed fallback to canonical `https://give.vn`).
 * - Strict `#1208` legal neutrality: zero fabricated tax deduction claims,
 *   zero CIT rate/savings estimates, and zero binding legal commitments.
 * - Plain Vietnamese only: zero internal/vendor jargon (`plain-language-guard.test.ts`).
 */

export const ORGANIZER_COMMITTEE_PITCH_CANONICAL_ORIGIN = CANONICAL_GIVE_SHARE_ORIGIN
export const ORGANIZER_COMMITTEE_PITCH_COPY_LABEL = "Chép tóm tắt gửi Ban điều hành / CLB"
export const ORGANIZER_COMMITTEE_PITCH_TOAST_LABEL = "tóm tắt gửi Ban điều hành / CLB"

export interface OrganizerCommitteePitchInput {
  /** Optional site origin; sanitized strictly to `https://give.vn` or safe `https://*.give.vn`. */
  readonly origin?: string | null
  /**
   * Whether automatic `< 60 giây` reconciliation is enabled in the current
   * runtime environment. Defaults to `true` for standalone calls; `/don-vi-to-chuc`
   * passes `realtime.isRealtimeEnabled` so Safe Mode stays truthful (`#886`).
   */
  readonly realtimeEnabled?: boolean
}

/**
 * Sanitizes an origin strictly to `https://give.vn` (canonicalizing
 * `https://www.give.vn`) or a safe non-PII, non-`GV` `https://<subdomain>.give.vn`.
 * Rejects non-HTTPS, credentials, custom ports, localhost, Vercel preview
 * aliases, malformed values, numeric PII-like subdomains, and third-party hosts.
 */
export function sanitizeOrganizerCommitteeOrigin(origin?: string | null): string {
  return sanitizeGiveShareOrigin(origin)
}

function assemblePitchLines(safeOrigin: string, realtimeEnabled: boolean): string {
  const decree93Url = `${safeOrigin}/nghi-dinh-93`
  const checkerUrl = `${safeOrigin}/kiem-tra`
  const demoUrl = `${safeOrigin}/trai-nghiem`
  const launchUrl = `${safeOrigin}/tao-chien-dich`

  const lines = [
    "Gửi Ban điều hành / Ban chủ nhiệm CLB: Đề xuất mở chiến dịch gây quỹ minh bạch trên Give.vn cho hoạt động cộng đồng sắp tới.",
    "- Chi phí & dòng tiền: 0% phí nền tảng, 100% tiền ủng hộ vào thẳng tài khoản ngân hàng của chiến dịch qua VietQR (Give không giữ tiền hộ).",
    realtimeEnabled
      ? "- Sao kê công khai: Đối chiếu thu–chi từng giao dịch (tự động < 60 giây với ngân hàng hỗ trợ và nhập sao kê chuẩn cho 47 ngân hàng Việt Nam)."
      : "- Sao kê công khai: Đối chiếu thu–chi từng giao dịch và hỗ trợ nhập sao kê chuẩn cho toàn bộ 47 ngân hàng Việt Nam.",
    `- Tuân thủ & kiểm chứng: Có bộ công cụ tuân thủ Nghị định 93/2021 (${decree93Url}) và kiểm tra độ tin cậy, minh bạch bài kêu gọi (${checkerUrl}).`,
    `- Xem thử & khởi tạo: Xem thử chiến dịch mẫu (${demoUrl}) hoặc khởi tạo bản nháp trong 5 phút (${launchUrl}).`,
    "Lưu ý: Bản tóm tắt tham khảo để Ban điều hành trao đổi nội bộ, không kèm dữ liệu cá nhân và không phải cam kết pháp lý ràng buộc.",
  ]

  return lines.join("\n")
}

/**
 * Builds a crisp, scannable 6-line plain-Vietnamese decision brief for
 * volunteers and organizers to forward to their club, school, alumni, or NGO
 * leadership via Zalo or Email.
 */
export function buildOrganizerCommitteePitch(input: OrganizerCommitteePitchInput = {}): string {
  const safeOrigin = sanitizeOrganizerCommitteeOrigin(input.origin)
  const realtimeEnabled = input.realtimeEnabled ?? true
  const candidate = assemblePitchLines(safeOrigin, realtimeEnabled)
  if (detectTextPiiKinds(candidate).length > 0) {
    return assemblePitchLines(ORGANIZER_COMMITTEE_PITCH_CANONICAL_ORIGIN, realtimeEnabled)
  }
  return candidate
}
