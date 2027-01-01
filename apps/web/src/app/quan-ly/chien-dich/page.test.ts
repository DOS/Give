import { Window } from "happy-dom"
import { Writable } from "node:stream"
import { createElement, type ReactNode } from "react"
import { renderToPipeableStream } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, CampaignType, CampaignWithRefs } from "@/lib/campaigns"
import { privateCoverUrl } from "@/lib/cover-urls"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const CAMPAIGN_A = "22222222-2222-4222-8222-222222222222"
const CAMPAIGN_B = "33333333-3333-4333-8333-333333333333"
const CAMPAIGN_C = "44444444-4444-4444-8444-444444444444"
const CAMPAIGN_D = "55555555-5555-4555-8555-555555555555"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  tokens: [] as (string | undefined)[],
  serviceUsed: false,
}))

const redirectMock = vi.hoisted(() =>
  vi.fn((url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  })
)

const requireSessionMock = vi.hoisted(() =>
  vi.fn(async () => ({
    user: { id: USER, email: "organizer@example.vn", name: "Lan" },
    accessToken: "organizer-jwt",
  }))
)

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
}))
vi.mock("@/lib/auth/session", () => ({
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
vi.mock("../_components/MePage", () => ({
  MePage: ({ section, children }: { section: string; children: ReactNode }) =>
    createElement("main", { "data-section": section }, children),
}))

const { default: MyCampaignsPage } = await import("./page")

function renderAsync(node: ReactNode): Promise<string> {
  return new Promise((resolve, reject) => {
    let html = ""
    let failed = false
    const sink = new Writable({
      write(chunk, _encoding, callback) {
        html += chunk.toString()
        callback()
      },
    })
    const { pipe, abort } = renderToPipeableStream(node, {
      onAllReady() {
        if (!failed) pipe(sink)
      },
      onError(error) {
        failed = true
        abort()
        reject(error)
      },
    })
    sink.on("finish", () => {
      if (!failed) resolve(html.replace(/\u00a0/g, " "))
    })
    sink.on("error", reject)
  })
}

function makeCampaign(
  overrides: Partial<CampaignWithRefs> & { id: string; slug: string; type: CampaignType; status: CampaignStatus }
): CampaignWithRefs {
  return {
    organizer_id: USER,
    funding_model: overrides.type === "give" ? "flexible" : "all_or_nothing",
    category_id: null,
    title: `Chiến dịch ${overrides.slug}`,
    summary: "Tóm tắt",
    story: "Câu chuyện",
    beneficiary_name: null,
    beneficiary_relation: null,
    cover_media_id: null,
    asset: "VND",
    goal_amount: 15_000_000,
    min_contribution: 20_000,
    stretch_goal_amount: null,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    starts_at: null,
    ends_at: "2026-12-31T00:00:00Z",
    payment_window_days: 7,
    review_note: null,
    submitted_at: null,
    approved_at: null,
    outcome_at: null,
    created_at: "2026-11-10T03:00:00Z",
    updated_at: "2026-11-10T03:00:00Z",
    category: null,
    cover: null,
    ...overrides,
  }
}

beforeEach(() => {
  redirectMock.mockClear()
  requireSessionMock.mockClear()
  state.calls.length = 0
  state.tokens.length = 0
  state.serviceUsed = false
})

describe("MyCampaignsPage (DOS/Give#217, DOS/Give#260, DOS/Give#253)", () => {
  it("requires /quan-ly/chien-dich session, queries my_campaign_roles via dbAs(accessToken), and renders level-2 EmptyState with PageHeader as sole CTA", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:my_campaign_roles") return { data: [] }
      if (call.target === "rpc:managed_campaigns") return { data: [] }
      return undefined
    }

    const html = await renderAsync(await MyCampaignsPage())

    expect(requireSessionMock).toHaveBeenCalledTimes(1)
    expect(requireSessionMock).toHaveBeenCalledWith("/quan-ly/chien-dich")
    expect(state.tokens).toEqual(["organizer-jwt"])
    expect(state.serviceUsed).toBe(false)

    const rolesCall = state.calls.find((c) => c.target === "rpc:my_campaign_roles")
    expect(rolesCall).toBeDefined()

    expect(html).toContain('data-section="campaigns"')
    expect(html).toMatch(/<h1[^>]*>Chiến dịch của tôi<\/h1>/)
    expect(html).toMatch(/<h2[^>]*>Bạn chưa có chiến dịch nào\.<\/h2>/)
    expect([...html.matchAll(/href="\/tao-chien-dich"/g)]).toHaveLength(1)
    expect(html).toContain(">Tạo chiến dịch<")
    expect(html).not.toContain("<ul")
  })

  it.each(["PGRST301", "PGRST303"])(
    "redirects to /auth/login?return_path=%2Fquan-ly%2Fchien-dich when listMyWorkspaceCampaigns rejects an expired JWT (%s)",
    async (code) => {
      state.handler = (call) => {
        if (call.target === "rpc:my_campaign_roles") {
          return { error: { code, message: "JWT expired" } }
        }
        return undefined
      }

      const expectedLogin = "/auth/login?return_path=%2Fquan-ly%2Fchien-dich"
      await expect(renderAsync(await MyCampaignsPage())).rejects.toThrow(`NEXT_REDIRECT:${expectedLogin}`)
      expect(redirectMock).toHaveBeenCalledWith(expectedLogin)
    }
  )

  it("rethrows non-JWT database errors instead of redirecting to login", async () => {
    const dbError = { code: "XX000", message: "database unavailable" }
    state.handler = (call) => {
      if (call.target === "rpc:my_campaign_roles") return { error: dbError }
      return undefined
    }

    await expect(renderAsync(await MyCampaignsPage())).rejects.toBe(dbError)
    expect(redirectMock).not.toHaveBeenCalled()
  })

  it("renders h2 titles, sr-only row link disambiguators, private cover vs placeholder, and changes_requested & suspended review notes", async () => {
    const coverPath = "campaigns/22222222-2222-4222-8222-222222222222/cover.webp"
    state.handler = (call) => {
      if (call.target === "rpc:my_campaign_roles") {
        return {
          data: [
            { campaign_id: CAMPAIGN_A, role: "owner" },
            { campaign_id: CAMPAIGN_B, role: "owner" },
            { campaign_id: CAMPAIGN_C, role: "owner" },
            { campaign_id: CAMPAIGN_D, role: "owner" },
          ],
        }
      }
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: [
            makeCampaign({
              id: CAMPAIGN_A,
              slug: "bep-am-vung-cao",
              title: "Bếp ấm vùng cao",
              type: "give",
              status: "live",
              goal_amount: 25_000_000,
              created_at: "2026-11-14T03:00:00Z",
              review_note: "Ghi chú cũ không hiện khi đang gây quỹ",
              cover: { storage_path: coverPath, alt: "Ảnh bìa" },
            }),
            makeCampaign({
              id: CAMPAIGN_B,
              slug: "sach-anh-thieu-nhi",
              title: "Sách ảnh thiếu nhi",
              type: "back",
              status: "changes_requested",
              created_at: "2026-11-13T03:00:00Z",
              review_note: "Bổ sung dự toán in ấn,\ncần hỏi viết cho hi@give.vn",
              cover: null,
            }),
            makeCampaign({
              id: CAMPAIGN_C,
              slug: "album-nhac-indie",
              title: "Album nhạc indie",
              type: "back",
              status: "changes_requested",
              created_at: "2026-11-12T03:00:00Z",
              review_note: "   ",
              cover: { storage_path: null, alt: null },
            }),
            makeCampaign({
              id: CAMPAIGN_D,
              slug: "lop-hoc-vung-bien",
              title: "Lớp học vùng biên",
              type: "give",
              status: "suspended",
              created_at: "2026-11-11T03:00:00Z",
              review_note: "Đang xác minh chứng từ chi đợt 1.\nLiên hệ hi@give.vn để bổ sung.",
              cover: null,
            }),
          ],
        }
      }
      return undefined
    }

    const html = await renderAsync(await MyCampaignsPage())
    expect(state.serviceUsed).toBe(false)

    const items = [...html.matchAll(/<li[\s\S]*?<\/li>/g)].map((m) => m[0])
    expect(items).toHaveLength(4)

    // Row 0: public give campaign with h2 title, private cover thumbnail, and sr-only link names; stale review_note stays hidden.
    expect(items[0]).toContain(">Từ thiện<")
    expect(items[0]).toContain(">Đang gây quỹ<")
    expect(items[0]).toMatch(
      new RegExp(`<h2[^>]*><a[^>]*href="/quan-ly/chien-dich/${CAMPAIGN_A}"[^>]*>Bếp ấm vùng cao</a></h2>`)
    )
    expect(items[0]).toContain("<img")
    expect(items[0]).toContain(`src="${privateCoverUrl(coverPath)}"`)
    expect(items[0]).toContain("25.000.000 ₫")
    expect(items[0]).toContain('href="/chien-dich/bep-am-vung-cao"')
    expect(items[0]).toContain('Xem trang<span class="sr-only">: Bếp ấm vùng cao</span>')
    expect(items[0]).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN_A}"`)
    expect(items[0]).toContain('Quản lý<span class="sr-only">: Bếp ấm vùng cao</span>')
    expect(items[0]).not.toContain("Cần sửa:")
    expect(items[0]).not.toContain("Lý do tạm dừng:")

    // Row 1: non-public back campaign with CoverPlaceholder fallback and multiline changes_requested review_note.
    expect(items[1]).toContain(">Dự án sáng tạo<")
    expect(items[1]).toContain(">Cần chỉnh sửa<")
    expect(items[1]).toMatch(
      new RegExp(`<h2[^>]*><a[^>]*href="/quan-ly/chien-dich/${CAMPAIGN_B}"[^>]*>Sách ảnh thiếu nhi</a></h2>`)
    )
    expect(items[1]).not.toContain("<img")
    expect(items[1]).toContain("<svg")
    expect(items[1]).toContain("max-w-[68ch]")
    expect(items[1]).toContain("whitespace-pre-line")
    expect(items[1]).toContain("text-warning")
    expect(items[1]).toContain("Cần sửa:")
    expect(items[1]).toContain("Bổ sung dự toán in ấn,\ncần hỏi viết cho ")
    expect(items[1]).toContain('href="mailto:hi@give.vn"')
    expect(items[1]).not.toContain(">Xem trang")
    expect(items[1]).toContain('Quản lý<span class="sr-only">: Sách ảnh thiếu nhi</span>')

    // Row 2: changes_requested with blank review_note omits "Cần sửa:" and falls back when storage_path is null.
    expect(items[2]).not.toContain("<img")
    expect(items[2]).toContain("<svg")
    expect(items[2]).not.toContain("Cần sửa:")
    expect(items[2]).not.toContain(">Xem trang")
    expect(items[2]).toContain('Quản lý<span class="sr-only">: Album nhạc indie</span>')

    // Row 3: suspended campaign shows moderator review_note with danger tone, max-w-[68ch], and whitespace-pre-line.
    expect(items[3]).toContain(">Tạm dừng<")
    expect(items[3]).toMatch(
      new RegExp(`<h2[^>]*><a[^>]*href="/quan-ly/chien-dich/${CAMPAIGN_D}"[^>]*>Lớp học vùng biên</a></h2>`)
    )
    expect(items[3]).toContain("max-w-[68ch]")
    expect(items[3]).toContain("whitespace-pre-line")
    expect(items[3]).toContain("text-danger")
    expect(items[3]).toContain("Lý do tạm dừng:")
    expect(items[3]).toContain("Đang xác minh chứng từ chi đợt 1.\nLiên hệ ")
    expect(items[3]).toContain('href="mailto:hi@give.vn"')
    expect(items[3]).not.toContain(">Xem trang")
    expect(items[3]).toContain('Quản lý<span class="sr-only">: Lớp học vùng biên</span>')
  })

  it("shows 'Xem trang' strictly for public statuses and hides it for every non-public status", async () => {
    const statuses: CampaignStatus[] = [
      "draft",
      "in_review",
      "changes_requested",
      "approved",
      "live",
      "settling",
      "succeeded",
      "failed",
      "closed",
      "suspended",
      "cancelled",
    ]
    state.handler = (call) => {
      if (call.target === "rpc:my_campaign_roles") {
        return {
          data: statuses.map((_, i) => ({
            campaign_id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
            role: "owner",
          })),
        }
      }
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: statuses.map((status, i) =>
            makeCampaign({
              id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
              slug: `camp-${status}`,
              type: "back",
              status,
              created_at: `2026-11-${String(20 - i).padStart(2, "0")}T00:00:00Z`,
            })
          ),
        }
      }
      return undefined
    }

    const html = await renderAsync(await MyCampaignsPage())
    const items = [...html.matchAll(/<li[\s\S]*?<\/li>/g)].map((m) => m[0])
    expect(items).toHaveLength(statuses.length)

    const publicSet = new Set<CampaignStatus>(["live", "settling", "succeeded", "failed", "closed"])
    statuses.forEach((status, index) => {
      const title = `Chiến dịch camp-${status}`
      expect(items[index]).toContain(`Quản lý<span class="sr-only">: ${title}</span>`)
      if (publicSet.has(status)) {
        expect(items[index]).toContain(`href="/chien-dich/camp-${status}"`)
        expect(items[index]).toContain(`Xem trang<span class="sr-only">: ${title}</span>`)
      } else {
        expect(items[index]).not.toContain(">Xem trang")
      }
    })
  })

  it("shows accepted co-organizer campaigns badged as 'Đồng tổ chức' with 'Chỉnh sửa' CTA and excludes staff-only rows", async () => {
    const OTHER_OWNER = "99999999-9999-4999-8999-999999999999"
    state.handler = (call) => {
      if (call.target === "rpc:my_campaign_roles") {
        return {
          data: [
            { campaign_id: CAMPAIGN_A, role: "owner" },
            { campaign_id: CAMPAIGN_B, role: "editor" },
          ],
        }
      }
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: [
            makeCampaign({
              id: CAMPAIGN_A,
              slug: "owner-camp",
              title: "Chiến dịch của tôi",
              type: "give",
              status: "draft",
              organizer_id: USER,
              created_at: "2026-11-12T00:00:00Z",
            }),
            makeCampaign({
              id: CAMPAIGN_B,
              slug: "editor-camp",
              title: "Chiến dịch đồng tổ chức",
              type: "give",
              status: "live",
              organizer_id: OTHER_OWNER,
              created_at: "2026-11-15T00:00:00Z",
            }),
            makeCampaign({
              id: CAMPAIGN_C,
              slug: "staff-only-camp",
              title: "Chiến dịch của người khác",
              type: "give",
              status: "live",
              organizer_id: OTHER_OWNER,
              created_at: "2026-11-18T00:00:00Z",
            }),
          ],
        }
      }
      return undefined
    }

    const html = await renderAsync(await MyCampaignsPage())
    const items = [...html.matchAll(/<li[\s\S]*?<\/li>/g)].map((m) => m[0])
    expect(items).toHaveLength(2)
    expect(html).not.toContain("Chiến dịch của người khác")

    // First row (newest): co-organizer campaign.
    expect(items[0]).toContain("Chiến dịch đồng tổ chức")
    expect(items[0]).toContain(">Đồng tổ chức<")
    expect(items[0]).toContain('Chỉnh sửa<span class="sr-only">: Chiến dịch đồng tổ chức</span>')

    // Second row: owned campaign.
    expect(items[1]).toContain("Chiến dịch của tôi")
    expect(items[1]).not.toContain(">Đồng tổ chức<")
    expect(items[1]).toContain('Quản lý<span class="sr-only">: Chiến dịch của tôi</span>')
    expect(items[1]).toContain('Tạo bản sao chiến dịch<span class="sr-only">: Chiến dịch của tôi</span>')
    // Co-organizer editors never see the owner-only duplicate button.
    expect(items[0]).not.toContain("Tạo bản sao chiến dịch")
    expect(state.serviceUsed).toBe(false)
  })

  it("hides 'Tạo bản sao chiến dịch' on suspended owned campaigns while showing it on active/ended owned campaigns (DOS/Give#316)", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:my_campaign_roles") {
        return {
          data: [
            { campaign_id: CAMPAIGN_A, role: "owner" },
            { campaign_id: CAMPAIGN_B, role: "owner" },
          ],
        }
      }
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: [
            makeCampaign({
              id: CAMPAIGN_A,
              slug: "suspended-camp",
              title: "Chiến dịch tạm dừng",
              type: "give",
              status: "suspended",
              created_at: "2026-11-16T00:00:00Z",
            }),
            makeCampaign({
              id: CAMPAIGN_B,
              slug: "closed-camp",
              title: "Chiến dịch đã kết thúc",
              type: "give",
              status: "closed",
              created_at: "2026-11-14T00:00:00Z",
            }),
          ],
        }
      }
      return undefined
    }

    const html = await renderAsync(await MyCampaignsPage())
    const items = [...html.matchAll(/<li[\s\S]*?<\/li>/g)].map((m) => m[0])
    expect(items).toHaveLength(2)
    expect(items[0]).toContain("Chiến dịch tạm dừng")
    expect(items[0]).not.toContain("Tạo bản sao chiến dịch")
    expect(items[1]).toContain("Chiến dịch đã kết thúc")
    expect(items[1]).toContain('Tạo bản sao chiến dịch<span class="sr-only">: Chiến dịch đã kết thúc</span>')
  })

  it("renders live campaign health progress and 1-click Action Center links for owned campaigns (DOS/Give#378)", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:my_campaign_roles") {
        return {
          data: [
            { campaign_id: CAMPAIGN_A, role: "owner" },
            { campaign_id: CAMPAIGN_B, role: "owner" },
            { campaign_id: CAMPAIGN_C, role: "owner" },
          ],
        }
      }
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: [
            makeCampaign({
              id: CAMPAIGN_A,
              slug: "bep-am-vung-cao",
              title: "Bếp ấm vùng cao",
              type: "give",
              status: "live",
              goal_amount: 20_000_000,
              created_at: "2026-11-16T03:00:00Z",
            }),
            makeCampaign({
              id: CAMPAIGN_B,
              slug: "sach-anh-dep",
              title: "Sách ảnh đẹp",
              type: "back",
              status: "succeeded",
              goal_amount: 30_000_000,
              created_at: "2026-11-14T03:00:00Z",
            }),
            makeCampaign({
              id: CAMPAIGN_C,
              slug: "hoc-bong-2026",
              title: "Học bổng 2026",
              type: "give",
              status: "closed",
              goal_amount: 10_000_000,
              created_at: "2026-11-12T03:00:00Z",
            }),
          ],
        }
      }
      if (call.target === "public_campaigns") {
        return {
          data: [
            {
              id: CAMPAIGN_A,
              type: "give",
              asset: "VND",
              goal_amount: 20_000_000,
              pledged_amount: 0,
              paid_amount: 16_000_000,
              other_in_amount: 1_000_000,
              unexplained_out_count: 2,
              refund_owed_amount: 0,
            },
            {
              id: CAMPAIGN_B,
              type: "back",
              asset: "VND",
              goal_amount: 30_000_000,
              pledged_amount: 33_000_000,
              paid_amount: 30_000_000,
              other_in_amount: 0,
              unexplained_out_count: 0,
              refund_owed_amount: 250_000,
            },
            {
              id: CAMPAIGN_C,
              type: "give",
              asset: "VND",
              goal_amount: 10_000_000,
              pledged_amount: 0,
              paid_amount: 10_000_000,
              other_in_amount: 0,
              unexplained_out_count: 0,
              refund_owed_amount: 0,
            },
          ],
        }
      }
      if (call.target === "campaign_impact_reports") {
        return { data: [{ campaign_id: CAMPAIGN_B }] }
      }
      if (call.target === "bank_transactions") {
        const selectStr = String(call.ops.find(([n]) => n === "select")?.[1] ?? "")
        if (selectStr.includes("inbound_explanation_returns")) return { data: [], count: 0 }
        return {
          data: [{ campaign_id: CAMPAIGN_A }, { campaign_id: CAMPAIGN_A }, { campaign_id: CAMPAIGN_A }],
          count: 3,
        }
      }
      if (call.target === "contributions") {
        return { count: 6 }
      }
      return undefined
    }

    const html = await renderAsync(await MyCampaignsPage())
    expect(state.serviceUsed).toBe(false)
    expect(state.tokens).toEqual(["organizer-jwt"])

    // Top Action Center summary callout aggregates pending items across the 3 campaigns with warning tone.
    const cleanHtml = html.replace(/<!--\s*-->/g, "")
    expect(cleanHtml).toContain("bg-warning-soft")
    expect(cleanHtml).toContain("Có 3 chiến dịch cần xử lý (5 việc cần làm)")
    expect(cleanHtml).toContain("2 khoản chi chưa giải trình")
    expect(cleanHtml).toContain("3 giao dịch chưa khớp")
    expect(cleanHtml).toContain("250.000 ₫ hoàn tiền còn nợ")
    expect(cleanHtml).toContain("6 lượt ủng hộ chờ giao quà")
    expect(cleanHtml).toContain("1 báo cáo tổng kết chưa công bố")

    const items = [...html.matchAll(/<li[\s\S]*?<\/li>/g)].map((m) => m[0])
    expect(items).toHaveLength(3)

    // Row 0 (live give): 15M / 20M (excluding 1M other_in) = 75%, disbursements + unmatched links.
    expect(items[0]).toContain("Đã nhận ")
    expect(items[0]).toContain("15.000.000 ₫")
    expect(items[0]).toContain("20.000.000 ₫")
    expect(items[0]).toContain("75%")
    expect(items[0]).toContain('aria-label="Tiến độ gây quỹ: Bếp ấm vùng cao"')
    expect(items[0]).toContain("Việc cần làm:")
    expect(items[0]).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN_A}/giai-ngan"`)
    expect(items[0]).toContain('Giải trình 2 khoản chi<span class="sr-only">: Bếp ấm vùng cao</span>')
    expect(items[0]).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN_A}/chua-khop"`)
    expect(items[0]).toContain('Khớp 3 giao dịch<span class="sr-only">: Bếp ấm vùng cao</span>')
    expect(items[0]).toContain("min-h-11")

    // Row 1 (succeeded back, report published): 33M / 30M = 100%, refund owed + fulfillment link, no missing report.
    expect(items[1]).toContain("Đã cam kết ")
    expect(items[1]).toContain("33.000.000 ₫")
    expect(items[1]).toContain("100%")
    expect(items[1]).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN_B}/giai-ngan"`)
    expect(items[1]).toContain('Hoàn tiền còn nợ 250.000 ₫<span class="sr-only">: Sách ảnh đẹp</span>')
    expect(items[1]).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN_B}/giao-qua"`)
    expect(items[1]).toContain('Cập nhật giao quà (6)<span class="sr-only">: Sách ảnh đẹp</span>')
    expect(items[1]).not.toContain("Viết báo cáo tổng kết")

    // Row 2 (closed give, missing impact report): links directly to #impact-report anchor.
    expect(items[2]).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN_C}#impact-report"`)
    expect(items[2]).toContain('Viết báo cáo tổng kết<span class="sr-only">: Học bổng 2026</span>')
  })

  it("enforces strict #264 owner-only isolation for co-organizer editor rows (zero owner queries or money/fulfillment links)", async () => {
    const OTHER_OWNER = "99999999-9999-4999-8999-999999999999"
    state.handler = (call) => {
      if (call.target === "rpc:my_campaign_roles") {
        return { data: [{ campaign_id: CAMPAIGN_A, role: "editor" }] }
      }
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: [
            makeCampaign({
              id: CAMPAIGN_A,
              slug: "du-an-dong-to-chuc",
              title: "Dự án đồng tổ chức",
              type: "back",
              status: "succeeded",
              organizer_id: OTHER_OWNER,
              goal_amount: 10_000_000,
            }),
          ],
        }
      }
      if (call.target === "public_campaigns") {
        return {
          data: [
            {
              id: CAMPAIGN_A,
              type: "back",
              asset: "VND",
              goal_amount: 10_000_000,
              pledged_amount: 12_000_000,
              paid_amount: 10_000_000,
              other_in_amount: 0,
              unexplained_out_count: 4,
              refund_owed_amount: 500_000,
            },
          ],
        }
      }
      if (call.target === "campaign_impact_reports") {
        return { data: [] }
      }
      return undefined
    }

    const html = await renderAsync(await MyCampaignsPage())
    expect(state.serviceUsed).toBe(false)

    // Must never issue owner-only financial or fulfillment queries for editor rows.
    const targets = state.calls.map((c) => c.target)
    expect(targets).not.toContain("bank_transactions")
    expect(targets).not.toContain("contributions")

    // Editor sees public live progress and narrative closing impact report action only (calm next-step card, no warning tone).
    const cleanHtml = html.replace(/<!--\s*-->/g, "")
    expect(cleanHtml).toContain("Đã cam kết ")
    expect(cleanHtml).toContain("12.000.000 ₫")
    expect(cleanHtml).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN_A}#impact-report"`)
    expect(cleanHtml).toContain('Viết báo cáo tổng kết<span class="sr-only">: Dự án đồng tổ chức</span>')
    expect(cleanHtml).toContain('data-campaigns-next-step="impact_report"')
    expect(cleanHtml).toContain("Bước tiếp theo")
    expect(cleanHtml).toContain("Công bố báo cáo tổng kết")
    expect(cleanHtml).toContain("Tổng quan &amp; lọc nâng cao")
    expect(cleanHtml).not.toContain("bg-warning-soft")

    // Editor never sees owner-only routes or counts anywhere in the Next-Step card or campaign rows.
    const bodyHtml = html.split("</header>")[1] ?? html
    expect(bodyHtml).not.toContain("/disbursements")
    expect(bodyHtml).not.toContain("/unmatched")
    expect(bodyHtml).not.toContain("/fulfillment")
    expect(bodyHtml).not.toContain("/giai-ngan")
    expect(bodyHtml).not.toContain("/chua-khop")
    expect(bodyHtml).not.toContain("/giao-qua")
    expect(bodyHtml).not.toContain("khoản chi")
    expect(bodyHtml).not.toContain("giao dịch")
    expect(bodyHtml).not.toContain("hoàn tiền")
    expect(bodyHtml).not.toContain("giao quà")
  })

  it("renders /quan-ly/chien-dich cleanly without crashing or raising false alarms if all secondary dashboard queries fail", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    try {
      state.handler = (call) => {
        if (call.target === "rpc:my_campaign_roles") {
          return { data: [{ campaign_id: CAMPAIGN_A, role: "owner" }] }
        }
        if (call.target === "rpc:managed_campaigns") {
          return {
            data: [
              makeCampaign({
                id: CAMPAIGN_A,
                slug: "chien-dich-da-dong",
                title: "Chiến dịch đã đóng",
                type: "back",
                status: "succeeded",
                goal_amount: 15_000_000,
              }),
            ],
          }
        }
        if (
          call.target === "public_campaigns" ||
          call.target === "campaign_impact_reports" ||
          call.target === "bank_transactions" ||
          call.target === "contributions"
        ) {
          return { error: { code: "XX000", message: "transient failure" } }
        }
        return undefined
      }

      const html = await renderAsync(await MyCampaignsPage())
      expect(html).toContain("Chiến dịch đã đóng")
      expect(html).toContain("Mục tiêu")
      expect(html).toContain("15.000.000 ₫")
      expect(html).not.toContain("Đã nhận")
      expect(html).not.toContain("Đã cam kết")
      expect(html).not.toContain("Việc cần làm:")
      expect(html).not.toContain("Viết báo cáo tổng kết")
      expect(html).not.toContain("chiến dịch cần xử lý")
      expect(html).toContain("Tạm thời chưa tải được tổng tiền")
      expect(warnSpy).toHaveBeenCalled()
    } finally {
      warnSpy.mockRestore()
    }
  })

  it("renders v13 portfolio KPI summary cards, filter/search/sort controls, public /report links, and filter-preserving CSV export (DOS/Give#477)", async () => {
    const OTHER_OWNER = "99999999-9999-4999-8999-999999999999"
    state.handler = (call) => {
      if (call.target === "rpc:my_campaign_roles") {
        return {
          data: [
            { campaign_id: CAMPAIGN_A, role: "owner" },
            { campaign_id: CAMPAIGN_B, role: "editor" },
            { campaign_id: CAMPAIGN_C, role: "owner" },
            { campaign_id: CAMPAIGN_D, role: "owner" },
          ],
        }
      }
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: [
            makeCampaign({
              id: CAMPAIGN_A,
              slug: "bep-am-vung-cao",
              title: "Bếp ấm vùng cao",
              type: "give",
              status: "live",
              goal_amount: 20_000_000,
              created_at: "2026-11-16T03:00:00Z",
            }),
            makeCampaign({
              id: CAMPAIGN_B,
              slug: "thu-vien-xanh",
              title: "Thư viện xanh",
              type: "give",
              status: "closed",
              organizer_id: OTHER_OWNER,
              goal_amount: 10_000_000,
              created_at: "2026-11-15T03:00:00Z",
            }),
            makeCampaign({
              id: CAMPAIGN_C,
              slug: "nhap-sach-anh",
              title: "Bản nháp sách ảnh",
              type: "back",
              status: "draft",
              goal_amount: 15_000_000,
              created_at: "2026-11-14T03:00:00Z",
            }),
            makeCampaign({
              id: CAMPAIGN_D,
              slug: "cho-duyet-du-an",
              title: "Dự án chờ duyệt",
              type: "back",
              status: "in_review",
              goal_amount: 30_000_000,
              created_at: "2026-11-13T03:00:00Z",
            }),
          ],
        }
      }
      if (call.target === "public_campaigns") {
        return {
          data: [
            {
              id: CAMPAIGN_A,
              type: "give",
              asset: "VND",
              goal_amount: 20_000_000,
              pledged_amount: 0,
              paid_amount: 14_000_000,
              other_in_amount: 0,
              unexplained_out_count: 1,
              refund_owed_amount: 0,
            },
            {
              id: CAMPAIGN_B,
              type: "give",
              asset: "VND",
              goal_amount: 10_000_000,
              pledged_amount: 0,
              paid_amount: 9_000_000,
              other_in_amount: 0,
              unexplained_out_count: 0,
              refund_owed_amount: 0,
            },
          ],
        }
      }
      if (call.target === "campaign_impact_reports") {
        return { data: [] }
      }
      if (call.target === "bank_transactions") {
        return { data: [], count: 0 }
      }
      return undefined
    }

    const html = await renderAsync(await MyCampaignsPage())
    const cleanHtml = html.replace(/<!--\s*-->/g, "")

    // KPI summary strip
    expect(cleanHtml).toContain("Tổng quan danh mục chiến dịch")
    expect(cleanHtml).toContain("3 chủ chiến dịch · 1 đồng tổ chức")
    expect(cleanHtml).toContain("2 nháp / chờ duyệt · 1 đã kết thúc")
    expect(cleanHtml).toContain("23.000.000 ₫")
    expect(cleanHtml).toContain('href="/quan-ly/chien-dich/export"')
    expect(cleanHtml).toContain("Tải CSV danh mục")

    // Filter/search/sort controls
    expect(cleanHtml).toContain('role="search"')
    expect(cleanHtml).toContain('action="/quan-ly/chien-dich"')
    expect(cleanHtml).toContain('href="/quan-ly/chien-dich?status=needs_action"')
    expect(cleanHtml).toContain('href="/quan-ly/chien-dich?sort=raised_desc"')

    // Public /chien-dich/[slug]/bao-cao links strictly for public-status campaigns
    const items = [...html.matchAll(/<li[\s\S]*?<\/li>/g)].map((m) => m[0])
    expect(items).toHaveLength(4)
    expect(items[0]).toContain('href="/chien-dich/bep-am-vung-cao/bao-cao"')
    expect(items[0]).toContain('Hồ sơ minh bạch<span class="sr-only">: Bếp ấm vùng cao</span>')
    expect(items[1]).toContain('href="/chien-dich/thu-vien-xanh/bao-cao"')
    expect(items[2]).not.toContain("/bao-cao")
    expect(items[3]).not.toContain("/bao-cao")
  })

  it("filters, searches diacritic-insensitively, sorts, preserves returnPath and export query params, and shows clear-filters EmptyState (DOS/Give#477)", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:my_campaign_roles") {
        return {
          data: [
            { campaign_id: CAMPAIGN_A, role: "owner" },
            { campaign_id: CAMPAIGN_B, role: "owner" },
          ],
        }
      }
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: [
            makeCampaign({
              id: CAMPAIGN_A,
              slug: "bep-am-vung-cao",
              title: "Bếp ấm vùng cao",
              type: "give",
              status: "live",
              goal_amount: 20_000_000,
              created_at: "2026-11-16T03:00:00Z",
            }),
            makeCampaign({
              id: CAMPAIGN_B,
              slug: "den-long-trung-thu",
              title: "Đèn lồng trung thu",
              type: "give",
              status: "live",
              goal_amount: 10_000_000,
              created_at: "2026-11-14T03:00:00Z",
            }),
          ],
        }
      }
      if (call.target === "public_campaigns") {
        return {
          data: [
            {
              id: CAMPAIGN_A,
              type: "give",
              asset: "VND",
              goal_amount: 20_000_000,
              pledged_amount: 0,
              paid_amount: 10_000_000,
              other_in_amount: 0,
              unexplained_out_count: 0,
              refund_owed_amount: 0,
            },
            {
              id: CAMPAIGN_B,
              type: "give",
              asset: "VND",
              goal_amount: 10_000_000,
              pledged_amount: 0,
              paid_amount: 9_000_000,
              other_in_amount: 0,
              unexplained_out_count: 0,
              refund_owed_amount: 0,
            },
          ],
        }
      }
      if (call.target === "bank_transactions") return { data: [], count: 0 }
      return undefined
    }

    // Active filter + sort: progress_desc puts Đèn lồng (90%) before Bếp ấm (50%)
    const sortedHtml = await renderAsync(
      await MyCampaignsPage({
        searchParams: Promise.resolve({ status: "live", sort: "progress_desc", ignored: "nope" }),
      })
    )
    expect(requireSessionMock).toHaveBeenLastCalledWith("/quan-ly/chien-dich?status=live&sort=progress_desc")
    expect(sortedHtml).toContain('href="/quan-ly/chien-dich/export?status=live&amp;sort=progress_desc"')
    expect(sortedHtml).toContain("Tải CSV đang lọc")
    const sortedItems = [...sortedHtml.matchAll(/<li[\s\S]*?<\/li>/g)].map((m) => m[0])
    expect(sortedItems).toHaveLength(2)
    expect(sortedItems[0]).toContain("Đèn lồng trung thu")
    expect(sortedItems[1]).toContain("Bếp ấm vùng cao")

    // Diacritic-insensitive search matching "den long"
    const searchHtml = await renderAsync(await MyCampaignsPage({ searchParams: Promise.resolve({ q: "den long" }) }))
    const searchItems = [...searchHtml.matchAll(/<li[\s\S]*?<\/li>/g)].map((m) => m[0])
    expect(searchItems).toHaveLength(1)
    expect(searchItems[0]).toContain("Đèn lồng trung thu")

    // Unmatched search renders clear-filters empty state with zero <ul>
    const emptyHtml = await renderAsync(
      await MyCampaignsPage({ searchParams: Promise.resolve({ q: "khong-ton-tai" }) })
    )
    expect(emptyHtml).toContain("Không tìm thấy chiến dịch khớp “khong-ton-tai”.")
    expect(emptyHtml).toContain('href="/quan-ly/chien-dich"')
    expect(emptyHtml).toContain(">Xóa bộ lọc<")
    expect(emptyHtml).not.toContain("<ul")
  })

  it("collapses KPI strip and filter bar into native <details> with state-driven next-step card when items <= 2 and no URL filters (DOS/Give#1050)", async () => {
    // 1. Draft campaign -> "Hoàn thiện bản nháp để gửi duyệt"
    state.handler = (call) => {
      if (call.target === "rpc:my_campaign_roles") {
        return { data: [{ campaign_id: CAMPAIGN_A, role: "owner" }] }
      }
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: [
            makeCampaign({
              id: CAMPAIGN_A,
              slug: "nhap-bep-am",
              title: "Bếp ấm bản nháp",
              type: "give",
              status: "draft",
            }),
          ],
        }
      }
      return undefined
    }

    const draftHtml = await renderAsync(await MyCampaignsPage())
    expect(draftHtml).toContain('data-campaigns-next-step="finish_draft"')
    expect(draftHtml).toContain("Bước tiếp theo")
    expect(draftHtml).toContain("Hoàn thiện bản nháp để gửi duyệt")
    expect(draftHtml).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN_A}"`)
    expect(draftHtml).toContain("Tiếp tục hoàn thiện")
    expect(draftHtml).toMatch(/<details[^>]*data-portfolio-advanced/)
    expect(draftHtml).not.toMatch(/<details[^>]*open[^>]*data-portfolio-advanced/)
    expect(draftHtml).toContain("Tổng quan &amp; lọc nâng cao")
    expect(draftHtml).toContain("Tổng quan danh mục chiến dịch")
    expect(draftHtml).toContain('href="/quan-ly/chien-dich/export"')

    // 2. Live campaign needing disbursement proof (paired with a draft) -> disbursement proof wins priority
    state.handler = (call) => {
      if (call.target === "rpc:my_campaign_roles") {
        return {
          data: [
            { campaign_id: CAMPAIGN_A, role: "owner" },
            { campaign_id: CAMPAIGN_B, role: "owner" },
          ],
        }
      }
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: [
            makeCampaign({
              id: CAMPAIGN_A,
              slug: "nhap-moi",
              title: "Chiến dịch nháp mới",
              type: "give",
              status: "draft",
              created_at: "2026-11-16T00:00:00Z",
            }),
            makeCampaign({
              id: CAMPAIGN_B,
              slug: "bep-am-live",
              title: "Bếp ấm đang chạy",
              type: "give",
              status: "live",
              created_at: "2026-11-14T00:00:00Z",
            }),
          ],
        }
      }
      if (call.target === "public_campaigns") {
        return {
          data: [
            {
              id: CAMPAIGN_B,
              type: "give",
              asset: "VND",
              goal_amount: 15_000_000,
              pledged_amount: 0,
              paid_amount: 10_000_000,
              other_in_amount: 0,
              unexplained_out_count: 2,
              refund_owed_amount: 0,
            },
          ],
        }
      }
      if (call.target === "bank_transactions") return { data: [], count: 0 }
      return undefined
    }

    const disbursementHtml = await renderAsync(await MyCampaignsPage())
    expect(disbursementHtml).toContain('data-campaigns-next-step="disbursement_proof"')
    expect(disbursementHtml).toContain("Bổ sung chứng từ giải ngân")
    expect(disbursementHtml).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN_B}/giai-ngan"`)
    expect(disbursementHtml).toContain("Giải trình 2 khoản chi")
    expect(disbursementHtml).toContain("Tổng quan &amp; lọc nâng cao")

    // 3. Clean live campaign -> "Chia sẻ chiến dịch đang gây quỹ"
    state.handler = (call) => {
      if (call.target === "rpc:my_campaign_roles") {
        return { data: [{ campaign_id: CAMPAIGN_A, role: "owner" }] }
      }
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: [
            makeCampaign({
              id: CAMPAIGN_A,
              slug: "bep-am-cong-khai",
              title: "Bếp ấm công khai",
              type: "give",
              status: "live",
            }),
          ],
        }
      }
      if (call.target === "public_campaigns") {
        return {
          data: [
            {
              id: CAMPAIGN_A,
              type: "give",
              asset: "VND",
              goal_amount: 15_000_000,
              pledged_amount: 0,
              paid_amount: 5_000_000,
              other_in_amount: 0,
              unexplained_out_count: 0,
              refund_owed_amount: 0,
            },
          ],
        }
      }
      if (call.target === "bank_transactions") return { data: [], count: 0 }
      return undefined
    }

    const liveHtml = await renderAsync(await MyCampaignsPage())
    expect(liveHtml).toContain('data-campaigns-next-step="share_live"')
    expect(liveHtml).toContain("Chia sẻ chiến dịch đang gây quỹ")
    expect(liveHtml).toContain('href="/chien-dich/bep-am-cong-khai"')
    expect(liveHtml).toContain("Mở trang công khai để chia sẻ")
    expect(liveHtml).toContain("Tổng quan &amp; lọc nâng cao")

    // 4. Same 1 live campaign WITH active URL filter -> expands full workbench (no collapsed <details>)
    const filteredHtml = await renderAsync(await MyCampaignsPage({ searchParams: Promise.resolve({ status: "live" }) }))
    expect(filteredHtml).not.toContain("data-portfolio-advanced")
    expect(filteredHtml).not.toContain("data-campaigns-next-step")
    expect(filteredHtml).toContain("Tổng quan danh mục chiến dịch")
    expect(filteredHtml).toContain('role="search"')
  })

  it("emits static route-scoped A4 @page print CSS, hides MePage sidebar/filters/CTAs/action columns, and preserves #264 isolation across full, simple, and empty states (Give v97E, DOS/Give#1327)", async () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    function extractPrintCss(html: string): string {
      const match = html.match(/<style[^>]*data-organizer-campaigns-print-css[^>]*>([\s\S]*?)<\/style>/)
      return match?.[1] ?? ""
    }

    // 1. Full workbench (3 campaigns)
    state.handler = (call) => {
      if (call.target === "rpc:my_campaign_roles") {
        return {
          data: [
            { campaign_id: CAMPAIGN_A, role: "owner" },
            { campaign_id: CAMPAIGN_B, role: "owner" },
            { campaign_id: CAMPAIGN_C, role: "editor" },
          ],
        }
      }
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: [
            makeCampaign({
              id: CAMPAIGN_A,
              slug: "bep-am-a4",
              title: "Bếp ấm A4",
              type: "give",
              status: "live",
              created_at: "2026-11-16T00:00:00Z",
            }),
            makeCampaign({
              id: CAMPAIGN_B,
              slug: "sach-anh-a4",
              title: "Sách ảnh A4",
              type: "back",
              status: "draft",
              created_at: "2026-11-15T00:00:00Z",
            }),
            makeCampaign({
              id: CAMPAIGN_C,
              slug: "thu-vien-a4",
              title: "Thư viện A4",
              type: "give",
              status: "closed",
              organizer_id: "99999999-9999-4999-8999-999999999999",
              created_at: "2026-11-14T00:00:00Z",
            }),
          ],
        }
      }
      if (call.target === "public_campaigns") return { data: [] }
      if (call.target === "campaign_impact_reports") return { data: [] }
      if (call.target === "bank_transactions") return { data: [], count: 0 }
      return undefined
    }

    const fullHtml = await renderAsync(await MyCampaignsPage())
    expect(state.serviceUsed).toBe(false)
    expect(fullHtml).toContain("data-organizer-campaigns-root")

    const css = extractPrintCss(fullHtml)
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-organizer-campaigns-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111318 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain(
      ".container-page:has([data-organizer-campaigns-root]) > div:not(:has([data-organizer-campaigns-root]))"
    )
    expect(css).toContain('[data-organizer-campaigns-root] a[href^="/quan-ly/chien-dich/export"]')
    expect(css).toContain(
      '[data-organizer-campaigns-root] ul[aria-label="Danh sách chiến dịch của tôi"] > li > div:last-child'
    )
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).toContain('[data-organizer-campaigns-root] ul[aria-label="Danh sách chiến dịch của tôi"] > li')
    expect(css).not.toMatch(/ul\s*\{[^}]*break-inside:\s*avoid/)

    // Create CTA & filter bar wrapper carry print:hidden
    expect(fullHtml).toMatch(/<a[^>]*class="[^"]*print:hidden[^"]*"[^>]*href="\/tao-chien-dich"/)
    expect(fullHtml).toMatch(/class="[^"]*print:hidden[^"]*"[^>]*data-campaigns-filter-bar=""/)

    // 2. Simple workbench (1 campaign): next-step actions & nested filter bar carry print:hidden
    state.handler = (call) => {
      if (call.target === "rpc:my_campaign_roles") {
        return { data: [{ campaign_id: CAMPAIGN_A, role: "owner" }] }
      }
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: [
            makeCampaign({ id: CAMPAIGN_A, slug: "bep-am-simple", title: "Bếp ấm", type: "give", status: "live" }),
          ],
        }
      }
      if (call.target === "public_campaigns") return { data: [] }
      if (call.target === "bank_transactions") return { data: [], count: 0 }
      return undefined
    }
    const simpleHtml = await renderAsync(await MyCampaignsPage())
    expect(simpleHtml).toContain("data-organizer-campaigns-root")
    expect(simpleHtml).toMatch(/data-next-step-actions=""[^>]*class="[^"]*print:hidden[^"]*"/)
    expect(simpleHtml).toMatch(/class="[^"]*print:hidden[^"]*"[^>]*data-campaigns-filter-bar=""/)

    // 3. Empty state also wraps in [data-organizer-campaigns-root] and emits static A4 @page print CSS
    state.handler = (call) => {
      if (call.target === "rpc:my_campaign_roles") return { data: [] }
      if (call.target === "rpc:managed_campaigns") return { data: [] }
      return undefined
    }
    const emptyHtml = await renderAsync(await MyCampaignsPage())
    expect(emptyHtml).toContain("data-organizer-campaigns-root")
    expect(extractPrintCss(emptyHtml)).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")

    for (const rendered of [fullHtml, simpleHtml, emptyHtml]) {
      expect(rendered).not.toMatch(RAW_PALETTE_CLASS)
    }
    expect(state.serviceUsed).toBe(false)
  })

  it("wraps next-step, co-organizer, and KPI priority badges inside min-w-0 flex-wrap containers (DOS/Give#1358)", async () => {
    const assertWrapped = (
      el: { className: string; parentElement?: { className: string } | null } | undefined | null
    ) => {
      expect(el).toBeDefined()
      expect(el).not.toBeNull()
      const classes = el!.className.split(/\s+/)
      expect(classes).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(classes).not.toContain("whitespace-nowrap")
    }

    // 1. Simple workbench (2 campaigns: 1 live owner with unexplained disbursement + 1 editor)
    state.handler = (call) => {
      if (call.target === "rpc:my_campaign_roles") {
        return {
          data: [
            { campaign_id: CAMPAIGN_A, role: "owner" },
            { campaign_id: CAMPAIGN_B, role: "editor" },
          ],
        }
      }
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: [
            makeCampaign({ id: CAMPAIGN_A, slug: "bep-am", title: "Bếp ấm", type: "give", status: "live" }),
            makeCampaign({
              id: CAMPAIGN_B,
              slug: "thu-vien",
              title: "Thư viện",
              type: "give",
              status: "live",
              organizer_id: "99999999-9999-4999-8999-999999999999",
            }),
          ],
        }
      }
      if (call.target === "public_campaigns") {
        return {
          data: [
            {
              id: CAMPAIGN_A,
              type: "give",
              asset: "VND",
              goal_amount: 20_000_000,
              pledged_amount: 0,
              paid_amount: 10_000_000,
              other_in_amount: 0,
              unexplained_out_count: 2,
              refund_owed_amount: 0,
            },
          ],
        }
      }
      if (call.target === "bank_transactions") return { data: [], count: 0 }
      return undefined
    }

    const html = await renderAsync(await MyCampaignsPage())
    const doc = new Window().document
    doc.body.innerHTML = html

    for (const label of ["Cần giải trình", "Đồng tổ chức", "Ưu tiên"]) {
      const badge = Array.from(doc.querySelectorAll("span.rounded.font-semibold")).find(
        (el) => el.textContent?.trim() === label
      )
      assertWrapped(badge)
      expect(badge!.parentElement?.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
      )
    }
  })

  it("mounts PrintMyCampaignsButton beside 'Tạo chiến dịch' in PageHeader actions across full, simple, and empty states (Give v129C, DOS/Give#1700)", async () => {
    const cases: Array<{ label: string; count: number }> = [
      { label: "full workbench (3 campaigns)", count: 3 },
      { label: "simple workbench (1 campaign)", count: 1 },
      { label: "empty state (0 campaigns)", count: 0 },
    ]

    for (const c of cases) {
      const ids = [CAMPAIGN_A, CAMPAIGN_B, CAMPAIGN_C].slice(0, c.count)
      state.handler = (call) => {
        if (call.target === "rpc:my_campaign_roles") {
          return { data: ids.map((campaign_id) => ({ campaign_id, role: "owner" })) }
        }
        if (call.target === "rpc:managed_campaigns") {
          return {
            data: ids.map((id, i) =>
              makeCampaign({
                id,
                slug: `print-btn-${i}`,
                title: `Chiến dịch ${i + 1}`,
                type: "give",
                status: i === 0 ? "live" : "draft",
                created_at: `2026-11-${String(16 - i).padStart(2, "0")}T00:00:00Z`,
              })
            ),
          }
        }
        if (call.target === "public_campaigns") return { data: [] }
        if (call.target === "campaign_impact_reports") return { data: [] }
        if (call.target === "bank_transactions") return { data: [], count: 0 }
        return undefined
      }

      const html = await renderAsync(await MyCampaignsPage())
      const doc = new Window().document
      doc.body.innerHTML = html

      const header = doc.querySelector("[data-organizer-campaigns-root] > header")
      expect(header, c.label).not.toBeNull()

      const printBtn = header?.querySelector("button[data-print-my-campaigns-button]")
      expect(printBtn, c.label).not.toBeNull()
      expect(printBtn?.getAttribute("type")).toBe("button")
      expect(printBtn?.getAttribute("aria-label")).toBe("In / Lưu PDF danh sách chiến dịch của tôi")
      expect(printBtn?.getAttribute("aria-label")?.startsWith(printBtn.textContent ?? "")).toBe(true)
      expect(printBtn?.className).toContain("btn-secondary")
      expect(printBtn?.className).toContain("min-h-11")
      expect(printBtn?.className).not.toContain("min-h-9")
      expect(printBtn?.className).toContain("print:hidden")
      expect(printBtn?.className).toContain("[&_svg]:shrink-0")
      expect(printBtn?.textContent).toBe("In / Lưu PDF")
      expect(printBtn?.textContent).not.toContain("\u2014")
      expect(printBtn?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true")

      const actionsContainer = printBtn?.parentElement
      expect(actionsContainer, c.label).not.toBeNull()
      const createLink = actionsContainer?.querySelector('a[href="/tao-chien-dich"]')
      expect(createLink, c.label).not.toBeNull()
      expect(createLink?.className).toContain("print:hidden")
      expect(state.serviceUsed).toBe(false)
    }
  })

  it("renders print-only active filter disclosure with PII-masked q before CampaignPortfolioList (Give v130A, DOS/Give#1710)", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:my_campaign_roles") {
        return {
          data: [
            { campaign_id: CAMPAIGN_A, role: "owner" },
            { campaign_id: CAMPAIGN_B, role: "owner" },
            { campaign_id: CAMPAIGN_C, role: "owner" },
          ],
        }
      }
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: [
            makeCampaign({
              id: CAMPAIGN_A,
              slug: "bep-am-a",
              title: "Bếp ấm A",
              type: "give",
              status: "live",
              created_at: "2026-11-16T00:00:00Z",
            }),
            makeCampaign({
              id: CAMPAIGN_B,
              slug: "bep-am-b",
              title: "Bếp ấm B",
              type: "give",
              status: "draft",
              created_at: "2026-11-15T00:00:00Z",
            }),
            makeCampaign({
              id: CAMPAIGN_C,
              slug: "bep-am-c",
              title: "Bếp ấm C",
              type: "back",
              status: "live",
              created_at: "2026-11-14T00:00:00Z",
            }),
          ],
        }
      }
      if (call.target === "public_campaigns") return { data: [] }
      if (call.target === "campaign_impact_reports") return { data: [] }
      if (call.target === "bank_transactions") return { data: [], count: 0 }
      return undefined
    }

    const unfilteredHtml = await renderAsync(await MyCampaignsPage())
    const unfilteredDoc = new Window().document
    unfilteredDoc.body.innerHTML = unfilteredHtml
    expect(unfilteredDoc.querySelector("p[data-print-active-filters]")).toBeNull()

    const filteredHtml = await renderAsync(
      await MyCampaignsPage({
        searchParams: Promise.resolve({
          status: "live",
          type: "give",
          role: "owner",
          q: "0912345678",
          sort: "raised_desc",
        }),
      })
    )
    const filteredDoc = new Window().document
    filteredDoc.body.innerHTML = filteredHtml
    const styleEl = filteredDoc.querySelector("style[data-organizer-campaigns-print-css]")
    expect(styleEl?.textContent).not.toContain("data-print-active-filters")

    const summary = filteredDoc.querySelector("p[data-print-active-filters]")
    expect(summary).not.toBeNull()
    expect(summary?.className).toContain("hidden")
    expect(summary?.className).toContain("print:block")
    expect(summary?.textContent).toContain("Đang lọc (5):")
    expect(summary?.textContent).toContain("Trạng thái: Đang gây quỹ")
    expect(summary?.textContent).toContain("Loại: Từ thiện")
    expect(summary?.textContent).toContain("Vai trò: Chủ chiến dịch")
    expect(summary?.textContent).toContain("Sắp xếp: Gây quỹ nhiều nhất")
    expect(summary?.textContent).toContain("chỉ số tổng quan phía trên tính trên toàn bộ danh mục")
    expect(summary?.textContent).not.toContain("0912345678")
    expect(summary?.textContent).toContain("(đã ẩn vì có thể chứa thông tin cá nhân)")

    // No-match empty state must also fail closed on phone PII so it never leaks below the masked disclosure.
    const filteredHeadings = Array.from(filteredDoc.querySelectorAll("h2")).map((el) => el.textContent ?? "")
    expect(filteredHeadings.some((text) => text.includes("(đã ẩn vì có thể chứa thông tin cá nhân)"))).toBe(true)
    expect(filteredDoc.body.textContent).not.toContain("0912345678")

    // Letter-glued phone queries fail closed in both data-print-active-filters and the empty state heading.
    const gluedPhoneHtml = await renderAsync(
      await MyCampaignsPage({
        searchParams: Promise.resolve({ q: "lan0912345678" }),
      })
    )
    const gluedDoc = new Window().document
    gluedDoc.body.innerHTML = gluedPhoneHtml
    expect(gluedDoc.querySelector("p[data-print-active-filters]")?.textContent).toContain(
      "(đã ẩn vì có thể chứa thông tin cá nhân)"
    )
    expect(gluedDoc.body.textContent).not.toContain("0912345678")
    const gluedHeadings = Array.from(gluedDoc.querySelectorAll("h2")).map((el) => el.textContent ?? "")
    expect(gluedHeadings.some((text) => text.includes("(đã ẩn vì có thể chứa thông tin cá nhân)"))).toBe(true)

    // Email queries fail closed in both data-print-active-filters and the empty state heading.
    const emailFilteredHtml = await renderAsync(
      await MyCampaignsPage({
        searchParams: Promise.resolve({ q: "lan.nguyen@example.vn" }),
      })
    )
    const emailDoc = new Window().document
    emailDoc.body.innerHTML = emailFilteredHtml
    const emailSummary = emailDoc.querySelector("p[data-print-active-filters]")
    expect(emailSummary?.textContent).toContain("Từ khóa: (đã ẩn vì có thể chứa thông tin cá nhân)")
    expect(emailDoc.body.textContent).not.toContain("lan.nguyen@example.vn")
    const emailHeadings = Array.from(emailDoc.querySelectorAll("h2")).map((el) => el.textContent ?? "")
    expect(emailHeadings.some((text) => text.includes("(đã ẩn vì có thể chứa thông tin cá nhân)"))).toBe(true)

    const sortOnlyHtml = await renderAsync(
      await MyCampaignsPage({
        searchParams: Promise.resolve({ sort: "progress_desc" }),
      })
    )
    const sortOnlyDoc = new Window().document
    sortOnlyDoc.body.innerHTML = sortOnlyHtml
    const sortSummary = sortOnlyDoc.querySelector("p[data-print-active-filters]")
    expect(sortSummary).not.toBeNull()
    expect(sortSummary?.textContent).toContain("Đang lọc (1): Sắp xếp: Tiến độ cao nhất.")
    expect(sortSummary?.textContent).not.toContain("chỉ số tổng quan phía trên")

    // Invisible-only query must not render blank "Từ khóa: " or empty “” heading.
    const invisibleHtml = await renderAsync(
      await MyCampaignsPage({
        searchParams: Promise.resolve({ q: "\u200b\u200c\uFEFF" }),
      })
    )
    const invisibleDoc = new Window().document
    invisibleDoc.body.innerHTML = invisibleHtml
    expect(invisibleDoc.querySelector("p[data-print-active-filters]")).toBeNull()
    const invisibleHeadings = Array.from(invisibleDoc.querySelectorAll("h2")).map((el) => el.textContent ?? "")
    expect(invisibleHeadings.some((text) => text.includes("“”"))).toBe(false)
  })
})
