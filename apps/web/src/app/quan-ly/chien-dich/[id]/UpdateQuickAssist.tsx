"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { buttonClass } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { InfoTip } from "@/components/ui/InfoTip"
import type { CampaignType } from "@/lib/campaigns"
import { detectTextPiiKinds, formatPiiKindLabels, type PiiKind } from "@/lib/pii-guard"
import { cn } from "@/lib/utils"

export interface UpdateStarterTemplate {
  readonly id: string
  readonly label: string
  readonly title: string
  readonly body: string
}

/**
 * 4 one-tap plain-Vietnamese starter update templates per campaign type
 * (`give` vs `back`) for `/quan-ly/chien-dich/[id]` (`#updates`, DOS/Give#1248).
 * 100% browser-local, 0 DB queries, $0 AI spend.
 */
export const UPDATE_STARTER_TEMPLATES: Record<CampaignType, readonly UpdateStarterTemplate[]> = {
  give: [
    {
      id: "give_received_start",
      label: "Đã tiếp nhận & bắt đầu triển khai",
      title: "Đã tiếp nhận nguồn quỹ và bắt đầu triển khai",
      body: [
        "Cảm ơn các nhà hảo tâm đã đồng hành cùng chiến dịch.",
        "",
        "### Việc đang triển khai",
        "- Đã tổng hợp nguồn đóng góp công khai trên sao kê chiến dịch.",
        "- Đã liên hệ đơn vị cung cấp vật tư và thống nhất lịch tiếp nhận tại địa phương.",
        "",
        "### Bước tiếp theo",
        "- Cập nhật hóa đơn giải ngân và hình ảnh trao quà thực tế ngay khi hoàn tất đợt mua sắm.",
      ].join("\n"),
    },
    {
      id: "give_disbursement_receipts",
      label: "Cập nhật giải ngân & hóa đơn",
      title: "Cập nhật đợt giải ngân và chứng từ hóa đơn",
      body: [
        "Ban tổ chức vừa hoàn tất đợt giải ngân theo kế hoạch chiến dịch.",
        "",
        "### Tóm tắt khoản chi",
        "- Mục đích chi: mua vật tư và nhu yếu phẩm theo hạng mục đã công bố.",
        "- Chứng từ và hóa đơn đã được gắn công khai trong mục Sao kê của chiến dịch để mọi người cùng đối chiếu.",
        "",
        "### Lưu ý minh bạch",
        "- Mọi thông tin cá nhân của người thụ hưởng đều được ẩn theo Nghị định 13/2023.",
      ].join("\n"),
    },
    {
      id: "give_delivered_gifts",
      label: "Đã trao quà thực tế",
      title: "Đã trao quà trực tiếp đến điểm tiếp nhận",
      body: [
        "Đợt trao quà thực tế của chiến dịch đã hoàn thành an toàn.",
        "",
        "### Kết quả thực hiện",
        "- Số lượng phần quà và vật tư đã bàn giao đầy đủ cho đại diện điểm tiếp nhận.",
        "- Danh sách khoản chi liên quan đã được đối soát công khai trong mục Sao kê.",
        "",
        "Cảm ơn sự tin tưởng và chung tay của cộng đồng.",
      ].join("\n"),
    },
    {
      id: "give_thank_you_summary",
      label: "Cảm ơn & tổng kết đợt",
      title: "Cảm ơn người ủng hộ và tổng kết đợt triển khai",
      body: [
        "Chiến dịch xin gửi lời cảm ơn chân thành đến tất cả những người đã đóng góp và chia sẻ.",
        "",
        "### Tổng kết đợt này",
        "- Toàn bộ hạng mục trọng tâm của đợt đã hoàn tất đúng kế hoạch.",
        "- Khoản thu, khoản chi và chứng từ giải ngân tiếp tục hiển thị công khai trên trang chiến dịch.",
      ].join("\n"),
    },
  ],
  back: [
    {
      id: "back_production_progress",
      label: "Cập nhật tiến độ sản xuất",
      title: "Cập nhật tiến độ sản xuất sản phẩm",
      body: [
        "Xin chào những người đồng hành cùng dự án.",
        "",
        "### Tiến độ hiện tại",
        "- Đã hoàn tất khâu chuẩn bị nguyên vật liệu và kiểm tra bản mẫu.",
        "- Quy trình sản xuất hàng loạt đang diễn ra đúng tiến độ dự kiến.",
        "",
        "### Mốc tiếp theo",
        "- Kiểm tra chất lượng thành phẩm và mở khảo sát địa chỉ nhận quà trước khi đóng gói.",
      ].join("\n"),
    },
    {
      id: "back_address_survey",
      label: "Mở khảo sát địa chỉ nhận quà",
      title: "Đã mở khảo sát thu thập địa chỉ nhận quà",
      body: [
        "Dự án đã bước vào giai đoạn chuẩn bị giao phần quà.",
        "",
        "### Việc cần làm",
        "- Vui lòng kiểm tra thông báo và điền địa chỉ nhận quà trong phần khảo sát dành riêng cho người ủng hộ.",
        "- Không bình luận hoặc gửi công khai số điện thoại và địa chỉ nhà trên trang dự án.",
        "",
        "### Lưu ý",
        "- Sau khi chốt danh sách địa chỉ, dự án sẽ cập nhật lịch đóng gói và vận chuyển.",
      ].join("\n"),
    },
    {
      id: "back_shipping_started",
      label: "Bắt đầu giao phần quà",
      title: "Bắt đầu đóng gói và giao phần quà",
      body: [
        "Các phần quà đã hoàn thiện kiểm tra chất lượng và bắt đầu được gửi đi.",
        "",
        "### Thông tin vận chuyển",
        "- Đơn hàng được đóng gói theo từng đợt và bàn giao cho đơn vị vận chuyển.",
        "- Trạng thái giao phần quà sẽ được cập nhật trực tiếp trong tài khoản của từng người ủng hộ.",
        "",
        "Cảm ơn bạn đã kiên nhẫn chờ đợi cùng đội ngũ dự án.",
      ].join("\n"),
    },
    {
      id: "back_thank_you",
      label: "Cảm ơn người đồng hành",
      title: "Cảm ơn người đồng hành cùng dự án",
      body: [
        "Đội ngũ dự án xin gửi lời cảm ơn sâu sắc đến toàn thể những người đã tin tưởng và ủng hộ.",
        "",
        "### Chặng đường đã qua",
        "- Các mốc sản xuất và bàn giao phần quà đã hoàn thiện theo đúng cam kết.",
        "- Toàn bộ sao kê dòng tiền dự án tiếp tục được công khai minh bạch trên trang chiến dịch.",
      ].join("\n"),
    },
  ],
} as const

const ALL_TEMPLATES: readonly UpdateStarterTemplate[] = [
  ...UPDATE_STARTER_TEMPLATES.give,
  ...UPDATE_STARTER_TEMPLATES.back,
]
const ALL_TEMPLATE_TITLES = new Set<string>(ALL_TEMPLATES.map((t) => t.title))
const ALL_TEMPLATE_BODIES = new Set<string>(ALL_TEMPLATES.map((t) => t.body))

export type UpdatePiiKind = PiiKind

export const UPDATE_PII_DEBOUNCE_MS = 200
export const UPDATE_PII_DEBOUNCE_THRESHOLD = 400

export interface UpdateFieldPiiMatch {
  readonly field: "title" | "body"
  readonly fieldLabel: string
  readonly kinds: readonly UpdatePiiKind[]
}

/**
 * Pure browser-local Decree 13/2023 PII detector for campaign update `title` and `body`.
 * Delegates to the shared `detectTextPiiKinds` helper so Disbursement, FAQ,
 * Impact Report, and Campaign Updates share identical detection rules.
 */
export function detectUpdatePii(fields: { title: string; body: string }): UpdateFieldPiiMatch[] {
  const matches: UpdateFieldPiiMatch[] = []
  const titleKinds = detectTextPiiKinds(fields.title)
  if (titleKinds.length > 0) {
    matches.push({ field: "title", fieldLabel: "Tiêu đề", kinds: titleKinds })
  }
  const bodyKinds = detectTextPiiKinds(fields.body)
  if (bodyKinds.length > 0) {
    matches.push({ field: "body", fieldLabel: "Nội dung", kinds: bodyKinds })
  }
  return matches
}

function hasCustomUpdateText(title: string, body: string): boolean {
  const t = title.trim()
  const b = body.trim()
  const tCustom = t.length > 0 && !ALL_TEMPLATE_TITLES.has(t)
  const bCustom = b.length > 0 && !ALL_TEMPLATE_BODIES.has(b)
  return tCustom || bCustom
}

function escapeCssAttrValue(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value)
  }
  return value.replace(/["\\]/g, "\\$&")
}

function setDomFieldValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set
  if (setter) {
    setter.call(el, value)
  } else {
    el.value = value
  }
  el.dispatchEvent(new Event("input", { bubbles: true }))
  el.dispatchEvent(new Event("change", { bubbles: true }))
}

export interface UpdateQuickAssistProps {
  /** Prefix matching native form control IDs in `UpdateFields`: `${prefix}_title` and `${prefix}_body`. */
  prefix: string
  /** Campaign type tailoring the 4 starter chips (`give` vs `back`); defaults safely to `"give"`. */
  campaignType?: CampaignType
  /** Whether to render the 4 one-tap starter chips (true on new update form, false on draft edit forms). */
  showTemplates?: boolean
  /** Initial title value for immediate SSR/hydration PII check on draft edit forms. */
  initialTitle?: string
  /** Initial body value for immediate SSR/hydration PII check on draft edit forms. */
  initialBody?: string
}

/**
 * Browser-local update quick-assist & Decree 13/2023 PII guard for `UpdateFields`
 * in `/quan-ly/chien-dich/[id]` (`#updates`, DOS/Give#1248):
 * - 4 one-tap plain-Vietnamese starter chips tailored to `give` vs `back` on the
 *   new-update form, with inline overwrite confirmation when custom text is present.
 * - Live non-blocking Decree 13/2023 PII warning (`role="status"`, `aria-live="polite"`)
 *   monitoring `#${prefix}_title` and `#${prefix}_body` on both new and draft-edit forms,
 *   reminding the organizer that published updates are permanent and cannot be edited or deleted.
 */
export function UpdateQuickAssist({
  prefix,
  campaignType = "give",
  showTemplates = true,
  initialTitle = "",
  initialBody = "",
}: UpdateQuickAssistProps) {
  const templates = UPDATE_STARTER_TEMPLATES[campaignType] ?? UPDATE_STARTER_TEMPLATES.give

  const [titleValue, setTitleValue] = useState(initialTitle)
  const [bodyValue, setBodyValue] = useState(initialBody)
  const [scannedFields, setScannedFields] = useState(() => ({ title: initialTitle, body: initialBody }))
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null)
  const [pendingOverwrite, setPendingOverwrite] = useState<UpdateStarterTemplate | null>(null)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const piiDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const clearPiiDebounceTimer = useCallback(() => {
    if (piiDebounceTimerRef.current !== undefined) {
      clearTimeout(piiDebounceTimerRef.current)
      piiDebounceTimerRef.current = undefined
    }
  }, [])

  const schedulePiiScan = useCallback(
    (nextTitle: string, nextBody: string, immediate: boolean) => {
      clearPiiDebounceTimer()
      if (immediate || nextTitle.length + nextBody.length < UPDATE_PII_DEBOUNCE_THRESHOLD) {
        setScannedFields((prev) =>
          prev.title === nextTitle && prev.body === nextBody ? prev : { title: nextTitle, body: nextBody }
        )
        return
      }
      piiDebounceTimerRef.current = setTimeout(() => {
        piiDebounceTimerRef.current = undefined
        setScannedFields((prev) =>
          prev.title === nextTitle && prev.body === nextBody ? prev : { title: nextTitle, body: nextBody }
        )
      }, UPDATE_PII_DEBOUNCE_MS)
    },
    [clearPiiDebounceTimer]
  )

  const syncFromDom = useCallback(
    (immediate = false) => {
      if (typeof document === "undefined") return
      const titleEl = document.getElementById(`${prefix}_title`) as HTMLInputElement | null
      const bodyEl = document.getElementById(`${prefix}_body`) as HTMLTextAreaElement | null
      const nextTitle = titleEl?.value ?? ""
      const nextBody = bodyEl?.value ?? ""
      setTitleValue(nextTitle)
      setBodyValue(nextBody)
      schedulePiiScan(nextTitle, nextBody, immediate)

      const normalizedTitle = nextTitle.trim()
      const normalizedBody = nextBody.trim()
      const matchedTemplate = templates.find(
        (t) => t.title.trim() === normalizedTitle && t.body.trim() === normalizedBody
      )
      setActiveTemplateId(matchedTemplate?.id ?? null)
      if (!hasCustomUpdateText(nextTitle, nextBody)) {
        setPendingOverwrite(null)
      }
    },
    [prefix, schedulePiiScan, templates]
  )

  useEffect(() => {
    if (typeof document === "undefined") return
    const titleEl = document.getElementById(`${prefix}_title`) as HTMLInputElement | null
    const bodyEl = document.getElementById(`${prefix}_body`) as HTMLTextAreaElement | null
    const formEl = titleEl?.form ?? bodyEl?.form ?? null

    let cancelled = false
    let resetTimer: ReturnType<typeof setTimeout> | undefined

    queueMicrotask(() => {
      if (!cancelled && (titleEl || bodyEl)) {
        syncFromDom(true)
      }
    })

    const handleFieldEvent = () => {
      syncFromDom(false)
    }
    const handleReset = () => {
      setPendingOverwrite(null)
      setActiveTemplateId(null)
      clearPiiDebounceTimer()
      if (resetTimer !== undefined) clearTimeout(resetTimer)
      resetTimer = setTimeout(() => {
        if (!cancelled) syncFromDom(true)
      }, 0)
    }

    titleEl?.addEventListener("input", handleFieldEvent)
    titleEl?.addEventListener("change", handleFieldEvent)
    bodyEl?.addEventListener("input", handleFieldEvent)
    bodyEl?.addEventListener("change", handleFieldEvent)
    formEl?.addEventListener("reset", handleReset)

    return () => {
      cancelled = true
      clearPiiDebounceTimer()
      if (resetTimer !== undefined) clearTimeout(resetTimer)
      titleEl?.removeEventListener("input", handleFieldEvent)
      titleEl?.removeEventListener("change", handleFieldEvent)
      bodyEl?.removeEventListener("input", handleFieldEvent)
      bodyEl?.removeEventListener("change", handleFieldEvent)
      formEl?.removeEventListener("reset", handleReset)
    }
  }, [clearPiiDebounceTimer, prefix, syncFromDom])

  const applyTemplate = useCallback(
    (template: UpdateStarterTemplate) => {
      if (typeof document === "undefined") return
      const titleEl = document.getElementById(`${prefix}_title`) as HTMLInputElement | null
      const bodyEl = document.getElementById(`${prefix}_body`) as HTMLTextAreaElement | null

      if (titleEl) {
        setDomFieldValue(titleEl, template.title)
      }
      if (bodyEl) {
        setDomFieldValue(bodyEl, template.body)
        if (!bodyEl.closest("[hidden]")) {
          bodyEl.focus()
        } else {
          titleEl?.focus()
        }
      }

      setTitleValue(template.title)
      setBodyValue(template.body)
      schedulePiiScan(template.title, template.body, true)
      setActiveTemplateId(template.id)
      setPendingOverwrite(null)
    },
    [prefix, schedulePiiScan]
  )

  const handleChipClick = useCallback(
    (template: UpdateStarterTemplate) => {
      const titleEl =
        typeof document !== "undefined" ? (document.getElementById(`${prefix}_title`) as HTMLInputElement | null) : null
      const bodyEl =
        typeof document !== "undefined"
          ? (document.getElementById(`${prefix}_body`) as HTMLTextAreaElement | null)
          : null
      const currentTitle = titleEl?.value ?? titleValue
      const currentBody = bodyEl?.value ?? bodyValue

      if (hasCustomUpdateText(currentTitle, currentBody)) {
        setPendingOverwrite(template)
        return
      }
      applyTemplate(template)
    },
    [applyTemplate, bodyValue, prefix, titleValue]
  )

  const handleCancelOverwrite = useCallback(() => {
    const cancelledId = pendingOverwrite?.id
    setPendingOverwrite(null)
    if (typeof document === "undefined") return
    let chipEl: HTMLButtonElement | null = null
    if (cancelledId) {
      const escapedChipId = escapeCssAttrValue(cancelledId)
      if (rootRef.current) {
        try {
          chipEl = rootRef.current.querySelector(
            `[data-update-starter-chip="${escapedChipId}"]`
          ) as HTMLButtonElement | null
        } catch {
          chipEl = null
        }
      }
      if (!chipEl) {
        try {
          chipEl = document.querySelector(
            `[data-update-prefix="${escapeCssAttrValue(prefix)}"] [data-update-starter-chip="${escapedChipId}"]`
          ) as HTMLButtonElement | null
        } catch {
          chipEl = null
        }
      }
    }
    if (chipEl) {
      chipEl.focus()
      return
    }
    const bodyEl = document.getElementById(`${prefix}_body`) as HTMLTextAreaElement | null
    if (bodyEl && !bodyEl.closest("[hidden]")) {
      bodyEl.focus()
    }
  }, [pendingOverwrite, prefix])

  const piiMatches = useMemo(() => detectUpdatePii(scannedFields), [scannedFields])

  const privacyInfoTip = (
    <InfoTip label="Vì sao bản cập nhật chiến dịch không nên chứa dữ liệu cá nhân?">
      Cập nhật đã đăng sẽ trở thành hồ sơ vĩnh viễn trên trang chiến dịch và không thể sửa hay xóa. Theo Nghị định
      13/2023 về bảo vệ dữ liệu cá nhân, không ghi số điện thoại, số CCCD/CMND, số tài khoản ngân hàng hoặc email cá
      nhân tại đây. Bộ kiểm tra chạy hoàn toàn trên trình duyệt của bạn và không gửi dữ liệu ra ngoài.
    </InfoTip>
  )

  return (
    <div
      ref={rootRef}
      data-update-quick-assist="true"
      data-update-prefix={prefix}
      data-update-campaign-type={campaignType}
      className="space-y-3"
    >
      {showTemplates ? (
        <div role="group" aria-label="Mẫu cập nhật gợi ý" className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-xs font-medium text-muted">Chọn nhanh mẫu cập nhật gợi ý:</p>
            {privacyInfoTip}
          </div>
          <div className="flex flex-wrap gap-2">
            {templates.map((template) => {
              const isActive = activeTemplateId === template.id
              return (
                <button
                  key={template.id}
                  type="button"
                  data-update-starter-chip={template.id}
                  aria-pressed={isActive}
                  onClick={() => handleChipClick(template)}
                  className={cn(
                    "inline-flex min-h-11 cursor-pointer items-center rounded-md border px-3 py-2 text-left text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none",
                    isActive
                      ? "border-primary bg-primary-soft text-primary"
                      : "border-border bg-surface text-fg hover:border-primary hover:text-primary"
                  )}
                >
                  {template.label}
                </button>
              )
            })}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <p className="text-xs text-muted">Kiểm tra dữ liệu cá nhân tự động trên trình duyệt</p>
          {privacyInfoTip}
        </div>
      )}

      {showTemplates && pendingOverwrite && (
        <div
          role="group"
          aria-label="Xác nhận thay đổi mẫu cập nhật"
          data-update-overwrite-confirm={pendingOverwrite.id}
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface p-3 text-sm text-fg"
        >
          <p className="min-w-0 flex-1">
            Ô tiêu đề hoặc nội dung đang có văn bản bạn tự viết. Thay bằng mẫu &ldquo;{pendingOverwrite.label}&rdquo;?
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-update-confirm-apply="true"
              onClick={() => applyTemplate(pendingOverwrite)}
              className={buttonClass({ variant: "secondary", size: "sm", className: "min-h-11" })}
            >
              Thay bằng mẫu này
            </button>
            <button
              type="button"
              data-update-confirm-cancel="true"
              onClick={handleCancelOverwrite}
              className="inline-flex min-h-11 cursor-pointer items-center rounded-md px-3 text-sm font-medium text-muted transition-colors duration-150 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none"
            >
              Giữ nội dung đang viết
            </button>
          </div>
        </div>
      )}

      <div role="status" aria-live="polite" data-update-pii-live-region="true" className="empty:mt-0">
        {piiMatches.length > 0 && (
          <Callout
            tone="warning"
            title="Cảnh báo lộ thông tin cá nhân (Nghị định 13/2023)"
            data-update-pii-warning="true"
          >
            <p className="text-sm">
              Cập nhật sau khi đăng sẽ là <strong>hồ sơ vĩnh viễn, không thể sửa hay xóa</strong>. Trình duyệt phát hiện
              dấu hiệu dữ liệu cá nhân:
            </p>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {piiMatches.map((match) => (
                <li key={match.field} data-update-pii-field={match.field}>
                  <strong>{match.fieldLabel}:</strong> {formatPiiKindLabels(match.kinds)}
                </li>
              ))}
            </ul>
            <p className="text-sm">
              Hãy xóa SĐT, số CCCD/CMND, số tài khoản hoặc email cá nhân và chỉ ghi vai trò chung (ví dụ: &ldquo;gia
              đình em A&rdquo;, &ldquo;đơn vị cung cấp&rdquo;) trước khi đăng.
            </p>
          </Callout>
        )}
      </div>
    </div>
  )
}
