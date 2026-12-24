"use client"

import clsx from "clsx"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { buttonClass } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import type { DisbursementCategory } from "@/lib/statement"
import { maskStatementDescription } from "@/lib/statement-checker/privacy-masker"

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

export type DisbursementPiiKind = "phone" | "cccd" | "bank_account" | "email" | "sensitive_number"

export interface DisbursementFieldPiiMatch {
  readonly field: "purpose" | "recipient"
  readonly fieldLabel: string
  readonly kinds: readonly DisbursementPiiKind[]
}

const PII_KIND_LABELS: Record<DisbursementPiiKind, string> = {
  phone: "Số điện thoại",
  cccd: "Số CCCD / CMND",
  bank_account: "Số tài khoản ngân hàng / CMND 9 số",
  email: "Địa chỉ email",
  sensitive_number: "Thông tin định danh / tài khoản cá nhân",
}

const EMAIL_REGEX = /[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/g
const DATE_RANGE_RE =
  /(?<![\d/.-])(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2})\s*[-–]\s*(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2})(?![\d/.-])/g
const UNLABELED_VN_LANDLINE_RE =
  /(?<![A-Za-z0-9.,/])(?<![A-Za-z0-9]-)(?:\+?84[\s.-]?|0)2\d(?:[\s.-]?\d){8}(?![A-Za-z0-9]|[\s.-]\d)/g
const BRACKETED_VN_LANDLINE_RE = /\((?:\+?84[\s.-]?)?0?2\d{1,2}\)[\s.-]?\d(?:[\s.-]?\d){6,7}(?![A-Za-z0-9]|[\s.-]\d)/g
const CCCD_12_MASK_RE = /\d{4}\*{4}\d{4}/g
const LABELED_CCCD_SHORT_MASK_RE = /(?:CCCD|CMND)(?:\s*[:#.-])?\s*\d{2}\*{4}\d{3}(?!\d)/gi
const PHONE_MASK_RE = /(?:\d{2}\*{4}\d{3}|(?<!\d)\*{4}\d{3})(?!\d)/g
const ACCOUNT_MASK_RE = /(?<!\d)\*{4}\d{4}(?!\d)/g

// Protected non-PII patterns stripped before supplementary detector-local checks
// (trailing sentence punctuation and space/dot/hyphen-grouped CCCD/accounts).
const PROTECTED_NON_PII_PATTERNS: readonly RegExp[] = [
  /(?<![\p{L}0-9-])GV-DEMO-[A-Z0-9]{2,8}(?![\p{L}0-9])/giu,
  /(?<![A-Za-z])GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{7}(?!\d)/gi,
  /(?<![\d/.-])\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}(?![\d/.-])/g,
  /(?<![\d/.-])\d{4}[/.-]\d{1,2}[/.-]\d{1,2}(?![\d/.-])/g,
  /(?<![\d:])\d{1,2}:\d{2}(?::\d{2})?(?![\d:])/g,
  /(?<![\d.,])[1-9]\d{0,2}(?:[.,]\d{3})+(?![\d.,])/g,
]

const LABELED_CCCD_EXTENDED_RE =
  /(?:(?:số\s+)?(?:CCCD|CMND)(?:\s+số)?)(?:\s*[:#.-])?\s*(\d(?:[\s.-]?\d){8,11})(?![A-Za-z0-9]|[.,/-]\d)/giu
const GROUPED_OR_PUNCT_CCCD_12_RE = /(?<![A-Za-z0-9.,/])(?<![A-Za-z0-9]-)0(?:[\s.-]?\d){11}(?![A-Za-z0-9]|[.,/-]\d)/g
const LABELED_ACCOUNT_EXTENDED_RE =
  /(?:số\s+tài\s+khoản|tài\s+khoản|STK|số\s*TK|so\s*TK|(?<!\p{L})(?:TK|ACC))(?:\s*[:#.-])?\s*(\d(?:[\s.-]?\d){7,19})(?![A-Za-z0-9]|[.,/-]\d)/giu
const STANDALONE_ACCOUNT_PUNCT_RE = /(?<![A-Za-z0-9.,/])(?<![A-Za-z0-9]-)\d{9,16}(?![A-Za-z0-9]|[.,/-]\d)/g

// Unformatted >=100M VND amounts (9–12 digits starting with 1-9, never leading 0,
// capped at 12 digits so 13+ digit bank accounts like 14-digit Techcombank accounts
// are never treated as amounts) immediately followed by a Vietnamese currency suffix
// (word-boundary guarded so e.g. "địa chỉ" is not matched).
const UNLABELED_CURRENCY_AMOUNT_RE =
  /(?<![\p{L}0-9.,/+])(?<![\p{L}0-9]-)([1-9]\d{8,11})[ \t]*(?:₫|(?:đồng|vn[dđ]|đ)(?![\p{L}0-9]))/giu
const PII_LABEL_PREFIX_RE =
  /(?:(?<!\p{L})(?:số\s{1,4}tài\s{1,4}khoản|so\s{1,4}tai\s{1,4}khoan|tài\s{1,4}khoản|tai\s{1,4}khoan|số\s{0,4}TK|so\s{0,4}TK|SOTK|STK|TK|ACC|CCCD|CMND|ĐTDĐ|DTDD|SĐT|SDT|ĐT|DT|TEL|PHONE)(?:\s{1,4}(?:số|so))?)(?:\s{0,4}[:#.\-=])?\s{0,4}(?:\d{1,6}[\s.-]{1,2}){0,4}$/iu
const UNAMBIGUOUS_PII_LABEL_WITH_QUALIFIER_RE =
  /(?<!\p{L})(?:số\s{1,4}tài\s{1,4}khoản|so\s{1,4}tai\s{1,4}khoan|số\s{0,4}TK|so\s{0,4}TK|SOTK|STK|CCCD|CMND)[^\d.;\n]{0,32}$/iu
const BANK_QUALIFIED_ACCOUNT_PREFIX_RE =
  /(?<![\p{L}0-9])(?:(?:tài\s{1,4}khoản|tai\s{1,4}khoan|TK|ACC)(?:\s{0,4}[:#.\-=]\s{0,4}|\s{1,4})(?:ngân\s{1,4}hàng|ngan\s{1,4}hang)|(?:(?:tài\s{1,4}khoản|tai\s{1,4}khoan|TK|ACC)(?:\s{0,4}[:#.\-=]\s{0,4}|\s{1,4}))?(?:(?:ngân\s{1,4}hàng|ngan\s{1,4}hang)\s{1,4})?(?:VCB|Vietcombank|TCB|Techcombank|BIDV|MB\s{0,2}Bank|(?<!(?<!(?<!\p{L})(?:đợt|dot|lần|lan|kỳ|ky|tháng|thang|quý|quy|năm|nam|ngày|ngay|phần|phan|mục|muc|bước|buoc|số|so)[^\S\r\n]{1,4})(?<![\p{L}0-9/.-])\d{1,6}(?:[.,]\d{1,3})?[^\S\r\n]{1,4})MB|ACB|VP\s{0,2}Bank|TP\s{0,2}Bank|Vietin\s{0,2}Bank|CTG|Sacombank|STB|Agribank|OCB|VIB|MSB|HD\s{0,2}Bank|SHB|Shinhan(?:\s{0,2}Bank)?|Eximbank|SeA\s{0,2}Bank|LP\s{0,2}Bank|Nam\s{0,2}A\s{0,2}Bank|ABBANK|Bac\s{0,2}A\s{0,2}Bank|PVcom\s{0,2}Bank|Viet\s{0,2}Bank|Kienlong\s{0,2}Bank|BV\s{0,2}Bank|NCB|PG\s{0,2}Bank|Co-opBank|Woori|HSBC))[\s,:#.\-=]{1,4}$/iu
const LEADING_ZERO_GROUP_PREFIX_RE = /(?:^|[^\p{L}0-9/:])0\d{2,5}[\s.-]{1,2}$/u
const VN_INTL_PHONE_PREFIX_RE = /(?:^|[^\p{L}0-9])(?:\+?84)[\s.-]{1,4}$/u
const VN_INTL_PHONE_DIGITS_RE = /^84(?:[35789]\d{8}|2\d{9})$/

/**
 * Strips unlabeled unformatted `>=100M` VND currency amounts (e.g. `150000000 đ`,
 * `150000000VND`, `200000000 đồng`, `120000000₫`) so they do not trigger false-positive
 * `bank_account` warnings, while strictly preserving leading-zero IDs/phones,
 * international `84...` phone numbers, 13+ digit bank accounts, and any number
 * preceded by a PII label (including bank-qualified or grouped prefixes).
 */
export function stripUnlabeledCurrencyAmounts(text: string): string {
  const re = new RegExp(UNLABELED_CURRENCY_AMOUNT_RE.source, UNLABELED_CURRENCY_AMOUNT_RE.flags)
  return text.replace(re, (full, digits: string, offset: number) => {
    if (VN_INTL_PHONE_DIGITS_RE.test(digits)) {
      return full
    }
    const prefix = text.slice(Math.max(0, offset - 64), offset)
    if (
      LEADING_ZERO_GROUP_PREFIX_RE.test(prefix) ||
      VN_INTL_PHONE_PREFIX_RE.test(prefix) ||
      PII_LABEL_PREFIX_RE.test(prefix) ||
      UNAMBIGUOUS_PII_LABEL_WITH_QUALIFIER_RE.test(prefix) ||
      BANK_QUALIFIED_ACCOUNT_PREFIX_RE.test(prefix)
    ) {
      return full
    }
    return " "
  })
}

function countMatches(text: string, regex: RegExp): number {
  const re = new RegExp(regex.source, regex.flags)
  let count = 0
  while (re.exec(text) !== null) {
    count += 1
  }
  return count
}

function stripProtectedNonPii(text: string): string {
  let cleaned = text
  for (const pattern of PROTECTED_NON_PII_PATTERNS) {
    cleaned = cleaned.replace(new RegExp(pattern.source, pattern.flags), " ")
  }
  return cleaned
}

/**
 * Pure browser-local Decree 13 PII detector for disbursement text fields.
 * Reuses `maskStatementDescription` (read-only) so `GV...` reference codes,
 * dates, times, formatted VND amounts, unlabeled unformatted `>=100M` VND
 * currency amounts, and already-masked tokens (`****1234`) never trigger false
 * positives, adds email detection, and supplements with detector-local checks
 * for sentence-punctuated or grouped CCCD/account numbers.
 */
export function detectTextPiiKinds(raw: string): DisbursementPiiKind[] {
  const text = raw.trim()
  if (!text) return []

  const kinds = new Set<DisbursementPiiKind>()
  let prepared = stripUnlabeledCurrencyAmounts(text)
  prepared = prepared.replace(new RegExp(DATE_RANGE_RE.source, DATE_RANGE_RE.flags), " ")
  const landlineRe = new RegExp(UNLABELED_VN_LANDLINE_RE.source, UNLABELED_VN_LANDLINE_RE.flags)
  prepared = prepared.replace(landlineRe, () => {
    kinds.add("phone")
    return " "
  })
  const bracketedLandlineRe = new RegExp(BRACKETED_VN_LANDLINE_RE.source, BRACKETED_VN_LANDLINE_RE.flags)
  prepared = prepared.replace(bracketedLandlineRe, () => {
    kinds.add("phone")
    return " "
  })
  const maskResult = maskStatementDescription(prepared)

  if (maskResult.redactions > 0) {
    const cccd12Delta = countMatches(maskResult.masked, CCCD_12_MASK_RE) - countMatches(prepared, CCCD_12_MASK_RE)
    const labeledCccdShortDelta =
      countMatches(maskResult.masked, LABELED_CCCD_SHORT_MASK_RE) - countMatches(prepared, LABELED_CCCD_SHORT_MASK_RE)
    const rawPhoneDelta = countMatches(maskResult.masked, PHONE_MASK_RE) - countMatches(prepared, PHONE_MASK_RE)
    const phoneDelta = Math.max(0, rawPhoneDelta - Math.max(0, labeledCccdShortDelta))
    const accountDelta = countMatches(maskResult.masked, ACCOUNT_MASK_RE) - countMatches(prepared, ACCOUNT_MASK_RE)

    if (phoneDelta > 0) kinds.add("phone")
    if (cccd12Delta > 0 || labeledCccdShortDelta > 0) kinds.add("cccd")
    if (accountDelta > 0) kinds.add("bank_account")
    if (kinds.size === 0) kinds.add("sensitive_number")
  }

  // Supplementary checks on unmasked residual text for trailing punctuation (e.g. "19034567890123.")
  // and space/dot/hyphen-grouped CCCD or labeled account numbers (e.g. "0012 0304 5678", "STK 1903 4567 8901 23").
  let residual = stripProtectedNonPii(maskResult.masked)
  const labeledCccdRe = new RegExp(LABELED_CCCD_EXTENDED_RE.source, LABELED_CCCD_EXTENDED_RE.flags)
  residual = residual.replace(labeledCccdRe, (full, digitsGroup: string) => {
    const digits = digitsGroup.replace(/\D/g, "")
    if (digits.length >= 9 && digits.length <= 12) {
      kinds.add("cccd")
      return " "
    }
    return full
  })

  const groupedCccdRe = new RegExp(GROUPED_OR_PUNCT_CCCD_12_RE.source, GROUPED_OR_PUNCT_CCCD_12_RE.flags)
  residual = residual.replace(groupedCccdRe, (full) => {
    const digits = full.replace(/\D/g, "")
    if (digits.length === 12) {
      kinds.add("cccd")
      return " "
    }
    return full
  })

  const labeledAccountRe = new RegExp(LABELED_ACCOUNT_EXTENDED_RE.source, LABELED_ACCOUNT_EXTENDED_RE.flags)
  residual = residual.replace(labeledAccountRe, (full, digitsGroup: string) => {
    const digits = digitsGroup.replace(/\D/g, "")
    if (digits.length >= 8 && digits.length <= 20) {
      kinds.add("bank_account")
      return " "
    }
    return full
  })

  if (countMatches(residual, STANDALONE_ACCOUNT_PUNCT_RE) > 0) {
    kinds.add("bank_account")
  }

  if (countMatches(text, EMAIL_REGEX) > 0) {
    kinds.add("email")
  }

  return Array.from(kinds)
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

export function formatPiiKindLabels(kinds: readonly DisbursementPiiKind[]): string {
  return kinds.map((kind) => PII_KIND_LABELS[kind]).join(", ")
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
