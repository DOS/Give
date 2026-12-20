// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { ImageScanResponse } from "@/lib/ai-screening/image-scanner-types"
import {
  DOSAFE_ORGANIZATION_VERDICT_NOTE_VI,
  SCREENING_DISCLAIMER_VI,
  VN_BANK_BIN_TO_DOSAFE_CODE,
  type ScreeningReport,
} from "@/lib/ai-screening/types"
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
  vi.unstubAllGlobals()
  restorePolyfills()
})

function switchTab(tabValue: "scan" | "campaign" | "manual") {
  const tab = container.querySelector<HTMLButtonElement>(`[data-checker-tab="${tabValue}"]`)!
  expect(tab).not.toBeNull()
  act(() => {
    tab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
    tab.click()
  })
  return tab
}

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

function makeSampleImageScanResponse(): ImageScanResponse {
  return {
    ok: true,
    extraction: {
      sourceKind: "fundraising_post",
      phones: [{ phone: "0912345678", phoneMasked: "****5678" }],
      bankAccounts: [
        {
          accountNumber: "19034567890123",
          accountMasked: "****0123",
          bankName: "Techcombank",
          bankBin: "970407",
          accountHolderName: "NGUYEN VAN A",
        },
      ],
      organizerName: "Nhóm Thiện Nguyện Khẩn Cấp",
      campaignTitle: "Kêu gọi hỗ trợ ca mổ khẩn cấp",
      storyExcerpt: "Mọi người chuyển gấp trong hôm nay giúp gia đình qua số tài khoản trên.",
      amountMentionedVnd: "50000000",
      visualRedFlags: ["Phông chữ số tiền trên ảnh có dấu hiệu lệch so với dòng văn bản xung quanh."],
      confidence: "high",
      containsNoFundraisingData: false,
    },
    report: makeSampleReport(),
    message: "Đã trích xuất thông tin từ ảnh và hoàn tất đối chiếu tự động qua Give & DOSafe.",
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

describe("AiCheckerClient interactive behavior (DOS/Give#555, DOS/Give#616)", () => {
  it("renders 3 accessible tabs, 47-bank selector, honeypot, and triggers synthetic demo preset", async () => {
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

    // 3 tabs present with Scan tab active by default
    expect(container.querySelector('[data-checker-tab="scan"]')?.textContent).toContain("Quét ảnh bài đăng / chứng từ")
    expect(container.querySelector('[data-checker-tab="campaign"]')?.textContent).toContain("Kiểm tra chiến dịch Give")
    expect(container.querySelector('[data-checker-tab="manual"]')?.textContent).toContain("Nhập SĐT / STK / nội dung")
    expect(container.querySelector("[data-image-scan-dropzone]")).not.toBeNull()

    // Strictly 1 primary button in the workspace on scan tab
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)

    // Accessible polite live region and honeypot
    expect(container.querySelector('[data-checker-results][aria-live="polite"]')).not.toBeNull()
    const honeypot = container.querySelector<HTMLInputElement>('input[name="website"]')
    expect(honeypot).not.toBeNull()
    expect(honeypot?.tabIndex).toBe(-1)

    // Switch to manual tab and confirm bank selector covers all 47 NAPAS BINs + still 1 primary button
    const manualTab = switchTab("manual")
    expect(manualTab.getAttribute("aria-selected")).toBe("true")
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1)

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
    expect(container.querySelector("[data-open-verification-card]")).not.toBeNull()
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

  it("uploads/pastes a PNG to POST /api/ai-checker/scan-image, renders masked extraction + report, prefills manual tab, and opens VerificationCardModal", async () => {
    const sampleScan = makeSampleImageScanResponse()
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify(sampleScan), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    })
    vi.stubGlobal("fetch", fetchMock)

    const writeTextMock = vi.fn<(text: string) => Promise<void>>(async () => {})
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    })

    const noopAction = vi.fn<PublicAiCheckAction>(async () => ({
      ok: true,
      status: "ignored",
      submittedAt: 1,
    }))

    act(() => {
      root.render(createElement(AiCheckerClient, { action: noopAction }))
    })

    // Simulate pasting a PNG image on window while scan tab is active
    const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "fb-post.png", { type: "image/png" })
    const pasteEvent = new Event("paste", { bubbles: true, cancelable: true })
    Object.defineProperty(pasteEvent, "clipboardData", {
      value: {
        files: [pngFile],
        items: [],
      },
    })

    await act(async () => {
      window.dispatchEvent(pasteEvent)
    })

    // Verify POST /api/ai-checker/scan-image called with FormData (`image`)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [requestUrl, requestInit] = fetchMock.mock.calls[0]!
    expect(requestUrl).toBe("/api/ai-checker/scan-image")
    expect(requestInit?.method).toBe("POST")
    expect(requestInit?.body).toBeInstanceOf(FormData)
    const sentImage = (requestInit?.body as FormData).get("image")
    expect(sentImage).toBeInstanceOf(File)

    // Verify truthful plain-Vietnamese Decree 13 banner, InfoTip, and browser preview strip with zero RAM/PII/Web Crypto jargon (DOS/Give#839)
    const decree13Banner = container.querySelector("[data-decree-13-banner]")!
    expect(decree13Banner).not.toBeNull()
    expect(decree13Banner.textContent).toContain("Xử lý tạm thời để phân tích, không lưu trữ")
    expect(decree13Banner.textContent).toContain("hoàn toàn không lưu lại trên máy chủ hay cơ sở dữ liệu")
    const previewImg = container.querySelector<HTMLImageElement>("img[data-image-scan-preview]")!
    expect(previewImg).not.toBeNull()
    expect(previewImg.alt).toBe("Xem trước ảnh chụp đang chọn trên trình duyệt")
    expect(container.textContent).toContain("Ảnh xem trước tạm thời ngay trên trình duyệt (không lưu trữ)")
    const renderedScannerCopy = [
      container.textContent ?? "",
      ...Array.from(container.querySelectorAll("[aria-label], [alt], [placeholder], [title]")).flatMap((el) => [
        el.getAttribute("aria-label") ?? "",
        el.getAttribute("alt") ?? "",
        el.getAttribute("placeholder") ?? "",
        el.getAttribute("title") ?? "",
      ]),
    ].join(" ")
    expect(renderedScannerCopy).not.toMatch(
      /(?<![\p{L}\p{N}_])(?:BigInt|RAM|PII)(?![\p{L}\p{N}_])|zero-PII|Web\s*Crypto|UTF-8\s*BOM/iu
    )

    // Verify extracted Decree 13 summary card + visual red flags + full 4-layer report
    const extractionCard = container.querySelector("[data-image-extraction-card]")!
    expect(extractionCard).not.toBeNull()
    expect(extractionCard.textContent).toContain("Thông tin AI trích xuất từ ảnh (đã che theo Nghị định 13)")
    expect(extractionCard.textContent).toContain("09****678")
    expect(extractionCard.textContent).toContain("****0123")
    expect(extractionCard.textContent).toContain("Techcombank")
    expect(extractionCard.textContent).toContain("970407")
    // Raw unmasked PII MUST NEVER appear inside the displayed extraction card
    expect(extractionCard.textContent).not.toContain("0912345678")
    expect(extractionCard.textContent).not.toContain("19034567890123")

    const redFlags = container.querySelector("[data-visual-red-flags]")!
    expect(redFlags).not.toBeNull()
    expect(redFlags.textContent).toContain("Phông chữ số tiền trên ảnh có dấu hiệu lệch")

    expect(container.querySelector("[data-screening-report]")).not.toBeNull()
    expect(container.querySelector("[data-overall-score]")?.textContent).toBe("84/100")

    // Open VerificationCardModal and verify Decree 13 masked Zalo caption copy + PNG export button
    const openModalBtn = container.querySelector<HTMLButtonElement>("[data-open-verification-card]")!
    act(() => {
      openModalBtn.click()
    })

    const modal = document.body.querySelector("[data-verification-card-modal]")!
    expect(modal).not.toBeNull()
    expect(modal.textContent).toContain("SĐT & số tài khoản trên thẻ và bài đăng đã được tự động che theo Nghị định 13")
    expect(modal.querySelector("img[data-verification-card-preview]")).not.toBeNull()
    expect(modal.querySelector("[data-download-card-png]")).not.toBeNull()

    const copyZaloBtn = modal.querySelector<HTMLButtonElement>("[data-copy-zalo-caption]")!
    await act(async () => {
      copyZaloBtn.click()
    })
    expect(writeTextMock).toHaveBeenCalledTimes(1)
    const copiedZalo = writeTextMock.mock.calls[0]?.[0] ?? ""
    expect(copiedZalo).toContain("09****678")
    expect(copiedZalo).toContain("****0123")
    expect(copiedZalo).toContain("https://give.vn/kiem-tra-ai")
    expect(copiedZalo).not.toContain("0912345678")
    expect(copiedZalo).not.toContain("19034567890123")
    expect(modal.querySelector("[data-card-copy-status]")?.textContent).toContain("Đã sao chép bài đăng Zalo")

    // Close modal via close button
    const closeBtn = modal.querySelector<HTMLButtonElement>('[data-slot="dialog-close"]')!
    act(() => {
      closeBtn.click()
    })

    // Click "Chỉnh sửa & kiểm tra lại thủ công" and confirm manual fields are pre-filled in RAM
    const editManualBtn = container.querySelector<HTMLButtonElement>("[data-edit-extracted-manual]")!
    act(() => {
      editManualBtn.click()
    })

    expect(container.querySelector('[data-checker-tab="manual"]')?.getAttribute("aria-selected")).toBe("true")
    expect(container.querySelector<HTMLInputElement>('input[name="phone"]')?.value).toBe("0912345678")
    expect(container.querySelector<HTMLSelectElement>('select[name="bankBin"]')?.value).toBe("970407")
    expect(container.querySelector<HTMLInputElement>('input[name="accountNumber"]')?.value).toBe("19034567890123")
    expect(container.querySelector<HTMLInputElement>('input[name="accountName"]')?.value).toBe("NGUYEN VAN A")
    expect(container.querySelector<HTMLInputElement>('input[name="organizerName"]')?.value).toBe(
      "Nhóm Thiện Nguyện Khẩn Cấp"
    )
    expect(container.querySelector<HTMLInputElement>('input[name="campaignTitle"]')?.value).toBe(
      "Kêu gọi hỗ trợ ca mổ khẩn cấp"
    )
    expect(container.querySelector<HTMLInputElement>('input[name="goalAmountVnd"]')?.value).toBe("50000000")
  })

  it("handles 503 AI_UNAVAILABLE and 429 RATE_LIMITED scan errors with 1-tap manual fallback", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: false,
            code: "AI_UNAVAILABLE",
            error: "Dịch vụ quét ảnh AI tạm thời chưa sẵn sàng.",
          }),
          { status: 503, headers: { "content-type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: false,
            code: "RATE_LIMITED",
            error: "Bạn đã dùng hết 5 lượt quét ảnh AI trong 15 phút qua.",
            retryAfterSeconds: 120,
          }),
          { status: 429, headers: { "content-type": "application/json" } }
        )
      )
    vi.stubGlobal("fetch", fetchMock)

    const noopAction = vi.fn<PublicAiCheckAction>(async () => ({
      ok: true,
      status: "ignored",
      submittedAt: 1,
    }))

    act(() => {
      root.render(createElement(AiCheckerClient, { action: noopAction }))
    })

    const fileInput = container.querySelector<HTMLInputElement>("[data-image-scan-input]")!
    const file1 = new File([new Uint8Array([0xff, 0xd8, 0xff])], "receipt.jpg", { type: "image/jpeg" })
    Object.defineProperty(fileInput, "files", { value: [file1], configurable: true })

    // 503 error
    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }))
    })
    const err503 = container.querySelector("[data-image-scan-error]")!
    expect(err503).not.toBeNull()
    expect(err503.textContent).toContain("Dịch vụ quét ảnh AI tạm thời chưa sẵn sàng")

    // 429 error + click manual fallback button
    const file2 = new File([new Uint8Array([0xff, 0xd8, 0xff])], "receipt2.jpg", { type: "image/jpeg" })
    Object.defineProperty(fileInput, "files", { value: [file2], configurable: true })
    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }))
    })
    const err429 = container.querySelector("[data-image-scan-error]")!
    expect(err429.textContent).toContain("5 lượt quét ảnh AI")

    const fallbackBtn = container.querySelector<HTMLButtonElement>("[data-image-scan-manual-fallback]")!
    act(() => {
      fallbackBtn.click()
    })
    expect(container.querySelector('[data-checker-tab="manual"]')?.getAttribute("aria-selected")).toBe("true")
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

    switchTab("campaign")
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

  it("renders non-flagged safe organization DOSafe verdicts with neutral tone, localized label, and caveat note (DOS/Give#1009)", async () => {
    const safeOrgAction = vi.fn<PublicAiCheckAction>(async () => ({
      ok: true,
      status: "completed",
      report: makeSampleReport({
        overallScore: 15,
        riskLevel: "low",
        trustLabelVi: "Tín hiệu minh bạch ổn định",
        dosafe: {
          status: "ok",
          verdicts: [
            {
              entityType: "organization",
              entityIdMasked: "Công ty TNHH DOS",
              riskScore: 15,
              riskLevel: "safe",
              flagged: false,
              categories: [],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: false,
            },
          ],
        },
      }),
      submittedAt: 3001,
    }))

    act(() => {
      root.render(createElement(AiCheckerClient, { action: safeOrgAction }))
    })

    switchTab("campaign")
    const submitBtn = container.querySelector<HTMLButtonElement>("[data-submit-check]")!
    await act(async () => {
      submitBtn.form?.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitBtn })
      )
    })

    const verdictRow = container.querySelector("[data-dosafe-verdict]")!
    expect(verdictRow).not.toBeNull()
    expect(verdictRow.textContent).toContain("Tên tổ chức (nhập tay)")
    expect(verdictRow.textContent).toContain("Chưa thấy cảnh báo")
    expect(verdictRow.textContent).toContain(DOSAFE_ORGANIZATION_VERDICT_NOTE_VI)
    expect(verdictRow.innerHTML).not.toContain("bg-primary-soft")
  })
})
