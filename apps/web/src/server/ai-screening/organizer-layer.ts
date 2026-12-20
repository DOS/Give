import "server-only"

import {
  DOSAFE_ORGANIZATION_VERDICT_NOTE_VI,
  formatDosafeEntityTypeVi,
  PILLAR_LABELS_VI,
  riskLevelFromScore,
  type DosafeEntityVerdict,
  type PillarSummary,
  type RiskSignal,
  type ScreeningInput,
} from "@/lib/ai-screening/types"

import type { GiveDbCrossCheckResult } from "./db-crosscheck"

const MS_PER_DAY = 24 * 60 * 60 * 1000
const STATEMENT_FRESH_DAYS = 14
const STATEMENT_STALE_DAYS = 30

function clampScore(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)))
}

export interface ParsedSocialTarget {
  entityType: "facebook" | "telegram" | "domain"
  entityId: string
}

/**
 * Extracts a DOSafe-compatible entity (`facebook`, `telegram`, or `domain`)
 * from an organizer-supplied social link or handle.
 */
export function parseOrganizerSocialTarget(socialUrl: string | null | undefined): ParsedSocialTarget | null {
  if (!socialUrl) return null
  const trimmed = socialUrl.trim()
  if (!trimmed) return null

  try {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    const parsed = new URL(withProtocol)
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "")
    const firstSegment = parsed.pathname.split("/").filter(Boolean)[0]

    if (host === "facebook.com" || host === "fb.com" || host === "m.facebook.com") {
      if (firstSegment && firstSegment !== "profile.php") {
        return { entityType: "facebook", entityId: firstSegment }
      }
      const profileId = parsed.searchParams.get("id")
      if (profileId) return { entityType: "facebook", entityId: profileId }
      return null
    }

    if (host === "t.me" || host === "telegram.me" || host === "telegram.dog") {
      if (firstSegment) {
        return { entityType: "telegram", entityId: firstSegment.replace(/^@/, "") }
      }
      return null
    }

    if (host && host.includes(".")) {
      return { entityType: "domain", entityId: host }
    }
  } catch {
    return null
  }
  return null
}

export function evaluateOrganizerLayer(
  input: ScreeningInput,
  dbCheck: GiveDbCrossCheckResult["organizer"],
  dosafeVerdicts: readonly DosafeEntityVerdict[] = [],
  nowMs = Date.now()
): PillarSummary {
  const signals: RiskSignal[] = []
  let score = 0

  const verificationStatus = (input.organizerVerificationStatus ?? dbCheck.verificationStatus ?? "")
    .trim()
    .toLowerCase()
  const organizerKind = (input.organizerKind ?? dbCheck.kind ?? "").trim().toLowerCase()
  const statementFreshnessIso = input.statementFreshness ?? dbCheck.lastStatementAt ?? null

  const checked = Boolean(
    input.organizerName?.trim() ||
    input.organizerLegalName?.trim() ||
    input.organizerHandle?.trim() ||
    verificationStatus ||
    organizerKind ||
    statementFreshnessIso ||
    dbCheck.haltedCampaignCount > 0 ||
    dbCheck.openReportCount > 0 ||
    dbCheck.actionedReportCount > 0 ||
    dosafeVerdicts.length > 0
  )

  // 1. Verification status
  if (verificationStatus === "verified") {
    signals.push({
      id: "organizer-verified",
      pillar: "organizer",
      severity: "pass",
      titleVi: "Người tổ chức đã xác minh danh tính trên Give",
      detailVi: "Hồ sơ người tổ chức đã hoàn tất quy trình xác minh pháp lý trên nền tảng.",
      source: "rules",
    })
  } else if (verificationStatus === "pending") {
    score += 18
    signals.push({
      id: "organizer-pending-verification",
      pillar: "organizer",
      severity: "warn",
      titleVi: "Hồ sơ người tổ chức đang chờ xác minh",
      detailVi: "Danh tính pháp lý của người tổ chức vẫn đang trong hàng chờ thẩm định.",
      source: "rules",
    })
  } else if (verificationStatus === "unverified") {
    score += 28
    signals.push({
      id: "organizer-unverified",
      pillar: "organizer",
      severity: "warn",
      titleVi: "Người tổ chức chưa xác minh danh tính",
      detailVi: "Chưa có xác nhận danh tính pháp lý trên Give; người ủng hộ nên kiểm chứng thêm qua kênh chính thống.",
      source: "rules",
    })
  } else if (verificationStatus === "rejected") {
    score += 50
    signals.push({
      id: "organizer-rejected",
      pillar: "organizer",
      severity: "flag",
      titleVi: "Hồ sơ người tổ chức từng bị từ chối xác minh",
      detailVi: "Hồ sơ xác minh danh tính hiện ở trạng thái bị từ chối.",
      source: "rules",
    })
  }

  // 2. Organizer kind context
  if (organizerKind === "organization") {
    if (verificationStatus === "verified") {
      signals.push({
        id: "organizer-kind-organization",
        pillar: "organizer",
        severity: "pass",
        titleVi: "Đơn vị đứng ra vận động là tổ chức có pháp nhân",
        detailVi: "Tổ chức có tư cách pháp nhân giúp đối chiếu giấy phép và kiểm toán thuận lợi hơn.",
        source: "rules",
      })
    } else {
      signals.push({
        id: "organizer-kind-organization-unverified",
        pillar: "organizer",
        severity: "info",
        titleVi: "Hồ sơ khai báo tư cách tổ chức — cần đối chiếu MST / giấy phép pháp nhân khi duyệt",
        detailVi:
          "Người tổ chức tự khai báo là tổ chức nhưng chưa hoàn tất xác minh trên Give; kiểm duyệt viên cần đối chiếu MST, quyết định thành lập hoặc giấy phép pháp nhân khi thẩm định.",
        source: "rules",
      })
    }
  } else if (organizerKind === "individual" && verificationStatus !== "verified") {
    score += 8
    signals.push({
      id: "organizer-kind-individual-unverified",
      pillar: "organizer",
      severity: "warn",
      titleVi: "Cá nhân vận động chưa hoàn tất xác minh",
      detailVi:
        "Cá nhân vận động theo Nghị định 93 cần công khai đầy đủ danh tính, tài khoản chuyên biệt và xác nhận địa phương.",
      source: "rules",
    })
  }

  // 3. Give DB history: halted campaigns, reports, account swaps, statement freshness
  if (dbCheck.haltedCampaignCount > 0) {
    score += 42
    signals.push({
      id: "organizer-db-halted-campaigns",
      pillar: "organizer",
      severity: "flag",
      titleVi: "Có lịch sử chiến dịch bị tạm dừng hoặc dừng thanh toán",
      detailVi: `Hệ thống ghi nhận ${dbCheck.haltedCampaignCount} chiến dịch bị tạm dừng hoặc dừng yêu cầu thanh toán.`,
      source: "give_db",
    })
  }

  if (dbCheck.actionedReportCount > 0) {
    score += 35
    signals.push({
      id: "organizer-db-actioned-reports",
      pillar: "organizer",
      severity: "flag",
      titleVi: "Có báo cáo cộng đồng đã bị xử lý vi phạm",
      detailVi: `Ghi nhận ${dbCheck.actionedReportCount} báo cáo từ cộng đồng đã dẫn đến biện pháp xử lý của kiểm duyệt viên.`,
      source: "give_db",
    })
  } else if (dbCheck.openReportCount > 0) {
    score += 22
    signals.push({
      id: "organizer-db-open-reports",
      pillar: "organizer",
      severity: "warn",
      titleVi: "Đang có báo cáo cộng đồng chờ xem xét",
      detailVi: `Chiến dịch hiện có ${dbCheck.openReportCount} báo cáo cộng đồng đang mở hoặc chờ người tổ chức giải trình.`,
      source: "give_db",
    })
  }

  if (dbCheck.rejectedSwapCount > 0 || dbCheck.approvedSwapCount >= 2) {
    score += 22
    signals.push({
      id: "organizer-db-frequent-swaps",
      pillar: "organizer",
      severity: "warn",
      titleVi: "Lịch sử yêu cầu đổi tài khoản nhận tiền bất thường",
      detailVi: `Ghi nhận ${dbCheck.approvedSwapCount} lần đổi tài khoản đã duyệt và ${dbCheck.rejectedSwapCount} yêu cầu đổi tài khoản bị từ chối.`,
      source: "give_db",
    })
  } else if (dbCheck.pendingSwapCount > 0) {
    score += 10
    signals.push({
      id: "organizer-db-pending-swap",
      pillar: "organizer",
      severity: "warn",
      titleVi: "Đang có yêu cầu đổi tài khoản nhận tiền chờ duyệt",
      detailVi: "Người tổ chức đang gửi yêu cầu thay đổi tài khoản nhận tiền và chờ bộ phận tài chính thẩm định.",
      source: "give_db",
    })
  }

  if (statementFreshnessIso) {
    const parsedMs = Date.parse(statementFreshnessIso)
    if (!Number.isNaN(parsedMs)) {
      const ageDays = Math.floor((nowMs - parsedMs) / MS_PER_DAY)
      if (ageDays <= STATEMENT_FRESH_DAYS) {
        signals.push({
          id: "organizer-statement-fresh",
          pillar: "organizer",
          severity: "pass",
          titleVi: "Sao kê ngân hàng được cập nhật gần đây",
          detailVi: `Lần đối soát sao kê gần nhất cách đây ${Math.max(0, ageDays)} ngày.`,
          source: "give_db",
        })
      } else if (ageDays > STATEMENT_STALE_DAYS) {
        score += 16
        signals.push({
          id: "organizer-statement-stale",
          pillar: "organizer",
          severity: "warn",
          titleVi: "Sao kê ngân hàng đã lâu chưa cập nhật",
          detailVi: `Lần cập nhật sao kê gần nhất đã cách đây ${ageDays} ngày (vượt ngưỡng khuyến nghị 30 ngày).`,
          source: "give_db",
        })
      }
    }
  }

  // 4. DOSafe organizer / social verdicts
  for (const verdict of dosafeVerdicts) {
    const entityLabelVi = formatDosafeEntityTypeVi(verdict.entityType)
    const isFreeTextOrg = verdict.entityType.trim().toLowerCase() === "organization"
    if (verdict.flagged || verdict.riskScore >= 75) {
      score = Math.max(score + 50, verdict.riskScore)
      signals.push({
        id: `organizer-dosafe-flagged-${verdict.entityType}`,
        pillar: "organizer",
        severity: "flag",
        titleVi: `DOSafe cảnh báo rủi ro cao (${entityLabelVi})`,
        detailVi:
          verdict.summary ||
          `Thực thể ${verdict.entityIdMasked} bị đánh dấu trên DOSafe với điểm rủi ro ${verdict.riskScore}/100.`,
        source: "dosafe",
      })
    } else if (verdict.riskScore >= 40 || verdict.clusterLinked) {
      score = Math.max(score + 22, verdict.riskScore)
      signals.push({
        id: `organizer-dosafe-elevated-${verdict.entityType}`,
        pillar: "organizer",
        severity: "warn",
        titleVi: `DOSafe ghi nhận điểm rủi ro trung bình (${entityLabelVi})`,
        detailVi:
          verdict.summary || `Thực thể ${verdict.entityIdMasked} có điểm rủi ro ${verdict.riskScore}/100 trên DOSafe.`,
        source: "dosafe",
      })
    } else if (isFreeTextOrg) {
      signals.push({
        id: `organizer-dosafe-clean-${verdict.entityType}`,
        pillar: "organizer",
        severity: "info",
        titleVi: `Chưa thấy cảnh báo DOSafe cho ${entityLabelVi}`,
        detailVi: `Đối chiếu ${verdict.entityIdMasked} chưa thấy trùng khớp trong kho cảnh báo lừa đảo DOSafe. ${DOSAFE_ORGANIZATION_VERDICT_NOTE_VI}`,
        source: "dosafe",
      })
    } else {
      signals.push({
        id: `organizer-dosafe-clean-${verdict.entityType}`,
        pillar: "organizer",
        severity: "pass",
        titleVi: `Chưa thấy cảnh báo DOSafe cho ${entityLabelVi}`,
        detailVi: `Đối chiếu ${verdict.entityIdMasked} trên DOSafe chưa ghi nhận dấu hiệu giả mạo hoặc lừa đảo.`,
        source: "dosafe",
      })
    }
  }

  const finalScore = clampScore(score)
  return {
    pillar: "organizer",
    labelVi: PILLAR_LABELS_VI.organizer,
    score: finalScore,
    level: riskLevelFromScore(finalScore),
    checked,
    signals,
  }
}
