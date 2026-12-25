// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignType } from "@/lib/campaigns"

import {
  detectUpdatePii,
  UPDATE_PII_DEBOUNCE_MS,
  UPDATE_PII_DEBOUNCE_THRESHOLD,
  UPDATE_STARTER_TEMPLATES,
  UpdateQuickAssist,
} from "./UpdateQuickAssist"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

let container: HTMLDivElement
let root: Root

async function mountUpdateFormFixture({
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
  await act(async () => {
    root.render(
      createElement(UpdateQuickAssist, {
        prefix,
        ...(campaignType !== undefined ? { campaignType } : {}),
        showTemplates,
        initialTitle,
        initialBody,
      })
    )
    await Promise.resolve()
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
  it("renders 4 give starter chips by default with role='group', type='button', min-h-11, and InfoTip", async () => {
    const { assistHost } = await mountUpdateFormFixture()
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

  it("renders 4 back starter chips when campaignType='back'", async () => {
    const { assistHost } = await mountUpdateFormFixture({ campaignType: "back" })
    const chips = Array.from(assistHost.querySelectorAll<HTMLButtonElement>("[data-update-starter-chip]"))
    expect(chips).toHaveLength(4)
    expect(chips.map((c) => c.textContent?.trim())).toEqual([
      "Cập nhật tiến độ sản xuất",
      "Mở khảo sát địa chỉ nhận quà",
      "Bắt đầu giao phần quà",
      "Cảm ơn người đồng hành",
    ])
  })

  it("fills title and body in 1 tap when empty and switches cleanly between starter templates", async () => {
    const { title, body, assistHost } = await mountUpdateFormFixture({ campaignType: "give" })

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

  it("prompts inline before overwriting custom text in title or body and respects both cancel & confirm", async () => {
    const { title, body, assistHost } = await mountUpdateFormFixture({ campaignType: "back" })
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

  it("shows live non-blocking Decree 13 Callout inside an always-mounted polite status region reminding updates are permanent on new & draft edit forms", async () => {
    // 1. New update form: live region is mounted even before any PII is entered
    const { title, body, assistHost, form } = await mountUpdateFormFixture({ prefix: "update" })

    const liveRegion = assistHost.querySelector('[data-update-pii-live-region="true"]')
    expect(liveRegion).not.toBeNull()
    expect(liveRegion?.getAttribute("role")).toBe("status")
    expect(liveRegion?.getAttribute("aria-live")).toBe("polite")
    expect(assistHost.querySelector('[data-update-pii-warning="true"]')).toBeNull()

    typeInto(title, "Gọi 0912345678 khi cần hỗ trợ")
    let warning = assistHost.querySelector('[data-update-pii-warning="true"]')
    expect(warning).not.toBeNull()
    expect(warning?.parentElement).toBe(liveRegion)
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

    // Form reset clears warning while keeping live region mounted
    await act(async () => {
      form.reset()
      await new Promise((r) => setTimeout(r, 10))
    })
    expect(assistHost.querySelector('[data-update-pii-warning="true"]')).toBeNull()
    expect(assistHost.querySelector('[data-update-pii-live-region="true"]')).not.toBeNull()

    // 2. Draft edit form (`showTemplates: false`) hides chips and flags initial & edited PII
    act(() => {
      root.unmount()
    })
    container.innerHTML = ""

    const draftFixture = await mountUpdateFormFixture({
      prefix: "update_77777777-7777-4777-8777-777777777700",
      showTemplates: false,
      initialTitle: "Cập nhật đợt 2",
      initialBody: "Liên hệ btc@example.vn để nhận hóa đơn",
    })

    expect(draftFixture.assistHost.querySelectorAll("[data-update-starter-chip]")).toHaveLength(0)
    expect(draftFixture.assistHost.querySelector('[data-slot="infotip"]')).not.toBeNull()
    const draftLiveRegion = draftFixture.assistHost.querySelector('[data-update-pii-live-region="true"]')
    expect(draftLiveRegion?.getAttribute("role")).toBe("status")
    expect(draftLiveRegion?.getAttribute("aria-live")).toBe("polite")
    const draftWarning = draftFixture.assistHost.querySelector('[data-update-pii-warning="true"]')
    expect(draftWarning?.parentElement).toBe(draftLiveRegion)
    expect(draftWarning?.querySelector('[data-update-pii-field="body"]')?.textContent).toContain("Địa chỉ email")

    typeInto(draftFixture.body, "Chứng từ đợt 2 đã được công khai trong mục Sao kê.")
    expect(draftFixture.assistHost.querySelector('[data-update-pii-warning="true"]')).toBeNull()
  })

  it("trim-normalizes matchedTemplate so leading/trailing whitespace edits keep active chip pressed (DOS/Give#1260)", async () => {
    const { title, body, assistHost } = await mountUpdateFormFixture({ campaignType: "give" })

    const firstChip = assistHost.querySelector<HTMLButtonElement>('[data-update-starter-chip="give_received_start"]')
    act(() => {
      firstChip?.click()
    })
    expect(firstChip?.getAttribute("aria-pressed")).toBe("true")

    // Add trailing/leading spaces and newlines to template title & body
    typeInto(title, `  ${UPDATE_STARTER_TEMPLATES.give[0].title}   `)
    typeInto(body, `\n${UPDATE_STARTER_TEMPLATES.give[0].body}\n  `)

    // Active chip must remain pressed in sync with hasCustomUpdateText
    expect(firstChip?.getAttribute("aria-pressed")).toBe("true")

    // Switching to another template still succeeds directly without false overwrite prompt
    const secondChip = assistHost.querySelector<HTMLButtonElement>(
      '[data-update-starter-chip="give_disbursement_receipts"]'
    )
    act(() => {
      secondChip?.click()
    })
    expect(assistHost.querySelector("[data-update-overwrite-confirm]")).toBeNull()
    expect(secondChip?.getAttribute("aria-pressed")).toBe("true")
    expect(title.value).toBe(UPDATE_STARTER_TEMPLATES.give[1].title)
  })

  it("debounces PII detection on long updates while keeping initial/immediate sync deterministic (DOS/Give#1260)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    try {
      const longCleanPrefix = "Cập nhật tiến độ triển khai dự án thiện nguyện minh bạch. ".repeat(12)
      expect(longCleanPrefix.length).toBeGreaterThanOrEqual(UPDATE_PII_DEBOUNCE_THRESHOLD)

      // 1. Initial long draft with PII must be flagged immediately (deterministic SSR/hydration)
      const draft = await mountUpdateFormFixture({
        prefix: "update_long_draft",
        showTemplates: false,
        initialTitle: "Tổng kết đợt 3",
        initialBody: `${longCleanPrefix} Liên hệ 0912345678`,
      })
      expect(draft.assistHost.querySelector('[data-update-pii-warning="true"]')).not.toBeNull()

      // 2. Typing into a long update debounces PII scan by UPDATE_PII_DEBOUNCE_MS
      act(() => {
        root.unmount()
      })
      container.innerHTML = ""

      const { body, assistHost } = await mountUpdateFormFixture({ prefix: "update_long_new" })
      typeInto(body, `${longCleanPrefix} Gọi 0912345678`)
      // Not shown synchronously before debounce window elapses
      expect(assistHost.querySelector('[data-update-pii-warning="true"]')).toBeNull()

      act(() => {
        vi.advanceTimersByTime(UPDATE_PII_DEBOUNCE_MS - 10)
      })
      expect(assistHost.querySelector('[data-update-pii-warning="true"]')).toBeNull()

      act(() => {
        vi.advanceTimersByTime(10)
      })
      expect(assistHost.querySelector('[data-update-pii-warning="true"]')).not.toBeNull()
      expect(assistHost.querySelector('[data-update-pii-field="body"]')?.textContent).toContain("Số điện thoại")

      // Applying a starter template cancels pending debounce and clears warning immediately
      typeInto(body, `${longCleanPrefix} SĐT 0988777666`)
      const firstChip = assistHost.querySelector<HTMLButtonElement>('[data-update-starter-chip="give_received_start"]')
      act(() => {
        firstChip?.click()
      })
      const confirmApply = assistHost.querySelector<HTMLButtonElement>('[data-update-confirm-apply="true"]')
      act(() => {
        confirmApply?.click()
      })
      expect(assistHost.querySelector('[data-update-pii-warning="true"]')).toBeNull()
      act(() => {
        vi.advanceTimersByTime(UPDATE_PII_DEBOUNCE_MS + 50)
      })
      expect(assistHost.querySelector('[data-update-pii-warning="true"]')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it("uses CSS.escape safely when restoring chip focus for prefixes with special selector characters (DOS/Give#1260)", async () => {
    const specialPrefix = 'update:"[special]\\1'
    const { title, assistHost } = await mountUpdateFormFixture({ prefix: specialPrefix, campaignType: "give" })
    typeInto(title, "Tiêu đề tự viết của người tổ chức")

    const chip = assistHost.querySelector<HTMLButtonElement>('[data-update-starter-chip="give_delivered_gifts"]')
    act(() => {
      chip?.click()
    })
    const cancelBtn = assistHost.querySelector<HTMLButtonElement>('[data-update-confirm-cancel="true"]')
    expect(cancelBtn).not.toBeNull()

    act(() => {
      cancelBtn?.click()
    })
    expect(document.activeElement).toBe(chip)
  })

  it("uses only Give semantic tokens, zero raw Tailwind palette classes, and zero network/DB/AI imports", () => {
    const src = readFileSync(resolve(__dirname, "./UpdateQuickAssist.tsx"), "utf8")
    expect(src.startsWith('"use client"')).toBe(true)
    expect(src).toContain('from "@/lib/pii-guard"')
    expect(src).toContain("CSS.escape")
    expect(src).not.toMatch(RAW_PALETTE_CLASS)
    expect(src).not.toContain("fetch(")
    expect(src).not.toContain("@/lib/supabase")
    expect(src).not.toContain('from "ai"')
    expect(src).not.toContain("@ai-sdk/")
  })
})
