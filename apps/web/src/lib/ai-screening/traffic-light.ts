/**
 * Pure client-safe Accessible Traffic-Light Verdict Classifier
 * (DOS/Give#1034 — UX Wave 2C; shared by `/kiem-tra` and
 * `lib/verification-card.ts` so on-screen verdicts and exported PNG/SVG cards
 * follow the exact same neutral-grey safety rule).
 *
 * INVARIANT: Zero imports from `server-only`, `@/server/*`, `@/lib/supabase`,
 * `@/app/*`, or `ai`.
 */

import { SCREENING_PILLARS, type RiskSignal, type ScreeningReport } from "./types"

export type TrafficLightTone = "safe" | "warning" | "danger" | "neutral"

export interface TrafficLightVerdict {
  tone: TrafficLightTone
  badgeTone: "brand" | "warning" | "danger" | "neutral"
  badgeLabelVi: string
  headlineVi: string
  guidanceVi: string
  reasonsVi: string[]
  dosafeDegraded: boolean
}

/**
 * Strictly platform/DB-verified signals that can justify a green ("safe") verdict.
 * Self-reported inputs (such as user-typed `accountName === organizerName` emitting
 * `bank-holder-name-match`) are intentionally excluded so unverified users or scammers
 * can never forge a green verdict without genuine platform verification.
 */
const POSITIVE_VERIFIED_SIGNAL_IDS = new Set([
  "organizer-verified",
  "bank-db-verified-dedicated",
  "organizer-statement-fresh",
])

const PLAIN_SIGNAL_TITLES_VI: Readonly<Record<string, string>> = {
  "phone-dosafe-flagged": "Số điện thoại này đang có cảnh báo lừa đảo từ cộng đồng.",
  "dosafe-phone-flagged": "Số điện thoại này đang có cảnh báo lừa đảo từ cộng đồng.",
  "phone-dosafe-elevated": "Số điện thoại này có tín hiệu bất thường cần kiểm chứng kỹ.",
  "phone-dosafe-clean": "Chưa ghi nhận báo cáo lừa đảo nào với số điện thoại này.",
  "phone-invalid-vn-format": "Số điện thoại không đúng định dạng di động Việt Nam.",
  "phone-fake-pattern": "Số điện thoại có dãy số lặp hoặc mẫu giả lập bất thường.",
  "phone-valid-vn-carrier": "Định dạng số điện thoại di động Việt Nam hợp lệ.",
  "phone-db-duplicate-organizers": "Số điện thoại xuất hiện trên nhiều người kêu gọi khác nhau.",
  "phone-db-rejected-organizer": "Số điện thoại gắn với hồ sơ từng bị từ chối xác minh.",
  "phone-db-halted-campaign": "Số điện thoại liên quan tới chiến dịch từng bị tạm dừng.",
  "bank-dosafe-flagged": "Tài khoản ngân hàng này đang có cảnh báo rủi ro lừa đảo.",
  "bank-dosafe-elevated": "Tài khoản ngân hàng này có tín hiệu rủi ro cần thận trọng.",
  "bank-dosafe-clean": "Chưa ghi nhận báo cáo gian lận nào với tài khoản ngân hàng này.",
  "bank-invalid-account-number": "Độ dài hoặc định dạng số tài khoản ngân hàng không hợp lệ.",
  "bank-holder-name-match": "Tên chủ tài khoản khớp với tên người hoặc tổ chức kêu gọi.",
  "bank-holder-name-mismatch": "Tên chủ tài khoản khác với tên người hoặc tổ chức kêu gọi.",
  "bank-name-mismatch": "Tên chủ tài khoản khác với tên người hoặc tổ chức kêu gọi.",
  "bank-db-prior-rejected-disabled": "Tài khoản từng bị từ chối xác minh hoặc bị khóa trước đó.",
  "bank-db-decree93-active-reuse": "Tài khoản đang dùng chung cho chiến dịch khác (rủi ro trộn dòng tiền).",
  "bank-db-multiple-owners": "Cùng số tài khoản được nhiều người kêu gọi khác nhau đăng ký.",
  "bank-db-verified-dedicated": "Tài khoản nhận tiền đã qua xác minh và tách riêng cho chiến dịch.",
  "organizer-verified": "Người hoặc tổ chức kêu gọi đã xác minh danh tính công khai.",
  "organizer-pending-verification": "Hồ sơ người kêu gọi đang chờ hoàn tất xác minh danh tính.",
  "organizer-unverified": "Người kêu gọi chưa xác minh danh tính công khai.",
  "organizer-rejected": "Hồ sơ người kêu gọi từng bị từ chối xác minh danh tính.",
  "organizer-statement-fresh": "Sao kê ngân hàng của chiến dịch được cập nhật gần đây.",
  "organizer-statement-stale": "Sao kê ngân hàng đã lâu chưa được cập nhật mới.",
  "organizer-db-halted-campaigns": "Người kêu gọi từng có chiến dịch bị tạm dừng.",
  "organizer-db-actioned-reports": "Người kêu gọi từng có báo cáo vi phạm từ cộng đồng.",
  "organizer-db-open-reports": "Đang có báo cáo từ cộng đồng chờ người kêu gọi giải trình.",
  "content-offplatform": "Bài đăng kêu gọi chuyển thẳng vào ví hoặc tài khoản cá nhân ngoài sao kê.",
}

/**
 * Strips internal technical/regulatory jargon (`DOSafe`, `Give DB`, `Nghị định 93`,
 * `4 lớp`) from summary bullet copy so citizens immediately understand the verdict.
 */
function humanizeSummaryReasonVi(raw: string): string {
  const cleaned = raw
    .replace(/\bDOSafe\b/gi, "hệ thống cảnh báo cộng đồng")
    .replace(/\bGive DB\b/gi, "hồ sơ công khai trên Give")
    .replace(/Cơ sở dữ liệu Give/gi, "hồ sơ công khai trên Give")
    .replace(/(?:Nghị định|NĐ)\s*93(?:\/2021(?:\/NĐ-CP)?)?/gi, "quy chuẩn minh bạch thiện nguyện")
    .replace(/4 lớp/gi, "các tiêu chí kiểm tra")
    .replace(/\s{2,}/g, " ")
    .trim()

  if (!cleaned) return ""
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
}

function collectUniqueSignals(report: ScreeningReport): RiskSignal[] {
  const seen = new Set<string>()
  const out: RiskSignal[] = []
  const candidates = [...SCREENING_PILLARS.flatMap((key) => report.pillars[key].signals), ...report.signals]
  for (const signal of candidates) {
    if (seen.has(signal.id)) continue
    seen.add(signal.id)
    out.push(signal)
  }
  return out
}

function signalPriorityForTone(signal: RiskSignal, tone: TrafficLightTone): number {
  if (tone === "danger" || tone === "warning") {
    switch (signal.severity) {
      case "flag":
        return 0
      case "warn":
        return 1
      case "info":
        return 2
      case "pass":
        return 3
    }
  }
  if (tone === "safe") {
    switch (signal.severity) {
      case "pass":
        return POSITIVE_VERIFIED_SIGNAL_IDS.has(signal.id) ? 0 : 1
      case "info":
        return 2
      case "warn":
        return 3
      case "flag":
        return 4
    }
  }
  // neutral
  switch (signal.severity) {
    case "warn":
      return 0
    case "info":
      return 1
    case "pass":
      return 2
    case "flag":
      return 3
  }
}

/**
 * Classifies a `ScreeningReport` into an accessible 4-state Traffic-Light
 * Verdict (`safe` / `warning` / `danger` / `neutral`) with top 3 plain-Vietnamese
 * reasons free of internal jargon.
 *
 * CRITICAL SAFETY RULE:
 * Insufficient, skipped, degraded, or unverified data (e.g. a single unknown
 * phone/account/organization with no positive identity verification) MUST
 * classify as `"neutral"` (`"Chưa đủ dữ liệu để kết luận"`) — NEVER `"safe"`
 * (green). A false green on an unknown scammer is unacceptable.
 */
export function classifyTrafficLightVerdict(report: ScreeningReport): TrafficLightVerdict {
  const allSignals = collectUniqueSignals(report)
  const checkedPillarsCount = SCREENING_PILLARS.filter((key) => report.pillars[key].checked).length
  const hasFlag =
    allSignals.some((signal) => signal.severity === "flag") ||
    report.dosafe.verdicts.some(
      (verdict) =>
        verdict.flagged || verdict.riskScore >= 75 || verdict.riskLevel === "high" || verdict.riskLevel === "critical"
    )
  const hasWarn =
    allSignals.some((signal) => signal.severity === "warn") ||
    report.dosafe.verdicts.some(
      (verdict) => verdict.riskScore >= 40 || verdict.clusterLinked || verdict.riskLevel === "medium"
    )

  const dosafeDegraded =
    report.dosafe.status === "unavailable" ||
    report.dosafe.status === "rate_limited" ||
    report.dosafe.status === "partial"
  const linkTruncated =
    report.linkInspection?.truncated === true &&
    (report.linkInspection.fetchStatus === "fetched" || report.linkInspection.fetchStatus === "oembed")

  const hasPositiveVerification = allSignals.some(
    (signal) => signal.severity === "pass" && POSITIVE_VERIFIED_SIGNAL_IDS.has(signal.id)
  )

  let tone: TrafficLightTone
  let badgeTone: TrafficLightVerdict["badgeTone"]
  let badgeLabelVi: string
  let headlineVi: string
  let guidanceVi: string

  if (report.riskLevel === "critical" || report.riskLevel === "high" || hasFlag) {
    tone = "danger"
    badgeTone = "danger"
    badgeLabelVi = report.riskLevel === "critical" ? "Cảnh báo nghiêm trọng" : "Rủi ro cao"
    headlineVi =
      report.riskLevel === "critical"
        ? "Cảnh báo rủi ro cao — nên dừng chuyển tiền"
        : "Có dấu hiệu rủi ro cao — cần thận trọng"
    guidanceVi = "Phát hiện tín hiệu bất thường rõ rệt. Hãy dừng lại xác minh trực tiếp nguồn kêu gọi trước khi ủng hộ."
  } else if (report.riskLevel === "medium" || hasWarn) {
    tone = "warning"
    badgeTone = "warning"
    badgeLabelVi = "Cần kiểm chứng thêm"
    headlineVi = "Cần kiểm chứng thêm trước khi chuyển tiền"
    guidanceVi =
      "Có một số điểm chưa rõ ràng hoặc thiếu thông tin công khai. Hãy hỏi thêm sao kê và thông tin xác thực."
  } else if (!dosafeDegraded && !linkTruncated && checkedPillarsCount >= 2 && hasPositiveVerification) {
    tone = "safe"
    badgeTone = "brand"
    badgeLabelVi = "Tín hiệu minh bạch tốt"
    headlineVi = "Tín hiệu minh bạch tốt"
    guidanceVi =
      "Thông tin kiểm tra cho thấy danh tính và minh bạch ổn định. Bạn vẫn nên đối chiếu đúng tên chủ tài khoản khi chuyển tiền."
  } else {
    tone = "neutral"
    badgeTone = "neutral"
    badgeLabelVi = "Chưa đủ dữ liệu"
    headlineVi = "Chưa đủ dữ liệu để kết luận"
    guidanceVi = dosafeDegraded
      ? "Một phần nguồn đối chiếu cảnh báo tạm thời chưa phản hồi. Chưa thể kết luận an toàn — hãy tự xác minh kỹ trước khi chuyển tiền."
      : linkTruncated
        ? "Trang đích dài hơn giới hạn đọc nhanh nên hệ thống mới đọc phần đầu trang. Các thông tin nằm sâu hơn có thể chưa được quét hết — hãy kiểm tra thêm trước khi chuyển tiền."
        : "Chưa ghi nhận cảnh báo bất thường, nhưng chưa đủ dữ liệu xác minh để khẳng định an toàn. Hãy đối chiếu thêm sao kê và danh tính người kêu gọi."
  }

  const orderedSignals = [...allSignals].sort((a, b) => signalPriorityForTone(a, tone) - signalPriorityForTone(b, tone))

  const reasonsVi: string[] = []
  const seenReasonText = new Set<string>()
  const pushReason = (text: string) => {
    const cleaned = humanizeSummaryReasonVi(text)
    if (!cleaned || seenReasonText.has(cleaned) || reasonsVi.length >= 3) return
    seenReasonText.add(cleaned)
    reasonsVi.push(cleaned)
  }

  if (tone === "neutral") {
    if (dosafeDegraded) {
      pushReason("Nguồn đối chiếu cảnh báo cộng đồng tạm thời chưa phản hồi đầy đủ.")
    }
    if (linkTruncated) {
      pushReason(
        "Trang đích dài hơn giới hạn đọc nhanh — Give mới đọc phần đầu trang, các thông tin nằm sâu hơn có thể chưa được quét hết."
      )
    }
    if (checkedPillarsCount < 2) {
      pushReason("Mới chỉ có ít thông tin đầu vào nên chưa thể xác minh toàn diện danh tính và tài khoản.")
    } else if (!hasPositiveVerification) {
      pushReason("Chưa có xác minh danh tính hoặc sao kê đối chiếu công khai cho thông tin này.")
    }
    for (const signal of orderedSignals) {
      if (reasonsVi.length >= 3) break
      const mapped = PLAIN_SIGNAL_TITLES_VI[signal.id] ?? signal.titleVi
      pushReason(mapped)
    }
    pushReason("Chưa thấy báo cáo lừa đảo không đồng nghĩa chắc chắn an toàn — hãy kiểm tra thêm sao kê công khai.")
  } else {
    for (const signal of orderedSignals) {
      if (reasonsVi.length >= 3) break
      const mapped = PLAIN_SIGNAL_TITLES_VI[signal.id] ?? signal.titleVi
      pushReason(mapped)
    }
    if (reasonsVi.length === 0) {
      if (tone === "danger") {
        pushReason("Ghi nhận tín hiệu cảnh báo rủi ro cao cần xác minh kỹ trước khi chuyển tiền.")
      } else if (tone === "warning") {
        pushReason("Một số thông tin công khai còn thiếu hoặc cần làm rõ thêm với người kêu gọi.")
      } else {
        pushReason("Chưa ghi nhận dấu hiệu bất thường trên các thông tin đã đối chiếu.")
      }
    }
  }

  return {
    tone,
    badgeTone,
    badgeLabelVi,
    headlineVi,
    guidanceVi,
    reasonsVi: reasonsVi.slice(0, 3),
    dosafeDegraded,
  }
}
