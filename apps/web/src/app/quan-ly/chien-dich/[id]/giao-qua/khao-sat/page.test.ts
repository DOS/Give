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
    const statusRegion = () => container.querySelector('[role="status"]')?.textContent ?? ""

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
