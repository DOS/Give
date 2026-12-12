// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SCREENING_DISCLAIMER_VI, VN_BANK_BIN_TO_DOSAFE_CODE, type ScreeningReport } from "@/lib/ai-screening/types"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { AiCheckerClient } from "./AiCheckerClient"
import {
  extractGiveCampaignSlug,
  formatRetryAfterVi,
  type PublicAiCheckAction,
  type PublicAiCheckResult,
} from "./checker-shared"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
  restorePolyfills()
})

function makeSampleReport(overrides: Partial<ScreeningReport> = {}): ScreeningReport {
  return {
    overallScore: 84,
    riskLevel: "critical",
    trustLabelVi: "Phát hiện tín hiệu cảnh báo nghiêm trọng",
    summaryVi: "Phát hiện 2 cờ cảnh báo nghiêm trọng (điểm rủi ro 84/100).",
    pillars: {
      phone: {
        pillar: "phone",
        labelVi: "Số điện thoại",
        score: 80,
        level: "critical",
        checked: true,
        signals: [
          {
            id: "dosafe-phone-flagged",
            pillar: "phone",
            severity: "flag",
            titleVi: "Số điện thoại có cảnh báo trên DOSafe",
            detailVi: "Thực thể ****8899 xuất hiện trong danh sách cảnh báo cộng đồng.",
            source: "dosafe",
            evidenceUrl: "https://dosafe.vn/report/demo",
          },
        ],
      },
      bank_account: {
        pillar: "bank_account",
        labelVi: "Tài khoản nhận tiền",
        score: 65,
        level: "high",
        checked: true,
        signals: [
          {
            id: "bank-name-mismatch",
            pillar: "bank_account",
            severity: "warn",
            titleVi: "Tên chủ tài khoản khác tên nhóm kêu gọi",
            detailVi: "Cần xác minh giấy ủy quyền hoặc quyết định thành lập quỹ.",
            source: "rules",
          },
        ],
      },
      organizer: {
        pillar: "organizer",
        labelVi: "Người tổ chức",
        score: 40,
        level: "medium",
        checked: true,
        signals: [],
      },
      campaign_content: {
        pillar: "campaign_content",
        labelVi: "Nội dung & Nghị định 93",
        score: 70,
        level: "high",
        checked: true,
        signals: [
          {
            id: "content-offplatform",
            pillar: "campaign_content",
            severity: "flag",
            titleVi: "Kêu gọi chuyển thẳng ví/tài khoản cá nhân",
            detailVi: "Phát hiện cụm từ dụ chuyển khoản gấp ngoài hệ thống sao kê.",
            source: "rules",
            evidenceQuote: "inbox nhận stk nhanh kẻo không kịp",
            evidenceUrl: "javascript:alert(1)",
          },
        ],
      },
    },
    signals: [],
    dosafe: {
      status: "ok",
      verdicts: [
        {
          entityType: "phone",
          entityIdMasked: "****8899",
          riskScore: 88,
          riskLevel: "critical",
          flagged: true,
          categories: ["charity_impersonation", "scam_transfer"],
          sources: ["DOSafe Community", "AntiFraud Feed"],
          signals: ["multiple_reports"],
          clusterLinked: true,
          summary: "Liên quan nhiều báo cáo kêu gọi từ thiện giả mạo.",
        },
      ],
    },
    ai: {
      status: "ok",
      model: "google/gemini-2.5-flash",
      summaryVi: "Bài đăng có dấu hiệu tạo áp lực thời gian và thiếu công khai đơn vị phối hợp.",
      decree93Gaps: [
        "Chưa nêu rõ thời gian kết thúc tiếp nhận tối đa 90 ngày.",
        "Thiếu thông tin UBND cấp xã phối hợp.",
      ],
      recommendedChecksVi: ["Yêu cầu sao kê tài khoản riêng trước khi chuyển tiền.", "Xác minh qua UBND địa phương."],
    },
    disclaimerVi: SCREENING_DISCLAIMER_VI,
    checkedAt: "2026-12-12T02:10:00.000Z",
    ...overrides,
  }
}

describe("checker-shared helpers", () => {
  it("extracts valid Give campaign slugs and rejects untrusted hosts", () => {
    expect(extractGiveCampaignSlug("https://give.vn/chien-dich/hoc-bong-2026")).toBe("hoc-bong-2026")
    expect(extractGiveCampaignSlug("https://www.give.vn/chien-dich/hoc-bong-2026/?ref=fb#top")).toBe("hoc-bong-2026")
    expect(extractGiveCampaignSlug("/chien-dich/ao-am-vung-cao")).toBe("ao-am-vung-cao")
    expect(extractGiveCampaignSlug("give.vn/chien-dich/xay-truong-moi")).toBe("xay-truong-moi")
    expect(extractGiveCampaignSlug("hoc-bong-vung-cao")).toBe("hoc-bong-vung-cao")

    expect(extractGiveCampaignSlug("https://evil.example/chien-dich/hoc-bong-2026")).toBeNull()
    expect(extractGiveCampaignSlug("https://give.vn/nghi-dinh-93")).toBeNull()
    expect(extractGiveCampaignSlug("a")).toBeNull()
    expect(extractGiveCampaignSlug("")).toBeNull()
  })

  it("formats Vietnamese rate-limit cooldowns clearly", () => {
    expect(formatRetryAfterVi(45)).toBe("45 giây")
    expect(formatRetryAfterVi(125)).toBe("3 phút")
  })
})

describe("AiCheckerClient interactive behavior (DOS/Give#555)", () => {
  it("renders accessible tabs, bank selector from VN_BANK_BIN_TO_DOSAFE_CODE, honeypot, and triggers synthetic demo preset", async () => {
    const actionMock = vi.fn<PublicAiCheckAction>(async (_prev, formData) => {
      const presetId = formData.get("presetId")
      if (presetId === "suspicious_sample") {
        return {
          ok: true,
          status: "demo",
          presetId: "suspicious_sample",
          report: makeSampleReport(),
          submittedAt: 1001,
        } satisfies PublicAiCheckResult
      }
      return {
        ok: true,
        status: "demo",
        presetId: "transparent_sample",
        report: makeSampleReport({
          overallScore: 8,
          riskLevel: "low",
          trustLabelVi: "Tín hiệu minh bạch ổn định",
          dosafe: { status: "skipped", verdicts: [] },
        }),
        submittedAt: 1002,
      } satisfies PublicAiCheckResult
    })

    act(() => {
      root.render(createElement(AiCheckerClient, { action: actionMock }))
    })

    // Strictly 1 primary button in the workspace
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)

    // Accessible polite live region and honeypot
    expect(container.querySelector('[data-checker-results][aria-live="polite"]')).not.toBeNull()
    const honeypot = container.querySelector<HTMLInputElement>('input[name="website"]')
    expect(honeypot).not.toBeNull()
    expect(honeypot?.tabIndex).toBe(-1)

    // Switch to manual tab and confirm bank selector covers NAPAS BINs + labels paired with htmlFor
    const manualTab = container.querySelector<HTMLButtonElement>('[data-checker-tab="manual"]')!
    act(() => {
      manualTab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
      manualTab.click()
    })
    expect(manualTab.getAttribute("aria-selected")).toBe("true")

    const bankSelect = container.querySelector<HTMLSelectElement>('select[name="bankBin"]')!
    expect(bankSelect).not.toBeNull()
    const optionValues = Array.from(bankSelect.options)
      .map((opt) => opt.value)
      .filter(Boolean)
    expect(optionValues.length).toBe(Object.keys(VN_BANK_BIN_TO_DOSAFE_CODE).length)
    expect(optionValues).toContain("970436")
    expect(optionValues).toContain("970422")

    // Trigger 1-tap suspicious synthetic demo preset
    const suspiciousBtn = container.querySelector<HTMLButtonElement>('[data-demo-preset="suspicious_sample"]')!
    expect(suspiciousBtn.className).toContain("min-h-11")
    await act(async () => {
      suspiciousBtn.form?.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: suspiciousBtn })
      )
    })

    expect(actionMock).toHaveBeenCalledTimes(1)
    expect(container.querySelector("[data-screening-report]")).not.toBeNull()
    expect(container.querySelector("[data-demo-banner]")).not.toBeNull()
    expect(container.querySelector('[data-overall-risk-badge="critical"]')?.textContent).toContain(
      "Cảnh báo nghiêm trọng"
    )
    expect(container.querySelector("[data-overall-score]")?.textContent).toBe("84/100")
    expect(container.querySelector("[data-overall-score]")?.className).toContain("tabular-nums")

    // DOSafe verdicts rendered with masked entity ID, cluster badge, sources & categories
    const dosafeSection = container.querySelector('[data-dosafe-status="ok"]')!
    expect(dosafeSection.textContent).toContain("****8899")
    expect(dosafeSection.textContent).toContain("Liên kết cụm cảnh báo")
    expect(dosafeSection.textContent).toContain("DOSafe Community")
    expect(dosafeSection.textContent).toContain("charity_impersonation")

    // AI synthesis Decree 93 gaps & recommended human checks
    const aiSection = container.querySelector('[data-ai-synthesis="ok"]')!
    expect(aiSection.textContent).toContain("tối đa 90 ngày")
    expect(aiSection.textContent).toContain("Yêu cầu sao kê tài khoản riêng")

    // 4 Pillar rows rendered
    expect(container.querySelectorAll("[data-pillar-row]")).toHaveLength(4)
    expect(container.textContent).toContain("inbox nhận stk nhanh kẻo không kịp")

    // Safe evidence URL rendered for https://, unsafe javascript: URL blocked
    expect(container.querySelector('a[href="https://dosafe.vn/report/demo"]')).not.toBeNull()
    expect(container.querySelector('a[href^="javascript:"]')).toBeNull()

    // Zero nested cards and zero raw Tailwind palette classes even after rendering full report
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)
    expect(container.innerHTML).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue)-/
    )
  })

  it("renders rate-limited and field validation alerts cleanly inside the polite live region", async () => {
    const rateLimitedAction = vi.fn<PublicAiCheckAction>(async () => ({
      ok: false,
      status: "rate_limited",
      retryAfterSeconds: 180,
      limit: 6,
      message: "Bạn đã sử dụng hết 6 lượt kiểm tra trực tiếp trong 15 phút qua. Vui lòng thử lại sau 3 phút.",
      submittedAt: 2001,
    }))

    act(() => {
      root.render(createElement(AiCheckerClient, { action: rateLimitedAction }))
    })

    const submitBtn = container.querySelector<HTMLButtonElement>("[data-submit-check]")!
    await act(async () => {
      submitBtn.form?.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitBtn })
      )
    })

    const alertBox = container.querySelector("[data-checker-error]")
    expect(alertBox).not.toBeNull()
    expect(alertBox?.textContent).toContain("6 lượt")
    expect(alertBox?.textContent).toContain("3 phút")
  })
})
