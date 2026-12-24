// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import type { CampaignType } from "@/lib/campaigns"

import { detectUpdatePii, UPDATE_STARTER_TEMPLATES, UpdateQuickAssist } from "./UpdateQuickAssist"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

let container: HTMLDivElement
let root: Root

function mountUpdateFormFixture({
  prefix = "update",
  campaignType,
  showTemplates = true,
  initialTitle = "",
  initialBody = "",
}: {
  prefix?: string
  campaignType?: CampaignType
  showTemplates?: boolean
  initialTitle?: string
  initialBody?: string
} = {}) {
  const form = document.createElement("form")

  const title = document.createElement("input")
  title.id = `${prefix}_title`
  title.name = "title"
  title.defaultValue = initialTitle
  title.value = initialTitle

  const body = document.createElement("textarea")
  body.id = `${prefix}_body`
  body.name = "body"
  body.defaultValue = initialBody
  body.value = initialBody

  const assistHost = document.createElement("div")
  form.append(title, body, assistHost)
  container.append(form)

  root = createRoot(assistHost)
  act(() => {
    root.render(
      createElement(UpdateQuickAssist, {
        prefix,
        ...(campaignType !== undefined ? { campaignType } : {}),
        showTemplates,
        initialTitle,
        initialBody,
      })
    )
  })

  return { form, title, body, assistHost }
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

describe("detectUpdatePii & UPDATE_STARTER_TEMPLATES (DOS/Give#1248)", () => {
  it("reports Decree 13 PII separately for title and body across phone, CCCD, bank account, and email", () => {
    expect(
      detectUpdatePii({
        title: "Liên hệ 0912345678 nhận quà",
        body: "Chuyển STK 19034567890123, CCCD 001203045678 hoặc email hotro@example.vn",
      })
    ).toEqual([
      { field: "title", fieldLabel: "Tiêu đề", kinds: ["phone"] },
      { field: "body", fieldLabel: "Nội dung", kinds: ["cccd", "bank_account", "email"] },
    ])
  })

  it("does not false-positive on clean GV codes, dates, VND amounts, or masked accounts", () => {
    expect(
      detectUpdatePii({
        title: "Giải ngân đợt 1 ngày 20/12/2026",
        body: "Tổng chi 25.000.000 đ (150000000 đồng) cho mã GV2345678 từ tài khoản ****1234.",
      })
    ).toEqual([])
  })

  it("keeps all built-in give & back starter templates free of PII, within limits, and free of ASCII ellipses", () => {
    for (const type of ["give", "back"] as const) {
      expect(UPDATE_STARTER_TEMPLATES[type]).toHaveLength(4)
      for (const tpl of UPDATE_STARTER_TEMPLATES[type]) {
        expect(tpl.title.length).toBeGreaterThanOrEqual(2)
        expect(tpl.title.length).toBeLessThanOrEqual(200)
        expect(tpl.body.length).toBeGreaterThan(20)
        expect(tpl.title).not.toContain("...")
        expect(tpl.body).not.toContain("...")
        expect(detectUpdatePii({ title: tpl.title, body: tpl.body })).toEqual([])
      }
    }
  })
})

describe("UpdateQuickAssist DOM interactions, ARIA & design invariants (DOS/Give#1248)", () => {
  it("renders 4 give starter chips by default with role='group', type='button', min-h-11, and InfoTip", () => {
    const { assistHost } = mountUpdateFormFixture()
    const group = assistHost.querySelector('[role="group"][aria-label="Mẫu cập nhật gợi ý"]')
    expect(group).not.toBeNull()

    const chips = Array.from(assistHost.querySelectorAll<HTMLButtonElement>("[data-update-starter-chip]"))
    expect(chips).toHaveLength(4)
    expect(chips.map((c) => c.textContent?.trim())).toEqual([
      "Đã tiếp nhận & bắt đầu triển khai",
      "Cập nhật giải ngân & hóa đơn",
      "Đã trao quà thực tế",
      "Cảm ơn & tổng kết đợt",
    ])
    for (const chip of chips) {
      expect(chip.type).toBe("button")
      expect(chip.className).toContain("min-h-11")
    }
    expect(assistHost.querySelector('[data-slot="infotip"]')).not.toBeNull()
    expect(assistHost.querySelector('[data-update-pii-warning="true"]')).toBeNull()
  })

  it("renders 4 back starter chips when campaignType='back'", () => {
    const { assistHost } = mountUpdateFormFixture({ campaignType: "back" })
    const chips = Array.from(assistHost.querySelectorAll<HTMLButtonElement>("[data-update-starter-chip]"))
    expect(chips).toHaveLength(4)
    expect(chips.map((c) => c.textContent?.trim())).toEqual([
      "Cập nhật tiến độ sản xuất",
      "Mở khảo sát địa chỉ nhận quà",
      "Bắt đầu giao phần quà",
      "Cảm ơn người đồng hành",
    ])
  })

  it("fills title and body in 1 tap when empty and switches cleanly between starter templates", () => {
    const { title, body, assistHost } = mountUpdateFormFixture({ campaignType: "give" })

    const firstChip = assistHost.querySelector<HTMLButtonElement>('[data-update-starter-chip="give_received_start"]')
    act(() => {
      firstChip?.click()
    })
    expect(title.value).toBe(UPDATE_STARTER_TEMPLATES.give[0].title)
    expect(body.value).toBe(UPDATE_STARTER_TEMPLATES.give[0].body)
    expect(firstChip?.getAttribute("aria-pressed")).toBe("true")

    const secondChip = assistHost.querySelector<HTMLButtonElement>(
      '[data-update-starter-chip="give_disbursement_receipts"]'
    )
    act(() => {
      secondChip?.click()
    })
    expect(title.value).toBe(UPDATE_STARTER_TEMPLATES.give[1].title)
    expect(body.value).toBe(UPDATE_STARTER_TEMPLATES.give[1].body)
    expect(secondChip?.getAttribute("aria-pressed")).toBe("true")
    expect(assistHost.querySelector("[data-update-overwrite-confirm]")).toBeNull()
  })

  it("prompts inline before overwriting custom text in title or body and respects both cancel & confirm", () => {
    const { title, body, assistHost } = mountUpdateFormFixture({ campaignType: "back" })
    const customTitle = "Thông báo lịch gặp gỡ người ủng hộ"
    const customBody = "Đội ngũ sẽ tổ chức buổi chia sẻ trực tuyến vào cuối tuần này."
    typeInto(title, customTitle)

    const targetChip = assistHost.querySelector<HTMLButtonElement>('[data-update-starter-chip="back_shipping_started"]')
    act(() => {
      targetChip?.click()
    })

    expect(title.value).toBe(customTitle)
    const confirmBar = assistHost.querySelector('[data-update-overwrite-confirm="back_shipping_started"]')
    expect(confirmBar).not.toBeNull()
    expect(confirmBar?.getAttribute("role")).toBe("group")
    expect(confirmBar?.getAttribute("aria-label")).toBe("Xác nhận thay đổi mẫu cập nhật")

    const applyBtnPreview = assistHost.querySelector<HTMLButtonElement>('[data-update-confirm-apply="true"]')
    const cancelBtn = assistHost.querySelector<HTMLButtonElement>('[data-update-confirm-cancel="true"]')
    expect(applyBtnPreview?.className).toContain("min-h-11")
    expect(cancelBtn?.className).toContain("min-h-11")

    // Cancel preserves custom text and restores focus to triggering chip
    act(() => {
      cancelBtn?.click()
    })
    expect(title.value).toBe(customTitle)
    expect(assistHost.querySelector("[data-update-overwrite-confirm]")).toBeNull()
    expect(document.activeElement).toBe(targetChip)

    // Also guards when only body has custom text
    typeInto(title, "")
    typeInto(body, customBody)
    act(() => {
      targetChip?.click()
    })
    expect(body.value).toBe(customBody)
    expect(assistHost.querySelector('[data-update-overwrite-confirm="back_shipping_started"]')).not.toBeNull()

    // Confirm replaces both fields with selected starter template
    const applyBtn = assistHost.querySelector<HTMLButtonElement>('[data-update-confirm-apply="true"]')
    act(() => {
      applyBtn?.click()
    })
    expect(title.value).toBe(UPDATE_STARTER_TEMPLATES.back[2].title)
    expect(body.value).toBe(UPDATE_STARTER_TEMPLATES.back[2].body)
    expect(assistHost.querySelector("[data-update-overwrite-confirm]")).toBeNull()
  })

  it("shows live non-blocking Decree 13 Callout (role='status', aria-live='polite') reminding updates are permanent on new & draft edit forms", async () => {
    // 1. New update form
    const { title, body, assistHost, form } = mountUpdateFormFixture({ prefix: "update" })

    typeInto(title, "Gọi 0912345678 khi cần hỗ trợ")
    let warning = assistHost.querySelector('[data-update-pii-warning="true"]')
    expect(warning).not.toBeNull()
    expect(warning?.getAttribute("role")).toBe("status")
    expect(warning?.getAttribute("aria-live")).toBe("polite")
    expect(warning?.textContent).toContain("Nghị định 13/2023")
    expect(warning?.textContent).toContain("hồ sơ vĩnh viễn, không thể sửa hay xóa")
    expect(warning?.querySelector('[data-update-pii-field="title"]')?.textContent).toContain("Số điện thoại")

    typeInto(title, "Đã trao 120 phần quà đợt 1")
    expect(assistHost.querySelector('[data-update-pii-warning="true"]')).toBeNull()

    typeInto(body, "Chuyển STK 19034567890123, CCCD 001203045678 hoặc mail btc@example.vn")
    warning = assistHost.querySelector('[data-update-pii-warning="true"]')
    const bodyItem = warning?.querySelector('[data-update-pii-field="body"]')?.textContent ?? ""
    expect(bodyItem).toContain("Số CCCD / CMND")
    expect(bodyItem).toContain("Số tài khoản ngân hàng")
    expect(bodyItem).toContain("Địa chỉ email")

    // Form reset clears warning
    await act(async () => {
      form.reset()
      await new Promise((r) => setTimeout(r, 10))
    })
    expect(assistHost.querySelector('[data-update-pii-warning="true"]')).toBeNull()

    // 2. Draft edit form (`showTemplates: false`) hides chips and flags initial & edited PII
    act(() => {
      root.unmount()
    })
    container.innerHTML = ""

    const draftFixture = mountUpdateFormFixture({
      prefix: "update_77777777-7777-4777-8777-777777777700",
      showTemplates: false,
      initialTitle: "Cập nhật đợt 2",
      initialBody: "Liên hệ btc@example.vn để nhận hóa đơn",
    })
    await act(async () => {
      await Promise.resolve()
    })

    expect(draftFixture.assistHost.querySelectorAll("[data-update-starter-chip]")).toHaveLength(0)
    expect(draftFixture.assistHost.querySelector('[data-slot="infotip"]')).not.toBeNull()
    const draftWarning = draftFixture.assistHost.querySelector('[data-update-pii-warning="true"]')
    expect(draftWarning?.getAttribute("role")).toBe("status")
    expect(draftWarning?.getAttribute("aria-live")).toBe("polite")
    expect(draftWarning?.querySelector('[data-update-pii-field="body"]')?.textContent).toContain("Địa chỉ email")

    typeInto(draftFixture.body, "Chứng từ đợt 2 đã được công khai trong mục Sao kê.")
    expect(draftFixture.assistHost.querySelector('[data-update-pii-warning="true"]')).toBeNull()
  })

  it("uses only Give semantic tokens, zero raw Tailwind palette classes, and zero network/DB/AI imports", () => {
    const src = readFileSync(resolve(__dirname, "./UpdateQuickAssist.tsx"), "utf8")
    expect(src.startsWith('"use client"')).toBe(true)
    expect(src).toContain('from "./giai-ngan/DisbursementExplainAssist"')
    expect(src).not.toMatch(RAW_PALETTE_CLASS)
    expect(src).not.toContain("fetch(")
    expect(src).not.toContain("@/lib/supabase")
    expect(src).not.toContain('from "ai"')
    expect(src).not.toContain("@ai-sdk/")
  })
})
