"use client"

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from "react"
import { z } from "zod"

import { CopyButton } from "@/components/CopyButton"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { Button, buttonClass } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { Field } from "@/components/ui/Field"
import { ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { MachineId } from "@/components/ui/RefCode"
import { formatDateTime } from "@/lib/format"
import {
  buildDomainVerificationTxtHost,
  compareOrgLegalName,
  DOMAIN_VERIFICATION_TOKEN_RE,
  DomainVerificationResultSchema,
  isValidDomainVerificationToken,
  normalizeOfficialDomain,
  normalizeVietnameseTaxCode,
  ORG_LICENSE_ALLOWED_MIMES,
  ORG_LICENSE_MAX_UPLOAD_BYTES,
  ORG_VERIFICATION_DISCLAIMER_VI,
  OrgLicenseVerificationReportSchema,
  TaxLookupResultSchema,
  type DomainVerificationResult,
  type OrgLegalNameComparison,
  type OrgLegalNameMatchLevel,
  type OrgLicenseCheckStatus,
  type OrgLicenseTone,
  type OrgLicenseVerificationReport,
  type TaxLookupResult,
} from "@/lib/org-verification"
import { cn } from "@/lib/utils"

export interface OrgVerificationCardProps {
  /** Optional `fetch` override for deterministic unit tests. */
  fetchImpl?: typeof fetch
}

const ALLOWED_LICENSE_MIMES = new Set<string>(ORG_LICENSE_ALLOWED_MIMES)

const GenerateTokenResponseSchema = z.object({
  ok: z.literal(true),
  action: z.literal("generate_token"),
  domain: z.string().min(1).max(253),
  recordName: z.string().min(1).max(253),
  recordType: z.literal("TXT"),
  token: z.string().regex(DOMAIN_VERIFICATION_TOKEN_RE),
  generatedAt: z.string().min(1).max(64),
  remaining: z.number().int().min(0),
  limit: z.number().int().positive(),
})

const CheckResponseSchema = z.object({
  ok: z.literal(true),
  action: z.literal("check"),
  taxLookup: TaxLookupResultSchema.nullable(),
  domainVerification: DomainVerificationResultSchema.nullable(),
  checkedAt: z.string().min(1).max(64),
  remaining: z.number().int().min(0),
  limit: z.number().int().positive(),
})

const VerifyLicenseResponseSchema = z.object({
  ok: z.literal(true),
  report: OrgLicenseVerificationReportSchema,
  checkedAt: z.string().min(1).max(64),
  remaining: z.number().int().min(0),
  limit: z.number().int().positive(),
})

type GeneratedTxtInstruction = z.infer<typeof GenerateTokenResponseSchema>

const NAME_MATCH_BADGE: Record<OrgLegalNameMatchLevel, { tone: BadgeTone; label: string }> = {
  exact: { tone: "brand", label: "Khớp chính xác" },
  strong_match: { tone: "brand", label: "Khớp mạnh" },
  partial_match: { tone: "warning", label: "Khớp một phần" },
  mismatch: { tone: "danger", label: "Không khớp" },
}

const LICENSE_CHECK_BADGE: Record<OrgLicenseCheckStatus, { tone: BadgeTone; label: string }> = {
  pass: { tone: "brand", label: "Đạt" },
  warn: { tone: "warning", label: "Cần xem lại" },
  fail: { tone: "danger", label: "Cảnh báo" },
  unknown: { tone: "neutral", label: "Chưa đủ dữ liệu" },
}

function licenseCalloutTone(tone: OrgLicenseTone): "success" | "warning" | "danger" | "neutral" {
  if (tone === "brand") return "success"
  return tone
}

function formatBytesVi(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 KB"
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2).replace(".", ",")} MB`
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function formatScorePct(score: number): string {
  return `${Math.round(score * 100)}%`
}

function extractApiError(rawBody: unknown, status: number, fallback: string): string {
  const errObj = rawBody as { error?: unknown } | null
  if (typeof errObj?.error === "string" && errObj.error.trim()) {
    return errObj.error.trim()
  }
  if (status === 401) return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
  if (status === 403) return "Bạn không có quyền thực hiện thao tác xác minh pháp nhân này."
  if (status === 413) return "Ảnh giấy phép vượt quá giới hạn tối đa 4 MB. Vui lòng nén hoặc chụp gọn ảnh rồi thử lại."
  if (status === 429) return "Bạn đã đạt giới hạn lượt xác minh tạm thời. Vui lòng thử lại sau ít phút."
  if (status === 503) return "Hệ thống đang tạm gián đoạn. Vui lòng thử lại sau ít phút."
  return fallback
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (typeof error === "object" && error !== null && (error as { name?: unknown }).name === "AbortError")
  )
}

function TaxLookupResultPanel({
  result,
  liveNameComparison,
}: {
  result: TaxLookupResult
  liveNameComparison: OrgLegalNameComparison | null
}) {
  if (result.status === "found") {
    const { snapshot } = result
    const comparison = liveNameComparison
    const matchBadge = comparison ? NAME_MATCH_BADGE[comparison.matchLevel] : null

    return (
      <div className="space-y-4 rounded-md bg-surface p-4" data-org-tax-result="found">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Badge tone="brand" wrap>
              Tìm thấy trên VietQR
            </Badge>
            {matchBadge && (
              <Badge tone={matchBadge.tone} wrap data-org-name-match={comparison!.matchLevel}>
                {matchBadge.label}
              </Badge>
            )}
          </div>
          <span className="text-sm text-muted tabular-nums">MST {snapshot.taxCode}</span>
        </div>

        <dl className="grid gap-3 text-sm sm:grid-cols-2 [&>*]:min-w-0">
          <div className="sm:col-span-2">
            <dt className="text-muted">Tên pháp lý chính thức (VietQR)</dt>
            <dd className="mt-0.5 font-semibold break-words text-fg">{snapshot.officialName}</dd>
          </div>
          {snapshot.shortName && (
            <div>
              <dt className="text-muted">Tên viết tắt</dt>
              <dd className="mt-0.5 break-words text-fg">{snapshot.shortName}</dd>
            </div>
          )}
          {snapshot.internationalName && (
            <div>
              <dt className="text-muted">Tên quốc tế</dt>
              <dd className="mt-0.5 break-words text-fg">{snapshot.internationalName}</dd>
            </div>
          )}
          {snapshot.address && (
            <div className="sm:col-span-2">
              <dt className="text-muted">Địa chỉ đăng ký</dt>
              <dd className="mt-0.5 break-words text-fg">{snapshot.address}</dd>
            </div>
          )}
          {snapshot.taxStatus && (
            <div className="sm:col-span-2">
              <dt className="text-muted">Trạng thái hoạt động</dt>
              <dd className="mt-0.5 break-words text-fg">{snapshot.taxStatus}</dd>
            </div>
          )}
        </dl>

        {comparison && (
          <p className="border-t border-border pt-3 text-sm text-fg" data-org-name-comparison-detail>
            <span className="font-medium">Đối chiếu tên khai báo: </span>
            {comparison.detailVi}
          </p>
        )}

        <p className="text-sm text-muted tabular-nums">Tra cứu lúc {formatDateTime(snapshot.fetchedAtIso)}</p>
      </div>
    )
  }

  if (result.status === "not_found") {
    return (
      <Callout tone="warning" title="Không tìm thấy mã số thuế trên VietQR" data-org-tax-result="not_found">
        <p className="text-sm">
          Mã số thuế này chưa có trong dữ liệu VietQR hoặc đã ngừng hoạt động. Vui lòng kiểm tra lại chữ số MST hoặc đối
          chiếu trực tiếp trên Cổng thông tin quốc gia về đăng ký doanh nghiệp.
        </p>
      </Callout>
    )
  }

  if (result.status === "rate_limited") {
    return (
      <Callout tone="warning" title="VietQR đang giới hạn lưu lượng tra cứu" data-org-tax-result="rate_limited">
        <p className="text-sm">
          Dịch vụ tra cứu MST VietQR đang tạm quá tải. Vui lòng thử lại sau ít phút hoặc tra cứu trực tiếp hồ sơ gốc.
        </p>
      </Callout>
    )
  }

  if (result.status === "timeout") {
    return (
      <Callout tone="warning" title="Tra cứu MST VietQR quá thời gian chờ" data-org-tax-result="timeout">
        <p className="text-sm">
          Kết nối tới VietQR không phản hồi kịp thời gian quy định. Vui lòng thử lại sau ít phút.
        </p>
      </Callout>
    )
  }

  if (result.status === "invalid_tax_code") {
    return (
      <Callout tone="warning" title="Mã số thuế không hợp lệ" data-org-tax-result="invalid_tax_code">
        <p className="text-sm">Mã số thuế cần gồm đúng 10 chữ số hoặc 13 chữ số dạng 0123456789-001.</p>
      </Callout>
    )
  }

  return (
    <Callout tone="neutral" title="Dịch vụ tra cứu MST VietQR tạm không khả dụng" data-org-tax-result="unavailable">
      <p className="text-sm">
        Không thể kết nối dịch vụ tra cứu MST lúc này. Đội ngũ kiểm duyệt có thể tiếp tục đối chiếu trực tiếp trên bản
        gốc GPKD/QĐTL.
      </p>
    </Callout>
  )
}

function DomainVerificationResultPanel({ result }: { result: DomainVerificationResult }) {
  if (result.status === "verified") {
    return (
      <Callout tone="success" title="Đã xác minh quyền sở hữu tên miền qua DNS TXT" data-org-domain-result="verified">
        <div className="min-w-0 space-y-2 text-sm">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Badge tone="brand" wrap>
              Đã xác minh
            </Badge>
            <MachineId className="text-fg">{result.txtHost}</MachineId>
          </div>
          <p>
            Tìm thấy bản ghi TXT trùng khớp trên tên miền <strong className="font-semibold">{result.domain}</strong> lúc{" "}
            <span className="tabular-nums">{formatDateTime(result.verifiedAtIso)}</span>.
          </p>
        </div>
      </Callout>
    )
  }

  if (result.status === "not_found") {
    return (
      <Callout tone="warning" title="Chưa tìm thấy bản ghi DNS TXT khớp mã" data-org-domain-result="not_found">
        <div className="min-w-0 space-y-2 text-sm">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Badge tone="warning" wrap>
              Chưa tìm thấy
            </Badge>
            <MachineId className="text-fg">{result.txtHost}</MachineId>
          </div>
          <p>
            Chưa thấy mã xác minh khớp trên bản ghi TXT của tên miền{" "}
            <strong className="font-semibold">{result.domain}</strong>. Bản ghi DNS mới tạo có thể cần 5–15 phút để cập
            nhật toàn cầu.
          </p>
        </div>
      </Callout>
    )
  }

  if (result.status === "timeout") {
    return (
      <Callout tone="warning" title="Truy vấn DNS TXT quá thời gian chờ" data-org-domain-result="timeout">
        <div className="min-w-0 space-y-2 text-sm">
          <Badge tone="warning" wrap>
            Quá thời gian chờ
          </Badge>
          <p>
            Máy chủ DNS của tên miền <strong className="font-semibold">{result.domain}</strong> không phản hồi kịp thời
            gian. Vui lòng thử lại sau ít phút.
          </p>
        </div>
      </Callout>
    )
  }

  if (result.status === "invalid_input") {
    return (
      <Callout tone="warning" title="Thông tin tên miền hoặc mã TXT chưa hợp lệ" data-org-domain-result="invalid_input">
        <p className="text-sm">
          Vui lòng kiểm tra lại tên miền công khai (ví dụ: to-chuc.vn) và mã xác minh định dạng give-verify-…
        </p>
      </Callout>
    )
  }

  return (
    <Callout tone="neutral" title="Lỗi truy vấn DNS tạm thời" data-org-domain-result="unavailable">
      <div className="min-w-0 space-y-2 text-sm">
        <Badge tone="neutral" wrap>
          Lỗi DNS tạm thời
        </Badge>
        <p>
          Hệ thống DNS đang trả lỗi tạm thời khi tra cứu <MachineId className="text-fg">{result.txtHost}</MachineId>.
          Vui lòng thử lại sau ít phút.
        </p>
      </div>
    </Callout>
  )
}

function LicenseVerificationResultPanel({
  report,
  checkedFilename,
}: {
  report: OrgLicenseVerificationReport
  checkedFilename: string | null
}) {
  return (
    <div className="space-y-4 rounded-md bg-surface p-4" data-org-license-result={report.overallStatus}>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <p className="flex min-w-0 items-center gap-2 text-sm font-semibold text-fg">
          <ShieldIcon width={16} height={16} className="shrink-0 text-primary" aria-hidden />
          <span>
            Kết quả sàng lọc ảnh GPKD / QĐTL qua DOSafe
            {checkedFilename ? ` (${checkedFilename})` : ""}
          </span>
        </p>
        <Badge
          tone={report.tone}
          wrap
          data-org-license-badge={report.overallStatus}
          data-org-license-verdict={report.dosafe?.verdict ?? "UNAVAILABLE"}
        >
          {report.badgeLabelVi}
        </Badge>
      </div>

      <Callout tone={licenseCalloutTone(report.tone)} title={report.headlineVi}>
        <p className="text-sm">{report.summaryVi}</p>
        {report.dosafe && report.dosafe.tamperRegions.length > 0 && (
          <div className="mt-2 space-y-1.5 text-sm" data-org-license-tamper-regions>
            <p className="font-medium tabular-nums">
              Phát hiện {report.dosafe.tamperRegions.length} vùng nghi vấn chỉnh sửa trên ảnh giấy phép:
            </p>
            <ul className="list-disc space-y-1 pl-5 tabular-nums">
              {report.dosafe.tamperRegions.map((region, idx) => (
                <li key={idx}>
                  Vùng #{idx + 1}: tọa độ ({Math.round(region.x)}, {Math.round(region.y)}), kích thước{" "}
                  {Math.round(region.w)}×{Math.round(region.h)}
                  {region.score !== undefined ? ` · mức nghi vấn ${formatScorePct(region.score)}` : ""}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Callout>

      <ul className="divide-y divide-border border-t border-border">
        {report.checks.map((check) => {
          const badge = LICENSE_CHECK_BADGE[check.status]
          return (
            <li key={check.key} className="space-y-1 py-3">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 text-sm font-medium text-fg">{check.labelVi}</span>
                <Badge tone={badge.tone} wrap>
                  {badge.label}
                </Badge>
              </div>
              <p className="text-sm text-muted">{check.detailVi}</p>
            </li>
          )
        })}
      </ul>

      {report.dosafe && (
        <details className="border-t border-border pt-2" data-org-license-technical-details>
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-fg select-none">
            Xem chi tiết phân tích kỹ thuật DOSafe
          </summary>
          <div className="mt-3 space-y-3 text-sm">
            <dl className="grid gap-1.5 tabular-nums sm:grid-cols-2 [&>*]:min-w-0">
              <div className="flex items-baseline justify-between gap-2">
                <dt className="text-muted">Điểm nghi vấn tổng hợp</dt>
                <dd className="font-semibold text-fg">{formatScorePct(report.dosafe.finalScore)}</dd>
              </div>
              {report.dosafe.layerScores.classical !== undefined && (
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-muted">Phân tích ảnh (Classical)</dt>
                  <dd className="font-semibold text-fg">{formatScorePct(report.dosafe.layerScores.classical)}</dd>
                </div>
              )}
              {report.dosafe.layerScores.vlmSemantic !== undefined && (
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-muted">Ngữ nghĩa văn bản (VLM)</dt>
                  <dd className="font-semibold text-fg">{formatScorePct(report.dosafe.layerScores.vlmSemantic)}</dd>
                </div>
              )}
              {report.dosafe.layerScores.ruleBased !== undefined && (
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-muted">Quy tắc định dạng</dt>
                  <dd className="font-semibold text-fg">{formatScorePct(report.dosafe.layerScores.ruleBased)}</dd>
                </div>
              )}
              {report.dosafe.layerScores.ttd !== undefined && (
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-muted">Phát hiện sửa chữ số (TTD)</dt>
                  <dd className="font-semibold text-fg">{formatScorePct(report.dosafe.layerScores.ttd)}</dd>
                </div>
              )}
            </dl>
            {report.dosafe.reasons.length > 0 && (
              <ul className="list-disc space-y-1 pl-5 text-muted">
                {report.dosafe.reasons.map((reason, idx) => (
                  <li key={idx} className="break-words">
                    {reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </details>
      )}

      <p className="text-sm text-muted tabular-nums">Sàng lọc lúc {formatDateTime(report.checkedAtIso)}</p>
    </div>
  )
}

/**
 * 3-Layer Organization Verification workbench card for `/admin/ai-screening` Tab 2
 * (DOS/Give#1021):
 * - Layer 1: VietQR Tax ID (MST) lookup + Vietnamese legal-name cross-check
 * - Layer 2A: Official domain DNS TXT (`_give-verification.<domain>`) verification + CSPRNG token generator
 * - Layer 2B: DOSafe GPKD / Quyết định thành lập forgery screening (`$0` AI Gateway spend)
 */
export function OrgVerificationCard({ fetchImpl }: OrgVerificationCardProps) {
  const headingId = useId()
  const layer1HeadingId = useId()
  const layer2aHeadingId = useId()
  const layer2bHeadingId = useId()

  // Layer 1 state
  const [taxId, setTaxId] = useState("")
  const [declaredLegalName, setDeclaredLegalName] = useState("")
  const [taxIdError, setTaxIdError] = useState<string | null>(null)
  const [taxLoading, setTaxLoading] = useState(false)
  const [taxApiError, setTaxApiError] = useState<string | null>(null)
  const [taxResult, setTaxResult] = useState<TaxLookupResult | null>(null)
  const taxInputRef = useRef<HTMLInputElement>(null)
  const taxAbortRef = useRef<AbortController | null>(null)
  const taxSeqRef = useRef(0)

  // Layer 2A state
  const [domain, setDomain] = useState("")
  const [expectedDomainToken, setExpectedDomainToken] = useState("")
  const [domainError, setDomainError] = useState<string | null>(null)
  const [tokenError, setTokenError] = useState<string | null>(null)
  const [tokenGenerating, setTokenGenerating] = useState(false)
  const [domainChecking, setDomainChecking] = useState(false)
  const [domainApiError, setDomainApiError] = useState<string | null>(null)
  const [generatedTxt, setGeneratedTxt] = useState<GeneratedTxtInstruction | null>(null)
  const [domainResult, setDomainResult] = useState<DomainVerificationResult | null>(null)
  const domainInputRef = useRef<HTMLInputElement>(null)
  const tokenInputRef = useRef<HTMLInputElement>(null)
  const domainAbortRef = useRef<AbortController | null>(null)
  const domainSeqRef = useRef(0)

  // Layer 2B state
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [licenseChecking, setLicenseChecking] = useState(false)
  const [licenseError, setLicenseError] = useState<string | null>(null)
  const [licenseReport, setLicenseReport] = useState<OrgLicenseVerificationReport | null>(null)
  const [checkedLicenseFilename, setCheckedLicenseFilename] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const licenseSubmitBtnRef = useRef<HTMLButtonElement>(null)
  const previewUrlRef = useRef<string | null>(null)
  const licenseAbortRef = useRef<AbortController | null>(null)
  const licenseSeqRef = useRef(0)

  // Single centralized polite status announcer (avoids duplicate screen-reader speech with role="alert")
  const [statusAnnouncement, setStatusAnnouncement] = useState("")

  const revokePreview = useCallback(() => {
    if (previewUrlRef.current) {
      try {
        URL.revokeObjectURL(previewUrlRef.current)
      } catch {
        // Ignore already-revoked object URLs.
      }
      previewUrlRef.current = null
    }
  }, [])

  useEffect(() => {
    return () => {
      taxSeqRef.current += 1
      domainSeqRef.current += 1
      licenseSeqRef.current += 1
      taxAbortRef.current?.abort()
      domainAbortRef.current?.abort()
      licenseAbortRef.current?.abort()
      revokePreview()
    }
  }, [revokePreview])

  const activeFetch = fetchImpl ?? fetch

  const liveNameComparison = useMemo<OrgLegalNameComparison | null>(() => {
    if (!taxResult || taxResult.status !== "found") return null
    const trimmed = declaredLegalName.trim()
    if (!trimmed) return null
    return compareOrgLegalName(trimmed, taxResult.snapshot.officialName)
  }, [declaredLegalName, taxResult])

  // Layer 1 handler: MST lookup + legal-name cross-check
  const handleTaxLookupSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (taxLoading) return

    const normalized = normalizeVietnameseTaxCode(taxId)
    if (!normalized) {
      setTaxIdError("Mã số thuế không hợp lệ (cần đúng 10 chữ số hoặc 13 chữ số dạng 0123456789-001).")
      taxInputRef.current?.focus()
      return
    }

    taxAbortRef.current?.abort()
    const reqId = ++taxSeqRef.current
    const controller = new AbortController()
    taxAbortRef.current = controller

    setTaxIdError(null)
    setTaxApiError(null)
    setTaxResult(null)
    setTaxLoading(true)

    try {
      const res = await activeFetch("/api/admin/org-verification/check", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "check",
          taxId: normalized,
          ...(declaredLegalName.trim() ? { declaredLegalName: declaredLegalName.trim() } : {}),
        }),
        signal: controller.signal,
      })

      let rawBody: unknown = null
      try {
        rawBody = await res.json()
      } catch {
        rawBody = null
      }

      if (reqId !== taxSeqRef.current || controller.signal.aborted) return

      if (!res.ok) {
        setTaxApiError(
          extractApiError(rawBody, res.status, "Không thể tra cứu mã số thuế lúc này. Vui lòng thử lại sau.")
        )
        return
      }

      const parsed = CheckResponseSchema.safeParse(rawBody)
      if (!parsed.success || !parsed.data.taxLookup) {
        setTaxApiError("Phản hồi tra cứu MST không đúng định dạng. Vui lòng thử lại.")
        return
      }

      setTaxResult(parsed.data.taxLookup)
      setStatusAnnouncement(
        parsed.data.taxLookup.status === "found"
          ? `Đã tìm thấy thông tin doanh nghiệp cho MST ${parsed.data.taxLookup.snapshot.taxCode}.`
          : "Đã hoàn tất tra cứu mã số thuế."
      )
    } catch (error: unknown) {
      if (reqId !== taxSeqRef.current || controller.signal.aborted || isAbortError(error)) return
      setTaxApiError("Không thể kết nối máy chủ xác minh MST. Vui lòng thử lại sau.")
    } finally {
      if (reqId === taxSeqRef.current) {
        setTaxLoading(false)
        if (taxAbortRef.current === controller) taxAbortRef.current = null
      }
    }
  }

  // Layer 2A helper: generate CSPRNG DNS TXT token
  const handleGenerateTxtToken = async () => {
    if (tokenGenerating || domainChecking) return

    const normalizedDomain = normalizeOfficialDomain(domain)
    const txtHost = normalizedDomain ? buildDomainVerificationTxtHost(normalizedDomain) : null
    if (!normalizedDomain || !txtHost) {
      setDomainError("Tên miền chính thức không hợp lệ (ví dụ: to-chuc.vn, không gồm https:// hay đường dẫn).")
      domainInputRef.current?.focus()
      return
    }

    domainAbortRef.current?.abort()
    const reqId = ++domainSeqRef.current
    const controller = new AbortController()
    domainAbortRef.current = controller

    setDomainError(null)
    setTokenError(null)
    setDomainApiError(null)
    setDomainResult(null)
    setTokenGenerating(true)

    try {
      const res = await activeFetch("/api/admin/org-verification/check", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "generate_token",
          domain: normalizedDomain,
        }),
        signal: controller.signal,
      })

      let rawBody: unknown = null
      try {
        rawBody = await res.json()
      } catch {
        rawBody = null
      }

      if (reqId !== domainSeqRef.current || controller.signal.aborted) return

      if (!res.ok) {
        setDomainApiError(extractApiError(rawBody, res.status, "Không thể tạo mã DNS TXT lúc này. Vui lòng thử lại."))
        return
      }

      const parsed = GenerateTokenResponseSchema.safeParse(rawBody)
      if (!parsed.success) {
        setDomainApiError("Phản hồi tạo mã DNS TXT không đúng định dạng. Vui lòng thử lại.")
        return
      }

      setDomain(parsed.data.domain)
      setExpectedDomainToken(parsed.data.token)
      setGeneratedTxt(parsed.data)
      setStatusAnnouncement(`Đã tạo mã xác minh DNS TXT mới cho tên miền ${parsed.data.domain}.`)
    } catch (error: unknown) {
      if (reqId !== domainSeqRef.current || controller.signal.aborted || isAbortError(error)) return
      setDomainApiError("Không thể kết nối máy chủ tạo mã DNS TXT. Vui lòng thử lại sau.")
    } finally {
      if (reqId === domainSeqRef.current) {
        setTokenGenerating(false)
        if (domainAbortRef.current === controller) domainAbortRef.current = null
      }
    }
  }

  // Layer 2A submit: live DNS TXT verification
  const handleDomainCheckSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (domainChecking || tokenGenerating) return

    const normalizedDomain = normalizeOfficialDomain(domain)
    const txtHost = normalizedDomain ? buildDomainVerificationTxtHost(normalizedDomain) : null
    if (!normalizedDomain || !txtHost) {
      setDomainError("Tên miền chính thức không hợp lệ (ví dụ: to-chuc.vn, không gồm https:// hay đường dẫn).")
      domainInputRef.current?.focus()
      return
    }

    const trimmedToken = expectedDomainToken.trim()
    if (!isValidDomainVerificationToken(trimmedToken)) {
      setTokenError(
        "Mã xác minh DNS TXT cần đúng định dạng give-verify-<32 ký tự hex>. Bấm Tạo mã TXT mới nếu chưa có."
      )
      tokenInputRef.current?.focus()
      return
    }

    domainAbortRef.current?.abort()
    const reqId = ++domainSeqRef.current
    const controller = new AbortController()
    domainAbortRef.current = controller

    setDomainError(null)
    setTokenError(null)
    setDomainApiError(null)
    setDomainResult(null)
    setDomainChecking(true)

    try {
      const res = await activeFetch("/api/admin/org-verification/check", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "check",
          domain: normalizedDomain,
          expectedDomainToken: trimmedToken,
        }),
        signal: controller.signal,
      })

      let rawBody: unknown = null
      try {
        rawBody = await res.json()
      } catch {
        rawBody = null
      }

      if (reqId !== domainSeqRef.current || controller.signal.aborted) return

      if (!res.ok) {
        setDomainApiError(extractApiError(rawBody, res.status, "Không thể kiểm tra bản ghi DNS TXT lúc này."))
        return
      }

      const parsed = CheckResponseSchema.safeParse(rawBody)
      if (!parsed.success || !parsed.data.domainVerification) {
        setDomainApiError("Phản hồi kiểm tra DNS TXT không đúng định dạng. Vui lòng thử lại.")
        return
      }

      setDomainResult(parsed.data.domainVerification)
      setStatusAnnouncement(
        parsed.data.domainVerification.status === "verified"
          ? `Đã xác minh thành công tên miền ${parsed.data.domainVerification.domain} qua DNS TXT.`
          : "Đã hoàn tất kiểm tra bản ghi DNS TXT."
      )
    } catch (error: unknown) {
      if (reqId !== domainSeqRef.current || controller.signal.aborted || isAbortError(error)) return
      setDomainApiError("Không thể kết nối máy chủ kiểm tra DNS TXT. Vui lòng thử lại sau.")
    } finally {
      if (reqId === domainSeqRef.current) {
        setDomainChecking(false)
        if (domainAbortRef.current === controller) domainAbortRef.current = null
      }
    }
  }

  // Layer 2B file selection & DOSafe GPKD check
  const handleSelectLicenseFile = useCallback(
    (file: File | null) => {
      if (!file) return

      // Cancel any in-flight Layer 2B check immediately so a stale verdict can NEVER render for a newly selected file.
      if (licenseAbortRef.current) {
        licenseSeqRef.current += 1
        licenseAbortRef.current.abort()
        licenseAbortRef.current = null
        setLicenseChecking(false)
      }

      setLicenseError(null)
      setLicenseReport(null)
      setCheckedLicenseFilename(null)

      const clearSelection = () => {
        revokePreview()
        setPreviewUrl(null)
        setSelectedFile(null)
        if (fileInputRef.current) fileInputRef.current.value = ""
      }

      if (file.size <= 0) {
        clearSelection()
        setLicenseError("Tệp ảnh giấy phép trống (0 byte). Vui lòng chọn ảnh hợp lệ.")
        return
      }
      if (file.size > ORG_LICENSE_MAX_UPLOAD_BYTES) {
        clearSelection()
        setLicenseError("Ảnh giấy phép vượt quá giới hạn tối đa 4 MB. Vui lòng nén hoặc chụp gọn ảnh rồi thử lại.")
        return
      }
      if (file.type && !ALLOWED_LICENSE_MIMES.has(file.type.toLowerCase())) {
        clearSelection()
        setLicenseError("Chỉ hỗ trợ ảnh giấy phép định dạng JPEG, PNG hoặc WebP.")
        return
      }

      revokePreview()
      const nextUrl = URL.createObjectURL(file)
      previewUrlRef.current = nextUrl
      setPreviewUrl(nextUrl)
      setSelectedFile(file)
      setStatusAnnouncement(`Đã chọn ảnh giấy phép ${file.name}.`)
    },
    [revokePreview]
  )

  const handleLicenseFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    handleSelectLicenseFile(event.target.files?.[0] ?? null)
  }

  const handleLicenseDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (!isDragging) setIsDragging(true)
  }

  const handleLicenseDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setIsDragging(false)
    }
  }

  const handleLicenseDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragging(false)
    const files = event.dataTransfer?.files
    const file = files?.[0] ?? null
    if (!file) return
    if (fileInputRef.current && files) {
      try {
        fileInputRef.current.files = files
      } catch {
        // Fallback: `selectedFile` state supplies the dropped file on submit.
      }
    }
    handleSelectLicenseFile(file)
  }

  const handleCancelLicenseCheck = () => {
    licenseSeqRef.current += 1
    licenseAbortRef.current?.abort()
    licenseAbortRef.current = null
    setLicenseChecking(false)
    setStatusAnnouncement("Đã hủy kiểm tra ảnh giấy phép qua DOSafe.")
    licenseSubmitBtnRef.current?.focus()
  }

  const handleLicenseSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (licenseChecking) return

    if (!selectedFile) {
      setLicenseError(
        "Vui lòng chọn ảnh GPKD hoặc Quyết định thành lập (JPEG, PNG hoặc WebP ≤ 4 MB) trước khi kiểm tra."
      )
      fileInputRef.current?.focus()
      return
    }

    licenseAbortRef.current?.abort()
    const reqId = ++licenseSeqRef.current
    const controller = new AbortController()
    licenseAbortRef.current = controller
    const submittedFilename = selectedFile.name

    setLicenseError(null)
    setLicenseReport(null)
    setCheckedLicenseFilename(null)
    setLicenseChecking(true)

    const formData = new FormData()
    formData.append("file", selectedFile, selectedFile.name)

    try {
      const res = await activeFetch("/api/admin/org-verification/verify-license", {
        method: "POST",
        body: formData,
        signal: controller.signal,
      })

      let rawBody: unknown = null
      try {
        rawBody = await res.json()
      } catch {
        rawBody = null
      }

      if (reqId !== licenseSeqRef.current || controller.signal.aborted) return

      if (!res.ok) {
        setLicenseError(
          extractApiError(
            rawBody,
            res.status,
            "Không thể kiểm tra ảnh giấy phép lúc này. Vui lòng đối chiếu trực tiếp bản gốc."
          )
        )
        return
      }

      const parsed = VerifyLicenseResponseSchema.safeParse(rawBody)
      if (!parsed.success) {
        setLicenseError("Phản hồi kiểm tra ảnh giấy phép không đúng định dạng. Vui lòng thử lại.")
        return
      }

      setCheckedLicenseFilename(submittedFilename)
      setLicenseReport(parsed.data.report)
      setStatusAnnouncement(`Hoàn tất kiểm tra ảnh GPKD qua DOSafe: ${parsed.data.report.badgeLabelVi}.`)
    } catch (error: unknown) {
      if (reqId !== licenseSeqRef.current || controller.signal.aborted || isAbortError(error)) return
      setLicenseError("Không thể kết nối máy chủ sàng lọc ảnh giấy phép DOSafe. Vui lòng thử lại sau.")
    } finally {
      if (reqId === licenseSeqRef.current) {
        setLicenseChecking(false)
        if (licenseAbortRef.current === controller) licenseAbortRef.current = null
      }
    }
  }

  const licenseDescribedBy = [
    "org-verify-license-hint",
    "org-verify-license-info",
    licenseError ? "org-verify-license-error" : null,
  ]
    .filter(Boolean)
    .join(" ")

  return (
    <section aria-labelledby={headingId} className="space-y-6 card p-4 sm:p-6" data-org-verification-card>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id={headingId} className="text-h2">
            Xác minh pháp nhân tổ chức (MST · Tên miền · GPKD)
          </h2>
          <InfoTip label="Cách hoạt động của bộ xác minh pháp nhân 3 lớp và lưu ý pháp lý" variant="info">
            Công cụ đối chiếu 3 lớp độc lập: (1) Tra cứu MST qua VietQR &amp; so khớp tên pháp lý, (2) Xác minh quyền sở
            hữu tên miền qua bản ghi DNS TXT, và (3) Sàng lọc dấu hiệu chỉnh sửa ảnh GPKD/QĐTL qua DOSafe (không lưu
            ảnh, $0 chi phí AI Gateway). {ORG_VERIFICATION_DISCLAIMER_VI}
          </InfoTip>
        </div>
        <p className="max-w-[68ch] text-sm text-muted">
          Đối chiếu nhanh tư cách pháp nhân cho tổ chức gây quỹ trước khi duyệt 4 mắt.
        </p>
      </div>

      {/* Layer 1: VietQR MST Lookup + Legal Name Comparison */}
      <div className="space-y-4 border-t border-border pt-6">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 id={layer1HeadingId} className="text-h3">
            Lớp 1 — Tra cứu MST VietQR &amp; đối chiếu tên pháp lý
          </h3>
          <Badge tone="neutral" wrap>
            VietQR Business API
          </Badge>
        </div>

        <form
          aria-labelledby={layer1HeadingId}
          className="max-w-160 space-y-4"
          noValidate
          onSubmit={(event) => void handleTaxLookupSubmit(event)}
        >
          <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
            <Field
              htmlFor="org-verify-tax-id"
              label="Mã số thuế (MST)"
              hint="10 chữ số hoặc 13 chữ số chi nhánh (0123456789-001)."
              hintId="org-verify-tax-id-hint"
              error={taxIdError}
              info="Hệ thống chuẩn hóa dấu gạch nối và khoảng trắng rồi tra cứu trực tiếp qua API công khai VietQR Business."
              infoLabel="Cách chuẩn hóa và tra cứu mã số thuế VietQR"
            >
              <input
                ref={taxInputRef}
                id="org-verify-tax-id"
                name="taxId"
                type="text"
                inputMode="text"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={32}
                value={taxId}
                onChange={(event) => {
                  setTaxId(event.target.value)
                  if (taxIdError) setTaxIdError(null)
                  if (taxAbortRef.current) {
                    taxSeqRef.current += 1
                    taxAbortRef.current.abort()
                    taxAbortRef.current = null
                    setTaxLoading(false)
                  }
                  setTaxApiError(null)
                  setTaxResult(null)
                }}
                aria-describedby="org-verify-tax-id-hint"
                placeholder="Ví dụ: 0101234567"
                className="field tabular-nums"
              />
            </Field>

            <Field
              htmlFor="org-verify-legal-name"
              label="Tên pháp lý khai báo (tùy chọn)"
              hint="Nhập để tự động đối chiếu mức độ khớp tên."
              hintId="org-verify-legal-name-hint"
              info="Tự động bỏ qua khác biệt dấu tiếng Việt và chữ viết tắt loại hình (CTY TNHH, CTY CP, MTV, HTX) để so khớp tên cốt lõi."
              infoLabel="Cách đối chiếu tên pháp lý tổ chức"
            >
              <input
                id="org-verify-legal-name"
                name="declaredLegalName"
                type="text"
                autoComplete="off"
                maxLength={300}
                value={declaredLegalName}
                onChange={(event) => setDeclaredLegalName(event.target.value)}
                aria-describedby="org-verify-legal-name-hint"
                placeholder="Ví dụ: Công ty TNHH Xã hội Ánh Sáng"
                className="field"
              />
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" variant="secondary" className="min-h-11" disabled={taxLoading}>
              {taxLoading ? "Đang tra cứu MST VietQR…" : "Tra cứu MST & đối chiếu tên"}
            </Button>
          </div>
        </form>

        <div className="max-w-160 space-y-3">
          {taxApiError && (
            <Callout tone="danger" role="alert" data-org-tax-error>
              <p className="text-sm">{taxApiError}</p>
            </Callout>
          )}
          {taxResult && <TaxLookupResultPanel result={taxResult} liveNameComparison={liveNameComparison} />}
        </div>
      </div>

      {/* Layer 2A: Official Domain DNS TXT Verification */}
      <div className="space-y-4 border-t border-border pt-6">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 id={layer2aHeadingId} className="text-h3">
            Lớp 2A — Xác minh tên miền chính thức (DNS TXT)
          </h3>
          <Badge tone="neutral" wrap>
            DNS TXT
          </Badge>
        </div>

        <form
          aria-labelledby={layer2aHeadingId}
          className="max-w-160 space-y-4"
          noValidate
          onSubmit={(event) => void handleDomainCheckSubmit(event)}
        >
          <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
            <Field
              htmlFor="org-verify-domain"
              label="Tên miền chính thức"
              hint="Chỉ nhập tên miền công khai (không gồm https://)."
              hintId="org-verify-domain-hint"
              error={domainError}
              info="Hệ thống kiểm tra bản ghi TXT tại _give-verification.<tên-miền> để xác nhận tổ chức thực sự kiểm soát tên miền công khai."
              infoLabel="Cách xác minh quyền sở hữu tên miền qua DNS TXT"
            >
              <input
                ref={domainInputRef}
                id="org-verify-domain"
                name="domain"
                type="text"
                inputMode="url"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={253}
                value={domain}
                onChange={(event) => {
                  const nextValue = event.target.value
                  setDomain(nextValue)
                  if (domainError) setDomainError(null)
                  if (domainAbortRef.current) {
                    domainSeqRef.current += 1
                    domainAbortRef.current.abort()
                    domainAbortRef.current = null
                    setTokenGenerating(false)
                    setDomainChecking(false)
                  }
                  const normalizedNext = normalizeOfficialDomain(nextValue)
                  if (generatedTxt && normalizedNext !== generatedTxt.domain) {
                    setGeneratedTxt(null)
                  }
                  setDomainResult(null)
                }}
                aria-describedby="org-verify-domain-hint"
                placeholder="Ví dụ: quyanhsang.org.vn"
                className="field"
              />
            </Field>

            <Field
              htmlFor="org-verify-domain-token"
              label="Mã xác minh DNS TXT"
              hint="Định dạng give-verify-<32 ký tự hex>."
              hintId="org-verify-domain-token-hint"
              error={tokenError}
              info="Bấm Tạo mã TXT mới để sinh mã ngẫu nhiên an toàn (CSPRNG) gửi cho tổ chức gắn lên bản ghi DNS, sau đó bấm Kiểm tra DNS TXT."
              infoLabel="Hướng dẫn tạo và sử dụng mã xác minh DNS TXT"
            >
              <input
                ref={tokenInputRef}
                id="org-verify-domain-token"
                name="expectedDomainToken"
                type="text"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={128}
                value={expectedDomainToken}
                onChange={(event) => {
                  const nextToken = event.target.value
                  setExpectedDomainToken(nextToken)
                  if (tokenError) setTokenError(null)
                  if (generatedTxt && nextToken.trim() !== generatedTxt.token) {
                    setGeneratedTxt(null)
                  }
                  setDomainResult(null)
                }}
                aria-describedby="org-verify-domain-token-hint"
                placeholder="give-verify-..."
                className="field"
              />
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="secondary"
              className="min-h-11"
              disabled={tokenGenerating || domainChecking}
              onClick={() => void handleGenerateTxtToken()}
              data-org-generate-txt-btn
            >
              {tokenGenerating ? "Đang tạo mã TXT…" : "Tạo mã TXT mới"}
            </Button>
            <Button
              type="submit"
              variant="secondary"
              className="min-h-11"
              disabled={domainChecking || tokenGenerating}
              data-org-check-dns-btn
            >
              {domainChecking ? "Đang kiểm tra DNS TXT…" : "Kiểm tra DNS TXT"}
            </Button>
          </div>
        </form>

        {generatedTxt && (
          <div className="max-w-160 space-y-3 rounded-md bg-surface p-4" data-org-generated-txt>
            <p className="text-sm font-semibold text-fg">Hướng dẫn gửi tổ chức cấu hình bản ghi DNS TXT (loại TXT):</p>
            <dl className="space-y-3 text-sm">
              <div className="space-y-1">
                <dt className="text-muted">Tên bản ghi (Host / Name)</dt>
                <dd className="flex flex-wrap items-center justify-between gap-2">
                  <MachineId className="text-fg">{generatedTxt.recordName}</MachineId>
                  <CopyButton value={generatedTxt.recordName} name="tên bản ghi DNS TXT" className="min-h-11" />
                </dd>
              </div>
              <div className="space-y-1">
                <dt className="text-muted">Giá trị bản ghi (Value)</dt>
                <dd className="flex flex-wrap items-center justify-between gap-2">
                  <MachineId className="text-fg">{generatedTxt.token}</MachineId>
                  <CopyButton value={generatedTxt.token} name="giá trị mã DNS TXT" className="min-h-11" />
                </dd>
              </div>
            </dl>
          </div>
        )}

        <div className="max-w-160 space-y-3">
          {domainApiError && (
            <Callout tone="danger" role="alert" data-org-domain-error>
              <p className="text-sm">{domainApiError}</p>
            </Callout>
          )}
          {domainResult && <DomainVerificationResultPanel result={domainResult} />}
        </div>
      </div>

      {/* Layer 2B: DOSafe GPKD / QĐTL Forgery Screening */}
      <div className="space-y-4 border-t border-border pt-6">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 id={layer2bHeadingId} className="text-h3">
            Lớp 2B — Kiểm tra giả mạo ảnh GPKD / Quyết định thành lập (DOSafe)
          </h3>
          <Badge tone="neutral" wrap>
            JPEG · PNG · WebP · ≤ 4 MB
          </Badge>
        </div>

        <form
          aria-labelledby={layer2bHeadingId}
          className="max-w-160 space-y-4"
          noValidate
          onSubmit={(event) => void handleLicenseSubmit(event)}
        >
          <div>
            <div className="mb-2 flex items-center gap-1.5">
              <label htmlFor="org-verify-license-file" className="label mb-0">
                Ảnh GPKD / Quyết định thành lập
              </label>
              <InfoTip
                id="org-verify-license-info"
                label="Cách DOSafe kiểm tra tính toàn vẹn ảnh giấy phép"
                variant="info"
              >
                Ảnh được xác thực định dạng theo magic bytes trong bộ nhớ, gửi sàng lọc chỉnh sửa qua DOSafe với tên tệp
                chuẩn hóa và không lưu bản gốc lên máy chủ ($0 chi phí AI Gateway).
              </InfoTip>
            </div>

            <div
              data-org-license-dropzone
              data-dragging={isDragging ? "true" : "false"}
              onDragOver={handleLicenseDragOver}
              onDragLeave={handleLicenseDragLeave}
              onDrop={handleLicenseDrop}
              className={cn(
                "rounded-md p-4 transition-colors duration-150 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary motion-reduce:transition-none sm:p-6",
                isDragging ? "bg-primary-soft" : "bg-surface"
              )}
            >
              <input
                ref={fileInputRef}
                id="org-verify-license-file"
                name="file"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                aria-invalid={licenseError ? true : undefined}
                aria-describedby={licenseDescribedBy}
                onChange={handleLicenseFileChange}
              />

              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  {previewUrl && selectedFile && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={previewUrl}
                      alt={`Xem trước ảnh giấy phép ${selectedFile.name}`}
                      className="size-14 shrink-0 rounded bg-bg object-cover"
                    />
                  )}
                  <div className="min-w-0 space-y-1">
                    <p className="font-semibold break-words text-fg" data-org-selected-license={selectedFile?.name}>
                      {isDragging
                        ? "Thả ảnh giấy phép (.jpg, .png, .webp) vào đây"
                        : selectedFile
                          ? `${selectedFile.name} (${formatBytesVi(selectedFile.size)})`
                          : "Kéo thả hoặc chọn ảnh chụp GPKD / Quyết định thành lập"}
                    </p>
                    <p id="org-verify-license-hint" className="text-sm text-muted">
                      Xử lý trong bộ nhớ, không lưu ảnh lên máy chủ · hỗ trợ JPEG, PNG, WebP tối đa 4 MB.
                    </p>
                  </div>
                </div>

                <label
                  htmlFor="org-verify-license-file"
                  className={cn(buttonClass({ variant: "secondary", size: "md" }), "min-h-11 shrink-0 cursor-pointer")}
                >
                  {selectedFile ? "Đổi ảnh khác" : "Chọn ảnh giấy phép"}
                </label>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              ref={licenseSubmitBtnRef}
              type="submit"
              variant="secondary"
              className="min-h-11"
              disabled={licenseChecking}
              data-org-verify-license-btn
            >
              <SparkIcon width={20} height={20} aria-hidden />
              <span>{licenseChecking ? "Đang kiểm tra ảnh GPKD qua DOSafe…" : "Kiểm tra ảnh GPKD qua DOSafe"}</span>
            </Button>

            {licenseChecking && (
              <Button type="button" variant="ghost" className="min-h-11" onClick={handleCancelLicenseCheck}>
                Hủy kiểm tra
              </Button>
            )}
          </div>
        </form>

        <div className="max-w-160 space-y-3">
          {licenseError && (
            <Callout id="org-verify-license-error" tone="danger" role="alert" data-org-license-error>
              <p className="text-sm">{licenseError}</p>
            </Callout>
          )}
          {licenseReport && (
            <LicenseVerificationResultPanel report={licenseReport} checkedFilename={checkedLicenseFilename} />
          )}
        </div>
      </div>

      {/* Explicit honest four-eyes moderation note */}
      <div className="border-t border-border pt-4" data-org-verification-disclaimer>
        <p className="max-w-[68ch] text-sm text-muted">
          <strong className="font-semibold text-fg">Lưu ý kiểm duyệt 4 mắt: </strong>
          Các lớp xác minh tự động trên chỉ hỗ trợ quy trình rà soát 4 mắt (four-eyes), không tự động phê duyệt hay thay
          thế đối chiếu bản gốc và xác nhận cuối cùng của nhân sự kiểm duyệt.
        </p>
      </div>

      <p className="sr-only" role="status" aria-live="polite" data-org-verification-live>
        {statusAnnouncement}
      </p>
    </section>
  )
}
