"use client"

import clsx from "clsx"
import { useCallback, useEffect, useMemo, useState } from "react"

import { buttonClass } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { InfoTip } from "@/components/ui/InfoTip"
import type { CampaignType } from "@/lib/campaigns"
import { maskStatementDescription } from "@/lib/statement-checker/privacy-masker"

export interface FaqStarterTemplate {
  readonly id: string
  readonly label: string
  readonly question: string
  readonly answer: string
}

/**
 * 4 one-tap plain-Vietnamese starter FAQ chips per campaign type (`give` vs `back`)
 * for `/quan-ly/chien-dich/[id]` (DOS/Give#1227). 100% browser-local, 0 DB queries,
 * $0 AI spend.
 */
export const FAQ_STARTER_TEMPLATES: Record<CampaignType, readonly FaqStarterTemplate[]> = {
  give: [
    {
      id: "give_where_money_goes",
      label: "Tiền ủng hộ đi về đâu?",
      question: "Tiền ủng hộ đi về đâu?",
      answer:
        "100% tiền ủng hộ chuyển thẳng vào tài khoản công khai của chiến dịch. Toàn bộ khoản thu và khoản chi đều được đối soát và công khai trên trang sao kê của chiến dịch để mọi người cùng theo dõi.",
    },
    {
      id: "give_public_statement",
      label: "Xem sao kê công khai ở đâu?",
      question: "Xem sao kê công khai ở đâu?",
      answer:
        "Bạn có thể xem trực tiếp trong mục Sao kê ngay trên trang chiến dịch này. Danh sách khoản thu, khoản chi và chứng từ giải ngân đều mở công khai để ai cũng có thể tự kiểm tra.",
    },
    {
      id: "give_forgot_gv_code",
      label: "Quên ghi mã GV… thì sao?",
      question: "Quên ghi mã GV… thì sao?",
      answer:
        "Khoản chuyển của bạn vẫn vào tài khoản chiến dịch và vẫn xuất hiện trên sao kê công khai, nhưng chưa tự động gắn với mã ủng hộ của bạn. Hãy liên hệ ban tổ chức kèm thời gian và số tiền chuyển (không đăng công khai SĐT hay số tài khoản) để được hỗ trợ đối soát.",
    },
    {
      id: "give_disbursement_receipts",
      label: "Khi nào giải ngân & xem hóa đơn?",
      question: "Khi nào giải ngân & xem hóa đơn?",
      answer:
        "Các khoản chi được giải ngân theo tiến độ thực tế của chiến dịch. Sau mỗi đợt chi, ban tổ chức sẽ cập nhật mục đích chi cùng hóa đơn, chứng từ công khai ngay tại mục Sao kê và Cập nhật tiến độ.",
    },
  ],
  back: [
    {
      id: "back_under_goal",
      label: "Nếu không đủ 100% mục tiêu?",
      question: "Nếu không đủ 100% mục tiêu?",
      answer:
        "Bạn chỉ cam kết và chưa chuyển tiền trong thời gian gọi vốn. Nếu dự án không đạt đủ 100% mục tiêu khi hết hạn, mọi cam kết tự động hủy và bạn không phải chuyển tiền. Chỉ khi đạt mục tiêu, bạn mới nhận yêu cầu chuyển khoản thẳng vào tài khoản dự án.",
    },
    {
      id: "back_reward_delivery",
      label: "Khi nào giao phần quà?",
      question: "Khi nào giao phần quà?",
      answer:
        "Thời gian giao dự kiến được ghi rõ trên từng gói phần quà. Trước khi gửi, ban tổ chức sẽ gửi khảo sát thu thập địa chỉ nhận quà và cập nhật tiến độ sản xuất, vận chuyển công khai trên trang dự án.",
    },
    {
      id: "back_public_statement",
      label: "Xem sao kê dự án ở đâu?",
      question: "Xem sao kê dự án ở đâu?",
      answer:
        "Bạn có thể xem toàn bộ dòng tiền thu và chi công khai ngay trong mục Sao kê trên trang dự án này. Mọi khoản giải ngân đều đi kèm ghi chú mục đích chi và chứng từ liên quan.",
    },
    {
      id: "back_forgot_gv_code",
      label: "Quên ghi mã GV… khi thanh toán?",
      question: "Quên ghi mã GV… khi thanh toán?",
      answer:
        "Khoản chuyển của bạn vẫn vào tài khoản dự án và hiển thị trên sao kê, nhưng hệ thống chưa tự động gắn vào đơn phần quà của bạn. Hãy liên hệ ban tổ chức kèm thời gian và số tiền chuyển (không đăng công khai SĐT hay số tài khoản) để được khớp đơn kịp thời.",
    },
  ],
} as const

const ALL_TEMPLATES: readonly FaqStarterTemplate[] = [...FAQ_STARTER_TEMPLATES.give, ...FAQ_STARTER_TEMPLATES.back]
const ALL_TEMPLATE_QUESTIONS = new Set<string>(ALL_TEMPLATES.map((t) => t.question))
const ALL_TEMPLATE_ANSWERS = new Set<string>(ALL_TEMPLATES.map((t) => t.answer))

export type FaqPiiKind = "phone" | "cccd" | "bank_account" | "email" | "sensitive_number"

export interface FaqFieldPiiMatch {
  readonly field: "question" | "answer"
  readonly fieldLabel: string
  readonly kinds: readonly FaqPiiKind[]
}

const PII_KIND_LABELS: Record<FaqPiiKind, string> = {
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

// Unformatted >=100M VND amounts (9–12 digits starting with 1-9, never leading 0)
// immediately followed by a Vietnamese currency suffix.
const UNLABELED_CURRENCY_AMOUNT_RE =
  /(?<![\p{L}0-9.,/+])(?<![\p{L}0-9]-)([1-9]\d{8,11})[ \t]*(?:₫|(?:đồng|vn[dđ]|đ)(?![\p{L}0-9]))/giu
const PII_LABEL_PREFIX_RE =
  /(?:(?<!\p{L})(?:số\s{1,4}tài\s{1,4}khoản|so\s{1,4}tai\s{1,4}khoan|tài\s{1,4}khoản|tai\s{1,4}khoan|số\s{0,4}TK|so\s{0,4}TK|SOTK|STK|TK|ACC|CCCD|CMND|ĐTDĐ|DTDD|SĐT|SDT|ĐT|DT|TEL|PHONE)(?:\s{1,4}(?:số|so))?)(?:\s{0,4}[:#.\-=])?\s{0,4}(?:\d{1,6}[\s.-]{1,2}){0,4}$/iu
const UNAMBIGUOUS_PII_LABEL_WITH_QUALIFIER_RE =
  /(?<!\p{L})(?:số\s{1,4}tài\s{1,4}khoản|so\s{1,4}tai\s{1,4}khoan|số\s{0,4}TK|so\s{0,4}TK|SOTK|STK|CCCD|CMND)[^\d.;\n]{0,32}$/iu
const BANK_QUALIFIED_ACCOUNT_PREFIX_RE =
  /(?<!\p{L})(?:tài\s{1,4}khoản|tai\s{1,4}khoan|TK|ACC)(?:\s{0,4}[:#.\-=]\s{0,4}|\s{1,4})(?:(?:ngân\s{1,4}hàng|ngan\s{1,4}hang)(?:\s{1,4}(?:VCB|Vietcombank|TCB|Techcombank|BIDV|MBBank|MB|ACB|VPBank|TPBank|VietinBank|CTG|Sacombank|STB|Agribank|OCB|VIB|MSB|HDBank|SHB|ShinhanBank|Shinhan|Eximbank|SeABank|LPBank|NamABank|ABBANK|BacABank|PVcomBank|VietBank|KienlongBank|BVBank|NCB|PGBank|Co-opBank|Woori|HSBC))?|VCB|Vietcombank|TCB|Techcombank|BIDV|MBBank|MB|ACB|VPBank|TPBank|VietinBank|CTG|Sacombank|STB|Agribank|OCB|VIB|MSB|HDBank|SHB|ShinhanBank|Shinhan|Eximbank|SeABank|LPBank|NamABank|ABBANK|BacABank|PVcomBank|VietBank|KienlongBank|BVBank|NCB|PGBank|Co-opBank|Woori|HSBC)[\s,:#.\-=]{1,4}$/iu
const LEADING_ZERO_GROUP_PREFIX_RE = /(?:^|[^\p{L}0-9/:])0\d{2,5}[\s.-]{1,2}$/u
const VN_INTL_PHONE_PREFIX_RE = /(?:^|[^\p{L}0-9])(?:\+?84)[\s.-]{1,4}$/u
const VN_INTL_PHONE_DIGITS_RE = /^84(?:[35789]\d{8}|2\d{9})$/

function stripUnlabeledCurrencyAmounts(text: string): string {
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
 * Pure browser-local Decree 13 PII detector for campaign FAQ text fields.
 * Reuses `maskStatementDescription` (read-only) so clean `GV…` codes, dates,
 * times, formatted or unformatted VND amounts, and already-masked tokens
 * (`****1234`) do not false-positive, while flagging VN phones, CCCD/CMND,
 * bank account numbers, and emails.
 */
export function detectFaqTextPiiKinds(raw: string): FaqPiiKind[] {
  const text = raw.trim()
  if (!text) return []

  const kinds = new Set<FaqPiiKind>()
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

export function detectFaqPii(fields: { question: string; answer: string }): FaqFieldPiiMatch[] {
  const matches: FaqFieldPiiMatch[] = []
  const questionKinds = detectFaqTextPiiKinds(fields.question)
  if (questionKinds.length > 0) {
    matches.push({ field: "question", fieldLabel: "Câu hỏi", kinds: questionKinds })
  }
  const answerKinds = detectFaqTextPiiKinds(fields.answer)
  if (answerKinds.length > 0) {
    matches.push({ field: "answer", fieldLabel: "Câu trả lời", kinds: answerKinds })
  }
  return matches
}

export function formatFaqPiiKindLabels(kinds: readonly FaqPiiKind[]): string {
  return kinds.map((kind) => PII_KIND_LABELS[kind]).join(", ")
}

function hasCustomFaqText(question: string, answer: string): boolean {
  const q = question.trim()
  const a = answer.trim()
  const qCustom = q.length > 0 && !ALL_TEMPLATE_QUESTIONS.has(q)
  const aCustom = a.length > 0 && !ALL_TEMPLATE_ANSWERS.has(a)
  return qCustom || aCustom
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

export interface FaqQuickAssistProps {
  /** Prefix matching native form control IDs in `FaqFields`: `${prefix}_question` and `${prefix}_answer`. */
  prefix: string
  /** Campaign type tailoring the 4 starter chips (`give` charity vs `back` creative); defaults safely to `"give"`. */
  campaignType?: CampaignType
  /** Whether to render the 4 one-tap starter chips (true on new FAQ form, false on existing FAQ edit forms). */
  showTemplates?: boolean
}

/**
 * Browser-local FAQ quick-assist & Decree 13 PII guard for `FaqSection` (DOS/Give#1227):
 * - 4 one-tap plain-Vietnamese starter chips tailored to `give` vs `back` with safe
 *   overwrite confirmation when custom user text is present.
 * - Live browser-local Decree 13/2023 PII advisory warning (`role="alert"`, non-blocking)
 *   monitoring `#${prefix}_question` and `#${prefix}_answer` on both new and edit forms.
 */
export function FaqQuickAssist({ prefix, campaignType = "give", showTemplates = true }: FaqQuickAssistProps) {
  const templates = FAQ_STARTER_TEMPLATES[campaignType] ?? FAQ_STARTER_TEMPLATES.give

  const [questionValue, setQuestionValue] = useState("")
  const [answerValue, setAnswerValue] = useState("")
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null)
  const [pendingOverwrite, setPendingOverwrite] = useState<FaqStarterTemplate | null>(null)

  const syncFromDom = useCallback(() => {
    if (typeof document === "undefined") return
    const questionEl = document.getElementById(`${prefix}_question`) as HTMLInputElement | null
    const answerEl = document.getElementById(`${prefix}_answer`) as HTMLTextAreaElement | null
    const nextQuestion = questionEl?.value ?? ""
    const nextAnswer = answerEl?.value ?? ""
    setQuestionValue(nextQuestion)
    setAnswerValue(nextAnswer)

    const matchedTemplate = templates.find((t) => t.question === nextQuestion && t.answer === nextAnswer)
    setActiveTemplateId(matchedTemplate?.id ?? null)
    if (!hasCustomFaqText(nextQuestion, nextAnswer)) {
      setPendingOverwrite(null)
    }
  }, [prefix, templates])

  useEffect(() => {
    if (typeof document === "undefined") return
    const questionEl = document.getElementById(`${prefix}_question`) as HTMLInputElement | null
    const answerEl = document.getElementById(`${prefix}_answer`) as HTMLTextAreaElement | null
    const formEl = questionEl?.form ?? answerEl?.form ?? null

    let cancelled = false
    let resetTimer: ReturnType<typeof setTimeout> | undefined

    queueMicrotask(() => {
      if (!cancelled && (questionEl?.value || answerEl?.value)) {
        syncFromDom()
      }
    })

    const handleFieldEvent = () => {
      syncFromDom()
    }
    const handleReset = () => {
      setPendingOverwrite(null)
      setActiveTemplateId(null)
      if (resetTimer !== undefined) clearTimeout(resetTimer)
      resetTimer = setTimeout(() => {
        if (!cancelled) syncFromDom()
      }, 0)
    }

    questionEl?.addEventListener("input", handleFieldEvent)
    questionEl?.addEventListener("change", handleFieldEvent)
    answerEl?.addEventListener("input", handleFieldEvent)
    answerEl?.addEventListener("change", handleFieldEvent)
    formEl?.addEventListener("reset", handleReset)

    return () => {
      cancelled = true
      if (resetTimer !== undefined) clearTimeout(resetTimer)
      questionEl?.removeEventListener("input", handleFieldEvent)
      questionEl?.removeEventListener("change", handleFieldEvent)
      answerEl?.removeEventListener("input", handleFieldEvent)
      answerEl?.removeEventListener("change", handleFieldEvent)
      formEl?.removeEventListener("reset", handleReset)
    }
  }, [prefix, syncFromDom])

  const applyTemplate = useCallback(
    (template: FaqStarterTemplate) => {
      if (typeof document === "undefined") return
      const questionEl = document.getElementById(`${prefix}_question`) as HTMLInputElement | null
      const answerEl = document.getElementById(`${prefix}_answer`) as HTMLTextAreaElement | null

      if (questionEl) {
        setDomFieldValue(questionEl, template.question)
      }
      if (answerEl) {
        setDomFieldValue(answerEl, template.answer)
        answerEl.focus()
      }

      setQuestionValue(template.question)
      setAnswerValue(template.answer)
      setActiveTemplateId(template.id)
      setPendingOverwrite(null)
    },
    [prefix]
  )

  const handleChipClick = useCallback(
    (template: FaqStarterTemplate) => {
      const questionEl =
        typeof document !== "undefined"
          ? (document.getElementById(`${prefix}_question`) as HTMLInputElement | null)
          : null
      const answerEl =
        typeof document !== "undefined"
          ? (document.getElementById(`${prefix}_answer`) as HTMLTextAreaElement | null)
          : null
      const currentQuestion = questionEl?.value ?? questionValue
      const currentAnswer = answerEl?.value ?? answerValue

      if (hasCustomFaqText(currentQuestion, currentAnswer)) {
        setPendingOverwrite(template)
        return
      }
      applyTemplate(template)
    },
    [answerValue, applyTemplate, prefix, questionValue]
  )

  const handleCancelOverwrite = useCallback(() => {
    const cancelledId = pendingOverwrite?.id
    setPendingOverwrite(null)
    if (typeof document === "undefined") return
    const chipEl = cancelledId
      ? (document.querySelector(
          `[data-faq-prefix="${prefix}"] [data-faq-starter-chip="${cancelledId}"]`
        ) as HTMLButtonElement | null)
      : null
    if (chipEl) {
      chipEl.focus()
      return
    }
    const answerEl = document.getElementById(`${prefix}_answer`) as HTMLTextAreaElement | null
    answerEl?.focus()
  }, [pendingOverwrite, prefix])

  const piiMatches = useMemo(
    () => detectFaqPii({ question: questionValue, answer: answerValue }),
    [questionValue, answerValue]
  )

  const privacyInfoTip = (
    <InfoTip label="Vì sao Câu hỏi thường gặp không nên chứa dữ liệu cá nhân?">
      Câu hỏi thường gặp hiển thị công khai trên trang chiến dịch để mọi người cùng xem. Theo Nghị định 13/2023 về bảo
      vệ dữ liệu cá nhân, không ghi số điện thoại, số CCCD/CMND, số tài khoản ngân hàng hoặc email cá nhân tại đây. Bộ
      kiểm tra chạy hoàn toàn trên trình duyệt của bạn và không gửi dữ liệu ra ngoài.
    </InfoTip>
  )

  return (
    <div
      data-faq-quick-assist="true"
      data-faq-prefix={prefix}
      data-faq-campaign-type={campaignType}
      className="space-y-3"
    >
      {showTemplates ? (
        <div role="group" aria-label="Mẫu câu hỏi thường gặp gợi ý" className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-xs font-medium text-muted">Chọn nhanh câu hỏi phổ biến:</p>
            {privacyInfoTip}
          </div>
          <div className="flex flex-wrap gap-2">
            {templates.map((template) => {
              const isActive = activeTemplateId === template.id
              return (
                <button
                  key={template.id}
                  type="button"
                  data-faq-starter-chip={template.id}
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
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <p className="text-xs text-muted">Kiểm tra dữ liệu cá nhân tự động trên trình duyệt</p>
          {privacyInfoTip}
        </div>
      )}

      {showTemplates && pendingOverwrite && (
        <div
          role="status"
          data-faq-overwrite-confirm={pendingOverwrite.id}
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface p-3 text-sm text-fg"
        >
          <p className="min-w-0 flex-1">
            Ô câu hỏi hoặc câu trả lời đang có nội dung bạn tự viết. Thay bằng mẫu &ldquo;{pendingOverwrite.label}
            &rdquo;?
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-faq-confirm-apply="true"
              onClick={() => applyTemplate(pendingOverwrite)}
              className={buttonClass({ variant: "secondary", size: "sm", className: "min-h-11" })}
            >
              Thay bằng mẫu này
            </button>
            <button
              type="button"
              data-faq-confirm-cancel="true"
              onClick={handleCancelOverwrite}
              className="inline-flex min-h-11 cursor-pointer items-center rounded-md px-3 text-sm font-medium text-muted transition-colors duration-150 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none"
            >
              Giữ nội dung đang viết
            </button>
          </div>
        </div>
      )}

      {piiMatches.length > 0 && (
        <Callout
          tone="warning"
          role="alert"
          title="Cảnh báo lộ thông tin cá nhân (Nghị định 13/2023)"
          data-faq-pii-warning="true"
        >
          <p className="text-sm">
            Câu hỏi thường gặp sẽ hiển thị <strong>công khai</strong> trên trang chiến dịch. Trình duyệt phát hiện dấu
            hiệu dữ liệu cá nhân:
          </p>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {piiMatches.map((match) => (
              <li key={match.field} data-faq-pii-field={match.field}>
                <strong>{match.fieldLabel}:</strong> {formatFaqPiiKindLabels(match.kinds)}
              </li>
            ))}
          </ul>
          <p className="text-sm">
            Hãy xóa SĐT, số CCCD/CMND, số tài khoản hoặc email cá nhân và dùng hướng dẫn chung trước khi lưu.
          </p>
        </Callout>
      )}
    </div>
  )
}
