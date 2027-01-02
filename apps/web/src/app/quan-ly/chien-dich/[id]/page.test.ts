// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatusEvent } from "@/components/campaign/StatusHistory"
import { STATUS_LABELS, type CampaignStatus, type CampaignType } from "@/lib/campaigns"
import { formatDateTime } from "@/lib/format"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const MILESTONE_1 = "33333333-3333-4333-8333-333333333333"
const MILESTONE_2 = "44444444-4444-4444-8444-444444444444"
/** Give's contact address as the page renders it (DOS/Give#205). */
const LINK = '<a href="mailto:hi@give.vn" class="font-medium underline">hi@give.vn</a>'

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  serviceHandler: (() => undefined) as Handler,
  calls: [] as Call[],
  serviceCalls: [] as Call[],
}))

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND")
  }),
  redirect: vi.fn(),
  usePathname: () => `/quan-ly/chien-dich/${CAMPAIGN}`,
}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({
  getSession: vi.fn(async () => ({ user: { id: USER, email: null, name: null }, accessToken: "token" })),
  requireSession: vi.fn(async () => ({ user: { id: USER, email: null, name: null }, accessToken: "token" })),
}))
vi.mock("@/lib/supabase", () => ({
  MEDIA_BUCKET: "give-media",
  dbAs: () => fakeDb((call) => state.handler(call), state.calls),
  dbService: () => fakeDb((call) => state.serviceHandler(call), state.serviceCalls),
}))

const {
  default: EditCampaignPage,
  buildBoundAccountVietQrPreview,
  SAMPLE_VIETQR_AMOUNT_VND,
  SAMPLE_VIETQR_REF_CODE,
} = await import("./page")
const { preloadOrganizerCoaches } = await import("./LazyOrganizerCoaches")

beforeAll(async () => {
  await preloadOrganizerCoaches()
})

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

function campaignRow(status: CampaignStatus, type: CampaignType) {
  return {
    id: CAMPAIGN,
    organizer_id: USER,
    slug: "chien-dich-a",
    title: "Chiến dịch thử nghiệm",
    type,
    status,
    category_id: "cat-1",
    summary: "Tóm tắt chiến dịch",
    story: "Câu chuyện dài ít nhất một trăm ký tự để kiểm tra trang chỉnh sửa chiến dịch khi tài khoản nhận gặp sự cố.",
    beneficiary_name: "Người thụ hưởng",
    beneficiary_relation: "Cộng đồng",
    goal_amount: 10_000_000,
    stretch_goal_amount: null,
    min_contribution: 20_000,
    payment_window_days: 7,
    starts_at: null,
    ends_at: "2026-12-31T00:00:00.000Z",
    review_note: "Cần cập nhật lại tài khoản",
    display_options: {},
    cover: null,
    created_at: "2026-11-01T00:00:00.000Z",
    updated_at: "2026-11-01T00:00:00.000Z",
  }
}

function accountWithDisabledBinding() {
  return [
    {
      id: "acc-1",
      owner_user_id: USER,
      channel: "statement_import",
      bank_bin: "970436",
      account_number: "0011012345678",
      account_name: "NGUYEN THI DAO",
      account_kind: "standard",
      public_statement_url: null,
      verification_status: "disabled",
      verification_code: "GIVEV123",
      review_note: null,
      verified_at: "2026-11-01T00:00:00.000Z",
      created_at: "2026-11-01T00:00:00.000Z",
      updated_at: "2026-11-01T00:00:00.000Z",
      bindings: [{ id: "b-1", campaign_id: CAMPAIGN, bound_at: "2026-11-01T00:00:00.000Z", released_at: null }],
    },
  ]
}

function setupUnusableWithTransactions(status: CampaignStatus, type: CampaignType) {
  state.handler = (call) => {
    if (call.target === "rpc:managed_campaigns") return { data: campaignRow(status, type) }
    if (call.target === "categories") return { data: [] }
    if (call.target === "campaign_milestones") return { data: [] }
    if (call.target === "campaign_updates") return { data: [] }
    if (call.target === "reward_tiers") return { data: [] }
    if (call.target === "receiving_accounts") return { data: accountWithDisabledBinding() }
    if (call.target === "organizers") return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
    if (call.target === "bank_transactions") return { data: [{ id: "tx-1" }] }
    if (call.target === "account_swap_requests") return { data: [] }
    if (call.target === "campaign_status_events") return { data: [] }
    return undefined
  }
}

beforeEach(() => {
  state.calls.length = 0
  state.serviceCalls.length = 0
  state.serviceHandler = () => undefined
})

describe("EditCampaignPage unusable bound account with recorded transactions (DOS/Give#77)", () => {
  it("guides a sent-back give campaign to the finance-approved swap and hides early release", async () => {
    setupUnusableWithTransactions("changes_requested", "give")
    const html = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
    expect(html).not.toContain(">Nhả tài khoản<")
    expect(html).toContain("đề nghị đổi tài khoản bên dưới")
    expect(html).toContain(">Đổi tài khoản nhận</h3>")
    expect(html).toContain("gửi yêu cầu đổi tài khoản trong mục")
    expect(html).not.toContain("để được hỗ trợ")
  })

  it("hides early release and directs a draft give campaign to contact Give without offering a swap", async () => {
    setupUnusableWithTransactions("draft", "give")
    const html = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
    expect(html).not.toContain(">Nhả tài khoản<")
    expect(html).not.toContain("Đổi tài khoản nhận")
    expect(html).not.toContain("đề nghị đổi tài khoản bên dưới")
    expect(html).toContain(`nếu nó không dùng được nữa, hãy liên hệ đội ngũ Give qua email ${LINK}.`)
    expect(html).toContain(`hãy liên hệ đội ngũ Give qua email ${LINK} để được hỗ trợ.`)
  })

  it("guides a sent-back back campaign with transactions to the finance-approved swap and hides early release (DOS/Give#92)", async () => {
    setupUnusableWithTransactions("changes_requested", "back")
    const html = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
    expect(html).not.toContain(">Nhả tài khoản<")
    expect(html).toContain("đề nghị đổi tài khoản bên dưới")
    expect(html).toContain(">Đổi tài khoản nhận</h3>")
    expect(html).toContain("gửi yêu cầu đổi tài khoản trong mục")
    expect(html).not.toContain("để được hỗ trợ")
  })

  it("offers account swap on live, suspended, and succeeded-with-payments-due back campaigns (DOS/Give#92)", async () => {
    for (const status of ["live", "suspended"] as const) {
      setupUnusableWithTransactions(status, "back")
      const html = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
      expect(html).toContain(">Đổi tài khoản nhận</h3>")
      expect(html).not.toContain("Dự án có quà tặng chưa đổi được tài khoản")
    }

    // Succeeded back campaign with active payment_due pledges shows swap block with backer notice copy.
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("succeeded", "back") }
      if (call.target === "public_campaigns") return { data: publicTotals() }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "reward_tiers") return { data: [] }
      if (call.target === "receiving_accounts") return { data: accountWithDisabledBinding() }
      if (call.target === "organizers")
        return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
      if (call.target === "contributions") return { data: [{ id: "pledge-due" }] }
      if (call.target === "account_swap_requests") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }
    const succeededDueHtml = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
    expect(succeededDueHtml).toContain(">Đổi tài khoản nhận</h3>")
    expect(succeededDueHtml).toContain("người ủng hộ đang chờ thanh toán cam kết sẽ nhận thông báo")

    // Succeeded back campaign with NO payments due and no pending swap hides the swap block.
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("succeeded", "back") }
      if (call.target === "public_campaigns") return { data: publicTotals() }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "reward_tiers") return { data: [] }
      if (call.target === "receiving_accounts") return { data: accountWithDisabledBinding() }
      if (call.target === "organizers")
        return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
      if (call.target === "contributions") return { data: [] }
      if (call.target === "account_swap_requests") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }
    const succeededPaidHtml = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )
    expect(succeededPaidHtml).not.toContain(">Đổi tài khoản nhận</h3>")

    // Succeeded back campaign with NO payments due but a stale pending swap still lets owner withdraw it (without form).
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("succeeded", "back") }
      if (call.target === "public_campaigns") return { data: publicTotals() }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "reward_tiers") return { data: [] }
      if (call.target === "receiving_accounts") return { data: accountWithDisabledBinding() }
      if (call.target === "organizers")
        return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
      if (call.target === "contributions") return { data: [] }
      if (call.target === "account_swap_requests") {
        return {
          data: [
            {
              id: "77777777-7777-4777-8777-777777777777",
              campaign_id: CAMPAIGN,
              old_binding_id: "b-1",
              new_receiving_account_id: "acc-2",
              new_binding_id: null,
              reason: "Ngân hàng đã đóng tài khoản cũ.",
              status: "pending",
              decided_at: null,
              decision_note: null,
              public_note: null,
              created_at: "2026-11-22T01:00:00Z",
            },
          ],
        }
      }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }
    const stalePendingHtml = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
    expect(stalePendingHtml).toContain(">Rút yêu cầu<")
    expect(stalePendingHtml).not.toContain(">Gửi yêu cầu đổi tài khoản<")

    // #264 co-organizer (editor, not owner) NEVER sees ReceivingAccountSection or AccountSwapBlock on back campaigns.
    state.calls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns")
        return { data: { ...campaignRow("live", "back"), organizer_id: "99999999-9999-4999-8999-999999999999" } }
      if (call.target === "rpc:my_campaign_roles") return { data: [{ campaign_id: CAMPAIGN, role: "editor" }] }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "reward_tiers") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }
    const editorHtml = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
    expect(editorHtml).not.toContain('id="receiving-account"')
    expect(editorHtml).not.toContain("Đổi tài khoản nhận")
    expect(state.calls.map((c) => c.target)).not.toContain("receiving_accounts")
    expect(state.calls.map((c) => c.target)).not.toContain("account_swap_requests")
  })
})

// The summary is shown in the campaign story, while cards omit descriptions.
describe("EditCampaignPage summary guidance (DOS/Give#228)", () => {
  it("describes the summary's actual placement and keeps its accessible hint", async () => {
    setupUnusableWithTransactions("draft", "give")
    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
    const summary = doc.querySelector('textarea[name="summary"]')!
    const hintId = summary.getAttribute("aria-describedby")!
    const hints = doc.querySelectorAll(`[id="${hintId}"]`)

    expect(summary.getAttribute("maxlength")).toBe("200")
    expect(hints).toHaveLength(1)
    expect(hints[0].textContent).toBe("Tối đa 200 ký tự, hiện ở đầu phần Câu chuyện trên trang chiến dịch.")
  })
})

function publicTotals(overrides: Record<string, unknown> = {}) {
  return {
    id: CAMPAIGN,
    goal_amount: 10_000_000,
    paid_amount: 12_000_000,
    pledged_amount: 12_000_000,
    refunded_amount: 0,
    disbursed_amount: 0,
    other_in_amount: 0,
    unexplained_out_count: 0,
    refund_owed_amount: 0,
    supporters_count: 0,
    backers_count: 15,
    payments_stopped_at: null,
    payments_stopped_note: null,
    own_transfer_amount: 0,
    ...overrides,
  }
}

describe("EditCampaignPage stopped payments, post-live StatusNotice, and form/milestone a11y (DOS/Give#241)", () => {
  it.each([
    ["settling", "back", "bg-surface", "Dự án đã hết thời gian nhận cam kết và đang tất toán kết quả."],
    [
      "succeeded",
      "back",
      "bg-primary-soft",
      "Dự án đã gây quỹ thành công. Người ủng hộ đang thanh toán cam kết; bạn vẫn đăng cập nhật, giải trình chi và cập nhật giao quà được.",
    ],
    [
      "failed",
      "back",
      "bg-surface",
      "Dự án đã kết thúc mà chưa đạt mục tiêu. Các cam kết đã được hủy; người ủng hộ không phải thanh toán.",
    ],
    [
      "closed",
      "give",
      "bg-surface",
      "Chiến dịch đã kết thúc nhận ủng hộ. Sao kê vẫn công khai; bạn vẫn đăng cập nhật và giải trình chi được.",
    ],
  ] as const)("renders StatusNotice for post-live %s (%s) campaigns", async (status, type, toneClass, expectedText) => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow(status, type) }
      if (call.target === "public_campaigns") return { data: publicTotals() }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "reward_tiers") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      return undefined
    }

    const html = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
    expect(html).toContain(toneClass)
    expect(html).toContain(expectedText)
    expect(html).not.toContain("Give đang tạm dừng yêu cầu thanh toán")
  })

  it("surfaces a warning Callout when totals.payments_stopped_at is set (with and without payments_stopped_note)", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("succeeded", "back") }
      if (call.target === "public_campaigns") {
        return {
          data: publicTotals({
            payments_stopped_at: "2026-11-16T03:30:00.000Z",
            payments_stopped_note: "Tạm dừng để đối chiếu chứng từ xưởng sản xuất.",
          }),
        }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "reward_tiers") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      return undefined
    }

    const withNoteHtml = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
    expect(withNoteHtml).toContain("bg-warning-soft")
    expect(withNoteHtml).toContain("Give đang tạm dừng yêu cầu thanh toán của dự án này từ")
    expect(withNoteHtml).toContain("Tạm dừng để đối chiếu chứng từ xưởng sản xuất.")
    expect(withNoteHtml).toContain(LINK)
    expect(withNoteHtml).not.toContain("Người ủng hộ đang thanh toán cam kết")

    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("succeeded", "back") }
      if (call.target === "public_campaigns") {
        return {
          data: publicTotals({
            payments_stopped_at: "2026-11-16T03:30:00.000Z",
            payments_stopped_note: null,
          }),
        }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "reward_tiers") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      return undefined
    }

    const withoutNoteHtml = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
    expect(withoutNoteHtml).toContain("Give đang tạm dừng yêu cầu thanh toán của dự án này từ")
    expect(withoutNoteHtml).not.toContain("Tạm dừng để đối chiếu chứng từ")
  })

  it("marks payment_window_days required on back campaigns", async () => {
    setupUnusableWithTransactions("draft", "back")
    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
    const input = doc.querySelector('#payment_window_days[name="payment_window_days"]')
    expect(input).not.toBeNull()
    expect(input?.hasAttribute("required")).toBe(true)
    expect(input?.getAttribute("min")).toBe("1")
    expect(input?.getAttribute("max")).toBe("30")
  })

  it("guards deleteMilestone with window.confirm and includes milestone.title in each delete button's accessible name", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return { data: { ...campaignRow("draft", "give"), cover_media_id: null } }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") {
        return op(call, "delete")
          ? { data: [{ id: MILESTONE_1 }] }
          : {
              data: [
                {
                  id: MILESTONE_1,
                  campaign_id: CAMPAIGN,
                  title: "Mua vật liệu",
                  description: null,
                  target_amount: 3_000_000,
                  unlock_note: null,
                  sort_order: 0,
                },
                {
                  id: MILESTONE_2,
                  campaign_id: CAMPAIGN,
                  title: "Lắp đặt tại điểm trường",
                  description: null,
                  target_amount: 10_000_000,
                  unlock_note: null,
                  sort_order: 1,
                },
              ],
            }
      }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      return undefined
    }

    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)
    const originalConfirm = window.confirm
    const confirmMock = vi.fn<(message?: string) => boolean>()
    window.confirm = confirmMock

    try {
      const pageElement = await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      await act(async () => {
        root.render(pageElement)
      })

      const milestoneButtons = [
        ...container.querySelectorAll<HTMLButtonElement>('#milestones ol button[type="submit"]'),
      ]
      const deleteButtons = milestoneButtons.filter((button) => button.textContent?.startsWith("Xóa"))
      const saveButtons = milestoneButtons.filter((button) => button.textContent?.startsWith("Lưu mốc"))
      expect(deleteButtons).toHaveLength(2)
      expect(deleteButtons[0].textContent).toBe("Xóa mốc Mua vật liệu")
      expect(deleteButtons[0].querySelector(".sr-only")?.textContent).toBe(" mốc Mua vật liệu")
      expect(deleteButtons[1].textContent).toBe("Xóa mốc Lắp đặt tại điểm trường")
      expect(saveButtons).toHaveLength(2)
      expect(saveButtons[0].textContent).toBe("Lưu mốc: Mua vật liệu")
      expect(saveButtons[1].textContent).toBe("Lưu mốc: Lắp đặt tại điểm trường")

      // Declining confirmation prevents deleteMilestone from executing.
      state.calls.length = 0
      confirmMock.mockReturnValueOnce(false)
      await act(async () => {
        deleteButtons[0].click()
      })
      expect(confirmMock).toHaveBeenCalledWith("Xóa mốc “Mua vật liệu”?")
      expect(state.calls).toHaveLength(0)

      // Accepting confirmation submits deleteMilestone for MILESTONE_1.
      confirmMock.mockReturnValueOnce(true)
      await act(async () => {
        deleteButtons[0].click()
      })
      expect(state.calls.some((c) => c.target === "campaign_milestones" && Boolean(op(c, "delete")))).toBe(true)
    } finally {
      window.confirm = originalConfirm
      act(() => root.unmount())
      container.remove()
    }
  })
})

describe("EditCampaignPage YouTube pitch video and inline milestone editing (DOS/Give#269)", () => {
  it("renders editable #pitch-video form without remove button when no video exists, and read-only states when locked", async () => {
    setupUnusableWithTransactions("draft", "give")
    const emptyDraftDoc = new Window().document
    emptyDraftDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )

    expect(emptyDraftDoc.querySelector('nav a[href="#pitch-video"]')?.textContent).toBe("Video giới thiệu")
    const ytInput = emptyDraftDoc.querySelector('#pitch-video input#youtube_id[name="youtube_id"]')
    expect(ytInput).not.toBeNull()
    expect(ytInput?.getAttribute("aria-describedby")).toBe("youtube_id_hint")
    expect(emptyDraftDoc.querySelector("#youtube_id_hint")?.textContent).toContain("11 ký tự")
    expect(emptyDraftDoc.querySelector('#pitch-video input#youtube_alt[name="alt"]')?.getAttribute("maxlength")).toBe(
      "200"
    )
    expect(emptyDraftDoc.querySelector("#pitch-video")?.textContent).toContain("Lưu video")
    expect(emptyDraftDoc.querySelector("#pitch-video")?.textContent).not.toContain("Gỡ video")

    // Locked campaign with a saved YouTube video renders read-only summary link and hides edit/remove forms.
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("in_review", "give") }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") {
        return {
          data: [
            {
              id: MILESTONE_1,
              campaign_id: CAMPAIGN,
              title: "Mua vật liệu",
              description: " Xi măng và gạch ",
              target_amount: 3_000_000,
              unlock_note: "Đăng ảnh hóa đơn vật liệu",
              sort_order: 0,
            },
          ],
        }
      }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "campaign_media") {
        return { data: [{ id: "yt-1", youtube_id: "dQw4w9WgXcQ", alt: "Video khảo sát thực tế" }] }
      }
      return undefined
    }

    const lockedWithVideoDoc = new Window().document
    lockedWithVideoDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )
    const link = lockedWithVideoDoc.querySelector("#pitch-video a")
    expect(link?.getAttribute("href")).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
    expect(lockedWithVideoDoc.querySelector("#pitch-video")?.textContent).toContain("Mô tả: Video khảo sát thực tế")
    expect(lockedWithVideoDoc.querySelector('#pitch-video input[name="youtube_id"]')).toBeNull()
    expect(lockedWithVideoDoc.querySelector("#pitch-video")?.textContent).not.toContain("Gỡ video")
    expect(lockedWithVideoDoc.querySelector("#milestones")?.textContent).toContain(
      "Khi đạt mốc: Đăng ảnh hóa đơn vật liệu"
    )
    expect(lockedWithVideoDoc.querySelector("#milestones details")).toBeNull()

    // Failed campaign_media read degrades only #pitch-video with a danger Callout instead of crashing or lying.
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("draft", "give") }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "campaign_media") return { error: { code: "57014", message: "timeout" } }
      return undefined
    }
    const degradedDoc = new Window().document
    degradedDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )
    expect(degradedDoc.querySelector("#pitch-video")?.textContent).toContain(
      "Không tải được video giới thiệu. Hãy tải lại trang."
    )
    expect(degradedDoc.querySelector('#pitch-video input[name="youtube_id"]')).toBeNull()
  })

  it("guards removeYoutubeVideo with window.confirm and submits inline milestone edits with unlock_note", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return { data: { ...campaignRow("draft", "give"), cover_media_id: null } }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") {
        if (op(call, "update")) return { data: [{ id: MILESTONE_1 }] }
        return {
          data: [
            {
              id: MILESTONE_1,
              campaign_id: CAMPAIGN,
              title: "Mua vật liệu",
              description: "Đợt đầu",
              target_amount: 3_000_000,
              unlock_note: "Gửi biên nhận mua hàng",
              sort_order: 0,
            },
          ],
        }
      }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "campaign_media") {
        return { data: [{ id: "yt-1", youtube_id: "dQw4w9WgXcQ", alt: "Giới thiệu điểm trường" }] }
      }
      return undefined
    }

    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)
    const originalConfirm = window.confirm
    const confirmMock = vi.fn<(message?: string) => boolean>()
    window.confirm = confirmMock

    try {
      const pageElement = await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      await act(async () => {
        root.render(pageElement)
      })

      // Add-milestone form includes unlock_note field.
      const addUnlock = container.querySelector<HTMLTextAreaElement>(
        '#milestones #milestone_unlock_note[name="unlock_note"]'
      )
      expect(addUnlock).not.toBeNull()
      expect(addUnlock?.getAttribute("maxlength")).toBe("500")
      expect(addUnlock?.getAttribute("aria-describedby")).toBe("milestone_unlock_note_hint")

      // Inline <details> "Sửa mốc" renders contextualized summary and prefilled fields.
      const summary = container.querySelector("#milestones ol details summary")
      expect(summary?.textContent).toBe("Sửa mốc: Mua vật liệu")
      expect(summary?.querySelector(".sr-only")?.textContent).toBe(": Mua vật liệu")

      const editUnlock = container.querySelector<HTMLTextAreaElement>(
        `#milestones #milestone_${MILESTONE_1}_unlock_note[name="unlock_note"]`
      )
      expect(editUnlock?.value).toBe("Gửi biên nhận mua hàng")

      // Submit inline milestone edit form.
      const saveMilestoneBtn = [
        ...container.querySelectorAll<HTMLButtonElement>('#milestones ol details button[type="submit"]'),
      ][0]
      state.calls.length = 0
      await act(async () => {
        saveMilestoneBtn.click()
      })
      const updateCall = state.calls.find((c) => c.target === "campaign_milestones" && Boolean(op(c, "update")))
      expect(op(updateCall, "update")).toEqual([
        {
          title: "Mua vật liệu",
          target_amount: 3_000_000,
          description: "Đợt đầu",
          unlock_note: "Gửi biên nhận mua hàng",
        },
      ])
      expect(updateCall?.ops).toContainEqual(["eq", "id", MILESTONE_1])
      expect(updateCall?.ops).toContainEqual(["eq", "campaign_id", CAMPAIGN])

      // Guard removeYoutubeVideo with window.confirm.
      const removeBtn = [...container.querySelectorAll<HTMLButtonElement>('#pitch-video button[type="submit"]')].find(
        (b) => b.textContent === "Gỡ video"
      )!
      expect(removeBtn).toBeDefined()

      state.calls.length = 0
      state.serviceCalls.length = 0
      confirmMock.mockReturnValueOnce(false)
      await act(async () => {
        removeBtn.click()
      })
      expect(confirmMock).toHaveBeenCalledWith("Gỡ video giới thiệu khỏi chiến dịch?")
      expect(state.serviceCalls).toHaveLength(0)

      confirmMock.mockReturnValueOnce(true)
      await act(async () => {
        removeBtn.click()
      })
      expect(state.serviceCalls).toHaveLength(1)
      expect(state.serviceCalls[0].target).toBe("campaign_media")
      expect(state.serviceCalls[0].ops).toContainEqual(["eq", "campaign_id", CAMPAIGN])
      expect(state.serviceCalls[0].ops).toContainEqual(["eq", "kind", "youtube"])
    } finally {
      window.confirm = originalConfirm
      act(() => root.unmount())
      container.remove()
    }
  })
})

const UPDATE_DRAFT = "55555555-5555-4555-8555-555555555555"
const UPDATE_PUBLISHED = "66666666-6666-4666-8666-666666666666"

describe("EditCampaignPage draft and published campaign updates (DOS/Give#281)", () => {
  it("renders draft-only preparation before approval, full draft/publish controls on live campaigns, and read-only history when suspended", async () => {
    const sampleUpdates = [
      {
        id: UPDATE_DRAFT,
        campaign_id: CAMPAIGN,
        title: "Chuẩn bị trao đợt 2",
        body: "Đang chốt danh sách điểm trường xã vùng cao.",
        visibility: "public" as const,
        published_at: null,
        created_at: "2026-11-18T08:00:00.000Z",
      },
      {
        id: UPDATE_PUBLISHED,
        campaign_id: CAMPAIGN,
        title: "Đã trao đợt 1",
        body: "50 phần sách giáo khoa đã tới tay học sinh.",
        visibility: "public" as const,
        published_at: "2026-11-16T10:30:00.000Z",
        created_at: "2026-11-16T10:00:00.000Z",
      },
    ]

    // Pre-approval (in_review): #updates allows saving/editing/deleting drafts without offering premature public publish.
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("in_review", "give") }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: sampleUpdates }
      if (call.target === "receiving_accounts") return { data: [] }
      return undefined
    }

    const reviewDoc = new Window().document
    reviewDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )
    expect(reviewDoc.querySelector('nav a[href="#updates"]')?.textContent).toBe("Cập nhật")
    const reviewButtons = [...reviewDoc.querySelectorAll('#updates button[type="submit"]')].map((b) =>
      b.textContent?.trim()
    )
    expect(reviewButtons).toEqual([
      "Lưu bản nháp",
      "Xóa bản nháp: Chuẩn bị trao đợt 2",
      "Lưu bản nháp: Chuẩn bị trao đợt 2",
    ])
    expect(reviewDoc.querySelector("#updates")?.textContent).not.toContain("Đăng công khai")

    // Live campaign: offers "Lưu bản nháp" (secondary, first) and single primary "Đăng công khai",
    // distinguishes <Badge>Bản nháp</Badge> from published dates, and omits controls on published rows.
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("live", "give") }
      if (call.target === "public_campaigns") return { data: publicTotals() }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: sampleUpdates }
      if (call.target === "receiving_accounts") return { data: [] }
      return undefined
    }

    const liveDoc = new Window().document
    liveDoc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
    const createBody = liveDoc.querySelector('#updates textarea#update_body[name="body"]')
    expect(createBody?.getAttribute("aria-describedby")).toBe("update_body_hint")
    expect(liveDoc.querySelector("#update_body_hint")?.textContent).toContain("không thể sửa hay xóa")

    const primaryButtonsInUpdates = [...liveDoc.querySelectorAll('#updates button[type="submit"]')].filter((b) =>
      b.className.includes("btn-primary")
    )
    expect(primaryButtonsInUpdates).toHaveLength(1)
    expect(primaryButtonsInUpdates[0].textContent).toBe("Đăng cập nhật")

    const rows = [...liveDoc.querySelectorAll("#updates ol > li")]
    expect(rows).toHaveLength(2)
    expect(rows[0].textContent).toContain("Bản nháp")
    expect(rows[0].querySelector("details summary")?.textContent).toBe("Sửa bản nháp: Chuẩn bị trao đợt 2")
    expect(rows[0].querySelector("details summary .sr-only")?.textContent).toBe(": Chuẩn bị trao đợt 2")
    expect(rows[1].textContent).toContain("Đã đăng 16/11/2026")
    expect(rows[1].textContent).not.toContain("Bản nháp")
    expect(rows[1].querySelector("details")).toBeNull()
    expect(rows[1].querySelector("button")).toBeNull()

    // Suspended campaign: hides #updates when empty, shows read-only list when updates exist.
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("suspended", "give") }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      return undefined
    }
    const suspendedEmptyDoc = new Window().document
    suspendedEmptyDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )
    expect(suspendedEmptyDoc.querySelector("#updates")).toBeNull()

    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("suspended", "give") }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: sampleUpdates }
      if (call.target === "receiving_accounts") return { data: [] }
      return undefined
    }
    const suspendedWithUpdatesDoc = new Window().document
    suspendedWithUpdatesDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )
    expect(suspendedWithUpdatesDoc.querySelector("#updates")).not.toBeNull()
    expect(suspendedWithUpdatesDoc.querySelectorAll('#updates button[type="submit"]')).toHaveLength(0)
    expect(suspendedWithUpdatesDoc.querySelector("#updates details")).toBeNull()
  })

  it("saves drafts without confirm, edits drafts inline, and guards publishDraftUpdate and deleteDraftUpdate with window.confirm", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("live", "give") }
      if (call.target === "public_campaigns") return { data: publicTotals() }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") {
        if (op(call, "insert")) return { data: [{ id: UPDATE_DRAFT }] }
        if (op(call, "update")) return { data: [{ id: UPDATE_DRAFT }] }
        if (op(call, "delete")) return { data: [{ id: UPDATE_DRAFT }] }
        return {
          data: [
            {
              id: UPDATE_DRAFT,
              campaign_id: CAMPAIGN,
              title: "Chuẩn bị trao đợt 2",
              body: "Đang chốt danh sách điểm trường.",
              visibility: "public",
              published_at: null,
              created_at: "2026-11-18T08:00:00.000Z",
            },
          ],
        }
      }
      if (call.target === "receiving_accounts") return { data: [] }
      return undefined
    }

    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)
    const originalConfirm = window.confirm
    const confirmMock = vi.fn<(message?: string) => boolean>()
    window.confirm = confirmMock

    try {
      const pageElement = await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      await act(async () => {
        root.render(pageElement)
      })

      const newTitle = container.querySelector<HTMLInputElement>('#updates #update_title[name="title"]')!
      const newBody = container.querySelector<HTMLTextAreaElement>('#updates #update_body[name="body"]')!
      newTitle.value = "Cập nhật mới"
      newBody.value = "Nội dung bản nháp mới."

      const createSaveDraftBtn = [
        ...container.querySelectorAll<HTMLButtonElement>('#updates > div > form button[type="submit"]'),
      ].find((b) => b.textContent === "Lưu bản nháp")!
      const createPublishBtn = [
        ...container.querySelectorAll<HTMLButtonElement>('#updates > div > form button[type="submit"]'),
      ].find((b) => b.textContent === "Đăng cập nhật")!
      expect(createSaveDraftBtn).toBeDefined()
      expect(createPublishBtn).toBeDefined()

      // Saving a draft does not prompt window.confirm and inserts published_at: null.
      state.calls.length = 0
      await act(async () => {
        createSaveDraftBtn.click()
      })
      expect(confirmMock).not.toHaveBeenCalled()
      const insertDraftCall = state.calls.find((c) => c.target === "campaign_updates" && Boolean(op(c, "insert")))
      expect(op(insertDraftCall, "insert")).toEqual([
        expect.objectContaining({
          campaign_id: CAMPAIGN,
          title: "Cập nhật mới",
          body: "Nội dung bản nháp mới.",
          published_at: null,
        }),
      ])

      // Immediate publish from the create form inserts a non-null published_at timestamp.
      newTitle.value = "Cập nhật công khai"
      newBody.value = "Nội dung đăng công khai ngay."
      state.calls.length = 0
      await act(async () => {
        createPublishBtn.click()
      })
      const insertPublishCall = state.calls.find((c) => c.target === "campaign_updates" && Boolean(op(c, "insert")))
      expect(op(insertPublishCall, "insert")).toEqual([
        expect.objectContaining({
          campaign_id: CAMPAIGN,
          title: "Cập nhật công khai",
          body: "Nội dung đăng công khai ngay.",
          published_at: expect.any(String),
        }),
      ])

      // Inline <details> "Sửa bản nháp" edits title and body without confirm and filters published_at IS NULL.
      const editTitle = container.querySelector<HTMLInputElement>(
        `#updates #update_${UPDATE_DRAFT}_title[name="title"]`
      )!
      const editBody = container.querySelector<HTMLTextAreaElement>(
        `#updates #update_${UPDATE_DRAFT}_body[name="body"]`
      )!
      expect(editTitle.value).toBe("Chuẩn bị trao đợt 2")
      expect(editBody.value).toBe("Đang chốt danh sách điểm trường.")
      editTitle.value = "Chuẩn bị trao đợt 2 (đã chốt)"

      const inlineSaveBtn = container.querySelector<HTMLButtonElement>('#updates ol details button[type="submit"]')!
      expect(inlineSaveBtn.textContent).toBe("Lưu bản nháp: Chuẩn bị trao đợt 2")
      state.calls.length = 0
      await act(async () => {
        inlineSaveBtn.click()
      })
      expect(confirmMock).not.toHaveBeenCalled()
      const editUpdateCall = state.calls.find((c) => c.target === "campaign_updates" && Boolean(op(c, "update")))
      expect(op(editUpdateCall, "update")).toEqual([
        {
          title: "Chuẩn bị trao đợt 2 (đã chốt)",
          body: "Đang chốt danh sách điểm trường.",
          visibility: "public",
        },
      ])
      expect(editUpdateCall?.ops).toContainEqual(["eq", "id", UPDATE_DRAFT])
      expect(editUpdateCall?.ops).toContainEqual(["eq", "campaign_id", CAMPAIGN])
      expect(editUpdateCall?.ops).toContainEqual(["is", "published_at", null])

      // Publishing a draft row prompts window.confirm reminding that published updates cannot be edited or deleted.
      const rowButtons = [...container.querySelectorAll<HTMLButtonElement>('#updates ol button[type="submit"]')]
      const publishDraftBtn = rowButtons.find((b) => b.textContent === "Đăng công khai: Chuẩn bị trao đợt 2")!
      const deleteDraftBtn = rowButtons.find((b) => b.textContent === "Xóa bản nháp: Chuẩn bị trao đợt 2")!
      expect(publishDraftBtn).toBeDefined()
      expect(deleteDraftBtn).toBeDefined()

      state.calls.length = 0
      confirmMock.mockReturnValueOnce(false)
      await act(async () => {
        publishDraftBtn.click()
      })
      expect(confirmMock).toHaveBeenCalledWith(
        "Đăng công khai bản nháp “Chuẩn bị trao đợt 2”? Cập nhật đã đăng sẽ hiện công khai và không thể sửa hay xóa."
      )
      expect(state.calls).toHaveLength(0)

      confirmMock.mockReturnValueOnce(true)
      await act(async () => {
        publishDraftBtn.click()
      })
      const publishCall = state.calls.find((c) => c.target === "campaign_updates" && Boolean(op(c, "update")))
      expect(op(publishCall, "update")?.[0]).toEqual({ published_at: expect.any(String) })
      expect(publishCall?.ops).toContainEqual(["eq", "id", UPDATE_DRAFT])
      expect(publishCall?.ops).toContainEqual(["eq", "campaign_id", CAMPAIGN])
      expect(publishCall?.ops).toContainEqual(["is", "published_at", null])

      // Deleting a draft row prompts window.confirm before executing deleteDraftUpdate.
      confirmMock.mockClear()
      state.calls.length = 0
      confirmMock.mockReturnValueOnce(false)
      await act(async () => {
        deleteDraftBtn.click()
      })
      expect(confirmMock).toHaveBeenCalledWith("Xóa bản nháp “Chuẩn bị trao đợt 2”?")
      expect(state.calls).toHaveLength(0)

      confirmMock.mockReturnValueOnce(true)
      await act(async () => {
        deleteDraftBtn.click()
      })
      const deleteCall = state.calls.find((c) => c.target === "campaign_updates" && Boolean(op(c, "delete")))
      expect(deleteCall).toBeDefined()
      expect(deleteCall?.ops).toContainEqual(["eq", "id", UPDATE_DRAFT])
      expect(deleteCall?.ops).toContainEqual(["eq", "campaign_id", CAMPAIGN])
      expect(deleteCall?.ops).toContainEqual(["is", "published_at", null])
    } finally {
      window.confirm = originalConfirm
      act(() => root.unmount())
      container.remove()
    }
  })
})

describe("EditCampaignPage campaign status and review history in #status (DOS/Give#287)", () => {
  it("renders <StatusHistory> in #status without actor_id, replacing the empty placeholder on locked statuses and sitting cleanly above #status controls when actionable", async () => {
    const liveEvents: CampaignStatusEvent[] = [
      {
        id: 42,
        campaign_id: CAMPAIGN,
        from_status: "in_review",
        to_status: "live",
        reason: null,
        created_at: "2026-11-18T09:00:00.000Z",
      },
      {
        id: 41,
        campaign_id: CAMPAIGN,
        from_status: "draft",
        to_status: "in_review",
        reason: "Đã đính kèm xác nhận của địa phương.",
        created_at: "2026-11-17T14:30:00.000Z",
      },
    ]

    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("live", "give") }
      if (call.target === "public_campaigns") return { data: publicTotals() }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "campaign_status_events") return { data: liveEvents }
      return undefined
    }

    const liveDoc = new Window().document
    liveDoc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))

    const historyCalls = state.calls.filter((c) => c.target === "campaign_status_events")
    expect(historyCalls).toHaveLength(1)
    const selectCols = String(op(historyCalls[0], "select")?.[0] ?? "")
    expect(selectCols).toBe("id, campaign_id, from_status, to_status, reason, created_at")
    expect(selectCols).not.toContain("actor_id")
    expect(op(historyCalls[0], "in")).toEqual(["campaign_id", [CAMPAIGN]])
    expect(op(historyCalls[0], "order")).toEqual(["id", { ascending: false }])

    const liveStatus = liveDoc.querySelector("#status")!
    const liveDetails = liveStatus.querySelector("details")!
    expect(liveDetails).toBeTruthy()
    expect(liveDetails.querySelector("summary")?.textContent).toContain("Lịch sử trạng thái (2): Chiến dịch thử nghiệm")
    expect(liveDetails.querySelector("summary .sr-only")?.textContent).toBe(": Chiến dịch thử nghiệm")
    const liveItems = [...liveDetails.querySelectorAll("ol > li")]
    expect(liveItems).toHaveLength(2)
    expect(liveItems[0]?.textContent).toContain(`${STATUS_LABELS.in_review} → ${STATUS_LABELS.live}`)
    expect(liveItems[0]?.textContent).toContain(formatDateTime("2026-11-18T09:00:00.000Z"))
    expect(liveItems[1]?.textContent).toContain(`${STATUS_LABELS.draft} → ${STATUS_LABELS.in_review}`)
    expect(liveItems[1]?.querySelector("p")?.textContent).toBe("Đã đính kèm xác nhận của địa phương.")
    expect(liveStatus.textContent).not.toContain("Không có thao tác nào ở trạng thái này.")

    // Editable sent-back campaign shows <StatusHistory> alongside "Gửi duyệt" and "Hủy chiến dịch" controls.
    const reviewEvents: CampaignStatusEvent[] = [
      {
        id: 52,
        campaign_id: CAMPAIGN,
        from_status: "in_review",
        to_status: "changes_requested",
        reason: "Bổ sung dự toán vật tư.\nLàm rõ tiến độ bàn giao.",
        created_at: "2026-11-18T11:15:00.000Z",
      },
      {
        id: 51,
        campaign_id: CAMPAIGN,
        from_status: "draft",
        to_status: "in_review",
        reason: null,
        created_at: "2026-11-17T08:00:00.000Z",
      },
    ]

    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("changes_requested", "give") }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "campaign_status_events") return { data: reviewEvents }
      return undefined
    }

    const sentBackDoc = new Window().document
    sentBackDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )
    const sentBackStatus = sentBackDoc.querySelector("#status")!
    const sentBackDetails = sentBackStatus.querySelector("details")!
    expect(sentBackDetails).toBeTruthy()
    const sentBackReason = sentBackDetails.querySelector("ol > li p")!
    expect(sentBackReason.className).toContain("whitespace-pre-line")
    expect(sentBackReason.className).toContain("max-w-[68ch]")
    expect(sentBackReason.textContent).toBe("Bổ sung dự toán vật tư.\nLàm rõ tiến độ bàn giao.")

    const sentBackForms = [...sentBackStatus.querySelectorAll("form")]
    expect(sentBackForms).toHaveLength(2)
    expect(sentBackForms[0]?.className).toContain("border-t")
    expect(sentBackForms[1]?.className).toContain("border-t")
    expect([...sentBackStatus.querySelectorAll('button[type="submit"]')].map((b) => b.textContent?.trim())).toEqual([
      "Gửi duyệt",
      "Hủy chiến dịch",
    ])
    expect(sentBackStatus.textContent).not.toContain("Không có thao tác nào ở trạng thái này.")

    // In-review campaign with history shows <StatusHistory> above "Hủy chiến dịch" with a divider.
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("in_review", "give") }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [reviewEvents[1]!] }
      return undefined
    }

    const inReviewDoc = new Window().document
    inReviewDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )
    const inReviewStatus = inReviewDoc.querySelector("#status")!
    expect(inReviewStatus.querySelector("details summary")?.textContent).toContain("Lịch sử trạng thái (1)")
    const cancelForm = inReviewStatus.querySelector("form")!
    expect(cancelForm.className).toContain("border-t")
    expect(cancelForm.textContent).toContain("Hủy chiến dịch")
  })

  it("degrades gracefully when campaign_status_events errors without blocking the page or #status controls", async () => {
    // Locked status falls back to the empty-actions copy when campaign_status_events fails.
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("live", "give") }
      if (call.target === "public_campaigns") return { data: publicTotals() }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "campaign_status_events") {
        return { error: { code: "57014", message: "statement timeout" } }
      }
      return undefined
    }

    const degradedLiveDoc = new Window().document
    degradedLiveDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )
    const degradedLiveStatus = degradedLiveDoc.querySelector("#status")!
    expect(degradedLiveStatus.querySelector("details")).toBeNull()
    expect(degradedLiveStatus.textContent).toContain("Không có thao tác nào ở trạng thái này.")

    // Editable status keeps "Gửi duyệt" and "Hủy chiến dịch" intact without an orphan top border on the first form.
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("changes_requested", "give") }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "campaign_status_events") {
        return { error: { code: "57014", message: "statement timeout" } }
      }
      return undefined
    }

    const degradedEditableDoc = new Window().document
    degradedEditableDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )
    const degradedEditableStatus = degradedEditableDoc.querySelector("#status")!
    expect(degradedEditableStatus.querySelector("details")).toBeNull()
    const forms = [...degradedEditableStatus.querySelectorAll("form")]
    expect(forms).toHaveLength(2)
    expect(forms[0]?.className).not.toContain("border-t")
    expect(forms[1]?.className).toContain("border-t")
    expect(
      [...degradedEditableStatus.querySelectorAll('button[type="submit"]')].map((b) => b.textContent?.trim())
    ).toEqual(["Gửi duyệt", "Hủy chiến dịch"])
  })
})

describe("EditCampaignPage monthly giving section (DOS/Give#276)", () => {
  function setupMonthly(
    status: CampaignStatus,
    type: CampaignType,
    row: Record<string, unknown> = {},
    organizerId: string = USER
  ) {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: {
            ...campaignRow(status, type),
            ends_at: "2099-12-31T00:00:00.000Z",
            organizer_id: organizerId,
            ...row,
          },
        }
      }
      if (call.target === "public_campaigns") return { data: publicTotals() }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "reward_tiers") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }
  }

  async function renderDoc() {
    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
    return doc
  }

  const supporterCalls = () => state.serviceCalls.filter((c) => c.target === "rpc:campaign_plan_supporters")

  it("lists the monthly supporters from the service-role RPC, for the organizer proven by their own token", async () => {
    setupMonthly("live", "give", { allow_monthly: true })
    state.serviceHandler = (call) =>
      call.target === "rpc:campaign_plan_supporters"
        ? {
            data: [
              { display_name: "Chị Lan", is_anonymous: false, since: "2026-11-02T03:00:00.000Z" },
              { display_name: null, is_anonymous: true, since: "2026-11-05T03:00:00.000Z" },
            ],
          }
        : undefined
    const doc = await renderDoc()

    expect(state.calls[0].target).toBe("rpc:managed_campaigns")
    expect(supporterCalls()).toHaveLength(1)
    expect(op(supporterCalls()[0], "args")).toEqual([{ p_campaign_id: CAMPAIGN, p_actor: USER }])

    const section = doc.querySelector("#monthly")!
    expect(section).toBeTruthy()
    expect(doc.querySelector('nav a[href="#monthly"]')?.textContent).toBe("Ủng hộ hằng tháng")
    expect(section.textContent).toContain("Đang bật")
    expect(section.textContent).toContain("Đang có 2 người ủng hộ hằng tháng.")
    expect([...section.querySelectorAll("li")].map((li) => li.querySelector("span")?.textContent)).toEqual([
      "Chị Lan",
      "Ẩn danh",
    ])
    expect(section.querySelector('input[name="enabled"]')?.getAttribute("value")).toBe("false")
    expect(section.querySelector('button[type="submit"]')?.textContent).toBe("Tắt ủng hộ hằng tháng")
  })

  it("offers to turn it on without reading supporters while off", async () => {
    setupMonthly("draft", "give", { allow_monthly: false })
    const doc = await renderDoc()
    expect(supporterCalls()).toHaveLength(0)
    const section = doc.querySelector("#monthly")!
    expect(section.textContent).toContain("Đang tắt")
    expect(section.querySelector('input[name="enabled"]')?.getAttribute("value")).toBe("true")
    const button = section.querySelector('button[type="submit"]')!
    expect(button.textContent).toBe("Bật ủng hộ hằng tháng")
    expect(button.hasAttribute("disabled")).toBe(false)
  })

  it("disables turning on with the reason when the campaign has no end date", async () => {
    setupMonthly("draft", "give", { ends_at: null })
    const doc = await renderDoc()
    const section = doc.querySelector("#monthly")!
    expect(section.querySelector('button[type="submit"]')?.hasAttribute("disabled")).toBe(true)
    expect(section.textContent).toContain("Ủng hộ hằng tháng chỉ bật được cho chiến dịch có ngày kết thúc.")
  })

  it("degrades only the section when the supporters cannot be read", async () => {
    setupMonthly("live", "give", { allow_monthly: true })
    state.serviceHandler = () => ({ error: { code: "57014", message: "statement timeout" } })
    const doc = await renderDoc()
    const section = doc.querySelector("#monthly")!
    expect(section.textContent).toContain("Không tải được danh sách người ủng hộ hằng tháng. Hãy tải lại trang.")
    expect(section.querySelector('button[type="submit"]')?.textContent).toBe("Tắt ủng hộ hằng tháng")
    expect(doc.querySelector("#status")).toBeTruthy()
  })

  it.each([
    ["closed", "give"],
    ["cancelled", "give"],
    ["live", "back"],
  ] as const)("has no monthly section for a %s %s campaign", async (status, type) => {
    setupMonthly(status, type, { allow_monthly: type === "give" })
    const doc = await renderDoc()
    expect(doc.querySelector("#monthly")).toBeNull()
    expect(doc.querySelector('nav a[href="#monthly"]')).toBeNull()
    expect(supporterCalls()).toHaveLength(0)
  })

  it("never reads supporters with the service role for someone else's campaign", async () => {
    setupMonthly("live", "give", { allow_monthly: true }, "99999999-9999-4999-8999-999999999999")
    await expect(EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })).rejects.toThrow("NEXT_NOT_FOUND")
    expect(state.serviceCalls).toHaveLength(0)
  })
})

describe("EditCampaignPage Thống kê tab (DOS/Give#252)", () => {
  const analyticsData = {
    campaign_id: CAMPAIGN,
    campaign_type: "give" as const,
    days: 30,
    start_date: "2026-10-24",
    end_date: "2026-11-22",
    totals: {
      views: 310,
      share_clicks: 24,
      contributions_count: 12,
      contributions_amount: 6_200_000,
      conversion_rate: 0.03871,
    },
    daily: [
      {
        date: "2026-11-22",
        views: 310,
        share_clicks: 24,
        contributions_count: 12,
        contributions_amount: 6_200_000,
      },
    ],
    referrers: [
      { bucket: "zalo", views: 200 },
      { bucket: "direct", views: 110 },
    ],
  }

  it("shows Quản lý and Thống kê tabs and queries get_campaign_analytics with dbAs when tab=analytics", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("live", "give") }
      if (call.target === "rpc:get_campaign_analytics") return { data: analyticsData }
      return undefined
    }

    const html = renderToStaticMarkup(
      await EditCampaignPage({
        params: Promise.resolve({ id: CAMPAIGN }),
        searchParams: Promise.resolve({ tab: "analytics", days: "7" }),
      })
    )
    const doc = new Window().document
    doc.body.innerHTML = html

    const tabLinks = [...doc.querySelectorAll('nav[aria-label="Mục chiến dịch"] a')]
    expect(tabLinks.map((a) => a.textContent)).toEqual(["Quản lý", "Thống kê", "Đội ngũ"])
    expect(tabLinks[1].getAttribute("aria-current")).toBe("page")

    const rpcCall = state.calls.find((c) => c.target === "rpc:get_campaign_analytics")
    expect(rpcCall?.ops).toEqual([["args", { p_campaign_id: CAMPAIGN, p_days: 7 }]])
    expect(state.serviceCalls).toHaveLength(0)

    expect(doc.querySelector('[data-metric="views"]')?.textContent).toBe("310")
    expect(doc.querySelector('[data-metric="share_clicks"]')?.textContent).toBe("24")
    expect(html).toContain("Zalo")
  })

  it("blocks another user from reading the analytics tab and never calls get_campaign_analytics", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return { data: { ...campaignRow("live", "give"), organizer_id: "99999999-9999-4999-8999-999999999999" } }
      }
      return undefined
    }

    await expect(
      EditCampaignPage({
        params: Promise.resolve({ id: CAMPAIGN }),
        searchParams: Promise.resolve({ tab: "analytics" }),
      })
    ).rejects.toThrow("NEXT_NOT_FOUND")

    expect(state.calls.some((c) => c.target === "rpc:get_campaign_analytics")).toBe(false)
  })

  it("degrades with an error Callout when get_campaign_analytics fails transiently", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("live", "give") }
      if (call.target === "rpc:get_campaign_analytics") return { error: { code: "57014", message: "timeout" } }
      return undefined
    }

    const html = renderToStaticMarkup(
      await EditCampaignPage({
        params: Promise.resolve({ id: CAMPAIGN }),
        searchParams: Promise.resolve({ tab: "analytics" }),
      })
    )
    expect(html).toContain("Không tải được số liệu thống kê")
  })

  it("returns notFound when get_campaign_analytics raises GIVE_CAMPAIGN_NOT_FOUND", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("live", "give") }
      if (call.target === "rpc:get_campaign_analytics") {
        return { error: { code: "P0002", message: "GIVE_CAMPAIGN_NOT_FOUND" } }
      }
      return undefined
    }

    await expect(
      EditCampaignPage({
        params: Promise.resolve({ id: CAMPAIGN }),
        searchParams: Promise.resolve({ tab: "analytics" }),
      })
    ).rejects.toThrow("NEXT_NOT_FOUND")
  })

  it("redirects unauthenticated visitors before any DB query and preserves analytics returnPath", async () => {
    const { requireSession } = await import("@/lib/auth/session")
    const requireSessionMock = vi.mocked(requireSession)
    requireSessionMock.mockRejectedValueOnce(new Error("NEXT_REDIRECT"))

    await expect(
      EditCampaignPage({
        params: Promise.resolve({ id: CAMPAIGN }),
        searchParams: Promise.resolve({ tab: "analytics", days: "7" }),
      })
    ).rejects.toThrow("NEXT_REDIRECT")

    expect(requireSessionMock).toHaveBeenCalledWith(`/quan-ly/chien-dich/${CAMPAIGN}?tab=analytics&days=7`)
    expect(state.calls).toHaveLength(0)
  })

  it("renders goal-pacing forecast with honest VND math, opt-in ambassador impact, and CSV link without dbService (DOS/Give#409)", async () => {
    const futureEnd = new Date(Date.now() + 20 * 86_400_000).toISOString()
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: {
            ...campaignRow("live", "give"),
            goal_amount: 100_000_000,
            starts_at: "2026-01-01T00:00:00Z",
            ends_at: futureEnd,
          },
        }
      }
      if (call.target === "rpc:get_campaign_analytics") return { data: analyticsData }
      if (call.target === "public_campaigns") {
        return {
          data: {
            id: CAMPAIGN,
            type: "give",
            asset: "VND",
            goal_amount: 100_000_000,
            pledged_amount: 0,
            paid_amount: 50_000_000,
            disbursable_amount: 50_000_000,
            disbursed_amount: 0,
            refunded_amount: 0,
            unexplained_out_amount: 0,
            unexplained_out_count: 0,
            supporters_count: 12,
            other_in_amount: 10_000_000, // Honest raised = 40M, remaining = 60M
            refund_owed_amount: 0,
            backers_count: 0,
            payments_stopped_at: null,
            payments_stopped_note: null,
            own_transfer_amount: 0,
          },
        }
      }
      if (call.target === "rpc:campaign_ambassador_leaderboard") {
        return {
          data: [{ ref_code: "ab12cd34", display_name: "Lê Lan", matched_count: 5, matched_total_vnd: 10_000_000 }],
        }
      }
      return undefined
    }

    const html = renderToStaticMarkup(
      await EditCampaignPage({
        params: Promise.resolve({ id: CAMPAIGN }),
        searchParams: Promise.resolve({ tab: "analytics", days: "30" }),
      })
    )
    const doc = new Window().document
    doc.body.innerHTML = html

    expect(state.serviceCalls).toHaveLength(0)
    expect(doc.querySelector('[data-section="goal-pacing"]')?.textContent).toContain("60.000.000")
    expect(doc.querySelector('[data-section="ambassador-impact"]')?.textContent).toContain("Lê Lan")
    expect(doc.querySelector('[data-section="ambassador-impact"]')?.textContent).toContain("25% tổng gây quỹ")
    expect(doc.querySelector(`a[href="/quan-ly/chien-dich/${CAMPAIGN}/phan-tich/export?days=30"]`)).not.toBeNull()
  })

  it("degrades fail-open when ambassador leaderboard fails on tab=analytics (DOS/Give#409)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("live", "give") }
      if (call.target === "rpc:get_campaign_analytics") return { data: analyticsData }
      if (call.target === "rpc:campaign_ambassador_leaderboard") {
        return { error: { code: "57014", message: "timeout" } }
      }
      return undefined
    }

    const html = renderToStaticMarkup(
      await EditCampaignPage({
        params: Promise.resolve({ id: CAMPAIGN }),
        searchParams: Promise.resolve({ tab: "analytics" }),
      })
    )
    expect(html).toContain("310")
    expect(html).toContain("Tạm thời không tải được số liệu đại sứ lan tỏa")
    expect(state.serviceCalls).toHaveLength(0)
    errorSpy.mockRestore()
  })
})

describe("EditCampaignPage co-organizer Team tab and editor workspace guards (DOS/Give#253)", () => {
  const OWNER = "99999999-9999-4999-8999-999999999999"
  const EDITOR_MEMBER = "88888888-8888-4888-8888-888888888888"

  it("renders owner Team tab (?tab=team) with members, invites, money notice, and zero dbService calls", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("live", "give") }
      if (call.target === "rpc:list_campaign_members") {
        return {
          data: [
            {
              user_id: EDITOR_MEMBER,
              role: "editor",
              display_name: "Minh Anh",
              avatar_url: null,
              invited_by: USER,
              accepted_at: "2026-11-20T09:00:00Z",
              created_at: "2026-11-20T09:00:00Z",
            },
          ],
        }
      }
      if (call.target === "rpc:list_campaign_member_invites") {
        return {
          data: [
            {
              invite_id: "77777777-7777-4777-8777-777777777777",
              campaign_id: CAMPAIGN,
              role: "editor",
              note: "Gửi cho Nam",
              expires_at: "2026-12-01T00:00:00Z",
              accepted_at: null,
              accepted_by: null,
              accepted_by_display_name: null,
              revoked_at: null,
              created_at: "2026-11-21T09:00:00Z",
              status: "pending",
            },
          ],
        }
      }
      return undefined
    }

    const html = renderToStaticMarkup(
      await EditCampaignPage({
        params: Promise.resolve({ id: CAMPAIGN }),
        searchParams: Promise.resolve({ tab: "team" }),
      })
    )
    const doc = new Window().document
    doc.body.innerHTML = html

    const tabLinks = [...doc.querySelectorAll('nav[aria-label="Mục chiến dịch"] a')]
    expect(tabLinks.map((a) => a.textContent)).toEqual(["Quản lý", "Thống kê", "Đội ngũ"])
    expect(tabLinks[2].getAttribute("aria-current")).toBe("page")

    expect(html).toContain("Tiền và quyền quyết định luôn thuộc về bạn")
    expect(html).toContain("Minh Anh")
    expect(html).toContain("Gỡ khỏi đội ngũ")
    expect(html).toContain("Tạo liên kết mời")
    expect(html).toContain("Gửi cho Nam")
    expect(html).toContain("Thu hồi")
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("hides invite creation on cancelled/suspended campaigns in Team tab", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("cancelled", "give") }
      if (call.target === "rpc:list_campaign_members") return { data: [] }
      if (call.target === "rpc:list_campaign_member_invites") return { data: [] }
      return undefined
    }

    const html = renderToStaticMarkup(
      await EditCampaignPage({
        params: Promise.resolve({ id: CAMPAIGN }),
        searchParams: Promise.resolve({ tab: "team" }),
      })
    )
    expect(html).toContain("Không thể tạo lời mời mới khi chiến dịch đã hủy hoặc đang tạm dừng.")
    expect(html).not.toContain("Tạo liên kết mời")
  })

  it("lets an accepted editor view content/media/milestones/tiers/updates while strictly hiding money, accounts, monthly, fulfillment, team, analytics, and lifecycle controls", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return { data: { ...campaignRow("draft", "back"), organizer_id: OWNER } }
      }
      if (call.target === "rpc:my_campaign_roles") {
        return { data: [{ campaign_id: CAMPAIGN, role: "editor" }] }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "reward_tiers") return { data: [] }
      if (call.target === "campaign_media") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const html = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))

    // Allowed editor surfaces
    expect(html).toContain("Đồng tổ chức")
    expect(html).toContain("Quyền đồng tổ chức (biên tập viên)")
    expect(html).toContain('id="content"')
    expect(html).toContain("Lưu nội dung")
    expect(html).toContain('id="cover-image"')
    expect(html).toContain('id="pitch-video"')
    expect(html).toContain('id="milestones"')
    expect(html).toContain('id="reward-tiers"')
    expect(html).toContain('id="updates"')
    expect(html).toContain("Chỉ người tổ chức chính mới có thể gửi duyệt, hủy chiến dịch hoặc xóa bản nháp.")

    // Strictly hidden owner-only surfaces
    expect(html).not.toContain('aria-label="Mục chiến dịch"')
    expect(html).not.toContain(">Thống kê<")
    expect(html).not.toContain(">Đội ngũ<")
    expect(html).not.toContain('id="receiving-account"')
    expect(html).not.toContain('id="money"')
    expect(html).not.toContain('id="fulfillment"')
    expect(html).not.toContain('id="monthly"')
    expect(html).not.toContain(">Gửi duyệt<")
    expect(html).not.toContain(">Hủy chiến dịch<")
    expect(html).not.toContain(">Xóa bản nháp<")

    // Never queries owner-only money/account tables or service-role RPCs
    expect(state.calls.some((c) => c.target === "receiving_accounts")).toBe(false)
    expect(state.calls.some((c) => c.target === "account_swap_requests")).toBe(false)
    expect(state.serviceCalls).toHaveLength(0)
  })

  it.each(["analytics", "team"] as const)(
    "blocks an accepted editor from owner-only tab '%s' with notFound",
    async (tab) => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") {
          return { data: { ...campaignRow("live", "give"), organizer_id: OWNER } }
        }
        if (call.target === "rpc:my_campaign_roles") {
          return { data: [{ campaign_id: CAMPAIGN, role: "editor" }] }
        }
        return undefined
      }

      await expect(
        EditCampaignPage({
          params: Promise.resolve({ id: CAMPAIGN }),
          searchParams: Promise.resolve({ tab }),
        })
      ).rejects.toThrow("NEXT_NOT_FOUND")
      expect(state.calls.some((c) => c.target === "rpc:get_campaign_analytics")).toBe(false)
      expect(state.calls.some((c) => c.target === "rpc:list_campaign_members")).toBe(false)
      expect(state.calls.some((c) => c.target === "rpc:list_campaign_member_invites")).toBe(false)
    }
  )

  it("blocks a staff user who is neither owner nor accepted editor with notFound", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return { data: { ...campaignRow("live", "give"), organizer_id: OWNER } }
      }
      if (call.target === "rpc:my_campaign_roles") {
        return { data: [] }
      }
      return undefined
    }

    await expect(EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })).rejects.toThrow("NEXT_NOT_FOUND")
  })
})

describe("EditCampaignPage pre-submission readiness checklist & live Markdown preview (DOS/Give#360)", () => {
  const verifiedAccount = [
    {
      id: "acc-verified",
      owner_user_id: USER,
      channel: "statement_import",
      bank_bin: "970436",
      account_number: "0011012345678",
      account_name: "NGUYEN THI DAO",
      account_kind: "standard",
      public_statement_url: null,
      verification_status: "verified",
      verification_code: "GIVEV123",
      review_note: null,
      verified_at: "2026-11-01T00:00:00.000Z",
      created_at: "2026-11-01T00:00:00.000Z",
      updated_at: "2026-11-01T00:00:00.000Z",
      bindings: [{ id: "b-ok", campaign_id: CAMPAIGN, bound_at: "2026-11-01T00:00:00.000Z", released_at: null }],
    },
  ]

  it("renders the readiness checklist with valid jump links on an incomplete draft and hides it on live/in_review", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: {
            ...campaignRow("draft", "give"),
            category_id: null,
            summary: "",
            story: "Quá ngắn",
            beneficiary_name: "",
            ends_at: null,
            cover: null,
          },
        }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "organizers")
        return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))

    const card = doc.querySelector("#readiness")
    expect(card).not.toBeNull()
    expect(card?.textContent).toContain("Kiểm tra trước khi gửi duyệt")
    expect(card?.textContent).toContain("Còn 6 mục bắt buộc")

    const stageHrefs = [...card!.querySelectorAll("[data-readiness-stages] a[href^='#']")].map((a) =>
      a.getAttribute("href")
    )
    expect(stageHrefs).toEqual(["#receiving-account", "#receiving-account", "#category_id", "#status"])

    const jumpHrefs = [...card!.querySelectorAll("[data-readiness-items] a[href^='#']")].map((a) =>
      a.getAttribute("href")
    )
    expect(jumpHrefs).toEqual([
      "#category_id",
      "#summary",
      "#story",
      "#beneficiary_name",
      "#ends_at",
      "#receiving-account",
      "#cover-image",
    ])
    // Every jump link target exists in the rendered DOM.
    for (const href of [...stageHrefs, ...jumpHrefs]) {
      expect(doc.querySelector(href!)).not.toBeNull()
    }

    // TOC includes the readiness anchor while editable.
    expect(doc.querySelector('nav[aria-label="Các mục của trình sửa"] a[href="#readiness"]')).not.toBeNull()

    // Non-editable statuses omit the readiness card.
    for (const lockedStatus of ["in_review", "live"] as const) {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: campaignRow(lockedStatus, "give") }
        if (call.target === "public_campaigns") return { data: publicTotals() }
        if (call.target === "categories") return { data: [] }
        if (call.target === "campaign_milestones") return { data: [] }
        if (call.target === "campaign_updates") return { data: [] }
        if (call.target === "receiving_accounts") return { data: verifiedAccount }
        if (call.target === "organizers")
          return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
        if (call.target === "campaign_status_events") return { data: [] }
        return undefined
      }
      const lockedDoc = new Window().document
      lockedDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      expect(lockedDoc.querySelector("#readiness")).toBeNull()
    }
  })

  it("shows ready-to-submit status with #status shortcut when all required items pass", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: {
            ...campaignRow("draft", "give"),
            ends_at: "2030-12-31T00:00:00.000Z",
          },
        }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: verifiedAccount }
      if (call.target === "organizers")
        return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))

    const card = doc.querySelector("#readiness")
    expect(card?.textContent).toContain("Sẵn sàng gửi duyệt")
    expect(card?.querySelector('a[href="#status"]')?.textContent).toContain("Đi tới mục Gửi duyệt")
  })

  it("omits owner-only receiving-account and #status submit links in the readiness checklist for co-organizer editors", async () => {
    const OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return { data: { ...campaignRow("draft", "give"), organizer_id: OWNER, ends_at: "2030-12-31T00:00:00.000Z" } }
      }
      if (call.target === "rpc:my_campaign_roles") {
        return { data: [{ campaign_id: CAMPAIGN, role: "editor" }] }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "campaign_media") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))

    const card = doc.querySelector("#readiness")
    expect(card).not.toBeNull()
    expect(card?.textContent).toContain("Nội dung đã đầy đủ")
    expect(card?.textContent).not.toContain("Sẵn sàng gửi duyệt")
    expect(card?.querySelector('a[href="#receiving-account"]')).toBeNull()
    expect(card?.querySelector('a[href="#status"]')).toBeNull()
    expect(card?.textContent).toContain("do người tổ chức chính thực hiện")
  })

  it("renders the readiness checklist on changes_requested and flags invalid Early Bird tiers on back campaigns", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: {
            ...campaignRow("changes_requested", "back"),
            starts_at: "2030-01-10T00:00:00.000Z",
            ends_at: "2030-02-10T00:00:00.000Z",
          },
        }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "reward_tiers") {
        return {
          data: [
            {
              id: "tier-eb",
              campaign_id: CAMPAIGN,
              title: "Early Bird",
              description: "Ưu đãi mở bán",
              min_amount: 100_000,
              max_claims: 10,
              claimed_count: 0,
              estimated_delivery: "2030-06",
              shipping_required: false,
              available_until: "2030-02-20T00:00:00.000Z",
              sort_order: 0,
              status: "active",
            },
          ],
        }
      }
      if (call.target === "receiving_accounts") return { data: verifiedAccount }
      if (call.target === "organizers")
        return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))

    const card = doc.querySelector("#readiness")
    expect(card).not.toBeNull()
    expect(card?.textContent).toContain("Còn 1 mục bắt buộc")
    expect(card?.textContent).toContain("Early Bird")
    expect(card?.querySelector('a[href="#reward-tiers"]')).not.toBeNull()
    expect(doc.querySelector("#reward-tiers")).not.toBeNull()
  })

  it("wires live Markdown Write/Preview tabs into both Campaign Story and Public Updates editors", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: {
            ...campaignRow("draft", "give"),
            story: "## Kế hoạch triển khai\n\nHỗ trợ **100 em nhỏ** tại vùng cao.\n\n<script>alert(1)</script>",
            ends_at: "2030-12-31T00:00:00.000Z",
          },
        }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: verifiedAccount }
      if (call.target === "organizers")
        return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)

    try {
      const pageElement = await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      await act(async () => {
        root.render(pageElement)
      })

      // 1. Campaign Story preview
      const storyPreviewTab = container.querySelector<HTMLButtonElement>("#story_tab_preview")!
      const storyPreviewPanel = container.querySelector<HTMLDivElement>("#story_panel_preview")!
      expect(storyPreviewTab).not.toBeNull()

      await act(async () => {
        storyPreviewTab.click()
      })
      const storyStart = Date.now()
      while (storyPreviewPanel.querySelector("[data-markdown-loading]") && Date.now() - storyStart < 5000) {
        await act(async () => {
          await new Promise((resolveFn) => setTimeout(resolveFn, 10))
        })
      }
      expect(storyPreviewPanel.hidden).toBe(false)
      expect(storyPreviewPanel.querySelector("h2")?.textContent).toBe("Kế hoạch triển khai")
      expect(storyPreviewPanel.querySelector("strong")?.textContent).toBe("100 em nhỏ")
      expect(storyPreviewPanel.querySelector("script")).toBeNull()

      // 2. Updates composer preview
      const updateTextarea = container.querySelector<HTMLTextAreaElement>("#update_body")!
      const updatePreviewTab = container.querySelector<HTMLButtonElement>("#update_body_tab_preview")!
      const updatePreviewPanel = container.querySelector<HTMLDivElement>("#update_body_panel_preview")!
      updateTextarea.value = "- Đã giao **30 bộ sách**\n- [Xem ảnh](javascript:alert(2))"

      await act(async () => {
        updatePreviewTab.click()
      })
      const updateStart = Date.now()
      while (updatePreviewPanel.querySelector("[data-markdown-loading]") && Date.now() - updateStart < 5000) {
        await act(async () => {
          await new Promise((resolveFn) => setTimeout(resolveFn, 10))
        })
      }
      expect(updatePreviewPanel.hidden).toBe(false)
      expect(updatePreviewPanel.querySelector("strong")?.textContent).toBe("30 bộ sách")
      expect(updatePreviewPanel.innerHTML).not.toContain("javascript:")
    } finally {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    }
  })
})

describe("EditCampaignPage supporters-only updates composer & badges (DOS/Give#377)", () => {
  const BACKERS_DRAFT = "55555555-5555-4555-8555-555555555556"
  const BACKERS_PUBLISHED = "55555555-5555-4555-8555-555555555557"

  it("renders visibility selector, backers-only badges, permalink link on published updates, and backers confirm copy", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("live", "give") }
      if (call.target === "public_campaigns") return { data: publicTotals() }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "campaign_updates") {
        if (op(call, "insert")) return { data: [{ id: BACKERS_DRAFT }] }
        return {
          data: [
            {
              id: BACKERS_DRAFT,
              campaign_id: CAMPAIGN,
              title: "Bản nháp riêng cho người ủng hộ",
              body: "Nội dung chi tiết nội bộ.",
              visibility: "backers",
              published_at: null,
              created_at: "2026-12-07T08:00:00.000Z",
            },
            {
              id: BACKERS_PUBLISHED,
              campaign_id: CAMPAIGN,
              title: "Báo cáo riêng đợt 1",
              body: "Đã gửi chứng từ.",
              visibility: "backers",
              published_at: "2026-12-07T09:00:00.000Z",
              created_at: "2026-12-07T08:30:00.000Z",
            },
          ],
        }
      }
      return undefined
    }

    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)
    const originalConfirm = window.confirm
    const confirmMock = vi.fn<(message?: string) => boolean>().mockReturnValue(false)
    window.confirm = confirmMock

    try {
      const pageElement = await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      await act(async () => {
        root.render(pageElement)
      })

      // Visibility radio options exist in create form with default = public.
      const publicRadio = container.querySelector<HTMLInputElement>(
        '#updates > div > form input[type="radio"][name="visibility"][value="public"]'
      )!
      const backersRadio = container.querySelector<HTMLInputElement>(
        '#updates > div > form input[type="radio"][name="visibility"][value="backers"]'
      )!
      expect(publicRadio.checked).toBe(true)
      expect(backersRadio.checked).toBe(false)

      // Selecting backers and publishing inserts visibility: "backers".
      const titleInput = container.querySelector<HTMLInputElement>('#updates #update_title[name="title"]')!
      const bodyInput = container.querySelector<HTMLTextAreaElement>('#updates #update_body[name="body"]')!
      titleInput.value = "Cập nhật riêng mới"
      bodyInput.value = "Chỉ dành cho người đã ủng hộ."
      backersRadio.checked = true

      const publishBtn = [
        ...container.querySelectorAll<HTMLButtonElement>('#updates > div > form button[type="submit"]'),
      ].find((b) => b.textContent === "Đăng cập nhật")!
      state.calls.length = 0
      await act(async () => {
        publishBtn.click()
      })
      const insertCall = state.calls.find((c) => c.target === "campaign_updates" && Boolean(op(c, "insert")))
      expect(op(insertCall, "insert")).toEqual([
        expect.objectContaining({
          title: "Cập nhật riêng mới",
          visibility: "backers",
        }),
      ])

      // Existing rows render "Chỉ dành cho người ủng hộ" badge, permalink on published row, and backers-specific confirm on draft row.
      const rows = [...container.querySelectorAll("#updates ol > li")]
      expect(rows).toHaveLength(2)
      expect(rows[0].textContent).toContain("Chỉ dành cho người ủng hộ")
      expect(rows[1].textContent).toContain("Chỉ dành cho người ủng hộ")
      const backersOnlyBadge = Array.from(rows[0].querySelectorAll("span")).find(
        (el) => el.textContent?.trim() === "Chỉ dành cho người ủng hộ"
      )
      expect(backersOnlyBadge).toBeDefined()
      expect(backersOnlyBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
      expect(backersOnlyBadge!.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(backersOnlyBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
      expect(rows[1].querySelector(`a[href="/chien-dich/chien-dich-a#cap-nhat-${BACKERS_PUBLISHED}"]`)).not.toBeNull()

      const publishBackersDraftBtn = [...rows[0].querySelectorAll<HTMLButtonElement>('button[type="submit"]')].find(
        (b) => b.textContent === "Đăng cho người ủng hộ: Bản nháp riêng cho người ủng hộ"
      )!
      expect(publishBackersDraftBtn).toBeDefined()
      await act(async () => {
        publishBackersDraftBtn.click()
      })
      expect(confirmMock).toHaveBeenCalledWith(
        "Đăng bản nháp “Bản nháp riêng cho người ủng hộ” cho người ủng hộ? Chỉ người ủng hộ hợp lệ đọc được nội dung đầy đủ và cập nhật đã đăng không thể sửa hay xóa."
      )
    } finally {
      window.confirm = originalConfirm
      await act(async () => {
        root.unmount()
      })
      container.remove()
    }
  })

  it("mounts AiPrecheckCard alongside readiness on editable statuses for owner & editor, and hides it on locked statuses (DOS/Give#557)", async () => {
    const setupEditable = (status: CampaignStatus, ownerId: string, editorRole = false) => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") {
          return { data: { ...campaignRow(status, "give"), organizer_id: ownerId } }
        }
        if (call.target === "rpc:my_campaign_roles") {
          return { data: editorRole ? [{ campaign_id: CAMPAIGN, role: "editor" }] : [] }
        }
        if (call.target === "categories") return { data: [] }
        if (call.target === "campaign_milestones") return { data: [] }
        if (call.target === "campaign_updates") return { data: [] }
        if (call.target === "campaign_media") return { data: [] }
        if (call.target === "receiving_accounts") return { data: [] }
        if (call.target === "organizers") {
          return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
        }
        if (call.target === "campaign_status_events") return { data: [] }
        if (call.target === "public_campaigns") return { data: publicTotals() }
        return undefined
      }
    }

    // Owner on draft & changes_requested
    for (const status of ["draft", "changes_requested"] as const) {
      setupEditable(status, USER)
      const doc = new Window().document
      doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))

      const precheck = doc.querySelector("#ai-precheck")
      expect(precheck).not.toBeNull()
      expect(precheck?.textContent).toContain("AI kiểm tra trước khi gửi duyệt")
      expect(precheck?.textContent).toContain("tài khoản nhận tiền, số điện thoại và tín hiệu cảnh báo an toàn")
      const trigger = precheck?.querySelector("button")
      expect(trigger?.className).toContain("btn-secondary")
      expect(trigger?.className).not.toContain("btn-primary")
      expect(doc.querySelector('nav[aria-label="Các mục của trình sửa"] a[href="#ai-precheck"]')).not.toBeNull()

      // CampaignPreflightAssistant mounted inside #content when editable (DOS/Give#632)
      const preflight = doc.querySelector("#content [data-campaign-preflight-assistant]")
      expect(preflight).not.toBeNull()
      expect(preflight?.getAttribute("data-preflight-surface")).toBe("editor")
      expect(preflight?.getAttribute("data-preflight-scope")).toBe("full_owner")
      expect(preflight?.querySelectorAll(".btn-primary")).toHaveLength(0)
      expect(preflight?.querySelectorAll(".card")).toHaveLength(0)
      expect(preflight?.querySelector("[data-preflight-dosafe-toggle]")).toBeNull()
    }

    // Co-organizer editor on draft sees content-only notice (#264)
    const OTHER_OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    setupEditable("draft", OTHER_OWNER, true)
    const editorDoc = new Window().document
    editorDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )
    const editorPrecheck = editorDoc.querySelector("#ai-precheck")
    expect(editorPrecheck).not.toBeNull()
    expect(editorPrecheck?.textContent).toContain("chỉ hiển thị với người tổ chức chính")

    const editorPreflight = editorDoc.querySelector("#content [data-campaign-preflight-assistant]")
    expect(editorPreflight).not.toBeNull()
    expect(editorPreflight?.getAttribute("data-preflight-scope")).toBe("content_only")
    expect(editorPreflight?.querySelector("[data-preflight-scope-badge]")?.textContent).toContain(
      "Chỉ kiểm tra nội dung"
    )
    expect(editorPreflight?.querySelector("[data-preflight-editor-notice]")?.textContent).toContain(
      "người tổ chức chính"
    )
    expect(editorPreflight?.querySelector("[data-preflight-dosafe-toggle]")).toBeNull()

    // Locked statuses hide AiPrecheckCard, CampaignPreflightAssistant, and AiPrecheck TOC link
    for (const lockedStatus of ["in_review", "live"] as const) {
      setupEditable(lockedStatus, USER)
      const lockedDoc = new Window().document
      lockedDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      expect(lockedDoc.querySelector("#ai-precheck")).toBeNull()
      expect(lockedDoc.querySelector("#content [data-campaign-preflight-assistant]")).toBeNull()
      expect(lockedDoc.querySelector('nav[aria-label="Các mục của trình sửa"] a[href="#ai-precheck"]')).toBeNull()
    }
  })
})

describe("EditCampaignPage Decree 93 report header action (DOS/Give#648)", () => {
  function setupStatus(status: CampaignStatus) {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow(status, "give") }
      if (call.target === "public_campaigns") return { data: publicTotals() }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "reward_tiers") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }
  }

  it.each(["live", "settling", "succeeded", "failed", "closed"] as const)(
    "renders secondary 'Báo cáo NĐ 93 (PDF)' and 'Tải hồ sơ NĐ 93 (.zip)' header links for public status '%s'",
    async (status) => {
      setupStatus(status)
      const doc = new Window().document
      doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
      const link = doc.querySelector('a[href="/chien-dich/chien-dich-a/bao-cao"]')
      expect(link).not.toBeNull()
      expect(link?.textContent).toContain("Báo cáo NĐ 93 (PDF)")
      expect(link?.className).toContain("btn-secondary")

      const zipLink = doc.querySelector('a[href="/chien-dich/chien-dich-a/bao-cao/export"]')
      expect(zipLink).not.toBeNull()
      expect(zipLink?.textContent).toContain("Tải hồ sơ NĐ 93 (.zip)")
      expect(zipLink?.hasAttribute("download")).toBe(true)
      expect(zipLink?.className).toContain("btn-secondary")
      expect(zipLink?.className).toContain("min-h-11")
    }
  )

  it.each(["draft", "in_review", "changes_requested", "approved", "suspended", "cancelled"] as const)(
    "omits Decree 93 report and dossier ZIP header links for non-public status '%s'",
    async (status) => {
      setupStatus(status)
      const doc = new Window().document
      doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
      expect(doc.querySelector('a[href="/chien-dich/chien-dich-a/bao-cao"]')).toBeNull()
      expect(doc.body.textContent).not.toContain("Báo cáo NĐ 93 (PDF)")
      expect(doc.querySelector('a[href="/chien-dich/chien-dich-a/bao-cao/export"]')).toBeNull()
      expect(doc.body.textContent).not.toContain("Tải hồ sơ NĐ 93 (.zip)")
    }
  )
})

describe("EditCampaignPage CampaignUpdateAssistant wiring (DOS/Give#656)", () => {
  function setupForUpdates(status: CampaignStatus, organizerId = USER, isEditor = false, withExistingUpdate = false) {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return { data: { ...campaignRow(status, "give"), organizer_id: organizerId } }
      }
      if (call.target === "rpc:my_campaign_roles") {
        return { data: isEditor ? [{ campaign_id: CAMPAIGN, role: "editor" }] : [] }
      }
      if (call.target === "public_campaigns") return { data: publicTotals() }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") {
        return {
          data: [
            {
              id: MILESTONE_1,
              campaign_id: CAMPAIGN,
              sort_order: 0,
              title: "Mua vật liệu",
              target_amount: 3_000_000,
              description: "Đợt đầu",
              unlock_note: null,
            },
          ],
        }
      }
      if (call.target === "campaign_updates") {
        return {
          data: withExistingUpdate
            ? [
                {
                  id: UPDATE_PUBLISHED,
                  campaign_id: CAMPAIGN,
                  title: "Đã trao đợt 1",
                  body: "50 phần quà đã tới tay học sinh.",
                  visibility: "public" as const,
                  published_at: "2026-11-16T10:30:00.000Z",
                  created_at: "2026-11-16T10:00:00.000Z",
                },
              ]
            : [],
        }
      }
      if (call.target === "reward_tiers") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }
  }

  it.each(["draft", "in_review", "live"] as const)(
    "mounts CampaignUpdateAssistant above ActionForm in #updates for owner on '%s' while preserving all DOM contracts",
    async (status) => {
      setupForUpdates(status, USER, false)
      const doc = new Window().document
      doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))

      const assistant = doc.querySelector("#updates [data-campaign-update-assistant]")
      expect(assistant).not.toBeNull()
      expect(assistant?.getAttribute("data-update-can-publish")).toBe(String(status === "live"))
      expect(assistant?.querySelector("[data-update-editor-badge]")).toBeNull()

      // ActionForm remains direct child of #updates > div and sits after assistant
      const directForm = doc.querySelector("#updates > div > form")
      expect(directForm).not.toBeNull()
      expect(assistant?.querySelectorAll('button[type="submit"]')).toHaveLength(0)
      expect(assistant?.querySelectorAll(".btn-primary")).toHaveLength(0)
      expect(assistant?.querySelectorAll("ol")).toHaveLength(0)
      expect(assistant?.querySelectorAll("details")).toHaveLength(0)
      expect(assistant?.querySelectorAll("fieldset")).toHaveLength(0)
      expect(assistant?.querySelectorAll(".card")).toHaveLength(0)
      expect(doc.querySelectorAll(".card .card")).toHaveLength(0)

      if (status !== "live") {
        expect(doc.querySelector("#updates")?.textContent).not.toContain("Đăng công khai")
      }
    }
  )

  it("mounts CampaignUpdateAssistant for accepted #264 co-organizer editor with Đồng tổ chức badge", async () => {
    const OTHER_OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    setupForUpdates("live", OTHER_OWNER, true)
    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))

    const assistant = doc.querySelector("#updates [data-campaign-update-assistant]")
    expect(assistant).not.toBeNull()
    expect(assistant?.querySelector("[data-update-editor-badge]")?.textContent).toBe("Đồng tổ chức")
    expect(doc.querySelector("#updates > div > form")).not.toBeNull()
  })

  it.each(["suspended", "cancelled"] as const)(
    "does NOT render CampaignUpdateAssistant when !canUpdate on '%s'",
    async (status) => {
      setupForUpdates(status, USER, false, true)
      const doc = new Window().document
      doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))

      expect(doc.querySelector("#updates")).not.toBeNull()
      expect(doc.querySelector("#updates [data-campaign-update-assistant]")).toBeNull()
    }
  )
})

describe("EditCampaignPage ClosingImpactAssistant wiring & #264 isolation (DOS/Give#664)", () => {
  function setupForImpactReport(
    status: CampaignStatus,
    options?: {
      organizerId?: string
      isEditor?: boolean
      withExistingReport?: boolean
      paymentsStoppedNote?: string | null
    }
  ) {
    const organizerId = options?.organizerId ?? USER
    const isEditor = options?.isEditor ?? false
    const withExistingReport = options?.withExistingReport ?? false
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return { data: { ...campaignRow(status, "give"), organizer_id: organizerId } }
      }
      if (call.target === "rpc:my_campaign_roles") {
        return { data: isEditor ? [{ campaign_id: CAMPAIGN, role: "editor" }] : [] }
      }
      if (call.target === "public_campaigns") {
        return {
          data: {
            ...publicTotals(),
            asset: "VND",
            paid_amount: 50_000_000,
            other_in_amount: 0,
            disbursed_amount: 45_000_000,
            unexplained_out_amount: 0,
            unexplained_out_count: 0,
            refunded_amount: 2_000_000,
            payments_stopped_at: options?.paymentsStoppedNote ? "2026-11-20T00:00:00.000Z" : null,
            payments_stopped_note: options?.paymentsStoppedNote ?? null,
          },
        }
      }
      if (call.target === "campaign_impact_reports") {
        return {
          data: withExistingReport
            ? {
                campaign_id: CAMPAIGN,
                summary: "Báo cáo tổng kết chiến dịch.",
                highlights: [{ label: "Phòng học", value: "3 phòng" }],
                published_at: status === "suspended" ? "2026-11-20T08:00:00.000Z" : null,
                created_at: "2026-11-20T08:00:00.000Z",
                updated_at: "2026-11-20T09:00:00.000Z",
              }
            : null,
        }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") {
        return {
          data: [
            {
              id: MILESTONE_1,
              campaign_id: CAMPAIGN,
              sort_order: 0,
              title: "Hoàn thành 3 phòng học",
              target_amount: 45_000_000,
              description: "Đợt cuối",
              unlock_note: null,
            },
          ],
        }
      }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "reward_tiers") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }
  }

  it.each(["closed", "succeeded", "settling"] as const)(
    "mounts ClosingImpactAssistant with owner BigInt reconciliation strip on '%s' without leaking payments_stopped_note",
    async (status) => {
      const secretNote = "NOI-DUNG-TAM-DUNG-THANH-TOAN-NOI-BO"
      setupForImpactReport(status, { paymentsStoppedNote: secretNote })
      const doc = new Window().document
      doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))

      const assistant = doc.querySelector("#impact-report [data-closing-impact-assistant]")
      expect(assistant).not.toBeNull()
      expect(assistant?.getAttribute("data-impact-assistant-scope")).toBe("owner")
      expect(assistant?.querySelector("[data-impact-editor-badge]")).toBeNull()
      expect(assistant?.querySelector("[data-impact-reconciliation-strip]")).not.toBeNull()
      expect(assistant?.querySelector("[data-impact-rec-paid]")?.textContent).toBe("50.000.000\u00a0₫")
      expect(assistant?.querySelector("[data-impact-rec-disbursed]")?.textContent).toBe("45.000.000\u00a0₫")
      expect(assistant?.querySelector("[data-impact-rec-refunded]")?.textContent).toBe("2.000.000\u00a0₫")
      expect(assistant?.querySelector("[data-impact-rec-remaining]")?.textContent).toBe("3.000.000\u00a0₫")
      expect(assistant?.querySelector("[data-impact-rec-explained]")?.textContent).toBe("100%")
      expect(assistant?.textContent).not.toContain(secretNote)

      // DOM & DESIGN.md contracts preserved
      expect(assistant?.querySelectorAll('button[type="submit"]')).toHaveLength(0)
      expect(assistant?.querySelectorAll(".btn-primary")).toHaveLength(0)
      expect(assistant?.querySelectorAll("textarea")).toHaveLength(0)
      expect(assistant?.querySelectorAll(".card")).toHaveLength(0)
      expect(doc.querySelectorAll(".card .card")).toHaveLength(0)
      expect(doc.querySelector("#impact-report textarea#impact-summary")).not.toBeNull()
    }
  )

  it("mounts ClosingImpactAssistant in strict #264 content_only mode for accepted co-organizer editor with ZERO public_campaigns or money queries", async () => {
    const OTHER_OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    setupForImpactReport("closed", { organizerId: OTHER_OWNER, isEditor: true })
    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))

    const assistant = doc.querySelector("#impact-report [data-closing-impact-assistant]")
    expect(assistant).not.toBeNull()
    expect(assistant?.getAttribute("data-impact-assistant-scope")).toBe("content_only")
    expect(assistant?.querySelector("[data-impact-editor-badge]")?.textContent).toBe("Đồng tổ chức")
    expect(assistant?.querySelector("[data-impact-editor-notice]")?.textContent).toContain("người tổ chức chính")
    expect(assistant?.querySelector("[data-impact-reconciliation-strip]")).toBeNull()
    expect(assistant?.textContent).not.toContain("50.000.000")

    // Strict #264 query isolation: editor NEVER queries public_campaigns, receiving_accounts, or service-role RPCs
    expect(state.calls.some((c) => c.target === "public_campaigns")).toBe(false)
    expect(state.calls.some((c) => c.target === "receiving_accounts")).toBe(false)
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("completely hides ClosingImpactAssistant on read-only/locked status ('suspended') with an existing report", async () => {
    setupForImpactReport("suspended", { withExistingReport: true })
    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))

    expect(doc.querySelector("#impact-report")).not.toBeNull()
    expect(doc.querySelector("#impact-report")?.textContent).toContain("chế độ chỉ đọc")
    expect(doc.querySelector("#impact-report [data-closing-impact-assistant]")).toBeNull()
  })
})

describe("EditCampaignPage 4-stage readiness, live VietQR donor preview & InfoTip compaction (DOS/Give#732)", () => {
  it("builds a live VietQR donor preview SVG with formatTransferBankLabel and degrades gracefully on invalid inputs", () => {
    const valid = buildBoundAccountVietQrPreview({
      bank_bin: "970422",
      account_number: "0123456789",
      account_name: "NGUYEN VAN A",
    })
    expect(valid.svg).toContain("<svg")
    expect(valid.bankLabelText).toBe("MBBank")
    expect(valid.accountNumber).toBe("0123456789")
    expect(valid.accountName).toBe("NGUYEN VAN A")
    expect(valid.sampleAmountVnd).toBe(SAMPLE_VIETQR_AMOUNT_VND)
    expect(valid.sampleRefCode).toBe(SAMPLE_VIETQR_REF_CODE)

    const degraded = buildBoundAccountVietQrPreview({
      bank_bin: "not-a-bin",
      account_number: "",
      account_name: "NGUYEN VAN A",
    })
    expect(degraded.svg).toBeNull()
    expect(degraded.bankLabelText).toBe("not-a-bin")
  })

  it("renders the VietQR donor transfer card preview and InfoTip popovers when an account is bound, and falls back gracefully on malformed bank_bin", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return { data: { ...campaignRow("changes_requested", "give"), ends_at: "2030-12-31T00:00:00.000Z" } }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: accountWithDisabledBinding() }
      if (call.target === "organizers")
        return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
      if (call.target === "bank_transactions") return { data: [{ id: "tx-1" }] }
      if (call.target === "account_swap_requests") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))

    const preview = doc.querySelector("#receiving-account [data-vietqr-donor-preview]")
    expect(preview).not.toBeNull()
    expect(preview?.textContent).toContain("Xem trước nhà hảo tâm · Mã minh hoạ")
    const previewBadge = Array.from(preview?.querySelectorAll("span") ?? []).find(
      (el) => el.textContent?.trim() === "Xem trước nhà hảo tâm · Mã minh hoạ"
    )
    expect(previewBadge).toBeDefined()
    expect(previewBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(previewBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(previewBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(preview?.querySelector("[data-vietqr-preview-qr] svg")).not.toBeNull()
    expect(preview?.querySelector("[data-vietqr-preview-bank]")?.textContent).toBe("Vietcombank")
    expect(preview?.querySelector("[data-vietqr-preview-account-number]")?.textContent).toBe("0011012345678")
    expect(preview?.querySelector("[data-vietqr-preview-account-name]")?.textContent).toBe("NGUYEN THI DAO")
    expect(preview?.querySelector("[data-vietqr-preview-amount]")?.textContent).toBe("200.000\u00a0₫")
    expect(preview?.querySelector("[data-vietqr-preview-ref]")?.textContent).toBe("GVMAU2345")

    // InfoTip popovers replace prose walls while preserving full explanations
    for (const tipId of [
      "#readiness_overview_tip",
      "#receiving_account_rules_tip",
      "#vietqr_preview_tip",
      "#account_swap_rules_tip",
      "#submit_review_rules_tip",
      "#summary_hint",
      "#starts_at_hint",
      "#cover_hint",
    ]) {
      const tip = doc.querySelector(tipId)
      expect(tip).not.toBeNull()
      expect(tip?.getAttribute("data-slot")).toBe("infotip-popover")
    }
    expect(doc.querySelectorAll(".card .card")).toHaveLength(0)

    // Graceful fallback when bank_bin is invalid
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("draft", "give") }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") {
        return {
          data: [
            {
              ...accountWithDisabledBinding()[0],
              bank_bin: "invalid-bin",
              verification_status: "verified",
            },
          ],
        }
      }
      if (call.target === "organizers")
        return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
      if (call.target === "bank_transactions") return { data: [] }
      if (call.target === "account_swap_requests") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const fallbackDoc = new Window().document
    fallbackDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )
    expect(fallbackDoc.querySelector("[data-vietqr-preview-qr]")).toBeNull()
    expect(fallbackDoc.querySelector("[data-vietqr-preview-fallback]")?.textContent).toContain(
      "Chưa tạo được mã QR minh họa"
    )
  })

  it("shows the active VA receiving number in the donor VietQR preview with InfoTip while keeping real account on AccountRow (DOS/Give#863)", async () => {
    const bound = accountWithDisabledBinding()[0]
    const vaPreview = buildBoundAccountVietQrPreview(
      { bank_bin: "970436", account_number: "0011012345678", account_name: "NGUYEN THI DAO" },
      { status: "active", link_mode: "va", va_account_number: "VQR963388003" }
    )
    expect(vaPreview.accountNumber).toBe("VQR963388003")
    expect(vaPreview.isAutomatedReceivingNumber).toBe(true)
    expect(vaPreview.svg).toContain("<svg")

    const pendingPreview = buildBoundAccountVietQrPreview(
      { bank_bin: "970436", account_number: "0011012345678", account_name: "NGUYEN THI DAO" },
      { status: "pending", link_mode: "va", va_account_number: "VQR963388003" }
    )
    expect(pendingPreview.accountNumber).toBe("0011012345678")
    expect(pendingPreview.isAutomatedReceivingNumber).toBe(false)

    state.serviceCalls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return { data: { ...campaignRow("changes_requested", "give"), ends_at: "2030-12-31T00:00:00.000Z" } }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [bound] }
      if (call.target === "organizers")
        return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
      if (call.target === "bank_transactions") return { data: [] }
      if (call.target === "account_swap_requests") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      if (call.target === "tingee_links") {
        return {
          data: [
            {
              id: "77777777-7777-4777-8777-777777777799",
              receiving_account_id: bound.id,
              bank_bin: "970436",
              account_number: "0011012345678",
              va_account_number: "VQR963388003",
              link_mode: "va",
              notifies_debit: false,
              status: "active",
              linked_at: "2026-12-17T08:00:00.000Z",
              unlinked_at: null,
              created_at: "2026-12-17T07:55:00.000Z",
            },
          ],
        }
      }
      return undefined
    }

    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
    expect(state.serviceCalls).toHaveLength(0)

    const section = doc.querySelector("#receiving-account")
    // Real registered account stays visible on AccountRow
    expect(section?.textContent).toContain("0011012345678")
    // Donor VietQR preview shows VA receiving number + InfoTip
    const preview = doc.querySelector("#receiving-account [data-vietqr-donor-preview]")
    expect(preview?.querySelector("[data-vietqr-preview-account-number]")?.textContent).toBe("VQR963388003")
    const automatedTip = preview?.querySelector("#vietqr_preview_automated_account_tip")
    expect(automatedTip).not.toBeNull()
    expect(automatedTip?.textContent).toContain("Give không giữ tiền")
    expect(automatedTip?.textContent).not.toMatch(/\bVA\b/)
  })
})

describe("EditCampaignPage Campaign Launch Kit #lan-toa (DOS/Give#798)", () => {
  it("mounts #lan-toa with TOC, poster links, and zero bank numbers on live campaigns, and hides on draft", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: {
            ...campaignRow("live", "give"),
            ends_at: "2030-12-31T00:00:00.000Z",
            payments_stopped_at: null,
          },
        }
      }
      if (call.target === "public_campaigns") return { data: publicTotals() }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: accountWithDisabledBinding() }
      if (call.target === "organizers")
        return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
      if (call.target === "bank_transactions") return { data: [] }
      if (call.target === "account_swap_requests") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const liveDoc = new Window().document
    liveDoc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))

    const launchKit = liveDoc.querySelector("section#lan-toa")
    expect(launchKit).not.toBeNull()
    expect(liveDoc.querySelector('nav[aria-label="Các mục của trình sửa"] a[href="#lan-toa"]')?.textContent).toBe(
      "Bộ công cụ lan tỏa"
    )
    expect(launchKit?.querySelector("[data-launch-kit-poster-a4]")?.getAttribute("href")).toBe(
      "/chien-dich/chien-dich-a/ap-phich"
    )
    expect(launchKit?.querySelector("[data-launch-kit-poster-a5]")?.getAttribute("href")).toBe(
      "/chien-dich/chien-dich-a/ap-phich?size=a5"
    )
    expect(launchKit?.querySelector("[data-launch-kit-csr-link]")?.getAttribute("href")).toBe(
      "/de-xuat-csr?cap=5000000&goal=10000000&ratio=1%3A1&title=Chi%E1%BA%BFn+d%E1%BB%8Bch+th%E1%BB%AD+nghi%E1%BB%87m&days=90"
    )
    expect(launchKit?.querySelectorAll("[data-launch-kit-template]")).toHaveLength(3)
    // Never leaks bound bank account number, legal_name, or review_note into #lan-toa
    expect(launchKit?.textContent).not.toContain("0011012345678")
    expect(launchKit?.textContent).not.toContain("NGUYEN THI DAO")
    expect(launchKit?.textContent).not.toContain("Nguyễn Thị Đào")
    expect(launchKit?.textContent).not.toContain("Cần cập nhật lại tài khoản")
    expect(liveDoc.querySelectorAll(".card .card")).toHaveLength(0)

    // Draft campaign omits #lan-toa and its TOC entry
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("draft", "give") }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }
    const draftDoc = new Window().document
    draftDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )
    expect(draftDoc.querySelector("section#lan-toa")).toBeNull()
    expect(draftDoc.querySelector('nav[aria-label="Các mục của trình sửa"] a[href="#lan-toa"]')).toBeNull()
  })

  it("mounts #lan-toa in #264 content_only mode for editors with ZERO public_campaigns or account queries", async () => {
    const OTHER_OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    state.calls.length = 0
    state.serviceCalls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: {
            ...campaignRow("live", "give"),
            organizer_id: OTHER_OWNER,
            ends_at: "2030-12-31T00:00:00.000Z",
            payments_stopped_at: null,
          },
        }
      }
      if (call.target === "rpc:my_campaign_roles") {
        return { data: [{ campaign_id: CAMPAIGN, role: "editor" }] }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const editorDoc = new Window().document
    editorDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )

    const launchKit = editorDoc.querySelector("section#lan-toa")
    expect(launchKit).not.toBeNull()
    expect(launchKit?.querySelector("[data-campaign-launch-kit]")?.getAttribute("data-launch-kit-scope")).toBe(
      "content_only"
    )
    expect(launchKit?.querySelector("[data-launch-kit-editor-badge]")?.textContent).toContain("Đồng tổ chức")
    expect(launchKit?.querySelector("[data-launch-kit-poster-a4]")?.getAttribute("href")).toBe(
      "/chien-dich/chien-dich-a/ap-phich"
    )
    expect(state.calls.some((c) => c.target === "public_campaigns")).toBe(false)
    expect(state.calls.some((c) => c.target === "receiving_accounts")).toBe(false)
    expect(state.serviceCalls).toHaveLength(0)
  })
})

describe("EditCampaignPage Safe-Mode <60s reconciliation status in #lan-toa & CampaignReadinessCard (DOS/Give#925, DOS/Give#934)", () => {
  function verifiedBoundAccount(bankBin = "970416") {
    return [
      {
        ...accountWithDisabledBinding()[0],
        bank_bin: bankBin,
        verification_status: "verified",
      },
    ]
  }

  function tingeeLinkRow(
    accountId = "acc-1",
    options: { bankBin?: string; status?: "active" | "pending" | "unlinked" | "failed" } = {}
  ) {
    const bankBin = options.bankBin ?? "970416"
    const status = options.status ?? "active"
    return [
      {
        id: "77777777-7777-4777-8777-777777777788",
        receiving_account_id: accountId,
        bank_bin: bankBin,
        account_number: "0011012345678",
        va_account_number: "VQR963388009",
        link_mode: "va",
        notifies_debit: false,
        status,
        linked_at: status === "active" ? "2026-12-17T08:00:00.000Z" : null,
        unlinked_at: status === "unlinked" ? "2026-12-17T09:00:00.000Z" : null,
        created_at: "2026-12-17T07:55:00.000Z",
      },
    ]
  }

  it("wires owner CampaignReadinessCard reconciliationHint via dbAs only across Safe Mode, upgradeable, pending, statement-only bank, excluded historical BIN, and <60s-ready drafts", async () => {
    const setupOwnerDraft = (linkStatus: "none" | "pending" | "active", bankBin = "970416") => {
      state.calls.length = 0
      state.serviceCalls.length = 0
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") {
          return { data: { ...campaignRow("draft", "give"), ends_at: "2030-12-31T00:00:00.000Z" } }
        }
        if (call.target === "categories") return { data: [] }
        if (call.target === "campaign_milestones") return { data: [] }
        if (call.target === "campaign_updates") return { data: [] }
        if (call.target === "receiving_accounts") return { data: verifiedBoundAccount(bankBin) }
        if (call.target === "organizers")
          return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
        if (call.target === "bank_transactions") return { data: [] }
        if (call.target === "account_swap_requests") return { data: [] }
        if (call.target === "campaign_status_events") return { data: [] }
        if (call.target === "tingee_links") {
          return {
            data: linkStatus === "none" ? [] : tingeeLinkRow("acc-1", { bankBin, status: linkStatus }),
          }
        }
        return undefined
      }
    }

    try {
      // 1. Safe Mode (TINGEE_* unset): fails closed to 47-bank statement upload even if active link exists
      vi.stubEnv("TINGEE_CLIENT_ID", "")
      vi.stubEnv("TINGEE_SECRET_TOKEN", "")
      setupOwnerDraft("active", "970416")
      const safeDoc = new Window().document
      safeDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      expect(safeDoc.querySelector('#readiness [data-readiness-reconciliation-hint="statement_only"]')).not.toBeNull()
      expect(safeDoc.querySelector("#readiness [data-realtime-reconcile-badge]")).toBeNull()
      expect(safeDoc.querySelector("#readiness [data-readiness-reconciliation-accounts-link]")).toBeNull()
      expect(state.serviceCalls).toHaveLength(0)

      // 2. Tingee configured (ACB 970416 enabled) + eligible bank with no link -> upgradeable 47-bank hint with /quan-ly/tai-khoan link
      vi.stubEnv("TINGEE_CLIENT_ID", "test-client")
      vi.stubEnv("TINGEE_SECRET_TOKEN", "test-secret")
      vi.stubEnv("TINGEE_ENABLED_BANKS", "970416")
      setupOwnerDraft("none", "970416")
      const upgradeDoc = new Window().document
      upgradeDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      expect(
        upgradeDoc.querySelector('#readiness [data-readiness-reconciliation-hint="statement_upgradeable"]')
      ).not.toBeNull()
      expect(
        upgradeDoc.querySelector("#readiness [data-readiness-reconciliation-accounts-link]")?.getAttribute("href")
      ).toBe("/quan-ly/tai-khoan")
      expect(state.serviceCalls).toHaveLength(0)

      // 2b. Tingee configured + eligible bank with pending link -> realtime_pending status & VietQR preview stays on real account (never VA)
      setupOwnerDraft("pending", "970416")
      const pendingDoc = new Window().document
      pendingDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      expect(
        pendingDoc.querySelector('#readiness [data-readiness-reconciliation-hint="realtime_pending"]')
      ).not.toBeNull()
      expect(pendingDoc.querySelector("#readiness [data-realtime-reconcile-badge]")).toBeNull()
      expect(
        pendingDoc.querySelector("#readiness [data-readiness-reconciliation-accounts-link]")?.getAttribute("href")
      ).toBe("/quan-ly/tai-khoan")
      expect(pendingDoc.querySelector("[data-vietqr-preview-account-number]")?.textContent).toBe("0011012345678")
      expect(pendingDoc.body.innerHTML).not.toContain("VQR963388009")
      expect(state.serviceCalls).toHaveLength(0)

      // 2c. Tingee configured + statement-only bank (Techcombank 970407) -> honest statement_only with NO misleading /quan-ly/tai-khoan CTA
      setupOwnerDraft("none", "970407")
      const techcombankDoc = new Window().document
      techcombankDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      expect(
        techcombankDoc.querySelector('#readiness [data-readiness-reconciliation-hint="statement_only"]')
      ).not.toBeNull()
      expect(techcombankDoc.querySelector("#readiness [data-realtime-reconcile-badge]")).toBeNull()
      expect(techcombankDoc.querySelector("#readiness [data-readiness-reconciliation-accounts-link]")).toBeNull()
      expect(state.serviceCalls).toHaveLength(0)

      // 2d. Tingee configured (970416 only) + historical active link on excluded BIN (MB 970422) -> fails closed to statement_only
      setupOwnerDraft("active", "970422")
      const excludedBinDoc = new Window().document
      excludedBinDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      expect(
        excludedBinDoc.querySelector('#readiness [data-readiness-reconciliation-hint="statement_only"]')
      ).not.toBeNull()
      expect(excludedBinDoc.querySelector("#readiness [data-realtime-reconcile-badge]")).toBeNull()
      expect(excludedBinDoc.querySelector("#readiness [data-readiness-reconciliation-accounts-link]")).toBeNull()
      expect(state.serviceCalls).toHaveLength(0)

      // 3. Tingee configured + eligible bank + active link -> <60s ready badge & InfoTip, zero dbService() calls
      setupOwnerDraft("active", "970416")
      const readyDoc = new Window().document
      readyDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      expect(readyDoc.querySelector('#readiness [data-readiness-reconciliation-hint="realtime"]')).not.toBeNull()
      expect(readyDoc.querySelector("#readiness [data-realtime-reconcile-badge]")?.textContent).toContain(
        "Đối soát tự động <60 giây"
      )
      expect(readyDoc.querySelector("#readiness [data-readiness-reconciliation-accounts-link]")).toBeNull()
      expect(state.serviceCalls).toHaveLength(0)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it("hides CampaignReadinessCard reconciliationHint and avoids dbService/account queries for #264 co-organizer drafts", async () => {
    const OTHER_OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    try {
      vi.stubEnv("TINGEE_CLIENT_ID", "test-client")
      vi.stubEnv("TINGEE_SECRET_TOKEN", "test-secret")
      state.calls.length = 0
      state.serviceCalls.length = 0
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") {
          return {
            data: {
              ...campaignRow("draft", "give"),
              organizer_id: OTHER_OWNER,
              ends_at: "2030-12-31T00:00:00.000Z",
            },
          }
        }
        if (call.target === "rpc:my_campaign_roles") {
          return { data: [{ campaign_id: CAMPAIGN, role: "editor" }] }
        }
        if (call.target === "categories") return { data: [] }
        if (call.target === "campaign_milestones") return { data: [] }
        if (call.target === "campaign_updates") return { data: [] }
        if (call.target === "campaign_status_events") return { data: [] }
        return undefined
      }

      const editorDraftDoc = new Window().document
      editorDraftDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      expect(editorDraftDoc.querySelector("#readiness")).not.toBeNull()
      expect(editorDraftDoc.querySelector("[data-readiness-reconciliation-hint]")).toBeNull()
      expect(editorDraftDoc.querySelector("[data-realtime-reconcile-badge]")).toBeNull()
      expect(editorDraftDoc.querySelector('#readiness a[href="/quan-ly/tai-khoan"]')).toBeNull()
      expect(state.calls.some((c) => c.target === "receiving_accounts")).toBe(false)
      expect(state.calls.some((c) => c.target === "tingee_links")).toBe(false)
      expect(state.serviceCalls).toHaveLength(0)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it("wires #lan-toa <60s badge & copy fail-closed for owners (via dbAs) and #264 public editors (via boolean public lookup)", async () => {
    const OTHER_OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    try {
      // 1. Owner live campaign: Safe Mode omits badge & <60s copy even when active tingee_links row exists
      vi.stubEnv("TINGEE_CLIENT_ID", "")
      vi.stubEnv("TINGEE_SECRET_TOKEN", "")
      state.serviceCalls.length = 0
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") {
          return {
            data: { ...campaignRow("live", "give"), ends_at: "2030-12-31T00:00:00.000Z", payments_stopped_at: null },
          }
        }
        if (call.target === "public_campaigns") return { data: publicTotals() }
        if (call.target === "categories") return { data: [] }
        if (call.target === "campaign_milestones") return { data: [] }
        if (call.target === "campaign_updates") return { data: [] }
        if (call.target === "receiving_accounts") return { data: verifiedBoundAccount("970416") }
        if (call.target === "organizers")
          return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
        if (call.target === "tingee_links") return { data: tingeeLinkRow("acc-1", { bankBin: "970416" }) }
        if (call.target === "account_swap_requests") return { data: [] }
        if (call.target === "campaign_status_events") return { data: [] }
        return undefined
      }

      const ownerSafeDoc = new Window().document
      ownerSafeDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      expect(ownerSafeDoc.querySelector("section#lan-toa [data-realtime-reconcile-badge]")).toBeNull()
      expect(
        ownerSafeDoc.querySelector('section#lan-toa [data-launch-kit-preview="launch_post"]')?.textContent
      ).not.toContain("đối soát tự động <60 giây")
      expect(state.serviceCalls).toHaveLength(0)

      // 2. Owner live campaign with Tingee configured -> shows badge & <60s copy via dbAs only (zero dbService calls)
      vi.stubEnv("TINGEE_CLIENT_ID", "test-client")
      vi.stubEnv("TINGEE_SECRET_TOKEN", "test-secret")
      vi.stubEnv("TINGEE_ENABLED_BANKS", "970416")
      state.serviceCalls.length = 0
      const ownerLiveDoc = new Window().document
      ownerLiveDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      const ownerKit = ownerLiveDoc.querySelector("section#lan-toa")
      expect(ownerKit?.querySelector("[data-realtime-reconcile-badge]")?.textContent).toContain(
        "Đối soát tự động <60 giây"
      )
      expect(ownerKit?.querySelector('[data-launch-kit-preview="launch_post"]')?.textContent).toContain(
        "đối soát tự động <60 giây"
      )
      expect(ownerKit?.querySelector('[data-launch-kit-preview="statement_update"]')?.textContent).toContain(
        "đối soát tự động <60 giây"
      )
      expect(ownerKit?.textContent).not.toContain("0011012345678")
      expect(ownerKit?.textContent).not.toContain("VQR963388009")
      expect(state.serviceCalls).toHaveLength(0)

      // 2a. Owner live campaign with active link whose bank_bin is excluded from TINGEE_ENABLED_BANKS fails closed in #lan-toa
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") {
          return {
            data: { ...campaignRow("live", "give"), ends_at: "2030-12-31T00:00:00.000Z", payments_stopped_at: null },
          }
        }
        if (call.target === "public_campaigns") return { data: publicTotals() }
        if (call.target === "categories") return { data: [] }
        if (call.target === "campaign_milestones") return { data: [] }
        if (call.target === "campaign_updates") return { data: [] }
        if (call.target === "receiving_accounts") return { data: verifiedBoundAccount("970422") }
        if (call.target === "organizers")
          return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
        if (call.target === "tingee_links") return { data: tingeeLinkRow("acc-1", { bankBin: "970422" }) }
        if (call.target === "account_swap_requests") return { data: [] }
        if (call.target === "campaign_status_events") return { data: [] }
        return undefined
      }
      const ownerExcludedBinDoc = new Window().document
      ownerExcludedBinDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      expect(ownerExcludedBinDoc.querySelector("section#lan-toa [data-realtime-reconcile-badge]")).toBeNull()
      expect(state.serviceCalls).toHaveLength(0)

      // 2b. Owner with unusable (disabled) bound account fails closed even when Tingee is configured + active link exists
      state.calls.length = 0
      state.serviceCalls.length = 0
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") {
          return {
            data: { ...campaignRow("live", "give"), ends_at: "2030-12-31T00:00:00.000Z", payments_stopped_at: null },
          }
        }
        if (call.target === "public_campaigns") return { data: publicTotals() }
        if (call.target === "categories") return { data: [] }
        if (call.target === "campaign_milestones") return { data: [] }
        if (call.target === "campaign_updates") return { data: [] }
        if (call.target === "receiving_accounts") {
          return { data: [{ ...accountWithDisabledBinding()[0], bank_bin: "970416" }] }
        }
        if (call.target === "organizers")
          return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
        if (call.target === "tingee_links") return { data: tingeeLinkRow("acc-1", { bankBin: "970416" }) }
        if (call.target === "account_swap_requests") return { data: [] }
        if (call.target === "campaign_status_events") return { data: [] }
        return undefined
      }
      const ownerUnusableDoc = new Window().document
      ownerUnusableDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      expect(ownerUnusableDoc.querySelector("section#lan-toa [data-realtime-reconcile-badge]")).toBeNull()
      expect(state.serviceCalls).toHaveLength(0)

      // 3. #264 co-organizer on live campaign under explicit Safe Mode never calls dbService() even if rows exist
      vi.stubEnv("TINGEE_CLIENT_ID", "")
      vi.stubEnv("TINGEE_SECRET_TOKEN", "")
      state.calls.length = 0
      state.serviceCalls.length = 0
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") {
          return {
            data: {
              ...campaignRow("live", "give"),
              organizer_id: OTHER_OWNER,
              ends_at: "2030-12-31T00:00:00.000Z",
              payments_stopped_at: null,
            },
          }
        }
        if (call.target === "rpc:my_campaign_roles") {
          return { data: [{ campaign_id: CAMPAIGN, role: "editor" }] }
        }
        if (call.target === "categories") return { data: [] }
        if (call.target === "campaign_milestones") return { data: [] }
        if (call.target === "campaign_updates") return { data: [] }
        if (call.target === "campaign_status_events") return { data: [] }
        return undefined
      }
      state.serviceHandler = (call) => {
        if (call.target === "account_bindings") {
          return { data: [{ campaign_id: CAMPAIGN, receiving_account_id: "acc-1" }] }
        }
        if (call.target === "tingee_links") {
          return { data: [{ receiving_account_id: "acc-1", bank_bin: "970416" }] }
        }
        return undefined
      }
      const editorSafeDoc = new Window().document
      editorSafeDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      expect(editorSafeDoc.querySelector("section#lan-toa [data-realtime-reconcile-badge]")).toBeNull()
      expect(state.serviceCalls).toHaveLength(0)

      // 4. #264 co-organizer on live campaign with Tingee configured -> boolean public lookup enables badge & <60s copy with zero account leaks
      vi.stubEnv("TINGEE_CLIENT_ID", "test-client")
      vi.stubEnv("TINGEE_SECRET_TOKEN", "test-secret")
      vi.stubEnv("TINGEE_ENABLED_BANKS", "970416")
      state.calls.length = 0
      state.serviceCalls.length = 0

      const editorLiveDoc = new Window().document
      editorLiveDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      const editorKit = editorLiveDoc.querySelector("section#lan-toa")
      expect(editorKit?.querySelector("[data-realtime-reconcile-badge]")?.textContent).toContain(
        "Đối soát tự động <60 giây"
      )
      expect(editorKit?.querySelector('[data-launch-kit-preview="launch_post"]')?.textContent).toContain(
        "đối soát tự động <60 giây"
      )
      expect(editorKit?.querySelector('[data-launch-kit-preview="statement_update"]')?.textContent).toContain(
        "đối soát tự động <60 giây"
      )
      expect(state.calls.some((c) => c.target === "receiving_accounts")).toBe(false)
      expect(state.calls.some((c) => c.target === "public_campaigns")).toBe(false)
      expect(editorKit?.textContent).not.toContain("acc-1")
      expect(editorKit?.textContent).not.toContain("0011012345678")

      // 5. #264 co-organizer on live campaign fails closed when public lookup errors
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
      try {
        state.serviceHandler = () => ({ error: { code: "57014", message: "timeout" } })
        const editorErrorDoc = new Window().document
        editorErrorDoc.body.innerHTML = renderToStaticMarkup(
          await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
        )
        expect(editorErrorDoc.querySelector("section#lan-toa")).not.toBeNull()
        expect(editorErrorDoc.querySelector("section#lan-toa [data-realtime-reconcile-badge]")).toBeNull()
      } finally {
        errorSpy.mockRestore()
      }

      // 6. #264 co-organizer on approved public pre-launch NEVER invokes dbService()
      state.serviceCalls.length = 0
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") {
          return {
            data: {
              ...campaignRow("approved", "give"),
              organizer_id: OTHER_OWNER,
              prelaunch_public: true,
              starts_at: "2030-01-15T00:00:00.000Z",
              ends_at: "2030-12-31T00:00:00.000Z",
            },
          }
        }
        if (call.target === "rpc:my_campaign_roles") {
          return { data: [{ campaign_id: CAMPAIGN, role: "editor" }] }
        }
        if (call.target === "categories") return { data: [] }
        if (call.target === "campaign_milestones") return { data: [] }
        if (call.target === "campaign_updates") return { data: [] }
        if (call.target === "campaign_status_events") return { data: [] }
        return undefined
      }
      const editorPrelaunchDoc = new Window().document
      editorPrelaunchDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      expect(editorPrelaunchDoc.querySelector("section#lan-toa")).not.toBeNull()
      expect(editorPrelaunchDoc.querySelector("section#lan-toa [data-realtime-reconcile-badge]")).toBeNull()
      expect(state.serviceCalls).toHaveLength(0)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it("trims bank_bin, cross-checks boundTingeeLink.bank_bin, and omits readinessReconciliationHint for crypto accounts (DOS/Give#943)", async () => {
    const setupOwner = ({
      status,
      account,
      link,
    }: {
      status: "draft" | "live"
      account: Record<string, unknown>
      link?: Record<string, unknown>[]
    }) => {
      state.calls.length = 0
      state.serviceCalls.length = 0
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") {
          return {
            data: {
              ...campaignRow(status, "give"),
              ends_at: "2030-12-31T00:00:00.000Z",
              payments_stopped_at: null,
            },
          }
        }
        if (call.target === "public_campaigns") return { data: publicTotals() }
        if (call.target === "categories") return { data: [] }
        if (call.target === "campaign_milestones") return { data: [] }
        if (call.target === "campaign_updates") return { data: [] }
        if (call.target === "receiving_accounts") return { data: [account] }
        if (call.target === "organizers") {
          return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
        }
        if (call.target === "bank_transactions") return { data: [] }
        if (call.target === "account_swap_requests") return { data: [] }
        if (call.target === "campaign_status_events") return { data: [] }
        if (call.target === "tingee_links") return { data: link ?? [] }
        return undefined
      }
    }

    try {
      vi.stubEnv("TINGEE_CLIENT_ID", "test-client")
      vi.stubEnv("TINGEE_SECRET_TOKEN", "test-secret")
      vi.stubEnv("TINGEE_ENABLED_BANKS", "970416")

      // 1. Untrimmed bank_bin on bound account + active link -> trimmed cleanly and treated as <60s ready
      setupOwner({
        status: "draft",
        account: { ...verifiedBoundAccount(" 970416 ")[0] },
        link: tingeeLinkRow("acc-1", { bankBin: " 970416 ", status: "active" }),
      })
      const trimmedDraftDoc = new Window().document
      trimmedDraftDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      expect(trimmedDraftDoc.querySelector('#readiness [data-readiness-reconciliation-hint="realtime"]')).not.toBeNull()
      expect(trimmedDraftDoc.querySelector("#readiness [data-realtime-reconcile-badge]")?.textContent).toContain(
        "Đối soát tự động <60 giây"
      )
      expect(state.serviceCalls).toHaveLength(0)

      // 2. Whitespace-only bound bank_bin -> fails closed to statement_only
      setupOwner({
        status: "draft",
        account: { ...verifiedBoundAccount("   ")[0] },
        link: tingeeLinkRow("acc-1", { bankBin: "970416", status: "active" }),
      })
      const blankBoundBinDoc = new Window().document
      blankBoundBinDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      expect(
        blankBoundBinDoc.querySelector('#readiness [data-readiness-reconciliation-hint="statement_only"]')
      ).not.toBeNull()
      expect(blankBoundBinDoc.querySelector("#readiness [data-realtime-reconcile-badge]")).toBeNull()
      expect(state.serviceCalls).toHaveLength(0)

      // 3. Mismatched/excluded boundTingeeLink.bank_bin (bound is 970416, link is 970422) -> fails closed on draft & live
      setupOwner({
        status: "draft",
        account: { ...verifiedBoundAccount("970416")[0] },
        link: tingeeLinkRow("acc-1", { bankBin: "970422", status: "active" }),
      })
      const mismatchedExcludedDraftDoc = new Window().document
      mismatchedExcludedDraftDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      expect(mismatchedExcludedDraftDoc.querySelector("#readiness [data-realtime-reconcile-badge]")).toBeNull()
      expect(
        mismatchedExcludedDraftDoc.querySelector(
          '#readiness [data-readiness-reconciliation-hint="statement_upgradeable"]'
        )
      ).not.toBeNull()
      expect(state.serviceCalls).toHaveLength(0)

      setupOwner({
        status: "live",
        account: { ...verifiedBoundAccount("970416")[0] },
        link: tingeeLinkRow("acc-1", { bankBin: "970422", status: "active" }),
      })
      const mismatchedExcludedLiveDoc = new Window().document
      mismatchedExcludedLiveDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      expect(mismatchedExcludedLiveDoc.querySelector("section#lan-toa [data-realtime-reconcile-badge]")).toBeNull()
      expect(state.serviceCalls).toHaveLength(0)

      // 3b. Mismatched boundTingeeLink.bank_bin even when both BINs are enabled, and pending link with mismatched BIN -> fail closed
      vi.stubEnv("TINGEE_ENABLED_BANKS", "970416,970422")
      setupOwner({
        status: "draft",
        account: { ...verifiedBoundAccount("970416")[0] },
        link: tingeeLinkRow("acc-1", { bankBin: "970422", status: "active" }),
      })
      const mismatchedEnabledDoc = new Window().document
      mismatchedEnabledDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      expect(mismatchedEnabledDoc.querySelector("#readiness [data-realtime-reconcile-badge]")).toBeNull()
      expect(
        mismatchedEnabledDoc.querySelector('#readiness [data-readiness-reconciliation-hint="statement_upgradeable"]')
      ).not.toBeNull()

      setupOwner({
        status: "draft",
        account: { ...verifiedBoundAccount("970416")[0] },
        link: tingeeLinkRow("acc-1", { bankBin: "970422", status: "pending" }),
      })
      const mismatchedPendingDoc = new Window().document
      mismatchedPendingDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      expect(
        mismatchedPendingDoc.querySelector('#readiness [data-readiness-reconciliation-hint="realtime_pending"]')
      ).toBeNull()
      expect(
        mismatchedPendingDoc.querySelector('#readiness [data-readiness-reconciliation-hint="statement_upgradeable"]')
      ).not.toBeNull()

      // 3c. Blank or missing boundTingeeLink.bank_bin -> fails closed (matches public-status.ts)
      setupOwner({
        status: "draft",
        account: { ...verifiedBoundAccount("970416")[0] },
        link: tingeeLinkRow("acc-1", { bankBin: "   ", status: "active" }),
      })
      const blankLinkBinDoc = new Window().document
      blankLinkBinDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      expect(blankLinkBinDoc.querySelector("#readiness [data-realtime-reconcile-badge]")).toBeNull()

      setupOwner({
        status: "draft",
        account: { ...verifiedBoundAccount("970416")[0] },
        link: [{ ...tingeeLinkRow("acc-1", { bankBin: "970416", status: "active" })[0], bank_bin: null }],
      })
      const nullLinkBinDoc = new Window().document
      nullLinkBinDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      expect(nullLinkBinDoc.querySelector("#readiness [data-realtime-reconcile-badge]")).toBeNull()
      expect(state.serviceCalls).toHaveLength(0)

      // 4. Usable verified crypto account -> omits readinessReconciliationHint completely (no 47-bank hint)
      setupOwner({
        status: "draft",
        account: {
          ...verifiedBoundAccount("970416")[0],
          channel: "crypto",
          bank_bin: null,
          account_number: null,
          account_name: null,
        },
        link: [],
      })
      const cryptoDraftDoc = new Window().document
      cryptoDraftDoc.body.innerHTML = renderToStaticMarkup(
        await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      )
      expect(cryptoDraftDoc.querySelector("#readiness")).not.toBeNull()
      expect(cryptoDraftDoc.querySelector("#readiness [data-readiness-reconciliation-hint]")).toBeNull()
      expect(cryptoDraftDoc.querySelector("#readiness [data-realtime-reconcile-badge]")).toBeNull()
      expect(cryptoDraftDoc.querySelector("#readiness")?.textContent).not.toContain("47 ngân hàng")
      expect(state.serviceCalls).toHaveLength(0)
    } finally {
      vi.unstubAllEnvs()
    }
  })
})

describe("EditCampaignPage UX Wave 3C — decluttered step-guided editor & smart auto-open disclosures (DOS/Give#1051)", () => {
  it("sequences essential launch sections open first, collapses empty optional sections & default advanced inputs, and preserves zero-JS FormData submission", async () => {
    for (const type of ["give", "back"] as const) {
      state.calls.length = 0
      state.serviceCalls.length = 0
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") {
          return {
            data: {
              ...campaignRow("draft", type),
              min_contribution: 10_000,
              stretch_goal_amount: null,
              payment_window_days: 7,
              allow_monthly: false,
              prelaunch_public: false,
              cover_media_id: null,
              cover: null,
            },
          }
        }
        if (call.target === "categories") return { data: [] }
        if (call.target === "campaign_milestones") return { data: [] }
        if (call.target === "campaign_updates") return { data: [] }
        if (call.target === "campaign_media") return { data: [] }
        if (call.target === "campaign_faqs") return { data: [] }
        if (call.target === "reward_tiers") return { data: [] }
        if (call.target === "receiving_accounts") return { data: [] }
        if (call.target === "organizers") {
          return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
        }
        if (call.target === "campaign_status_events") return { data: [] }
        return undefined
      }

      const html = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
      const win = new Window()
      const doc = win.document
      doc.body.innerHTML = html

      // 1. Core essential sections appear open and strictly before #optional-enhancements
      const orderedIds = [
        "readiness",
        "content",
        "cover-image",
        ...(type === "back" ? ["reward-tiers"] : []),
        "receiving-account",
        "status",
        "optional-enhancements",
      ]
      const positions = orderedIds.map((id) => html.indexOf(`id="${id}"`))
      for (const pos of positions) expect(pos).toBeGreaterThan(-1)
      for (let i = 1; i < positions.length; i++) {
        expect(positions[i]).toBeGreaterThan(positions[i - 1])
      }

      // 2. All optional enhancement blocks start closed on a brand-new draft with live 0/N count
      const expectedKeys = [
        "photo-gallery",
        "pitch-video",
        "milestones",
        "faqs",
        "prelaunch",
        ...(type === "give" ? ["monthly"] : []),
      ]
      const disclosures = [...doc.querySelectorAll("#optional-enhancements details[data-optional-section]")]
      expect(disclosures.map((d) => d.getAttribute("data-optional-section"))).toEqual(expectedKeys)
      for (const details of disclosures) {
        expect(details.hasAttribute("open")).toBe(false)
        // Modern Web Guidance: never place headings inside <summary>
        expect(details.querySelector("summary h1, summary h2, summary h3, summary h4")).toBeNull()
      }
      expect(doc.querySelector("[data-optional-enhancements-count]")?.textContent).toContain(
        `0/${expectedKeys.length} mục đã bật`
      )

      // 3. Advanced inputs inside #content start collapsed on defaults and submit cleanly with zero JS
      const advanced = doc.querySelector("#content details[data-content-advanced-settings]")
      expect(advanced).not.toBeNull()
      expect(advanced?.hasAttribute("open")).toBe(false)
      expect(advanced?.querySelector("summary")?.textContent).toContain("Cài đặt nâng cao (không bắt buộc)")
      expect(advanced?.querySelector("summary")?.textContent).toContain("Mặc định")
      expect(advanced?.querySelector('input#min_contribution[name="min_contribution"]')).not.toBeNull()
      if (type === "back") {
        expect(advanced?.querySelector('input#stretch_goal_amount[name="stretch_goal_amount"]')).not.toBeNull()
        expect(advanced?.querySelector('input#payment_window_days[name="payment_window_days"]')).not.toBeNull()
      } else {
        expect(advanced?.querySelector('input[name="stretch_goal_amount"]')).toBeNull()
        expect(advanced?.querySelector('input[name="payment_window_days"]')).toBeNull()
      }

      const contentForm = doc.querySelector("#content form")
      expect(contentForm).not.toBeNull()
      const fd = new win.FormData(contentForm as never)
      expect(fd.get("min_contribution")).toBe("10000")
      if (type === "back") {
        expect(fd.get("stretch_goal_amount")).toBe("")
        expect(fd.get("payment_window_days")).toBe("7")
      }

      // 4. Semantic tokens only in Wave 3C blocks (zero raw palette classes or rounded-full)
      const optionalHtml = doc.querySelector("#optional-enhancements")?.innerHTML ?? ""
      expect(optionalHtml).not.toContain("rounded-full")
      expect(optionalHtml).not.toMatch(
        /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow)-/
      )
    }
  })

  it("auto-opens populated or degraded optional sections and customized/invalid advanced settings", async () => {
    // 1. Populated give draft: every populated optional section auto-opens with live counts; customized min_contribution auto-opens advanced settings
    state.calls.length = 0
    state.serviceCalls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: {
            ...campaignRow("draft", "give"),
            min_contribution: 50_000,
            allow_monthly: true,
            prelaunch_public: true,
          },
        }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") {
        return {
          data: [
            {
              id: MILESTONE_1,
              campaign_id: CAMPAIGN,
              title: "Đợt 1",
              description: null,
              target_amount: 5_000_000,
              unlock_note: null,
              sort_order: 0,
            },
          ],
        }
      }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "campaign_media") {
        const isYoutube = call.ops.some((entry) => entry[0] === "eq" && entry[1] === "kind" && entry[2] === "youtube")
        if (isYoutube) {
          return { data: [{ id: "yt-1", youtube_id: "dQw4w9WgXcQ", alt: "Video giới thiệu" }] }
        }
        return {
          data: [
            {
              id: "55555555-5555-4555-8555-555555555551",
              campaign_id: CAMPAIGN,
              kind: "image",
              storage_path: `campaigns/${CAMPAIGN}/55555555-5555-4555-8555-555555555551.webp`,
              alt: "Ảnh 1",
              sort_order: 1,
              created_at: "2026-11-01T00:00:00.000Z",
            },
            {
              id: "55555555-5555-4555-8555-555555555552",
              campaign_id: CAMPAIGN,
              kind: "image",
              storage_path: `campaigns/${CAMPAIGN}/55555555-5555-4555-8555-555555555552.webp`,
              alt: "Ảnh 2",
              sort_order: 2,
              created_at: "2026-11-02T00:00:00.000Z",
            },
          ],
        }
      }
      if (call.target === "campaign_faqs") {
        return {
          data: [
            {
              id: "faq-1",
              campaign_id: CAMPAIGN,
              question: "Tiền đi về đâu?",
              answer: "Đi thẳng tài khoản nhận.",
              position: 0,
              created_at: "2026-11-01T00:00:00.000Z",
              updated_at: "2026-11-01T00:00:00.000Z",
            },
          ],
        }
      }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "organizers") {
        return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
      }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }
    state.serviceHandler = (call) =>
      call.target === "rpc:campaign_plan_supporters"
        ? { data: [{ display_name: "Chị Lan", is_anonymous: false, since: "2026-11-02T03:00:00.000Z" }] }
        : undefined

    const populatedDoc = new Window().document
    populatedDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )

    expect(populatedDoc.querySelector("[data-optional-enhancements-count]")?.textContent).toContain("6/6 mục đã bật")
    for (const key of ["photo-gallery", "pitch-video", "milestones", "faqs", "prelaunch", "monthly"]) {
      const details = populatedDoc.querySelector(`details[data-optional-section="${key}"]`)
      expect(details?.hasAttribute("open")).toBe(true)
    }
    expect(populatedDoc.querySelector('details[data-optional-section="photo-gallery"] summary')?.textContent).toContain(
      "2 ảnh"
    )
    expect(populatedDoc.querySelector('details[data-optional-section="pitch-video"] summary')?.textContent).toContain(
      "Đã gắn video"
    )
    expect(populatedDoc.querySelector('details[data-optional-section="milestones"] summary')?.textContent).toContain(
      "1 mốc"
    )
    expect(populatedDoc.querySelector('details[data-optional-section="faqs"] summary')?.textContent).toContain(
      "1 câu hỏi"
    )
    expect(populatedDoc.querySelector('details[data-optional-section="prelaunch"] summary')?.textContent).toContain(
      "Đang bật"
    )
    expect(populatedDoc.querySelector('details[data-optional-section="monthly"] summary')?.textContent).toContain(
      "Đang bật · 1 người"
    )

    const advancedCustomized = populatedDoc.querySelector("#content details[data-content-advanced-settings]")
    expect(advancedCustomized?.hasAttribute("open")).toBe(true)
    expect(advancedCustomized?.querySelector("summary")?.textContent).toContain("Đã tùy chỉnh")

    // 2. Back campaign with invalid stretch_goal_amount <= goal_amount: auto-opens advanced settings so Readiness #stretch_goal_amount jump lands on an open field
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: {
            ...campaignRow("draft", "back"),
            min_contribution: 10_000,
            goal_amount: 50_000_000,
            stretch_goal_amount: 40_000_000,
            payment_window_days: 7,
          },
        }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "campaign_media") return { data: [] }
      if (call.target === "campaign_faqs") return { data: [] }
      if (call.target === "reward_tiers") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "organizers") {
        return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
      }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }
    const invalidStretchDoc = new Window().document
    invalidStretchDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )
    expect(invalidStretchDoc.querySelector('#readiness a[href="#stretch_goal_amount"]')).not.toBeNull()
    const stretchAdvanced = invalidStretchDoc.querySelector("#content details[data-content-advanced-settings]")
    expect(stretchAdvanced?.hasAttribute("open")).toBe(true)
    expect(stretchAdvanced?.querySelector("#stretch_goal_amount")).not.toBeNull()

    // 3. Degraded media/FAQ reads auto-open the failed disclosures so danger Callouts stay visible without inflating populated count
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: {
            ...campaignRow("draft", "give"),
            min_contribution: 10_000,
            allow_monthly: false,
            prelaunch_public: false,
          },
        }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "campaign_media") return { error: { code: "57014", message: "timeout" } }
      if (call.target === "campaign_faqs") return { error: { code: "57014", message: "timeout" } }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "organizers") {
        return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
      }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }
    const degradedDoc = new Window().document
    degradedDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )
    expect(degradedDoc.querySelector("[data-optional-enhancements-count]")?.textContent).toContain("0/6 mục đã bật")
    expect(degradedDoc.querySelector('details[data-optional-section="photo-gallery"]')?.hasAttribute("open")).toBe(true)
    expect(degradedDoc.querySelector('details[data-optional-section="pitch-video"]')?.hasAttribute("open")).toBe(true)
    expect(degradedDoc.querySelector('details[data-optional-section="faqs"]')?.hasAttribute("open")).toBe(true)
    expect(degradedDoc.querySelector('details[data-optional-section="milestones"]')?.hasAttribute("open")).toBe(false)
    expect(degradedDoc.querySelector('details[data-optional-section="prelaunch"]')?.hasAttribute("open")).toBe(false)
    expect(degradedDoc.querySelector('details[data-optional-section="monthly"]')?.hasAttribute("open")).toBe(false)
  })

  it("preserves #264 co-organizer isolation across grouped optional disclosures and keeps CampaignReadinessCard jump links valid", async () => {
    const OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    state.calls.length = 0
    state.serviceCalls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: {
            ...campaignRow("draft", "give"),
            organizer_id: OWNER,
            category_id: null,
            summary: "",
            min_contribution: 10_000,
            allow_monthly: true,
            prelaunch_public: false,
            cover_media_id: null,
            cover: null,
          },
        }
      }
      if (call.target === "rpc:my_campaign_roles") {
        return { data: [{ campaign_id: CAMPAIGN, role: "editor" }] }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "campaign_media") return { data: [] }
      if (call.target === "campaign_faqs") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))

    // Strictly hides owner-only receiving account and monthly disclosure even when allow_monthly=true
    expect(doc.querySelector("#receiving-account")).toBeNull()
    expect(doc.querySelector("#monthly")).toBeNull()
    expect(doc.querySelector('details[data-optional-section="monthly"]')).toBeNull()
    expect(doc.querySelector("[data-optional-enhancements-count]")?.textContent).toContain("0/5 mục đã bật")
    expect(state.calls.some((c) => c.target === "receiving_accounts")).toBe(false)
    expect(state.serviceCalls).toHaveLength(0)

    // Every readiness jump link resolves to a live DOM target outside any closed <details>
    const jumpLinks = [...doc.querySelectorAll('#readiness a[href^="#"]')]
    expect(jumpLinks.length).toBeGreaterThan(0)
    for (const link of jumpLinks) {
      const href = link.getAttribute("href")!
      const target = doc.querySelector(href)
      expect(target).not.toBeNull()
      const closedAncestor = target?.closest("details:not([open])")
      expect(closedAncestor).toBeNull()
    }
  })
})

describe("EditCampaignPage Decree 13 PII guards on summary, story, milestone unlock_note & UpdateFields non-duplication (Give v91B, DOS/Give#1261)", () => {
  function setTextareaValue(textarea: HTMLTextAreaElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
    if (setter) {
      setter.call(textarea, value)
    } else {
      textarea.value = value
    }
    textarea.dispatchEvent(new Event("input", { bubbles: true }))
    textarea.dispatchEvent(new Event("change", { bubbles: true }))
  }

  it("guards campaign summary, debounced story, and add/edit milestone unlock_note while keeping forms unblocked", async () => {
    vi.useFakeTimers()
    globalThis.IS_REACT_ACT_ENVIRONMENT = true

    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return { data: { ...campaignRow("draft", "give"), cover_media_id: null } }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") {
        return {
          data: [
            {
              id: MILESTONE_1,
              campaign_id: CAMPAIGN,
              title: "Mua vật liệu",
              description: "Đợt 1",
              target_amount: 3_000_000,
              unlock_note: "Đăng ảnh hóa đơn công khai",
              sort_order: 0,
            },
          ],
        }
      }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "organizers") {
        return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
      }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)

    try {
      const pageElement = await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      await act(async () => {
        root.render(pageElement)
      })

      // 1. Campaign summary
      const summary = container.querySelector<HTMLTextAreaElement>('textarea#summary[name="summary"]')!
      expect(summary).not.toBeNull()
      expect(summary.getAttribute("aria-describedby")).toBe("summary_hint")
      expect(container.querySelector("#summary_pii_warning")).toBeNull()

      act(() => {
        setTextareaValue(summary, "Liên hệ 0912345678 để hỗ trợ")
      })
      const summaryWarning = container.querySelector("#summary_pii_warning")!
      expect(summaryWarning).not.toBeNull()
      expect(summaryWarning.parentElement?.getAttribute("role")).toBe("status")
      expect(summaryWarning.parentElement?.getAttribute("aria-live")).toBe("polite")
      expect(summaryWarning.textContent).toContain("Số điện thoại")
      expect(summaryWarning.textContent).toContain("tóm tắt công khai của chiến dịch")
      expect(summary.getAttribute("aria-describedby")).toBe("summary_hint summary_pii_warning")
      expect(new FormData(summary.closest("form")!).get("summary")).toBe("Liên hệ 0912345678 để hỗ trợ")

      // 2. Campaign story (debounced MarkdownEditorField)
      const story = container.querySelector<HTMLTextAreaElement>('textarea#story[name="story"]')!
      expect(story).not.toBeNull()
      expect(story.getAttribute("aria-describedby")).toBe("story_hint")
      expect(container.querySelector("#story_pii_warning")).toBeNull()

      act(() => {
        setTextareaValue(story, "Gửi hóa đơn về organizer@example.com hoặc STK 19034567890123.")
      })
      // Still debounced synchronously before 200 ms.
      expect(container.querySelector("#story_pii_warning")).toBeNull()

      act(() => {
        vi.advanceTimersByTime(200)
      })
      const storyWarning = container.querySelector("#story_pii_warning")!
      expect(storyWarning).not.toBeNull()
      expect(storyWarning.parentElement?.getAttribute("role")).toBe("status")
      expect(storyWarning.parentElement?.getAttribute("aria-live")).toBe("polite")
      expect(storyWarning.textContent).toContain("Địa chỉ email")
      expect(storyWarning.textContent).toContain("Số tài khoản ngân hàng")
      expect(storyWarning.textContent).toContain("câu chuyện công khai của chiến dịch")
      expect(story.getAttribute("aria-describedby")).toBe("story_hint story_pii_warning")
      expect(new FormData(story.closest("form")!).get("story")).toContain("organizer@example.com")

      // 3. Milestone unlock_note (both add-milestone and edit-milestone forms)
      const addUnlock = container.querySelector<HTMLTextAreaElement>(
        '#milestones textarea#milestone_unlock_note[name="unlock_note"]'
      )!
      expect(addUnlock.getAttribute("aria-describedby")).toBe("milestone_unlock_note_hint")
      act(() => {
        setTextareaValue(addUnlock, "CCCD 001203045678 đại diện nhận quỹ")
      })
      const addUnlockWarning = container.querySelector("#milestone_unlock_note_pii_warning")!
      expect(addUnlockWarning).not.toBeNull()
      expect(addUnlockWarning.textContent).toContain("Số CCCD / CMND")
      expect(addUnlockWarning.textContent).toContain("ghi chú đạt mốc công khai trên trang chiến dịch")
      expect(addUnlock.getAttribute("aria-describedby")).toBe(
        "milestone_unlock_note_hint milestone_unlock_note_pii_warning"
      )
      expect(new FormData(addUnlock.closest("form")!).get("unlock_note")).toBe("CCCD 001203045678 đại diện nhận quỹ")

      const editUnlock = container.querySelector<HTMLTextAreaElement>(
        `#milestones textarea#milestone_${MILESTONE_1}_unlock_note[name="unlock_note"]`
      )!
      expect(editUnlock.getAttribute("aria-describedby")).toBe(`milestone_${MILESTONE_1}_unlock_note_hint`)
      act(() => {
        setTextareaValue(editUnlock, "Gọi 0987654321 khi hoàn tất")
      })
      const editUnlockWarning = container.querySelector(`#milestone_${MILESTONE_1}_unlock_note_pii_warning`)!
      expect(editUnlockWarning).not.toBeNull()
      expect(editUnlockWarning.textContent).toContain("Số điện thoại")
      expect(editUnlock.getAttribute("aria-describedby")).toBe(
        `milestone_${MILESTONE_1}_unlock_note_hint milestone_${MILESTONE_1}_unlock_note_pii_warning`
      )
    } finally {
      vi.useRealTimers()
      act(() => root.unmount())
      container.remove()
    }
  })

  it("does NOT duplicate PII warnings on UpdateFields (UpdateQuickAssist remains the sole PII guard)", async () => {
    vi.useFakeTimers()
    globalThis.IS_REACT_ACT_ENVIRONMENT = true

    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return { data: { ...campaignRow("live", "give"), cover_media_id: null } }
      }
      if (call.target === "public_campaigns") return { data: publicTotals() }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") {
        return {
          data: [
            {
              id: UPDATE_DRAFT,
              campaign_id: CAMPAIGN,
              title: "Bản nháp cập nhật",
              body: "Nội dung sạch",
              visibility: "public" as const,
              published_at: null,
              created_at: "2026-11-18T08:00:00.000Z",
            },
          ],
        }
      }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)

    try {
      const pageElement = await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      await act(async () => {
        root.render(pageElement)
      })

      const updatesSection = container.querySelector("#updates")!
      const newUpdateBody = updatesSection.querySelector<HTMLTextAreaElement>("#update_body")!
      const draftUpdateBody = updatesSection.querySelector<HTMLTextAreaElement>(`#update_${UPDATE_DRAFT}_body`)!

      act(() => {
        setTextareaValue(newUpdateBody, "Liên hệ SĐT 0912345678")
        setTextareaValue(draftUpdateBody, "Email an@example.com")
        vi.advanceTimersByTime(300)
      })

      // UpdateQuickAssist renders its own warnings on both new and draft forms, while MarkdownEditorField adds ZERO duplicate warnings.
      expect(updatesSection.querySelectorAll('[data-update-pii-warning="true"]')).toHaveLength(2)
      expect(updatesSection.querySelectorAll('[data-public-pii-warning="true"]')).toHaveLength(0)
      expect(newUpdateBody.getAttribute("aria-describedby")).toBe("update_body_hint")
      expect(draftUpdateBody.getAttribute("aria-describedby")).toBe(`update_${UPDATE_DRAFT}_body_hint`)
    } finally {
      vi.useRealTimers()
      act(() => root.unmount())
      container.remove()
    }
  })
})

describe("EditCampaignPage Decree 13 PII guards on public <input> fields (Give v94D, DOS/Give#1298)", () => {
  function setInputValue(input: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
    if (setter) {
      setter.call(input, value)
    } else {
      input.value = value
    }
    input.dispatchEvent(new Event("input", { bubbles: true }))
    input.dispatchEvent(new Event("change", { bubbles: true }))
  }

  it("guards campaign title, beneficiary_name, beneficiary_relation, and add/edit milestone title & description without blocking submission", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true

    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return { data: { ...campaignRow("draft", "give"), cover_media_id: null } }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") {
        return {
          data: [
            {
              id: MILESTONE_1,
              campaign_id: CAMPAIGN,
              title: "Mua vật liệu",
              description: "Đợt 1",
              target_amount: 3_000_000,
              unlock_note: "Đăng ảnh hóa đơn công khai",
              sort_order: 0,
            },
          ],
        }
      }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "organizers") {
        return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
      }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)

    try {
      const pageElement = await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      await act(async () => {
        root.render(pageElement)
      })

      const cases: Array<{
        selector: string
        fieldName: string
        warningId: string
        surfaceLabel: string
        sample: string
        rawToken: string
        expectedLabel: string
        cleanValue: string
      }> = [
        {
          selector: 'input#title[name="title"]',
          fieldName: "title",
          warningId: "title_pii_warning",
          surfaceLabel: "tiêu đề công khai của chiến dịch",
          sample: "Hỗ trợ vùng cao - gọi 0912345678",
          rawToken: "0912345678",
          expectedLabel: "Số điện thoại",
          cleanValue: "Hỗ trợ điểm trường vùng cao",
        },
        {
          selector: 'input#beneficiary_name[name="beneficiary_name"]',
          fieldName: "beneficiary_name",
          warningId: "beneficiary_name_pii_warning",
          surfaceLabel: "tên người thụ hưởng công khai trên trang chiến dịch",
          sample: "Nguyễn Văn A CCCD 001203045678",
          rawToken: "001203045678",
          expectedLabel: "Số CCCD / CMND",
          cleanValue: "Học sinh xã Mường Lát",
        },
        {
          selector: 'input#beneficiary_relation[name="beneficiary_relation"]',
          fieldName: "beneficiary_relation",
          warningId: "beneficiary_relation_pii_warning",
          surfaceLabel: "thông tin quan hệ người thụ hưởng công khai trên trang chiến dịch",
          sample: "Liên hệ an.tran@example.com",
          rawToken: "an.tran@example.com",
          expectedLabel: "Địa chỉ email",
          cleanValue: "Cộng đồng địa phương",
        },
        {
          selector: '#milestones input#milestone_title[name="title"]',
          fieldName: "title",
          warningId: "milestone_title_pii_warning",
          surfaceLabel: "tên mốc công khai trên trang chiến dịch",
          sample: "Đợt 1 STK 19034567890123",
          rawToken: "19034567890123",
          expectedLabel: "Số tài khoản ngân hàng",
          cleanValue: "Mua xi măng đợt 1",
        },
        {
          selector: '#milestones input#milestone_description[name="description"]',
          fieldName: "description",
          warningId: "milestone_description_pii_warning",
          surfaceLabel: "mô tả mốc công khai trên trang chiến dịch",
          sample: "Gọi 0987654321 để xác nhận giao hàng",
          rawToken: "0987654321",
          expectedLabel: "Số điện thoại",
          cleanValue: "Bàn giao tại UBND xã",
        },
        {
          selector: `#milestones input#milestone_${MILESTONE_1}_title[name="title"]`,
          fieldName: "title",
          warningId: `milestone_${MILESTONE_1}_title_pii_warning`,
          surfaceLabel: "tên mốc công khai trên trang chiến dịch",
          sample: "Mua vật liệu liên hệ 0912345678",
          rawToken: "0912345678",
          expectedLabel: "Số điện thoại",
          cleanValue: "Mua vật liệu xây dựng",
        },
        {
          selector: `#milestones input#milestone_${MILESTONE_1}_description[name="description"]`,
          fieldName: "description",
          warningId: `milestone_${MILESTONE_1}_description_pii_warning`,
          surfaceLabel: "mô tả mốc công khai trên trang chiến dịch",
          sample: "Hóa đơn gửi về bill@example.vn",
          rawToken: "bill@example.vn",
          expectedLabel: "Địa chỉ email",
          cleanValue: "Đợt 1 - bàn giao trường học",
        },
      ]

      for (const testCase of cases) {
        const input = container.querySelector<HTMLInputElement>(testCase.selector)!
        expect(input).not.toBeNull()
        expect(container.querySelector(`#${testCase.warningId}`)).toBeNull()
        expect(input.hasAttribute("aria-invalid")).toBe(false)

        act(() => {
          setInputValue(input, testCase.sample)
        })

        const warning = container.querySelector(`#${testCase.warningId}`)!
        expect(warning).not.toBeNull()
        expect(warning.parentElement?.getAttribute("role")).toBe("status")
        expect(warning.parentElement?.getAttribute("aria-live")).toBe("polite")
        expect(warning.textContent).toContain(testCase.expectedLabel)
        expect(warning.textContent).toContain(testCase.surfaceLabel)
        expect(warning.textContent).toContain("Nghị định 13/2023/NĐ-CP")
        expect(warning.textContent).not.toContain(testCase.rawToken)
        expect(input.hasAttribute("aria-invalid")).toBe(false)
        expect(input.getAttribute("aria-describedby")).toBe(testCase.warningId)
        expect(new FormData(input.closest("form")!).get(testCase.fieldName)).toBe(testCase.sample)

        act(() => {
          setInputValue(input, testCase.cleanValue)
        })
        expect(container.querySelector(`#${testCase.warningId}`)).toBeNull()
        expect(input.getAttribute("aria-describedby")).toBeNull()
      }
    } finally {
      act(() => root.unmount())
      container.remove()
    }
  })

  it("does not emit PII warnings on locked read-only campaign inputs when status is non-editable", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: {
            ...campaignRow("live", "give"),
            title: "Chiến dịch liên hệ 0912345678",
            beneficiary_name: "CCCD 001203045678",
            beneficiary_relation: "email@example.com",
          },
        }
      }
      if (call.target === "public_campaigns") return { data: publicTotals() }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))

    const fieldset = doc.querySelector("#content fieldset")!
    expect(fieldset.hasAttribute("disabled")).toBe(true)
    expect(doc.querySelector("#content #title_pii_warning")).toBeNull()
    expect(doc.querySelector("#content #beneficiary_name_pii_warning")).toBeNull()
    expect(doc.querySelector("#content #beneficiary_relation_pii_warning")).toBeNull()
    expect(doc.querySelector('#content input#title[name="title"]')?.getAttribute("value")).toBe(
      "Chiến dịch liên hệ 0912345678"
    )
  })

  it("guards cover alt and youtube_alt inputs on editable campaigns without echoing raw PII, setting aria-invalid, or blocking submission, and stays silent when locked (Give v95D, DOS/Give#1312)", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true

    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return { data: { ...campaignRow("draft", "give"), cover_media_id: null } }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "organizers") {
        return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
      }
      if (call.target === "campaign_media") {
        return { data: [{ id: "yt-1", youtube_id: "dQw4w9WgXcQ", alt: "Video khảo sát" }] }
      }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)

    try {
      const pageElement = await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
      await act(async () => {
        root.render(pageElement)
      })

      const secondaryCases = [
        {
          selector: '#cover-image input#alt[name="alt"]',
          warningId: "cover_alt_pii_warning",
          surfaceLabel: "mô tả ảnh bìa công khai trên trang chiến dịch",
          sample: "Ảnh khảo sát - gọi 0912345678",
          rawToken: "0912345678",
          expectedLabel: "Số điện thoại",
          cleanValue: "Ảnh lớp học tại điểm trường",
        },
        {
          selector: '#pitch-video input#youtube_alt[name="alt"]',
          warningId: "youtube_alt_pii_warning",
          surfaceLabel: "mô tả video giới thiệu công khai trên trang chiến dịch",
          sample: "Liên hệ video@example.com hoặc CCCD 001203045678",
          rawToken: "001203045678",
          expectedLabel: "Số CCCD / CMND",
          cleanValue: "Video giới thiệu dự án xây lớp học",
        },
      ] as const

      for (const testCase of secondaryCases) {
        const input = container.querySelector<HTMLInputElement>(testCase.selector)!
        expect(input).not.toBeNull()
        expect(container.querySelector(`#${testCase.warningId}`)).toBeNull()
        expect(input.hasAttribute("aria-invalid")).toBe(false)

        act(() => {
          setInputValue(input, testCase.sample)
        })

        const warning = container.querySelector(`#${testCase.warningId}`)!
        expect(warning).not.toBeNull()
        expect(warning.parentElement?.getAttribute("role")).toBe("status")
        expect(warning.parentElement?.getAttribute("aria-live")).toBe("polite")
        expect(warning.textContent).toContain(testCase.expectedLabel)
        expect(warning.textContent).toContain(testCase.surfaceLabel)
        expect(warning.textContent).toContain("Nghị định 13/2023/NĐ-CP")
        expect(warning.textContent).not.toContain(testCase.rawToken)
        expect(input.hasAttribute("aria-invalid")).toBe(false)
        expect(input.getAttribute("aria-describedby")).toBe(testCase.warningId)
        expect(new FormData(input.closest("form")!).get("alt")).toBe(testCase.sample)

        act(() => {
          setInputValue(input, testCase.cleanValue)
        })
        expect(container.querySelector(`#${testCase.warningId}`)).toBeNull()
        expect(input.getAttribute("aria-describedby")).toBeNull()
      }
    } finally {
      act(() => root.unmount())
      container.remove()
    }

    // Editable draft with prefilled PII in saved youtube_alt flags #youtube_alt_pii_warning in SSR without echoing raw PII
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("draft", "give") }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "campaign_media") {
        return { data: [{ id: "yt-1", youtube_id: "dQw4w9WgXcQ", alt: "Video gọi 0912345678" }] }
      }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const prefilledDraftDoc = new Window().document
    prefilledDraftDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )
    const prefilledYoutubeInput = prefilledDraftDoc.querySelector('#pitch-video input#youtube_alt[name="alt"]')!
    expect(prefilledYoutubeInput.hasAttribute("aria-invalid")).toBe(false)
    expect(prefilledYoutubeInput.getAttribute("aria-describedby")).toBe("youtube_alt_pii_warning")
    const prefilledYoutubeWarning = prefilledDraftDoc.querySelector("#pitch-video #youtube_alt_pii_warning")!
    expect(prefilledYoutubeWarning).not.toBeNull()
    expect(prefilledYoutubeWarning.textContent).toContain("Số điện thoại")
    expect(prefilledYoutubeWarning.textContent).not.toContain("0912345678")

    // Locked campaign with PII in saved youtube_alt renders read-only summary with zero editable inputs or PII warnings
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("live", "give") }
      if (call.target === "public_campaigns") return { data: publicTotals() }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "campaign_media") {
        return { data: [{ id: "yt-1", youtube_id: "dQw4w9WgXcQ", alt: "Video gọi 0912345678" }] }
      }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const lockedDoc = new Window().document
    lockedDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )
    expect(lockedDoc.querySelector("#cover-image #cover_alt_pii_warning")).toBeNull()
    expect(lockedDoc.querySelector("#pitch-video #youtube_alt_pii_warning")).toBeNull()
    expect(lockedDoc.querySelector('#cover-image input[name="alt"]')).toBeNull()
    expect(lockedDoc.querySelector('#pitch-video input[name="alt"]')).toBeNull()
  })
})

describe("EditCampaignPage mobile Badge wrap + min-w-0 (DOS/Give#1358)", () => {
  function assertWrappedSmBadge(
    el: { className: string; parentElement?: { className: string } | null } | undefined | null
  ) {
    expect(el).toBeDefined()
    expect(el).not.toBeNull()
    const classes = el!.className.split(/\s+/)
    expect(classes).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(classes).not.toContain("whitespace-nowrap")
  }

  it("wraps editor role, advanced settings, optional disclosure summary, and update badges inside min-w-0 flex-wrap containers", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: {
            ...campaignRow("draft", "give"),
            organizer_id: "99999999-9999-4999-8999-999999999999",
            prelaunch_public: true,
            allow_monthly: true,
          },
        }
      }
      if (call.target === "rpc:my_campaign_roles") {
        return { data: [{ campaign_id: CAMPAIGN, role: "editor" }] }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") {
        return {
          data: [
            {
              id: MILESTONE_1,
              campaign_id: CAMPAIGN,
              title: "Mốc 1",
              description: null,
              target_amount: 3_000_000,
              unlock_note: null,
              sort_order: 0,
            },
          ],
        }
      }
      if (call.target === "campaign_updates") {
        return {
          data: [
            {
              id: UPDATE_DRAFT,
              campaign_id: CAMPAIGN,
              title: "Bản nháp cập nhật",
              body: "Nội dung sạch",
              visibility: "public" as const,
              published_at: null,
              created_at: "2026-11-18T08:00:00.000Z",
            },
          ],
        }
      }
      if (call.target === "campaign_media") {
        return { data: [{ id: "yt-1", youtube_id: "dQw4w9WgXcQ", alt: null }] }
      }
      if (call.target === "campaign_faqs") {
        return { data: [{ id: "faq-1", question: "Hỏi?", answer: "Đáp.", sort_order: 0 }] }
      }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))

    for (const label of ["Đồng tổ chức", "Đã tùy chỉnh", "Đã gắn video", "1 mốc", "1 câu hỏi", "Đang bật"]) {
      const badge = Array.from(doc.querySelectorAll("span.rounded.font-semibold")).find(
        (el) => el.textContent?.trim() === label
      )
      assertWrappedSmBadge(badge)
    }

    for (const label of ["Bản nháp", "Công khai"]) {
      const badge = Array.from(doc.querySelectorAll("#updates span.rounded.font-semibold")).find(
        (el) => el.textContent?.trim() === label
      )
      assertWrappedSmBadge(badge)
    }

    const optionalCountBadge = doc.querySelector("[data-optional-enhancements-count]")
    assertWrappedSmBadge(optionalCountBadge)
    expect(optionalCountBadge!.parentElement?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
    )

    const advancedSummary = doc.querySelector("[data-content-advanced-settings] > summary")
    expect(advancedSummary?.className.split(/\s+/)).toEqual(expect.arrayContaining(["flex", "min-w-0", "flex-wrap"]))

    const optionalSummary = doc.querySelector('[data-optional-section="milestones"] > summary')
    expect(optionalSummary?.className.split(/\s+/)).toEqual(expect.arrayContaining(["flex", "min-w-0", "flex-wrap"]))
  })
})

describe("EditCampaignPage OrganizerSocialDigestCard visibility & #264 isolation (Give v104E — DOS/Give#1428)", () => {
  it("renders OrganizerSocialDigestCard for live/settling/succeeded/closed campaigns, hides on draft/in_review/changes_requested, and preserves #264 co-organizer query isolation", async () => {
    // 1. Owner on live campaign sees the digest card with verified totals and zero bank/legal leaks
    for (const status of ["live", "settling", "succeeded", "closed"] as const) {
      state.calls.length = 0
      state.serviceCalls.length = 0
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") {
          return {
            data: {
              ...campaignRow(status, "give"),
              title: "Xây điểm trường Bản Mây 0912345678",
              ends_at: "2030-12-31T00:00:00.000Z",
              payments_stopped_at: null,
            },
          }
        }
        if (call.target === "public_campaigns") {
          return {
            data: {
              id: CAMPAIGN,
              type: "give",
              asset: "VND",
              goal_amount: 10_000_000,
              pledged_amount: 0,
              paid_amount: 5_000_000,
              disbursable_amount: 5_000_000,
              disbursed_amount: 2_000_000,
              refunded_amount: 0,
              unexplained_out_amount: 0,
              unexplained_out_count: 0,
              supporters_count: 18,
              other_in_amount: 0,
              refund_owed_amount: 0,
              backers_count: 0,
              payments_stopped_at: null,
              payments_stopped_note: null,
              own_transfer_amount: 0,
            },
          }
        }
        if (call.target === "categories") return { data: [] }
        if (call.target === "campaign_milestones") return { data: [] }
        if (call.target === "campaign_updates") return { data: [] }
        if (call.target === "receiving_accounts") return { data: accountWithDisabledBinding() }
        if (call.target === "organizers") {
          return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
        }
        if (call.target === "bank_transactions") return { data: [] }
        if (call.target === "account_swap_requests") return { data: [] }
        if (call.target === "campaign_status_events") return { data: [] }
        return undefined
      }

      const doc = new Window().document
      doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
      const card = doc.querySelector("details[data-organizer-social-digest]")
      expect(card, status).not.toBeNull()
      expect(card?.hasAttribute("open")).toBe(false)
      const previewText = card?.querySelector("[data-digest-preview]")?.textContent ?? ""
      expect(previewText).toContain("https://give.vn/chien-dich/chien-dich-a/sao-ke")
      expect(previewText).toContain("Kiểm tra độ tin cậy tại give.vn/kiem-tra")
      expect(previewText).toContain("2.000.000")
      expect(previewText).not.toContain("0912345678")
      expect(previewText).not.toContain("0011012345678")
      expect(previewText).not.toContain("NGUYEN THI DAO")
      expect(doc.querySelectorAll(".card .card")).toHaveLength(0)
    }

    // 2. Hidden on draft, in_review, changes_requested, approved, suspended, cancelled
    for (const status of ["draft", "in_review", "changes_requested", "approved", "suspended", "cancelled"] as const) {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: campaignRow(status, "give") }
        if (call.target === "categories") return { data: [] }
        if (call.target === "campaign_milestones") return { data: [] }
        if (call.target === "campaign_updates") return { data: [] }
        if (call.target === "receiving_accounts") return { data: [] }
        if (call.target === "campaign_status_events") return { data: [] }
        return undefined
      }
      const doc = new Window().document
      doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
      expect(doc.querySelector("details[data-organizer-social-digest]"), status).toBeNull()
    }

    // 3. #264 co-organizer editor on live campaign gets the card with ZERO public_campaigns or account queries
    const OTHER_OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    state.calls.length = 0
    state.serviceCalls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: {
            ...campaignRow("live", "give"),
            organizer_id: OTHER_OWNER,
            ends_at: "2030-12-31T00:00:00.000Z",
            payments_stopped_at: null,
          },
        }
      }
      if (call.target === "rpc:my_campaign_roles") {
        return { data: [{ campaign_id: CAMPAIGN, role: "editor" }] }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const editorDoc = new Window().document
    editorDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )
    const editorCard = editorDoc.querySelector("details[data-organizer-social-digest]")
    expect(editorCard).not.toBeNull()
    expect(editorCard?.querySelector("[data-digest-co-organizer-badge]")?.textContent?.trim()).toBe("Đồng tổ chức")
    const editorPreview = editorCard?.querySelector("[data-digest-preview]")?.textContent ?? ""
    expect(editorPreview).not.toMatch(/(?<!\d)0[\s\u00a0]₫/)
    expect(editorPreview).toContain("https://give.vn/chien-dich/chien-dich-a/sao-ke")
    expect(state.calls.some((c) => c.target === "public_campaigns")).toBe(false)
    expect(state.calls.some((c) => c.target === "receiving_accounts")).toBe(false)
    expect(state.serviceCalls).toHaveLength(0)

    // 4. Owner with unexplained outflows (>0) discloses unexplained amount honestly and never claims "kèm chứng từ"
    state.calls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: {
            ...campaignRow("live", "give"),
            ends_at: "2030-12-31T00:00:00.000Z",
            payments_stopped_at: null,
          },
        }
      }
      if (call.target === "public_campaigns") {
        return {
          data: {
            id: CAMPAIGN,
            type: "give",
            asset: "VND",
            goal_amount: 10_000_000,
            pledged_amount: 0,
            paid_amount: 5_000_000,
            disbursable_amount: 5_000_000,
            disbursed_amount: 3_000_000,
            refunded_amount: 0,
            unexplained_out_amount: 1_500_000,
            unexplained_out_count: 2,
            supporters_count: 18,
            other_in_amount: 0,
            refund_owed_amount: 0,
            backers_count: 0,
            payments_stopped_at: null,
            payments_stopped_note: null,
            own_transfer_amount: 0,
          },
        }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: accountWithDisabledBinding() }
      if (call.target === "organizers") {
        return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
      }
      if (call.target === "bank_transactions") return { data: [] }
      if (call.target === "account_swap_requests") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const unexplainedDoc = new Window().document
    unexplainedDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )
    const unexplainedPreview =
      unexplainedDoc.querySelector("details[data-organizer-social-digest] [data-digest-preview]")?.textContent ?? ""
    const normalizedUnexplained = unexplainedPreview.replace(/\u00a0/g, " ")
    expect(normalizedUnexplained).toContain("Đã chi theo sao kê: 3.000.000 ₫ (trong đó 1.500.000 ₫ chưa giải trình)")
    expect(normalizedUnexplained).not.toContain("kèm chứng từ")
  })
})

describe("EditCampaignPage OrganizerFaqReplyKit visibility & #264 isolation (Give v106D, DOS/Give#1449)", () => {
  it("renders collapsed OrganizerFaqReplyKit for public live/settling/succeeded/closed campaigns, hides on non-public/PII slugs, and preserves #264 co-organizer isolation with zero extra queries", async () => {
    for (const status of ["live", "settling", "succeeded", "closed"] as const) {
      state.calls.length = 0
      state.serviceCalls.length = 0
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") {
          return {
            data: {
              ...campaignRow(status, "give"),
              title: "Xây điểm trường Bản Mây (0901) 234 567",
              ends_at: "2030-12-31T00:00:00.000Z",
              payments_stopped_at: null,
            },
          }
        }
        if (call.target === "public_campaigns") return { data: publicTotals() }
        if (call.target === "categories") return { data: [] }
        if (call.target === "campaign_milestones") return { data: [] }
        if (call.target === "campaign_updates") return { data: [] }
        if (call.target === "receiving_accounts") return { data: accountWithDisabledBinding() }
        if (call.target === "organizers") {
          return { data: { legal_name: "Nguyễn Thị Đào", verification_status: "verified" } }
        }
        if (call.target === "bank_transactions") return { data: [] }
        if (call.target === "account_swap_requests") return { data: [] }
        if (call.target === "campaign_status_events") return { data: [] }
        return undefined
      }

      const doc = new Window().document
      doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
      const kit = doc.querySelector("details[data-organizer-faq-reply-kit]")
      expect(kit, status).not.toBeNull()
      expect(kit?.hasAttribute("open")).toBe(false)
      expect(kit?.className).toContain("print:hidden")
      expect(kit?.querySelector("summary h1, summary h2, summary h3, summary h4, summary h5, summary h6")).toBeNull()

      const replies = Array.from(kit?.querySelectorAll("textarea[data-faq-reply-text]") ?? []).map(
        (el) => el.textContent ?? ""
      )
      expect(replies).toHaveLength(4)
      expect(replies[0]).toContain("https://give.vn/chien-dich/chien-dich-a")
      expect(replies[0]).toContain("https://give.vn/kiem-tra")
      expect(replies[1]).toContain("https://give.vn/chien-dich/chien-dich-a/sao-ke")
      for (const reply of replies) {
        expect(reply).not.toContain("234 567")
        expect(reply).not.toContain("0011012345678")
        expect(reply).not.toContain("NGUYEN THI DAO")
      }
      expect(doc.querySelectorAll(".card .card")).toHaveLength(0)
    }

    // Hidden on draft/in_review/changes_requested/approved/failed/suspended/cancelled
    for (const status of [
      "draft",
      "in_review",
      "changes_requested",
      "approved",
      "failed",
      "suspended",
      "cancelled",
    ] as const) {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: campaignRow(status, "give") }
        if (call.target === "categories") return { data: [] }
        if (call.target === "campaign_milestones") return { data: [] }
        if (call.target === "campaign_updates") return { data: [] }
        if (call.target === "receiving_accounts") return { data: [] }
        if (call.target === "campaign_status_events") return { data: [] }
        return undefined
      }
      const doc = new Window().document
      doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
      expect(doc.querySelector("details[data-organizer-faq-reply-kit]"), status).toBeNull()
    }

    // #264 co-organizer editor on live campaign gets OrganizerFaqReplyKit with ZERO public_campaigns/receiving_accounts/dbService queries
    const OTHER_OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    state.calls.length = 0
    state.serviceCalls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: {
            ...campaignRow("live", "give"),
            organizer_id: OTHER_OWNER,
            ends_at: "2030-12-31T00:00:00.000Z",
            payments_stopped_at: null,
          },
        }
      }
      if (call.target === "rpc:my_campaign_roles") {
        return { data: [{ campaign_id: CAMPAIGN, role: "editor" }] }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const editorDoc = new Window().document
    editorDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )
    const editorKit = editorDoc.querySelector("details[data-organizer-faq-reply-kit]")
    expect(editorKit).not.toBeNull()
    expect(editorKit?.querySelector("[data-faq-co-organizer-badge]")?.textContent?.trim()).toBe("Đồng tổ chức")
    expect(editorKit?.querySelectorAll("textarea[data-faq-reply-text]")).toHaveLength(4)
    expect(state.calls.some((c) => c.target === "public_campaigns")).toBe(false)
    expect(state.calls.some((c) => c.target === "receiving_accounts")).toBe(false)
    expect(state.serviceCalls).toHaveLength(0)
  })
})

describe("CampaignConversionFunnelCard integration (Give v140E, DOS/Give#1828)", () => {
  it("renders owner live give funnel with dbAs aggregates, TOC anchor, and zero dbService calls", async () => {
    state.calls.length = 0
    state.serviceCalls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return { data: { ...campaignRow("live", "give"), ends_at: "2030-12-31T00:00:00.000Z" } }
      }
      if (call.target === "public_campaigns") {
        return { data: { ...publicTotals(), type: "give", supporters_count: 15, backers_count: 0 } }
      }
      if (call.target === "rpc:campaign_follower_count") return { data: 50 }
      if (call.target === "contributions") return { data: null, count: 25 }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
    const card = doc.querySelector("article#conversion-funnel[data-conversion-funnel]")
    expect(card).not.toBeNull()
    expect(card?.getAttribute("data-campaign-type")).toBe("give")
    expect(card?.querySelector('[data-funnel-count="audience"]')?.textContent).toContain("50")
    expect(card?.querySelector('[data-funnel-count="intent"]')?.textContent).toContain("25")
    expect(card?.querySelector('[data-funnel-count="verified"]')?.textContent).toContain("15")
    expect(card?.querySelector('[data-funnel-rate="audience_to_intent"]')?.textContent).toBe("50%")
    expect(card?.querySelector('[data-funnel-rate="intent_to_verified"]')?.textContent).toBe("60%")
    expect(doc.querySelector('nav a[href="#conversion-funnel"]')?.textContent).toContain("Phễu chuyển đổi")
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("renders owner succeeded back funnel with non-cancelled pledge and paid counts", async () => {
    state.calls.length = 0
    state.serviceCalls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("succeeded", "back") }
      if (call.target === "public_campaigns") return { data: publicTotals() }
      if (call.target === "rpc:campaign_follower_count") return { data: 80 }
      if (call.target === "contributions") {
        const isPaidQuery = call.ops.some((o) => o[0] === "eq" && o[1] === "status" && o[2] === "paid")
        const isNonCancelledQuery = call.ops.some((o) => o[0] === "neq" && o[1] === "status" && o[2] === "cancelled")
        if (isPaidQuery) return { data: null, count: 12 }
        if (isNonCancelledQuery) return { data: null, count: 20 }
        return { data: [] }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "reward_tiers") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "account_swap_requests") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
    const card = doc.querySelector("article#conversion-funnel[data-conversion-funnel]")
    expect(card).not.toBeNull()
    expect(card?.getAttribute("data-campaign-type")).toBe("back")
    expect(card?.querySelector('[data-funnel-count="audience"]')?.textContent).toContain("80")
    expect(card?.querySelector('[data-funnel-count="intent"]')?.textContent).toContain("20")
    expect(card?.querySelector('[data-funnel-count="verified"]')?.textContent).toContain("12")
    expect(card?.querySelector('[data-funnel-rate="audience_to_intent"]')?.textContent).toBe("25%")
    expect(card?.querySelector('[data-funnel-rate="intent_to_verified"]')?.textContent).toBe("60%")
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("hides conversion funnel and skips contributions queries for #264 co-organizer editor", async () => {
    const OTHER_OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    state.calls.length = 0
    state.serviceCalls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: {
            ...campaignRow("live", "give"),
            organizer_id: OTHER_OWNER,
            ends_at: "2030-12-31T00:00:00.000Z",
          },
        }
      }
      if (call.target === "rpc:my_campaign_roles") {
        return { data: [{ campaign_id: CAMPAIGN, role: "editor" }] }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
    expect(doc.querySelector("article#conversion-funnel")).toBeNull()
    expect(doc.querySelector('nav a[href="#conversion-funnel"]')).toBeNull()
    expect(state.calls.some((c) => c.target === "contributions")).toBe(false)
    expect(state.calls.some((c) => c.target === "rpc:campaign_follower_count")).toBe(false)
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("renders approved prelaunch funnel with honest Chưa có dữ liệu states and hides funnel on drafts", async () => {
    state.calls.length = 0
    state.serviceCalls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: {
            ...campaignRow("approved", "back"),
            prelaunch_public: true,
            starts_at: "2030-06-01T00:00:00.000Z",
            ends_at: "2030-07-01T00:00:00.000Z",
          },
        }
      }
      if (call.target === "rpc:campaign_follower_count") return { data: 14 }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "reward_tiers") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const approvedDoc = new Window().document
    approvedDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )
    const card = approvedDoc.querySelector("article#conversion-funnel[data-conversion-funnel]")
    expect(card).not.toBeNull()
    expect(card?.querySelector("[data-funnel-prelaunch-badge]")?.textContent).toContain("Sắp ra mắt")
    expect(card?.querySelector('[data-funnel-count="audience"]')?.textContent).toContain("14")
    expect(card?.querySelector('[data-funnel-count="intent"]')?.textContent).toBe("Chưa có dữ liệu")
    expect(card?.querySelector('[data-funnel-count="verified"]')?.textContent).toBe("Chưa có dữ liệu")
    expect(state.calls.some((c) => c.target === "contributions")).toBe(false)
    expect(state.serviceCalls).toHaveLength(0)

    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("draft", "give") }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }
    const draftDoc = new Window().document
    draftDoc.body.innerHTML = renderToStaticMarkup(
      await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) })
    )
    expect(draftDoc.querySelector("article#conversion-funnel")).toBeNull()
  })

  it("fails soft to Chưa có dữ liệu when follower or contribution count queries error", async () => {
    state.calls.length = 0
    state.serviceCalls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return { data: { ...campaignRow("live", "give"), ends_at: "2030-12-31T00:00:00.000Z" } }
      }
      if (call.target === "public_campaigns") {
        return { data: { ...publicTotals(), type: "give", supporters_count: 0, backers_count: 0 } }
      }
      if (call.target === "rpc:campaign_follower_count") return { error: { code: "57014", message: "timeout" } }
      if (call.target === "contributions") return { error: { code: "57014", message: "timeout" } }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
    const card = doc.querySelector("article#conversion-funnel[data-conversion-funnel]")
    expect(card).not.toBeNull()
    expect(card?.querySelector('[data-funnel-count="audience"]')?.textContent).toBe("Chưa có dữ liệu")
    expect(card?.querySelector('[data-funnel-count="intent"]')?.textContent).toBe("Chưa có dữ liệu")
    expect(card?.querySelector('[data-funnel-count="verified"]')?.textContent).toContain("0")
    expect(card?.querySelector('[data-funnel-rate="audience_to_intent"]')?.textContent).toBe("Chưa có dữ liệu")
    expect(card?.querySelector('[data-funnel-rate="intent_to_verified"]')?.textContent).toBe("Chưa có dữ liệu")
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("hides conversion funnel and skips contributions queries on failed back campaigns (P1)", async () => {
    state.calls.length = 0
    state.serviceCalls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("failed", "back") }
      if (call.target === "public_campaigns") return { data: publicTotals() }
      if (call.target === "rpc:campaign_follower_count") return { data: 80 }
      if (call.target === "categories") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "campaign_updates") return { data: [] }
      if (call.target === "reward_tiers") return { data: [] }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
    expect(doc.querySelector("article#conversion-funnel")).toBeNull()
    expect(doc.querySelector('nav a[href="#conversion-funnel"]')).toBeNull()
    expect(state.calls.some((c) => c.target === "contributions")).toBe(false)
    expect(state.calls.some((c) => c.target === "rpc:campaign_follower_count")).toBe(false)
    expect(state.serviceCalls).toHaveLength(0)
  })

  it.each(["live", "settling"] as const)(
    "shows Chưa đến bước thanh toán and skips paid query on %s back campaigns (P2)",
    async (status) => {
      state.calls.length = 0
      state.serviceCalls.length = 0
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") {
          return { data: { ...campaignRow(status, "back"), ends_at: "2030-12-31T00:00:00.000Z" } }
        }
        if (call.target === "public_campaigns") return { data: publicTotals() }
        if (call.target === "rpc:campaign_follower_count") return { data: 40 }
        if (call.target === "contributions") {
          const isNonCancelledQuery = call.ops.some((o) => o[0] === "neq" && o[1] === "status" && o[2] === "cancelled")
          if (isNonCancelledQuery) return { data: null, count: 10 }
          return { data: [] }
        }
        if (call.target === "categories") return { data: [] }
        if (call.target === "campaign_milestones") return { data: [] }
        if (call.target === "campaign_updates") return { data: [] }
        if (call.target === "reward_tiers") return { data: [] }
        if (call.target === "receiving_accounts") return { data: [] }
        if (call.target === "campaign_status_events") return { data: [] }
        return undefined
      }

      const doc = new Window().document
      doc.body.innerHTML = renderToStaticMarkup(await EditCampaignPage({ params: Promise.resolve({ id: CAMPAIGN }) }))
      const card = doc.querySelector("article#conversion-funnel[data-conversion-funnel]")
      expect(card).not.toBeNull()
      expect(card?.querySelector('[data-funnel-count="audience"]')?.textContent).toContain("40")
      expect(card?.querySelector('[data-funnel-count="intent"]')?.textContent).toContain("10")
      expect(card?.querySelector('[data-funnel-count="verified"]')?.textContent).toBe("Chưa đến bước thanh toán")
      expect(card?.querySelector('[data-funnel-rate="audience_to_intent"]')?.textContent).toBe("25%")
      expect(card?.querySelector('[data-funnel-rate="intent_to_verified"]')?.textContent).toBe(
        "Chưa đến bước thanh toán"
      )
      expect(
        card?.querySelector('[data-funnel-step="verified"] [data-slot="progress"]')?.getAttribute("aria-valuenow")
      ).toBeNull()
      const paidQueries = state.calls.filter(
        (c) => c.target === "contributions" && c.ops.some((o) => o[0] === "eq" && o[1] === "status" && o[2] === "paid")
      )
      expect(paidQueries).toHaveLength(0)
      expect(state.serviceCalls).toHaveLength(0)
    }
  )
})
