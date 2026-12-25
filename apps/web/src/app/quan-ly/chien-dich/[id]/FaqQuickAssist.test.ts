// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import type { CampaignType } from "@/lib/campaigns"

import { detectFaqPii, detectFaqTextPiiKinds, FAQ_STARTER_TEMPLATES, FaqQuickAssist } from "./FaqQuickAssist"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

let container: HTMLDivElement
let root: Root

function mountFaqFormFixture({
  prefix = "new_faq",
  campaignType,
  showTemplates = true,
  initialQuestion = "",
  initialAnswer = "",
}: {
  prefix?: string
  campaignType?: CampaignType
  showTemplates?: boolean
  initialQuestion?: string
  initialAnswer?: string
} = {}) {
  const form = document.createElement("form")

  const question = document.createElement("input")
  question.id = `${prefix}_question`
  question.name = "question"
  question.defaultValue = initialQuestion
  question.value = initialQuestion

  const answer = document.createElement("textarea")
  answer.id = `${prefix}_answer`
  answer.name = "answer"
  answer.defaultValue = initialAnswer
  answer.value = initialAnswer

  const assistHost = document.createElement("div")
  form.append(question, answer, assistHost)
  container.append(form)

  root = createRoot(assistHost)
  act(() => {
    root.render(
      createElement(FaqQuickAssist, {
        prefix,
        ...(campaignType !== undefined ? { campaignType } : {}),
        showTemplates,
      })
    )
  })

  return { form, question, answer, assistHost }
}

function typeInto(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  act(() => {
    el.value = value
    el.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
})

afterEach(() => {
  act(() => {
    root?.unmount()
  })
  container.remove()
})

describe("detectFaqTextPiiKinds & detectFaqPii (Decree 13 browser-local guard)", () => {
  it("flags Vietnamese phones, +84 phones, and labeled or unlabeled 02x landlines", () => {
    expect(detectFaqTextPiiKinds("Liên hệ 0912345678 để hỏi thêm")).toEqual(["phone"])
    expect(detectFaqTextPiiKinds("Zalo 0912.345.678")).toEqual(["phone"])
    expect(detectFaqTextPiiKinds("Hotline +84 912 345 678")).toEqual(["phone"])
    expect(detectFaqTextPiiKinds("SĐT: 02438123456")).toEqual(["phone"])
    expect(detectFaqTextPiiKinds("Gọi 024 3812 3456")).toEqual(["phone"])
    expect(detectFaqTextPiiKinds("Hotline 02438123456")).toEqual(["phone"])
    expect(detectFaqTextPiiKinds("+84 24 3812 3456")).toEqual(["phone"])
    expect(detectFaqTextPiiKinds("Văn phòng (024) 3812 3456")).toEqual(["phone"])
  })

  it("flags 12-digit CCCD, labeled CMND/CCCD, grouped digits, and trailing punctuation", () => {
    expect(detectFaqTextPiiKinds("CCCD 001203045678 của trưởng nhóm")).toEqual(["cccd"])
    expect(detectFaqTextPiiKinds("Số 001203045678")).toEqual(["cccd"])
    expect(detectFaqTextPiiKinds("CMND 123456789")).toEqual(["cccd"])
    expect(detectFaqTextPiiKinds("CCCD số 001203045678, xã A")).toEqual(["cccd"])
    expect(detectFaqTextPiiKinds("0012 0304 5678")).toEqual(["cccd"])
    expect(detectFaqTextPiiKinds("020203045678")).toEqual(["cccd"])
    expect(detectFaqTextPiiKinds("020 203 045 678")).toEqual(["cccd"])
  })

  it("flags bank account numbers (standalone, labeled, grouped, trailing punctuation, and bare bank-prefixed currency)", () => {
    expect(detectFaqTextPiiKinds("Chuyển STK 19034567890123")).toEqual(["bank_account"])
    expect(detectFaqTextPiiKinds("Tài khoản 19034567890123.")).toEqual(["bank_account"])
    expect(detectFaqTextPiiKinds("STK 1903 4567 8901 23")).toEqual(["bank_account"])
    expect(detectFaqTextPiiKinds("Vietcombank 1023456789 VND")).toEqual(["bank_account"])
    expect(detectFaqTextPiiKinds("VCB: 1023456789 đ")).toEqual(["bank_account"])
  })

  it("flags email addresses", () => {
    expect(detectFaqTextPiiKinds("Gửi mail về hotro@donvi.vn")).toEqual(["email"])
    expect(detectFaqTextPiiKinds("ban.to.chuc+faq@gmail.com")).toEqual(["email"])
  })

  it("does not false-positive on clean GV codes, dates, times, VND amounts, or already-masked tokens", () => {
    expect(detectFaqTextPiiKinds("Ghi đúng mã GV2345678 hoặc GV-DEMO-AB12 khi chuyển khoản")).toEqual([])
    expect(detectFaqTextPiiKinds("Giải ngân đợt 1 ngày 20/12/2026 lúc 14:30, tổng 25.000.000 đ")).toEqual([])
    expect(detectFaqTextPiiKinds("Giải ngân 09.12.2026-15.12.2026")).toEqual([])
    expect(detectFaqTextPiiKinds("Mục tiêu 150000000 đ (150,000,000 VND) hoàn thành trước 2027-03-15")).toEqual([])
    expect(detectFaqTextPiiKinds("Tài khoản công khai ****1234 nhận 200000000 đồng")).toEqual([])
    expect(detectFaqTextPiiKinds("")).toEqual([])
  })

  it("keeps all built-in give & back starter templates accurate, free of PII, and free of unfinished ASCII ellipses", () => {
    for (const type of ["give", "back"] as const) {
      expect(FAQ_STARTER_TEMPLATES[type]).toHaveLength(4)
      for (const tpl of FAQ_STARTER_TEMPLATES[type]) {
        expect(tpl.question).not.toContain("...")
        expect(tpl.answer).not.toContain("...")
        expect(detectFaqPii({ question: tpl.question, answer: tpl.answer })).toEqual([])
      }
    }
    const backUnderGoal = FAQ_STARTER_TEMPLATES.back.find((t) => t.id === "back_under_goal")
    expect(backUnderGoal?.answer).not.toContain("hoàn lại tiền")
    expect(backUnderGoal?.answer).not.toContain("Linh hoạt")
  })

  it("reports PII separately per field (question and answer)", () => {
    expect(
      detectFaqPii({
        question: "Gọi 0912345678 được không?",
        answer: "Hoặc gửi về hotro@example.vn kèm CCCD 001203045678",
      })
    ).toEqual([
      { field: "question", fieldLabel: "Câu hỏi", kinds: ["phone"] },
      { field: "answer", fieldLabel: "Câu trả lời", kinds: ["cccd", "email"] },
    ])
  })
})

describe("FaqQuickAssist DOM interactions & design invariants (DOS/Give#1227)", () => {
  it("renders 4 give starter chips by default with type='button', min-h-11, and InfoTip", () => {
    const { assistHost } = mountFaqFormFixture()
    const chips = Array.from(assistHost.querySelectorAll<HTMLButtonElement>("[data-faq-starter-chip]"))
    expect(chips).toHaveLength(4)
    expect(chips.map((c) => c.textContent?.trim())).toEqual([
      "Tiền ủng hộ đi về đâu?",
      "Xem sao kê công khai ở đâu?",
      "Quên ghi mã GV… thì sao?",
      "Khi nào giải ngân & xem hóa đơn?",
    ])
    for (const chip of chips) {
      expect(chip.type).toBe("button")
      expect(chip.className).toContain("min-h-11")
    }
    expect(assistHost.querySelector('[data-slot="infotip"]')).not.toBeNull()
    expect(assistHost.querySelector('[data-faq-pii-warning="true"]')).toBeNull()
  })

  it("renders 4 back starter chips when campaignType='back'", () => {
    const { assistHost } = mountFaqFormFixture({ campaignType: "back" })
    const chips = Array.from(assistHost.querySelectorAll<HTMLButtonElement>("[data-faq-starter-chip]"))
    expect(chips).toHaveLength(4)
    expect(chips.map((c) => c.textContent?.trim())).toEqual([
      "Nếu không đủ 100% mục tiêu?",
      "Khi nào giao phần quà?",
      "Xem sao kê dự án ở đâu?",
      "Quên ghi mã GV… khi thanh toán?",
    ])
  })

  it("populates question & answer in 1 tap when empty and switches cleanly between templates", () => {
    const { question, answer, assistHost } = mountFaqFormFixture({ campaignType: "give" })

    const firstChip = assistHost.querySelector<HTMLButtonElement>('[data-faq-starter-chip="give_where_money_goes"]')
    act(() => {
      firstChip?.click()
    })
    expect(question.value).toBe(FAQ_STARTER_TEMPLATES.give[0].question)
    expect(answer.value).toBe(FAQ_STARTER_TEMPLATES.give[0].answer)
    expect(firstChip?.getAttribute("aria-pressed")).toBe("true")

    const secondChip = assistHost.querySelector<HTMLButtonElement>('[data-faq-starter-chip="give_public_statement"]')
    act(() => {
      secondChip?.click()
    })
    expect(question.value).toBe(FAQ_STARTER_TEMPLATES.give[1].question)
    expect(answer.value).toBe(FAQ_STARTER_TEMPLATES.give[1].answer)
    expect(secondChip?.getAttribute("aria-pressed")).toBe("true")
    expect(assistHost.querySelector("[data-faq-overwrite-confirm]")).toBeNull()
  })

  it("prompts inline before overwriting custom text in question or answer and respects both choices", () => {
    const { question, answer, assistHost } = mountFaqFormFixture({ campaignType: "back" })
    const customQuestion = "Dự án có xuất hóa đơn VAT không?"
    const customAnswer = "Hiện tại dự án chưa hỗ trợ xuất hóa đơn VAT."
    typeInto(question, customQuestion)

    const targetChip = assistHost.querySelector<HTMLButtonElement>('[data-faq-starter-chip="back_reward_delivery"]')
    act(() => {
      targetChip?.click()
    })

    expect(question.value).toBe(customQuestion)
    const confirmBar = assistHost.querySelector('[data-faq-overwrite-confirm="back_reward_delivery"]')
    expect(confirmBar).not.toBeNull()
    expect(confirmBar?.getAttribute("role")).toBe("group")
    expect(confirmBar?.getAttribute("aria-label")).toBe("Xác nhận thay đổi mẫu câu hỏi")
    expect(confirmBar?.textContent).toContain("Thay bằng mẫu này")
    expect(confirmBar?.textContent).toContain("Giữ nội dung đang viết")

    // Both confirmation buttons have >=44px touch target
    const applyBtnPreview = assistHost.querySelector<HTMLButtonElement>('[data-faq-confirm-apply="true"]')
    const cancelBtn = assistHost.querySelector<HTMLButtonElement>('[data-faq-confirm-cancel="true"]')
    expect(applyBtnPreview?.className).toContain("min-h-11")
    expect(cancelBtn?.className).toContain("min-h-11")

    // Cancel preserves custom text and restores focus to triggering chip
    act(() => {
      cancelBtn?.click()
    })
    expect(question.value).toBe(customQuestion)
    expect(assistHost.querySelector("[data-faq-overwrite-confirm]")).toBeNull()
    expect(document.activeElement).toBe(targetChip)

    // Also prompts when only answer has custom text
    typeInto(question, "")
    typeInto(answer, customAnswer)
    act(() => {
      targetChip?.click()
    })
    expect(answer.value).toBe(customAnswer)
    expect(assistHost.querySelector('[data-faq-overwrite-confirm="back_reward_delivery"]')).not.toBeNull()

    // Confirm replaces both fields with the chosen template
    const applyBtn = assistHost.querySelector<HTMLButtonElement>('[data-faq-confirm-apply="true"]')
    act(() => {
      applyBtn?.click()
    })
    expect(question.value).toBe(FAQ_STARTER_TEMPLATES.back[1].question)
    expect(answer.value).toBe(FAQ_STARTER_TEMPLATES.back[1].answer)
    expect(assistHost.querySelector("[data-faq-overwrite-confirm]")).toBeNull()
  })

  it("shows live non-blocking Decree 13 warning (role='alert') on both new and edit forms and clears when removed", async () => {
    // 1. New form
    const { question, answer, assistHost, form } = mountFaqFormFixture({ prefix: "new_faq" })

    typeInto(question, "Gọi 0912345678 có được không?")
    let alert = assistHost.querySelector('[data-faq-pii-warning="true"]')
    expect(alert).not.toBeNull()
    expect(alert?.getAttribute("role")).toBe("alert")
    expect(alert?.textContent).toContain("Nghị định 13/2023")
    expect(alert?.querySelector('[data-faq-pii-field="question"]')?.textContent).toContain("Số điện thoại")

    typeInto(question, "Quên ghi mã GV2345678 thì sao?")
    expect(assistHost.querySelector('[data-faq-pii-warning="true"]')).toBeNull()

    typeInto(answer, "Chuyển STK 19034567890123 hoặc email test@example.vn")
    alert = assistHost.querySelector('[data-faq-pii-warning="true"]')
    expect(alert?.querySelector('[data-faq-pii-field="answer"]')?.textContent).toContain("Số tài khoản ngân hàng")
    expect(alert?.querySelector('[data-faq-pii-field="answer"]')?.textContent).toContain("Địa chỉ email")

    // Form reset clears alert
    await act(async () => {
      form.reset()
      await new Promise((r) => setTimeout(r, 10))
    })
    expect(assistHost.querySelector('[data-faq-pii-warning="true"]')).toBeNull()

    // Unmount and verify edit form (`showTemplates: false`) also detects initial & edited PII
    act(() => {
      root.unmount()
    })
    container.innerHTML = ""

    const editFixture = mountFaqFormFixture({
      prefix: "faq_66666666-6666-4666-8666-666666666600",
      showTemplates: false,
      initialQuestion: "Liên hệ hỗ trợ",
      initialAnswer: "Gửi về btc@example.vn",
    })
    await act(async () => {
      await Promise.resolve()
    })

    expect(editFixture.assistHost.querySelectorAll("[data-faq-starter-chip]")).toHaveLength(0)
    expect(editFixture.assistHost.querySelector('[data-slot="infotip"]')).not.toBeNull()
    expect(editFixture.assistHost.querySelector('[data-faq-pii-warning="true"]')?.getAttribute("role")).toBe("alert")

    typeInto(editFixture.answer, "Nhắn tin qua mục Cập nhật trên trang chiến dịch.")
    expect(editFixture.assistHost.querySelector('[data-faq-pii-warning="true"]')).toBeNull()
  })

  it("uses only Give semantic tokens, zero raw Tailwind palette classes, and zero network/DB/AI imports", () => {
    const src = readFileSync(resolve(__dirname, "./FaqQuickAssist.tsx"), "utf8")
    expect(src.startsWith('"use client"')).toBe(true)
    expect(src).toContain('from "@/lib/pii-guard"')
    expect(src).not.toContain("DisbursementExplainAssist")
    expect(src).not.toMatch(RAW_PALETTE_CLASS)
    expect(src).not.toContain("fetch(")
    expect(src).not.toContain("@/lib/supabase")
    expect(src).not.toContain('from "ai"')
    expect(src).not.toContain("@ai-sdk/")
  })
})
