// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { StatementAiSummaryCard } from "./StatementAiSummaryCard"

const RAW_TAILWIND_PALETTE =
  /\b(?:bg|text|border|ring)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/

const SAMPLE_SHAREABLE_VI =
  "[Give.vn · Tóm tắt sao kê Bếp ăn vùng cao] Thu 85.000.000 ₫ · Chi 40.000.000 ₫ · Dư 45.000.000 ₫. Xem tại https://give.vn/chien-dich/bep-an-vung-cao/sao-ke"

describe("StatementAiSummaryCard", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement("div")
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
    vi.restoreAllMocks()
  })

  it("renders initial state with DESIGN.md semantic tokens, 0 network calls on mount, and InfoTip privacy badge", () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal("fetch", fetchSpy)

    const html = renderToStaticMarkup(
      createElement(StatementAiSummaryCard, {
        request: { mode: "public_campaign", slug: "bep-an-vung-cao" },
        headingLevel: "h2",
      })
    )

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(html).not.toMatch(RAW_TAILWIND_PALETTE)
    expect(html).not.toContain("rounded-full")
    expect(html).not.toContain("text-accent")
    expect(html).toContain("Tóm tắt sao kê bằng AI (1 chạm)")
    expect(html).toContain("0 byte thông tin cá nhân")
  })

  it("requests AI summary on 1-click trigger, renders Give AI or deterministic badge, highlights, watchouts, and copies shareable summary", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
      writable: true,
    })

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          summary: {
            headlineVi: "Chiến dịch Bếp ăn vùng cao đã tiếp nhận 85.000.000 ₫, giải ngân 40.000.000 ₫.",
            inflowOutflowDigestVi: "Tổng thu 85.000.000 ₫ từ 128 người ủng hộ. Tổng chi 40.000.000 ₫. Dư 45.000.000 ₫.",
            transparencyHighlightsVi: [
              "Đã giải trình chứng từ 38.000.000 ₫ / 40.000.000 ₫ (95% tổng tiền ra).",
              "Hạng mục chi chính: Mua hàng hóa & vật tư 38.000.000 ₫ (95%).",
            ],
            watchoutsVi: ["Còn 1 khoản tiền ra (2.000.000 ₫) đang chờ bổ sung chứng từ giải ngân."],
            decree93NoteVi: "Tuân thủ Nghị định 93/2021/NĐ-CP và Nghị định 13/2023/NĐ-CP (0 byte PII).",
            shareableSummaryVi: SAMPLE_SHAREABLE_VI,
            provider: "dosclaw",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    )
    vi.stubGlobal("fetch", fetchMock)

    act(() => {
      root.render(
        createElement(StatementAiSummaryCard, {
          request: { mode: "public_campaign", slug: "bep-an-vung-cao" },
          headingLevel: "h2",
        })
      )
    })

    expect(fetchMock).not.toHaveBeenCalled()
    const triggerBtn = container.querySelector<HTMLButtonElement>("[data-ai-summary-trigger]")!
    expect(triggerBtn).not.toBeNull()

    await act(async () => {
      triggerBtn.click()
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe("/api/statement-checker/ai-summary")
    expect(JSON.parse(String(init.body))).toEqual({
      mode: "public_campaign",
      slug: "bep-an-vung-cao",
    })

    const providerBadge = container.querySelector('[data-ai-summary-provider="dosclaw"]')
    expect(providerBadge?.textContent).toContain("Trợ lý AI Give")
    expect(providerBadge?.textContent).not.toMatch(/DOS\s*Claw/i)

    // DOS/Give#1348: privacy and provider badges wrap inside min-w-0 flex containers
    const privacyBadge = container.querySelector("[data-ai-summary-privacy-badge]")
    for (const badge of [privacyBadge, providerBadge]) {
      expect(badge).not.toBeNull()
      const classes = badge!.className.split(/\s+/)
      expect(classes).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(classes).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
      )
    }
    expect(container.querySelector("[data-ai-summary-headline]")?.textContent).toContain("85.000.000 ₫")
    expect(container.querySelectorAll("[data-ai-summary-highlights] li")).toHaveLength(2)
    expect(container.querySelector("[data-ai-summary-watchouts]")?.textContent).toContain("2.000.000 ₫")
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)
    expect(container.innerHTML).not.toContain("text-accent")
    expect(container.innerHTML).not.toContain("border-warning")

    const copyBtn = container.querySelector<HTMLButtonElement>("[data-ai-summary-copy]")!
    await act(async () => {
      copyBtn.click()
    })

    expect(writeTextMock).toHaveBeenCalledWith(SAMPLE_SHAREABLE_VI)
    expect(copyBtn.textContent).toContain("Đã sao chép tóm tắt")
    expect(container.querySelector("[data-ai-summary-live]")?.textContent).toContain("Đã sao chép")
  })

  it("displays Vietnamese rate-limit or server error banner cleanly and resets when request prop changes", async () => {
    const rateLimitMsg = "Bạn đã dùng quá giới hạn tóm tắt sao kê bằng AI (10 lần mỗi 15 phút). Thử lại sau 60 giây."
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: "rate_limited",
          messageVi: rateLimitMsg,
        }),
        { status: 429, headers: { "Content-Type": "application/json" } }
      )
    )
    vi.stubGlobal("fetch", fetchMock)

    act(() => {
      root.render(
        createElement(StatementAiSummaryCard, {
          request: { mode: "public_campaign", slug: "chien-dich-1" },
          headingLevel: "h3",
        })
      )
    })

    const triggerBtn = container.querySelector<HTMLButtonElement>("[data-ai-summary-trigger]")!
    await act(async () => {
      triggerBtn.click()
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(container.querySelector("[data-ai-summary-error]")?.textContent).toContain("10 lần mỗi 15 phút")

    // Changing the request prop resets the error and previous result
    act(() => {
      root.render(
        createElement(StatementAiSummaryCard, {
          request: { mode: "public_campaign", slug: "chien-dich-2" },
          headingLevel: "h3",
        })
      )
    })

    expect(container.querySelector("[data-ai-summary-error]")).toBeNull()
    expect(container.querySelector("[data-ai-summary-result]")).toBeNull()
  })
})
