// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { SCREENING_DISCLAIMER_VI, type ScreeningReport } from "@/lib/ai-screening/types"

import type { OrganizerAiPrecheckResult } from "./ai-precheck-action"
import { AiPrecheckCard } from "./AiPrecheckCard"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

function makeReport(overrides: Partial<ScreeningReport> = {}): ScreeningReport {
  return {
    overallScore: 68,
    riskLevel: "high",
    trustLabelVi: "Có dấu hiệu rủi ro cao",
    summaryVi: "Phát hiện 2 dấu hiệu rủi ro cao và 1 lưu ý (điểm rủi ro 68/100).",
    pillars: {
      phone: { pillar: "phone", labelVi: "Số điện thoại", score: 0, level: "low", checked: true, signals: [] },
      bank_account: {
        pillar: "bank_account",
        labelVi: "Tài khoản nhận tiền",
        score: 38,
        level: "medium",
        checked: true,
        signals: [],
      },
      organizer: {
        pillar: "organizer",
        labelVi: "Người tổ chức",
        score: 0,
        level: "low",
        checked: true,
        signals: [],
      },
      campaign_content: {
        pillar: "campaign_content",
        labelVi: "Nội dung & Nghị định 93",
        score: 68,
        level: "high",
        checked: true,
        signals: [],
      },
    },
    signals: [
      {
        id: "content-decree93-cues-sparse",
        pillar: "campaign_content",
        severity: "warn",
        titleVi: "Thiếu nhiều yếu tố công khai khuyến nghị theo Nghị định 93",
        detailVi: "Chưa thấy rõ thông tin về: phối hợp chính quyền địa phương, kế hoạch sao kê.",
        source: "rules",
      },
      {
        id: "content-offplatform-transfer-trap",
        pillar: "campaign_content",
        severity: "flag",
        titleVi: "Phát hiện dấu hiệu kêu gọi chuyển tiền ngoài nền tảng Give",
        detailVi: "Nội dung có dấu hiệu: kêu gọi chuyển thẳng STK.",
        source: "rules",
      },
      {
        id: "bank-holder-name-mismatch",
        pillar: "bank_account",
        severity: "flag",
        titleVi: "Tên chủ tài khoản KHÔNG trùng tên pháp lý người tổ chức",
        detailVi: "Tài khoản nhận tiền cần đứng tên đúng người tổ chức.",
        source: "rules",
      },
      {
        id: "content-goal-milestone-aligned",
        pillar: "campaign_content",
        severity: "pass",
        titleVi: "Mục tiêu gây quỹ khớp hợp lý với các mốc giải ngân",
        detailVi: "Tổng 2 mốc giải ngân phù hợp với mục tiêu.",
        source: "rules",
      },
    ],
    dosafe: { status: "ok", verdicts: [] },
    ai: {
      status: "ok",
      model: "google/gemini-2.5-flash",
      summaryVi: "Nên bổ sung giấy xác nhận UBND xã.",
      decree93Gaps: ["Bổ sung thời hạn công khai sao kê theo Nghị định 93/2021/NĐ-CP."],
      recommendedChecksVi: ["Xóa lời kêu gọi chuyển thẳng ngoài hệ thống Give."],
    },
    disclaimerVi: SCREENING_DISCLAIMER_VI,
    checkedAt: "2026-12-12T02:00:00.000Z",
    ...overrides,
  }
}

describe("AiPrecheckCard (DOS/Give#557)", () => {
  it("renders a flat card with a secondary min-h-11 trigger button and aria-live polite region", () => {
    const html = renderToStaticMarkup(
      createElement(AiPrecheckCard, {
        isOwner: true,
        action: async (): Promise<OrganizerAiPrecheckResult> => ({
          ok: true,
          report: makeReport(),
          scope: "full_owner",
        }),
      })
    )

    const doc = new Window().document
    doc.body.innerHTML = html

    const section = doc.querySelector("section#ai-precheck")
    expect(section).not.toBeNull()
    expect(section?.className).toContain("card")
    // DESIGN.md invariant: zero nested bordered cards inside .card
    expect(section?.querySelectorAll(".card")).toHaveLength(0)
    expect(section?.textContent).not.toMatch(/DOSafe|DOS\s*Claw|\bNAPAS\b|4\s*lớp/i)

    const button = section?.querySelector("button")
    expect(button).not.toBeNull()
    expect(button?.textContent).toContain("AI kiểm tra trước khi gửi duyệt")
    expect(button?.className).toContain("btn-secondary")
    expect(button?.className).toContain("min-h-11")
    expect(button?.className).not.toContain("btn-primary")

    const liveRegion = section?.querySelector('[aria-live="polite"]')
    expect(liveRegion).not.toBeNull()
  })

  it("displays full owner screening results, actionable signals (flags first), AI suggestions, and disclaimer", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const action = vi.fn<() => Promise<OrganizerAiPrecheckResult>>(async () => ({
      ok: true,
      report: makeReport(),
      scope: "full_owner",
    }))

    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(createElement(AiPrecheckCard, { isOwner: true, action }))
    })

    const button = container.querySelector("button")!
    await act(async () => {
      button.click()
    })

    expect(action).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain("Rủi ro cao")
    expect(container.textContent).toContain("68/100")
    expect(container.textContent).toContain("Đã đối chiếu dữ liệu cảnh báo an toàn")
    expect(container.textContent).not.toMatch(/DOSafe|DOS\s*Claw|\bNAPAS\b|4\s*lớp/i)
    expect(container.textContent).toContain("Cần xem xét trước khi gửi duyệt (3)")
    expect(container.textContent).toContain("Phát hiện dấu hiệu kêu gọi chuyển tiền ngoài nền tảng Give")
    expect(container.textContent).toContain("Thiếu nhiều yếu tố công khai khuyến nghị theo Nghị định 93")
    expect(container.textContent).toContain("Bổ sung thời hạn công khai sao kê theo Nghị định 93/2021/NĐ-CP.")
    expect(container.textContent).toContain("Tín hiệu đã đạt (1)")
    expect(container.textContent).toContain("chỉ mang tính chất tham khảo hỗ trợ kiểm tra nhanh")
    expect(container.textContent).toContain("dữ liệu cảnh báo an toàn")
    expect(container.textContent).toContain("quyết định phê duyệt cuối cùng luôn do kiểm duyệt viên Give thực hiện")
    // Owner gets #receiving-account jump link for bank issues, and does NOT see co-editor scope banner
    expect(container.querySelector('a[href="#receiving-account"]')).not.toBeNull()
    expect(container.textContent).not.toContain("Phạm vi kiểm tra của đồng tổ chức")
    // Bridges top #ai-precheck to #campaign-preflight-assistant when Decree 93 / content gaps exist (#739)
    const coachLink = container.querySelector<HTMLAnchorElement>(
      'a[href="#campaign-preflight-assistant"][data-ai-precheck-coach-link]'
    )
    expect(coachLink).not.toBeNull()
    expect(coachLink?.textContent).toContain("Mở Trợ lý AI gợi ý cột mốc, FAQ & cam kết NĐ 93 (1 chạm)")
    expect(coachLink?.className).toContain("btn-secondary")
    expect(coachLink?.className).not.toContain("btn-primary")
    expect(container.querySelector('[data-slot="infotip-popover"]')).not.toBeNull()
    // Tabular numerals present on score
    expect(container.querySelector(".tabular-nums")).not.toBeNull()
    // Flags sorted ahead of warnings
    const items = [...container.querySelectorAll("ul.divide-y li")]
    expect(items[0]?.textContent).toContain("Phát hiện dấu hiệu kêu gọi chuyển tiền ngoài nền tảng Give")
    expect(items[2]?.textContent).toContain("Thiếu nhiều yếu tố công khai khuyến nghị theo Nghị định 93")

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it("shows co-editor content-only scope notice and omits #receiving-account jump links (#264)", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const action = vi.fn<() => Promise<OrganizerAiPrecheckResult>>(async () => ({
      ok: true,
      report: makeReport({ overallScore: 28, riskLevel: "medium" }),
      scope: "content_only",
    }))

    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(createElement(AiPrecheckCard, { isOwner: false, action }))
    })

    const button = container.querySelector("button")!
    await act(async () => {
      button.click()
    })

    expect(container.textContent).toContain("Phạm vi kiểm tra của đồng tổ chức")
    expect(container.textContent).toContain("chỉ hiển thị với người tổ chức chính")
    expect(container.querySelector('a[href="#receiving-account"]')).toBeNull()

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it("renders a danger alert callout when the server action returns an error (e.g., rate limit)", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const action = vi.fn<() => Promise<OrganizerAiPrecheckResult>>(async () => ({
      ok: false,
      errorVi: "Bạn đã dùng hết 10 lượt kiểm tra AI trong 1 giờ. Vui lòng thử lại sau khoảng 15 phút.",
    }))

    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(createElement(AiPrecheckCard, { isOwner: true, action }))
    })

    await act(async () => {
      container.querySelector("button")!.click()
    })

    const alert = container.querySelector('[role="alert"]')
    expect(alert).not.toBeNull()
    expect(alert?.textContent).toContain("10 lượt kiểm tra AI trong 1 giờ")

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it("renders neutral info signals in their own section rather than dropping them or marking them as passed (DOS/Give#1009)", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const action = vi.fn<() => Promise<OrganizerAiPrecheckResult>>(async () => ({
      ok: true,
      report: makeReport({
        signals: [
          {
            id: "organizer-kind-organization-unverified",
            pillar: "organizer",
            severity: "info",
            titleVi: "Hồ sơ khai báo tư cách tổ chức — cần đối chiếu MST / giấy phép pháp nhân khi duyệt",
            detailVi: "Người tổ chức tự khai báo là tổ chức nhưng chưa hoàn tất xác minh trên Give.",
            source: "rules",
          },
        ],
      }),
      scope: "full_owner",
    }))

    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(createElement(AiPrecheckCard, { isOwner: true, action }))
    })

    await act(async () => {
      container.querySelector("button")!.click()
    })

    const infoSection = container.querySelector("[data-ai-precheck-info-signals]")
    expect(infoSection).not.toBeNull()
    expect(infoSection?.textContent).toContain("Thông tin bổ sung (1)")
    expect(infoSection?.textContent).toContain(
      "Hồ sơ khai báo tư cách tổ chức — cần đối chiếu MST / giấy phép pháp nhân khi duyệt"
    )
    expect(container.textContent).not.toContain("Tín hiệu đã đạt")

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it("wraps the risk level badge inside a min-w-0 flex-wrap header row (DOS/Give#1358)", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const action = vi.fn<() => Promise<OrganizerAiPrecheckResult>>(async () => ({
      ok: true,
      report: makeReport({ riskLevel: "medium" }),
      scope: "full_owner",
    }))

    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(createElement(AiPrecheckCard, { isOwner: true, action }))
    })
    await act(async () => {
      container.querySelector("button")!.click()
    })

    const badge = Array.from(container.querySelectorAll("span.rounded.font-semibold")).find(
      (el) => el.textContent?.trim() === "Cần xem thêm"
    )
    expect(badge).toBeDefined()
    const classes = badge!.className.split(/\s+/)
    expect(classes).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(classes).not.toContain("whitespace-nowrap")
    expect(badge!.parentElement?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
    )

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })
})
