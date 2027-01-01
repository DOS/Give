// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { MarkdownEditorField } from "@/components/MarkdownEditorField"
import { BANKS } from "@/lib/banks"
import type { CampaignPreflightResponse } from "@/lib/campaign-preflight"

import { CAMPAIGN_PREFLIGHT_SECTION_ID, CampaignPreflightAssistant } from "./CampaignPreflightAssistant"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const CAMPAIGN_ID = "22222222-2222-4222-8222-222222222222"
const FIXED_NOW_MS = Date.parse("2026-12-13T10:00:00Z")

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

function setControlValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  act(() => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value)
    el.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

async function flushAsync() {
  await act(async () => {
    await new Promise((resolveFn) => setTimeout(resolveFn, 0))
  })
}

function makePreflightResponse(overrides?: Partial<CampaignPreflightResponse>): CampaignPreflightResponse {
  return {
    scope: "full_owner",
    local: {
      score: 72,
      tier: "needs_polish",
      checks: [
        {
          id: "title",
          labelVi: "Tiêu đề rõ ràng (5–120 ký tự)",
          detailVi: "Tiêu đề ngắn gọn, dễ đọc.",
          status: "pass",
        },
      ],
      riskHighlightsVi: [],
      parsedGoalVnd: "100000000",
    },
    screening: {
      riskScore: 15,
      riskLevel: "low",
      dosafeStatus: "ok",
      dosafeSummaryVi: "Đã đối chiếu 2 thực thể (****5678, VCB:****9012) qua DOSafe — chưa ghi nhận cảnh báo gian lận.",
      signals: [
        {
          id: "dosafe-bank-clean",
          pillar: "bank_account",
          severity: "pass",
          titleVi: "Tài khoản nhận tiền chưa có cảnh báo DOSafe",
          detailVi: "Chưa ghi nhận phản ánh gian lận liên quan đến tài khoản VCB:****9012.",
          source: "dosafe",
          maskedSubject: "VCB:****9012",
        },
      ],
    },
    coach: {
      provider: "dosclaw",
      model: "dosclaw:give-coach",
      coachSummaryVi: "Bản nháp có mục tiêu rõ ràng. Nên bổ sung địa bàn phối hợp UBND xã và lộ trình 3 đợt giải ngân.",
      improvedTitle: "Chung tay trao 50 suất học bổng học sinh xã Minh Họa năm 2026",
      improvedSummary:
        "Trao 50 suất học bổng có xác nhận nhà trường và UBND xã Minh Họa, công khai đầy đủ sao kê đầu vào – đầu ra trên Give.",
      polishedStoryOutline:
        "## 1. Hoàn cảnh & đối tượng thụ hưởng\n- 50 em học sinh tiểu học xã Minh Họa.\n\n## 2. Cam kết sao kê (Điều 19 NĐ 93)\n- Công khai **sao kê ngân hàng** và biên bản bàn giao.",
      suggestedMilestones: [
        {
          title: "Đợt 1: Chuẩn bị sách vở và đồng phục",
          targetAmountVnd: "40000000",
          description: "Mua sắm sách vở kèm hóa đơn đầy đủ.",
        },
        {
          title: "Đợt 2: Trao học bổng đợt chính",
          targetAmountVnd: "35000000",
          description: "Trao tặng có xác nhận của nhà trường và UBND xã.",
        },
        {
          title: "Đợt 3: Bàn giao & tổng kết sao kê",
          targetAmountVnd: "25000000",
          description: "Hoàn tất bàn giao và đăng toàn bộ sao kê công khai.",
        },
      ],
      suggestedFaqs: [
        {
          question: "Tiền ủng hộ cho chiến dịch được tiếp nhận qua tài khoản nào?",
          answer:
            "Toàn bộ khoản đóng góp được tiếp nhận duy nhất qua tài khoản ngân hàng chuyên biệt đã xác minh trên Give theo Điều 17 Nghị định 93/2021/NĐ-CP.",
        },
        {
          question: "Khi nào ban tổ chức công khai sao kê ngân hàng và biên bản bàn giao?",
          answer:
            "Sau từng đợt giải ngân, ban tổ chức đăng tải đầy đủ sao kê đầu vào – đầu ra, hóa đơn mua sắm và biên bản bàn giao có xác nhận của địa phương.",
        },
        {
          question: "Nếu kinh phí quyên góp còn dư thì xử lý như thế nào?",
          answer:
            "Trường hợp còn kinh phí dư, ban tổ chức thống nhất với đơn vị phối hợp/địa phương để mở rộng hỗ trợ cùng nhóm thụ hưởng theo Nghị định 93/2021/NĐ-CP.",
        },
      ],
      decree93DisclosureSnippetVi: [
        "## Cam kết minh bạch & sao kê theo Nghị định 93/2021/NĐ-CP",
        "- **Tài khoản tiếp nhận chuyên biệt (Điều 17 NĐ 93/2021):** Tiếp nhận duy nhất qua tài khoản chuyên biệt đã xác minh trên Give, đối soát VietQR tự động.",
        "- **Công khai sao kê, hóa đơn & biên bản bàn giao (Điều 19 NĐ 93/2021):** Đăng tải đầy đủ sao kê đầu vào – đầu ra, hóa đơn và biên bản bàn giao sau mỗi đợt giải ngân.",
        "- **Thời hạn tiếp nhận & xử lý kinh phí dư (Khoản 2 Điều 8, Điều 17–19 NĐ 93/2021):** Dừng tiếp nhận đúng hạn công bố (tối đa 90 ngày với thiên tai, dịch bệnh, sự cố); kinh phí dư được mở rộng hỗ trợ cùng nhóm thụ hưởng có xác nhận địa phương.",
      ].join("\n"),
      topFixesVi: [
        "Bổ sung tên đơn vị phối hợp tại địa phương theo Điều 18 NĐ 93/2021.",
        "Chia mục tiêu 100.000.000 ₫ thành 3 mốc giải ngân cụ thể.",
      ],
    },
    disclaimerVi: "Kết quả tham khảo theo Nghị định 93/2021/NĐ-CP.",
    checkedAt: "2026-12-13T10:00:00.000Z",
    ...overrides,
  }
}

function makeJsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  })
}

describe("CampaignPreflightAssistant (DOS/Give#632)", () => {
  it("computes 0–100 Decree 93 readiness locally on typing with ZERO network requests and calm privacy notice", () => {
    const fetchMock = vi.fn<typeof fetch>()

    act(() => {
      root.render(
        createElement(
          "div",
          null,
          createElement("input", { id: "title", defaultValue: "" }),
          createElement("textarea", { id: "summary", defaultValue: "" }),
          createElement("textarea", { id: "story", defaultValue: "" }),
          createElement("input", { id: "beneficiary_name", defaultValue: "" }),
          createElement("input", { id: "goal_amount", defaultValue: "" }),
          createElement("input", { id: "ends_at", defaultValue: "" }),
          createElement(CampaignPreflightAssistant, {
            surface: "editor",
            campaignId: CAMPAIGN_ID,
            campaignType: "give",
            isOwner: true,
            nowMs: FIXED_NOW_MS,
            initialDraft: { campaignType: "give", title: "" },
            fetchImpl: fetchMock,
          })
        )
      )
    })

    const scoreEl = () => container.querySelector("[data-preflight-score]")?.textContent
    const initialScore = Number.parseInt(scoreEl() ?? "0", 10)
    expect(container.querySelector("[data-preflight-privacy-note]")?.textContent).toContain(
      "không gửi dữ liệu khi đang gõ"
    )
    expect(container.querySelector("[data-preflight-privacy-note]")?.textContent).toContain("NĐ 13/2023")

    // Type valid Decree 93 fields live
    setControlValue(container.querySelector<HTMLInputElement>("#title")!, "Hỗ trợ học bổng học sinh xã Minh Họa")
    setControlValue(
      container.querySelector<HTMLTextAreaElement>("#summary")!,
      "Trao 50 suất học bổng cho học sinh nghèo tại xã Minh Họa, công khai sao kê đầy đủ."
    )
    setControlValue(
      container.querySelector<HTMLTextAreaElement>("#story")!,
      [
        "## 1. Hoàn cảnh và địa bàn phối hợp",
        "- Phối hợp cùng Trường Tiểu học Minh Họa và UBND xã Minh Họa hỗ trợ 50 em học sinh vượt khó.",
        "- Toàn bộ kinh phí giải ngân theo từng đợt kèm hóa đơn, biên bản bàn giao và sao kê ngân hàng công khai trên Give theo Điều 19 Nghị định 93/2021.",
        "- Thời gian tiếp nhận đóng góp minh bạch và báo cáo định kỳ hằng tuần.",
      ].join("\n")
    )
    setControlValue(
      container.querySelector<HTMLInputElement>("#beneficiary_name")!,
      "50 học sinh Trường Tiểu học Minh Họa"
    )
    setControlValue(container.querySelector<HTMLInputElement>("#goal_amount")!, "50.000.000")
    setControlValue(container.querySelector<HTMLInputElement>("#ends_at")!, "2027-01-15T18:00")

    const updatedScore = Number.parseInt(scoreEl() ?? "0", 10)
    expect(updatedScore).toBeGreaterThan(initialScore)
    expect(updatedScore).toBeGreaterThanOrEqual(80)
    expect(container.querySelector("[data-preflight-tier]")?.getAttribute("data-preflight-tier")).toBe("ready")

    // Expand checklist and verify items rendered
    const checklistToggle = container.querySelector<HTMLButtonElement>("[data-preflight-checklist-toggle]")!
    expect(checklistToggle.getAttribute("aria-expanded")).toBe("false")
    act(() => checklistToggle.click())
    expect(checklistToggle.getAttribute("aria-expanded")).toBe("true")
    expect(container.querySelectorAll("[data-preflight-checklist] li")).toHaveLength(7)

    // Zero network requests made while typing or toggling checklist!
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("supports optional 47-bank NAPAS + phone DOSafe drawer on create surface without leaking into FormData or submitting outer form", async () => {
    const onSubmit = vi.fn((e: Event) => e.preventDefault())
    let capturedBody: Record<string, unknown> | null = null
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      expect(url).toBe("/api/campaigns/ai-preflight")
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>
      return makeJsonResponse(makePreflightResponse())
    })

    act(() => {
      root.render(
        createElement(
          "form",
          { id: "create-form", onSubmit: (e) => onSubmit(e.nativeEvent) },
          createElement("input", { id: "title", name: "title", defaultValue: "Góp sách cho điểm trường" }),
          createElement("input", { id: "goal_amount", name: "goal_amount", defaultValue: "100.000.000" }),
          createElement(CampaignPreflightAssistant, {
            surface: "create",
            campaignType: "give",
            initialDraft: { campaignType: "give", title: "Góp sách cho điểm trường", goalAmountVnd: "100.000.000" },
            fetchImpl: fetchMock,
          }),
          createElement("button", { type: "submit" }, "Tạo bản nháp")
        )
      )
    })

    const form = container.querySelector<HTMLFormElement>("#create-form")!
    const section = container.querySelector<HTMLElement>(`#${CAMPAIGN_PREFLIGHT_SECTION_ID}`)!

    // Every button inside the assistant must explicitly be type="button" and never .btn-primary
    const assistantButtons = [...section.querySelectorAll("button")]
    expect(assistantButtons.length).toBeGreaterThan(0)
    for (const btn of assistantButtons) {
      expect(btn.getAttribute("type")).toBe("button")
      expect(btn.className).not.toContain("btn-primary")
    }

    // Open optional DOSafe drawer
    const dosafeToggle = section.querySelector<HTMLButtonElement>("[data-preflight-dosafe-toggle]")!
    act(() => dosafeToggle.click())
    expect(dosafeToggle.getAttribute("aria-expanded")).toBe("true")

    const drawer = section.querySelector<HTMLDivElement>("[data-preflight-dosafe-drawer]")!
    const bankSelect = drawer.querySelector<HTMLSelectElement>("select")!
    // 1 placeholder + 47 NAPAS banks
    expect(bankSelect.options).toHaveLength(BANKS.length + 1)
    expect(BANKS).toHaveLength(47)

    const phoneInput = drawer.querySelector<HTMLInputElement>('input[type="tel"]')!
    const textInputs = drawer.querySelectorAll<HTMLInputElement>('input[type="text"]')
    const accountInput = textInputs[0]!
    const accountNameInput = textInputs[1]!

    // None of the optional DOSafe inputs have `name` attributes -> zero FormData leakage!
    expect(phoneInput.getAttribute("name")).toBeNull()
    expect(bankSelect.getAttribute("name")).toBeNull()
    expect(accountInput.getAttribute("name")).toBeNull()
    expect(accountNameInput.getAttribute("name")).toBeNull()

    setControlValue(phoneInput, "0901235678")
    act(() => {
      bankSelect.value = "970436"
      bankSelect.dispatchEvent(new Event("change", { bubbles: true }))
    })
    setControlValue(accountInput, "123456789012")
    setControlValue(accountNameInput, "NGUYEN VAN MINH HOA")

    // Verify outer form FormData contains ONLY title & goal_amount (zero DOSafe PII!)
    const formEntries = Object.fromEntries(new FormData(form).entries())
    expect(formEntries).toEqual({
      title: "Góp sách cho điểm trường",
      goal_amount: "100.000.000",
    })

    // Pressing Enter inside DOSafe phone input triggers deep check instead of submitting outer form
    await act(async () => {
      phoneInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
    })
    await flushAsync()

    expect(onSubmit).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(capturedBody).toMatchObject({
      surface: "create",
      campaignType: "give",
      title: "Góp sách cho điểm trường",
      goalAmountVnd: "100.000.000",
      phone: "0901235678",
      bankBin: "970436",
      accountNumber: "123456789012",
      accountName: "NGUYEN VAN MINH HOA",
    })

    // Verify results displayed calmly and NEVER auto-overwrite #title
    const titleEl = container.querySelector<HTMLInputElement>("#title")!
    expect(titleEl.value).toBe("Góp sách cho điểm trường")
    expect(section.querySelector("[data-preflight-dosafe-summary]")?.textContent).toContain("VCB:****9012")
    // Raw unmasked account number is never rendered in results block
    expect(section.querySelector("[data-preflight-results]")?.textContent).not.toContain("123456789012")
    expect(section.querySelector("[data-preflight-results]")?.textContent).not.toContain("0901235678")

    // 1-tap Apply & Undo on #title
    act(() => {
      section.querySelector<HTMLButtonElement>('[data-apply-suggestion="title"]')!.click()
    })
    expect(titleEl.value).toBe("Chung tay trao 50 suất học bổng học sinh xã Minh Họa năm 2026")
    expect(onSubmit).not.toHaveBeenCalled()

    act(() => {
      section.querySelector<HTMLButtonElement>('[data-undo-suggestion="title"]')!.click()
    })
    expect(titleEl.value).toBe("Góp sách cho điểm trường")

    // Create surface shows copy buttons for summary, story, decree93 disclosure, milestones, and faqs (since those fields live in step 2)
    expect(section.querySelector('[data-copy-suggestion="summary"]')).not.toBeNull()
    expect(section.querySelector('[data-copy-suggestion="story"]')).not.toBeNull()
    expect(section.querySelector('[data-copy-suggestion="decree93-disclosure"]')).not.toBeNull()
    expect(section.querySelector('[data-copy-suggestion="milestones"]')).not.toBeNull()
    expect(section.querySelector('[data-copy-suggestion="faqs"]')).not.toBeNull()
  })

  it("evaluates faq_coverage on editor surface when faqCount is passed, and supports 1-tap FAQ prefill + 1-tap non-destructive Decree 93 disclosure append with Undo", async () => {
    let capturedBody: Record<string, unknown> | null = null
    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>
      return makeJsonResponse(makePreflightResponse())
    })

    act(() => {
      root.render(
        createElement(
          "div",
          null,
          createElement(CampaignPreflightAssistant, {
            surface: "editor",
            campaignId: CAMPAIGN_ID,
            campaignType: "give",
            isOwner: true,
            faqCount: 0,
            nowMs: FIXED_NOW_MS,
            initialDraft: {
              campaignType: "give",
              title: "Hỗ trợ học bổng học sinh xã Minh Họa",
              summary: "Trao 50 suất học bổng có xác nhận nhà trường và UBND xã.",
              story: "Câu chuyện ban đầu của người tổ chức.",
              goalAmountVnd: "100000000",
            },
            fetchImpl: fetchMock,
          }),
          createElement(MarkdownEditorField, {
            id: "story",
            name: "story",
            label: "Câu chuyện",
            defaultValue: "Câu chuyện ban đầu của người tổ chức.",
          }),
          createElement(
            "section",
            { id: "faqs" },
            createElement(
              "details",
              { id: "faq-details" },
              createElement("summary", null, "Thêm câu hỏi thường gặp"),
              createElement("input", { id: "new_faq_question", defaultValue: "" }),
              createElement("textarea", { id: "new_faq_answer", defaultValue: "" })
            )
          )
        )
      )
    })

    // 1. Verify faq_coverage check is included in the local checklist when faqCount=0 is provided
    const checklistToggle = container.querySelector<HTMLButtonElement>("[data-preflight-checklist-toggle]")!
    act(() => checklistToggle.click())
    const faqCheckEl = container.querySelector('[data-check-id="faq_coverage"]')
    expect(faqCheckEl).not.toBeNull()
    expect(faqCheckEl?.getAttribute("data-check-status")).toBe("warn")

    // Trigger deep check and confirm faqCount=0 is sent in request payload
    await act(async () => {
      container.querySelector<HTMLButtonElement>("[data-preflight-run]")!.click()
    })
    await flushAsync()
    expect(capturedBody).toMatchObject({
      surface: "editor",
      campaignId: CAMPAIGN_ID,
      faqCount: 0,
    })

    // 2. 1-tap Decree 93 transparency disclosure append (non-destructive, deduplicated, with Undo)
    const storyEl = container.querySelector<HTMLTextAreaElement>("#story")!
    const applyDecreeBtn = container.querySelector<HTMLButtonElement>('[data-apply-suggestion="decree93-disclosure"]')!
    expect(applyDecreeBtn.textContent).toContain("Chèn cam kết minh bạch NĐ 93 vào cuối câu chuyện")

    act(() => {
      applyDecreeBtn.click()
    })
    expect(storyEl.value).toContain("Câu chuyện ban đầu của người tổ chức.")
    expect(storyEl.value).toContain("## Cam kết minh bạch & sao kê theo Nghị định 93/2021/NĐ-CP")
    expect(storyEl.value).toContain("Điều 17 NĐ 93/2021")
    expect(storyEl.value).toContain("Điều 19 NĐ 93/2021")

    const afterFirstAppend = storyEl.value
    // Clicking a second time does NOT duplicate the Decree 93 commitment block
    act(() => {
      applyDecreeBtn.click()
    })
    expect(storyEl.value).toBe(afterFirstAppend)

    // 1-tap Undo restores the exact original story
    const undoDecreeBtn = container.querySelector<HTMLButtonElement>('[data-undo-suggestion="decree93-disclosure"]')!
    act(() => {
      undoDecreeBtn.click()
    })
    expect(storyEl.value).toBe("Câu chuyện ban đầu của người tổ chức.")

    // 3. 1-tap FAQ prefill into #new_faq_question & #new_faq_answer (opens parent <details>, scrolls, and supports Undo)
    const faqDetails = container.querySelector<HTMLDetailsElement>("#faq-details")!
    const faqQuestionEl = container.querySelector<HTMLInputElement>("#new_faq_question")!
    const faqAnswerEl = container.querySelector<HTMLTextAreaElement>("#new_faq_answer")!
    const scrollSpy = vi.fn()
    faqQuestionEl.scrollIntoView = scrollSpy
    expect(faqDetails.open).toBe(false)

    const applyFaq0Btn = container.querySelector<HTMLButtonElement>('[data-apply-faq="0"]')!
    expect(applyFaq0Btn.textContent).toContain("Điền vào biểu mẫu FAQ")
    act(() => {
      applyFaq0Btn.click()
    })

    expect(faqDetails.open).toBe(true)
    expect(scrollSpy).toHaveBeenCalledTimes(1)
    expect(faqQuestionEl.value).toBe("Tiền ủng hộ cho chiến dịch được tiếp nhận qua tài khoản nào?")
    expect(faqAnswerEl.value).toContain("Điều 17 Nghị định 93/2021/NĐ-CP")
    expect(container.querySelector('a[href="#faqs"]')?.textContent).toContain("Tới mục Câu hỏi thường gặp")

    // Undo restores previous empty values
    const undoFaqBtn = container.querySelector<HTMLButtonElement>('[data-undo-suggestion="faq"]')!
    act(() => {
      undoFaqBtn.click()
    })
    expect(faqQuestionEl.value).toBe("")
    expect(faqAnswerEl.value).toBe("")
  })

  it("supports explicit 1-tap Apply & Undo on editor surface for title, summary, story (syncing MarkdownEditorField preview), and milestones", async () => {
    let capturedBody: Record<string, unknown> | null = null
    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>
      return makeJsonResponse(makePreflightResponse())
    })

    act(() => {
      root.render(
        createElement(
          "div",
          null,
          createElement(CampaignPreflightAssistant, {
            surface: "editor",
            campaignId: CAMPAIGN_ID,
            campaignType: "give",
            isOwner: true,
            nowMs: FIXED_NOW_MS,
            initialDraft: {
              campaignType: "give",
              title: "Tiêu đề cũ",
              summary: "Tóm tắt cũ",
              story: "Câu chuyện ban đầu của người tổ chức.",
              goalAmountVnd: "100000000",
            },
            fetchImpl: fetchMock,
          }),
          createElement("input", { id: "title", defaultValue: "Tiêu đề cũ" }),
          createElement("textarea", { id: "summary", defaultValue: "Tóm tắt cũ" }),
          createElement(MarkdownEditorField, {
            id: "story",
            name: "story",
            label: "Câu chuyện",
            defaultValue: "Câu chuyện ban đầu của người tổ chức.",
          }),
          createElement("input", { id: "goal_amount", defaultValue: "100000000" }),
          createElement("input", { id: "milestone_title", defaultValue: "" }),
          createElement("input", { id: "milestone_target", defaultValue: "" }),
          createElement("input", { id: "milestone_description", defaultValue: "" })
        )
      )
    })

    // Editor surface does NOT render optional create-surface DOSafe drawer
    expect(container.querySelector("[data-preflight-dosafe-toggle]")).toBeNull()

    // Trigger deep check
    await act(async () => {
      container.querySelector<HTMLButtonElement>("[data-preflight-run]")!.click()
    })
    await flushAsync()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(capturedBody).toMatchObject({
      surface: "editor",
      campaignId: CAMPAIGN_ID,
      campaignType: "give",
      title: "Tiêu đề cũ",
    })
    expect(capturedBody).not.toHaveProperty("phone")
    expect(capturedBody).not.toHaveProperty("bankBin")
    expect(capturedBody).not.toHaveProperty("accountNumber")

    const titleEl = container.querySelector<HTMLInputElement>("#title")!
    const summaryEl = container.querySelector<HTMLTextAreaElement>("#summary")!
    const storyEl = container.querySelector<HTMLTextAreaElement>("#story")!
    const mTitleEl = container.querySelector<HTMLInputElement>("#milestone_title")!
    const mTargetEl = container.querySelector<HTMLInputElement>("#milestone_target")!
    const mDescEl = container.querySelector<HTMLInputElement>("#milestone_description")!

    // Never silently overwritten before clicking Apply
    expect(titleEl.value).toBe("Tiêu đề cũ")
    expect(summaryEl.value).toBe("Tóm tắt cũ")
    expect(storyEl.value).toBe("Câu chuyện ban đầu của người tổ chức.")

    // 1. Summary Apply & Undo
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-apply-suggestion="summary"]')!.click()
    })
    expect(summaryEl.value).toContain("Trao 50 suất học bổng")
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-undo-suggestion="summary"]')!.click()
    })
    expect(summaryEl.value).toBe("Tóm tắt cũ")

    // 2. Story Append & Replace + live sync with MarkdownEditorField Preview tab!
    const previewTab = container.querySelector<HTMLButtonElement>("#story_tab_preview")!
    const previewPanel = container.querySelector<HTMLDivElement>("#story_panel_preview")!
    await act(async () => {
      previewTab.click()
    })
    while (previewPanel.querySelector("[data-markdown-loading]")) {
      await act(async () => {
        await new Promise((resolveFn) => setTimeout(resolveFn, 10))
      })
    }
    expect(previewPanel.textContent).toContain("Câu chuyện ban đầu của người tổ chức.")

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-apply-suggestion="story-append"]')!.click()
    })
    expect(storyEl.value).toContain("Câu chuyện ban đầu của người tổ chức.")
    expect(storyEl.value).toContain("## 1. Hoàn cảnh & đối tượng thụ hưởng")
    expect(previewPanel.querySelector("h2")?.textContent).toBe("1. Hoàn cảnh & đối tượng thụ hưởng")
    expect(previewPanel.querySelector("strong")?.textContent).toBe("sao kê ngân hàng")

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-apply-suggestion="story-replace"]')!.click()
    })
    expect(storyEl.value).not.toContain("Câu chuyện ban đầu của người tổ chức.")
    expect(storyEl.value).toContain("## 1. Hoàn cảnh & đối tượng thụ hưởng")

    // Undo restores the original story before append/replace and syncs Preview!
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-undo-suggestion="story"]')!.click()
    })
    expect(storyEl.value).toBe("Câu chuyện ban đầu của người tổ chức.")
    expect(previewPanel.textContent).toContain("Câu chuyện ban đầu của người tổ chức.")
    expect(previewPanel.querySelector("h2")).toBeNull()

    // 3. Milestone 1-tap prefill & Undo (exact VND amount string)
    expect(container.textContent).toContain("40.000.000 ₫")
    expect(container.textContent).toContain("100.000.000 ₫")
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-apply-milestone="0"]')!.click()
    })
    expect(mTitleEl.value).toBe("Đợt 1: Chuẩn bị sách vở và đồng phục")
    expect(mTargetEl.value).toBe("40000000")
    expect(mDescEl.value).toBe("Mua sắm sách vở kèm hóa đơn đầy đủ.")

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-undo-suggestion="milestone"]')!.click()
    })
    expect(mTitleEl.value).toBe("")
    expect(mTargetEl.value).toBe("")
    expect(mDescEl.value).toBe("")
  })

  it("enforces strict #264 co-organizer isolation (isOwner=false): displays content_only badge & notice and hides all financial inputs", async () => {
    let capturedBody: Record<string, unknown> | null = null
    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>
      return makeJsonResponse(
        makePreflightResponse({
          scope: "content_only",
          screening: {
            riskScore: 10,
            riskLevel: "low",
            dosafeStatus: "skipped",
            dosafeSummaryVi:
              "Chế độ cộng tác viên chỉ kiểm tra nội dung công khai (không truy cập số điện thoại hay tài khoản nhận tiền của chủ chiến dịch).",
            signals: [],
          },
        })
      )
    })

    act(() => {
      root.render(
        createElement(CampaignPreflightAssistant, {
          surface: "editor",
          campaignId: CAMPAIGN_ID,
          campaignType: "give",
          isOwner: false,
          nowMs: FIXED_NOW_MS,
          initialDraft: { campaignType: "give", title: "Chiến dịch đồng tổ chức" },
          fetchImpl: fetchMock,
        })
      )
    })

    const section = container.querySelector<HTMLElement>(`#${CAMPAIGN_PREFLIGHT_SECTION_ID}`)!
    expect(section.getAttribute("data-preflight-scope")).toBe("content_only")
    const scopeBadge = section.querySelector("[data-preflight-scope-badge]")!
    expect(scopeBadge.textContent).toContain("Chỉ kiểm tra nội dung")
    expect(scopeBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(scopeBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(scopeBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    const tierBadge = section.querySelector("[data-preflight-tier]")!
    expect(tierBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(section.querySelector("[data-preflight-editor-notice]")?.textContent).toContain("người tổ chức chính")
    expect(section.querySelector("[data-preflight-dosafe-toggle]")).toBeNull()
    expect(section.querySelector("[data-preflight-dosafe-drawer]")).toBeNull()

    await act(async () => {
      section.querySelector<HTMLButtonElement>("[data-preflight-run]")!.click()
    })
    await flushAsync()

    expect(capturedBody).not.toHaveProperty("phone")
    expect(capturedBody).not.toHaveProperty("bankBin")
    expect(capturedBody).not.toHaveProperty("accountNumber")
    expect(capturedBody).not.toHaveProperty("accountName")
    expect(section.querySelector("[data-preflight-dosafe-summary]")?.textContent).toContain("Chế độ cộng tác viên")
  })

  it("aborts in-flight requests cleanly on Cancel and unmount, and ignores stale out-of-order responses", async () => {
    const signals: AbortSignal[] = []
    const resolvers: Array<(res: Response) => void> = []

    const fetchMock = vi.fn<typeof fetch>((_url, init) => {
      signals.push(init!.signal!)
      return new Promise<Response>((resolveFn) => {
        resolvers.push(resolveFn)
      })
    })

    act(() => {
      root.render(
        createElement(CampaignPreflightAssistant, {
          surface: "editor",
          campaignId: CAMPAIGN_ID,
          campaignType: "give",
          isOwner: true,
          initialDraft: { campaignType: "give", title: "Kiểm thử hủy yêu cầu" },
          fetchImpl: fetchMock,
        })
      )
    })

    const runBtn = () => container.querySelector<HTMLButtonElement>("[data-preflight-run]")!

    // 1. Start request 1 and explicitly Cancel
    act(() => runBtn().click())
    expect(signals).toHaveLength(1)
    expect(signals[0].aborted).toBe(false)
    expect(runBtn().disabled).toBe(true)

    const cancelBtn = container.querySelector<HTMLButtonElement>("[data-preflight-cancel]")!
    act(() => cancelBtn.click())
    expect(signals[0].aborted).toBe(true)
    expect(runBtn().disabled).toBe(false)
    expect(container.querySelector("[data-preflight-error]")).toBeNull()

    // Even if request 1 resolves late after cancel, it MUST be ignored!
    resolvers[0](
      makeJsonResponse(
        makePreflightResponse({
          coach: { ...makePreflightResponse().coach, coachSummaryVi: "PHẢN HỒI CŨ ĐÃ HỦY" },
        })
      )
    )
    await flushAsync()
    expect(container.querySelector("[data-preflight-results]")).toBeNull()
    expect(container.textContent).not.toContain("PHẢN HỒI CŨ ĐÃ HỦY")

    // 2. Start request 2, then unmount -> aborts cleanly
    act(() => runBtn().click())
    expect(signals).toHaveLength(2)
    expect(signals[1].aborted).toBe(false)

    act(() => root.unmount())
    expect(signals[1].aborted).toBe(true)

    // Re-create root so afterEach unmount succeeds cleanly
    root = createRoot(container)
  })

  it("handles 429 Retry-After, 401, 403, 413, 500, and network errors calmly without losing form data", async () => {
    const responses: Array<() => Promise<Response>> = [
      async () => makeJsonResponse({ error: "rate_limited" }, 429, { "Retry-After": "47" }),
      async () =>
        makeJsonResponse(
          {
            error: "rate_limited",
            messageVi: "Hệ thống đã đạt hạn mức trợ lý AI trong ngày. Vui lòng thử lại vào ngày mai.",
          },
          429,
          { "Retry-After": "43200" }
        ),
      async () => makeJsonResponse({ error: "unauthorized", messageVi: "Vui lòng đăng nhập lại." }, 401),
      async () => makeJsonResponse({ error: "forbidden", messageVi: "Không có quyền truy cập chiến dịch." }, 403),
      async () => makeJsonResponse({ error: "payload_too_large" }, 413),
      async () => makeJsonResponse({ error: "preflight_failed" }, 500),
      async () => {
        throw new TypeError("Failed to fetch")
      },
    ]
    let callIdx = 0
    const fetchMock = vi.fn<typeof fetch>(() => responses[callIdx++]())

    act(() => {
      root.render(
        createElement(
          "div",
          null,
          createElement("input", { id: "title", defaultValue: "Nội dung người dùng không được mất" }),
          createElement(CampaignPreflightAssistant, {
            surface: "create",
            campaignType: "give",
            initialDraft: { campaignType: "give", title: "Nội dung người dùng không được mất" },
            fetchImpl: fetchMock,
          })
        )
      )
    })

    const runBtn = () => container.querySelector<HTMLButtonElement>("[data-preflight-run]")!
    const titleEl = container.querySelector<HTMLInputElement>("#title")!

    // 429 Retry-After: 47 (fallback when messageVi absent)
    await act(async () => runBtn().click())
    await flushAsync()
    expect(container.querySelector("[data-preflight-error]")?.textContent).toContain("47 giây")
    expect(titleEl.value).toBe("Nội dung người dùng không được mất")

    // 429 global daily cap (prefers server Vietnamese messageVi over raw 43200 giây)
    await act(async () => runBtn().click())
    await flushAsync()
    const dailyCapText = container.querySelector("[data-preflight-error]")?.textContent ?? ""
    expect(dailyCapText).toContain("hạn mức")
    expect(dailyCapText).not.toContain("43200 giây")
    expect(titleEl.value).toBe("Nội dung người dùng không được mất")

    // 401
    await act(async () => runBtn().click())
    await flushAsync()
    expect(container.querySelector("[data-preflight-error]")?.textContent).toContain("đăng nhập")

    // 403
    await act(async () => runBtn().click())
    await flushAsync()
    expect(container.querySelector("[data-preflight-error]")?.textContent).toContain("quyền")

    // 413
    await act(async () => runBtn().click())
    await flushAsync()
    expect(container.querySelector("[data-preflight-error]")?.textContent).toContain("24 KB")

    // 500
    await act(async () => runBtn().click())
    await flushAsync()
    expect(container.querySelector("[data-preflight-error]")?.textContent).toContain("giữ nguyên")

    // Network failure
    await act(async () => runBtn().click())
    await flushAsync()
    expect(container.querySelector("[data-preflight-error]")?.textContent).toContain("Không thể kết nối")
    expect(titleEl.value).toBe("Nội dung người dùng không được mất")
  })

  it("clears applied/undo state on manual user edits and snapshots manual edits on re-apply without losing user text", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify(makePreflightResponse()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    )

    act(() => {
      root.render(
        createElement(
          "div",
          null,
          createElement(CampaignPreflightAssistant, {
            surface: "editor",
            campaignId: CAMPAIGN_ID,
            campaignType: "give",
            isOwner: true,
            nowMs: FIXED_NOW_MS,
            initialDraft: {
              campaignType: "give",
              title: "Tiêu đề gốc",
              summary: "Tóm tắt gốc",
              story: "Câu chuyện gốc của người tổ chức.",
            },
            fetchImpl: fetchMock,
          }),
          createElement("input", { id: "title", defaultValue: "Tiêu đề gốc" }),
          createElement("textarea", { id: "summary", defaultValue: "Tóm tắt gốc" }),
          createElement("textarea", { id: "story", defaultValue: "Câu chuyện gốc của người tổ chức." })
        )
      )
    })

    await act(async () => {
      container.querySelector<HTMLButtonElement>("[data-preflight-run]")!.click()
    })
    await flushAsync()

    const titleEl = container.querySelector<HTMLInputElement>("#title")!
    const storyEl = container.querySelector<HTMLTextAreaElement>("#story")!
    const titleBlock = () => container.querySelector('[data-suggestion-block="title"]')!
    const storyBlock = () => container.querySelector('[data-suggestion-block="story"]')!

    // 1. Apply Title -> "Đã áp dụng" + "Hoàn tác" visible
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-apply-suggestion="title"]')!.click()
    })
    expect(titleBlock().textContent).toContain("Đã áp dụng")
    expect(container.querySelector('[data-undo-suggestion="title"]')).not.toBeNull()

    // User manually edits #title -> "Đã áp dụng" and "Hoàn tác" disappear immediately
    act(() => {
      setControlValue(titleEl, "Tiêu đề người dùng tự chỉnh sửa thêm")
    })
    expect(titleBlock().textContent).not.toContain("Đã áp dụng")
    expect(container.querySelector('[data-undo-suggestion="title"]')).toBeNull()

    // Subsequent Apply snapshots the manual edit, so Undo restores the manual edit (NOT "Tiêu đề gốc")
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-apply-suggestion="title"]')!.click()
    })
    expect(titleEl.value).toContain("Chung tay trao 50 suất học bổng")
    expect(container.querySelector('[data-undo-suggestion="title"]')).not.toBeNull()

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-undo-suggestion="title"]')!.click()
    })
    expect(titleEl.value).toBe("Tiêu đề người dùng tự chỉnh sửa thêm")

    // 2. Apply Story Append -> manual edit clears badge/undo -> Apply Replace -> Undo restores manual edit
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-apply-suggestion="story-append"]')!.click()
    })
    expect(storyBlock().textContent).toContain("Đã áp dụng")
    expect(container.querySelector('[data-undo-suggestion="story"]')).not.toBeNull()

    act(() => {
      setControlValue(storyEl, "Câu chuyện người dùng vừa bổ sung thủ công")
    })
    expect(storyBlock().textContent).not.toContain("Đã áp dụng")
    expect(container.querySelector('[data-undo-suggestion="story"]')).toBeNull()

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-apply-suggestion="story-replace"]')!.click()
    })
    expect(storyEl.value).toContain("## 1. Hoàn cảnh & đối tượng thụ hưởng")

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-undo-suggestion="story"]')!.click()
    })
    expect(storyEl.value).toBe("Câu chuyện người dùng vừa bổ sung thủ công")
  })

  it("ignores Enter during IME composition in DOSafe inputs and rejects malformed response arrays calmly", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          local: { score: 50, checks: [] },
          screening: { riskLevel: "low", summaryVi: "ok", signals: null },
          coach: { summaryVi: "ok", topFixesVi: [], suggestedMilestones: [] },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    )

    act(() => {
      root.render(
        createElement(CampaignPreflightAssistant, {
          surface: "create",
          campaignType: "give",
          initialDraft: { campaignType: "give", title: "Kiểm tra IME" },
          fetchImpl: fetchMock,
        })
      )
    })

    act(() => {
      container.querySelector<HTMLButtonElement>("[data-preflight-dosafe-toggle]")!.click()
    })
    const phoneInput = container.querySelector<HTMLInputElement>('[data-preflight-dosafe-drawer] input[type="tel"]')!

    // Enter while IME composing (isComposing or Safari keyCode 229) should NOT trigger deep check
    await act(async () => {
      const imeEnter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })
      Object.defineProperty(imeEnter, "isComposing", { value: true })
      phoneInput.dispatchEvent(imeEnter)

      const safariImeEnter = new KeyboardEvent("keydown", {
        key: "Enter",
        keyCode: 229,
        bubbles: true,
        cancelable: true,
      })
      phoneInput.dispatchEvent(safariImeEnter)
    })
    await flushAsync()
    expect(fetchMock).toHaveBeenCalledTimes(0)

    // Explicit click with malformed screening.signals -> calm format error
    await act(async () => {
      container.querySelector<HTMLButtonElement>("[data-preflight-run]")!.click()
    })
    await flushAsync()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(container.querySelector("[data-preflight-error]")?.textContent).toContain("không đúng định dạng")
  })

  it("complies with DESIGN.md semantic tokens, zero nested .card .card, zero conflicting DOM elements, and zero storage persistence", () => {
    const rawSource = readFileSync(resolve(__dirname, "CampaignPreflightAssistant.tsx"), "utf8")
    const source = rawSource.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")

    // Strictly client-safe & no browser storage persistence
    expect(source).not.toContain("dbService")
    expect(source).not.toContain("server-only")
    expect(source).not.toContain("localStorage")
    expect(source).not.toContain("sessionStorage")

    // Zero conflicting DOM structures for /tao-chien-dich page.test.ts
    expect(source).not.toMatch(/<fieldset\b/)
    expect(source).not.toMatch(/<details\b/)
    expect(source).not.toContain('role="radio"')
    expect(source).not.toContain('id="phone"')

    // Semantic tokens ONLY: forbid raw Tailwind palette colors
    expect(source).not.toMatch(
      /\b(?:bg|text|border|ring)-(?:gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:\d{2,3})\b/
    )
    expect(source).not.toMatch(/\b(?:bg|text|border)-(?:white|black)\b/)

    act(() => {
      root.render(
        createElement(CampaignPreflightAssistant, {
          surface: "create",
          campaignType: "give",
          initialDraft: { campaignType: "give", title: "Kiểm tra thiết kế" },
        })
      )
    })

    expect(container.querySelectorAll(".card")).toHaveLength(1)
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(0)
  })

  it("renders zero visible vendor jargon (DOSafe, DOS Claw, NAPAS) across create surface, drawer, and results (DOS/Give#1119)", async () => {
    const cleanResponse = makePreflightResponse({
      screening: {
        riskScore: 12,
        riskLevel: "low",
        dosafeStatus: "ok",
        dosafeSummaryVi: "Đã đối chiếu 2 thực thể (****5678, VCB:****9012) — chưa ghi nhận cảnh báo gian lận.",
        signals: [
          {
            id: "dosafe-bank-clean",
            pillar: "bank_account",
            severity: "pass",
            titleVi: "Tài khoản nhận tiền chưa có cảnh báo rủi ro",
            detailVi: "Chưa ghi nhận phản ánh gian lận liên quan đến tài khoản VCB:****9012.",
            source: "dosafe",
            maskedSubject: "VCB:****9012",
          },
        ],
      },
    })
    const fetchMock = vi.fn<typeof fetch>(async () => makeJsonResponse(cleanResponse))

    act(() => {
      root.render(
        createElement(CampaignPreflightAssistant, {
          surface: "create",
          campaignType: "give",
          initialDraft: { campaignType: "give", title: "Góp sách cho điểm trường" },
          fetchImpl: fetchMock,
        })
      )
    })

    const section = container.querySelector<HTMLElement>(`#${CAMPAIGN_PREFLIGHT_SECTION_ID}`)!
    // Open optional safety check drawer and run deep check
    act(() => {
      section.querySelector<HTMLButtonElement>("[data-preflight-dosafe-toggle]")!.click()
    })
    expect(section.textContent).not.toMatch(/DOSafe|DOS\s*Claw|\bNAPAS\b/i)

    await act(async () => {
      section.querySelector<HTMLButtonElement>("[data-preflight-run]")!.click()
    })
    await flushAsync()

    expect(section.querySelector("[data-preflight-results]")).not.toBeNull()
    expect(section.textContent).toContain("Trợ lý AI Give")
    expect(section.textContent).toContain("Hệ thống kiểm tra an toàn")
    expect(section.textContent).toContain("47 ngân hàng Việt Nam")
    expect(section.textContent).not.toMatch(/DOSafe|DOS\s*Claw|\bNAPAS\b/i)
  })
})
