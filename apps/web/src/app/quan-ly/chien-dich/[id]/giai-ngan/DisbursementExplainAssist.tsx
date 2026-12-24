"use client"

import clsx from "clsx"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { buttonClass } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import {
  detectTextPiiKinds,
  formatPiiKindLabels,
  isLikelyVnIntlPhoneDigits,
  stripUnlabeledCurrencyAmounts,
  type PiiKind,
} from "@/lib/pii-guard"
import type { DisbursementCategory } from "@/lib/statement"

export {
  detectTextPiiKinds,
  formatPiiKindLabels,
  isLikelyVnIntlPhoneDigits,
  stripUnlabeledCurrencyAmounts,
  type PiiKind as DisbursementPiiKind,
}

export interface DisbursementQuickTemplate {
  readonly id: "supplies" | "beneficiary_aid" | "logistics" | "vendor_payment"
  readonly label: string
  readonly purpose: string
  readonly category: DisbursementCategory
}

/**
 * 4 concise everyday-Vietnamese quick-fill starter templates for `ExplainForm`
 * (DOS/Give#1200). 100% browser-local, 0 DB queries, $0 AI spend.
 */
export const DISBURSEMENT_QUICK_TEMPLATES: readonly DisbursementQuickTemplate[] = [
  {
    id: "supplies",
    label: "Mua vật tư / thực phẩm",
    purpose: "Mua vật tư, nhu yếu phẩm phục vụ chiến dịch.",
    category: "goods",
  },
  {
    id: "beneficiary_aid",
    label: "Hỗ trợ viện phí / học phí",
    purpose: "Hỗ trợ viện phí / học phí cho người thụ hưởng theo kế hoạch chiến dịch.",
    category: "beneficiary",
  },
  {
    id: "logistics",
    label: "Vận chuyển / hậu cần",
    purpose: "Chi phí vận chuyển, bốc xếp và hậu cần giao hàng đến điểm tiếp nhận.",
    category: "logistics",
  },
  {
    id: "vendor_payment",
    label: "Chuyển khoản đơn vị cung cấp",
    purpose: "Thanh toán hóa đơn cung cấp hàng hóa / dịch vụ cho đơn vị thực hiện chiến dịch.",
    category: "services",
  },
] as const

const TEMPLATE_PURPOSES = new Set<string>(DISBURSEMENT_QUICK_TEMPLATES.map((t) => t.purpose))

export interface DisbursementFieldPiiMatch {
  readonly field: "purpose" | "recipient"
  readonly fieldLabel: string
  readonly kinds: readonly PiiKind[]
}

export function detectDisbursementPii(fields: { purpose: string; recipient: string }): DisbursementFieldPiiMatch[] {
  const matches: DisbursementFieldPiiMatch[] = []
  const purposeKinds = detectTextPiiKinds(fields.purpose)
  if (purposeKinds.length > 0) {
    matches.push({ field: "purpose", fieldLabel: "Mục đích", kinds: purposeKinds })
  }
  const recipientKinds = detectTextPiiKinds(fields.recipient)
  if (recipientKinds.length > 0) {
    matches.push({ field: "recipient", fieldLabel: "Người nhận", kinds: recipientKinds })
  }
  return matches
}

function setDomFieldValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set
  if (setter) {
    setter.call(el, value)
  } else {
    el.value = value
  }
  el.dispatchEvent(new Event("input", { bubbles: true }))
  el.dispatchEvent(new Event("change", { bubbles: true }))
}

export interface DisbursementExplainAssistProps {
  /** Prefix matching native form control IDs in `ExplainForm`: `tx-${tx.id}`. */
  idPrefix: string
}

/**
 * Browser-local helper for `ExplainForm` (DOS/Give#1200):
 * - 4 one-tap everyday-Vietnamese starter chips for `purpose` (and matching `category`)
 *   with overwrite protection when the organizer has already typed custom text.
 * - Live Decree 13/2023 PII pre-submit warning (`role="alert"`) scanning `purpose`
 *   and `recipient` for Vietnamese phone numbers, 9/12-digit CCCD/CMND, bank
 *   account numbers, and emails.
 */
export function DisbursementExplainAssist({ idPrefix }: DisbursementExplainAssistProps) {
  const [purposeValue, setPurposeValue] = useState("")
  const [recipientValue, setRecipientValue] = useState("")
  const [activeTemplateId, setActiveTemplateId] = useState<DisbursementQuickTemplate["id"] | null>(null)
  const [pendingOverwrite, setPendingOverwrite] = useState<DisbursementQuickTemplate | null>(null)
  const lastAppliedCategoryRef = useRef<DisbursementCategory | null>(null)

  const syncFromDom = useCallback(() => {
    if (typeof document === "undefined") return
    const purposeEl = document.getElementById(`${idPrefix}-purpose`) as HTMLTextAreaElement | null
    const recipientEl = document.getElementById(`${idPrefix}-recipient`) as HTMLInputElement | null
    const nextPurpose = purposeEl?.value ?? ""
    const nextRecipient = recipientEl?.value ?? ""
    setPurposeValue(nextPurpose)
    setRecipientValue(nextRecipient)

    const matchedTemplate = DISBURSEMENT_QUICK_TEMPLATES.find((t) => t.purpose === nextPurpose)
    setActiveTemplateId(matchedTemplate?.id ?? null)
    if (!nextPurpose.trim() || matchedTemplate) {
      setPendingOverwrite(null)
    }
  }, [idPrefix])

  useEffect(() => {
    if (typeof document === "undefined") return
    const purposeEl = document.getElementById(`${idPrefix}-purpose`) as HTMLTextAreaElement | null
    const recipientEl = document.getElementById(`${idPrefix}-recipient`) as HTMLInputElement | null
    const formEl = purposeEl?.form ?? recipientEl?.form ?? null

    let cancelled = false
    let resetTimer: ReturnType<typeof setTimeout> | undefined

    queueMicrotask(() => {
      if (!cancelled && (purposeEl?.value || recipientEl?.value)) {
        syncFromDom()
      }
    })

    const handleFieldEvent = () => {
      syncFromDom()
    }
    const handleReset = () => {
      lastAppliedCategoryRef.current = null
      setPendingOverwrite(null)
      setActiveTemplateId(null)
      if (resetTimer !== undefined) clearTimeout(resetTimer)
      // Wait for native form reset to clear control values.
      resetTimer = setTimeout(() => {
        if (!cancelled) syncFromDom()
      }, 0)
    }

    purposeEl?.addEventListener("input", handleFieldEvent)
    purposeEl?.addEventListener("change", handleFieldEvent)
    recipientEl?.addEventListener("input", handleFieldEvent)
    recipientEl?.addEventListener("change", handleFieldEvent)
    formEl?.addEventListener("reset", handleReset)

    return () => {
      cancelled = true
      if (resetTimer !== undefined) clearTimeout(resetTimer)
      purposeEl?.removeEventListener("input", handleFieldEvent)
      purposeEl?.removeEventListener("change", handleFieldEvent)
      recipientEl?.removeEventListener("input", handleFieldEvent)
      recipientEl?.removeEventListener("change", handleFieldEvent)
      formEl?.removeEventListener("reset", handleReset)
    }
  }, [idPrefix, syncFromDom])

  const applyTemplate = useCallback(
    (template: DisbursementQuickTemplate) => {
      if (typeof document === "undefined") return
      const purposeEl = document.getElementById(`${idPrefix}-purpose`) as HTMLTextAreaElement | null
      const categoryEl = document.getElementById(`${idPrefix}-category`) as HTMLSelectElement | null

      if (purposeEl) {
        setDomFieldValue(purposeEl, template.purpose)
        purposeEl.focus()
      }

      if (categoryEl) {
        const currentCategory = categoryEl.value
        if (currentCategory === "" || currentCategory === lastAppliedCategoryRef.current) {
          setDomFieldValue(categoryEl, template.category)
          lastAppliedCategoryRef.current = template.category
        }
      }

      setPurposeValue(template.purpose)
      setActiveTemplateId(template.id)
      setPendingOverwrite(null)
    },
    [idPrefix]
  )

  const handleChipClick = useCallback(
    (template: DisbursementQuickTemplate) => {
      const purposeEl =
        typeof document !== "undefined"
          ? (document.getElementById(`${idPrefix}-purpose`) as HTMLTextAreaElement | null)
          : null
      const currentValue = (purposeEl?.value ?? purposeValue).trim()

      if (currentValue.length > 0 && !TEMPLATE_PURPOSES.has(currentValue)) {
        setPendingOverwrite(template)
        return
      }
      applyTemplate(template)
    },
    [applyTemplate, idPrefix, purposeValue]
  )

  const piiMatches = useMemo(
    () => detectDisbursementPii({ purpose: purposeValue, recipient: recipientValue }),
    [purposeValue, recipientValue]
  )

  return (
    <div data-disbursement-explain-assist="true" data-id-prefix={idPrefix} className="mt-3 space-y-3">
      <div role="group" aria-label="Mẫu điền nhanh mục đích khoản chi" className="space-y-2">
        <p className="text-xs font-medium text-muted">Chọn nhanh mẫu ghi chú:</p>
        <div className="flex flex-wrap gap-2">
          {DISBURSEMENT_QUICK_TEMPLATES.map((template) => {
            const isActive = activeTemplateId === template.id
            return (
              <button
                key={template.id}
                type="button"
                data-quick-fill-chip={template.id}
                aria-pressed={isActive}
                onClick={() => handleChipClick(template)}
                className={clsx(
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

      {pendingOverwrite && (
        <div
          role="status"
          data-quick-fill-confirm={pendingOverwrite.id}
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface p-3 text-sm text-fg"
        >
          <p className="min-w-0 flex-1">
            Ô mục đích đang có nội dung bạn nhập. Thay bằng mẫu &ldquo;{pendingOverwrite.label}&rdquo;?
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-quick-fill-confirm-apply="true"
              onClick={() => applyTemplate(pendingOverwrite)}
              className={buttonClass({ variant: "secondary", size: "sm" })}
            >
              Thay thế
            </button>
            <button
              type="button"
              data-quick-fill-confirm-cancel="true"
              onClick={() => setPendingOverwrite(null)}
              className="inline-flex min-h-11 cursor-pointer items-center rounded-md px-3 text-sm font-medium text-muted transition-colors duration-150 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none"
            >
              Giữ nguyên
            </button>
          </div>
        </div>
      )}

      {piiMatches.length > 0 && (
        <Callout
          tone="warning"
          role="alert"
          title="Cảnh báo lộ thông tin cá nhân (Nghị định 13/2023)"
          data-disbursement-pii-warning="true"
        >
          <p className="text-sm">
            Ghi chú giải trình sẽ hiển thị <strong>công khai vĩnh viễn</strong> trên sao kê và{" "}
            <strong>không thể chỉnh sửa sau khi gửi</strong>. Hệ thống phát hiện dấu hiệu dữ liệu cá nhân:
          </p>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {piiMatches.map((match) => (
              <li key={match.field} data-pii-field={match.field}>
                <strong>{match.fieldLabel}:</strong> {formatPiiKindLabels(match.kinds)}
              </li>
            ))}
          </ul>
          <p className="text-sm">
            Hãy xóa SĐT, số CCCD/CMND, số tài khoản hoặc email và chỉ ghi vai trò chung (ví dụ: &ldquo;gia đình em
            A&rdquo;, &ldquo;đơn vị cung cấp vật tư&rdquo;) trước khi gửi.
          </p>
        </Callout>
      )}
    </div>
  )
}
