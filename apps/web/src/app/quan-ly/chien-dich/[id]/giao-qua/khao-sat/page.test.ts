// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, CampaignType } from "@/lib/campaigns"
import { SURVEY_MAX_QUESTIONS, type SurveyQuestion } from "@/lib/surveys"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

import { SURVEY_QUESTION_TEMPLATES, SurveyBuilderForm } from "./SurveyBuilderForm"

const OWNER = "11111111-1111-4111-8111-111111111111"
const CO_EDITOR = "99999999-9999-4999-8999-999999999999"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const SURVEY_ID = "77777777-7777-4777-8777-777777777777"

const notFoundMock = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND")
  })
)
const requireSessionMock = vi.hoisted(() =>
  vi.fn(async () => ({
    user: { id: OWNER, email: "owner@example.vn", name: "Owner" },
    accessToken: "owner-jwt",
  }))
)
const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  tokens: [] as (string | undefined)[],
  serviceUsed: false,
}))

vi.mock("next/navigation", () => ({
  notFound: notFoundMock,
  usePathname: () => `/quan-ly/chien-dich/${CAMPAIGN}/giao-qua/khao-sat`,
}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({
  getSession: vi.fn(async () => ({ user: { id: OWNER, email: "owner@example.vn", name: "Owner" }, accessToken: "t" })),
  requireSession: requireSessionMock,
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.tokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.serviceUsed = true
    return fakeDb(() => undefined)
  },
}))

const { default: CampaignSurveyPage } = await import("./page")

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

function makeCampaign({
  organizer_id = OWNER,
  type = "back" as CampaignType,
  status = "succeeded" as CampaignStatus,
} = {}) {
  return {
    id: CAMPAIGN,
    organizer_id,
    slug: "den-go-thu-cong",
    title: "Đèn gỗ thủ công",
    type,
    funding_model: type === "give" ? "flexible" : "all_or_nothing",
    status,
  }
}

async function renderPage(id = CAMPAIGN) {
  const el = await CampaignSurveyPage({ params: Promise.resolve({ id }) })
  return renderToStaticMarkup(el).replace(/\u00a0/g, " ")
}

beforeEach(() => {
  notFoundMock.mockClear()
  requireSessionMock.mockClear()
  state.handler = () => undefined
  state.calls.length = 0
  state.tokens.length = 0
  state.serviceUsed = false
})

describe("CampaignSurveyPage (DOS/Give#339)", () => {
  it("enforces DOS/Give#264 owner-only guard and rejects non-UUID, co-editor, and give campaigns", async () => {
    await expect(renderPage("bad-id")).rejects.toThrow("NEXT_NOT_FOUND")
    expect(state.calls).toHaveLength(0)

    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ organizer_id: CO_EDITOR }) }
      return undefined
    }
    await expect(renderPage()).rejects.toThrow("NEXT_NOT_FOUND")
    expect(state.serviceUsed).toBe(false)

    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ type: "give", status: "live" }) }
      return undefined
    }
    await expect(renderPage()).rejects.toThrow("NEXT_NOT_FOUND")
  })

  it("allows drafting on a live back campaign while hiding publish & CSV export", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "live" }) }
      if (call.target === "campaign_surveys") return { data: null }
      return undefined
    }

    const html = await renderPage()
    expect(state.serviceUsed).toBe(false)
    expect(html).toContain("Dự án đang gây quỹ. Bạn có thể soạn và lưu sẵn bản nháp khảo sát ngay bây giờ")
    expect(html).toContain("Lưu bản nháp")
    expect(html).not.toContain("Lưu &amp; gửi khảo sát cho người ủng hộ")
    expect(html).not.toContain("Tải danh sách giao quà (CSV)")
    expect(html).toContain("+ Cỡ áo (S/M/L/XL)")
    expect(html).toContain("+ Màu sắc / phiên bản")
    expect(html).toContain("+ Tên in lời cảm ơn")
    expect(html).toContain("+ Ghi chú giao hàng")
  })

  it("renders published survey stats, close button, CSV download anchor, and locked answered questions", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
      if (call.target === "campaign_surveys") {
        return {
          data: {
            id: SURVEY_ID,
            campaign_id: CAMPAIGN,
            title: "Khảo sát kích cỡ",
            intro: "Chọn cỡ áo của bạn",
            questions: [
              { id: "size", label: "Kích cỡ áo", type: "choice", required: true, options: ["S", "M", "L"] },
              { id: "note", label: "Ghi chú", type: "text", required: false },
            ],
            published_at: "2026-11-12T00:00:00Z",
            closed_at: null,
            created_at: "2026-11-11T00:00:00Z",
            updated_at: "2026-11-12T00:00:00Z",
          },
        }
      }
      if (call.target === "pledge_survey_responses") {
        const selectArg = op(call, "select")
        if (selectArg?.[1] && (selectArg[1] as { head?: boolean }).head) {
          return { count: 7 }
        }
        return {
          data: [
            {
              id: "r1",
              survey_id: SURVEY_ID,
              campaign_id: CAMPAIGN,
              contribution_id: "c1",
              answers: { size: "L", note: "Bí mật PII 0901999888" },
              submitted_at: "2026-11-13T00:00:00Z",
              updated_at: "2026-11-13T00:00:00Z",
            },
          ],
        }
      }
      return undefined
    }

    const el = await CampaignSurveyPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    const html = renderToStaticMarkup(el).replace(/\u00a0/g, " ")
    expect(state.serviceUsed).toBe(false)
    expect(html).toContain("Đang mở nhận phản hồi")
    expect(html).toContain(">7<")
    expect(html).toContain("Đóng khảo sát")
    expect(html).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/giao-qua/export"`)
    expect(html).toContain('download="giao-qua-den-go-thu-cong.csv"')
    expect(html).toContain("Tải danh sách giao quà (CSV)")
    expect(html).toContain("Quy tắc chỉnh sửa câu hỏi đã có phản hồi")
    expect(html).toContain("Đã có người trả lời")
    expect(html).toContain("Đã có người chọn")
    expect(html).toContain("Lưu thay đổi khảo sát")
    // Free-text backer answers must never appear in serialized client props or SSR HTML.
    expect(html).not.toContain("Bí mật PII")
    expect(JSON.stringify(el)).not.toContain("Bí mật PII")

    // Ensure explicit column select never touches user_id or `*`.
    for (const call of state.calls.filter((c) => c.target === "pledge_survey_responses")) {
      const sel = String(op(call, "select")?.[0] ?? "")
      expect(sel).not.toContain("*")
      expect(sel).not.toContain("user_id")
    }
  })

  it("shows status Callout without querying surveys on failed/draft campaigns", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "failed" }) }
      return undefined
    }

    const html = await renderPage()
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:managed_campaigns"])
    expect(html).toContain("Chỉ soạn khảo sát người ủng hộ khi dự án đang gây quỹ hoặc đã gây quỹ thành công.")
  })
})

describe("SurveyBuilderForm 1-click templates & invariants (DOS/Give#1109)", () => {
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
  })

  function readSerializedQuestions(): SurveyQuestion[] {
    const input = container.querySelector<HTMLInputElement>('input[type="hidden"][name="questions"]')!
    return JSON.parse(input.value) as SurveyQuestion[]
  }

  it("replaces an untouched blank starter question on first template click, then appends subsequent templates with unique IDs", () => {
    const action = vi.fn(async () => ({ ok: true as const, message: "Đã lưu" }))
    act(() => {
      root.render(
        createElement(SurveyBuilderForm, {
          formKey: "new",
          action,
          initialTitle: "Khảo sát",
          initialIntro: "",
          initialQuestions: [],
          isPublished: false,
          canPublish: true,
          answeredIds: [],
          chosenOptions: {},
        })
      )
    })

    const shirtBtn = container.querySelector<HTMLButtonElement>('[data-survey-template="shirt-size"]')!
    const noteBtn = container.querySelector<HTMLButtonElement>('[data-survey-template="shipping-note"]')!
    const statusRegion = () =>
      container.querySelector('[data-survey-template-status][role="status"]')?.textContent ?? ""

    act(() => {
      shirtBtn.click()
    })
    let parsed = readSerializedQuestions()
    expect(parsed).toHaveLength(1)
    expect(statusRegion()).toBe("Đã áp dụng mẫu: Kích cỡ áo bạn chọn.")
    expect(parsed[0]).toMatchObject({
      id: "co_ao",
      label: "Kích cỡ áo bạn chọn",
      type: "choice",
      required: true,
      options: ["S", "M", "L", "XL"],
    })

    act(() => {
      noteBtn.click()
    })
    parsed = readSerializedQuestions()
    expect(parsed).toHaveLength(2)
    expect(statusRegion()).toBe("Đã thêm câu hỏi mẫu: Ghi chú thêm khi giao quà.")
    expect(parsed[1]).toMatchObject({
      id: "ghi_chu_giao_hang",
      label: "Ghi chú thêm khi giao quà",
      type: "textarea",
      required: false,
    })

    // Clicking the same template again deduplicates ID without colliding
    act(() => {
      shirtBtn.click()
    })
    parsed = readSerializedQuestions()
    expect(parsed).toHaveLength(3)
    expect(parsed[2].id).toBe("co_ao_2")
  })

  it("never overwrites a locked answered question and disables all template chips at SURVEY_MAX_QUESTIONS", () => {
    const action = vi.fn(async () => ({ ok: true as const, message: "Đã lưu" }))
    const lockedSingle: SurveyQuestion[] = [
      { id: "size", label: "Cỡ áo", type: "choice", required: true, options: ["S", "M"] },
    ]
    act(() => {
      root.render(
        createElement(SurveyBuilderForm, {
          formKey: "locked",
          action,
          initialTitle: "Khảo sát",
          initialIntro: "",
          initialQuestions: lockedSingle,
          isPublished: true,
          canPublish: true,
          answeredIds: ["size"],
          chosenOptions: { size: ["M"] },
        })
      )
    })

    const nameBtn = container.querySelector<HTMLButtonElement>('[data-survey-template="thank-you-name"]')!
    act(() => {
      nameBtn.click()
    })
    const afterLockedClick = readSerializedQuestions()
    expect(afterLockedClick).toHaveLength(2)
    expect(afterLockedClick[0].id).toBe("size")
    expect(afterLockedClick[1].id).toBe("ten_in_loi_cam_on")

    // Render at SURVEY_MAX_QUESTIONS and verify all template chips are disabled and clicking adds nothing
    const maxQuestions: SurveyQuestion[] = Array.from({ length: SURVEY_MAX_QUESTIONS }, (_, idx) => ({
      id: `q_${idx + 1}`,
      label: `Câu hỏi ${idx + 1}`,
      type: "text",
      required: false,
    }))
    act(() => {
      root.render(
        createElement(SurveyBuilderForm, {
          formKey: "maxed",
          action,
          initialTitle: "Khảo sát đầy",
          initialIntro: "",
          initialQuestions: maxQuestions,
          isPublished: false,
          canPublish: true,
          answeredIds: [],
          chosenOptions: {},
        })
      )
    })

    const templateButtons = [...container.querySelectorAll<HTMLButtonElement>("[data-survey-template]")]
    expect(templateButtons).toHaveLength(SURVEY_QUESTION_TEMPLATES.length)
    for (const btn of templateButtons) {
      expect(btn.disabled).toBe(true)
    }
    act(() => {
      templateButtons[0].click()
    })
    expect(readSerializedQuestions()).toHaveLength(SURVEY_MAX_QUESTIONS)
  })
})

describe("SurveyBuilderForm Decree 13 PII guard (Give v92D, DOS/Give#1274)", () => {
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
  })

  function setInputValue(input: HTMLInputElement, value: string) {
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value)
      input.dispatchEvent(new Event("input", { bubbles: true }))
      input.dispatchEvent(new Event("change", { bubbles: true }))
    })
  }

  function setTextareaValue(textarea: HTMLTextAreaElement, value: string) {
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, value)
      textarea.dispatchEvent(new Event("input", { bubbles: true }))
      textarea.dispatchEvent(new Event("change", { bubbles: true }))
    })
  }

  it("shows zero PII warnings on clean survey metadata, VND amounts, and template questions", () => {
    act(() => {
      root.render(
        createElement(SurveyBuilderForm, {
          formKey: "clean",
          action: async () => ({ ok: true as const, message: "Đã lưu" }),
          initialTitle: "Khảo sát giao quà đợt 1 (50.000.000 ₫)",
          initialIntro: "Vui lòng điền thông tin trước ngày 25/12/2026 để nhận gói quà 150000000 đ.",
          initialQuestions: [
            {
              id: "size",
              label: "Kích cỡ áo bạn chọn (S/M/L/XL)",
              type: "choice",
              required: true,
              options: ["S", "M"],
            },
          ],
          isPublished: false,
          canPublish: true,
          answeredIds: [],
          chosenOptions: {},
        })
      )
    })

    expect(container.querySelectorAll('[data-public-pii-warning="true"]')).toHaveLength(0)
    expect(container.querySelector<HTMLInputElement>("#survey_title")?.getAttribute("aria-describedby")).toBeNull()
    expect(container.querySelector<HTMLTextAreaElement>("#survey_intro")?.getAttribute("aria-describedby")).toBeNull()
    expect(container.querySelector<HTMLInputElement>("#q-label-size-0")?.getAttribute("aria-describedby")).toBeNull()
  })

  it("warns on phone, CCCD, bank account, and email in #survey_title, #survey_intro, and question labels with proper aria-describedby", () => {
    act(() => {
      root.render(
        createElement(SurveyBuilderForm, {
          formKey: "pii",
          action: async () => ({ ok: true as const, message: "Đã lưu" }),
          initialTitle: "Khảo sát giao quà",
          initialIntro: "",
          initialQuestions: [
            { id: "q1", label: "Kích cỡ áo", type: "text", required: true },
            { id: "q2", label: "Màu sắc yêu thích", type: "text", required: false },
          ],
          isPublished: false,
          canPublish: true,
          answeredIds: [],
          chosenOptions: {},
        })
      )
    })

    const titleEl = container.querySelector<HTMLInputElement>("#survey_title")!
    const introEl = container.querySelector<HTMLTextAreaElement>("#survey_intro")!
    const q1LabelEl = container.querySelector<HTMLInputElement>("#q-label-q1-0")!
    const q2LabelEl = container.querySelector<HTMLInputElement>("#q-label-q2-1")!

    const cases: Array<{ sample: string; expectedLabel: string }> = [
      { sample: "Liên hệ SĐT 0912345678 khi cần hỗ trợ", expectedLabel: "Số điện thoại" },
      { sample: "Đối chiếu CCCD 001203045678 của trưởng nhóm", expectedLabel: "Số CCCD / CMND" },
      { sample: "Chuyển phí ship vào STK 19034567890123", expectedLabel: "Số tài khoản ngân hàng" },
      { sample: "Gửi phản hồi qua email creator@example.vn", expectedLabel: "Địa chỉ email" },
    ]

    for (const { sample, expectedLabel } of cases) {
      // 1. Survey title
      setInputValue(titleEl, sample)
      const titleWarn = container.querySelector<HTMLElement>("#survey_title_pii_warning")
      expect(titleWarn).not.toBeNull()
      expect(titleWarn?.getAttribute("data-public-pii-warning")).toBe("true")
      expect(titleWarn?.parentElement?.getAttribute("role")).toBe("status")
      expect(titleWarn?.parentElement?.getAttribute("aria-live")).toBe("polite")
      expect(titleWarn?.textContent).toContain(expectedLabel)
      expect(titleWarn?.textContent).toContain("Nghị định 13/2023/NĐ-CP")
      expect(titleEl.getAttribute("aria-describedby")).toBe("survey_title_pii_warning")
      expect(titleEl.getAttribute("aria-invalid")).toBeNull()

      // 2. Survey intro via PublicPiiGuardedTextarea
      setTextareaValue(introEl, sample)
      const introWarn = container.querySelector<HTMLElement>("#survey_intro_pii_warning")
      expect(introWarn).not.toBeNull()
      expect(introWarn?.getAttribute("data-public-pii-warning")).toBe("true")
      expect(introWarn?.parentElement?.getAttribute("role")).toBe("status")
      expect(introWarn?.parentElement?.getAttribute("aria-live")).toBe("polite")
      expect(introWarn?.textContent).toContain(expectedLabel)
      expect(introWarn?.textContent).toContain("lời giới thiệu khảo sát gửi người ủng hộ")
      expect(introWarn?.textContent).toContain("Nghị định 13/2023/NĐ-CP")
      expect(introEl.getAttribute("aria-describedby")).toBe("survey_intro_pii_warning")

      // 3. Question 1 label (Question 2 stays clean)
      setInputValue(q1LabelEl, sample)
      const q1Warn = container.querySelector<HTMLElement>("#q-label-pii-warning-q1-0")
      expect(q1Warn).not.toBeNull()
      expect(q1Warn?.getAttribute("data-public-pii-warning")).toBe("true")
      expect(q1Warn?.parentElement?.getAttribute("role")).toBe("status")
      expect(q1Warn?.parentElement?.getAttribute("aria-live")).toBe("polite")
      expect(q1Warn?.textContent).toContain(expectedLabel)
      expect(q1LabelEl.getAttribute("aria-describedby")).toBe("q-label-pii-warning-q1-0")
      expect(q2LabelEl.getAttribute("aria-describedby")).toBeNull()
      expect(container.querySelector("#q-label-pii-warning-q2-1")).toBeNull()
    }

    expect(container.innerHTML).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|amber|yellow|orange|red|emerald|green)-/
    )

    // Clearing PII removes all warnings and restores aria-describedby cleanly
    setInputValue(titleEl, "Khảo sát giao quà sạch")
    setTextareaValue(introEl, "Cảm ơn bạn đã đồng hành cùng dự án.")
    setInputValue(q1LabelEl, "Kích cỡ áo bạn chọn")
    expect(container.querySelectorAll('[data-public-pii-warning="true"]')).toHaveLength(0)
    expect(titleEl.getAttribute("aria-describedby")).toBeNull()
    expect(introEl.getAttribute("aria-describedby")).toBeNull()
    expect(q1LabelEl.getAttribute("aria-describedby")).toBeNull()
  })

  it("never blocks saving or publishing the survey when PII warnings are active", async () => {
    const action = vi.fn(async (_prev, formData: FormData) => {
      expect(formData.get("title")).toBe("Khảo sát liên hệ 0912345678")
      expect(formData.get("intro")).toBe("Nhắn Zalo 0987654321 nếu cần đổi cỡ")
      const questions = JSON.parse(String(formData.get("questions"))) as SurveyQuestion[]
      expect(questions[0]?.label).toBe("Gửi câu hỏi về team@example.vn")
      return { ok: true as const, message: "Đã lưu bản nháp" }
    })

    act(() => {
      root.render(
        createElement(SurveyBuilderForm, {
          formKey: "submit-pii",
          action,
          initialTitle: "Khảo sát liên hệ 0912345678",
          initialIntro: "Nhắn Zalo 0987654321 nếu cần đổi cỡ",
          initialQuestions: [{ id: "q1", label: "Gửi câu hỏi về team@example.vn", type: "text", required: true }],
          isPublished: false,
          canPublish: true,
          answeredIds: [],
          chosenOptions: {},
        })
      )
    })

    expect(container.querySelectorAll('[data-public-pii-warning="true"]')).toHaveLength(3)

    const form = container.querySelector<HTMLFormElement>("form")!
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(action).toHaveBeenCalledTimes(1)
  })

  it("guards question help_text, placeholder, and choice options with Decree 13 warnings, aggregated option aria-describedby, zero false positives on VND, and unblocked submit (Give v93E, DOS/Give#1286)", async () => {
    const action = vi.fn(async (_prev, formData: FormData) => {
      const questions = JSON.parse(String(formData.get("questions"))) as SurveyQuestion[]
      expect(questions[0]?.help_text).toBe("Gọi 0912345678 nếu cần đổi địa chỉ")
      expect(questions[0]?.placeholder).toBe("Email: backer@example.vn")
      expect(questions[1]?.options).toEqual([
        "Nhận trực tiếp - 0987654321",
        "Chuyển khoản STK 19034567890123",
        "Giao tiêu chuẩn",
      ])
      return { ok: true as const, message: "Đã lưu bản nháp" }
    })

    act(() => {
      root.render(
        createElement(SurveyBuilderForm, {
          formKey: "v93e-secondary",
          action,
          initialTitle: "Khảo sát giao quà",
          initialIntro: "",
          initialQuestions: [
            {
              id: "note",
              label: "Ghi chú nhận quà",
              type: "text",
              required: false,
              help_text: "Áp dụng cho gói ủng hộ 50.000.000 ₫ và 150000000 đ",
              placeholder: "Ví dụ: Giao giờ hành chính (200.000 ₫)",
            },
            {
              id: "tier_opt",
              label: "Chọn phiên bản quà",
              type: "choice",
              required: true,
              options: ["Gói 50.000.000 ₫", "Gói 150000000 đ", "Giao tiêu chuẩn"],
              help_text: "Chọn 1 phương án phù hợp",
            },
          ],
          isPublished: false,
          canPublish: true,
          answeredIds: [],
          chosenOptions: {},
        })
      )
    })

    const helpEl = container.querySelector<HTMLInputElement>("#q-help-note-0")!
    const placeholderEl = container.querySelector<HTMLInputElement>("#q-placeholder-note-0")!
    const opt1El = container.querySelector<HTMLInputElement>('input[aria-label="Phương án 1 của câu hỏi 2"]')!
    const opt2El = container.querySelector<HTMLInputElement>('input[aria-label="Phương án 2 của câu hỏi 2"]')!
    const opt3El = container.querySelector<HTMLInputElement>('input[aria-label="Phương án 3 của câu hỏi 2"]')!

    // Clean text + VND amounts produce 0 warnings and null aria-describedby, while live regions stay mounted.
    expect(container.querySelectorAll('[data-public-pii-warning="true"]')).toHaveLength(0)
    expect(helpEl.getAttribute("aria-describedby")).toBeNull()
    expect(placeholderEl.getAttribute("aria-describedby")).toBeNull()
    expect(opt1El.getAttribute("aria-describedby")).toBeNull()
    expect(opt2El.getAttribute("aria-describedby")).toBeNull()
    expect(opt3El.getAttribute("aria-describedby")).toBeNull()
    expect(helpEl.nextElementSibling?.getAttribute("role")).toBe("status")
    expect(helpEl.nextElementSibling?.getAttribute("aria-live")).toBe("polite")
    expect(placeholderEl.nextElementSibling?.getAttribute("role")).toBe("status")
    expect(placeholderEl.nextElementSibling?.getAttribute("aria-live")).toBe("polite")

    const cases: Array<{ sample: string; expectedLabel: string }> = [
      { sample: "Liên hệ SĐT 0912345678 khi cần hỗ trợ", expectedLabel: "Số điện thoại" },
      { sample: "Đối chiếu CCCD 001203045678 của trưởng nhóm", expectedLabel: "Số CCCD / CMND" },
      { sample: "Chuyển phí ship vào STK 19034567890123", expectedLabel: "Số tài khoản ngân hàng" },
      { sample: "Gửi phản hồi qua email creator@example.vn", expectedLabel: "Địa chỉ email" },
    ]

    for (const { sample, expectedLabel } of cases) {
      // 1. help_text
      setInputValue(helpEl, sample)
      const helpWarn = container.querySelector<HTMLElement>("#q-help-pii-warning-note-0")
      expect(helpWarn).not.toBeNull()
      expect(helpWarn?.getAttribute("data-public-pii-warning")).toBe("true")
      expect(helpWarn?.parentElement?.getAttribute("role")).toBe("status")
      expect(helpWarn?.parentElement?.getAttribute("aria-live")).toBe("polite")
      expect(helpWarn?.textContent).toContain(expectedLabel)
      expect(helpWarn?.textContent).toContain("Nghị định 13/2023/NĐ-CP")
      expect(helpEl.getAttribute("aria-describedby")).toBe("q-help-pii-warning-note-0")
      expect(helpEl.getAttribute("aria-invalid")).toBeNull()

      // 2. placeholder
      setInputValue(placeholderEl, sample)
      const placeholderWarn = container.querySelector<HTMLElement>("#q-placeholder-pii-warning-note-0")
      expect(placeholderWarn).not.toBeNull()
      expect(placeholderWarn?.getAttribute("data-public-pii-warning")).toBe("true")
      expect(placeholderWarn?.parentElement?.getAttribute("role")).toBe("status")
      expect(placeholderWarn?.parentElement?.getAttribute("aria-live")).toBe("polite")
      expect(placeholderWarn?.textContent).toContain(expectedLabel)
      expect(placeholderWarn?.textContent).toContain("Nghị định 13/2023/NĐ-CP")
      expect(placeholderEl.getAttribute("aria-describedby")).toBe("q-placeholder-pii-warning-note-0")
      expect(placeholderEl.getAttribute("aria-invalid")).toBeNull()

      // 3. choice option 1 (options 2 & 3 stay clean)
      setInputValue(opt1El, sample)
      const optionsWarn = container.querySelector<HTMLElement>("#q-options-pii-warning-tier_opt-1")
      expect(optionsWarn).not.toBeNull()
      expect(optionsWarn?.getAttribute("data-public-pii-warning")).toBe("true")
      expect(optionsWarn?.parentElement?.getAttribute("role")).toBe("status")
      expect(optionsWarn?.parentElement?.getAttribute("aria-live")).toBe("polite")
      expect(optionsWarn?.textContent).toContain(expectedLabel)
      expect(optionsWarn?.textContent).toContain("Nghị định 13/2023/NĐ-CP")
      expect(opt1El.getAttribute("aria-describedby")).toBe("q-options-pii-warning-tier_opt-1")
      expect(opt1El.getAttribute("aria-invalid")).toBeNull()
      expect(opt2El.getAttribute("aria-describedby")).toBeNull()
      expect(opt3El.getAttribute("aria-describedby")).toBeNull()
    }

    // Aggregated multi-option PII: option 1 phone + option 2 bank account; option 3 stays clean.
    setInputValue(helpEl, "Gọi 0912345678 nếu cần đổi địa chỉ")
    setInputValue(placeholderEl, "Email: backer@example.vn")
    setInputValue(opt1El, "Nhận trực tiếp - 0987654321")
    setInputValue(opt2El, "Chuyển khoản STK 19034567890123")
    const aggregatedWarn = container.querySelector<HTMLElement>("#q-options-pii-warning-tier_opt-1")
    expect(aggregatedWarn?.textContent).toContain("Số điện thoại")
    expect(aggregatedWarn?.textContent).toContain("Số tài khoản ngân hàng")
    expect(opt1El.getAttribute("aria-describedby")).toBe("q-options-pii-warning-tier_opt-1")
    expect(opt2El.getAttribute("aria-describedby")).toBe("q-options-pii-warning-tier_opt-1")
    expect(opt3El.getAttribute("aria-describedby")).toBeNull()
    expect(container.querySelectorAll('[data-public-pii-warning="true"]')).toHaveLength(3)

    // Semantic tokens only (zero raw Tailwind palette classes).
    expect(container.innerHTML).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|amber|yellow|orange|red|emerald|green)-/
    )

    // Never blocks save/publish when secondary fields carry PII warnings.
    const form = container.querySelector<HTMLFormElement>("form")!
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(action).toHaveBeenCalledTimes(1)

    // Partial option clear detaches aria-describedby from option 1 while retaining option 2's warning.
    setInputValue(opt1El, "Nhận tại quầy")
    expect(opt1El.getAttribute("aria-describedby")).toBeNull()
    expect(opt2El.getAttribute("aria-describedby")).toBe("q-options-pii-warning-tier_opt-1")
    const remainingWarn = container.querySelector<HTMLElement>("#q-options-pii-warning-tier_opt-1")
    expect(remainingWarn?.textContent).not.toContain("Số điện thoại")
    expect(remainingWarn?.textContent).toContain("Số tài khoản ngân hàng")

    // Clearing all secondary fields removes all warnings and restores aria-describedby cleanly.
    setInputValue(helpEl, "Áo form rộng, nên chọn nhỏ hơn 1 cỡ")
    setInputValue(placeholderEl, "Ví dụ: Nguyễn Minh")
    setInputValue(opt2El, "Giao nhanh")
    expect(container.querySelectorAll('[data-public-pii-warning="true"]')).toHaveLength(0)
    expect(helpEl.getAttribute("aria-describedby")).toBeNull()
    expect(placeholderEl.getAttribute("aria-describedby")).toBeNull()
    expect(opt1El.getAttribute("aria-describedby")).toBeNull()
    expect(opt2El.getAttribute("aria-describedby")).toBeNull()
    expect(opt3El.getAttribute("aria-describedby")).toBeNull()
  })

  it("wraps survey state eyebrow badge and locked question/option badges inside min-w-0 flex-wrap rows (DOS/Give#1358)", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
      if (call.target === "campaign_surveys") {
        return {
          data: {
            id: "survey-1",
            campaign_id: CAMPAIGN,
            title: "Khảo sát cỡ áo",
            intro: null,
            questions: [{ id: "size", label: "Cỡ áo", type: "choice", required: true, options: ["S", "M"] }],
            published_at: "2026-11-12T00:00:00Z",
            closed_at: null,
            updated_at: "2026-11-12T00:00:00Z",
          },
        }
      }
      if (call.target === "pledge_survey_responses") {
        return {
          count: 1,
          data: [{ answers: { size: "M" } }],
        }
      }
      return undefined
    }

    const html = await renderPage()
    const doc = new DOMParser().parseFromString(html, "text/html")

    const assertWrapped = (el: Element | undefined | null) => {
      expect(el).toBeDefined()
      expect(el).not.toBeNull()
      const classes = el!.className.split(/\s+/)
      expect(classes).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(classes).not.toContain("whitespace-nowrap")
    }

    const eyebrowBadge = Array.from(doc.querySelectorAll("header span.rounded.font-semibold")).find(
      (el) => el.textContent?.trim() === "Đang mở nhận phản hồi"
    )
    assertWrapped(eyebrowBadge)

    for (const label of ["Đã có người trả lời", "Đã có người chọn"]) {
      const badge = Array.from(doc.querySelectorAll("span.rounded.font-semibold")).find(
        (el) => el.textContent?.trim() === label
      )
      assertWrapped(badge)
      expect(badge!.parentElement?.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
      )
    }
  })
})
