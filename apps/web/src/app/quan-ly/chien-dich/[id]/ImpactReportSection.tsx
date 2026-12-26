"use client"

import dynamic from "next/dynamic"
import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"

import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { InfoTip } from "@/components/ui/InfoTip"
import type { CampaignStatus, CampaignType } from "@/lib/campaigns"
import type { ClosingImpactLedgerSnapshot, ClosingImpactMilestoneRef } from "@/lib/closing-impact-assistant"
import type { ActionResult } from "@/lib/errors"
import { formatDateTime } from "@/lib/format"
import { detectTextPiiKinds, formatPiiKindLabels, isLikelyVnIntlPhoneDigits, type PiiKind } from "@/lib/pii-guard"
import {
  canEditImpactReport,
  IMPACT_HIGHLIGHT_FIELD_MAX,
  IMPACT_HIGHLIGHTS_MAX,
  IMPACT_SUMMARY_MAX,
  type CampaignImpactReport,
  type ImpactHighlight,
} from "@/lib/transparency"
import { cn } from "@/lib/utils"

import { LazyClosingImpactAssistant } from "./LazyOrganizerCoaches"

const LazyMarkdown = dynamic(() => import("@/components/Markdown").then((mod) => mod.Markdown), {
  ssr: false,
  loading: () => (
    <p data-markdown-loading className="text-sm text-muted">
      Đang tải bản xem trước…
    </p>
  ),
})

type LoadableWithPreload = {
  preload?: () => Promise<unknown>
  render?: { preload?: () => Promise<unknown> }
}

export function preloadImpactMarkdown(): Promise<unknown> {
  if (typeof window === "undefined") return Promise.resolve()
  const target = LazyMarkdown as unknown as LoadableWithPreload | null | undefined
  const loadablePreload = Promise.resolve().then(() => {
    if (typeof target?.preload === "function") return target.preload()
    if (typeof target?.render?.preload === "function") return target.render.preload()
    return undefined
  })
  return Promise.all([import("@/components/Markdown").catch(() => {}), loadablePreload.catch(() => {})])
}

export class ImpactMarkdownErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  override state = { hasError: false }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true }
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          data-impact-markdown-error
          className="rounded-md border border-border bg-surface p-3 text-sm text-muted"
        >
          Không thể tải bản xem trước Markdown — hãy tải lại trang.
        </div>
      )
    }
    return this.props.children
  }
}

type SaveImpactReportAction = (state: ActionResult, formData: FormData) => Promise<ActionResult>

interface HighlightRow extends ImpactHighlight {
  key: number
}

export interface ImpactReportFieldPiiMatch {
  readonly fieldKey: string
  readonly fieldLabel: string
  readonly kinds: readonly PiiKind[]
}

export interface StarterHighlightChip {
  readonly id: string
  readonly label: string
  readonly valuePlaceholder: string
}

const GIVE_DISBURSED_CHIP_LABEL = "Tổng số tiền đã giải ngân"
const BARE_VND_AMOUNT_RE = /^[1-9]\d{8,11}$/

function isBareDisbursedVndAmount(label: string, value: string): boolean {
  if (label.trim() !== GIVE_DISBURSED_CHIP_LABEL) return false
  const trimmed = value.trim()
  return BARE_VND_AMOUNT_RE.test(trimmed) && !isLikelyVnIntlPhoneDigits(trimmed)
}

/**
 * 4 plain-Vietnamese 1-tap starter highlight chips per campaign type
 * (Give v89B, DOS/Give#1237). 100% browser-local, 0 DB queries, $0 AI spend.
 */
export const STARTER_HIGHLIGHT_CHIPS: Record<CampaignType, readonly StarterHighlightChip[]> = {
  give: [
    { id: "give-beneficiaries", label: "Số người thụ hưởng", valuePlaceholder: "Ví dụ: 120 em học sinh" },
    { id: "give-items", label: "Phần quà / vật tư đã trao", valuePlaceholder: "Ví dụ: 250 phần quà" },
    { id: "give-disbursed", label: GIVE_DISBURSED_CHIP_LABEL, valuePlaceholder: "Ví dụ: 50.000.000 ₫" },
    { id: "give-locations", label: "Điểm tiếp nhận hoàn thành", valuePlaceholder: "Ví dụ: 3 điểm trường" },
  ],
  back: [
    { id: "back-backers", label: "Số người đồng hành", valuePlaceholder: "Ví dụ: 85 người" },
    { id: "back-deliverables", label: "Sản phẩm đã bàn giao", valuePlaceholder: "Ví dụ: 120 bản in" },
    { id: "back-milestones", label: "Mốc tiến độ hoàn thành", valuePlaceholder: "Ví dụ: 4/4 mốc" },
    { id: "back-timeline", label: "Thời gian hoàn thiện", valuePlaceholder: "Ví dụ: 60 ngày" },
  ],
} as const

/**
 * Scans `summary` and every highlight `label`/`value` using Give's shared
 * browser-local Decree 13/2023 PII detector (`detectTextPiiKinds`).
 * Rows labeled with the `give-disbursed` chip (`Tổng số tiền đã giải ngân`)
 * treat bare 9–12 digit non-zero-prefixed values as VND amounts (DOS/Give#1247).
 */
export function detectImpactReportPii(
  summary: string,
  highlights: readonly Pick<ImpactHighlight, "label" | "value">[]
): ImpactReportFieldPiiMatch[] {
  const matches: ImpactReportFieldPiiMatch[] = []
  const summaryKinds = detectTextPiiKinds(summary)
  if (summaryKinds.length > 0) {
    matches.push({
      fieldKey: "summary",
      fieldLabel: "Nội dung báo cáo tổng kết",
      kinds: summaryKinds,
    })
  }
  highlights.forEach((item, idx) => {
    const rowNum = idx + 1
    const labelKinds = detectTextPiiKinds(item.label)
    if (labelKinds.length > 0) {
      matches.push({
        fieldKey: `highlight-label-${rowNum}`,
        fieldLabel: `Chỉ số nổi bật #${rowNum} (Tiêu đề)`,
        kinds: labelKinds,
      })
    }
    const valueKinds = isBareDisbursedVndAmount(item.label, item.value) ? [] : detectTextPiiKinds(item.value)
    if (valueKinds.length > 0) {
      matches.push({
        fieldKey: `highlight-value-${rowNum}`,
        fieldLabel: `Chỉ số nổi bật #${rowNum} (Giá trị)`,
        kinds: valueKinds,
      })
    }
  })
  return matches
}

function initialRows(highlights: readonly ImpactHighlight[]): HighlightRow[] {
  if (highlights.length === 0) return [{ key: 1, label: "", value: "" }]
  return highlights.map((item, idx) => ({ key: idx + 1, label: item.label, value: item.value }))
}

export interface ImpactReportSectionProps {
  campaignStatus: CampaignStatus
  report: CampaignImpactReport | null
  action: SaveImpactReportAction
  /** Campaign metadata for ClosingImpactAssistant (Give v32A Phase 2, DOS/Give#664). */
  campaignId?: string
  campaignTitle?: string
  campaignSlug?: string
  campaignType?: CampaignType
  /** Whether the viewer is the owning organizer (`true`) or an accepted `#264` editor (`false`). */
  isOwner?: boolean
  /** Whitelisted public ledger snapshot (owner-only; strictly `null` for `#264` editors). */
  ledgerSnapshot?: ClosingImpactLedgerSnapshot | null
  /** Non-sensitive milestone metadata for local proof matching & thank-you summary. */
  milestones?: readonly ClosingImpactMilestoneRef[]
  /** Canonical site origin for shareable thank-you links. */
  origin?: string | null
  /** Optional fetch implementation override for unit tests. */
  fetchImpl?: typeof fetch
}

/**
 * Closing Impact Report editor inside `/quan-ly/chien-dich/[id]` (DOS/Give#314,
 * enhanced with Give v32A Phase 2 ClosingImpactAssistant in DOS/Give#664).
 *
 * Accessible to both the owning organizer and accepted co-organizer editors
 * (#264 narrative scope) when the campaign is in `closed`, `succeeded`, or
 * `settling`. Uses Give's safe `<Markdown>` component for preview (no raw HTML).
 */
export function ImpactReportSection({
  campaignStatus,
  report,
  action,
  campaignId,
  campaignTitle = "",
  campaignSlug = "",
  campaignType = "give",
  isOwner = true,
  ledgerSnapshot = null,
  milestones,
  origin,
  fetchImpl,
}: ImpactReportSectionProps) {
  const editable = canEditImpactReport(campaignStatus)
  const published = report?.published_at !== null && report?.published_at !== undefined
  const effectiveCampaignId = campaignId ?? report?.campaign_id

  const [summary, setSummary] = useState(report?.summary ?? "")
  const [rows, setRows] = useState<HighlightRow[]>(() => initialRows(report?.highlights ?? []))
  const nextKeyRef = useRef((report?.highlights.length ?? 1) + 2)
  const [previewMode, setPreviewMode] = useState(false)
  const [isComposing, setIsComposing] = useState(false)
  const lastSyncedRef = useRef<string | null>(report?.updated_at ?? null)

  // Re-sync local draft fields with server-normalized values after save/revalidation
  // without remounting ActionForm (which preserves status/alert feedback).
  useEffect(() => {
    const updatedAt = report?.updated_at ?? null
    if (updatedAt === lastSyncedRef.current) return
    lastSyncedRef.current = updatedAt
    setSummary(report?.summary ?? "")
    const nextRows = initialRows(report?.highlights ?? [])
    setRows(nextRows)
    nextKeyRef.current = nextRows.length + 2
    setIsComposing(false)
  }, [report])

  const addRow = () => {
    if (rows.length >= IMPACT_HIGHLIGHTS_MAX) return
    const key = nextKeyRef.current
    nextKeyRef.current += 1
    setRows((prev) => [...prev, { key, label: "", value: "" }])
  }

  const removeRow = (key: number) => {
    setRows((prev) => (prev.length <= 1 ? [{ key, label: "", value: "" }] : prev.filter((r) => r.key !== key)))
  }

  const updateRow = (key: number, field: "label" | "value", text: string) => {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, [field]: text } : r)))
  }

  const starterChips = STARTER_HIGHLIGHT_CHIPS[campaignType] ?? STARTER_HIGHLIGHT_CHIPS.give

  const hasRoomForStarterChip = useMemo(
    () => rows.some((r) => r.label.trim() === "" && r.value.trim() === "") || rows.length < IMPACT_HIGHLIGHTS_MAX,
    [rows]
  )

  const applyStarterChip = useCallback((chip: StarterHighlightChip) => {
    setRows((prev) => {
      if (prev.some((r) => r.label.trim() === chip.label)) return prev
      const emptyIdx = prev.findIndex((r) => r.label.trim() === "" && r.value.trim() === "")
      if (emptyIdx !== -1) {
        return prev.map((r, idx) => (idx === emptyIdx ? { ...r, label: chip.label } : r))
      }
      if (prev.length >= IMPACT_HIGHLIGHTS_MAX) return prev
      const key = nextKeyRef.current
      nextKeyRef.current += 1
      return [...prev, { key, label: chip.label, value: "" }]
    })
  }, [])

  const handleReplaceHighlights = useCallback((nextHighlights: ImpactHighlight[]) => {
    setRows((prev) => {
      if (nextHighlights.length === 0) {
        return [{ key: prev[0]?.key ?? 1, label: "", value: "" }]
      }
      return nextHighlights.slice(0, IMPACT_HIGHLIGHTS_MAX).map((item, idx) => {
        const existingKey = prev[idx]?.key
        if (existingKey !== undefined) {
          return { key: existingKey, label: item.label, value: item.value }
        }
        const key = nextKeyRef.current
        nextKeyRef.current += 1
        return { key, label: item.label, value: item.value }
      })
    })
  }, [])

  const highlightsForAssistant = useMemo<ImpactHighlight[]>(
    () => rows.map(({ label, value }) => ({ label, value })),
    [rows]
  )

  const piiMatches = useMemo(() => detectImpactReportPii(summary, rows), [summary, rows])

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {published ? (
          <Badge tone="brand" wrap>
            Đã công bố {formatDateTime(report.published_at)}
          </Badge>
        ) : report ? (
          <Badge tone="warning" wrap>
            Bản nháp — chưa công khai
          </Badge>
        ) : (
          <Badge tone="neutral" wrap>
            Chưa có báo cáo
          </Badge>
        )}
        {report?.updated_at && (
          <span className="text-sm text-muted">Cập nhật lần cuối: {formatDateTime(report.updated_at)}</span>
        )}
      </div>

      {!editable ? (
        <div className="space-y-4">
          <Callout tone="info" title="Báo cáo tổng kết đang ở chế độ chỉ đọc">
            Chỉ viết hoặc cập nhật báo cáo tổng kết khi chiến dịch ở trạng thái đã kết thúc, đạt mục tiêu hoặc đang đối
            soát.
          </Callout>
          {report && (
            <div className="space-y-4 border-t border-border pt-4">
              {report.highlights.length > 0 && (
                <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {report.highlights.map((item, idx) => (
                    <div key={`${item.label}-${idx}`} className="min-w-0 rounded-md bg-surface p-3">
                      <dt className="text-sm font-medium break-words text-muted">{item.label}</dt>
                      <dd className="mt-1 text-base font-bold break-words text-fg tabular-nums">{item.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              <div className="max-w-[68ch]">
                <ImpactMarkdownErrorBoundary>
                  <LazyMarkdown>{report.summary}</LazyMarkdown>
                </ImpactMarkdownErrorBoundary>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {effectiveCampaignId && (
            <LazyClosingImpactAssistant
              campaignId={effectiveCampaignId}
              campaignTitle={campaignTitle}
              campaignSlug={campaignSlug}
              campaignType={campaignType}
              isOwner={isOwner}
              ledgerSnapshot={isOwner ? ledgerSnapshot : null}
              milestones={milestones}
              origin={origin}
              summary={summary}
              highlights={highlightsForAssistant}
              isComposing={isComposing}
              onChangeSummary={setSummary}
              onChangeHighlights={handleReplaceHighlights}
              fetchImpl={fetchImpl}
            />
          )}

          <ActionForm action={action} className="space-y-6 [&>*]:max-w-160">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                {previewMode ? (
                  <span className="label mb-0">Nội dung báo cáo tổng kết (Xem trước Markdown)</span>
                ) : (
                  <label htmlFor="impact-summary" className="label mb-0">
                    Nội dung báo cáo tổng kết (Markdown)
                  </label>
                )}
                <button
                  type="button"
                  onMouseEnter={() => void preloadImpactMarkdown()}
                  onFocus={() => void preloadImpactMarkdown()}
                  onClick={() => setPreviewMode((v) => !v)}
                  className="inline-flex min-h-11 cursor-pointer items-center rounded px-2 text-sm font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  {previewMode ? "Quay lại chỉnh sửa" : "Xem trước Markdown"}
                </button>
              </div>

              {previewMode ? (
                <>
                  <input type="hidden" name="summary" value={summary} />
                  <div className="mt-2 min-h-40 rounded-md bg-surface p-4">
                    {summary.trim() ? (
                      <ImpactMarkdownErrorBoundary>
                        <LazyMarkdown>{summary}</LazyMarkdown>
                      </ImpactMarkdownErrorBoundary>
                    ) : (
                      <p className="text-sm text-muted">Chưa có nội dung để xem trước.</p>
                    )}
                  </div>
                </>
              ) : (
                <textarea
                  id="impact-summary"
                  name="summary"
                  className="mt-2 field"
                  rows={8}
                  required
                  maxLength={IMPACT_SUMMARY_MAX}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  onCompositionStart={() => setIsComposing(true)}
                  onCompositionEnd={() => setIsComposing(false)}
                  onBlur={() => setIsComposing(false)}
                  aria-describedby="impact-summary-hint"
                  placeholder="Tóm tắt kết quả đạt được, cách sử dụng nguồn quỹ, khó khăn đã vượt qua và lời cảm ơn người ủng hộ…"
                />
              )}
              <p id="impact-summary-hint" className="hint">
                Hỗ trợ Markdown cơ bản (tiêu đề, in đậm, danh sách, liên kết); HTML thô không được hiển thị. Tối đa{" "}
                {IMPACT_SUMMARY_MAX.toLocaleString("vi-VN")} ký tự.
              </p>
            </div>

            <fieldset className="space-y-3">
              <legend className="label">
                Chỉ số tác động nổi bật (tối đa {IMPACT_HIGHLIGHTS_MAX} mục, không bắt buộc)
              </legend>
              <p className="hint mt-0">
                Ví dụ: tiêu đề “Học sinh nhận học bổng”, giá trị “120 em”. Các chỉ số này hiển thị nổi bật đầu báo cáo.
              </p>
              <div role="group" aria-label="Gợi ý nhanh chỉ số tác động nổi bật" className="space-y-2">
                <p className="text-sm font-medium text-muted">Chọn nhanh gợi ý tiêu đề:</p>
                <div className="flex flex-wrap gap-2">
                  {starterChips.map((chip) => {
                    const isAdded = rows.some((r) => r.label.trim() === chip.label)
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        data-impact-starter-chip={chip.id}
                        disabled={isAdded || !hasRoomForStarterChip}
                        onClick={() => applyStarterChip(chip)}
                        className={cn(
                          "inline-flex min-h-11 cursor-pointer items-center rounded border px-3 py-2 text-left text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none",
                          isAdded
                            ? "border-primary bg-primary-soft text-primary"
                            : "border-border bg-surface text-fg hover:border-primary hover:text-primary"
                        )}
                      >
                        {isAdded ? "✓" : "+"} {chip.label}
                      </button>
                    )
                  })}
                </div>
              </div>
              <div className="space-y-3">
                {rows.map((row, idx) => {
                  const valuePlaceholder =
                    starterChips.find((chip) => chip.label === row.label.trim())?.valuePlaceholder ?? "Ví dụ: 3 phòng"
                  return (
                    <div key={row.key} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                      <div>
                        <label htmlFor={`highlight-label-${row.key}`} className="text-sm font-medium text-muted">
                          Tiêu đề #{idx + 1}
                        </label>
                        <input
                          id={`highlight-label-${row.key}`}
                          name="highlight_label"
                          className="mt-1 field"
                          maxLength={IMPACT_HIGHLIGHT_FIELD_MAX}
                          value={row.label}
                          onChange={(e) => updateRow(row.key, "label", e.target.value)}
                          onCompositionStart={() => setIsComposing(true)}
                          onCompositionEnd={() => setIsComposing(false)}
                          onBlur={() => setIsComposing(false)}
                          placeholder="Ví dụ: Phòng học hoàn thành"
                        />
                      </div>
                      <div>
                        <label htmlFor={`highlight-value-${row.key}`} className="text-sm font-medium text-muted">
                          Giá trị #{idx + 1}
                        </label>
                        <input
                          id={`highlight-value-${row.key}`}
                          name="highlight_value"
                          className="mt-1 field"
                          maxLength={IMPACT_HIGHLIGHT_FIELD_MAX}
                          value={row.value}
                          onChange={(e) => updateRow(row.key, "value", e.target.value)}
                          onCompositionStart={() => setIsComposing(true)}
                          onCompositionEnd={() => setIsComposing(false)}
                          onBlur={() => setIsComposing(false)}
                          placeholder={valuePlaceholder}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => removeRow(row.key)}
                        className={buttonClass({ variant: "secondary", size: "sm" })}
                        aria-label={`Xóa chỉ số ${idx + 1}`}
                      >
                        Xóa
                      </button>
                    </div>
                  )
                })}
              </div>
              {rows.length < IMPACT_HIGHLIGHTS_MAX && (
                <button type="button" onClick={addRow} className={buttonClass({ variant: "secondary", size: "sm" })}>
                  + Thêm chỉ số nổi bật
                </button>
              )}
            </fieldset>

            {piiMatches.length > 0 && (
              <Callout
                tone="warning"
                role="alert"
                title="Cảnh báo lộ thông tin cá nhân (Nghị định 13/2023)"
                data-impact-report-pii-warning="true"
              >
                <div className="flex flex-wrap items-center gap-1.5 text-sm">
                  <span>Phát hiện dấu hiệu dữ liệu cá nhân trong bản nháp:</span>
                  <InfoTip variant="info" label="Vì sao báo cáo tổng kết công khai không được chứa thông tin cá nhân?">
                    Báo cáo tổng kết sau khi công bố sẽ hiển thị công khai vĩnh viễn và không thể chuyển lại thành bản
                    nháp. Theo Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân, vui lòng xóa SĐT, số CCCD/CMND, số tài
                    khoản ngân hàng hoặc email và chỉ ghi vai trò chung (ví dụ: &ldquo;gia đình em A&rdquo;, &ldquo;đơn
                    vị cung cấp&rdquo;).
                  </InfoTip>
                </div>
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {piiMatches.map((match) => (
                    <li key={match.fieldKey} data-impact-pii-field={match.fieldKey}>
                      <strong>{match.fieldLabel}:</strong> {formatPiiKindLabels(match.kinds)}
                    </li>
                  ))}
                </ul>
              </Callout>
            )}

            {published ? (
              <div className="space-y-2">
                <p className="hint mt-0">
                  Báo cáo đã công khai không thể chuyển lại thành bản nháp để bảo vệ tính minh bạch. Bạn có thể cập nhật
                  nội dung công khai bất cứ lúc nào.
                </p>
                <SubmitButton name="intent" value="publish" className={buttonClass()}>
                  Cập nhật báo cáo đã công bố
                </SubmitButton>
              </div>
            ) : (
              <div className="flex flex-wrap gap-3">
                <SubmitButton name="intent" value="draft" className={buttonClass({ variant: "secondary" })}>
                  Lưu bản nháp
                </SubmitButton>
                <SubmitButton
                  name="intent"
                  value="publish"
                  confirm="Báo cáo tổng kết sau khi công bố sẽ hiển thị công khai và không thể chuyển lại thành bản nháp. Bạn có chắc muốn công bố?"
                  className={buttonClass()}
                >
                  Công bố báo cáo
                </SubmitButton>
              </div>
            )}
          </ActionForm>
        </div>
      )}
    </div>
  )
}
